import express from "express";
import xhamsterRouter from "./xhamster.js";
import txxxRouter from "./txxx.js";

const app = express();

app.use("/xhamster", xhamsterRouter);
app.use("/txxx", txxxRouter);

app.get("/", (req, res) => {
  res.json({
    status: true,
    owner: "@manaofc",
    engine: "got-scraping",
    routes: {
      "GET /xhamster/search?q=keyword",
      "GET /xhamster/download?url=<video url>",
      "GET /txxx/search?q=keyword",
      "GET /txxx/download?url=<video url>",
    },
    extra: "append &proxy=http://user:pass@ip:port to any route to route through a proxy",
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
