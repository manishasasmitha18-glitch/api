const express = require("express");
const cheerio = require("cheerio");
const { makeProxyUrl } = require("./proxy");

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeHtml(text = "") {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === "#") {
      const isHex = entity[1] === "x" || entity[1] === "X";
      const code = isHex ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code) : match;
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named !== undefined ? named : match;
  });
}

const router = express.Router();

const BASE_URL = "https://jilhub.org";

const constants = {
  BASE_URL,
  PATTERN: /^https?:\/\/(www\.)?jilhub\.org(\/.*)?$/i,
  headers: {
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: BASE_URL,
  },
};

let gotScraping;
async function getGot() {
  if (!gotScraping) gotScraping = (await import("got-scraping")).gotScraping;
  return gotScraping;
}

async function fetchHtml(url) {
  const got = await getGot();
  const response = await got({
    url, headers: constants.headers,
    timeout: { request: 20000 }, retry: { limit: 2 },
  });
  return response.body;
}

const parseJson = (text) => { try { return JSON.parse(text); } catch { return {}; } };

const isoToTime = (duration = "") => {
  const matches = String(duration).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || [];
  const pad = (v) => String(v).padStart(2, "0");
  const h = Number(matches[1] || 0), m = Number(matches[2] || 0), s = Number(matches[3] || 0);
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

function absoluteUrl(u) {
  if (!u) return null;
  try { return new URL(u, BASE_URL).toString(); } catch { return u; }
}

// --------------------------------------------------
// SEARCH  (KVS engine)
// GET /search?q=keyword&page=1
// --------------------------------------------------
router.get("/search", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();
    if (!query) {
      return res.status(400).json({ status: false, message: "Missing query parameter ?q=" });
    }

    let page = parseInt(req.query.page, 10);
    if (!Number.isFinite(page) || page < 1) page = 1;

    const searchUrl = `${BASE_URL}/search/?q=${encodeURIComponent(query)}${page > 1 ? `&page=${page}` : ""}`;

    const html = await fetchHtml(searchUrl);
    const $ = cheerio.load(html);
    const results = [];

    $(".list-videos .item").each((index, element) => {
      const item = $(element);
      const link = item.find("a[href*='/videos/']").first();
      const href = link.attr("href");
      if (!href) return;

      const img = item.find("img").first();
      const title =
        item.find("strong.title").text().trim() ||
        img.attr("alt") ||
        link.attr("title") ||
        "";

      // KVS lazy-load: real thumb is in data-original / data-src
      const thumbnail =
        img.attr("data-original") ||
        img.attr("data-src") ||
        img.attr("src") ||
        null;

      results.push({
        title: decodeHtml(title),
        url: absoluteUrl(href),
        thumbnail: absoluteUrl(thumbnail),
        duration: item.find(".duration").first().text().trim() || null,
        views: item.find(".views").first().text().trim() || null,
        rating: item.find(".rating").first().text().trim() || null,
        added: item.find(".added em, .added").first().text().trim() || null,
      });
    });

    const unique = Array.from(new Map(results.map((r) => [r.url, r])).values());

    return res.json({
      status: true,
      owner: "@manaofc",
      data: { query, page, nextPage: page + 1, count: unique.length, result: unique },
    });
  } catch (err) {
    console.error("JILHUB SEARCH ERROR:", err.message);
    return res.status(500).json({ status: false, message: "Search failed", error: err.message });
  }
});

// --------------------------------------------------
// DOWNLOAD / DETAILS
// GET /download?url=https://jilhub.org/videos/...
// --------------------------------------------------
router.get("/download", async (req, res) => {
  try {
    const url = String(req.query.url || "").trim();
    if (!url) return res.status(400).json({ status: false, message: "Missing url parameter ?url=" });
    if (!constants.PATTERN.test(url)) return res.status(400).json({ status: false, message: "Invalid Jilhub URL" });

    const html = await fetchHtml(url);
    const $ = cheerio.load(html);

    let videoData = {};
    $('script[type="application/ld+json"]').each((index, element) => {
      if (Object.keys(videoData).length) return;
      const json = parseJson($(element).text());
      if (json && (json["@type"] === "VideoObject" || json.contentUrl || json.thumbnailUrl)) {
        videoData = json;
      }
    });

    const title =
      videoData.name ||
      $('meta[property="og:title"]').attr("content") ||
      $("h1").first().text().trim() ||
      $("title").text().trim();

    let thumbnail = null;
    if (Array.isArray(videoData.thumbnailUrl)) thumbnail = videoData.thumbnailUrl[0];
    else thumbnail = videoData.thumbnailUrl || $('meta[property="og:image"]').attr("content") || null;

    let dlink = videoData.contentUrl || $('meta[property="og:video"]').attr("content") || null;

    const getFileLinks = [];
    const mp4Matches = html.match(/https?:\/\/[^"'\s]+\/get_file\/[^"'\s]+\.mp4\/?/gi);
    if (mp4Matches) {
      [...new Set(mp4Matches)].forEach((u) => {
        const clean = u.replace(/\?.*$/, "");
        if (!getFileLinks.includes(clean)) getFileLinks.push(clean);
      });
    }

    const flashMatch = html.match(/video_url["']?\s*[:=]\s*["'](?:function\/\d+\/)?(https?:\/\/[^"']+\.mp4\/?)/i);
    if (flashMatch && flashMatch[1]) {
      const u = flashMatch[1];
      if (!getFileLinks.includes(u)) getFileLinks.push(u);
      if (!dlink) dlink = u;
    }

    if (!dlink && getFileLinks.length) dlink = getFileLinks[0];

    let duration = videoData.duration || null;
    if (duration && /^PT/i.test(String(duration))) duration = isoToTime(duration);
    else {
      const durText = $(".duration, .time, [class*='duration']").first().text().trim();
      if (durText) duration = durText;
    }

    const description = videoData.description || $('meta[property="og:description"]').attr("content") || null;

    const idMatch = url.match(/\/videos\/(\d+)/);
    const videoId = idMatch ? idMatch[1] : null;

    const tags = [];
    $("a[href*='/tags/'], a[href*='/categories/'], .tags a, .video-tags a").each((i, el) => {
      const t = $(el).text().trim();
      if (t && t.length < 40) tags.push(t);
    });

    const absoluteDlink = absoluteUrl(dlink);

    return res.json({
      status: true,
      owner: "@manaofc",
      data: {
        videoId, url,
        title: decodeHtml(title || ""),
        thumbnail: absoluteUrl(thumbnail),
        dlink: absoluteDlink,
        proxy: absoluteDlink ? makeProxyUrl(req, absoluteDlink) : null,
        duration,
        description: decodeHtml(description || ""),
        tags: [...new Set(tags)],
        sources: getFileLinks.length ? getFileLinks.map((u) => absoluteUrl(u)) : undefined,
        proxies: getFileLinks.length ? getFileLinks.map((u) => makeProxyUrl(req, absoluteUrl(u))) : undefined,
      },
    });
  } catch (err) {
    console.error("JILHUB DETAILS ERROR:", err.message);
    return res.status(500).json({ status: false, message: "Details failed", error: err.message });
  }
});

module.exports = router;
