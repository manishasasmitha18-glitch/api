import express from "express";
import xhamsterRouter from "./xhamster.js";
import txxxRouter from "./txxx.js";
import tubeofflineRouter from "./tubeoffline.js";

const app = express();

app.use("/xhamster", xhamsterRouter);
app.use("/txxx", txxxRouter);
app.use("/tubeoffline", tubeofflineRouter);

app.get("/", (req, res) => {
  res.json({
    status: true,
    owner: "@manaofc",
    engine: "got-scraping (latest, ESM)",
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
