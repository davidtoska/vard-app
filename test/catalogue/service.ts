// A made-up service in memory, for the components that read and send data. What a view answers is
// in its name: `task.list` has rows, `task.none` has none, and `task.failed` never answers well.
import type { Interface, UiClient } from "../../ui-react/components.tsx";
import type { Option } from "../../ui-react/context.tsx";
import type { FieldMeta, Row, ServiceMeta, ViewMeta } from "../../ui-react/core.ts";

const LONG =
  "A title that is much longer than there is room for, with one_word_that_has_no_place_to_be_broken_in_it_at_all, and some more after it";

const uuid: FieldMeta = { type: "uuid" };
const fields: Record<string, FieldMeta> = {
  id: uuid,
  title: { type: "string" },
  status: { type: "Status" },
  labels: { type: "Label", array: true },
  owner: { type: "string", nullable: true },
  hours: { type: "int" },
  cost: { type: "decimal", scale: 2, nullable: true },
  due_on: { type: "date", nullable: true },
  changed_at: { type: "timestamp" },
  urgent: { type: "bool" },
  plan: { type: "file", nullable: true },
};
/** Work that is done: what has an option, a list of texts, and totals. */
const workFields: Record<string, FieldMeta> = {
  id: uuid,
  title: { type: "string" },
  area_id: { type: "uuid", choice_set: "area", nullable: true },
  tags: { type: "string", array: true },
  hours: { type: "int" },
  cost: { type: "decimal", scale: 2, nullable: true },
};
const count: FieldMeta = { type: "int" };
const view = (more: Partial<ViewMeta> = {}): ViewMeta => ({
  entity: "Task",
  params: {
    status: { type: "Status", optional: true },
    title: { type: "string", optional: true },
  },
  fields,
  ...more,
});

/** One input of each kind, as a service has them. */
export const kinds: Record<string, FieldMeta> = {
  title: { type: "string", constraints: { max_len: 80 } },
  text: { type: "string", nullable: true, optional: true },
  hours: { type: "int", optional: true, constraints: { min: 1, max: 40 } },
  cost: { type: "decimal", scale: 2, nullable: true, optional: true },
  email: { type: "email", optional: true },
  due_on: { type: "date", nullable: true, optional: true },
  starts_at: { type: "timestamp", nullable: true, optional: true },
  urgent: { type: "bool", default: false },
  approved: { type: "bool", nullable: true, optional: true },
  status: { type: "Status", default: "todo" },
  labels: { type: "Label", array: true, optional: true },
  tags: { type: "string", array: true, optional: true },
  user_id: { type: "uuid", nullable: true, optional: true },
  plan: {
    type: "file",
    nullable: true,
    optional: true,
    file: { accept: ["application/pdf"], max_bytes: 1_000_000 },
  },
  extra: { type: "json", optional: true },
};

export const meta: ServiceMeta = {
  service: { name: "catalogue", time_zone: "Europe/Oslo" },
  types: {
    Status: { values: ["todo", "doing", "done"] },
    Label: { values: ["house", "garden", "car"] },
  },
  views: {
    "task.list": view({ sort_by: ["title", "status"], count: true }),
    "task.long": view(),
    /** 45 tasks, twenty at a time, for what is done with many. */
    "task.many": view({
      params: {
        status: { type: "Status", array: true, optional: true },
        owner: { type: "string", optional: true },
        from: { type: "date", optional: true },
        urgent: { type: "bool", optional: true },
      },
      sort_by: ["title", "due_on"],
      count: true,
    }),
    "task.none": view(),
    "task.waiting": view(),
    "task.failed": view(),
    "task.refused": view(),
    "task.hidden": view(),
    "project.get": {
      entity: "Project",
      params: {},
      fields: { id: uuid, name: { type: "string" }, status: { type: "Status" } },
      include: { tasks: { kind: "many", entity: "Task", fields } },
    },
    "work.list": {
      entity: "Work",
      params: {},
      fields: workFields,
      include: {
        area: {
          kind: "choice",
          fields: { label: { type: "string" }, color: { type: "string", nullable: true } },
        },
      },
      sort_by: ["title", "hours"],
    },
    // Each row is a group: an area, and how far the work in it is.
    "work.by_area": {
      entity: "Work",
      params: {},
      fields: {
        area: { type: "string", nullable: true },
        status: { type: "Status" },
        count: { ...count, total: "count" },
        hours: { ...count, total: "sum" },
        cost: { ...workFields.cost!, total: "sum" },
      },
    },
    "work.total": {
      entity: "Work",
      params: {},
      fields: {
        count: { ...count, total: "count" },
        hours: { ...count, total: "sum" },
        cost: { ...workFields.cost!, total: "sum" },
      },
    },
    "user.list": {
      entity: "User",
      params: {},
      fields: { id: uuid, name: { type: "string" } },
      sort_by: ["name"],
    },
  },
  commands: {
    "task.create": { input: kinds, idempotency: "optional" },
    "work.save": {
      input: {
        title: { type: "string", constraints: { max_len: 80 } },
        tags: {
          type: "string",
          array: true,
          optional: true,
          constraints: { max_len: 20, max_items: 8 },
        },
        points: { type: "int", array: true, optional: true },
        area_ids: { type: "uuid", choice_set: "area", array: true, optional: true },
      },
    },
    "work.approve": { input: { work_id: uuid } },
    "work.delete": { input: { work_id: uuid } },
    "task.rename": { input: { task_id: uuid, title: kinds.title! } },
    "task.done": { input: {} },
    /** Goes well for most of the tasks, and not for every fourth one. */
    "task.finish": { input: { task_id: uuid }, idempotency: "optional" },
    "task.slow": { input: {} },
    "task.failed": { input: {} },
    "task.silent": { input: {} },
    "task.version": { input: { version: { type: "int" } } },
  },
};

export const ui: Interface = {
  name: "The catalogue",
  languages: ["en", "nb"],
  start: "home",
  enums: {
    Status: {
      todo: { en: "To do", nb: "Ikke startet" },
      doing: { en: "In progress", nb: "I gang" },
      done: { en: "Done", nb: "Ferdig" },
    },
    Label: {
      house: { en: "House", nb: "Hus" },
      garden: { en: "Garden", nb: "Hage" },
      car: { en: "Car", nb: "Bil" },
    },
  },
};

const plan = { id: "f1", filename: "plan.pdf" };
const rows: Row[] = [
  ["Paint the fence", "todo", ["house", "garden"], "Ada", 12, "1250.00", "2027-03-04", true, plan],
  ["Cut the grass", "doing", ["garden"], "Bo", 2, null, null, false, null],
  ["Change the tyres", "done", ["car"], null, 1, "89.50", "2027-11-15", false, null],
].map(([title, status, labels, owner, hours, cost, due_on, urgent, file], index) => ({
  id: `t${index + 1}`,
  title,
  status,
  labels,
  owner,
  hours,
  cost,
  due_on,
  urgent,
  plan: file,
  changed_at: "2027-01-02T09:30:00Z",
}));
const many: Row[] = Array.from({ length: 45 }, (_, n) => ({
  ...rows[n % 3],
  id: `m${n + 1}`,
  title: `Task ${n + 1}`,
  due_on: `2027-0${(n % 9) + 1}-1${n % 10}`,
  cost: n % 5 === 0 ? null : `${n * 125}.50`,
}));
/** The service leaves out what the caller may not read. */
const hidden = rows.map(({ owner: _, cost: __, ...row }) => row);
const users = Array.from({ length: 60 }, (_, n) => ({ id: `u${n + 1}`, name: `User ${n + 1}` }));

const works: Row[] = [
  ["Paint the fence", "a1", ["outside", "summer"], 12, "1250.00"],
  ["Mend the roof", "a2", ["outside", "high", "dry weather", "two people", "safety"], 30, null],
  ["Count the tools", null, [], 2, "0.00"],
].map(([title, area_id, tags, hours, cost], index) => ({
  id: `w${index + 1}`,
  title,
  area_id,
  tags,
  hours,
  cost,
}));
works[1]!.tags = [...(works[1]!.tags as string[]), "rain gear", "ladder", LONG.slice(50)];
/** More digits than a number in a browser can hold. */
const GREAT = "1234567890123456789012.50";
const byArea: Row[] = [
  { area: "Garden", status: "todo", count: 1, hours: 12, cost: "1250.00" },
  { area: "House", status: "doing", count: 1, hours: 30, cost: null },
  // The service leaves out a sum of what the caller may not read.
  { area: null, status: "todo", count: 1, hours: 2 },
];

/** Someone who has colours of every kind, also one that is none. */
const areas = (): Required<Option>[] =>
  [
    ["a1", "garden", "Garden", "#32944a", true],
    ["a2", "house", "House", "#cf630f", true],
    ["a3", "other", "Everything else", null, true],
    ["a4", "old_barn", "The old barn", "red;background:url(x)", false],
    ["a5", "long", LONG, "#112233", true],
  ].map(([id, key, label, color, active], index) => ({
    id: id as string,
    key: key as string,
    label: label as string,
    color: color as string | null,
    active: active as boolean,
    sort_order: index * 10,
  }));

const refusal = (code: string, message: string, more: object = {}) =>
  Object.assign(new Error(message), { code, ...more });
const soon = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const never = () => new Promise<never>(() => {});
const page = (items: Row[], total?: number) => ({
  items,
  page_info: { has_more: false, next_cursor: null, total },
});

/** How long an answer takes, when a client is not told. */
export const speed = { ms: 300 };

/** Someone who uses the service. The last two are for an answer that does not come. */
export type Who = "leader" | "worker" | "guest" | "waiting" | "failed";

/** What the service answers about each of them. It is the service that knows who may do what. */
function answerTo(who: Who): Pick<UiClient, "caller"> {
  const may: Record<string, { id: string | null; views: string[]; commands: string[] }> = {
    leader: {
      id: "u1",
      views: Object.keys(meta.views),
      commands: Object.keys(meta.commands),
    },
    worker: {
      id: "u2",
      views: ["work.list", "task.list"],
      commands: ["work.save", "work.approve", "work.delete"],
    },
    guest: { id: null, views: [], commands: [] },
  };
  return {
    caller: async (checks = []) => {
      if (who === "waiting") return never();
      await soon(speed.ms);
      if (who === "failed") throw new TypeError("fetch failed");
      const { id, views, commands } = may[who]!;
      return {
        actor: { id },
        // It is another day at the service than in much of the world.
        now: "2027-01-02T23:30:00Z",
        views,
        commands,
        choice_sets: who === "leader" ? ["area"] : [],
        // The worker may approve the first row, and delete none.
        checks: checks.map(
          ({ command, input }) =>
            commands.includes(command) &&
            (who === "leader" ||
              command === "work.save" ||
              (command === "work.approve" && (input as Row)?.work_id === "w1")),
        ),
      };
    },
  };
}

/** `given` is how long an answer takes. `who` is who uses it: without, nobody is asked about. */
export function madeUpClient(given?: number, who?: Who): UiClient {
  const stored = areas();
  const soon = (times = 1) =>
    new Promise((resolve) => setTimeout(resolve, Math.max(given ?? speed.ms, 1) * times));
  return {
    ...(who && answerTo(who)),
    async view(name, body) {
      if (name === "task.waiting") return never();
      await soon();
      if (name === "task.failed") throw new TypeError("fetch failed");
      if (name === "task.refused") throw refusal("Forbidden", "You cannot see this.");
      if (name === "task.none") return page([]);
      if (name === "task.hidden") return page(hidden);
      if (name === "task.long") return page([{ ...rows[0], title: LONG, owner: LONG }]);
      if (name === "task.many") {
        const {
          params = {},
          cursor,
          sort_by,
        } = body as {
          params?: { status?: string[]; owner?: string; from?: string; urgent?: boolean };
          cursor?: string;
          sort_by?: { field: string; dir: string }[];
        };
        const found = many.filter(
          (row) =>
            (!params.status?.length || params.status.includes(String(row.status))) &&
            (!params.owner || String(row.owner).includes(params.owner)) &&
            (!params.from || String(row.due_on) >= params.from) &&
            (params.urgent === undefined || row.urgent === params.urgent),
        );
        const by = sort_by?.[0];
        if (by) {
          const way = by.dir === "asc" ? 1 : -1;
          found.sort((a, b) => way * String(a[by.field]).localeCompare(String(b[by.field])));
        }
        const start = Number(cursor ?? 0);
        const more = start + 20 < found.length;
        return {
          items: found.slice(start, start + 20),
          page_info: {
            has_more: more,
            next_cursor: more ? String(start + 20) : null,
            total: found.length,
          },
        };
      }
      if (name === "user.list") return page(users);
      if (name === "work.list") {
        // An option that is changed here is changed in the rows too.
        return page(
          works.map((row) => ({
            ...row,
            area: stored.find((option) => option.id === row.area_id) ?? null,
          })),
        );
      }
      if (name === "work.by_area") return page(byArea);
      if (name === "work.total") return page([{ count: 45, hours: 1630, cost: GREAT }]);
      if (name === "project.get") {
        return page([{ id: "p1", name: "The garden", status: "doing", tasks: rows }]);
      }
      const { params = {}, cursor } = body as {
        params?: { status?: string; title?: string };
        cursor?: string;
      };
      const found = rows.filter(
        (row) =>
          (!params.status || row.status === params.status) &&
          (!params.title || String(row.title).includes(params.title)),
      );
      if (found.length < rows.length) return page(found, found.length);
      // The first page has two rows, and the next one has the rest.
      return {
        items: cursor ? found.slice(2) : found.slice(0, 2),
        page_info: {
          has_more: !cursor,
          next_cursor: cursor ? null : "next",
          total: found.length,
        },
      };
    },
    async command(name, input) {
      if (name === "task.slow") await soon(10);
      else await soon();
      if (name === "task.failed") throw refusal("TaskLocked", "The task is locked.");
      if (name === "task.finish") {
        if (Number(String((input as Row).task_id).slice(1)) % 4 === 0) {
          throw refusal("TaskLocked", "The task is locked.");
        }
        return { data: {}, invalidates: ["task.many"] };
      }
      if (name === "task.silent") throw new TypeError("fetch failed");
      if (name === "task.create" && (input as Row).title === "Taken") {
        throw refusal("ValidationError", "Not valid", {
          errors: [{ field: "title", message: "There is a task with this title." }],
        });
      }
      return { data: {}, invalidates: [] };
    },
    options: {
      async list(set, body) {
        if (set === "waiting") return never();
        await soon();
        if (set === "failed") throw new TypeError("fetch failed");
        if (set !== "area") return { items: [] };
        const items = stored.filter((option) => option.active || body?.include_archived);
        items.sort((a, b) => a.sort_order - b.sort_order);
        return { items: items.map((option) => ({ ...option })) };
      },
      async create(_set, body) {
        await soon();
        if (body.key === "taken") throw refusal("UniqueConflict", "The key is in use.");
        const data = {
          color: null,
          sort_order: 0,
          ...body,
          id: `a${stored.length + 1}`,
          active: true,
        };
        stored.push(data);
        return { data };
      },
      async update(_set, body) {
        await soon();
        if (body.label === "Taken") {
          throw refusal("ValidationError", "Not valid", {
            errors: [{ field: "label", message: "In use.", rule: "unique" }],
          });
        }
        return { data: Object.assign(stored.find((option) => option.id === body.id)!, body) };
      },
    },
    files: {
      upload: async (_command, _input, file) => {
        await soon(5);
        if (file.name.includes("fail")) throw new TypeError("fetch failed");
        return { file: "f1", filename: file.name };
      },
      download: async () => {
        await soon();
        throw new TypeError("fetch failed");
      },
    },
  };
}
