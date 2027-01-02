// What the service refuses a value with is shown in a form as it is. So it says what the one who
// filled it in can do, and never how the value was sent or stored.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { allow, command, compile, defineService, e, entity, f, view, write } from "vard-spec";
import { createApp } from "../runtime/app.ts";

const all = allow.authenticated();
const Product = entity("Product", {
  fields: {
    sku: f.string().pattern("[A-Z]{3}-[0-9]{4}"),
    size: f.string().pattern("[SML]").nullable(),
    price: f.decimal(2).min("0").max("1000"),
    from_day: f.int().default(1),
    to_day: f.int().default(2),
  },
  indexes: [{ fields: ["sku", "size"], unique: true }],
  invariants: { ends_after_start: e.gt("row.to_day", "row.from_day") },
  visibility: { row: all, open: ["sku", "price"] },
});
const OrderLine = entity("OrderLine", {
  fields: { product_id: f.ref(Product) },
  visibility: { row: all, open: ["product_id"] },
});
const shop = compile(
  defineService({
    service: { id: "shop", name: "Shop", version: "1.0.0" },
    clients: { web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } },
    roles: ["member"],
    entities: [Product, OrderLine],
    views: [view("product.list", { from: Product, fields: ["id", "sku"], sort_by: ["sku"] })],
    commands: [
      command("product.check", {
        access: all,
        input: {
          sku: f.string().pattern("[A-Z]{3}-[0-9]{4}").describe("Such as BLT-0042.").optional(),
          size: f.string().pattern("[SML]").optional(),
          price: f.decimal(2).min("0").max("1000").optional(),
          share: f.decimal(1).optional(),
          at: f.timestamp().optional(),
          name: f.string().default("a"),
        },
      }),
      command("product.add", {
        access: all,
        writes: [write.create(Product, "sku", "size", "price", "from_day", "to_day")],
      }),
      command("line.add", { access: all, writes: [write.create(OrderLine, "product_id")] }),
      command("product.remove", { access: all, writes: [write.delete(Product)] }),
    ],
  }),
);

const A = "00000000-0000-7000-8000-00000000000a";
let run: (tx: any) => unknown = () => null;
const logged: string[] = [];
const app = createApp({
  doc: shop,
  db: new DatabaseSync(":memory:"),
  authenticate: () => ({ client: "web", id: A, role: "member" }),
  handlers: Object.fromEntries(
    Object.keys(shop.commands).map((name) => [name, ({ tx }: any) => void run(tx)]),
  ),
  log: (entry) => void logged.push(entry.reason ?? ""),
});
app.runtime.run(
  `INSERT INTO "User" ("id", "created_at", "updated_at", "version", "name", "email")
   VALUES (:id, '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 1, 'Anna', 'a@b.no')`,
  { id: A },
);
async function post(path: string, body: unknown) {
  const headers = { "content-type": "application/json" };
  const bytes = Buffer.from(JSON.stringify(body));
  return (await app.call({ method: "POST", path, headers, body: bytes })).json as any;
}

test("a value in a form is refused with what to write instead", async () => {
  for (const [input, message, rule, limit] of [
    [{ price: "1.555" }, "Must have at most 2 decimals, such as 12.50.", "type"],
    [{ share: "1.55" }, "Must have at most 1 decimal, such as 12.5.", "type"],
    [{ price: "1 200" }, "Must be a number written with digits, such as 12.50.", "type"],
    [{ price: "12,50" }, "Must be a number written with digits, such as 12.50.", "type"],
    [{ price: "9".repeat(40) }, "Is too large.", "type"],
    [{ price: 12.5 }, 'Must be a number, sent as a text such as "12.50".', "type"],
    [{ price: "-1" }, "Must be at least 0.", "min", "0"],
    [{ price: null }, "A value is needed.", "required"],
    [{ name: null }, "A value is needed.", "required"],
    [{ sku: "blt-1" }, "Is not written the way it must be. Such as BLT-0042.", "pattern"],
    [{ size: "XL" }, "Is not written the way it must be. It must match [SML]", "pattern"],
    [
      { at: "2026-05-01" },
      "Must be a date and a time with a time zone, such as 2026-05-01T09:30:00Z.",
      "type",
    ],
  ] as [Record<string, unknown>, string, string, string?][]) {
    const json = await post("/commands/product.check", input);
    const error = { field: Object.keys(input)[0], message, rule };
    const said = [limit === undefined ? error : { ...error, limit }];
    assert.deepEqual([json.code, json.errors], ["ValidationError", said], JSON.stringify(input));
  }
});

test("what the database refuses names no field to the caller, and does in the log", async () => {
  const product = { sku: "BLT-0042", size: "M", price: "1.00" };
  const refused = async (name: string, work: (tx: any) => unknown) => {
    run = work;
    logged.length = 0;
    const { code, detail, errors } = await post(`/commands/${name}`, {});
    // The commands have no input, so nothing of what broke the rule came from the caller.
    assert.equal(errors, undefined);
    return [code, detail, logged.join(" ")];
  };
  assert.deepEqual(await refused("product.add", (tx) => tx.Product.create(product)), [
    undefined,
    undefined,
    "",
  ]);
  const limits = "A value is outside the limits of what can be stored.";
  const unique = "A value that must be unique is already in use.";
  for (const [change, code, detail, reason] of [
    [
      {},
      "UniqueConflict",
      unique,
      `${unique} Product.sku: Is already in use. Product.size: Is already in use.`,
    ],
    [
      { price: "1.555" },
      "ConstraintViolation",
      limits,
      `${limits} Product.price: Must have at most 2 decimals, such as 12.50.`,
    ],
    // Every field that breaks a rule is found at once. The pattern of a stored field is not said.
    [
      { price: undefined, sku: "x" },
      "ConstraintViolation",
      limits,
      `${limits} Product.sku: Is not written the way it must be. Product.price: A value is needed.`,
    ],
    [
      { size: "S", to_day: 1 },
      "InvariantViolation",
      "The values do not fit together. Change them, and try again.",
      "ends_after_start",
    ],
  ] as const) {
    const said = await refused("product.add", (tx) => tx.Product.create({ ...product, ...change }));
    assert.deepEqual(said.slice(0, 2), [code, detail]);
    assert.ok(said[2]!.includes(reason), said[2]);
  }
  const row = app.runtime.get(`SELECT "id" FROM "Product"`)!;
  const nowhere = "This refers to something that is not there.";
  assert.deepEqual(await refused("line.add", (tx) => tx.OrderLine.create({ product_id: A })), [
    "ReferenceViolation",
    nowhere,
    `${nowhere} OrderLine.product_id: Points to nothing. It may have been deleted: choose another.`,
  ]);
  await refused("line.add", (tx) => tx.OrderLine.create({ product_id: row.id }));
  const inUse =
    "This cannot be deleted, since something else still refers to it. Delete or change that first.";
  assert.deepEqual(await refused("product.remove", (tx) => tx.Product.delete(row.id)), [
    "ReferenceViolation",
    inUse,
    `${inUse} (OrderLine.product_id)`,
  ]);
});

test("a sort order without a direction is told that it lacks one", async () => {
  const json = await post("/views/product.list", { sort_by: [{ field: "sku" }] });
  assert.deepEqual(json.errors, [
    {
      field: "sort_by",
      message: 'Each field needs a dir: { "field": "...", "dir": "asc" }, or "desc".',
      rule: "required",
    },
  ]);
  const other = await post("/views/product.list", { sort_by: [{ field: "price", dir: "asc" }] });
  assert.equal(other.errors[0].message, "Not a sort order this view offers.");
});

test("the developer finds the rule that is broken by its name", async () => {
  const said: string[] = [];
  const own = createApp({
    doc: shop,
    db: new DatabaseSync(":memory:"),
    authenticate: () => null,
    handlers: {},
    log: (entry) => said.push(`${entry.level} ${entry.event}: ${entry.reason}`),
  });
  const wrong = { sku: "BLT-0042", size: "M", price: "1.00", to_day: 1 };
  await assert.rejects(
    own.system((tx) => tx.Product.create(wrong)),
    (err: any) => {
      assert.match(String(err), /\(ends_after_start\)$/);
      assert.doesNotMatch(err.detail, /ends_after_start/);
      return true;
    },
  );
  assert.deepEqual(said, [
    "info invariant_broken: The invariant ends_after_start of Product does not hold.",
  ]);
});
