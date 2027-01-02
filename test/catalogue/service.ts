// A made-up service in memory, for the components that read and send data. What a view answers is
// in its name: `task.list` has rows, `task.none` has none, and `task.failed` never answers well.
import type { Interface, UiClient } from "../../ui-react/components.tsx";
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
  types: {
    Status: { values: ["todo", "doing", "done"] },
    Label: { values: ["house", "garden", "car"] },
  },
  views: {
    "task.list": view({ sort_by: ["title", "status"], count: true }),
    "task.long": view(),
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
    "user.list": {
      entity: "User",
      params: {},
      fields: { id: uuid, name: { type: "string" } },
      sort_by: ["name"],
    },
  },
  commands: {
    "task.create": { input: kinds, idempotency: "optional" },
    "task.rename": { input: { task_id: uuid, title: kinds.title! } },
    "task.done": { input: {} },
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
/** The service leaves out what the caller may not read. */
const hidden = rows.map(({ owner: _, cost: __, ...row }) => row);
const users = Array.from({ length: 60 }, (_, n) => ({ id: `u${n + 1}`, name: `User ${n + 1}` }));

const refusal = (code: string, message: string, more: object = {}) =>
  Object.assign(new Error(message), { code, ...more });
const soon = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));
const never = () => new Promise<never>(() => {});
const page = (items: Row[], total?: number) => ({
  items,
  page_info: { has_more: false, next_cursor: null, total },
});

/** `ms` is how long an answer takes. */
export function madeUpClient(ms = 300): UiClient {
  return {
    async view(name, body) {
      if (name === "task.waiting") return never();
      await soon(ms);
      if (name === "task.failed") throw new TypeError("fetch failed");
      if (name === "task.refused") throw refusal("Forbidden", "You cannot see this.");
      if (name === "task.none") return page([]);
      if (name === "task.hidden") return page(hidden);
      if (name === "task.long") return page([{ ...rows[0], title: LONG, owner: LONG }]);
      if (name === "user.list") return page(users);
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
      if (name === "task.slow") await soon(Math.max(ms, 1) * 10);
      else await soon(ms);
      if (name === "task.failed") throw refusal("TaskLocked", "The task is locked.");
      if (name === "task.silent") throw new TypeError("fetch failed");
      if (name === "task.create" && (input as Row).title === "Taken") {
        throw refusal("ValidationError", "Not valid", {
          errors: [{ field: "title", message: "There is a task with this title." }],
        });
      }
      return { data: {}, invalidates: [] };
    },
    options: { list: async () => ({ items: [] }) },
    files: {
      upload: async (_command, _input, file) => {
        await soon(ms);
        return { file: "f1", filename: file.name };
      },
      download: async () => {
        await soon(ms);
        throw new TypeError("fetch failed");
      },
    },
  };
}
