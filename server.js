import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const files = new Set([
  "index.html",
  "app.js",
  "worker.js",
  "style.css",
  "models.js",
  "evaluate.js",
  "borders.json",
  "map.js",
]);
const types = {
  js: "text/javascript",
  json: "application/json",
  html: "text/html",
  css: "text/css",
  csv: "text/csv",
};
const port = Number(process.env.PORT || 4173);
const server = createServer(async (req, res) => {
  if (req.url === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }
  const name = req.url === "/" ? "index.html" : req.url.slice(1);
  const file = files.has(name)
    ? "web/" + name
    : name === "new-england.csv"
      ? "data/" + name
      : null;
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!file || req.method !== "GET") {
    res.writeHead(404);
    res.end();
    return;
  }
  try {
    const body = await readFile(new URL(file, import.meta.url));
    res.writeHead(200, {
      "Content-Type": types[name.split(".").pop()] + "; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(body);
  } catch {
    res.writeHead(500);
    res.end("Missing local file");
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log("Fieldcheck at http://127.0.0.1:" + server.address().port),
);
