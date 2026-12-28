import type { AuthResult, ClientId, Role } from "../gen/types.js";

export interface AuthTokenStore {
  sessions: Map<string, { actorId: string; role: Role }>;
  bearerTokens: Map<string, { actorId: string; role: Role }>;
  serviceApiKeys: Map<
    string,
    { actorId: string; role: Role; clientId: Extract<ClientId, "billing_service" | "triage_agent"> }
  >;
}

export function createDefaultTokenStore(): AuthTokenStore {
  return {
    sessions: new Map(),
    bearerTokens: new Map(),
    serviceApiKeys: new Map(),
  };
}

function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) return part.slice(idx + 1).trim();
  }
  return null;
}

/**
 * Resolves the caller's identity and client profile from the incoming request.
 * Supports:
 * - `clinic_web` (session cookie `clinic_session` or `X-Session-Id`)
 * - `patient_mobile` (Authorization: Bearer <token>)
 * - `billing_service` / `triage_agent` (X-API-Key: <key>)
 */
export function createAuthenticator(store: AuthTokenStore) {
  return async (req: Request): Promise<AuthResult | null> => {
    const apiKey = req.headers.get("x-api-key")?.trim();
    if (apiKey) {
      const entry = store.serviceApiKeys.get(apiKey);
      if (!entry) return null;
      const kind = entry.clientId === "triage_agent" ? "agent" : "service";
      return {
        actor: { id: entry.actorId, role: entry.role, kind },
        clientId: entry.clientId,
        authMethod: "api_key",
      };
    }

    const authHeader = req.headers.get("authorization");
    if (authHeader?.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      const entry = store.bearerTokens.get(token);
      if (!entry) return null;
      return {
        actor: { id: entry.actorId, role: entry.role, kind: "user" },
        clientId: "patient_mobile",
        authMethod: "bearer",
      };
    }

    const sessionId =
      req.headers.get("x-session-id")?.trim() ??
      parseCookieValue(req.headers.get("cookie"), "clinic_session");
    if (sessionId) {
      const entry = store.sessions.get(sessionId);
      if (!entry) return null;
      return {
        actor: { id: entry.actorId, role: entry.role, kind: "user" },
        clientId: "clinic_web",
        authMethod: "session",
      };
    }

    return null;
  };
}
