// Prosty serwer statyczny pod prefiksem /trycho-notes/ (symuluje GitHub Pages dla repozytorium o tej nazwie)
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "../frontend");
const PREFIX = "/trycho-notes/";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".ttf": "font/ttf" };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (!p.startsWith(PREFIX)) { res.writeHead(404); return res.end("not found"); }
  p = p.slice(PREFIX.length) || "index.html";
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end("404"); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(8099, () => console.log("http://localhost:8099" + PREFIX));
