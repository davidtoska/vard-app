import {
  allow,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  view,
} from "@srv/spec";

// 1. Static enum (domain state machine code branches on)
const TaskStatus = enumType("TaskStatus", ["todo", "in_progress", "done", "archived"]);

// 2. Entities (automatically get id, created_at, updated_at, version, created_by_id)
const Project = entity("Project", {
  fields: {
    slug: f.string().unique().pattern("^[a-z0-9-]+$"),
    name: f.string().length(2, 80),
    is_private: f.bool().default(false),
  },
  visibility: {
    row: allow.any(allow.where(e.eq("row.is_private", false)), allow.owner(), allow.role("admin")),
  },
});

// Same rule as Project.visibility.row, seen from a Task row.
const projectReadable = allow.any(
  allow.role("admin"),
  allow.where(
    e.exists("project", "p", () =>
      e.or(e.eq(e.col("p", "is_private"), false), e.eq(e.col("p", "created_by_id"), "actor.id")),
    ),
  ),
);

const Task = entity("Task", {
  fields: {
    // *_id convention: auto-creates column, FK, index, and relation (`project`, `assignee`, `category`)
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
    // Base row security enforced across ALL views and includes
    row: {
      permit: allow.all(allow.authenticated(), projectReadable),
      forbid: forbid.all(allow.role("viewer"), forbid.where(e.eq("row.status", "archived"))),
    },
    // Field-level security: only assignee or admin may see cost (omitted otherwise)
    fields: {
      internal_cost_cents: allow.any(allow.owner("assignee_id"), allow.role("admin")),
    },
  },
});

// 3. Data views (100% generated Guarded CTE reads — explicit actor + client policies)
const projectTasks = view("projectTasks", {
  description: "Tasks in one project that the caller may see, optionally with one status.",
  from: Task,
  access: allow.authenticated(),
  clients: ["web", "mobile", "admin", "mcp_agent"], // explicit opt-in for MCP agent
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
    assignee: { fields: ["id", "name", "email"] }, // respects User.visibility.fields.email!
    category: { fields: ["id", "key", "label", "color", "active"] },
  },
  sort_by: ["created_at", "status", "id"],
});

const myAssignedTasks = view("myAssignedTasks", {
  from: Task,
  access: allow.authenticated(),
  // Omits `clients` -> inherits default_exposed: ["admin", "mobile", "web"]
  row_scope: allow.owner("assignee_id"),
  fields: ["id", "title", "status", "internal_cost_cents", "version"],
  include: {
    category: { fields: ["id", "label", "color"] },
  },
});

const adminTaskAudit = view("adminTaskAudit", {
  from: Task,
  access: allow.role("admin"),
  clients: ["admin"], // ONLY admin client may call this, even if admin on web!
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

// 4. Domain events (written atomically to _srv_outbox inside command transaction)
const TaskCreated = event("TaskCreated", {
  payload: { task_id: f.uuid(), project_id: f.uuid() },
});

const TaskArchived = event("TaskArchived", {
  payload: { task_id: f.uuid(), archived_by_id: f.uuid() },
});

// 5. Commands (generated security/protocol pipeline, manual handler in src/handlers/)
const createTask = command("createTask", {
  description: "Adds a task to a project. Only the owner or an admin can add to a private project.",
  handler_notes: [
    "if assignee_id is given and no such User exists: throw AssigneeNotFound",
    "insert Task with status todo",
    "emit TaskCreated",
  ],
  access: {
    permit: allow.role("member", "admin"),
    // Private project: only the owner or an admin may add tasks.
    forbid: forbid.all(
      forbid.where(e.eq("target.is_private", true)),
      forbid.where(e.neq("target.created_by_id", "actor.id")),
      forbid.where(e.neq("actor.role", "admin")),
    ),
  },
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
  errors: { ProjectNotFound: 404, AssigneeNotFound: 422 },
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
  clients: ["web", "admin"], // blocks both mobile and mcp_agent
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

// 6. Service definition (1 server, 4 clients)
export default defineService({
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
