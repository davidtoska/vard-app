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
  port,
  rel,
  view,
} from "@srv/spec";
import { describe, expect, it } from "vitest";
import { generateAll } from "../src/index.js";

function taskHubSpec() {
  const TaskStatus = enumType("TaskStatus", ["todo", "in_progress", "done", "archived"]);
  const Project = entity("Project", {
    fields: { slug: f.string().unique(), name: f.string() },
    visibility: { row: allow.authenticated() },
  });
  const Task = entity("Task", {
    fields: {
      project_id: f.ref("Project"),
      assignee_id: f.ref("User").optional(),
      category_id: f.choice("task_category", { managed_by_roles: ["admin"] }).optional(),
      title: f.string().length(1, 200),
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
  const TaskCreated = event("TaskCreated", { payload: { task_id: f.uuid() } });
  const TaskArchived = event("TaskArchived", { payload: { task_id: f.uuid() } });
  return desugarService(
    defineService({
      service: { id: "acme.taskhub", name: "TaskHub", version: "1.0.0" },
      clients: {
        web: { label: "Web App", auth: "session", actor_kind: "user", default_exposed: true },
        mobile: { label: "Mobile App", auth: "bearer", actor_kind: "user", default_exposed: true },
        admin: { label: "Admin Panel", auth: "session", actor_kind: "user", default_exposed: true },
        mcp_agent: {
          label: "AI Agent",
          auth: "api_key",
          actor_kind: "agent",
          default_exposed: false,
        },
      },
      auth: { roles: ["viewer", "member", "admin"], default_role: "member" },
      types: [TaskStatus],
      entities: [Project, Task],
      events: [TaskCreated, TaskArchived],
      views: [
        view("projectTasks", {
          from: Task,
          access: allow.authenticated(),
          clients: ["web", "mobile", "admin", "mcp_agent"],
          params: { project_id: f.uuid(), status: f.ref(TaskStatus).optional() },
          where: [
            { field: "project_id", op: "eq", param: "project_id" },
            { field: "status", op: "eq", param: "status", optional: true },
          ],
          fields: ["id", "title", "status", "internal_cost_cents"],
          include: { assignee: { fields: ["id", "name", "email"] } },
        }),
        view("myAssignedTasks", {
          from: Task,
          access: allow.authenticated(),
          row_scope: allow.owner("assignee_id"),
          fields: ["id", "title", "status"],
        }),
        view("adminTaskAudit", {
          from: Task,
          access: allow.role("admin"),
          clients: ["admin"],
          fields: ["id", "title", "internal_cost_cents", "created_by_id"],
        }),
      ],
      commands: [
        command("createTask", {
          access: allow.role("member", "admin"),
          clients: ["web", "mobile", "admin", "mcp_agent"],
          idempotency: "optional",
          input: { project_id: f.uuid(), title: f.string().length(1, 200) },
          output: { task_id: f.uuid(), version: f.int() },
          errors: { ProjectNotFound: 404 },
          target: {
            name: "project",
            entity: Project,
            by: "project_id",
            not_found_error: "ProjectNotFound",
          },
          reads: [Project],
          writes: [Task],
          emits: [TaskCreated],
        }),
        command("archiveTask", {
          access: allow.any(allow.owner(), allow.role("admin")),
          clients: ["web", "admin"],
          idempotency: "required",
          input: { task_id: f.uuid(), expected_version: f.int() },
          output: { task_id: f.uuid(), status: f.ref(TaskStatus), version: f.int() },
          errors: { TaskNotFound: 404, AlreadyArchived: 409, VersionConflict: 409 },
          target: {
            name: "task",
            entity: Task,
            by: "task_id",
            lock: "for_update",
            optimistic_lock_param: "expected_version",
            not_found_error: "TaskNotFound",
            conflict_error: "VersionConflict",
          },
          reads: [Task],
          writes: [Task],
          emits: [TaskArchived],
        }),
      ],
    }),
  );
}

describe("@srv/codegen", () => {
  it("generates all expected artifacts and strictly scopes client SDKs & MCP manifest", () => {
    const files = generateAll(taskHubSpec(), { dialect: "sqlite" });

    expect(files.has("schema.sql")).toBe(true);
    expect(files.has("schema.postgres.sql")).toBe(true);
    expect(files.has("schema.sqlite.sql")).toBe(true);
    expect(files.has("types.ts")).toBe(true);
    expect(files.has("views.ts")).toBe(true);
    expect(files.has("handlers.ts")).toBe(true);
    expect(files.has("router.ts")).toBe(true);
    expect(files.has("testing.ts")).toBe(true);
    expect(files.get("testing.ts")).toContain("export async function createTestHarness");
    expect(files.has("clients/web.ts")).toBe(true);
    expect(files.has("clients/mobile.ts")).toBe(true);
    expect(files.has("clients/admin.ts")).toBe(true);
    expect(files.has("clients/mcp_agent.ts")).toBe(true);
    expect(files.has("contracts/openapi.json")).toBe(true);
    expect(files.has("contracts/mcp.json")).toBe(true);

    // web.ts must NOT contain adminTaskAudit
    const webSdk = files.get("clients/web.ts")!;
    expect(webSdk).toContain("projectTasks:");
    expect(webSdk).toContain("myAssignedTasks:");
    expect(webSdk).toContain("createTask:");
    expect(webSdk).toContain("archiveTask:");
    expect(webSdk).not.toContain("adminTaskAudit");

    // mobile.ts must NOT contain adminTaskAudit or archiveTask
    const mobileSdk = files.get("clients/mobile.ts")!;
    expect(mobileSdk).toContain("createTask:");
    expect(mobileSdk).not.toContain("adminTaskAudit");
    expect(mobileSdk).not.toContain("archiveTask");

    // admin.ts contains all views & commands
    const adminSdk = files.get("clients/admin.ts")!;
    expect(adminSdk).toContain("adminTaskAudit:");
    expect(adminSdk).toContain("archiveTask:");

    // mcp.json contains ONLY projectTasks and createTask
    const mcp = JSON.parse(files.get("contracts/mcp.json")!);
    expect(mcp.tools.map((t: { name: string }) => t.name).sort()).toEqual([
      "createTask",
      "projectTasks",
    ]);

    // Field-policy protected fields are typed optional in types.ts
    const typesTs = files.get("types.ts")!;
    expect(typesTs).toContain("internal_cost_cents?: number | null;");
    expect(typesTs).toContain("email?: string;");

    // OpenAPI 3.1 structure
    const openapi = JSON.parse(files.get("contracts/openapi.json")!);
    expect(openapi.openapi).toBe("3.1.0");
    expect(openapi.paths["/v1/views/projectTasks"]).toBeDefined();
    expect(openapi.paths["/v1/commands/archiveTask"]).toBeDefined();
  });

  it("emits optional default-valued inputs, array schemas, has_many array types, enum port imports, safe ServicePorts cast, AuthZ-before-lock, and SQLite exists param order", () => {
    const Kind = enumType("Kind", ["a", "b"]);
    const Parent = entity("Parent", {
      fields: { name: f.string() },
      relations: { children: rel.hasMany("Child", "parent_id") },
      visibility: { row: allow.authenticated() },
    });
    const Child = entity("Child", {
      fields: { parent_id: f.ref("Parent"), title: f.string() },
      visibility: { row: allow.authenticated() },
    });
    const CheckPort = port("CheckPort", {
      methods: {
        verify: {
          input: { kind: f.ref(Kind) },
          output: { ok: f.bool() },
        },
      },
    });
    const spec = desugarService(
      defineService({
        service: { id: "acme.genx", name: "GenX", version: "1.0.0" },
        clients: {
          anon: { label: "Anon", auth: "none", actor_kind: "anonymous", default_exposed: false },
          web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        },
        auth: { roles: ["member", "admin"], default_role: "member" },
        types: [Kind],
        entities: [Parent, Child],
        ports: [CheckPort],
        views: [
          view("parents", {
            from: Parent,
            access: allow.public(),
            clients: ["anon", "web"],
            params: { kinds: f.array(f.ref(Kind)).optional() },
            fields: ["id", "name"],
            include: { children: { fields: ["id", "title"], limit: 5 } },
          }),
        ],
        commands: [
          command("mutateParent", {
            access: allow.where(e.exists("children", "c", (c) => e.eq(c.title!, "ok"))),
            clients: ["web"],
            idempotency: "required",
            cache_domain_errors: true,
            input: {
              parent_id: f.uuid(),
              expected_version: f.int(),
              enabled: f.bool().default(true),
            },
            output: { ok: f.bool() },
            errors: { ParentNotFound: 404, VersionConflict: 409 },
            target: {
              name: "parent",
              entity: Parent,
              by: "parent_id",
              optimistic_lock_param: "expected_version",
              not_found_error: "ParentNotFound",
              conflict_error: "VersionConflict",
            },
            writes: [Parent],
            uses_ports: [CheckPort],
          }),
        ],
      }),
    );

    const files = generateAll(spec, { dialect: "sqlite" });
    const typesTs = files.get("types.ts")!;
    expect(typesTs).toContain('export type ActorRole = Role | "anonymous";');
    expect(typesTs).toContain("children: Array<{");
    expect(typesTs).toContain("enabled?: boolean;");

    const handlersTs = files.get("handlers.ts")!;
    expect(handlersTs).toContain("Kind");
    expect(handlersTs).toContain("export interface CheckPort {");
    expect(handlersTs).not.toContain("CheckPortPort");
    expect(handlersTs).toContain("count(where?: Partial<Row>): Promise<number>;");
    expect(handlersTs).toContain("exists(where: Partial<Row>): Promise<boolean>;");

    const routerTs = files.get("router.ts")!;
    expect(routerTs).toContain("config as unknown as { ports?: Record<string, unknown> }");
    expect(routerTs).toContain("const targetIdPh = pCol.add(targetRow.id);");
    expect(routerTs.indexOf("Step 8: Evaluate command.access")).toBeLessThan(
      routerTs.indexOf("Step 9: Optimistic lock check"),
    );

    const testingTs = files.get("testing.ts")!;
    expect(testingTs).toContain("async seedOption(");
    expect(testingTs).toContain("fetch: (input: RequestInfo | URL");

    const openapi = JSON.parse(files.get("contracts/openapi.json")!);
    const cmdReq =
      openapi.paths["/v1/commands/mutateParent"].post.requestBody.content["application/json"].schema
        .required;
    expect(cmdReq).toEqual(["parent_id", "expected_version"]);
    expect(cmdReq).not.toContain("enabled");

    // Hardened OpenAPI: securitySchemes, ProblemDetails, full view 200 schema, no extra_where forwarding
    expect(openapi.components.securitySchemes.sessionAuth).toBeDefined();
    expect(openapi.components.schemas.ProblemDetails).toBeDefined();
    const view200 =
      openapi.paths["/v1/views/parents"].post.responses["200"].content["application/json"].schema;
    expect(view200.required).toEqual(["items", "page_info"]);
    expect(view200.properties.items.items.properties.children.type).toBe("array");
    expect(openapi.paths["/v1/system/options/{set_key}"]).toBeUndefined(); // no choice_sets

    // Client SDK omits options when no choice_sets exist & supports AbortSignal
    const webSdk = files.get("clients/web.ts")!;
    expect(webSdk).not.toContain("options:");
    expect(webSdk).toContain("signal?: AbortSignal");

    // Router strips extra_where from HTTP view body, maps UNIQUE->409, and hides 500 details
    expect(routerTs).not.toContain("executeView(db, viewName, body");
    expect(routerTs).toContain("UniqueConflict");
    expect(routerTs).toContain("An unexpected internal error occurred.");

    // MCP view tool includes sort_by & TaskHub OpenAPI includes /v1/system/options/* + nullable enum
    const taskHubFiles = generateAll(taskHubSpec(), { dialect: "sqlite" });
    const thOpenApi = JSON.parse(taskHubFiles.get("contracts/openapi.json")!);
    expect(thOpenApi.paths["/v1/system/options/{set_key}"]).toBeDefined();
    expect(
      thOpenApi.paths["/v1/views/projectTasks"].post.requestBody.content["application/json"].schema
        .properties.params.properties.status.enum,
    ).toContain(null);
    expect(thOpenApi.paths["/v1/views/projectTasks"].post.requestBody.required).toBe(true);
    const thMcp = JSON.parse(taskHubFiles.get("contracts/mcp.json")!);
    const projTool = thMcp.tools.find((t: { name: string }) => t.name === "projectTasks");
    expect(projTool.inputSchema.properties.sort_by).toBeDefined();
  });
});

describe("generated names and contracts", () => {
  const withSpec = (change: (spec: ReturnType<typeof taskHubSpec>) => void) => {
    const spec = structuredClone(taskHubSpec());
    change(spec);
    return () => generateAll(spec);
  };

  it("names both origins when two generated types collide", () => {
    expect(
      withSpec((s) => {
        s.types!.ProjectRow = { kind: "enum", values: ["a"] };
      }),
    ).toThrow(/"ProjectRow" is produced by both enum type "ProjectRow" and entity "Project"/);
    expect(
      withSpec((s) => {
        Object.assign(Object.values(s.commands)[0]!.errors, { Quota: 409, QuotaError: 409 });
      }),
    ).toThrow(/QuotaError/);
  });

  it("puts security, closed inputs and the real page limit in the contracts", () => {
    const spec = structuredClone(taskHubSpec());
    spec.entities.Task!.query_limits = { max_limit: 7 };
    const files = generateAll(spec);
    const openapi = JSON.parse(files.get("contracts/openapi.json")!);
    const view = openapi.paths["/v1/views/projectTasks"].post;
    const schema = view.requestBody.content["application/json"].schema.properties;
    expect(view.security).toEqual([{ apiKeyAuth: [] }, { bearerAuth: [] }, { sessionAuth: [] }]);
    expect(schema.params.additionalProperties).toBe(false);
    expect(schema.limit.maximum).toBe(7);
    const mcp = JSON.parse(files.get("contracts/mcp.json")!);
    const tool = mcp.tools.find((t: { name: string }) => t.name === "projectTasks");
    expect(tool.inputSchema.properties.limit.maximum).toBe(7);
  });

  it("only gives the option methods to clients the router lets in", () => {
    const files = generateAll(taskHubSpec());
    expect(files.get("clients/web.ts")).toContain("/v1/system/options/create");
    expect(files.get("clients/mcp_agent.ts")).not.toContain("/v1/system/options/create");
    expect(files.get("schema.ts")).toContain("export const SQLITE_DDL");
  });
});

describe("text in the spec", () => {
  const spec = desugarService(
    defineService({
      service: { id: "acme.notes", name: "Notes", version: "1.0.0", description: "SERVICE" },
      clients: {
        bot: { label: "Bot", auth: "api_key", actor_kind: "agent", default_exposed: true },
      },
      auth: { roles: ["member", "admin"], default_role: "member" },
      entities: [
        entity("Note", {
          description: "ENTITY",
          fields: { body: f.string().describe("FIELD") },
          visibility: { row: allow.where(e.gt("row.updated_at", e.now())) },
        }),
      ],
      views: [
        view("notes", {
          description: "VIEW",
          from: "Note",
          access: allow.authenticated(),
          fields: ["id", "body"],
        }),
      ],
      commands: [
        command("addNote", {
          description: "COMMAND",
          handler_notes: ["if body is empty:", "  stop */ here", "", "insert Note"],
          access: allow.authenticated(),
          input: { body: f.string().describe("INPUT") },
          output: {},
          writes: ["Note"],
        }),
      ],
    }),
  );
  const files = generateAll(spec);

  it("stores notes and request.now as written", () => {
    expect(spec.commands.addNote!.handler_notes).toEqual([
      "if body is empty:",
      "  stop */ here",
      "",
      "insert Note",
    ]);
    expect(spec.entities.Note!.visibility.row.permit[0]).toEqual({
      op: "gt",
      left: { var: "row.updated_at" },
      right: { var: "request.now" },
    });
  });

  it("shows descriptions to API readers and notes only to the handler author", () => {
    const text = (name: string) => files.get(name)!;
    for (const word of ["VIEW", "COMMAND", "INPUT"])
      expect(text("contracts/mcp.json")).toContain(word);
    for (const word of ["SERVICE", "VIEW", "COMMAND", "INPUT", "FIELD"]) {
      expect(text("contracts/openapi.json")).toContain(word);
    }
    expect(text("handlers.ts")).toContain(" *   stop *\\/ here\n *\n * insert Note\n */");
    for (const [name, content] of files) {
      if (name.startsWith("contracts/") || name.startsWith("clients/")) {
        expect(content, name).not.toContain("insert Note");
      }
    }
  });
});
