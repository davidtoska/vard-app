import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTaskHubApp } from "./server.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 3000);

const { server } = await createTaskHubApp({
  dbPath: process.env.DB_PATH ?? ":memory:",
  seed: true,
});
const indexHtml = readFileSync(join(__dirname, "../clients/web-ui/index.html"), "utf8");

const httpServer = createHttpServer(async (req, res) => {
  const url = `http://${req.headers.host ?? `localhost:${port}`}${req.url ?? "/"}`;

  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(indexHtml);
    return;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  }

  const fetchReq = new Request(url, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
  });

  const fetchRes = await server.fetch(fetchReq);
  const resHeaders: Record<string, string> = {};
  fetchRes.headers.forEach((v, k) => {
    resHeaders[k] = v;
  });
  res.writeHead(fetchRes.status, resHeaders);
  const buf = Buffer.from(await fetchRes.arrayBuffer());
  res.end(buf);
});

httpServer.listen(port, () => {
  console.log(`TaskHub srv/1 server running at http://localhost:${port}`);
});
