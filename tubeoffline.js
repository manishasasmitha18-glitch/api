const express = require("express");
const { gotScraping } = require("got-scraping");
const cheerio = require("cheerio");
const { decodeHtml } = require("./_common");

const router = express.Router();

const BASE_URL = "https://www.tubeoffline.com";

const constants = {
  BASE_URL,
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

// tubeoffline.com/downloadFrom.php එකෙන් video link resolve කරනවා
function parseResult(html) {
  const $ = cheerio.load(html);
  const links = [];

  $("a").each((index, element) => {
    const href = $(element).attr("href");
    const text = $(element).text().trim();
    if (!href) return;
    if (
      /\.(mp4|m3u8|webm|mov|avi)(\?|$)/i.test(href) ||
      /download/i.test(text) ||
      /video/i.test($(element).attr("class") || "")
    ) {
      links.push({
        label: decodeHtml(text || "Download"),
        url: absoluteUrl(href),
      });
    }
  });

  const title =
    $("h1").first().text().trim() ||
    $('meta[property="og:title"]').attr("content") ||
    $("title").text().trim();

  // de-dupe by url
  const unique = Array.from(new Map(links.map((l) => [l.url, l])).values());

  return { title: decodeHtml(title), links: unique };
}

// --------------------------------------------------
// RESOLVE VIA TUBEOFFLINE
// GET /download?url=<video page url>&host=XHAMSTER
// --------------------------------------------------
router.get("/download", async (req, res) => {
  try {
    const url = String(req.query.url || "").trim();
    if (!url) {
      return res.status(400).json({ status: false, message: "Missing url parameter ?url=" });
    }
    const proxyUrl = req.query.proxy ? String(req.query.proxy) : undefined;

    // host parameter එක optional - tubeoffline auto-detect කරයි
    const host = String(req.query.host || "").trim().toUpperCase();

    const target = `${BASE_URL}/downloadFrom.php?host=${encodeURIComponent(host)}&video=${encodeURIComponent(url)}`;

    let html = await fetchHtml(target, proxyUrl);
    let result = parseResult(html);

    // GET එකෙන් result නැත්නම් POST form එකක් විදිහට try කරනවා
    if (!result.links.length) {
      const postOptions = {
        url: `${BASE_URL}/downloadFrom.php`,
        method: "POST",
        headers: constants.headers,
        timeout: { request: 30000 },
        responseType: "text",
        form: { host, video: url },
      };
      if (proxyUrl) postOptions.proxyUrl = proxyUrl;
      const { body } = await gotScraping(postOptions);
      result = parseResult(body);
    }

    if (!result.links.length) {
      return res.status(404).json({
        status: false,
        message: "No download links found on TubeOffline (site layout may have changed)",
      });
    }

    return res.json({
      status: true,
      owner: "@manaofc",
      data: {
        source: url,
        title: result.title,
        result: result.links,
      },
    });
  } catch (err) {
    console.error("TUBEOFFLINE ERROR:", err.message);
    return res.status(500).json({ status: false, message: "TubeOffline resolve failed", error: err.message });
  }
});

module.exports = router;
