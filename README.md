# Adult Scraper API — xHamster / Txxx / TubeOffline

xvideos.js code එකේම structure එක, `got-scraping` **v4.x (latest)** engine එකෙන්.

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

## Notes
- xHamster: search URL `xhamster.com/search/<q>?page=N`, details from JSON-LD VideoObject
- Txxx: same network as xvideos → same `.thumb-block` selectors work
- TubeOffline is a 3rd-party resolver — its layout changes often, so the parser tries
  GET first, then POST form fallback
