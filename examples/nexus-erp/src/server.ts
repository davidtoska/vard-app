import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createSqliteAdapter, type DbAdapter } from "@srv/sql";
import { createServer } from "../gen/router.js";
import { authenticateRequest } from "./auth.js";
import { nexusHandlers } from "./handlers/index.js";
import { createDefaultPorts } from "./ports.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function initializeSchema(db: DbAdapter): Promise<void> {
  const schemaPath = join(__dirname, "../gen/schema.sqlite.sql");
  const ddl = readFileSync(schemaPath, "utf8");
  await db.exec!(ddl);
}

export async function createNexusErpApp(options: { dbPath?: string } = {}) {
  const db = createSqliteAdapter(options.dbPath ?? ":memory:");
  await initializeSchema(db);
  const server = createServer({
    db,
    authenticate: authenticateRequest,
    handlers: nexusHandlers,
    ports: createDefaultPorts(),
  });
  return { db, server };
}
