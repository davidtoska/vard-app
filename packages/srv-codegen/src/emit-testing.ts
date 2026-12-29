import type { SrvSpec } from "@srv/format";
import { GENERATED_HEADER } from "./util.js";

export function emitTesting(spec: SrvSpec): string {
  const hasPorts = Boolean(spec.ports && Object.keys(spec.ports).length > 0);
  const portsImport = hasPorts ? ", ServicePorts" : "";
  const portsField = hasPorts ? "  ports: ServicePorts;\n" : "";
  const portsArg = hasPorts ? "    ports: config.ports,\n" : "";
  const hasUser = Object.hasOwn(spec.entities, "User");
  const userDefaultRole = spec.auth.default_role;

  const seedUserMethod = hasUser
    ? `    async seedUser(u: Partial<Record<string, unknown>> & { id?: string; email: string; name: string; role?: Role }) {
      const userEnt = SRV_SPEC.entities.User!;
      const now = new Date().toISOString();
      const row: Record<string, unknown> = { ...u };
      if (!row.id) row.id = generateUuidV7();
      if (!row.role) row.role = ${JSON.stringify(userDefaultRole)};
      for (const [fname, fdef] of Object.entries(userEnt.fields)) {
        if (row[fname] === undefined) {
          if (fdef.generated === "uuidv7") row[fname] = generateUuidV7();
          else if (fdef.generated === "now") row[fname] = now;
          else if (fdef.default !== undefined) row[fname] = fdef.default;
          else if (fdef.nullable) row[fname] = null;
        }
      }
      const cols = Object.keys(row).filter((k) => Object.hasOwn(userEnt.fields, k));
      const colSql = cols.map((c) => \`"\${c}"\`).join(", ");
      const ph = cols.map(() => "?").join(", ");
      await db.execute(\`INSERT INTO "\${userEnt.table}" (\${colSql}) VALUES (\${ph})\`, cols.map((c) => row[c]));
      return row as { id: string; email: string; name: string; role: Role } & Record<string, unknown>;
    },`
    : `    async seedUser(_u: { id?: string; email: string; name: string; role?: Role }) {
      throw new Error("This spec does not define a User entity.");
    },`;

  return `${GENERATED_HEADER}import { createSqliteAdapter, generateUuidV7 } from "@srv/sql";
import type { CommandHandlers${portsImport} } from "./handlers.js";
import { createServer, type ServerConfig } from "./router.js";
import { SQLITE_DDL } from "./schema.js";
import type { ActorKind, AuthMethod, AuthResult, ClientId, Role } from "./types.js";
import { SRV_SPEC } from "./views.js";

const TEST_AUTH_HEADER = "x-srv-test-auth";

export interface TestHarnessConfig {
  handlers: CommandHandlers;
${portsField}  onError?: ServerConfig["onError"];
  /** Clock behind request.now in policies, to test rules about time. */
  now?: ServerConfig["now"];
}

export interface TestActorSpec {
  id: string | null;
  role: Role;
  clientId: ClientId;
  kind?: ActorKind;
  authMethod?: AuthMethod;
}

export interface TestResponse<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
}

export interface OutboxRecord {
  id: string;
  event_name: string;
  payload: Record<string, unknown>;
  actor_id: string | null;
  command: string;
  idempotency_key: string | null;
  created_at: string;
  processed_at: string | null;
}

async function parseResponse<T>(res: Response): Promise<TestResponse<T>> {
  const body = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, body, headers: res.headers };
}

/**
 * Deterministic in-memory SQLite test harness running the FULL 10-step command
 * pipeline and Guarded CTE view engine — zero mocks required.
 */
export async function createTestHarness(config: TestHarnessConfig) {
  const db = createSqliteAdapter(":memory:");
  await db.exec!(SQLITE_DDL);

  const server = createServer({
    db,
    authenticate: async (req: Request): Promise<AuthResult | null> => {
      const raw = req.headers.get(TEST_AUTH_HEADER);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as AuthResult;
      } catch {
        return null;
      }
    },
    handlers: config.handlers,
    onError: config.onError,
    now: config.now,
${portsArg}  });

  const makeHeaders = (
    actorSpec: TestActorSpec | null,
    extra?: Record<string, string>,
  ): Record<string, string> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...extra,
    };
    if (actorSpec) {
      const clientDef = SRV_SPEC.clients[actorSpec.clientId];
      const auth: AuthResult = {
        actor: {
          id: actorSpec.id,
          role: actorSpec.role,
          kind: actorSpec.kind ?? clientDef?.actor_kind ?? "user",
        },
        clientId: actorSpec.clientId,
        authMethod: actorSpec.authMethod ?? clientDef?.auth ?? "session",
      };
      headers[TEST_AUTH_HEADER] = JSON.stringify(auth);
    }
    return headers;
  };

  const makeCaller = (actorSpec: TestActorSpec | null) => ({
    async view<T = Record<string, unknown>>(
      viewName: string,
      body: Record<string, unknown> = {},
    ): Promise<TestResponse<T>> {
      const res = await server.fetch(
        new Request(\`http://srv.test/v1/views/\${encodeURIComponent(viewName)}\`, {
          method: "POST",
          headers: makeHeaders(actorSpec),
          body: JSON.stringify(body),
        }),
      );
      return parseResponse<T>(res);
    },
    async command<T = Record<string, unknown>>(
      commandName: string,
      input: Record<string, unknown>,
      opts?: { idempotencyKey?: string; headers?: Record<string, string> },
    ): Promise<TestResponse<T>> {
      const extra: Record<string, string> = { ...opts?.headers };
      if (opts?.idempotencyKey !== undefined) {
        extra["Idempotency-Key"] = \`"\${opts.idempotencyKey}"\`;
      }
      const res = await server.fetch(
        new Request(\`http://srv.test/v1/commands/\${encodeURIComponent(commandName)}\`, {
          method: "POST",
          headers: makeHeaders(actorSpec, extra),
          body: JSON.stringify(input),
        }),
      );
      return parseResponse<T>(res);
    },
    options: {
      async list<T = Record<string, unknown>>(
        setKey: string,
        includeArchived = false,
      ): Promise<TestResponse<T>> {
        const qs = includeArchived ? "?include_archived=true" : "";
        const res = await server.fetch(
          new Request(\`http://srv.test/v1/system/options/\${encodeURIComponent(setKey)}\${qs}\`, {
            method: "GET",
            headers: makeHeaders(actorSpec),
          }),
        );
        return parseResponse<T>(res);
      },
      async create<T = Record<string, unknown>>(input: {
        set_key: string;
        key: string;
        label: string;
        color?: string | null;
        sort_order?: number;
      }): Promise<TestResponse<T>> {
        const res = await server.fetch(
          new Request("http://srv.test/v1/system/options/create", {
            method: "POST",
            headers: makeHeaders(actorSpec),
            body: JSON.stringify(input),
          }),
        );
        return parseResponse<T>(res);
      },
      async update<T = Record<string, unknown>>(input: {
        id: string;
        label?: string;
        color?: string | null;
        sort_order?: number;
      }): Promise<TestResponse<T>> {
        const res = await server.fetch(
          new Request("http://srv.test/v1/system/options/update", {
            method: "POST",
            headers: makeHeaders(actorSpec),
            body: JSON.stringify(input),
          }),
        );
        return parseResponse<T>(res);
      },
      async reorder<T = Record<string, unknown>>(input: {
        set_key: string;
        ordered_ids: string[];
      }): Promise<TestResponse<T>> {
        const res = await server.fetch(
          new Request("http://srv.test/v1/system/options/reorder", {
            method: "POST",
            headers: makeHeaders(actorSpec),
            body: JSON.stringify(input),
          }),
        );
        return parseResponse<T>(res);
      },
      async archive<T = Record<string, unknown>>(input: { id: string }): Promise<TestResponse<T>> {
        const res = await server.fetch(
          new Request("http://srv.test/v1/system/options/archive", {
            method: "POST",
            headers: makeHeaders(actorSpec),
            body: JSON.stringify(input),
          }),
        );
        return parseResponse<T>(res);
      },
    },
  });

  return {
    db,
    server,
    fetch: (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const req = input instanceof Request ? input : new Request(String(input), init);
      return server.fetch(req);
    },
${seedUserMethod}
    async seedOption(o: {
      id?: string;
      set_key: string;
      key: string;
      label: string;
      color?: string | null;
      sort_order?: number;
      active?: boolean;
    }) {
      const id = o.id ?? generateUuidV7();
      const now = new Date().toISOString();
      const active = o.active ?? true;
      await db.execute(
        'INSERT INTO "_srv_options" ("id", "set_key", "key", "label", "color", "sort_order", "active", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, o.set_key, o.key, o.label, o.color ?? null, o.sort_order ?? 0, active ? 1 : 0, now, now],
      );
      return { id, set_key: o.set_key, key: o.key, label: o.label, color: o.color ?? null, sort_order: o.sort_order ?? 0, active };
    },
    asActor: (actor: TestActorSpec) => makeCaller(actor),
    anonymous: () => makeCaller(null),
    async getOutbox(): Promise<OutboxRecord[]> {
      const rows = await db.query<Record<string, unknown>>(
        'SELECT "id", "event_name", "payload_json", "actor_id", "command", "idempotency_key", "created_at", "processed_at" FROM "_srv_outbox" ORDER BY "created_at" ASC',
      );
      return rows.map((r) => ({
        id: String(r.id),
        event_name: String(r.event_name),
        payload: JSON.parse(String(r.payload_json ?? "{}")) as Record<string, unknown>,
        actor_id: r.actor_id === null ? null : String(r.actor_id),
        command: String(r.command),
        idempotency_key: r.idempotency_key === null ? null : String(r.idempotency_key),
        created_at: String(r.created_at),
        processed_at: r.processed_at === null ? null : String(r.processed_at),
      }));
    },
    async close(): Promise<void> {
      await db.close();
    },
  };
}
`;
}
