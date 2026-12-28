import { createSqliteAdapter } from "@srv/sql";
import type { ServicePorts } from "../gen/handlers.js";
import { createServer } from "../gen/router.js";
import { SQLITE_DDL } from "../gen/schema.js";
import { type AuthTokenRegistry, createAuthenticator, createDefaultAuthRegistry } from "./auth.js";
import { handlers } from "./handlers/index.js";
import { createDefaultPorts } from "./ports.js";

export interface LedgerVaultServerOptions {
  dbPath?: string;
  authRegistry?: AuthTokenRegistry;
  ports?: ServicePorts;
}

export async function createLedgerVaultServer(options: LedgerVaultServerOptions = {}) {
  const db = createSqliteAdapter(options.dbPath ?? ":memory:");
  await db.exec!(SQLITE_DDL);

  const authRegistry = options.authRegistry ?? createDefaultAuthRegistry();
  const authenticate = createAuthenticator(authRegistry);
  const ports = options.ports ?? createDefaultPorts();

  const server = createServer({
    db,
    authenticate,
    handlers,
    ports,
  });

  return { db, server, authRegistry };
}
