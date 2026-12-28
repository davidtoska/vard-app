import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSqliteAdapter, type DbAdapter, generateUuidV7 } from "@srv/sql";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openPgTestDb } from "../../../packages/srv-sql/test/pg-client.js";
import type { CommandHandlers } from "../gen/handlers.js";
import { createServer, type ServerConfig } from "../gen/router.js";
import { POSTGRES_DDL, SQLITE_DDL } from "../gen/schema.js";
import { type AuthResult, SrvDomainError } from "../gen/types.js";
import { canonicalTimestamp } from "../gen/views.js";
import { archiveTask } from "../src/handlers/archiveTask.js";
import { createTask } from "../src/handlers/createTask.js";

type Json = Record<string, unknown> & {
  code?: string;
  error_id?: string;
  items: Array<Record<string, unknown>>;
  data: { task_id: string; version: number };
};

const pgUrl = process.env.SRV_TEST_PG_URL;
const databases: Array<[string, () => Promise<DbAdapter>]> = [
  ["sqlite", async () => createSqliteAdapter()],
  ...(pgUrl ? [["postgres", () => openPgTestDb(pgUrl)] as [string, () => Promise<DbAdapter>]] : []),
];

describe.each(databases)("generated router on %s", (_name, open) => {
  let db: DbAdapter;
  const users = { owner: "", other: "", admin: "" };
  const projects = { open: "", closed: "" };
  const as = (who: keyof typeof users, over: Partial<AuthResult> = {}) => ({
    "x-auth": JSON.stringify({
      actor: { id: users[who], role: who === "admin" ? "admin" : "member", kind: "user" },
      clientId: "web",
      authMethod: "session",
      ...over,
    }),
  });

  const app = (handlers: Partial<CommandHandlers> = {}, config: Partial<ServerConfig> = {}) => {
    const server = createServer({
      db,
      authenticate: async (req) => JSON.parse(req.headers.get("x-auth") ?? "null"),
      handlers: { createTask, archiveTask, ...handlers },
      onError: () => {},
      ...config,
    });
    return async (path: string, body: unknown, headers: Record<string, string> = as("owner")) => {
      const res = await server.fetch(
        new Request(`http://t.test/v1/${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
      );
      return { status: res.status, headers: res.headers, body: (await res.json()) as Json };
    };
  };
  const newTask = (over: Record<string, unknown> = {}) => ({
    project_id: projects.open,
    title: "Task",
    ...over,
  });

  beforeEach(async () => {
    db = await open();
    await db.exec!(db.dialect === "postgres" ? POSTGRES_DDL : SQLITE_DDL);
    const insert = (table: string, row: Record<string, unknown>) =>
      db.execute(
        `INSERT INTO "${table}" (${Object.keys(row)
          .map((k) => `"${k}"`)
          .join(", ")}) VALUES (${Object.keys(row)
          .map((_, i) => (db.dialect === "postgres" ? `$${i + 1}` : "?"))
          .join(", ")})`,
        Object.values(row),
      );
    const now = new Date().toISOString();
    const sys = () => ({ id: generateUuidV7(), created_at: now, updated_at: now, version: 1 });
    for (const who of ["owner", "other", "admin"] as const) {
      const row = { ...sys(), email: `${who}@t.test`, name: who, role: "member" };
      await insert("user", row);
      users[who] = row.id;
    }
    for (const key of ["open", "closed"] as const) {
      const row = {
        ...sys(),
        created_by_id: users.owner,
        slug: key,
        name: key,
        is_private: key === "closed",
      };
      await insert("project", row);
      projects[key] = row.id;
    }
  });
  afterEach(() => db.close());

  it("runs a command and a view end to end", async () => {
    const call = app();
    const created = await call(
      "commands/createTask",
      newTask({ internal_cost_cents: 3_000_000_000 }),
    );
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const list = await call("views/projectTasks", { params: { project_id: projects.open } });
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ title: "Task", version: 1 });
    expect(list.headers.get("cache-control")).toBe("no-store");
  });

  it("hides private projects from everyone but the owner and admins", async () => {
    const call = app();
    const body = newTask({ project_id: projects.closed });
    expect((await call("commands/createTask", body, as("other"))).status).toBe(403);
    expect((await call("commands/createTask", body, as("owner"))).status).toBe(200);
    const seen = async (who: keyof typeof users) =>
      (await call("views/projectTasks", { params: { project_id: projects.closed } }, as(who))).body
        .items.length;
    expect([await seen("owner"), await seen("admin"), await seen("other")]).toEqual([1, 1, 0]);
  });

  it("lets exactly one of two concurrent commands win", async () => {
    const call = app();
    const { data } = (await call("commands/createTask", newTask())).body;
    const results = await Promise.all(
      ["a", "b", "c"].map((key) =>
        call(
          "commands/archiveTask",
          { task_id: data.task_id, expected_version: 1 },
          { ...as("owner"), "idempotency-key": key },
        ),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
  });

  it("replays a completed key and lets a retry take over a crashed claim", async () => {
    let calls = 0;
    const call = app({
      createTask: async (input, ctx) => {
        calls++;
        return createTask(input, ctx);
      },
    });
    const send = (key: string) =>
      call("commands/createTask", newTask(), { ...as("owner"), "idempotency-key": key });
    const first = await send("k1");
    const again = await send("k1");
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(again.body).toEqual(first.body);
    expect(calls).toBe(1);

    // A process that died after claiming: the lease has run out, the full TTL has not.
    await send("k2");
    const past = new Date(Date.now() - 1000).toISOString();
    await db.execute(
      `UPDATE "_srv_idempotency" SET "status" = 'in_progress', "expires_at" = '${past}' WHERE "idem_key" = 'k2'`,
    );
    expect((await send("k2")).status).toBe(200);
    expect(calls).toBe(3);
  });

  it("rejects input outside the contract", async () => {
    const call = app();
    const code = async (path: string, body: unknown, headers?: Record<string, string>) => {
      const res = await call(path, body, headers);
      return `${res.status} ${res.body.code}`;
    };
    const invalid = "422 ValidationError";
    expect(await code("commands/createTask", newTask({ status: "archived" }))).toBe(invalid);
    expect(await code("commands/createTask", newTask({ internal_cost_cents: 2 ** 53 }))).toBe(
      invalid,
    );
    expect(await code("views/myAssignedTasks", { params: { x: 1 } })).toBe(invalid);
    expect(await code("views/myAssignedTasks", "{oops")).toBe(invalid);
    expect(await code("views/projectTasks", { params: { project_id: "nope" } })).toMatch(
      /^(422|200)/,
    );
    for (const name of ["__proto__", "constructor", "toString"]) {
      expect(await code(`views/${name}`, {})).toBe("404 ViewNotFound");
      expect(await code(`commands/${name}`, {})).toBe("404 CommandNotFound");
    }
    expect(await code("views/%E0%A4%A", {})).toBe("400 BadRequest");
    expect(
      await code("views/myAssignedTasks", "{}", { ...as("owner"), "content-type": "text/plain" }),
    ).toBe("415 UnsupportedMediaType");
    const unknownRole = as("owner", {
      actor: { id: users.owner, role: "root" as "admin", kind: "user" },
    });
    expect(await code("views/myAssignedTasks", {}, unknownRole)).toBe("401 Unauthorized");
  });

  it("checks Origin when allowedOrigins is set", async () => {
    const call = app({}, { allowedOrigins: ["https://ok.test"] });
    const from = async (origin: string) =>
      (await call("views/myAssignedTasks", {}, { ...as("owner"), origin })).status;
    expect([await from("https://ok.test"), await from("https://evil.test")]).toEqual([200, 403]);
  });

  it("sends only declared output, and treats undeclared error codes as bugs", async () => {
    const seen: unknown[] = [];
    const secretive = app({
      createTask: async (i, ctx) => ({ ...(await createTask(i, ctx)), secret: "x" }),
    });
    expect((await secretive("commands/createTask", newTask())).body.data).not.toHaveProperty(
      "secret",
    );

    const teapot = app(
      {
        createTask: async () => {
          throw new SrvDomainError("Teapot", 418, "short and stout");
        },
      },
      { onError: (err, info) => seen.push([String(err), info.errorId]) },
    );
    const res = await teapot("commands/createTask", newTask());
    expect([res.status, res.body.code]).toEqual([500, "InternalError"]);
    expect(seen).toEqual([[expect.stringContaining("Teapot"), res.body.error_id]]);
  });

  it("keeps choice sets away from clients that were not given access", async () => {
    const call = app();
    const agent = as("admin", {
      actor: { id: users.admin, role: "admin", kind: "agent" },
      clientId: "mcp_agent",
      authMethod: "api_key",
    });
    const option = { set_key: "task_category", key: "bug", label: "Bug" };
    expect((await call("system/options/create", option, agent)).body.code).toBe("ClientNotAllowed");
    expect(
      (await call("system/options/create", { ...option, label: {} }, as("admin"))).status,
    ).toBe(422);
    const made = await call("system/options/create", option, as("admin"));
    expect(made.status).toBe(201);
    expect(made.body).toHaveProperty("created_at");
    expect((await call("system/options/create", option, as("admin"))).body.code).toBe(
      "OptionExists",
    );
  });
});

describe("TaskHub", () => {
  it("has one stored form for timestamps", () => {
    expect(canonicalTimestamp("2026-05-01T10:00:00+02:00")).toBe("2026-05-01T08:00:00.000Z");
    for (const bad of ["2026-05-01", "2026-05-01T10:00:00", "2027-02-30T00:00:00Z", "May 1", 5]) {
      expect(canonicalTimestamp(bad)).toBeNull();
    }
  });

  it("never parses server data as HTML in the web page", () => {
    const html = readFileSync(new URL("../clients/web-ui/index.html", import.meta.url), "utf8");
    expect(html).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|onclick="/);
  });

  it("starts from the compiled output", async () => {
    const main = fileURLToPath(new URL("../dist/src/main.js", import.meta.url));
    const port = 20_000 + (process.pid % 20_000);
    const child = spawn(process.execPath, [main], { env: { ...process.env, PORT: String(port) } });
    try {
      await new Promise<void>((resolve, reject) => {
        child.stdout.once("data", () => resolve());
        child.once("exit", (code) => reject(new Error(`exited with ${code}`)));
      });
      const base = `http://127.0.0.1:${port}`;
      expect((await fetch(`${base}/v1/health`)).status).toBe(200);
      expect((await fetch(base)).headers.get("content-type")).toContain("text/html");
    } finally {
      child.kill();
    }
  });
});
