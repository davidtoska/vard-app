import type { DbAdapter } from "@srv/sql";
import type { ServicePorts } from "../gen/handlers.js";
import { createServer } from "../gen/router.js";
import { type AuthTokenStore, createAuthenticator, createDefaultTokenStore } from "./auth.js";
import { handlers } from "./handlers/index.js";
import { createDefaultPorts } from "./ports.js";

export interface ClinicCareServerOptions {
  db: DbAdapter;
  tokenStore?: AuthTokenStore;
  ports?: ServicePorts;
}

export function createClinicCareServer(options: ClinicCareServerOptions) {
  const tokenStore = options.tokenStore ?? createDefaultTokenStore();
  const ports = options.ports ?? createDefaultPorts();
  const server = createServer({
    db: options.db,
    authenticate: createAuthenticator(tokenStore),
    handlers,
    ports,
  });

  return {
    server,
    tokenStore,
    ports,
  };
}
