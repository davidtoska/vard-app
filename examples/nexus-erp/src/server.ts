import { createSqliteAdapter, type DbAdapter, findSchemaDrift } from "@srv/sql";
import { createServer } from "../gen/router.js";
import { SQLITE_DDL } from "../gen/schema.js";
import { SRV_SPEC } from "../gen/views.js";
import { authenticateRequest } from "./auth.js";
import { nexusHandlers } from "./handlers/index.js";
import { createDefaultPorts } from "./ports.js";

export async function initializeSchema(db: DbAdapter): Promise<void> {
  await db.exec!(SQLITE_DDL);
  // The DDL only creates missing tables. Refuse to start on a database that needs a migration.
  const drift = await findSchemaDrift(db, SRV_SPEC);
  if (drift.length > 0) throw new Error(`Database schema is out of date:\n${drift.join("\n")}`);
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
