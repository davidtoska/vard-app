import type { AuthResult, ClientId, Role } from "../gen/types.js";

export interface SessionRecord {
  userId: string;
  role: Role;
  clientId: ClientId;
}

export interface ApiKeyRecord {
  actorId: string;
  role: Role;
  clientId: ClientId;
  authMethod: "api_key";
  kind: "service" | "agent";
}

export interface AuthStore {
  sessions: Map<string, SessionRecord>;
  bearerTokens: Map<string, SessionRecord>;
  apiKeys: Map<string, ApiKeyRecord>;
}

export function createAuthenticator(store: AuthStore) {
  return async (req: Request): Promise<AuthResult | null> => {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice("Bearer ".length).trim();
      const rec = store.bearerTokens.get(token);
      if (rec) {
        return {
          actor: { id: rec.userId, role: rec.role, kind: "user" },
          clientId: rec.clientId,
          authMethod: "bearer",
        };
      }
      return null;
    }

    const apiKey = req.headers.get("x-api-key");
    if (apiKey) {
      const rec = store.apiKeys.get(apiKey.trim());
      if (rec) {
        return {
          actor: { id: rec.actorId, role: rec.role, kind: rec.kind },
          clientId: rec.clientId,
          authMethod: rec.authMethod,
        };
      }
      return null;
    }

    const cookie = req.headers.get("cookie") ?? "";
    const match = /(?:^|;\s*)srv_session=([^;]+)/.exec(cookie);
    if (match?.[1]) {
      const rec = store.sessions.get(match[1].trim());
      if (rec) {
        return {
          actor: { id: rec.userId, role: rec.role, kind: "user" },
          clientId: rec.clientId,
          authMethod: "session",
        };
      }
    }

    return null;
  };
}
