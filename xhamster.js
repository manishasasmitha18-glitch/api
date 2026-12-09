const express = require("express");
const { gotScraping } = require("got-scraping");
const cheerio = require("cheerio");
const { decodeHtml, parseJson, isoToTime } = require("./_common");

const router = express.Router();

const BASE_URL = "https://xhamster.com";
const pageCounters = new Map();

const constants = {
  BASE_URL,
  PATTERN: /^https?:\/\/([a-z0-9-]+\.)?xhamster\.(com|xxx|desi|one)(\/.*)?$/i,
  headers: {
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: BASE_URL,
  },
};

function absoluteUrl(u) {
  if (!u) return null;
  try { return new URL(u, BASE_URL).toString(); } catch { return u; }
}

async function fetchHtml(url, proxyUrl) {
  const options = {
    url,
    headers: constants.headers,
    timeout: { request: 30000 },
    responseType: "text",
  };
  if (proxyUrl) options.proxyUrl = proxyUrl;
  const { body } = await gotScraping(options);
  return body;
}

// --------------------------------------------------
// SEARCH
// GET /search?q=keyword
// --------------------------------------------------
router.get("/search", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();
    if (!query) {
      return res.status(400).json({ status: false, message: "Missing query parameter ?q=" });
    }
    const proxyUrl = req.query.proxy ? String(req.query.proxy) : undefined;

    const queryKey = query.toLowerCase();
    const page = pageCounters.get(queryKey) || 1;

    const searchUrl = `${BASE_URL}/search/${encodeURIComponent(query)}?page=${page}`;
    const html = await fetchHtml(searchUrl, proxyUrl);

    const $ = cheerio.load(html);
    const results = [];

    $(".thumb-list__item, .thumb-list__item--video").each((index, element) => {
      const item = $(element);
      const link = item
        .find("a")
        .filter((i, el) => ($(el).attr("href") || "").includes("/videos/"))
        .first();
      const href = link.attr("href");
      if (!href) return;

      const title =
        item.find(".video-thumb-info__name").first().text().trim() ||
        link.find("img").attr("alt") ||
        link.attr("title") ||
        "";

      const img = link.find("img").first();
      const thumbnail = img.attr("data-src") || img.attr("src") || null;

      const duration =
        item.find(".video-thumb-figure__duration").first().text().trim() ||
        item.find("[data-role='video-duration']").first().text().trim() ||
        null;

      results.push({
        title: decodeHtml(title),
        url: absoluteUrl(href),
        thumbnail: absoluteUrl(thumbnail),
        duration,
      });
    });

    const unique = Array.from(new Map(results.map((i) => [i.url, i])).values());
    pageCounters.set(queryKey, page + 1);

    return res.json({
      status: true,
      owner: "@manaofc",
      data: { query, page, nextPage: page + 1, result: unique },
    });
  } catch (err) {
    console.error("XHAMSTER SEARCH ERROR:", err.message);
    return res.status(500).json({ status: false, message: "Search failed", error: err.message });
  }
});

// --------------------------------------------------
// DOWNLOAD / DETAILS
// GET /download?url=https://xhamster.com/videos/...
// --------------------------------------------------
router.get("/download", async (req, res) => {
  try {
    const url = String(req.query.url || "").trim();
    if (!url) {
      return res.status(400).json({ status: false, message: "Missing url parameter ?url=" });
    }
    if (!constants.PATTERN.test(url)) {
      return res.status(400).json({ status: false, message: "Invalid xHamster URL" });
    }
    const proxyUrl = req.query.proxy ? String(req.query.proxy) : undefined;

    const html = await fetchHtml(url, proxyUrl);
    const $ = cheerio.load(html);

    // JSON-LD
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
      $("title").text().trim();

    let thumbnail = null;
    if (Array.isArray(videoData.thumbnailUrl)) {
      thumbnail = videoData.thumbnailUrl[0];
    } else {
      thumbnail =
        videoData.thumbnailUrl ||
        $('meta[property="og:image"]').attr("content") ||
        $('meta[name="thumb"]').attr("content") ||
        $('meta[name="thumbnail"]').attr("content") ||
        null;
    }

    let dlink =
      videoData.contentUrl ||
      $('meta[property="og:video"]').attr("content") ||
      $('meta[property="og:video:url"]').attr("content") ||
      $('meta[name="og:video"]').attr("content") ||
      null;

    let views = 0;
    if (videoData.interactionStatistic && videoData.interactionStatistic.userInteractionCount) {
      views = videoData.interactionStatistic.userInteractionCount;
    }
    if (!views) {
      const viewText = $(".video-page-meta__stats").first().text().trim();
      const m = viewText.match(/([\d.,]+)\s*[KM]?\s*views/i);
      views = m ? m[0] : viewText || 0;
    }

    let duration = videoData.duration || null;
    const durationText = $(".player-stats__duration, .video-page-meta__item").first().text().trim();
    if (!duration && durationText) duration = durationText;
    if (duration && /^PT/i.test(duration)) duration = isoToTime(duration);

    const tags = [];
    $(".video-page-tags a, .tags-list a, .video-tags a").each((index, element) => {
      const tag = $(element).text().trim();
      if (tag) tags.push(tag);
    });

    const description =
      videoData.description ||
      $('meta[property="og:description"]').attr("content") ||
      $('meta[name="description"]').attr("content") ||
      null;

    const idMatch = url.match(/\/videos\/([a-z0-9-]+)/i);
    const videoId = idMatch ? idMatch[1] : null;

    return res.json({
      status: true,
      owner: "@manaofc",
      data: {
        videoId,
        url,
        title: decodeHtml(title || ""),
        thumbnail: absoluteUrl(thumbnail),
        dlink: absoluteUrl(dlink),
        views,
        duration,
        description: decodeHtml(description || ""),
        tags: [...new Set(tags)],
      },
    });
  } catch (err) {
    console.error("XHAMSTER DETAILS ERROR:", err.message);
    return res.status(500).json({ status: false, message: "Details failed", error: err.message });
  }
});

module.exports = router;
