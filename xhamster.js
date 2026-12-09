import express from "express";
import { gotScraping } from "got-scraping";
import * as cheerio from "cheerio";
import { absoluteUrl, decodeHtml, extractBalancedJson, first, isoToTime, parseJson, parseDuration, uniqueByUrl } from "./_common.js";

const router = express.Router();
const BASE_URL = "https://xhamster.com";
const pageCounters = new Map();
const DOMAINS = "(?:xhamster\\.(?:com|one|desi)|xhamster\\d+\\.(?:com|desi)|xhday\\.com|xhvid\\.com|xhms\\.pro)";
const URL_PATTERN = new RegExp(`^https?:\\/\\/(?:[^/?#]+\\.)?${DOMAINS}\\/(?:videos\\/[^/?#]+-[\\w]+|movies\\/[\\w]+\\/[^/?#]*\\.html)(?:[?#].*)?$`, "i");
const headers = { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9", Referer: BASE_URL };

const u32 = (n) => n | 0;
class ByteGenerator {
  constructor(id, seed) { this.id = id; this.s = u32(seed); }
  next() {
    let s = this.s;
    if (this.id === 1) this.s = u32(Math.imul(s, 1664525) + 1013904223);
    else if (this.id === 2) { s = u32(s ^ (s << 13)); s = u32(s ^ (s >>> 17)); this.s = u32(s ^ (s << 5)); }
    else if (this.id === 3) { s = u32(s + 0x9e3779b9); s = u32(s ^ (s >>> 16)); s = u32(Math.imul(s, 0x85ebca77)); s = u32(s ^ (s >>> 13)); s = u32(Math.imul(s, 0xc2b2ae3d)); this.s = u32(s ^ (s >>> 16)); }
    else if (this.id === 4) { s = u32(s + 0x6d2b79f5); s = u32((s << 7) | (s >>> 25)); s = u32(s + 0x9e3779b9); s = u32(s ^ (s >>> 11)); this.s = u32(Math.imul(s, 0x27d4eb2d)); }
    else if (this.id === 5) { s = u32(s ^ (s << 7)); s = u32(s ^ (s >>> 9)); s = u32(s ^ (s << 8)); this.s = u32(s + 0xa5a5a5a5); }
    else if (this.id === 6) { this.s = u32(Math.imul(s, 0x2c9277b5) + 0xac564b05); const s2 = u32(this.s ^ (this.s >>> 18)); return ((s2 >>> ((this.s >>> 27) & 31)) & 0xff); }
    else if (this.id === 7) { s = u32(s + 0x9e3779b9); let e = u32(s ^ (s << 5)); e = u32(Math.imul(e, 0x7feb352d)); e = u32(e ^ (e >>> 15)); this.s = u32(Math.imul(e, 0x846ca68b)); return this.s & 0xff; }
    else throw new Error(`Unknown xHamster cipher algorithm ${this.id}`);
    return this.s & 0xff;
  }
}

function decipher(value) {
  if (!value || typeof value !== "string") return null;
  if (/^https?:\/\//i.test(value)) {
    const parsed = new URL(value);
    const match = parsed.pathname.match(/^\/(\w{12,})([\\/,].+)$/);
    if (!match) return value;
    const decoded = decipherHex(match[1]);
    if (!decoded) return null;
    parsed.pathname = `/${decoded}${match[2]}`;
    return parsed.toString();
  }
  return /^[0-9a-f]{12,}$/i.test(value) ? decipherHex(value) : (/^[0-9a-f]+$/i.test(value) ? null : value);
}
function decipherHex(hex) {
  try {
    const bytes = Buffer.from(hex, "hex");
    const generator = new ByteGenerator(bytes[0], bytes.readInt32LE(1));
    return Buffer.from(bytes.subarray(5).map((byte) => byte ^ generator.next())).toString("latin1");
  } catch { return null; }
}

async function fetchText(url, proxyUrl) {
  const options = { url, headers, timeout: { request: 30000 }, responseType: "text", retry: { limit: 1 } };
  if (proxyUrl) options.proxyUrl = proxyUrl;
  return (await gotScraping(options)).body;
}
function getVideoId(url) { return url.match(/\/videos\/[^/?#]+-([\w]+)|\/movies\/([\w]+)\//i)?.slice(1).find(Boolean) || null; }
function getDisplayId(url) { return url.match(/\/videos\/([^/?#]+)-[\w]+|\/movies\/[\w]+\/([^/?#]+)/i)?.slice(1).find(Boolean) || null; }

function extractInitials(html) {
  for (const marker of ["window.initials", "window.__INITIAL_STATE__", "window.__NEXT_DATA__"]) {
    const raw = extractBalancedJson(html, marker);
    const parsed = parseJson(raw, {});
    if (Object.keys(parsed).length) return parsed;
  }
  return {};
}
function sourceFormats(initials, referer, model = initials?.videoModel || initials?.video || initials?.data?.videoModel || {}) {
  const result = [];
  const seen = new Set();
  const add = (value, formatId, quality) => {
    const url = decipher(value);
    if (!url || seen.has(url)) return;
    seen.add(url); result.push({ format_id: formatId, url, quality, http_headers: { Referer: referer } });
  };
  for (const [codec, entries] of Object.entries(model.sources || {})) {
    if (codec === "download" || !entries || typeof entries !== "object") continue;
    for (const [quality, value] of Object.entries(entries)) if (typeof value === "string") add(value, `${codec}-${quality}`, Number.parseInt(quality, 10) || undefined);
  }
  const player = initials?.xplayerSettings?.sources || {};
  for (const [key, group] of Object.entries(player.standard || {})) {
    if (!Array.isArray(group)) continue;
    for (const item of group) for (const field of ["url", "fallback"]) add(item?.[field], `${key}-${item?.quality || item?.label || ""}`.replace(/-$/, ""), Number.parseInt(item?.quality, 10) || undefined);
  }
  for (const field of ["url", "fallback"]) add(player.hls?.[field], `hls-${field}`);
  return result;
}

router.get("/search", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();
    if (!query) return res.status(400).json({ status: false, message: "Missing query parameter ?q=" });
    const key = query.toLowerCase(); const page = Number(req.query.page) || pageCounters.get(key) || 1;
    const html = await fetchText(`${BASE_URL}/search/${encodeURIComponent(query)}?page=${page}`, req.query.proxy);
    if (/(?:just a moment|cf-chl-|access denied|captcha|checking your browser)/i.test(html)) return res.status(502).json({ status: false, message: "xHamster search returned an anti-bot/challenge page" });
    const $ = cheerio.load(html); const results = [];
    $(".thumb-list__item, .thumb-list__item--video, [data-video-id], .video-thumb").each((_, el) => {
      const item = $(el); const link = item.find("a[href*='/videos/'], a[href*='/movies/']").first(); const href = link.attr("href"); if (!href) return;
      const img = item.find("img").first(); results.push({ title: decodeHtml(first(item.find(".video-thumb-info__name, .title").text().trim(), link.attr("title"), img.attr("alt"), "")), url: absoluteUrl(href, BASE_URL), thumbnail: absoluteUrl(first(img.attr("data-src"), img.attr("data-original"), img.attr("src")), BASE_URL), duration: first(item.find(".video-thumb-figure__duration, [data-role='video-duration'], .duration").text().trim()) });
    });
    pageCounters.set(key, page + 1);
    return res.json({ status: true, data: { query, page, nextPage: page + 1, result: uniqueByUrl(results) } });
  } catch (error) { return res.status(502).json({ status: false, message: "xHamster search failed", error: error.message }); }
});

router.get("/download", async (req, res) => {
  try {
    const url = String(req.query.url || "").trim();
    if (!URL_PATTERN.test(url)) return res.status(400).json({ status: false, message: "Invalid xHamster URL" });
    const html = await fetchText(url.replace(/^(https?:\/\/)m\./, "$1"), req.query.proxy); const $ = cheerio.load(html);
    const initials = extractInitials(html); const model = initials.videoModel || initials.video || initials.data?.videoModel || {};
    let ld = {}; $("script[type='application/ld+json']").each((_, el) => { if (!Object.keys(ld).length) ld = parseJson($(el).text(), {}); });
    const formats = sourceFormats(initials, url, model);
    const title = first(model.title, ld.name, $("meta[property='og:title']").attr("content"), $("h1").first().text().trim(), $("title").text().trim());
    const thumb = first(model.thumbURL, ld.thumbnailUrl?.[0], ld.thumbnailUrl, $("meta[property='og:image']").attr("content"));
    const duration = parseDuration(first(model.duration, ld.duration, $("[itemprop='duration']").attr("content")));
    const dlink = formats[0]?.url || absoluteUrl(first(ld.contentUrl, $("meta[property='og:video'], meta[property='og:video:url']").attr("content")), url);
    const blocked = /(?:just a moment|cf-chl-|access denied|captcha|enable javascript|checking your browser)/i.test(html);
    if (blocked || (!formats.length && (title || "").toLowerCase() === "xhamster")) {
      return res.status(502).json({ status: false, message: "xHamster returned an anti-bot/challenge page. Use a current yt-dlp build with Chrome impersonation/cookies, or configure a permitted proxy." });
    }
    const data = { videoId: getVideoId(url), displayId: getDisplayId(url), url, title: decodeHtml(title || ""), thumbnail: absoluteUrl(thumb, url), dlink, formats, views: model.views ?? ld.interactionStatistic?.userInteractionCount ?? 0, duration, description: decodeHtml(first(model.description, ld.description, $("meta[name='description']").attr("content"), "")), tags: [...new Set((model.categories || []).map((x) => typeof x === "string" ? x : x?.name).filter(Boolean))] };
    return res.json({ status: true, data });
  } catch (error) { return res.status(502).json({ status: false, message: "xHamster details failed", error: error.message }); }
});
export default router;
