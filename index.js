const express = require("express");
const jilhub = require("./jilhub");
const proxy = require("./proxy");

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");
app.set("trust proxy", 1);

// Public JSON API. Restrict this in production if the API is private.
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", process.env.CORS_ORIGIN || "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Range");
  res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
  next();
});

app.use("/jilhub", jilhub);
app.use("/proxy", proxy);

app.get("/", (req, res) => {
  res.json({
    status: true,
    owner: "@manaofc",
    message: "Adult video API – Heroku-ready",
    endpoints: {
      jilhub: ["/jilhub/search?q=", "/jilhub/download?url="],
      proxy: "Use the signed proxy field returned by /jilhub/download",
    },
  });
});

app.use((req, res) => {
  res.status(404).json({ status: false, message: "Route not found" });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error("SERVER ERROR:", err);
  if (res.headersSent) return;
  res.status(500).json({ status: false, message: "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});
