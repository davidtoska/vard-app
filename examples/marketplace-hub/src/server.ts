import { readFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSqliteAdapter } from "@srv/sql";
import { createServer } from "../gen/router.js";
import { authenticateRequest } from "./auth.js";
import { handlers } from "./handlers/index.js";
import { createDefaultPorts } from "./ports.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function createMarketplaceApp(dbPath = ":memory:") {
  const db = createSqliteAdapter(dbPath);
  const ddlPath = resolve(__dirname, "../gen/schema.sql");
  const ddl = await readFile(ddlPath, "utf8");
  await db.exec!(ddl);

  const server = createServer({
    db,
    authenticate: authenticateRequest,
    handlers,
    ports: createDefaultPorts(),
  });

  return { db, server };
}

async function start(): Promise<void> {
  const port = Number(process.env.PORT ?? "3000");
  const dbPath = process.env.DB_PATH ?? ":memory:";
  const { server } = await createMarketplaceApp(dbPath);

  const httpServer = createHttpServer(async (req, res) => {
    const url = `http://${req.headers.host ?? `localhost:${port}`}${req.url ?? "/"}`;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, item);
      } else if (v !== undefined) {
        headers.set(k, v);
      }
    }
    const method = req.method ?? "GET";
    const body = method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks);
    const webReq = new Request(url, { method, headers, body });
    const webRes = await server.fetch(webReq);

    res.statusCode = webRes.status;
    webRes.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const outBuf = Buffer.from(await webRes.arrayBuffer());
    res.end(outBuf);
  });

  httpServer.listen(port, () => {
    console.log(`Marketplace Hub listening on http://localhost:${port}`);
  });
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  start().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
