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
    role: "sys_admin",
    kind: "user",
    clientId: "erp_web",
    authMethod: "session",
  },
  "sess-hr-web": {
    userId: "u-hr",
    role: "hr_manager",
    kind: "user",
    clientId: "erp_web",
    authMethod: "session",
  },
  "sess-finance-web": {
    userId: "u-finance",
    role: "finance_controller",
    kind: "user",
    clientId: "erp_web",
    authMethod: "session",
  },
  "sess-sales-web": {
    userId: "u-sales",
    role: "sales_rep",
    kind: "user",
    clientId: "erp_web",
    authMethod: "session",
  },
  "sess-warehouse-web": {
    userId: "u-warehouse",
    role: "warehouse_ops",
    kind: "user",
    clientId: "erp_web",
    authMethod: "session",
  },
  "sess-employee-web": {
    userId: "u-employee",
    role: "employee",
    kind: "user",
    clientId: "erp_web",
    authMethod: "session",
  },
  "sess-outsider-web": {
    userId: "u-outsider",
    role: "employee",
    kind: "user",
    clientId: "erp_web",
    authMethod: "session",
  },
  "bearer-sales-mobile": {
    userId: "u-sales",
    role: "sales_rep",
    kind: "user",
    clientId: "field_mobile",
    authMethod: "bearer",
  },
  "bearer-warehouse-mobile": {
    userId: "u-warehouse",
    role: "warehouse_ops",
    kind: "user",
    clientId: "field_mobile",
    authMethod: "bearer",
  },
  "apikey-worker": {
    userId: "u-worker",
    role: "finance_controller",
    kind: "service",
    clientId: "integration_worker",
    authMethod: "api_key",
  },
  "apikey-copilot": {
    userId: "u-copilot",
    role: "sales_rep",
    kind: "agent",
    clientId: "copilot_agent",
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
