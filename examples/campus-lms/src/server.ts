import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSqliteAdapter } from "@srv/sql";
import type { ServicePorts } from "../gen/handlers.js";
import { createServer as createSrvServer } from "../gen/router.js";
import { type AuthStore, createAuthenticator } from "./auth.js";
import { handlers } from "./handlers/index.js";

export function createCampusLmsApp(options?: {
  dbPath?: string;
  authStore?: AuthStore;
  ports?: ServicePorts;
}) {
  const db = createSqliteAdapter(options?.dbPath ?? ":memory:");
  const here = dirname(fileURLToPath(import.meta.url));
  const ddlPath = resolve(here, "../gen/schema.sqlite.sql");
  const ddl = readFileSync(ddlPath, "utf8");

  const authStore: AuthStore = options?.authStore ?? {
    sessions: new Map(),
    bearerTokens: new Map(),
    apiKeys: new Map(),
  };

  const ports: ServicePorts = options?.ports ?? {
    NotificationPort: {
      async sendEmail() {
        return { sent: true };
      },
    },
  };

  const srv = createSrvServer({
    db,
    authenticate: createAuthenticator(authStore),
    handlers,
    ports,
  });

  return {
    db,
    authStore,
    ports,
    srv,
    async init() {
      await db.exec?.(ddl);
    },
  };
}

export async function startServer(port = Number(process.env.PORT ?? 3001)) {
  const app = createCampusLmsApp({
    dbPath: process.env.DATABASE_PATH ?? ":memory:",
  });
  await app.init();

  const server = createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    }
    const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      headers.set(k, Array.isArray(v) ? v.join(", ") : v);
    }
    const webReq = new Request(url, {
      method: req.method ?? "GET",
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });
    const webRes = await app.srv.fetch(webReq);
    res.statusCode = webRes.status;
    webRes.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const buf = Buffer.from(await webRes.arrayBuffer());
    res.end(buf);
  });

  await new Promise<void>((resolveListen) => {
    server.listen(port, resolveListen);
  });

  return { server, app };
}
