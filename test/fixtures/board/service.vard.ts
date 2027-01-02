// A service with what an interface can show: totals, a choice set, a day of its own, stored lists,
// rules for who may do what, and names that every object of JavaScript has too. The tests run its
// screens against its server.
import {
  allow,
  choiceSet,
  command,
  defineService,
  e,
  entity,
  enumType,
  f,
  hasMany,
  view,
  write,
} from "vard-spec";

const Status = enumType("JobStatus", ["open", "waiting", "done"]);
/** What is made by whom: `constructor` is an ordinary word here. */
const Part = enumType("Part", ["constructor", "valueOf"]);

const label = choiceSet("label", {
  managed_by_roles: ["admin"],
  options: [
    { key: "bug", label: "Bug", color: "#b3261e" },
    { key: "idea", label: "Idea", color: "#0a66c2" },
  ],
});

const User = entity("User", {
  fields: {
    name: f.string().length(1, 80),
    email: f.email(),
    town: f.string().nullable(),
  },
  visibility: { row: allow.authenticated(), open: ["name", "email", "town"] },
});

const Site = entity("Site", {
  fields: { name: f.string().length(1, 80).unique() },
  relations: { jobs: hasMany("Job", "site_id") },
  visibility: { row: allow.authenticated(), open: ["name"] },
});

const Job = entity("Job", {
  fields: {
    site_id: f.ref(Site).onDelete("cascade"),
    assignee_id: f.ref(User).nullable().onDelete("set_null"),
    label_id: f.choice(label).nullable(),
    title: f.string().length(1, 120),
    status: f.enum(Status).default("open"),
    due_on: f.date().nullable(),
    cost: f.decimal(2).nullable().min("0"),
    tools: f.string().length(1, 40).array(),
  },
  visibility: {
    row: allow.authenticated(),
    open: ["version", "site_id", "assignee_id", "label_id", "title", "status", "due_on", "tools"],
    // What it costs is for the one who does it, and for an admin.
    fields: { cost: allow.any(allow.owner("assignee_id"), allow.role("admin")) },
  },
});

const Machine = entity("Machine", {
  fields: {
    name: f.string().length(1, 80),
    constructor: f.string().length(1, 80).nullable(),
    part: f.enum(Part).default("constructor"),
  },
  visibility: { row: allow.authenticated(), open: ["name", "constructor", "part"] },
});

const jobFields = ["id", "version", "title", "status", "due_on", "cost", "tools"] as const;

export default defineService({
  // On these islands the day is fourteen hours ahead of UTC.
  service: { id: "board", name: "Board", version: "1.0.0", time_zone: "Pacific/Kiritimati" },
  clients: {
    web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
    robot: { label: "Robot", auth: "api_key", actor_kind: "agent" },
  },
  roles: ["member", "admin"],
  types: [Status, Part],
  choice_sets: [label],
  entities: [User, Site, Job, Machine],
  views: [
    view("user.list", { from: User, fields: ["id", "name", "email", "town"], sort_by: ["name"] }),
    view("site.list", {
      from: Site,
      fields: ["id", "name"],
      include: { jobs: { fields: [], totals: { count: { op: "count" } } } },
      sort_by: ["name"],
    }),
    view("site.get", {
      from: Site,
      params: { site_id: f.ref(Site) },
      where: e.eq("row.id", "param.site_id"),
      fields: ["id", "name"],
      include: {
        jobs: {
          fields: ["status"],
          totals: { count: { op: "count" }, cost_sum: { op: "sum", field: "cost" } },
        },
      },
    }),
    view("job.list", {
      from: Job,
      params: { site_id: f.ref(Site), status: f.enum(Status).optional() },
      where: [
        e.eq("row.site_id", "param.site_id"),
        e.given("param.status", e.eq("row.status", "param.status")),
      ],
      fields: [...jobFields],
      include: { assignee: { fields: ["name"] }, label: { fields: ["label", "color"] } },
      sort_by: ["title", "due_on"],
      count: true,
    }),
    view("job.due", {
      from: Job,
      params: { assignee_id: f.ref(User), due_by: f.date().optional() },
      where: [
        e.eq("row.assignee_id", "param.assignee_id"),
        e.given("param.due_by", e.lte("row.due_on", "param.due_by")),
      ],
      fields: ["id", "title", "due_on"],
      sort_by: ["title"],
    }),
    view("job.summary", {
      from: Job,
      fields: ["status"],
      totals: { jobs: { op: "count" }, cost_sum: { op: "sum", field: "cost" } },
      sort_by: ["status"],
    }),
    view("job.total", {
      from: Job,
      fields: [],
      totals: { jobs: { op: "count" }, cost_sum: { op: "sum", field: "cost" } },
    }),
    // Only for an admin: nobody else has it in the menu.
    view("job.costly", {
      from: Job,
      where: [e.eq("actor.role", "admin"), e.notNull("row.cost")],
      fields: ["id", "title", "cost"],
      sort_by: ["title"],
    }),
    view("constructor", {
      from: Machine,
      params: { constructor: f.string().optional() },
      where: e.given("param.constructor", e.eq("row.constructor", "param.constructor")),
      fields: ["id", "name", "constructor", "part"],
      sort_by: ["constructor", "name"],
    }),
    view("robot.list", { from: Job, clients: ["robot"], fields: ["id", "title"] }),
  ],
  commands: [
    command("site.create", {
      access: allow.role("admin"),
      input: { name: Site.fields.name },
      output: { site_id: f.uuid() },
      writes: [write.create(Site, "name")],
    }),
    command("job.create", {
      access: allow.authenticated(),
      input: {
        site_id: Job.fields.site_id,
        title: Job.fields.title,
        due_on: Job.fields.due_on.optional().default(e.today(7)),
        assignee_id: f.ref(User).nullable().optional(),
        label_id: f.choice(label).nullable().optional(),
        tools: Job.fields.tools.optional(),
      },
      output: { job_id: f.uuid() },
      target: { entity: Site, by: "site_id" },
      writes: [write.create(Job, "site_id", "title", "due_on", "assignee_id", "label_id", "tools")],
    }),
    command("job.setStatus", {
      access: allow.any(allow.owner("assignee_id"), allow.role("admin")),
      input: { job_id: f.ref(Job), status: f.enum(Status) },
      target: { entity: Job, by: "job_id", check_version: true },
      errors: { SameStatus: { status: 409, when: e.eq("target.status", "input.status") } },
      writes: [write.update(Job, "status")],
    }),
    command("job.delete", {
      access: allow.role("admin"),
      input: { job_id: f.ref(Job) },
      target: { entity: Job, by: "job_id" },
      writes: [write.delete(Job)],
    }),
    command("toString", {
      access: allow.authenticated(),
      input: {
        name: Machine.fields.name,
        constructor: Machine.fields.constructor.optional(),
        part: f.enum(Part),
      },
      output: { constructor: f.string().nullable() },
      writes: [write.create(Machine, "name", "constructor", "part")],
    }),
  ],
});
