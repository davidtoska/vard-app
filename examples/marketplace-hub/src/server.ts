import { createSqliteAdapter, serveNode } from "@srv/sql";
import { createServer } from "../gen/router.js";
import { SQLITE_DDL } from "../gen/schema.js";
import { authenticateRequest } from "./auth.js";
import { handlers } from "./handlers/index.js";
import { createDefaultPorts } from "./ports.js";

export async function createMarketplaceApp(dbPath = ":memory:") {
  const db = createSqliteAdapter(dbPath);
  await db.exec!(SQLITE_DDL);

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

  serveNode(server, { port }).once("listening", () => {
    console.log(`Marketplace Hub listening on http://localhost:${port}`);
  });
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  start().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
