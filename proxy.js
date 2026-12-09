const express = require("express");
const crypto = require("crypto");

const router = express.Router();

// Keep this secret private in production:
//   heroku config:set PROXY_SECRET="a-long-random-string"
const PROXY_SECRET = process.env.PROXY_SECRET || crypto.randomBytes(32).toString("hex");
const OPEN_PROXY = process.env.PROXY_OPEN === "true";

let gotScraping;
async function getGot() {
  if (!gotScraping) gotScraping = (await import("got-scraping")).gotScraping;
  return gotScraping;
}

function normalizeTarget(value) {
  const url = new URL(String(value || ""));
  if (!/^https?:$/i.test(url.protocol)) throw new Error("Only HTTP and HTTPS URLs are supported");
  return url.toString();
}

function signatureFor(target) {
  return crypto.createHmac("sha256", PROXY_SECRET).update(target).digest("base64url");
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Internal helper used by /jilhub/download. The signature prevents strangers
// from turning this endpoint into an unrestricted public proxy.
function makeProxyUrl(req, target) {
  const normalized = normalizeTarget(target);
  const sig = signatureFor(normalized);
  return `/proxy?url=${encodeURIComponent(normalized)}&sig=${encodeURIComponent(sig)}`;
}

function copyHeader(response, res, name) {
  const value = response.headers[name];
  if (value !== undefined) res.setHeader(name, value);
}

async function streamTarget(req, res, target, depth = 0) {
  if (depth > 3) {
    return res.status(502).json({ status: false, message: "Too many redirects" });
  }

  const got = await getGot();
  const headers = {
    Accept: "*/*",
    Referer: "https://jilhub.org/",
  };
  if (req.headers.range) headers.Range = req.headers.range;
  if (req.headers["if-modified-since"]) headers["If-Modified-Since"] = req.headers["if-modified-since"];

  const response = got.stream(target, {
    method: req.method === "HEAD" ? "HEAD" : "GET",
    headers,
    timeout: { request: 30000 },
    retry: { limit: 1 },
    followRedirect: false,
    decompress: false,
  });

  let settled = false;
  response.once("response", (incoming) => {
    settled = true;
    const statusCode = incoming.statusCode || 502;

    if ([301, 302, 303, 307, 308].includes(statusCode)) {
      try {
        const redirect = new URL(incoming.headers.location || "", target).toString();
        // Signed URLs may follow redirects, but only on the same hostname unless
        // you explicitly enable PROXY_OPEN=true (not recommended on a public app).
        if (!OPEN_PROXY && new URL(redirect).hostname !== new URL(target).hostname) {
          response.destroy();
          return res.status(502).json({ status: false, message: "Cross-host redirect blocked" });
        }
        response.resume();
        return streamTarget(req, res, redirect, depth + 1);
      } catch (err) {
        response.destroy();
        return res.status(502).json({ status: false, message: "Invalid redirect" });
      }
    }

    if (statusCode >= 400) {
      response.resume();
      return res.status(statusCode).json({ status: false, message: `Target returned ${statusCode}` });
    }

    res.status(statusCode);
    copyHeader(incoming, res, "content-type");
    copyHeader(incoming, res, "content-length");
    copyHeader(incoming, res, "content-range");
    copyHeader(incoming, res, "accept-ranges");
    copyHeader(incoming, res, "etag");
    copyHeader(incoming, res, "last-modified");

    if (req.method === "HEAD") {
      response.resume();
      return res.end();
    }

    response.pipe(res);
  });

  response.once("error", (err) => {
    console.error("PROXY ERROR:", err.message);
    if (!settled && !res.headersSent) {
      return res.status(502).json({ status: false, message: "Proxy request failed", error: err.message });
    }
    if (!res.destroyed) res.destroy(err);
  });
}

async function handleProxy(req, res) {
  try {
    const target = normalizeTarget(req.query.url);
    const sig = String(req.query.sig || "");

    if (!OPEN_PROXY && !safeEqual(sig, signatureFor(target))) {
      return res.status(403).json({
        status: false,
        message: "Invalid proxy signature. Use the proxy URL returned by /jilhub/download.",
      });
    }

    await streamTarget(req, res, target);
  } catch (err) {
    console.error("PROXY ERROR:", err.message);
    if (!res.headersSent) {
      return res.status(400).json({ status: false, message: "Invalid proxy URL", error: err.message });
    }
  }
}

router.get("/", handleProxy);
router.head("/", handleProxy);

module.exports = router;
module.exports.makeProxyUrl = makeProxyUrl;
