import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runTestAuth } from "@srv/cli";
import { writeGeneratedFiles } from "@srv/codegen";
import { diffSpecs, type SrvSpec, validateSpec } from "@srv/format";
import { afterEach, describe, expect, it } from "vitest";
import { createTaskHubAdminCli } from "../clients/admin-cli/cli.js";
import { createTaskHubWebController } from "../clients/web-ui/app.js";
import { createTestHarness } from "../gen/testing.js";
import { archiveTask } from "../src/handlers/archiveTask.js";
import { createTask } from "../src/handlers/createTask.js";
import { createTaskHubApp } from "../src/server.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TASKHUB_ROOT = resolve(__dirname, "..");
const REPO_ROOT = resolve(TASKHUB_ROOT, "../..");

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function makeFetch(server: { fetch(req: Request): Promise<Response> }) {
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    return server.fetch(req);
  };
}

describe("TaskHub E2E: Security Matrix (6 view cases)", () => {
  it("enforces entity.visibility, view.access, view.row_scope, and view.clients across all 6 cases", async () => {
    const { db, server } = await createTaskHubApp({ seed: true });
    const reqView = (token: string, viewName: string, body: unknown = {}) =>
      server.fetch(
        new Request(`http://taskhub.test/v1/views/${viewName}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-session-token": token },
          body: JSON.stringify(body),
        }),
      );

    // Case 1: member/web -> projectTasks (200, t1-t4, t1=50000, t4=null preserved, t2/t3 omitted)
    const c1 = await reqView("sess-member-web", "projectTasks", { params: { project_id: "p-1" } });
    expect(c1.status).toBe(200);
    const b1 = (await c1.json()) as { items: Array<Record<string, unknown>> };
    const byId1 = new Map(b1.items.map((r) => [String(r.id), r]));
    expect(b1.items).toHaveLength(4);
    expect(byId1.get("t1")!.internal_cost_cents).toBe(50000);
    expect("internal_cost_cents" in byId1.get("t4")!).toBe(true);
    expect(byId1.get("t4")!.internal_cost_cents).toBeNull();
    expect("internal_cost_cents" in byId1.get("t2")!).toBe(false);
    expect("internal_cost_cents" in byId1.get("t3")!).toBe(false);
    // Assignee email: member sees own email on t1, omitted on admin's t2
    expect((byId1.get("t1")!.assignee as Record<string, unknown>).email).toBe("mads@acme.test");
    expect("email" in (byId1.get("t2")!.assignee as Record<string, unknown>)).toBe(false);

    // Case 2: viewer/web -> projectTasks (200, t1, t2, t4 only; t3 hidden by forbid; cost omitted on all)
    const c2 = await reqView("sess-viewer-web", "projectTasks", { params: { project_id: "p-1" } });
    expect(c2.status).toBe(200);
    const b2 = (await c2.json()) as { items: Array<Record<string, unknown>> };
    expect(b2.items.map((r) => r.id)).toEqual(["t1", "t2", "t4"]);
    for (const r of b2.items) expect("internal_cost_cents" in r).toBe(false);

    // Case 3: member/mobile -> myAssignedTasks (200, t1 and t4 only via row_scope, cost visible)
    const c3 = await server.fetch(
      new Request("http://taskhub.test/v1/views/myAssignedTasks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          authorization: "Bearer bearer-member-mobile",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(c3.status).toBe(200);
    const b3 = (await c3.json()) as { items: Array<Record<string, unknown>> };
    expect(b3.items.map((r) => r.id)).toEqual(["t1", "t4"]);
    expect(b3.items[0]!.internal_cost_cents).toBe(50000);
    expect(b3.items[1]!.internal_cost_cents).toBeNull();

    // Case 4: member/admin -> adminTaskAudit (403 Forbidden)
    const c4 = await reqView("sess-member-admin", "adminTaskAudit");
    expect(c4.status).toBe(403);
    expect(c4.headers.get("content-type")).toContain("application/problem+json");
    expect(((await c4.json()) as { code: string }).code).toBe("Forbidden");

    // Case 5: admin/web -> adminTaskAudit (403 ClientNotAllowed — even admin cannot call from web!)
    const c5 = await reqView("sess-admin-web", "adminTaskAudit");
    expect(c5.status).toBe(403);
    expect(((await c5.json()) as { code: string }).code).toBe("ClientNotAllowed");

    // Case 6: admin/admin -> adminTaskAudit (200, all 4 rows + internal_cost_cents + created_by_id)
    const c6 = await reqView("sess-admin-panel", "adminTaskAudit");
    expect(c6.status).toBe(200);
    const b6 = (await c6.json()) as { items: Array<Record<string, unknown>> };
    expect(b6.items).toHaveLength(4);
    expect(b6.items.find((r) => r.id === "t2")!.internal_cost_cents).toBe(999900);
    expect(b6.items.every((r) => typeof r.created_by_id === "string")).toBe(true);

    await db.close();
  });
});

describe("TaskHub E2E: 10-Step Command Pipeline Edge Cases", () => {
  it("handles client blocking, idempotency, optimistic lock, outbox, replay, reuse, and rollback", async () => {
    const { db, server } = await createTaskHubApp({ seed: true });
    const callArchive = (headers: Record<string, string>, body: unknown) =>
      server.fetch(
        new Request("http://taskhub.test/v1/commands/archiveTask", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(body),
        }),
      );

    // 1. AI agent blocked on protocol/client level (403 ClientNotAllowed)
    const rAgent = await callArchive(
      { "x-api-key": "apikey-agent-mcp", "Idempotency-Key": '"k-agent"' },
      { task_id: "t1", expected_version: 1 },
    );
    expect(rAgent.status).toBe(403);
    expect(((await rAgent.json()) as { code: string }).code).toBe("ClientNotAllowed");

    // 2. Mobile client blocked from archiveTask (403 ClientNotAllowed)
    const rMobile = await callArchive(
      { authorization: "Bearer bearer-member-mobile", "Idempotency-Key": '"k-mob"' },
      { task_id: "t1", expected_version: 1 },
    );
    expect(rMobile.status).toBe(403);
    expect(((await rMobile.json()) as { code: string }).code).toBe("ClientNotAllowed");

    // 3. Missing required Idempotency-Key (400 MissingIdempotencyKey)
    const rNoKey = await callArchive(
      { "x-session-token": "sess-admin-web" },
      { task_id: "t1", expected_version: 1 },
    );
    expect(rNoKey.status).toBe(400);
    expect(((await rNoKey.json()) as { code: string }).code).toBe("MissingIdempotencyKey");

    // 4. Member who did not create t1 tries to archive (403 Forbidden)
    const rMember = await callArchive(
      { "x-session-token": "sess-member-web", "Idempotency-Key": '"k-mem"' },
      { task_id: "t1", expected_version: 1 },
    );
    expect(rMember.status).toBe(403);
    expect(((await rMember.json()) as { code: string }).code).toBe("Forbidden");

    // 5. Stale version (409 VersionConflict)
    const rStale = await callArchive(
      { "x-session-token": "sess-admin-web", "Idempotency-Key": '"k-stale"' },
      { task_id: "t1", expected_version: 99 },
    );
    expect(rStale.status).toBe(409);
    expect(((await rStale.json()) as { code: string }).code).toBe("VersionConflict");

    // 6. Valid call (200 + X-Srv-Invalidates + 1 outbox row)
    const rOk = await callArchive(
      { "x-session-token": "sess-admin-web", "Idempotency-Key": '"k-4"' },
      { task_id: "t1", expected_version: 1 },
    );
    expect(rOk.status).toBe(200);
    expect(JSON.parse(rOk.headers.get("X-Srv-Invalidates")!)).toEqual([
      "adminTaskAudit",
      "myAssignedTasks",
      "projectTasks",
    ]);
    const okBody = (await rOk.json()) as { data: { status: string; version: number } };
    expect(okBody.data).toEqual({ task_id: "t1", status: "archived", version: 2 });

    const outboxAfter1 = await db.query(
      `SELECT * FROM "_srv_outbox" WHERE "event_name" = 'TaskArchived'`,
    );
    expect(outboxAfter1).toHaveLength(1);

    // 7. Exact retry with same key and body (200 + Idempotent-Replayed: true, STILL 1 outbox row!)
    const rReplay = await callArchive(
      { "x-session-token": "sess-admin-web", "Idempotency-Key": '"k-4"' },
      { task_id: "t1", expected_version: 1 },
    );
    expect(rReplay.status).toBe(200);
    expect(rReplay.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await rReplay.json()).toEqual(okBody);
    const outboxAfter2 = await db.query(
      `SELECT * FROM "_srv_outbox" WHERE "event_name" = 'TaskArchived'`,
    );
    expect(outboxAfter2).toHaveLength(1);

    // 8. Same key reused with DIFFERENT payload (422 IdempotencyKeyReused)
    const rReuse = await callArchive(
      { "x-session-token": "sess-admin-web", "Idempotency-Key": '"k-4"' },
      { task_id: "t1", expected_version: 2 },
    );
    expect(rReuse.status).toBe(422);
    expect(((await rReuse.json()) as { code: string }).code).toBe("IdempotencyKeyReused");

    // 9. New key on already archived task (409 AlreadyArchived + rollback, still 1 outbox row)
    const rArch = await callArchive(
      { "x-session-token": "sess-admin-web", "Idempotency-Key": '"k-5"' },
      { task_id: "t1", expected_version: 2 },
    );
    expect(rArch.status).toBe(409);
    expect(((await rArch.json()) as { code: string }).code).toBe("AlreadyArchived");
    const outboxAfter3 = await db.query(
      `SELECT * FROM "_srv_outbox" WHERE "event_name" = 'TaskArchived'`,
    );
    expect(outboxAfter3).toHaveLength(1);

    await db.close();
  });

  it("allows MCP agent to call createTask and projectTasks (explicitly exposed)", async () => {
    const { db, server } = await createTaskHubApp({ seed: true });
    const createRes = await server.fetch(
      new Request("http://taskhub.test/v1/commands/createTask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "apikey-agent-mcp",
          "Idempotency-Key": '"agent-task-1"',
        },
        body: JSON.stringify({ project_id: "p-1", title: "Agent-created task" }),
      }),
    );
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as { data: { task_id: string; version: number } };
    expect(created.data.version).toBe(1);

    const viewRes = await server.fetch(
      new Request("http://taskhub.test/v1/views/projectTasks", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": "apikey-agent-mcp" },
        body: JSON.stringify({ params: { project_id: "p-1" } }),
      }),
    );
    expect(viewRes.status).toBe(200);
    const body = (await viewRes.json()) as { items: Array<{ title: string }> };
    expect(body.items.some((t) => t.title === "Agent-created task")).toBe(true);

    await db.close();
  });
});

describe("TaskHub E2E: Dynamic Choice Sets (_srv_options) & Two Clients", () => {
  it("supports soft archiving options and automatic invalidation across Web UI and Admin CLI clients", async () => {
    const { db, server } = await createTaskHubApp({ seed: true });
    const customFetch = makeFetch(server);

    const web = createTaskHubWebController({
      baseUrl: "http://taskhub.test",
      sessionToken: "sess-member-web",
      projectId: "p-1",
      fetch: customFetch,
    });
    const admin = createTaskHubAdminCli({
      baseUrl: "http://taskhub.test",
      sessionToken: "sess-admin-panel",
      fetch: customFetch,
    });

    // Non-admin cannot create category option
    await expect(
      web.client.options.create({ set_key: "task_category", key: "ops", label: "Ops" }),
    ).rejects.toThrow();

    // Admin creates a new category option
    const opt = await admin.createCategory("security", "Sikkerhet", "#7c3aed");
    expect(opt.active).toBe(true);

    // Web loads projectTasks (populates cache)
    const before = await web.loadProjectTasks();
    expect(before).toHaveLength(4);
    expect(web.state.cachedProjectTasks).not.toBeNull();

    // Web creates a task with the new category -> auto-invalidates cache!
    const created = await web.createTask("Sjekk header-validering", { category_id: opt.id });
    expect(web.state.cachedProjectTasks).toBeNull();
    expect(web.state.invalidatedHistory.at(-1)).toEqual([
      "adminTaskAudit",
      "myAssignedTasks",
      "projectTasks",
    ]);

    // Admin archives the category option (soft archive active = false)
    const archived = await admin.archiveCategory(opt.id);
    expect(archived.active).toBe(false);

    // Active dropdown no longer shows archived option, includeArchived=true still shows it
    const activeList = await admin.listCategories(false);
    expect(activeList.items.some((o) => o.id === opt.id)).toBe(false);
    const allList = await admin.listCategories(true);
    expect(allList.items.some((o) => o.id === opt.id && o.active === false)).toBe(true);

    // New task using archived option is rejected (422 OptionArchived)
    await expect(web.createTask("Should fail", { category_id: opt.id })).rejects.toMatchObject({
      problem: { code: "OptionArchived", status: 422 },
    });

    // Existing historical task STILL reads cleanly with category.active === false
    const after = await web.loadProjectTasks();
    const histTask = after.find((t) => t.id === created.task_id)!;
    expect(histTask.category?.label).toBe("Sikkerhet");
    expect(histTask.category?.active).toBe(false);

    // Admin audit sees all 5 tasks
    const audit = await admin.audit();
    expect(audit.items).toHaveLength(5);

    await db.close();
  });
});

describe("TaskHub E2E: Schema Evolution (diff & compiler guardrail)", () => {
  it("distinguishes renamed_from from destructive drop and flags broken handler via tsc", () => {
    const oldSpec = JSON.parse(
      readFileSync(join(TASKHUB_ROOT, "dist/srv.json"), "utf8"),
    ) as SrvSpec;
    expect(validateSpec(oldSpec).valid).toBe(true);

    // Add field + rename field with renamed_from -> non-destructive DB diff
    const evolved = structuredClone(oldSpec);
    evolved.entities.Task!.fields.priority = { type: "int", default: 3 };
    delete evolved.entities.Task!.fields.title;
    evolved.entities.Task!.fields.headline = {
      type: "string",
      renamed_from: "title",
      constraints: { min_len: 1, max_len: 200 },
    };
    const evoDiff = diffSpecs(oldSpec, evolved);
    expect(evoDiff.hasDestructiveDbChanges).toBe(false);
    expect(evoDiff.dbChanges.some((c) => c.kind === "RENAME_FIELD" && c.from === "title")).toBe(
      true,
    );
    expect(evoDiff.dbChanges.some((c) => c.kind === "ADD_FIELD" && c.field === "priority")).toBe(
      true,
    );

    // Breaking a command output field in a temp copy -> tsc flags src/handlers/archiveTask.ts without touching src/
    const tmp = mkdtempSync(join(tmpdir(), "srv-evo-"));
    tempDirs.push(tmp);
    cpSync(join(TASKHUB_ROOT, "src"), join(tmp, "src"), { recursive: true });
    cpSync(join(TASKHUB_ROOT, "tsconfig.json"), join(tmp, "tsconfig.json"));
    const brokenSpec = structuredClone(oldSpec);
    brokenSpec.commands.archiveTask!.output.archived_at = { type: "timestamp" };
    writeGeneratedFiles(brokenSpec, join(tmp, "gen"), { dialect: "sqlite" });

    // Create minimal tsconfig targeting only gen + src/handlers/archiveTask.ts
    writeFileSync(
      join(tmp, "tsconfig.evo.json"),
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2023",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            strict: true,
            skipLibCheck: true,
            noEmit: true,
            types: ["node"],
            typeRoots: [join(REPO_ROOT, "node_modules/@types")],
            paths: {
              "@srv/format": [join(REPO_ROOT, "packages/srv-format/dist/index.d.ts")],
              "@srv/sql": [join(REPO_ROOT, "packages/srv-sql/dist/index.d.ts")],
            },
          },
          include: ["gen/types.ts", "gen/handlers.ts", "src/handlers/archiveTask.ts"],
        },
        null,
        2,
      ),
      "utf8",
    );

    const tscBin = join(REPO_ROOT, "node_modules/typescript/bin/tsc");
    let tscFailed = false;
    let output = "";
    try {
      execFileSync(process.execPath, [tscBin, "-p", join(tmp, "tsconfig.evo.json")], {
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (err: any) {
      tscFailed = true;
      output = `${err.stdout ?? ""}\n${err.stderr ?? ""}`;
    }
    expect(tscFailed).toBe(true);
    expect(output).toContain("archived_at");
    expect(output).toContain("archiveTask.ts");
  });
});

describe("TaskHub AI-Native Guardrails: gen/testing.ts & srv test-auth", () => {
  it("runs handler integration tests through full 10-step pipeline via createTestHarness (zero mocks)", async () => {
    const harness = await createTestHarness({
      handlers: { createTask, archiveTask },
    });

    const alice = await harness.seedUser({
      id: "u-alice",
      email: "alice@acme.test",
      name: "Alice",
      role: "member",
    });
    const bob = await harness.seedUser({
      id: "u-bob",
      email: "bob@acme.test",
      name: "Bob",
      role: "member",
    });

    const now = "2026-01-01T00:00:00.000Z";
    await harness.db.execute(
      `INSERT INTO "project" (id, created_at, updated_at, version, created_by_id, slug, name, is_private) VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
      ["p-h1", now, now, alice.id, "harness-proj", "Harness Project", false],
    );

    const aliceWeb = harness.asActor({ id: alice.id, role: "member", clientId: "web" });
    const bobWeb = harness.asActor({ id: bob.id, role: "member", clientId: "web" });

    // Alice creates a task
    const created = await aliceWeb.command<{ data: { task_id: string; version: number } }>(
      "createTask",
      { project_id: "p-h1", title: "Test via harness", internal_cost_cents: 12300 },
      { idempotencyKey: "h-create-1" },
    );
    expect(created.status).toBe(200);
    const taskId = created.body.data.task_id;

    // BOLA check: Bob cannot archive Alice's task
    const bobArchive = await bobWeb.command(
      "archiveTask",
      { task_id: taskId, expected_version: 1 },
      { idempotencyKey: "h-bob-1" },
    );
    expect(bobArchive.status).toBe(403);

    // Alice archives her own task -> 200 + outbox event recorded atomically
    const aliceArchive = await aliceWeb.command(
      "archiveTask",
      { task_id: taskId, expected_version: 1 },
      { idempotencyKey: "h-alice-1" },
    );
    expect(aliceArchive.status).toBe(200);

    const outbox = await harness.getOutbox();
    expect(outbox.map((e) => e.event_name)).toEqual(["TaskCreated", "TaskArchived"]);
    expect(outbox[1]?.payload.archived_by_id).toBe(alice.id);

    await harness.close();
  });

  it("passes automated srv test-auth invariants and matches checked-in auth matrix snapshot", async () => {
    const specPath = join(TASKHUB_ROOT, "dist/srv.json");
    const snapPath = join(TASKHUB_ROOT, "srv.auth-matrix.snap.json");
    const { result, report } = await runTestAuth(specPath, { snapshotPath: snapPath });
    expect(result.ok).toBe(true);
    expect(report?.snapshotStatus).toBe("matched");
    expect(report?.invariants.every((i) => i.ok)).toBe(true);
  });

  it("ignores untrusted extra_where from HTTP view requests and rejects invalid sort_by or cursor with 422", async () => {
    const { db, server } = await createTaskHubApp({ seed: true });
    const postView = (body: unknown) =>
      server.fetch(
        new Request("http://taskhub.test/v1/views/projectTasks", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-session-token": "sess-member-web" },
          body: JSON.stringify(body),
        }),
      );

    // Injecting extra_where over HTTP must be ignored (all 4 rows returned instead of filtered)
    const injected = await postView({
      params: { project_id: "p-1" },
      extra_where: [{ field: "title", op: "eq", value: "nonexistent-title" }],
    });
    expect(injected.status).toBe(200);
    const injBody = (await injected.json()) as { items: unknown[] };
    expect(injBody.items).toHaveLength(4);

    // Invalid sort_by returns 422 ValidationError
    const badSort = await postView({
      params: { project_id: "p-1" },
      sort_by: [{ field: "internal_cost_cents", dir: "desc" }],
    });
    expect(badSort.status).toBe(422);

    // Malformed cursor returns 422 ValidationError
    const badCursor = await postView({
      params: { project_id: "p-1" },
      cursor: "!!!not-base64-json!!!",
    });
    expect(badCursor.status).toBe(422);

    await db.close();
  });
});
