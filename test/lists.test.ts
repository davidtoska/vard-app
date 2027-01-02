// A list may have 1000 values, and a view several lists. None of them may reach a limit of SQLite.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { validate } from "vard-format";
import { allow, command, compile, defineService, e, entity, enumType, f, view } from "vard-spec";
import { createApp } from "../runtime/app.ts";

const A = "00000000-0000-7000-8000-00000000000a";
const AT = "2026-01-01T00:00:00.000Z";
const Kind = enumType("Kind", ["memo", "draft"]);

/** Each type: a value that the row has, and the other values of a list. */
const TYPES: Record<string, { field: () => any; has: unknown; other: (i: number) => unknown }> = {
  price: { field: () => f.decimal(2), has: "-1.50", other: (i) => `${i}.25` },
  count: { field: () => f.int(), has: 9007199254740991, other: (i) => i },
  size: { field: () => f.float(), has: 0.1 + 0.2, other: (i) => i + 0.5 },
  name: { field: () => f.string(), has: `it's "å" \\ 😀`, other: (i) => `n${i}` },
  mail: { field: () => f.email(), has: "a@example.com", other: (i) => `b${i}@example.com` },
  done: { field: () => f.bool(), has: true, other: () => false },
  day: { field: () => f.date(), has: "2026-02-03", other: () => "2026-02-04" },
  at: { field: () => f.timestamp(), has: AT, other: () => "2026-02-04T00:00:00.000Z" },
  kind: { field: () => f.enum(Kind), has: "memo", other: () => "draft" },
  ref: {
    field: () => f.uuid(),
    has: A,
    other: (i) => `00000000-0000-7000-8000-1${String(i).padStart(11, "0")}`,
  },
};
const names = Object.keys(TYPES);
const MANY = Array.from({ length: 34 }, (_, i) => `many_${i}`);
const among = (param: string, field: string) => e.in(`row.${field}`, `param.${param}`);

const Thing = entity("Thing", {
  fields: {
    ...Object.fromEntries(names.map((name) => [name, TYPES[name]!.field().nullable()])),
    label: f.string(),
    hidden: f.decimal(2).nullable(),
    prices: f.decimal(2).array(),
  },
  visibility: {
    row: allow.authenticated(),
    open: ["label", "prices", ...names],
    fields: { hidden: allow.where(e.neq("row.label", "empty")) },
  },
} as never);

const doc = compile(
  defineService({
    service: { id: "things", name: "Things", version: "1.0.0" },
    clients: { web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } },
    roles: ["member"],
    types: [Kind],
    entities: [Thing],
    views: [
      ...names.flatMap((name) => [
        view(
          `thing.by_${name}`.replace(/_(\w)/g, (_, c) => c.toUpperCase()),
          {
            from: Thing,
            fields: ["label"],
            params: { list: TYPES[name]!.field().array() },
            where: among("list", name),
          } as never,
        ),
        view(
          `thing.not_${name}`.replace(/_(\w)/g, (_, c) => c.toUpperCase()),
          {
            from: Thing,
            fields: ["label"],
            params: { list: TYPES[name]!.field().array() },
            where: e.not(among("list", name)),
          } as never,
        ),
      ]),
      view("thing.byHidden", {
        from: Thing,
        fields: ["label"],
        params: { list: f.decimal(2).array() },
        where: among("list", "hidden"),
      } as never),
      // More values than a question to SQLite may have.
      view("thing.byMany", {
        from: Thing,
        fields: ["label"],
        params: Object.fromEntries(
          MANY.map((name, i) => [name, (i % 2 ? f.decimal(2) : f.int()).array()]),
        ),
        where: e.and(...MANY.map((name, i) => among(name, i % 2 ? "price" : "count"))),
      } as never),
    ],
    commands: [command("thing.probe", { access: allow.authenticated(), reads: [Thing] })],
  } as never),
);

const listOf = (name: string, length = 1000) => [
  ...Array.from({ length: length - 1 }, (_, i) => TYPES[name]!.other(i)),
  TYPES[name]!.has,
];

async function setup() {
  assert.deepEqual(validate(doc).errors, []);
  const logged: string[] = [];
  const hooks: { probe?: (ctx: any) => void } = {};
  const app = createApp({
    doc,
    db: new DatabaseSync(":memory:"),
    authenticate: () => ({ client: "web", id: A, role: "member" }),
    log: (entry) => void logged.push(String((entry.error as Error)?.message ?? entry.reason)),
    handlers: { "thing.probe": (ctx: any) => hooks.probe?.(ctx) },
  });
  app.runtime.run(
    `INSERT INTO "User" ("id", "created_at", "updated_at", "version", "name", "email")
     VALUES (:id, '${AT}', '${AT}', 1, 'Anna', 'anna@example.com')`,
    { id: A },
  );
  await app.system((tx) => {
    const values = Object.fromEntries(names.map((name) => [name, TYPES[name]!.has]));
    tx.Thing.create({ label: "full", hidden: "7.00", ...values });
    tx.Thing.create({ label: "empty", hidden: "7.00" });
  });
  const post = async (path: string, body: unknown) => {
    const headers = { "content-type": "application/json" };
    const bytes = Buffer.from(JSON.stringify(body));
    const reply = await app.call({ method: "POST", path, headers, body: bytes });
    assert.equal(reply.status, 200, `${path} ${JSON.stringify(reply.json)} ${logged.at(-1)}`);
    return reply.json as any;
  };
  const labels = async (name: string, params: object) =>
    (await post(`/views/thing.${name}`, { params })).items.map((item: any) => item.label);
  return { app, post, labels, hooks, logged };
}
const camel = (prefix: string, name: string) => prefix + name[0]!.toUpperCase() + name.slice(1);

test("a filter takes a list of 1000 values of every type", async () => {
  const { labels } = await setup();
  for (const name of names) {
    const all = listOf(name);
    assert.deepEqual(await labels(camel("by", name), { list: all }), ["full"], name);
    assert.deepEqual(await labels(camel("by", name), { list: all.slice(0, -1) }), [], name);
    // A row without a value is neither in the list nor outside it.
    assert.deepEqual(await labels(camel("not", name), { list: all }), [], name);
    assert.deepEqual(await labels(camel("not", name), { list: all.slice(0, -1) }), ["full"], name);
    assert.deepEqual(await labels(camel("by", name), { list: [] }), [], name);
  }
  // A field that is not shown on the row is without a value there.
  assert.deepEqual(await labels("byHidden", { list: [...listOf("price"), "7"].slice(1) }), [
    "full",
  ]);
});

test("a view takes many lists of 1000 values at once", async () => {
  const { labels } = await setup();
  const params = Object.fromEntries(
    MANY.map((name, i) => [name, listOf(i % 2 ? "price" : "count")]),
  );
  assert.deepEqual(await labels("byMany", params), ["full"]);
  params[MANY.at(-1)!] = listOf("price").slice(0, -1);
  assert.deepEqual(await labels("byMany", params), []);
});

test("a handler finds rows by lists of any length", async () => {
  const { post, hooks } = await setup();
  let seen = 0;
  hooks.probe = ({ tx }) => {
    const find = (match: object) => tx.Thing.find(match).map((row: any) => row.label);
    for (const name of names) {
      const all = listOf(name, 40_000);
      assert.deepEqual(find({ [name]: { in: all } }), ["full"], name);
      assert.deepEqual(find({ [name]: { in: all.slice(0, -1) } }), [], name);
      assert.deepEqual(find({ [name]: { not: all } }), ["empty"], name);
      assert.equal(tx.Thing.count({ [name]: { not: all.slice(0, -1) } }), 2, name);
      assert.deepEqual(find({ [name]: { in: [] } }), [], name);
      assert.equal(tx.Thing.count({ [name]: { not: [] } }), 2, name);
      seen++;
    }
  };
  await post("/commands/thing.probe", {});
  assert.equal(seen, names.length);
});
