import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createApp, openDatabase } from "../gen/app.ts";
import { authenticate } from "./auth.ts";
import { createLocalPorts } from "./ports.ts";

const vard = createApp({
  db: openDatabase(process.env.DATABASE ?? "data/vetclinic.db"),
  authenticate,
  prefix: "/api",
  ports: createLocalPorts().ports,
  // Events are stored with the changes. Send them on from here: throw to get one again.
  onEvent: (event) => console.log("event", event.name, event.payload),
});

const server = new Hono();
server.use("/api/*", cors());
server.get("/health", (c) => c.json({ ok: true, service: "vetclinic" }));
server.route("/", vard.hono);

const distWeb = fileURLToPath(new URL("../dist/web", import.meta.url));
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".json": "application/json",
  ".woff2": "font/woff2",
};
if (existsSync(distWeb)) {
  server.get("*", (c) => {
    const raw = new URL(c.req.url).pathname;
    if (raw.startsWith("/api/")) return c.notFound();
    const target = resolve(distWeb, raw === "/" ? "index.html" : raw.slice(1));
    if (target.startsWith(distWeb + sep) && existsSync(target) && statSync(target).isFile()) {
      const contentType = MIME[extname(target)] ?? "application/octet-stream";
      return new Response(Uint8Array.from(readFileSync(target)), {
        headers: { "Content-Type": contentType },
      });
    }
    return new Response(Uint8Array.from(readFileSync(resolve(distWeb, "index.html"))), {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  });
}

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: server.fetch, port }, (info) => {
  console.log(`VetClinic is running at http://localhost:${info.port}`);
});
