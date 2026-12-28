import { existsSync, readFileSync } from "node:fs";
import { serveNode } from "@srv/sql";
import { createTaskHubApp } from "./server.js";

const port = Number(process.env.PORT ?? 3000);

// Runs from both src/ and dist/src/.
const indexUrl = ["../clients/web-ui/index.html", "../../clients/web-ui/index.html"]
  .map((rel) => new URL(rel, import.meta.url))
  .find((url) => existsSync(url));
if (!indexUrl) throw new Error("clients/web-ui/index.html not found");
const indexHtml = readFileSync(indexUrl, "utf8");

const { db, server } = await createTaskHubApp({
  dbPath: process.env.DB_PATH ?? ":memory:",
  seed: true,
});

const httpServer = serveNode(
  {
    async fetch(req) {
      const { pathname } = new URL(req.url);
      if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        return new Response(indexHtml, {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      return server.fetch(req);
    },
  },
  { port, host: process.env.HOST },
);
httpServer.once("listening", () => {
  console.log(`TaskHub srv/1 server running at http://localhost:${port}`);
});

process.once("SIGTERM", () => {
  httpServer.close(() => void db.close());
});
