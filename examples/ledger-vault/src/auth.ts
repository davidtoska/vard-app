import type { AuthResult, Role } from "../gen/types.js";

export interface AuthTokenRegistry {
  sessions: Map<string, { userId: string; role: Role }>;
  bearerTokens: Map<string, { userId: string; role: Role }>;
  serviceApiKeys: Map<string, { serviceId: string; role: Role }>;
  agentApiKeys: Map<string, { agentId: string; role: Role }>;
}

export function createDefaultAuthRegistry(): AuthTokenRegistry {
  return {
    sessions: new Map(),
    bearerTokens: new Map(),
    serviceApiKeys: new Map(),
    agentApiKeys: new Map(),
  };
}

export function createAuthenticator(registry: AuthTokenRegistry) {
  return async (req: Request): Promise<AuthResult | null> => {
    const apiKey = req.headers.get("x-api-key");
    if (apiKey) {
      const svc = registry.serviceApiKeys.get(apiKey);
      if (svc) {
        return {
          actor: { id: svc.serviceId, role: svc.role, kind: "service" },
          clientId: "settlement_service",
          authMethod: "api_key",
        };
      }
      const agent = registry.agentApiKeys.get(apiKey);
      if (agent) {
        return {
          actor: { id: agent.agentId, role: agent.role, kind: "agent" },
          clientId: "advisory_agent",
          authMethod: "api_key",
        };
      }
      return null;
    }

    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice("Bearer ".length).trim();
      const user = registry.bearerTokens.get(token);
      if (user) {
        return {
          actor: { id: user.userId, role: user.role, kind: "user" },
          clientId: "exec_mobile",
          authMethod: "bearer",
        };
      }
      return null;
    }

    const sessionId = req.headers.get("x-session-id");
    if (sessionId) {
      const user = registry.sessions.get(sessionId);
      if (user) {
        return {
          actor: { id: user.userId, role: user.role, kind: "user" },
          clientId: "treasury_web",
          authMethod: "session",
        };
      }
      return null;
    }

    return null;
  };
}
