import {
  allow,
  command,
  defineService,
  desugarService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  rel,
  view,
} from "@srv/spec";
import { describe, expect, it } from "vitest";
import {
  compileExpr,
  compileViewQuery,
  createSqliteAdapter,
  evaluatePolicyInMemory,
  executeViewQuery,
  generateDDL,
  ParamCollector,
  type RuntimeActor,
} from "../src/index.js";

function createTaskHubSpec() {
  const TaskStatus = enumType("TaskStatus", ["todo", "in_progress", "done", "archived"]);
  const Project = entity("Project", {
    fields: {
      slug: f.string().unique(),
      name: f.string(),
      is_private: f.bool().default(false),
    },
    visibility: {
      row: allow.any(
        allow.where(e.eq("row.is_private", false)),
        allow.owner(),
        allow.role("admin"),
      ),
    },
  });
  const Task = entity("Task", {
    fields: {
      project_id: f.ref("Project"),
      assignee_id: f.ref("User").optional(),
      category_id: f.choice("task_category", { managed_by_roles: ["admin"] }).optional(),
      title: f.string(),
      status: f.ref(TaskStatus).default("todo"),
      internal_cost_cents: f.int().min(0).optional(),
    },
    visibility: {
      row: {
        permit: allow.authenticated(),
        forbid: forbid.all(allow.role("viewer"), forbid.where(e.eq("row.status", "archived"))),
      },
      fields: {
        internal_cost_cents: allow.any(allow.owner("assignee_id"), allow.role("admin")),
      },
    },
  });
  const projectTasks = view("projectTasks", {
    from: Task,
    access: allow.authenticated(),
    clients: ["web", "mobile", "admin", "mcp_agent"],
    params: {
      project_id: f.uuid(),
      status: f.ref(TaskStatus).optional(),
    },
    where: [
      { field: "project_id", op: "eq", param: "project_id" },
      { field: "status", op: "eq", param: "status", optional: true },
    ],
    fields: [
      "id",
      "project_id",
      "title",
      "status",
      "assignee_id",
      "category_id",
      "internal_cost_cents",
      "version",
      "created_at",
    ],
    include: {
      assignee: { fields: ["id", "name", "email"] },
      category: { fields: ["id", "key", "label", "color", "active"] },
    },
    sort_by: ["created_at", "status", "id"],
  });
  const myAssignedTasks = view("myAssignedTasks", {
    from: Task,
    access: allow.authenticated(),
    row_scope: allow.owner("assignee_id"),
    fields: ["id", "title", "status", "internal_cost_cents", "version"],
    include: { category: { fields: ["id", "label", "color"] } },
  });
  const adminTaskAudit = view("adminTaskAudit", {
    from: Task,
    access: allow.role("admin"),
    clients: ["admin"],
    fields: [
      "id",
      "project_id",
      "title",
      "status",
      "internal_cost_cents",
      "created_by_id",
      "created_at",
      "version",
    ],
  });
  return desugarService(
    defineService({
      service: { id: "acme.taskhub", name: "TaskHub", version: "1.0.0" },
      clients: {
        web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        mobile: { label: "Mobile", auth: "bearer", actor_kind: "user", default_exposed: true },
        admin: { label: "Admin", auth: "session", actor_kind: "user", default_exposed: true },
        mcp_agent: { label: "MCP", auth: "api_key", actor_kind: "agent", default_exposed: false },
      },
      auth: { roles: ["viewer", "member", "admin"], default_role: "member" },
      types: [TaskStatus],
      entities: [Project, Task],
      views: [projectTasks, myAssignedTasks, adminTaskAudit],
      commands: [
        command("createTask", {
          access: allow.role("member", "admin"),
          input: { project_id: f.uuid(), title: f.string() },
          output: { task_id: f.uuid() },
          writes: [Task],
          emits: [event("TaskCreated", { payload: { task_id: f.uuid() } })],
        }),
      ],
    }),
  );
}

async function seedDb(spec: ReturnType<typeof createTaskHubSpec>) {
  const db = createSqliteAdapter(":memory:");
  await db.exec!(generateDDL(spec, "sqlite"));
  const now = "2026-01-01T00:00:00.000Z";

  // Users
  await db.execute(
    `INSERT INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
    ["u-admin", now, now, "admin@acme.test", "Ada Admin", "admin"],
  );
  await db.execute(
    `INSERT INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
    ["u-member", now, now, "mads@acme.test", "Mads Member", "member"],
  );
  await db.execute(
    `INSERT INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
    ["u-viewer", now, now, "vera@acme.test", "Vera Viewer", "viewer"],
  );

  // Dynamic option (one archived)
  await db.execute(
    `INSERT INTO "_srv_options" (id, set_key, key, label, color, sort_order, active, created_at, updated_at) VALUES (?, 'task_category', 'bug', 'Feilmelding', '#e11d48', 1, 0, ?, ?)`,
    ["opt-bug", now, now],
  );

  // Project
  await db.execute(
    `INSERT INTO "project" (id, created_at, updated_at, version, created_by_id, slug, name, is_private) VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
    ["p-1", now, now, "u-admin", "alpha", "Alpha", false],
  );

  // Four tasks from the spec matrix (page 28):
  // t1: member, 50000; t2: admin, 999900; t3: archived, 12000; t4: member, NULL
  const tasks: Array<[string, string | null, string | null, string, string, number | null]> = [
    ["t1", "u-member", "opt-bug", "Member task", "todo", 50000],
    ["t2", "u-admin", null, "Secret audit", "in_progress", 999900],
    ["t3", "u-admin", null, "Old archived", "archived", 12000],
    ["t4", "u-member", null, "Null cost task", "todo", null],
  ];
  for (const [id, assigneeId, catId, title, status, cost] of tasks) {
    await db.execute(
      `INSERT INTO "task" (id, created_at, updated_at, version, created_by_id, project_id, assignee_id, category_id, title, status, internal_cost_cents) VALUES (?, ?, ?, 1, ?, 'p-1', ?, ?, ?, ?, ?)`,
      [id, now, now, "u-admin", assigneeId, catId, title, status, cost],
    );
  }
  return db;
}

describe("@srv/sql Guarded CTE & Security Matrix", () => {
  it("member sees t1-t4, true null on t4, omitted key on t2 and t3, and redacted assignee.email", async () => {
    const spec = createTaskHubSpec();
    const db = await seedDb(spec);
    const member: RuntimeActor = { id: "u-member", role: "member", kind: "user" };

    const res = await executeViewQuery(
      db,
      spec,
      "projectTasks",
      { params: { project_id: "p-1" } },
      member,
    );
    const byId = new Map(res.items.map((r) => [String(r.id), r]));
    expect(res.items).toHaveLength(4);

    // t1: assigned to member -> visible 50000, own email visible, archived option still readable with active=false
    expect(byId.get("t1")!.internal_cost_cents).toBe(50000);
    expect((byId.get("t1")!.assignee as Record<string, unknown>).email).toBe("mads@acme.test");
    expect((byId.get("t1")!.category as Record<string, unknown>).active).toBe(false);

    // t2: assigned to admin -> cost key MUST be omitted, admin email MUST be omitted
    expect("internal_cost_cents" in byId.get("t2")!).toBe(false);
    expect("email" in (byId.get("t2")!.assignee as Record<string, unknown>)).toBe(false);

    // t3: archived -> cost key omitted
    expect("internal_cost_cents" in byId.get("t3")!).toBe(false);

    // t4: assigned to member, true NULL -> key MUST be present with value null
    expect("internal_cost_cents" in byId.get("t4")!).toBe(true);
    expect(byId.get("t4")!.internal_cost_cents).toBeNull();

    await db.close();
  });

  it("viewer cannot see archived t3 and never sees internal_cost_cents", async () => {
    const spec = createTaskHubSpec();
    const db = await seedDb(spec);
    const viewer: RuntimeActor = { id: "u-viewer", role: "viewer", kind: "user" };

    const res = await executeViewQuery(
      db,
      spec,
      "projectTasks",
      { params: { project_id: "p-1" } },
      viewer,
    );
    expect(res.items.map((r) => r.id)).toEqual(["t1", "t2", "t4"]);
    for (const row of res.items) {
      expect("internal_cost_cents" in row).toBe(false);
    }
    await db.close();
  });

  it("side-channel oracle probe WHERE internal_cost_cents > 100000 leaks zero rows to member", async () => {
    const spec = createTaskHubSpec();
    const db = await seedDb(spec);
    const member: RuntimeActor = { id: "u-member", role: "member", kind: "user" };

    const res = await executeViewQuery(
      db,
      spec,
      "projectTasks",
      {
        params: { project_id: "p-1" },
        extra_where: [{ field: "internal_cost_cents", op: "gt", value: 100000 }],
      },
      member,
    );
    expect(res.items).toEqual([]);

    // Admin probing the same filter DOES see t2 (999900)
    const admin: RuntimeActor = { id: "u-admin", role: "admin", kind: "user" };
    const adminRes = await executeViewQuery(
      db,
      spec,
      "projectTasks",
      {
        params: { project_id: "p-1" },
        extra_where: [{ field: "internal_cost_cents", op: "gt", value: 100000 }],
      },
      admin,
    );
    expect(adminRes.items.map((r) => r.id)).toEqual(["t2"]);
    await db.close();
  });

  it("myAssignedTasks restricts rows via view.row_scope", async () => {
    const spec = createTaskHubSpec();
    const db = await seedDb(spec);
    const member: RuntimeActor = { id: "u-member", role: "member", kind: "user" };

    const res = await executeViewQuery(db, spec, "myAssignedTasks", {}, member);
    expect(res.items.map((r) => r.id)).toEqual(["t1", "t4"]);
    await db.close();
  });

  it("supports stable keyset cursor pagination across pages", async () => {
    const spec = createTaskHubSpec();
    const db = await seedDb(spec);
    const admin: RuntimeActor = { id: "u-admin", role: "admin", kind: "user" };

    const page1 = await executeViewQuery(
      db,
      spec,
      "projectTasks",
      { params: { project_id: "p-1" }, limit: 2 },
      admin,
    );
    expect(page1.items.map((r) => r.id)).toEqual(["t1", "t2"]);
    expect(page1.page_info.has_more).toBe(true);
    expect(page1.page_info.next_cursor).toBeTruthy();

    const page2 = await executeViewQuery(
      db,
      spec,
      "projectTasks",
      { params: { project_id: "p-1" }, limit: 2, cursor: page1.page_info.next_cursor! },
      admin,
    );
    expect(page2.items.map((r) => r.id)).toEqual(["t3", "t4"]);
    expect(page2.page_info.has_more).toBe(false);
    expect(page2.page_info.next_cursor).toBeNull();
    await db.close();
  });

  it("compiles PostgreSQL 18 DDL with uuidv7() and $1 placeholders in Guarded CTE", () => {
    const spec = createTaskHubSpec();
    const ddl = generateDDL(spec, "postgres");
    expect(ddl).toContain("UUID PRIMARY KEY DEFAULT uuidv7()");
    expect(ddl).toContain("TIMESTAMPTZ");
    expect(ddl).toContain('"_srv_options"');
    expect(ddl).toContain('"_srv_idempotency"');
    expect(ddl).toContain('"_srv_outbox"');

    const compiled = compileViewQuery(
      spec,
      "projectTasks",
      { params: { project_id: "p-1" } },
      { id: "u-member", role: "member", kind: "user" },
      "postgres",
    );
    expect(compiled.sql).toContain('WITH "_guarded" AS (');
    expect(compiled.sql).toContain("__vis_internal_cost_cents");
    expect(compiled.sql).toContain("$1");
    expect(compiled.sql).not.toContain("?");
  });

  it("handles batched has_many Guarded CTE includes, LIKE escaping, NULL-safe cursor pagination, CHECK constraints, ON DELETE, IN param ordering, and null-safe in-memory eval", async () => {
    const ChildStatus = enumType("ChildStatus", ["open", "secret"]);
    const Parent = entity("Parent", {
      fields: {
        name: f.string(),
        closed_at: f.timestamp().optional(),
      },
      relations: { children: rel.hasMany("Child", "parent_id") },
      visibility: { row: allow.authenticated() },
    });
    const Child = entity("Child", {
      fields: {
        parent_id: f.ref("Parent").onDelete("cascade"),
        label: f.string(),
        status: f.ref(ChildStatus).default("open"),
        score: f.int().default(0),
        private_note: f.string().optional(),
      },
      invariants: { non_negative_score: e.gte("row.score", 0) },
      visibility: {
        row: {
          permit: allow.authenticated(),
          forbid: forbid.all(forbid.role("member"), forbid.where(e.eq("row.status", "secret"))),
        },
        fields: {
          private_note: allow.role("admin"),
        },
      },
    });
    const spec = desugarService(
      defineService({
        service: { id: "acme.sqlx", name: "SQLX", version: "1.0.0" },
        clients: {
          web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        },
        auth: { roles: ["member", "admin"], default_role: "member" },
        types: [ChildStatus],
        entities: [Parent, Child],
        views: [
          view("parents", {
            from: Parent,
            access: allow.authenticated(),
            params: { search: f.string().optional() },
            where: [{ field: "name", op: "contains", param: "search", optional: true }],
            fields: ["id", "name", "closed_at"],
            include: {
              children: {
                fields: ["id", "label", "status", "score", "private_note"],
                sort_by: [{ field: "score", dir: "desc" }],
                limit: 2,
              },
            },
            sort_by: ["closed_at", "id"],
          }),
        ],
        commands: [],
      }),
    );

    const ddl = generateDDL(spec, "sqlite");
    expect(ddl).toContain("ON DELETE CASCADE");
    expect(ddl).toContain("CHECK (\"status\" IN ('open', 'secret'))");
    expect(ddl).toContain("CHECK (\"role\" IN ('member', 'admin'))");
    expect(ddl).toContain("chk_child_non_negative_score");

    const pgDdl = generateDDL(spec, "postgres");
    expect(pgDdl).toContain("CHECK (\"role\" IN ('member', 'admin'))");

    const db = createSqliteAdapter(":memory:");
    await db.exec!(ddl);
    const now = "2026-01-01T00:00:00.000Z";
    await db.execute(
      `INSERT INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES ('u1', ?, ?, 1, 'u1@t.local', 'U1', 'member')`,
      [now, now],
    );
    await db.execute(
      `INSERT INTO "parent" (id, created_at, updated_at, version, created_by_id, name, closed_at) VALUES ('p1', ?, ?, 1, 'u1', '100% Alpha', '2026-02-01T00:00:00.000Z')`,
      [now, now],
    );
    await db.execute(
      `INSERT INTO "parent" (id, created_at, updated_at, version, created_by_id, name, closed_at) VALUES ('p2', ?, ?, 1, 'u1', 'Beta', NULL)`,
      [now, now],
    );
    // CHECK constraint enforced by SQLite
    await expect(
      db.execute(
        `INSERT INTO "child" (id, created_at, updated_at, version, created_by_id, parent_id, label, status, score) VALUES ('cbad', ?, ?, 1, 'u1', 'p1', 'Bad', 'open', -5)`,
        [now, now],
      ),
    ).rejects.toThrow(/CHECK constraint/);

    for (const [id, parentId, label, status, score, note] of [
      ["c1", "p1", "One", "open", 10, "hidden-1"],
      ["c2", "p1", "Two", "open", 30, "hidden-2"],
      ["c3", "p1", "Three", "open", 20, "hidden-3"],
      ["c4", "p1", "Secret", "secret", 99, "hidden-4"],
      ["c5", "p2", "P2-Low", "open", 5, "hidden-5"],
      ["c6", "p2", "P2-High", "open", 50, "hidden-6"],
      ["c7", "p2", "P2-Mid", "open", 25, "hidden-7"],
    ] as const) {
      await db.execute(
        `INSERT INTO "child" (id, created_at, updated_at, version, created_by_id, parent_id, label, status, score, private_note) VALUES (?, ?, ?, 1, 'u1', ?, ?, ?, ?, ?)`,
        [id, now, now, parentId, label, status, score, note],
      );
    }

    // Member sees 2 open children sorted by score DESC (limit=2), secret row excluded, private_note omitted!
    const p1Res = await executeViewQuery(
      db,
      spec,
      "parents",
      { params: { search: "100%" }, sort_by: [{ field: "closed_at", dir: "asc" }], limit: 1 },
      { id: "u1", role: "member", kind: "user" },
    );
    expect(p1Res.items).toHaveLength(1);
    const children = p1Res.items[0]!.children as Array<Record<string, unknown>>;
    expect(children.map((c) => c.id)).toEqual(["c2", "c3"]);
    expect(children.every((c) => !("private_note" in c))).toBe(true);

    // SQL ROW_NUMBER() bounds EACH parent independently to limit=2
    const bothRes = await executeViewQuery(
      db,
      spec,
      "parents",
      { sort_by: [{ field: "closed_at", dir: "asc" }], limit: 10 },
      { id: "u1", role: "member", kind: "user" },
    );
    expect((bothRes.items[0]!.children as Array<Record<string, unknown>>).map((c) => c.id)).toEqual(
      ["c2", "c3"],
    );
    expect((bothRes.items[1]!.children as Array<Record<string, unknown>>).map((c) => c.id)).toEqual(
      ["c6", "c7"],
    );

    // NULL-safe cursor pagination: p1 (non-null closed_at) then p2 (NULL closed_at)
    const pg1 = await executeViewQuery(
      db,
      spec,
      "parents",
      { sort_by: [{ field: "closed_at", dir: "asc" }], limit: 1 },
      { id: "u1", role: "admin", kind: "user" },
    );
    expect(pg1.items.map((r) => r.id)).toEqual(["p1"]);
    const pg2 = await executeViewQuery(
      db,
      spec,
      "parents",
      {
        sort_by: [{ field: "closed_at", dir: "asc" }],
        limit: 1,
        cursor: pg1.page_info.next_cursor!,
      },
      { id: "u1", role: "admin", kind: "user" },
    );
    expect(pg2.items.map((r) => r.id)).toEqual(["p2"]);

    // Left-to-right SQLite `?` ordering in `in` expression
    const col = new ParamCollector("sqlite");
    const inSql = compileExpr(
      { op: "in", left: { var: "param.needle" }, right: { lit: ["a", "b"] } },
      {
        spec,
        actor: { id: "u1", role: "member", kind: "user" },
        params: { needle: "x" },
        collector: col,
        hopCounter: { value: 0 },
      },
    );
    expect(inSql).toBe("(1 = 0)"); // folded cleanly when both are runtime/lit!
    const col2 = new ParamCollector("sqlite");
    const inSql2 = compileExpr(
      { op: "in", left: { var: "row.name" }, right: { lit: ["a", "b"] } },
      {
        spec,
        baseEntity: spec.entities.Parent,
        baseAlias: "_t",
        actor: { id: "u1", role: "member", kind: "user" },
        collector: col2,
        hopCounter: { value: 0 },
      },
    );
    expect(inSql2).toBe('("_t"."name" IN (?, ?))');
    expect(col2.values).toEqual(["a", "b"]);

    // Null-safe comparisons in evaluatePolicyInMemory (must NOT coerce null -> 0!)
    expect(
      evaluatePolicyInMemory(
        { permit: [{ op: "lt", left: { var: "row.val" }, right: { lit: 5 } }], forbid: [] },
        { actor: { id: "u1", role: "member", kind: "user" }, row: { val: null } },
      ),
    ).toBe(false);

    await db.close();
  });
});
