import express from "express";
import { gotScraping } from "got-scraping";
import * as cheerio from "cheerio";
import { absoluteUrl, decodeHtml, decodeTxxxBase64, first, parseDuration, parseJson, uniqueByUrl } from "./_common.js";

const router = express.Router();
const pageCounters = new Map();
const DOMAINS = ["txxx.com", "txxx.tube"];
const isAllowedHost = (host) => DOMAINS.includes(host.toLowerCase().replace(/^www\\./, ""));
const headers = { Accept: "application/json,text/html;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" };

async function request(url, { json = false, referer, proxyUrl } = {}) {
  const options = { url, headers: { ...headers, ...(referer ? { Referer: referer, "X-Requested-With": "XMLHttpRequest" } : {}) }, timeout: { request: 30000 }, responseType: json ? "json" : "text", retry: { limit: 1 } };
  if (proxyUrl) options.proxyUrl = proxyUrl;
  return (await gotScraping(options)).body;
}
function getUrlParts(raw) {
  const parsed = new URL(raw); const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  // Keep `videos` as one token; /video?/ can otherwise capture the trailing `s`.
  const match = parsed.pathname.match(/\/(?:videos|video)[/-](\d+)(?:\/([^/?#]+))?/i)
    || parsed.pathname.match(/\/video-(\d+)(?:\/([^/?#]+))?/i);
  return { parsed, host, id: match?.[1] || null, displayId: match?.[2] || null };
}
function apiError(payload) { return payload && typeof payload === "object" && payload.error ? new Error(String(payload.error)) : null; }
function formatList(payload, host) {
  const list = Array.isArray(payload) ? payload : payload?.video_file || payload?.files || payload?.video?.files || [];
  return list.filter((item) => item?.video_url).map((item, index) => {
    let decoded = null; try { decoded = decodeTxxxBase64(item.video_url); } catch {}
    return decoded ? { url: absoluteUrl(decoded, `https://${host}`), format_id: String(item.format || item.quality || index).replace(/^_/, ""), quality: index } : null;
  }).filter(Boolean);
}
function parseSlug(id) { const n = Number(id); return `${Math.floor(n / 1e6) * 1e6}/${Math.floor(n / 1000) * 1000}`; }

router.get("/search", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim(); if (!query) return res.status(400).json({ status: false, message: "Missing query parameter ?q=" });
    const key = query.toLowerCase(); const page = Number(req.query.page) || pageCounters.get(key) || 1;
    const url = `https://txxx.com/?k=${encodeURIComponent(query)}&p=${page - 1}&sort=relevance&datef=all&durf=allduration&quality=all`;
    const html = await request(url, { proxyUrl: req.query.proxy }); const $ = cheerio.load(html); const results = [];
    $(".thumb-block, .item, [data-video-id]").each((_, el) => {
      const item = $(el); const link = item.find("a[href*='/video'], a[href*='/videos']").first(); const href = link.attr("href"); if (!href) return;
      const img = item.find("img").first(); results.push({ title: decodeHtml(first(link.attr("title"), item.find(".title, .name").text().trim(), img.attr("alt"), "")), url: absoluteUrl(href, "https://txxx.com"), thumbnail: absoluteUrl(first(img.attr("data-src"), img.attr("data-original"), img.attr("src")), "https://txxx.com"), duration: first(item.find(".duration, .video-duration").text().trim()) });
    });
    pageCounters.set(key, page + 1); return res.json({ status: true, data: { query, page, nextPage: page + 1, result: uniqueByUrl(results) } });
  } catch (error) { return res.status(502).json({ status: false, message: "Txxx search failed", error: error.message }); }
});

router.get("/download", async (req, res) => {
  try {
    const raw = String(req.query.url || "").trim(); if (!raw) return res.status(400).json({ status: false, message: "Missing url parameter ?url=" });
    const { parsed, host, id, displayId } = getUrlParts(raw); if (!isAllowedHost(host) || !id) return res.status(400).json({ status: false, message: "Invalid Txxx URL. Expected /videos/<numeric-id>/..." });
    const apiHeaders = { referer: raw, proxyUrl: req.query.proxy };
    const filePayload = await request(`https://${host}/api/videofile.php?video_id=${id}&lifetime=8640000`, { json: true, ...apiHeaders });
    const infoPayload = await request(`https://${host}/api/json/video/86400/${parseSlug(id)}/${id}.json`, { json: true, ...apiHeaders });
    const fileError = apiError(filePayload); if (fileError) throw fileError; const infoError = apiError(infoPayload); if (infoError) throw infoError;
    const video = infoPayload?.video || infoPayload || {}; const stats = video.statistics || {}; const formats = formatList(filePayload, host);
    let htmlMeta = {}; try { const $ = cheerio.load(await request(raw, { proxyUrl: req.query.proxy })); htmlMeta = { title: $("meta[property='og:title']").attr("content"), thumb: $("meta[property='og:image']").attr("content"), description: $("meta[name='description']").attr("content") }; } catch {}
    const data = { videoId: id, displayId, url: parsed.toString(), title: decodeHtml(first(video.title, htmlMeta.title, "")), uploader: first(video.user?.username, video.user?.name), thumbnail: absoluteUrl(first(video.thumbsrc, htmlMeta.thumb), raw), dlink: formats[0]?.url || null, formats, duration: parseDuration(video.duration), views: Number(video.statistics?.viewed ?? stats.views ?? 0) || 0, likes: Number(stats.likes ?? 0) || 0, dislikes: Number(stats.dislikes ?? 0) || 0, description: decodeHtml(first(video.description, htmlMeta.description, "")), ageLimit: 18 };
    return res.json({ status: true, data });
  } catch (error) { return res.status(502).json({ status: false, message: "Txxx details failed", error: error.message }); }
});
export default router;
