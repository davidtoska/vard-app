import type { ActorKind, ActorRole, AuthMethod, AuthResult, ClientId } from "../gen/types.js";

const VALID_ROLES = new Set<string>(["buyer", "seller", "moderator", "support", "admin"]);
const VALID_CLIENTS: Record<string, { auth: AuthMethod; actor_kind: ActorKind }> = {
  storefront_public: { auth: "none", actor_kind: "anonymous" },
  buyer_mobile: { auth: "bearer", actor_kind: "user" },
  seller_web: { auth: "session", actor_kind: "user" },
  support_agent: { auth: "api_key", actor_kind: "agent" },
};

/**
 * Header-based authenticator for local/development servers.
 * Returns null when no credentials are supplied so anonymous storefront routes
 * fall back cleanly to the `storefront_public` client while protected routes fail closed.
 */
export async function authenticateRequest(req: Request): Promise<AuthResult | null> {
  const bearer = req.headers.get("authorization");
  const apiKey = req.headers.get("x-api-key");
  const sessionCookie = req.headers.get("x-session-user");
  const roleHeader = req.headers.get("x-user-role") ?? "buyer";
  const clientHeader = req.headers.get("x-client-id");

  if (!bearer && !apiKey && !sessionCookie) {
    return null;
  }

  let clientId: ClientId;
  let userId: string | null = null;
  let authMethod: AuthMethod;
  let kind: ActorKind;

  if (apiKey) {
    clientId = "support_agent";
    authMethod = "api_key";
    kind = "agent";
    userId = apiKey;
  } else if (bearer?.toLowerCase().startsWith("bearer ")) {
    clientId = (
      clientHeader && clientHeader in VALID_CLIENTS ? clientHeader : "buyer_mobile"
    ) as ClientId;
    authMethod = "bearer";
    kind = "user";
    userId = bearer.slice(7).trim() || null;
  } else if (sessionCookie) {
    clientId = (
      clientHeader && clientHeader in VALID_CLIENTS ? clientHeader : "seller_web"
    ) as ClientId;
    authMethod = "session";
    kind = "user";
    userId = sessionCookie.trim() || null;
  } else {
    return null;
  }

  if (!userId) return null;
  const role: ActorRole = VALID_ROLES.has(roleHeader) ? (roleHeader as ActorRole) : "buyer";

  return {
    actor: { id: userId, role, kind },
    clientId,
    authMethod,
  };
}
