import type { AuthMethod, AuthResult, ClientId, Role } from "../gen/types.js";

export interface TokenRecord {
  userId: string;
  role: Role;
  kind: AuthResult["actor"]["kind"];
  clientId: ClientId;
  authMethod: AuthMethod;
}

export const DEMO_TOKENS: Record<string, TokenRecord> = {
  "sess-admin-web": {
    userId: "u-admin",
    role: "admin",
    kind: "user",
    clientId: "web",
    authMethod: "session",
  },
  "sess-admin-panel": {
    userId: "u-admin",
    role: "admin",
    kind: "user",
    clientId: "admin",
    authMethod: "session",
  },
  "sess-member-web": {
    userId: "u-member",
    role: "member",
    kind: "user",
    clientId: "web",
    authMethod: "session",
  },
  "sess-member-admin": {
    userId: "u-member",
    role: "member",
    kind: "user",
    clientId: "admin",
    authMethod: "session",
  },
  "sess-viewer-web": {
    userId: "u-viewer",
    role: "viewer",
    kind: "user",
    clientId: "web",
    authMethod: "session",
  },
  "bearer-member-mobile": {
    userId: "u-member",
    role: "member",
    kind: "user",
    clientId: "mobile",
    authMethod: "bearer",
  },
  "apikey-agent-mcp": {
    userId: "u-agent",
    role: "member",
    kind: "agent",
    clientId: "mcp_agent",
    authMethod: "api_key",
  },
};

export async function authenticateRequest(req: Request): Promise<AuthResult | null> {
  const apiKey = req.headers.get("x-api-key");
  if (apiKey) {
    const rec = DEMO_TOKENS[apiKey];
    if (rec?.authMethod !== "api_key") return null;
    return {
      actor: { id: rec.userId, role: rec.role, kind: rec.kind },
      clientId: rec.clientId,
      authMethod: rec.authMethod,
    };
  }

  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const rec = DEMO_TOKENS[token];
    if (rec?.authMethod !== "bearer") return null;
    return {
      actor: { id: rec.userId, role: rec.role, kind: rec.kind },
      clientId: rec.clientId,
      authMethod: rec.authMethod,
    };
  }

  const sessionToken = req.headers.get("x-session-token");
  if (sessionToken) {
    const rec = DEMO_TOKENS[sessionToken];
    if (rec?.authMethod !== "session") return null;
    return {
      actor: { id: rec.userId, role: rec.role, kind: rec.kind },
      clientId: rec.clientId,
      authMethod: rec.authMethod,
    };
  }

  return null;
}
