import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createApp, openDatabase } from "../gen/app.ts";
import { authenticate } from "./auth.ts";

const db = openDatabase(process.env.DATABASE ?? "data/helpdesk.db");
const vard = createApp({
  db,
  authenticate,
  prefix: "/api",
  ports: {
    Mail: {
      // Replace with a real mail service.
      sendMail: (mail) => {
        console.log("mail", mail.to, mail.subject);
        return { accepted: true };
      },
    },
  },
  // Events are stored with the changes. Send them on from here: throw to get one again.
  onEvent: (event) => console.log("event", event.name, event.payload),
});

// The first user is not made by a command, since nobody may run one yet. HELPDESK_ADMIN is
// "<name> <e-mail>": that user is stored when the service has no users, and signs in as an admin
// through src/auth.ts.
const firstAdmin = process.env.HELPDESK_ADMIN?.match(/^(.+) (\S+@\S+)$/);
if (firstAdmin && db.prepare(`SELECT 1 FROM "User" LIMIT 1`).get() === undefined) {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO "User" ("id", "created_at", "updated_at", "version", "name", "email") VALUES (?, ?, ?, 1, ?, ?)`,
  ).run(id, now, now, firstAdmin[1]!, firstAdmin[2]!);
  console.log(`Stored the first user ${id}. Sign in with the role admin.`);
}

const server = new Hono();
server.use("/api/*", cors());
server.get("/health", (c) => c.json({ ok: true, service: "helpdesk" }));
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
  console.log(`Helpdesk is running at http://localhost:${info.port}`);
});
