const express = require("express");
const app = express();

app.use("/xhamster", require("./scrapers/xhamster"));
app.use("/txxx", require("./scrapers/txxx"));
app.use("/tubeoffline", require("./scrapers/tubeoffline"));

app.get("/", (req, res) => {
  res.json({
    status: true,
    owner: "@manaofc",
    engine: "got-scraping (latest)",
    routes: {
      "GET /xhamster/search?q=keyword": "xHamster search (auto page rotation)",
      "GET /xhamster/download?url=<video url>": "xHamster video details + direct link",
      "GET /txxx/search?q=keyword": "Txxx search (auto page rotation)",
      "GET /txxx/download?url=<video url>": "Txxx video details + direct link",
      "GET /tubeoffline/download?url=<any video page url>&host=SITE": "Resolve download link via TubeOffline",
    },
    extra: "append &proxy=http://user:pass@ip:port to any route to route through a proxy",
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
