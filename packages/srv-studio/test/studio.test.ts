import { type ChildProcess, spawn } from "node:child_process";
import { request } from "node:http";
import { join } from "node:path";
import type { SrvSpec } from "@srv/format";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  createStudio,
  type DiffResponse,
  type DraftResponse,
  type MatrixResponse,
  type PreviewMeta,
  type PreviewResult,
  type SpecResponse,
  type StudioStatus,
} from "../src/index.js";
import { repo, TestApp } from "./fixture.js";

const SPEC = "spec/service.spec.ts";
const SNAPSHOT = "srv.auth-matrix.snap.json";
type ActionResult = { ok: boolean; message?: string; status: StudioStatus };

let app: TestApp;
const status = () => app.get<StudioStatus>("/api/status");
const codes = (s: StudioStatus) => s.blocked_by.map((b) => b.code);
const act = async (id: string) => (await app.post<ActionResult>(`/api/actions/${id}`)).body;
const approve = (review_id: string | null) =>
  app.post<{ message: string }>(
    "/api/approve",
    { review_id },
    { "X-Studio-Token": app.studio.token },
  );

describe("status and phases", () => {
  afterEach(() => app.stop());

  it("reports an untouched app as ready for tests, the same way every time", async () => {
    app = await TestApp.start();
    const s = await status();
    expect(s.phases.map((p) => p.state)).toEqual(["ok", "ok", "ok", "ok", "blocked"]);
    expect(s.phase).toBe("verification");
    expect(codes(s)).toEqual(["TESTS_NOT_RUN"]);
    expect(s.next_action).toMatchObject({ id: "test", requires_human: false });
    expect(s.iteration_budget?.exceeded).toBe(false);
    expect(await status()).toEqual(s);
  });

  it("walks a new command from spec to done", async () => {
    app = await TestApp.start((a) => {
      a.write(
        "test/smoke.test.ts",
        'import { expect, it } from "vitest";\nit("adds", () => expect(1 + 1).toBe(2));\n',
      );
    });
    app.edit(
      SPEC,
      "// 6. Service definition",
      `const renameTask = command("renameTask", {
  access: allow.role("admin"),
  clients: ["admin"],
  input: { task_id: f.uuid(), title: f.string().length(1, 200) },
  output: { task_id: f.uuid() },
  writes: [Task],
});
// 6. Service definition`,
    );
    app.edit(SPEC, "[createTask, archiveTask]", "[createTask, archiveTask, renameTask]");

    let s = await status();
    expect(s.phase).toBe("spec");
    expect(codes(s)).toEqual(["SPEC_JSON_OUT_OF_DATE"]);
    expect(s.next_action.id).toBe("build");
    // Reading the status changes nothing on disk.
    expect(app.read("dist/srv.json")).not.toContain("renameTask");

    s = (await act("build")).status;
    expect(s.phase).toBe("security");
    expect(codes(s)).toEqual(["AUTH_SNAPSHOT_MISMATCH"]);
    expect(s.next_action).toMatchObject({ id: "approve", command: null, requires_human: true });

    expect((await approve(s.security.review_id)).status).toBe(200);
    expect(app.read(SNAPSHOT)).toContain("renameTask");

    s = await status();
    expect(codes(s)).toEqual(["GEN_OUT_OF_DATE"]);
    expect(s.generation.out_of_date).toContain("handlers.ts");

    s = (await act("gen")).status;
    expect(s.phase).toBe("handlers");
    expect(s.blocked_by[0]).toMatchObject({ code: "HANDLER_MISSING", items: ["renameTask"] });
    expect(s.blocked_by[1]?.code).toBe("TYPECHECK_FAILED");

    app.write(
      "src/handlers/renameTask.ts",
      `import type { RenameTaskHandler } from "../../gen/handlers.js";
export const renameTask: RenameTaskHandler = async (input, ctx) => {
  await ctx.tx.Task.update(input.task_id, { title: input.title });
  return { task_id: input.task_id };
};
`,
    );
    s = await status();
    expect(codes(s)).toEqual(["TYPECHECK_FAILED"]);
    app.edit(
      "src/server.ts",
      'import { createTask } from "./handlers/createTask.js";',
      'import { createTask } from "./handlers/createTask.js";\nimport { renameTask } from "./handlers/renameTask.js";',
    );
    app.edit("src/server.ts", "      archiveTask,\n", "      archiveTask,\n      renameTask,\n");
    s = await status();
    expect(codes(s)).toEqual(["TESTS_NOT_RUN"]);

    s = (await act("test")).status;
    expect(s.verification.last_run).toMatchObject({ ok: true, passed: 1, failed: 0 });
    expect(s.phase).toBe("done");
    expect(s.blocked_by).toEqual([]);

    app.edit("test/smoke.test.ts", "toBe(2)", "toBe(3)");
    expect(codes(await status())).toEqual(["TESTS_OUT_OF_DATE"]);
    s = (await act("test")).status;
    expect(s.blocked_by[0]).toMatchObject({ code: "TESTS_FAILED", items: ["adds"] });
  });

  it("explains a spec that does not build and keeps showing the last valid one", async () => {
    app = await TestApp.start();
    app.edit(SPEC, 'project_id: f.ref("Project")', 'project_id: f.ref("Projekt")');
    const s = await status();
    expect(s.phase).toBe("spec");
    expect(s.blocked_by[0]?.code).toBe("SPEC_BUILD_FAILED");
    expect(s.blocked_by[0]?.message).toContain('Did you mean "Project"?');
    expect(s.next_action.id).toBe("fix_spec");
    expect((await app.get<SpecResponse>("/api/spec")).source).toBe("file");

    app.edit(SPEC, 'f.ref("Projekt")', 'f.ref("Project")');
    expect((await status()).phase).toBe("verification");
  });

  it("warns when one iteration adds more than two entities or four views", async () => {
    app = await TestApp.start();
    const names = ["Alpha", "Beta", "Gamma"];
    const entities = names.map(
      (n) =>
        `const ${n} = entity("${n}", { fields: { name: f.string() }, visibility: { row: allow.authenticated() } });`,
    );
    app.edit(SPEC, "// 3. Data views", `${entities.join("\n")}\n// 3. Data views`);
    app.edit(SPEC, "entities: [Project, Task]", `entities: [Project, Task, ${names.join(", ")}]`);
    expect((await status()).iteration_budget).toMatchObject({
      base: "HEAD",
      entities: { added: names, limit: 2, exceeded: true },
      views: { added: [], limit: 4, exceeded: false },
      exceeded: true,
    });
    await act("build");
    app.commit();
    expect((await status()).iteration_budget?.exceeded).toBe(false);
  });
});

describe("security review", () => {
  beforeAll(async () => {
    app = await TestApp.start();
    app.edit(
      SPEC,
      'clients: ["web", "admin"], // blocks both mobile and mcp_agent',
      'clients: ["web", "admin", "mcp_agent"],',
    );
    app.edit(SPEC, 'allow.owner("assignee_id"), allow.role("admin")', "allow.authenticated()");
    app.edit(SPEC, "    name: f.string().length(2, 80),\n", "");
  });
  afterAll(() => app.stop());

  it("groups the diff by object and marks what a person must see", async () => {
    const { base, objects } = await app.get<DiffResponse>("/api/diff");
    expect(base).toBe("HEAD");
    const find = (name: string) => objects.find((o) => o.name === name)!;
    expect(find("Task").changes).toContainEqual(
      expect.objectContaining({
        kind: "POLICY_WIDENED",
        path: "visibility.fields.internal_cost_cents",
        security: true,
      }),
    );
    expect(find("archiveTask")).toMatchObject({ section: "command", status: "changed" });
    expect(find("archiveTask").changes).toContainEqual(
      expect.objectContaining({ kind: "AGENT_EXPOSED", security: true }),
    );
    // The column and the contract change are the same thing, so there is one line for it.
    expect(find("Project").changes).toEqual([
      expect.objectContaining({
        kind: "DROP_FIELD",
        field: "name",
        destructive: true,
        breaking: true,
      }),
    ]);
  });

  it("shows the matrix next to the approved one", async () => {
    const { matrix, approved } = await app.get<MatrixResponse>("/api/matrix");
    expect(matrix["web:viewer"]?.views.projectTasks).toMatchObject({ omitted_fields: [] });
    expect(approved?.["web:viewer"]?.views.projectTasks).toMatchObject({
      omitted_fields: ["internal_cost_cents"],
    });
    expect(matrix["web:member"]?.views.adminTaskAudit).toBe("DENIED:ClientNotAllowed");
  });

  it("approves only the version that was on screen, and only from the page", async () => {
    const before = app.read(SNAPSHOT);
    const early = await status();
    expect((await approve(early.security.review_id)).body.message).toContain("not up to date");

    const { status: s } = await act("build");
    expect(codes(s)).toEqual(["AUTH_SNAPSHOT_MISMATCH", "SECURITY_REVIEW_REQUIRED"]);
    const { review_id } = s.security;
    const agent = await app.post<{ code: string }>("/api/approve", { review_id });
    expect(agent).toMatchObject({ status: 403, body: { code: "HumanApprovalRequired" } });
    expect((await approve("something-else")).status).toBe(409);
    expect(app.read(SNAPSHOT)).toBe(before);

    expect((await approve(review_id)).status).toBe(200);
    expect(app.read(SNAPSHOT)).not.toBe(before);
    const after = await status();
    expect(after.phases[1]).toMatchObject({ id: "security", state: "ok" });
    expect(after.security.approved_in_studio).toBe(true);

    // The next change to the spec needs a review of its own.
    app.edit(SPEC, "allow.any(allow.authenticated())", "allow.public()");
    await act("build");
    expect((await status()).security.approved_in_studio).toBe(false);
  });
});

describe("preview", () => {
  beforeAll(async () => {
    app = await TestApp.start();
  });
  afterAll(() => app.stop());

  const as = (client: string | null, user_id: string | null = null) => ({
    view: async (name: string, params: Record<string, unknown> = {}) =>
      (
        await app.post<PreviewResult>("/api/preview/call", {
          kind: "view",
          name,
          client,
          user_id,
          body: { params },
        })
      ).body,
    command: async (name: string, body: Record<string, unknown>) =>
      (
        await app.post<PreviewResult>("/api/preview/call", {
          kind: "command",
          name,
          client,
          user_id,
          body,
        })
      ).body,
  });
  const items = (r: PreviewResult) => r.body.items as Array<Record<string, unknown>>;
  const project = { project_id: "p-1" };

  it("offers an actor for every role, the agent and nobody", async () => {
    const meta = await app.get<PreviewMeta>("/api/preview");
    expect(meta.seed).toBe("app");
    expect(meta.out_of_date).toBe(false);
    expect(meta.personas.map((p) => [p.id, p.client, p.user_id])).toEqual([
      ["admin", "admin", "u-admin"],
      ["member", "web", "u-member"],
      ["viewer", "web", "u-viewer"],
      ["mcp_agent", "mcp_agent", "u-agent"],
      ["anonymous", null, null],
    ]);
    expect(meta.lookup.Project).toEqual([{ id: "p-1", label: "TaskHub Core", version: 1 }]);
  });

  it("filters rows and leaves out fields by actor", async () => {
    const admin = items(await as("web", "u-admin").view("projectTasks", project));
    const member = items(await as("web", "u-member").view("projectTasks", project));
    const viewer = items(await as("web", "u-viewer").view("projectTasks", project));
    const withCost = (rows: typeof admin) => rows.filter((r) => "internal_cost_cents" in r).length;
    expect([admin.length, withCost(admin)]).toEqual([4, 4]);
    expect([member.length, withCost(member)]).toEqual([4, 2]);
    expect([viewer.length, withCost(viewer)]).toEqual([3, 0]);
    expect((await as("mcp_agent", "u-agent").view("adminTaskAudit")).status).toBe(403);
    expect((await as(null).view("projectTasks", project)).status).toBe(401);
  });

  it("runs commands through the real pipeline and tells which views changed", async () => {
    const member = as("web", "u-member");
    const input = { project_id: "p-1", title: "From Studio" };
    const res = await member.command("createTask", input);
    expect(res.status).toBe(200);
    expect(res.invalidates).toEqual(["adminTaskAudit", "myAssignedTasks", "projectTasks"]);
    // The same form twice is two commands, not a replay.
    await member.command("createTask", input);
    expect(items(await member.view("projectTasks", project))).toHaveLength(6);
    expect((await as("web", "u-viewer").command("createTask", input)).status).toBe(403);

    await app.post("/api/preview/reset");
    expect(items(await member.view("projectTasks", project))).toHaveLength(4);
  });

  it("loads a changed handler, and shows why it fails", async () => {
    const { run } = await as("web", "u-member").view("myAssignedTasks");
    app.edit(
      "src/handlers/createTask.ts",
      "  if (input.assignee_id) {",
      '  if (input.title === "boom") throw new Error("kaboom");\n  if (input.assignee_id) {',
    );
    const res = await as("web", "u-member").command("createTask", { ...project, title: "boom" });
    expect(res.run).toBeGreaterThan(run);
    expect(res.status).toBe(500);
    expect(res.debug_error).toContain("kaboom");
    expect(JSON.stringify(res.body)).not.toContain("kaboom");
  });

  it("refuses unknown actors", async () => {
    const call = { kind: "view", name: "projectTasks", body: {} };
    const user = await app.post("/api/preview/call", { ...call, client: "web", user_id: "nobody" });
    const client = await app.post("/api/preview/call", { ...call, client: "nope" });
    expect([user.status, client.status]).toEqual([409, 409]);
    expect((await app.post("/api/preview/call", { kind: "sql", name: "x" })).status).toBe(422);
  });
});

describe("spec drafts", () => {
  beforeAll(async () => {
    app = await TestApp.start();
  });
  afterAll(() => app.stop());
  const check = async (spec: unknown) =>
    (await app.post<DraftResponse>("/api/draft", { spec })).body;

  it("validates an edited spec and compares it, without touching a file", async () => {
    const files = [SPEC, "dist/srv.json", SNAPSHOT].map((f) => app.read(f));
    const { spec, source } = await app.get<SpecResponse>("/api/spec");
    expect(source).toBe("build");
    expect(await check(spec)).toMatchObject({ valid: true, errors: [], objects: [] });

    const draft = structuredClone(spec);
    draft.commands.createTask!.writes = ["Project", "Task"];
    draft.commands.createTask!.clients = draft.commands.createTask!.clients.filter(
      (c) => c !== "mobile",
    );
    draft.entities.Task!.fields.due_at = { type: "timestamp", nullable: true };
    const ok = await check(draft);
    expect(ok.valid).toBe(true);
    expect(ok.objects.map((o) => `${o.section} ${o.name}`)).toEqual([
      "entity Task",
      "command createTask",
    ]);
    expect(ok.invalidation_map).toEqual(spec.derived?.invalidation_map);

    draft.views.projectTasks!.fields.push("due_date");
    const bad = await check(draft);
    expect(bad.valid).toBe(false);
    expect(bad.errors[0]).toMatchObject({ code: "UNKNOWN_VIEW_FIELD" });
    expect(bad.errors[0]?.path).toContain("views.projectTasks");
    expect([SPEC, "dist/srv.json", SNAPSHOT].map((f) => app.read(f))).toEqual(files);
  });

  it("answers with errors for documents that are not a spec at all", async () => {
    for (const doc of [null, 1, [], {}, { format: "srv/1", entities: 3 }]) {
      const res = await check(doc);
      expect(res.valid).toBe(false);
      expect(res.errors.length).toBeGreaterThan(0);
    }
  });
});

describe("server", () => {
  beforeAll(async () => {
    app = await TestApp.start();
  });
  afterAll(() => app.stop());

  /** fetch() does not let a test set Host. */
  const raw = (method: string, path: string, headers: Record<string, string>) =>
    new Promise<number>((done, fail) => {
      const req = request(app.studio.url + path, { method, headers }, (res) => {
        res.resume();
        done(res.statusCode!);
      });
      req.on("error", fail);
      req.end(method === "POST" ? "{}" : undefined);
    });

  it("does not answer other websites", async () => {
    const json = { "Content-Type": "application/json" };
    expect(await raw("GET", "/api/status", { Host: "evil.example" })).toBe(403);
    expect(await raw("GET", "/", { Host: "evil.example:4100" })).toBe(403);
    expect(
      await raw("POST", "/api/actions/build", { ...json, Origin: "https://evil.example" }),
    ).toBe(403);
    expect(await raw("POST", "/api/actions/build", { "Content-Type": "text/plain" })).toBe(415);
    expect(await raw("POST", "/api/actions/build", { ...json, Origin: app.studio.url })).toBe(200);
    expect(await raw("GET", "/web/..%2f..%2fpackage.json", {})).toBe(404);
    expect(await raw("DELETE", "/api/status", json)).toBe(405);
  });

  it("serves the page with the approval token, which the API never gives away", async () => {
    const page = await fetch(app.studio.url);
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(await page.text()).toContain(app.studio.token);
    const script = await fetch(`${app.studio.url}/web/main.js`);
    expect(script.headers.get("content-type")).toContain("text/javascript");
    for (const path of ["/api/status", "/api/spec", "/api/diff", "/api/matrix"]) {
      expect(JSON.stringify(await app.get(path))).not.toContain(app.studio.token);
    }
  });

  it("pushes a new status over SSE when a file changes", async () => {
    const abort = new AbortController();
    const res = await fetch(`${app.studio.url}/api/events`, { signal: abort.signal });
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    const until = async (wanted: string) => {
      while (!text.includes(wanted)) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`The stream ended before "${wanted}".`);
        text += value;
      }
    };
    await until('"phase":"verification"');
    app.edit(SPEC, 'version: "1.0.0"', 'version: "1.0.1"');
    await until('"phase":"spec"');
    abort.abort();
  });

  it("refuses a folder that is not an app", async () => {
    await expect(createStudio({ appDir: repo, port: 0 })).rejects.toThrow("not an srv/1 app");
  });
});

describe("other apps", () => {
  const names = ["campus-lms", "clinic-care", "fleet-dispatch", "ledger-vault"].concat([
    "marketplace-hub",
    "nexus-erp",
  ]);

  it.concurrent.each(names)("previews %s on sample data", async (name) => {
    const studio = await createStudio({ appDir: join(repo, "examples", name), port: 0 });
    try {
      const get = async <T>(path: string) => (await (await fetch(studio.url + path)).json()) as T;
      const s = await get<StudioStatus>("/api/status");
      expect(s.phases.slice(0, 4).map((p) => p.state)).toEqual(["ok", "ok", "ok", "ok"]);
      const meta = await get<PreviewMeta>("/api/preview");
      const spec: SrvSpec = meta.spec;
      expect(meta.seed).toBe("sample");
      expect(Object.entries(meta.lookup).filter(([, rows]) => rows.length === 0)).toEqual([]);

      const admin = meta.personas[0]!;
      let rows = 0;
      for (const [view, def] of Object.entries(spec.views)) {
        if (!def.clients.includes(admin.client!)) continue;
        const required = Object.entries(def.params ?? {}).filter(([, p]) => !p.optional);
        if (required.length > 0) continue;
        const res = await fetch(`${studio.url}/api/preview/call`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "view", name: view, ...admin, body: {} }),
        });
        const result = (await res.json()) as PreviewResult;
        expect([200, 403]).toContain(result.status);
        rows += (result.body.items as unknown[] | undefined)?.length ?? 0;
      }
      expect(rows).toBeGreaterThan(0);
    } finally {
      await studio.close();
    }
  });
});

describe("command line", () => {
  let child: ChildProcess;
  afterEach(() => void child.kill());

  it("starts for an app folder and prints the address", async () => {
    const bin = join(repo, "packages/srv-studio/dist/bin.js");
    child = spawn(process.execPath, [bin, "--app", "examples/taskhub", "--port", "0"], {
      cwd: repo,
    });
    const line = await new Promise<string>((done) => {
      child.stdout!.once("data", (d: Buffer) => done(d.toString()));
    });
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(line)![0];
    const s = (await (await fetch(`${url}/api/status`)).json()) as StudioStatus;
    expect(s.app).toMatchObject({ name: "taskhub", service: "acme.taskhub" });
  });
});
