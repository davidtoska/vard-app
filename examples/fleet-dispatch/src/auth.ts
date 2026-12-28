import type { ActorKind, AuthMethod, AuthResult, ClientId, Role } from "../gen/types.js";

export interface AuthTokenRecord {
  actorId: string;
  role: Role;
  kind: ActorKind;
  clientId: ClientId;
  authMethod: AuthMethod;
}

const VALID_ROLES = new Set<Role>(["driver", "dispatcher", "mechanic", "safety_auditor", "admin"]);

/**
 * Resolves caller identity and client profile strictly from request headers.
 * Never falls back to an implicit default actor or weakens client checks.
 */
export function createAuthenticator(tokens: Map<string, AuthTokenRecord>) {
  return async (req: Request): Promise<AuthResult | null> => {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice("Bearer ".length).trim();
      const record = tokens.get(token);
      if (record && record.authMethod === "bearer" && VALID_ROLES.has(record.role)) {
        return {
          actor: { id: record.actorId, role: record.role, kind: record.kind },
          clientId: record.clientId,
          authMethod: "bearer",
        };
      }
      return null;
    }

    const apiKey = req.headers.get("x-api-key");
    if (apiKey) {
      const record = tokens.get(apiKey.trim());
      if (record && record.authMethod === "api_key" && VALID_ROLES.has(record.role)) {
        return {
          actor: { id: record.actorId, role: record.role, kind: record.kind },
          clientId: record.clientId,
          authMethod: "api_key",
        };
      }
      return null;
    }

    const cookie = req.headers.get("cookie");
    if (cookie) {
      const match = cookie
        .split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith("srv_session="));
      if (match) {
        const sessionId = match.slice("srv_session=".length).trim();
        const record = tokens.get(sessionId);
        if (record && record.authMethod === "session" && VALID_ROLES.has(record.role)) {
          return {
            actor: { id: record.actorId, role: record.role, kind: record.kind },
            clientId: record.clientId,
            authMethod: "session",
          };
        }
      }
    }

    return null;
  };
}
