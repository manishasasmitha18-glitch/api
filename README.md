# Adult Scraper API — xHamster / Txxx / TubeOffline

xvideos.js code එකේම structure එක, `got-scraping` **v4.x (latest)** engine එකෙන්.
**Project එක ESM** — got-scraping v4 CommonJS `require()` support කරන්නේ නෑ
(`ERR_PACKAGE_PATH_NOT_EXPORTED` error එක ඒකයි). `"type": "module"` + `import` syntax use කරලා තියෙනවා.

## Install & Run

```bash
npm install
npm start
# API: http://localhost:3000
```

## Routes

| Route | Description |
|---|---|
| `GET /xhamster/search?q=keyword` | xHamster search (same keyword = auto next page) |
| `GET /xhamster/download?url=<video url>` | title, thumbnail, dlink, views, duration, tags |
| `GET /txxx/search?q=keyword` | Txxx search (auto page rotation) |
| `GET /txxx/download?url=<video url>` | same JSON shape as xvideos /download |
| `GET /tubeoffline/download?url=<video page url>&host=XHAMSTER` | TubeOffline resolve (GET + POST fallback) |

## Proxy

Any route එකට append කරන්න:
```
&proxy=http://user:pass@proxy_ip:port
```

## Fix for the old error

```
Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: No "exports" main defined in got-scraping/package.json
```
→ got-scraping v4+ ESM-only. මේ project එක `"type": "module"` නිසා ඒ error එක එන්නේ නෑ.
CommonJS එකේම ඉන්න ඕන නම් alternative: `const { gotScraping } = await import("got-scraping");`

## Notes
- xHamster: search URL `xhamster.com/search/<q>?page=N`, details from JSON-LD VideoObject
- Txxx: same network as xvideos → same `.thumb-block` selectors work
- TubeOffline is a 3rd-party resolver — its layout changes often, so the parser tries GET first, then POST form fallback
