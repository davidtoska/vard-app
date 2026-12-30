// TaskHub: projects and tasks for a team, with an AI agent as one of the clients.
// Written for srv/1 first, and moved to vard/1.
import {
  allow,
  choiceSet,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  hasMany,
  view,
  write,
} from "vard-spec";

// Code depends on these values, so they are an enum. Categories are a choice set: admins change them.
const TaskStatus = enumType("TaskStatus", ["todo", "in_progress", "done", "archived"]);
const taskCategory = choiceSet("task_category", {
  managed_by_roles: ["admin"],
  clients: ["web", "mobile", "admin", "mcp_agent"],
});

const Project = entity("Project", {
  fields: {
    slug: f.string().unique().pattern("[a-z0-9-]+"),
    name: f.string().length(2, 80),
    is_private: f.bool().default(false),
  },
  relations: { tasks: hasMany("Task", "project_id") },
  visibility: {
    row: allow.any(allow.where(e.eq("row.is_private", false)), allow.owner(), allow.role("admin")),
    open: ["slug", "name", "is_private", "created_at"],
  },
});

const Task = entity("Task", {
  fields: {
    project_id: f.ref(Project),
    assignee_id: f.ref("User").nullable().onDelete("set_null"),
    category_id: f.choice(taskCategory).nullable(),
    title: f.string().length(1, 200),
    status: f.enum(TaskStatus).default("todo"),
    internal_cost_cents: f.int().min(0).nullable(),
  },
  visibility: {
    row: {
      permit: allow.all(
        allow.authenticated(),
        allow.any(
          allow.role("admin"),
          // The same rule as for Project, seen from a task.
          allow.where(
            e.exists("row.project", "p", (p) =>
              e.or(e.eq(p.is_private, false), e.eq(p.created_by_id, "actor.id")),
            ),
          ),
        ),
      ),
      // Viewers never see archived tasks.
      forbid: forbid.all(forbid.role("viewer"), forbid.where(e.eq("row.status", "archived"))),
    },
    open: ["version", "created_at", "project_id", "assignee_id", "category_id", "title", "status"],
    fields: {
      // Only the one who does the task and admins see what it costs.
      internal_cost_cents: allow.any(allow.owner("assignee_id"), allow.role("admin")),
      created_by_id: allow.role("admin"),
    },
  },
});

const TaskCreated = event("TaskCreated", {
  payload: { task_id: f.uuid(), project_id: f.uuid() },
});
const TaskArchived = event("TaskArchived", {
  payload: { task_id: f.uuid(), archived_by_id: f.uuid() },
});

const PEOPLE = ["web", "mobile", "admin"];
const WITH_AGENT = [...PEOPLE, "mcp_agent"];

export default defineService({
  service: { id: "taskhub", name: "TaskHub", version: "1.0.0" },
  clients: {
    web: { label: "Web App", auth: "session", actor_kind: "user", default_exposed: true },
    mobile: { label: "Mobile App", auth: "bearer", actor_kind: "user", default_exposed: true },
    admin: { label: "Admin Panel", auth: "session", actor_kind: "user", default_exposed: true },
    mcp_agent: { label: "AI Agent (MCP)", auth: "api_key", actor_kind: "agent" },
  },
  roles: ["viewer", "member", "admin"],
  types: [TaskStatus],
  choice_sets: [taskCategory],
  entities: [Project, Task],
  events: [TaskCreated, TaskArchived],
  views: [
    view("project.list", {
      from: Project,
      clients: WITH_AGENT,
      fields: ["id", "slug", "name", "is_private"],
      sort_by: ["name", "created_at"],
      count: true,
    }),
    view("task.byProject", {
      description: "Tasks in one project that the caller may see, optionally with one status.",
      from: Task,
      clients: WITH_AGENT,
      params: { project_id: f.uuid(), status: f.enum(TaskStatus).optional() },
      where: [
        e.eq("row.project_id", "param.project_id"),
        e.given("param.status", e.eq("row.status", "param.status")),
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
        category: { fields: ["key", "label", "color", "active"] },
      },
      sort_by: ["created_at", "status"],
    }),
    view("task.mine", {
      description: "The tasks the caller is doing.",
      from: Task,
      where: e.eq("row.assignee_id", "actor.id"),
      fields: ["id", "title", "status", "internal_cost_cents", "version"],
      include: { category: { fields: ["label", "color"] } },
    }),
    view("task.audit", {
      description: "Every task with who made it. Only the admin panel has it.",
      from: Task,
      clients: ["admin"],
      where: e.eq("actor.role", "admin"),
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
      sort_by: ["created_at"],
    }),
  ],
  commands: [
    command("project.create", {
      access: allow.role("member", "admin"),
      input: {
        slug: Project.fields.slug,
        name: Project.fields.name,
        is_private: Project.fields.is_private,
      },
      output: { project_id: f.uuid() },
      writes: [write.create(Project, "slug", "name", "is_private")],
    }),
    command("task.create", {
      description:
        "Adds a task to a project. Only the owner or an admin can add to a private project.",
      access: {
        permit: allow.role("member", "admin"),
        forbid: forbid.all(
          forbid.where(e.eq("target.is_private", true)),
          forbid.where(
            e.or(e.isNull("target.created_by_id"), e.neq("target.created_by_id", "actor.id")),
          ),
          forbid.where(e.neq("actor.role", "admin")),
        ),
      },
      clients: WITH_AGENT,
      input: {
        project_id: Task.fields.project_id,
        title: Task.fields.title,
        assignee_id: Task.fields.assignee_id.optional(),
        category_id: Task.fields.category_id.optional(),
        internal_cost_cents: Task.fields.internal_cost_cents.optional(),
      },
      output: { task_id: f.uuid(), version: f.int() },
      errors: { AssigneeNotFound: 422 },
      target: { entity: Project, by: "project_id" },
      reads: ["User"],
      writes: [
        write.create(
          Task,
          "project_id",
          "title",
          "assignee_id",
          "category_id",
          "internal_cost_cents",
        ),
      ],
      emits: [TaskCreated],
    }),
    command("task.archive", {
      access: allow.any(allow.owner(), allow.role("admin")),
      clients: ["web", "admin"], // neither the mobile app nor the agent
      idempotency: "required",
      input: { task_id: f.ref(Task) },
      output: { task_id: f.uuid(), status: f.enum(TaskStatus), version: f.int() },
      errors: { AlreadyArchived: 409 },
      // An archived task is hidden from viewers, but the one who made it can still be told
      // that it is archived already.
      target: { entity: Task, by: "task_id", check_version: true, allow_hidden: true },
      writes: [write.update(Task, "status")],
      emits: [TaskArchived],
    }),
  ],
});
