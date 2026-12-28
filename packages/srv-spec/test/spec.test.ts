import { validateSpec } from "@srv/format";
import { describe, expect, it } from "vitest";
import {
  allow,
  command,
  defineService,
  desugarPolicy,
  desugarService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  rel,
  view,
} from "../src/index.js";

function buildTaskHubDef() {
  const TaskStatus = enumType("TaskStatus", ["todo", "in_progress", "done", "archived"]);

  const Project = entity("Project", {
    fields: {
      slug: f.string().unique().pattern("^[a-z0-9-]+$"),
      name: f.string().length(2, 80),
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
      title: f.string().length(1, 200),
      status: f.ref(TaskStatus).default("todo"),
      internal_cost_cents: f.int().min(0).optional(),
    },
    invariants: {
      non_negative_cost: e.or(
        e.isNull("row.internal_cost_cents"),
        e.gte("row.internal_cost_cents", 0),
      ),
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
    include: {
      category: { fields: ["id", "label", "color"] },
    },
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

  const TaskCreated = event("TaskCreated", {
    payload: { task_id: f.uuid(), project_id: f.uuid() },
  });
  const TaskArchived = event("TaskArchived", {
    payload: { task_id: f.uuid(), archived_by_id: f.uuid() },
  });

  const createTask = command("createTask", {
    access: allow.role("member", "admin"),
    clients: ["web", "mobile", "admin", "mcp_agent"],
    idempotency: "optional",
    input: {
      project_id: f.uuid(),
      title: f.string().length(1, 200),
      assignee_id: f.uuid().optional(),
      category_id: f.choice("task_category").optional(),
      internal_cost_cents: f.int().min(0).optional(),
    },
    output: { task_id: f.uuid(), version: f.int() },
    errors: { ProjectNotFound: 404 },
    target: {
      name: "project",
      entity: Project,
      by: "project_id",
      not_found_error: "ProjectNotFound",
    },
    reads: [Project, "User"],
    writes: [Task],
    emits: [TaskCreated],
  });

  const archiveTask = command("archiveTask", {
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
  });

  return defineService({
    service: { id: "acme.taskhub", name: "TaskHub", version: "1.0.0" },
    clients: {
      web: { label: "Web App", auth: "session", actor_kind: "user", default_exposed: true },
      mobile: { label: "Mobile App", auth: "bearer", actor_kind: "user", default_exposed: true },
      admin: { label: "Admin Panel", auth: "session", actor_kind: "user", default_exposed: true },
      mcp_agent: {
        label: "AI Agent (MCP)",
        auth: "api_key",
        actor_kind: "agent",
        default_exposed: false,
      },
    },
    auth: {
      roles: ["viewer", "member", "admin"],
      default_role: "member",
    },
    types: [TaskStatus],
    entities: [Project, Task],
    views: [projectTasks, myAssignedTasks, adminTaskAudit],
    commands: [createTask, archiveTask],
    events: [TaskCreated, TaskArchived],
  });
}

describe("@srv/spec desugarService", () => {
  it("desugars TaskHub into 100% valid srv/1 JSON", () => {
    const spec = desugarService(buildTaskHubDef());
    const result = validateSpec(spec);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("synthesizes system fields, built-in User, *_id relations, choice_sets, and invalidation_map", () => {
    const spec = desugarService(buildTaskHubDef());

    // Built-in User with email visibility
    expect(spec.entities.User).toBeDefined();
    expect(spec.entities.User!.fields.email!.unique).toBe(true);
    expect(spec.entities.User!.visibility.fields?.email?.permit).toHaveLength(1);

    // Implicit system fields on Task
    const task = spec.entities.Task!;
    expect(task.fields.id!.primary).toBe(true);
    expect(task.fields.id!.generated).toBe("uuidv7");
    expect(task.fields.version!.optimistic_lock).toBe(true);
    expect(task.fields.created_by_id!.system).toBe(true);

    // *_id relations
    expect(task.relations?.project).toEqual({
      kind: "belongs_to",
      target: "Project",
      foreign_key: "project_id",
    });
    expect(task.relations?.assignee?.target).toBe("User");
    expect(task.relations?.category?.target).toBe("_srv_option");
    expect(task.relations?.category?.choice_set).toBe("task_category");

    // Choice set registration
    expect(spec.choice_sets?.task_category).toEqual({
      key: "task_category",
      managed_by_roles: ["admin"],
    });

    // Default clients exclude mcp_agent
    expect(spec.views.myAssignedTasks!.clients).toEqual(["admin", "mobile", "web"]);

    // Auto-derived invalidation map
    expect(spec.derived?.invalidation_map).toEqual({
      createTask: ["adminTaskAudit", "myAssignedTasks", "projectTasks"],
      archiveTask: ["adminTaskAudit", "myAssignedTasks", "projectTasks"],
    });
  });

  it("produces deterministic JSON output", () => {
    const a = JSON.stringify(desugarService(buildTaskHubDef()), null, 2);
    const b = JSON.stringify(desugarService(buildTaskHubDef()), null, 2);
    expect(a).toBe(b);
  });

  it("desugars has_many, onDelete, f.array, e.exists proxy callback, e.contains/startsWith, actorKind/forbid helpers, and optional+nullable preservation", () => {
    const State = enumType("State", ["draft", "active"]);
    const Parent = entity("Parent", {
      fields: { name: f.string() },
      relations: { children: rel.hasMany("Child", "parent_id") },
      visibility: {
        row: allow.any(
          allow.where(e.exists("children", "c", (c) => e.eq(c.owner_id!, "actor.id"))),
          allow.actorKind("service"),
        ),
      },
    });
    const Child = entity("Child", {
      fields: {
        parent_id: f.ref("Parent").onDelete("cascade"),
        owner_id: f.ref("User").onDelete("restrict"),
        state: f.ref(State).default("draft"),
      },
      visibility: {
        row: {
          permit: allow.authenticated(),
          forbid: [forbid.role("guest"), forbid.owner("owner_id"), forbid.self()],
        },
      },
    });
    const spec = desugarService(
      defineService({
        service: { id: "acme.ext", name: "Ext", version: "1.0.0" },
        clients: {
          web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        },
        auth: { roles: ["guest", "member", "admin"], default_role: "member" },
        types: [State],
        entities: [Parent, Child],
        views: [
          view("parentList", {
            from: Parent,
            access: allow.authenticated(),
            params: {
              q: f.string().optional(),
              states: f.array(f.ref(State)).optional(),
            },
            where: [{ field: "name", op: "contains", param: "q", optional: true }],
            fields: ["id", "name"],
            include: {
              children: {
                fields: ["id", "state"],
                sort_by: [{ field: "state", dir: "asc" }],
                limit: 10,
              },
            },
          }),
        ],
        commands: [
          command("addChild", {
            access: allow.role("member"),
            input: { parent_id: f.uuid(), note: f.string().optional() },
            output: { child_id: f.uuid() },
            target: {
              name: "parent",
              entity: Parent,
              by: "parent_id",
              field: "id",
              not_found_error: "ParentNotFound",
            },
            errors: { ParentNotFound: 404 },
            writes: [Child],
          }),
        ],
      }),
    );

    expect(validateSpec(spec).valid).toBe(true);
    expect(spec.entities.Parent!.relations?.children).toEqual({
      kind: "has_many",
      target: "Child",
      foreign_key: "parent_id",
    });
    expect(spec.entities.Child!.relations?.parent?.on_delete).toBe("cascade");
    expect(spec.entities.Child!.relations?.owner?.on_delete).toBe("restrict");
    expect(spec.views.parentList!.params?.q?.optional).toBe(true);
    expect(spec.views.parentList!.params?.q?.nullable).toBe(true);
    expect(spec.views.parentList!.params?.states?.array).toBe(true);
    expect(spec.commands.addChild!.input.note?.optional).toBe(true);
    expect(spec.commands.addChild!.input.note?.nullable).toBe(true);
    // Invalidation map propagates through has_many includes!
    expect(spec.derived?.invalidation_map?.addChild).toEqual(["parentList"]);
    // e.contains & e.startsWith produce valid ExprIR nodes
    expect(e.contains("row.title", "foo")).toEqual({
      op: "contains",
      left: { var: "row.title" },
      right: { lit: "foo" },
    });
    expect(e.startsWith("row.title", "bar")).toEqual({
      op: "starts_with",
      left: { var: "row.title" },
      right: { lit: "bar" },
    });
  });

  it("rejects duplicate declarations and canonicalizes sorted arrays without redundant nullable:false", () => {
    const A = entity("Dup", {
      fields: { x: f.string() },
      visibility: { row: allow.authenticated() },
    });
    const B = entity("Dup", {
      fields: { y: f.string() },
      visibility: { row: allow.authenticated() },
    });
    expect(() =>
      desugarService(
        defineService({
          service: { id: "acme.dup", name: "Dup", version: "1.0.0" },
          clients: {
            web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
          },
          auth: { roles: ["member", "admin"], default_role: "member" },
          entities: [A, B],
          views: [],
          commands: [],
        }),
      ),
    ).toThrow(/Duplicate entity name "Dup"/);

    const spec = desugarService(buildTaskHubDef());
    expect(spec.entities.Task!.fields.created_by_id!.nullable).toBeUndefined();
    expect(spec.views.projectTasks!.clients).toEqual(["admin", "mcp_agent", "mobile", "web"]);
    expect(spec.commands.createTask!.reads).toEqual(["Project", "User"]);
  });

  it("rejects forbid.* nested inside allow.all(), allow.any(), or permit while keeping forbid.all() valid", () => {
    expect(() =>
      desugarPolicy(allow.all(allow.role("admin"), forbid.role("auditor") as never), "command"),
    ).toThrow(/forbid\.\* rule/);
    expect(() =>
      desugarPolicy(allow.any(allow.role("admin"), forbid.owner() as never), "command"),
    ).toThrow(/forbid\.\* rule/);
    expect(() => desugarPolicy({ permit: forbid.role("auditor") as never }, "command")).toThrow(
      /forbid\.\* rule/,
    );

    const validForbidAll = desugarPolicy(
      {
        permit: allow.authenticated(),
        forbid: forbid.all(allow.role("viewer"), forbid.where(e.eq("row.status", "archived"))),
      },
      "entity",
    );
    expect(validForbidAll.permit).toHaveLength(1);
    expect(validForbidAll.forbid).toHaveLength(1);
  });
});
