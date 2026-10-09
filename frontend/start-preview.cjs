// Serve the included production build and proxy the existing Express API.
// No extra packages are needed. Run: node start-preview.cjs
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "dist");
const upstream = new URL(
  process.env.API_PROXY_TARGET || "http://localhost:5001",
);
const transport = upstream.protocol === "https:" ? require("node:https") : http;
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".csv": "text/csv; charset=utf-8",
  ".png": "image/png",
};
http
  .createServer((req, res) => {
    if (req.url === "/api" || req.url.startsWith("/api/")) {
      const proxy = transport.request(
        {
          hostname: upstream.hostname,
          port: upstream.port || (upstream.protocol === "https:" ? 443 : 80),
          method: req.method,
          path: req.url,
          headers: { ...req.headers, host: upstream.host },
        },
        (reply) => {
          res.writeHead(reply.statusCode, reply.headers);
          reply.pipe(res);
        },
      );
      proxy.setTimeout(20000, () =>
        proxy.destroy(new Error("Backend timeout")),
      );
      proxy.on("error", () => {
        if (!res.headersSent)
          res.writeHead(502, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            message:
              "Cannot connect to the backend. Start Express on the configured API port.",
          }),
        );
      });
      req.pipe(proxy);
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
    } catch {
      res.writeHead(400);
      res.end("Invalid path");
      return;
    }
    let file = path.resolve(root, "." + pathname);
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (pathname === "/") file = path.join(root, "index.html");
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      if (path.extname(pathname)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      file = path.join(root, "index.html");
    }
    if (!fs.existsSync(file)) {
      res.writeHead(503);
      res.end("Build missing. Run npm install and npm run build.");
      return;
    }
    res.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    fs.createReadStream(file).pipe(res);
  })
  .listen(Number(process.env.FRONTEND_PORT || 5173), "127.0.0.1", () =>
    console.log(
      "The Matrix frontend: http://localhost:" +
        (process.env.FRONTEND_PORT || 5173),
    ),
  );
