// Runs the app in a worker thread, from its TypeScript sources, on an in-memory database.
// A restart is a new thread, so changed handlers are loaded and all data is back to the seed.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parentPort, workerData } from "node:worker_threads";
import type { FieldDef, SrvSpec } from "@srv/format";
import { createSqliteAdapter, type DbAdapter, quoteIdent } from "@srv/sql";
import type { LookupRow, Persona, PreviewCall, PreviewMeta, PreviewResult } from "../types.js";

// App sources import "./x.js" where only x.ts exists until tsc has run.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (err) {
      if (!/^\.{1,2}\/.*\.js$/.test(specifier)) throw err;
      return next(`${specifier.slice(0, -3)}.ts`, context);
    }
  },
});

const { seedSampleData } = (await import("./seed.js")) as typeof import("./seed.js");
const { appDir, handlerFiles } = workerData as { appDir: string; handlerFiles: string[] };
const PERSONA_HEADER = "x-srv-studio-actor";

type Router = { fetch(req: Request): Promise<Response> };
type Meta = Omit<PreviewMeta, "run" | "out_of_date">;

const load = (rel: string): Promise<Record<string, any>> =>
  import(pathToFileURL(join(appDir, rel)).href);

function stubValue(def: FieldDef, spec: SrvSpec): unknown {
  if (def.default !== undefined) return def.default;
  const values = spec.types?.[def.type]?.values;
  if (values) return values[0];
  switch (def.type) {
    case "bool":
      return true;
    case "int":
    case "float":
      return Math.max(1, def.constraints?.min ?? 1);
    case "timestamp":
      return new Date().toISOString();
    case "uuid":
      return "00000000-0000-7000-8000-000000000000";
    case "email":
      return "stub@example.test";
    case "json":
      return {};
    default:
      return "stub".padEnd(def.constraints?.min_len ?? 0, "-");
  }
}

let portCalls: PreviewResult["port_calls"] = [];

/** The app's own ports can send mail or move money, so the preview never uses them. */
function stubPorts(spec: SrvSpec): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(spec.ports ?? {}).map(([port, def]) => [
      port,
      Object.fromEntries(
        Object.entries(def.methods).map(([method, m]) => [
          method,
          async (input: unknown) => {
            portCalls.push({ port, method, input });
            return Object.fromEntries(
              Object.entries(m.output)
                .filter(([, f]) => !f.optional)
                .map(([k, f]) => [k, f.array ? [] : stubValue(f, spec)]),
            );
          },
        ]),
      ),
    ]),
  );
}

async function seed(db: DbAdapter, spec: SrvSpec): Promise<Meta["seed"]> {
  for (const rel of ["src/seed.ts", "src/server.ts"]) {
    const path = join(appDir, rel);
    // Looks at the text first, so other apps do not get their server module executed.
    if (!existsSync(path) || !/\bseedDemoData\b/.test(readFileSync(path, "utf8"))) continue;
    const mod = await load(rel);
    if (typeof mod.seedDemoData !== "function") continue;
    await mod.seedDemoData(db);
    return "app";
  }
  await seedSampleData(db, spec);
  return "sample";
}

async function start() {
  const [{ createServer }, { SQLITE_DDL }, { SRV_SPEC }] = await Promise.all([
    load("gen/router.ts"),
    load("gen/schema.ts"),
    load("gen/views.ts"),
  ]);
  const spec = SRV_SPEC as SrvSpec;
  const handlers: Record<string, unknown> = {};
  for (const file of handlerFiles) {
    for (const [name, value] of Object.entries(await load(file))) {
      if (typeof value === "function" && Object.hasOwn(spec.commands, name)) handlers[name] = value;
    }
  }

  const db = createSqliteAdapter(":memory:");
  await db.exec!(SQLITE_DDL as string);
  const seeded = await seed(db, spec);
  const errors = new Map<string, string>();
  const router: Router = createServer({
    db,
    handlers,
    ports: stubPorts(spec),
    authenticate: async (req: Request) => {
      const raw = req.headers.get(PERSONA_HEADER);
      return raw ? JSON.parse(raw) : null;
    },
    onError: (err: unknown, info: { errorId: string }) => {
      errors.set(info.errorId, err instanceof Error ? (err.stack ?? err.message) : String(err));
    },
  });
  return { db, spec, router, errors, seeded };
}

const app = start();
app.catch(() => {}); // reported to whoever calls

async function users(db: DbAdapter, spec: SrvSpec) {
  const table = quoteIdent(spec.entities.User!.table);
  const rows = await db.query<{ id: string; name: string; role: string }>(
    `SELECT "id", "name", "role" FROM ${table} ORDER BY "created_at", "id" LIMIT 100`,
  );
  return rows.map((r) => ({ id: r.id, label: r.name, role: r.role }));
}

function personasFor(spec: SrvSpec, all: Meta["users"]): Persona[] {
  const clients = Object.entries(spec.clients);
  const isKind = (u: Meta["users"][number], kind: string) =>
    new RegExp(kind, "i").test(`${u.id} ${u.label}`);
  const firstWithRole = (role: string) => {
    const same = all.filter((u) => u.role === role);
    return same.find((u) => !isKind(u, "agent|service")) ?? same[0];
  };
  const people = clients.filter(([, c]) => c.actor_kind === "user");
  const out: Persona[] = [];
  for (const role of [...spec.auth.roles].reverse()) {
    const user = firstWithRole(role);
    const client =
      people.find(([id]) => id === role) ??
      people.find(([id]) => id.includes("web")) ??
      people.find(([, c]) => c.default_exposed) ??
      people[0];
    if (user && client) out.push({ id: role, label: role, client: client[0], user_id: user.id });
  }
  for (const [id, c] of clients) {
    if (c.actor_kind !== "agent" && c.actor_kind !== "service") continue;
    const user = all.find((u) => isKind(u, c.actor_kind)) ?? firstWithRole(spec.auth.default_role);
    if (user) out.push({ id, label: c.label, client: id, user_id: user.id });
  }
  out.push({ id: "anonymous", label: "anonymous", client: null, user_id: null });
  return out;
}

async function meta(): Promise<Meta> {
  const { db, spec, seeded } = await app;
  const lookup: Meta["lookup"] = {};
  for (const [name, ent] of Object.entries(spec.entities)) {
    const label =
      ["name", "title", "label", "slug", "code", "email"].find((f) => ent.fields[f]) ??
      Object.keys(ent.fields).find((f) => ent.fields[f]!.type === "string") ??
      "id";
    const version = ent.fields.version ? quoteIdent("version") : "NULL";
    lookup[name] = await db.query<LookupRow>(
      `SELECT "id", ${quoteIdent(label)} AS "label", ${version} AS "version" FROM ${quoteIdent(ent.table)} ORDER BY "id" LIMIT 200`,
    );
  }
  const options: Meta["options"] = {};
  for (const set of Object.keys(spec.choice_sets ?? {})) {
    options[set] = await db.query<LookupRow>(
      `SELECT "id", "label", NULL AS "version" FROM "_srv_options" WHERE "set_key" = ? AND "active" = 1 ORDER BY "sort_order"`,
      [set],
    );
  }
  const all = await users(db, spec);
  return { spec, seed: seeded, users: all, personas: personasFor(spec, all), lookup, options };
}

async function call(req: PreviewCall): Promise<Omit<PreviewResult, "run">> {
  const { db, spec, router, errors } = await app;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const client = req.client === null ? null : spec.clients[req.client];
  if (client === undefined) throw new Error(`Unknown client "${req.client}".`);
  if (client && client.auth !== "none") {
    const user = (await users(db, spec)).find((u) => u.id === req.user_id);
    if (!user) throw new Error(`Unknown preview user "${req.user_id}".`);
    headers[PERSONA_HEADER] = JSON.stringify({
      actor: { id: user.id, role: user.role, kind: client.actor_kind },
      clientId: req.client,
      authMethod: client.auth,
    });
  }
  if (req.kind === "command" && spec.commands[req.name]?.idempotency !== "none") {
    headers["Idempotency-Key"] = `"${crypto.randomUUID()}"`;
  }
  portCalls = [];
  const res = await router.fetch(
    new Request(`http://preview.local/v1/${req.kind}s/${encodeURIComponent(req.name)}`, {
      method: "POST",
      headers,
      body: JSON.stringify(req.body),
    }),
  );
  const body = (await res.json()) as Record<string, unknown>;
  const errorId = String(body.error_id ?? "");
  const debug = errors.get(errorId) ?? null;
  errors.delete(errorId);
  return {
    status: res.status,
    body,
    invalidates: JSON.parse(res.headers.get("X-Srv-Invalidates") ?? "[]") as string[],
    port_calls: portCalls,
    debug_error: debug,
  };
}

// One at a time, so port calls belong to the request that made them.
let queue: Promise<void> = Promise.resolve();
parentPort?.on("message", (msg: { id: number; call?: PreviewCall }) => {
  queue = queue.then(async () => {
    try {
      const value = msg.call ? await call(msg.call) : await meta();
      parentPort?.postMessage({ id: msg.id, value });
    } catch (err) {
      const error = err instanceof Error ? (err.stack ?? err.message) : String(err);
      parentPort?.postMessage({ id: msg.id, error });
    }
  });
});
