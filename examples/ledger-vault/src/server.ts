import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSqliteAdapter } from "@srv/sql";
import type { ServicePorts } from "../gen/handlers.js";
import { createServer } from "../gen/router.js";
import { type AuthTokenRegistry, createAuthenticator, createDefaultAuthRegistry } from "./auth.js";
import { handlers } from "./handlers/index.js";
import { createDefaultPorts } from "./ports.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface LedgerVaultServerOptions {
  dbPath?: string;
  authRegistry?: AuthTokenRegistry;
  ports?: ServicePorts;
}

export async function createLedgerVaultServer(options: LedgerVaultServerOptions = {}) {
  const db = createSqliteAdapter(options.dbPath ?? ":memory:");
  const ddlPath = resolve(__dirname, "../gen/schema.sqlite.sql");
  const ddl = readFileSync(ddlPath, "utf8");
  await db.exec!(ddl);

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
