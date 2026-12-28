import { createSqliteAdapter } from "@srv/sql";
import type { ServicePorts } from "../gen/handlers.js";
import { createServer } from "../gen/router.js";
import { type AuthTokenRecord, createAuthenticator } from "./auth.js";
import { handlers } from "./handlers/index.js";
import { createDefaultPorts } from "./ports.js";

export interface FleetDispatchServerOptions {
  dbPath?: string;
  tokens?: Map<string, AuthTokenRecord>;
  ports?: ServicePorts;
}

export function createFleetDispatchServer(options: FleetDispatchServerOptions = {}) {
  const db = createSqliteAdapter(options.dbPath ?? ":memory:");
  const authenticate = createAuthenticator(options.tokens ?? new Map());
  const ports = options.ports ?? createDefaultPorts();

  const server = createServer({
    db,
    authenticate,
    handlers,
    ports,
  });

  return { db, server };
}
