// Every object of JavaScript has a `constructor`, a `toString` and more that nobody gave it, and the
// names of a service may be the same words. The same service is run with ordinary names and with
// those, and must do the same.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validate } from "vard-format";
import {
  allow,
  command,
  compile,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  port,
  view,
  write,
} from "vard-spec";
import { createApp } from "../runtime/app.ts";
import { writeApp } from "../src/cli.ts";
import { generate } from "../src/generate.ts";

type Doc = Record<string, any>;
const all = allow.authenticated();
const Kind = enumType("Kind", ["opOne", "opTwo", "opThree", "opFour"]);
const Made = event("Made", { payload: { snake: f.string().optional(), item_id: f.uuid() } });
const Mail = port("Mail", {
  methods: {
    opOne: { input: { snake: f.string().optional() }, output: { snake: f.string().optional() } },
    opTwo: { input: {}, output: {} },
  },
});
const File = { accept: ["text/csv"], max_bytes: 1000 };
const Item = entity("Item", {
  fields: {
    label: f.string(),
    snake: f.int().nullable(),
    kind: f.enum(Kind).default("opTwo"),
  },
  invariants: { snake: e.neq("row.label", "never") },
  visibility: {
    row: all,
    open: ["label", "kind"],
    fields: { snake: allow.where(e.neq("row.label", "hidden")) },
  },
} as never);
const Tag = entity("Tag", {
  fields: { snake: f.string().nullable() },
  visibility: { row: all, open: ["snake"] },
} as never);
const Branch = entity("Branch", {
  fields: {
    label: f.string(),
    snake_id: f.ref("Branch").nullable().onDelete("set_null"),
    kind: f.enum(Kind).default("opThree"),
  },
  visibility: { row: all, open: ["label", "kind", "snake_id"] },
} as never);
const Paper = entity("Paper", {
  fields: { snake: f.file(File).nullable(), kind: f.enum(Kind).array() },
  visibility: { row: all, open: ["snake", "kind"] },
} as never);

const ordinary: Doc = compile(
  defineService({
    service: { id: "names", name: "Names", version: "1.0.0" },
    clients: {
      snake: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
    },
    roles: ["snake"],
    types: [Kind],
    entities: [Item, Tag, Branch, Paper],
    events: [Made],
    ports: [Mail],
    views: [
      view("opOne", {
        from: Item,
        fields: ["id", "label", "snake", "kind"],
        params: { snake: f.int().optional() },
        where: e.or(e.isNull("param.snake"), e.eq("row.snake", "param.snake")),
        sort_by: ["snake", "label"],
        count: true,
      }),
      view("opTwo", {
        from: Branch,
        fields: ["label", "kind"],
        include: { snake: { fields: ["label"] } },
        where: e.exists("row.snake", "snake", (snake: any) => e.notNull(snake.label)),
      }),
      view("opThree", {
        from: Branch,
        fields: ["kind"],
        totals: { snake: { op: "count" } },
        sort_by: ["snake"],
      }),
      view("group.opOne", {
        from: Tag,
        fields: ["snake"],
        totals: { many: { op: "count" } },
        sort_by: ["many"],
      }),
      view("paper.list", { from: Paper, fields: ["id", "snake", "kind"] }),
    ],
    commands: [
      command("opOne", {
        access: all,
        input: { label: f.string(), snake: f.int().optional() },
        output: { snake: f.int().nullable().optional() },
        writes: [write.create(Item, "label", "snake")],
        emits: [Made],
        uses_ports: [Mail],
        errors: { Refused: 409 },
      }),
      command("opTwo", { access: all }),
      command("opThree", {
        access: all,
        input: { snake: f.ref(Item) },
        target: { entity: Item, by: "snake" },
        reads: [Item],
        writes: [write.update(Item, "snake", "kind")],
      }),
      command("opFour", {
        access: allow.where(e.or(e.isNull("input.snake"), e.neq("input.snake", "no"))),
        input: { snake: f.string().optional() },
      }),
      command("paper.opOne", {
        access: all,
        input: { snake: f.file(File).optional() },
        writes: [write.create(Paper, "snake", "kind")],
      }),
      // No input has the name of the field, which every object has.
      command("group.opFour", {
        access: all,
        input: { label: f.string().optional() },
        writes: [write.create(Tag, "snake")],
      }),
      command("group.opTwo", { access: all, clients: [], input: { snake: f.int().default(1) } }),
    ],
  } as never),
);

/** The ordinary names, and the ones that every object has: a field can only be `constructor`. */
const WORDS = {
  snake: "constructor",
  opOne: "constructor",
  opTwo: "toString",
  opThree: "valueOf",
  opFour: "hasOwnProperty",
};
const pattern = new RegExp(`\\b(${Object.keys(WORDS).join("|")})(?=\\b|_)`, "g");
const renamed = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value).replace(pattern, (word) => WORDS[word as "snake"]));
const services: [string, Doc, <T>(value: T) => T][] = [
  ["ordinary", ordinary, (value) => value],
  ["special", renamed(ordinary), renamed],
];

const A = "00000000-0000-7000-8000-00000000000a";
const AT = "2027-01-01T00:00:00.000Z";

/** The names of what a caller can use come in the order of their letters, which are others here. */
const sorted = (answers: unknown) =>
  JSON.parse(JSON.stringify(answers), (key, value) =>
    ["views", "commands", "invalidates"].includes(key) ? [...value].sort() : value,
  );

/** Everything a caller and a handler do with the names, and what comes of it. */
async function story(doc: Doc, as: <T>(value: T) => T) {
  assert.deepEqual(validate(doc).errors, []);
  const n = as(Object.fromEntries(Object.keys(WORDS).map((word) => [word, word]))) as Doc;
  const name = Object.values(as({ x: "snake" }))[0] as string;
  const word = (w: string) => as([w])[0]!;
  const told: unknown[] = [];
  // Ids are made anew each time, so they are said by the order they come in.
  const ids: string[] = [];
  const plain = (value: unknown) =>
    JSON.parse(
      JSON.stringify(value ?? null)
        .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => {
          if (!ids.includes(id)) ids.push(id);
          return `id${ids.indexOf(id)}`;
        })
        .replace(/"next_cursor":"[^"]+"/g, '"next_cursor":"more"'),
    );
  const tell = (what: string, value: unknown) => told.push([what, plain(value)]);
  const attempt = (what: string, work: () => unknown) => {
    try {
      tell(what, work());
    } catch (err) {
      tell(what, (err as Error).message);
    }
  };
  let probe = (_ctx: any): unknown => undefined;
  const options = {
    doc,
    db: new DatabaseSync(":memory:"),
    authenticate: () => ({ client: name, id: A, role: name }),
    now: () => AT,
    log: (entry: any) => tell(entry.event, entry.error?.message ?? entry.reason),
    ports: {
      Mail: { [word("opOne")]: (input: any) => input, [word("opTwo")]: () => ({}) },
    },
    handlers: {
      [word("opOne")]: async (ctx: any) => {
        tell("the input in a handler", { is: typeof ctx.input[name] });
        const row = ctx.tx.Item.create({
          label: ctx.input.label,
          ...(ctx.input[name] === undefined ? {} : { [name]: ctx.input[name] }),
        });
        ctx.emit("Made", { item_id: row.id });
        tell("the port", await ctx.ports.Mail[word("opOne")]({}));
        return {};
      },
      [word("opTwo")]: (ctx: any) => probe(ctx),
      [word("opThree")]: (ctx: any) => probe(ctx),
      [word("opFour")]: () => {},
      [word("paper.opOne")]: (ctx: any) =>
        void ctx.tx.Paper.create({ kind: [word("opOne")], [name]: ctx.input[name] }),
      [word("group.opFour")]: (ctx: any) => void ctx.tx.Tag.create({}),
      [word("group.opTwo")]: (ctx: any) => tell("the default", ctx.input),
    },
  };
  const app = createApp(options as never);
  app.runtime.run(
    `INSERT INTO "User" ("id", "created_at", "updated_at", "version", "name", "email")
     VALUES (:id, '${AT}', '${AT}', 1, 'Anna', 'anna@example.com')`,
    { id: A },
  );
  const send = async (path: string, text: string | Uint8Array, headers = {}) => {
    const type = { "content-type": "application/json", ...headers };
    const reply = await app.call({ method: "POST", path, headers: type, body: Buffer.from(text) });
    tell(path, [reply.status, reply.json]);
    return reply.json as any;
  };
  const post = (path: string, body: unknown = {}) => send(word(path), JSON.stringify(as(body)));

  for (const body of [{ label: "a" }, { label: "b", snake: 2 }, { label: "hidden", snake: 3 }]) {
    await post("/commands/opOne", body);
  }
  await app.system((tx) => {
    tell("system", tx.Item.create({ label: "c", [name]: 2 }));
    const a = tx.Branch.create({ label: "a" });
    tx.Branch.create({ label: "b", kind: word("opOne"), [`${name}_id`]: a.id });
    for (const text of ["x", "x", "y"]) tx.Tag.create({ [name]: text });
    tx.Tag.create({});
    attempt("an invariant", () => tx.Item.create({ label: "never" }));
  });
  const sorts = [[{ field: "snake", dir: "desc" }], [{ field: "snake", dir: "asc" }], []];
  for (const sort_by of sorts) {
    const first = await post("/views/opOne", { sort_by, limit: 1, count: true });
    let cursor = first.page_info.next_cursor;
    while (cursor) {
      const next = await post("/views/opOne", { sort_by, limit: 1, cursor });
      cursor = next.page_info.next_cursor;
    }
  }
  await post("/views/opOne", { params: { snake: 2 } });
  await post("/views/opOne", { params: { snake: "two" } });
  await post("/views/opOne", { params: { opTwo: 1 }, opTwo: 1 });
  await post("/views/opTwo");
  for (const path of ["/views/opThree", "/views/group.opOne"]) {
    const sort_by = [{ field: path === "/views/opThree" ? "snake" : "many", dir: "asc" }];
    const { page_info } = await post(path, { limit: 1, sort_by });
    assert.ok(page_info.next_cursor);
    await post(path, { limit: 1, sort_by, cursor: page_info.next_cursor });
  }
  await post("/commands/opFour");
  await post("/commands/opFour", { snake: "no" });
  await post("/commands/opFour", { snake: "yes" });
  await post("/commands/group.opFour");
  await post("/commands/group.opTwo");
  await app.run(word("group.opTwo"));
  const item = app.runtime.get(`SELECT "id" FROM "Item" WHERE "label" = 'b'`)!.id;
  await post("/caller", {
    checks: [
      { command: "opFour" },
      { command: "opFour", input: { snake: "no" } },
      { command: "opThree", input: { snake: item } },
      { command: "opOne", input: { opTwo: 1 } },
      { command: "opNone" },
    ],
  });
  probe = ({ tx, target }) => {
    tell("the target", target);
    tell("an update", tx.Item.update(target.id, { [name]: 9 }));
    tell(
      "found",
      tx.Item.find({ [name]: { gte: 3 } }, { sort_by: [{ field: name, dir: "desc" }] }),
    );
    tell("the sum", tx.Item.sum(name));
  };
  await post("/commands/opThree", { snake: item });
  // Files.
  const upload = { "content-type": "text/csv", "vard-filename": "a.csv" };
  const { file } = await send(word("/files/paper.opOne/snake"), "a;b", upload);
  await post("/commands/paper.opOne", { snake: file });
  await post("/commands/paper.opOne");
  const papers = await post("/views/paper.list");
  for (const { id } of papers.items) {
    const path = word(`/files/Paper/${id}/snake`);
    const reply = await app.call({ method: "GET", path, headers: {} });
    tell("a file", [reply.status, String(reply.bytes)]);
  }
  return { told, options, n };
}

test("a service with the names of what every object has does the same as any other", async () => {
  const answers: unknown[][] = [];
  for (const [, doc, as] of services) answers.push((await story(doc, as)).told);
  assert.deepEqual(sorted(answers[1]), sorted(renamed(answers[0])));
  // The story is about what goes well: an error in both would be equal too.
  const statuses = answers[0]!.filter((a: any) => a[0] === "internal_error");
  assert.deepEqual(statuses, []);
});

test("a name that is not there is not found, also when every object has it", async () => {
  for (const [kind, doc, as] of services) {
    // The names of the other service: nothing here is called so.
    const other = kind === "ordinary" ? ["constructor", "toString", "__proto__"] : ["snake"];
    for (const name of other) {
      const { told: _, options } = await story(doc, as);
      const logged: string[] = [];
      const errors: string[] = [];
      const says = (work: () => unknown) => {
        try {
          work();
          errors.push("nothing");
        } catch (err) {
          errors.push((err as Error).message);
        }
      };
      const key = as(["opTwo"])[0]!;
      const handlers = {
        ...options.handlers,
        [key]: (ctx: any) => says(() => ctx.tx.Item.find()),
        [as(["opOne"])[0]!]: (ctx: any) => {
          const given = JSON.parse(`{ "${name}": 1 }`);
          says(() => ctx.fail(name));
          says(() => ctx.emit("Made", { item_id: A, ...given }));
          says(() => ctx.emit(name, {}));
          says(() => ctx.tx.Item.create({ label: "z", ...JSON.parse('{ "x": 1 }') }));
          says(() => ctx.tx.Item.find(given));
          says(() => ctx.tx.Item.find({ label: JSON.parse(`{ "${name}": "a" }`) }));
          says(() => ctx.tx.Item.find({}, { sort_by: [{ field: name }] }));
          says(() => ctx.tx.Item.sum(name));
          ctx.fail("Refused");
        },
      };
      const log = (entry: any) => logged.push(entry.error?.message ?? entry.reason);
      const app = createApp({ ...options, handlers, log } as never);
      const post = async (path: string, text: string) => {
        const headers = { "content-type": "application/json" };
        const body = Buffer.from(text);
        return app.call({ method: "POST", path, headers, body });
      };
      const command = `/commands/${as(["opOne"])[0]}`;
      const label = '{ "label": "q" }';
      assert.equal((await post(command, label)).status, 409, logged.join("\n"));
      const command_ = as(["opOne"])[0]!;
      assert.equal(errors[0], `${command_} has no error ${name}.`);
      assert.match(errors[1]!, /wrong payload\. \S+: Is not known\./);
      assert.equal(errors[2], `${command_} cannot emit ${name}.`);
      assert.match(errors[3]!, /cannot create Item\.x\./);
      assert.equal(errors[4], `Item has no field ${name}.`);
      assert.equal(errors[5], `A find on Item cannot compare label with ${name}.`);
      assert.equal(errors[6], `Item has no field ${name}.`);
      assert.equal(errors[7], `Item.${name} is not a number, so it cannot be added up.`);
      const unknown = { field: name, message: "Is not known.", rule: "unknown" };
      const sent = (await post(command, `{ "label": "q", "${name}": 1 }`)) as any;
      assert.deepEqual([sent.status, sent.json.errors], [422, [unknown]]);
      const view = `/views/${as(["opOne"])[0]}`;
      const asked = (await post(view, `{ "params": { "${name}": 1 }, "${name}": 1 }`)) as any;
      const param = { ...unknown, field: `params.${name}` };
      assert.deepEqual([asked.status, asked.json.errors], [422, [unknown, param]]);
      for (const path of ["views", "commands", "options", "files/Item/1", `files/${name}`]) {
        assert.equal((await post(`/${path}/${name}`, "{}")).status, 404, path);
      }
      await assert.rejects(app.run(name), { message: `The service has no command ${name}.` });
    }
  }
});

test("what is missing in the code of an app is said, also when every object has the name", async () => {
  const [, doc, as] = services[1]!;
  const { options } = await story(doc, as);
  const db = new DatabaseSync(":memory:");
  const start = (Mail: unknown, more = {}) =>
    createApp({ ...options, db, ports: { Mail }, ...more } as never);
  assert.throws(() => start({ toString: () => ({}) }), /The port Mail\.constructor is not set up/);
  assert.throws(() => start({ constructor: () => ({}) }), /The port Mail\.toString is not set up/);
  // A port may be an object of a class.
  const Written = class {
    from = "a class";
    toString() {
      return { from: this.from } as never;
    }
  };
  assert.throws(() => start(new Written()), /The port Mail\.constructor is not set up/);
  const given = Object.assign(new Written(), { constructor: () => ({}) });
  const app = start(given, { handlers: {}, log: () => {} });
  assert.deepEqual(app.ports.Mail.toString({}), { from: "a class" });
  await assert.rejects(app.run("group.toString"), /There is no handler for group\.toString/);
});

test("the code that is generated for such names has the right types, and its drafts too", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  for (const [kind, doc] of services) {
    const out = mkdtempSync(join(root, "test/.new-app-"));
    try {
      const files = generate(doc, { scaffold: true });
      writeApp(out, files);
      const tsc = join(root, "node_modules/typescript/bin/tsc");
      const args = [tsc, "--noEmit", "-p", out];
      assert.equal(spawnSync(process.execPath, args, { encoding: "utf8" }).stdout, "", kind);
      // No draft reads an input that the command does not have.
      for (const text of Object.values({ ...files.once })) {
        assert.doesNotMatch(String(text), /native code/);
      }
    } finally {
      rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
    }
  }
});
