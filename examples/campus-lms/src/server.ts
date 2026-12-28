import { once } from "node:events";
import { createSqliteAdapter, serveNode } from "@srv/sql";
import type { ServicePorts } from "../gen/handlers.js";
import { createServer as createSrvServer } from "../gen/router.js";
import { SQLITE_DDL } from "../gen/schema.js";
import { type AuthStore, createAuthenticator } from "./auth.js";
import { handlers } from "./handlers/index.js";

export function createCampusLmsApp(options?: {
  dbPath?: string;
  authStore?: AuthStore;
  ports?: ServicePorts;
}) {
  const db = createSqliteAdapter(options?.dbPath ?? ":memory:");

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
      await db.exec?.(SQLITE_DDL);
    },
  };
}

export async function startServer(port = Number(process.env.PORT ?? 3001)) {
  const app = createCampusLmsApp({
    dbPath: process.env.DATABASE_PATH ?? ":memory:",
  });
  await app.init();

  const server = serveNode(app.srv, { port });
  await once(server, "listening");

  return { server, app };
}
