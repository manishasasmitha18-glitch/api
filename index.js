import express from "express";
import cors from "cors";
import xhamsterRouter from "./xhamster.js";
import txxxRouter from "./txxx.js";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable("x-powered-by");
app.set("trust proxy", true);
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

app.get("/", (_req, res) => {
  res.json({
    status: true,
    name: "adult-scraper-api",
    version: "1.1.0",
    endpoints: {
      health: "/health",
      xhamsterSearch: "/xhamster/search?q=keyword",
      xhamsterDownload: "/xhamster/download?url=https://xhamster.com/videos/...",
      txxxSearch: "/txxx/search?q=keyword",
      txxxDownload: "/txxx/download?url=https://txxx.com/videos/...",
    },
  });
});

app.get("/health", (_req, res) => {
  res.json({ status: true, service: "adult-scraper-api", uptime: process.uptime() });
});

app.use("/xhamster", xhamsterRouter);
app.use("/txxx", txxxRouter);

app.use((_req, res) => {
  res.status(404).json({ status: false, message: "Route not found" });
});

app.use((error, _req, res, _next) => {
  console.error("UNHANDLED ERROR:", error);
  res.status(500).json({
    status: false,
    message: "Internal server error",
    error: process.env.NODE_ENV === "production" ? undefined : error.message,
  });
});

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`adult-scraper-api listening on port ${PORT}`);
});

function shutdown(signal) {
  console.log(`${signal} received; shutting down`);
  server.close(() => process.exit(0));
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

export default app;
