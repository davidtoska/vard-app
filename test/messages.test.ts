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
const app = createApp({
  doc: shop,
  db: new DatabaseSync(":memory:"),
  authenticate: () => ({ client: "web", id: A, role: "member" }),
  handlers: Object.fromEntries(
    Object.keys(shop.commands).map((name) => [name, ({ tx }: any) => void run(tx)]),
  ),
  log: () => {},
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
  for (const [input, message] of [
    [{ price: "1.555" }, "Must have at most 2 decimals, such as 12.50."],
    [{ share: "1.55" }, "Must have at most 1 decimal, such as 12.5."],
    [{ price: "1 200" }, "Must be a number written with digits, such as 12.50."],
    [{ price: "12,50" }, "Must be a number written with digits, such as 12.50."],
    [{ price: "9".repeat(40) }, "Is too large."],
    [{ price: 12.5 }, 'Must be a number, sent as a text such as "12.50".'],
    [{ price: "-1" }, "Must be at least 0."],
    [{ price: null }, "A value is needed."],
    [{ name: null }, "A value is needed."],
    [{ sku: "blt-1" }, "Is not written the way it must be. Such as BLT-0042."],
    [{ size: "XL" }, "Is not written the way it must be. It must match [SML]"],
    [
      { at: "2026-05-01" },
      "Must be a date and a time with a time zone, such as 2026-05-01T09:30:00Z.",
    ],
  ] as const) {
    const json = await post("/commands/product.check", input);
    const said = [{ field: Object.keys(input)[0], message }];
    assert.deepEqual([json.code, json.errors], ["ValidationError", said], JSON.stringify(input));
  }
});

test("what the database refuses names the field, and says what can be done", async () => {
  const product = { sku: "BLT-0042", size: "M", price: "1.00" };
  const refused = async (name: string, work: (tx: any) => unknown) => {
    run = work;
    const { code, detail } = await post(`/commands/${name}`, {});
    return [code, detail];
  };
  assert.deepEqual(await refused("product.add", (tx) => tx.Product.create(product)), [
    undefined,
    undefined,
  ]);
  for (const [change, code, detail] of [
    [
      {},
      "UniqueConflict",
      "There is already one with the same sku and size. Choose another, or change the one that is there.",
    ],
    [
      { price: "1.555" },
      "ConstraintViolation",
      "price: Must have at most 2 decimals, such as 12.50.",
    ],
    [{ price: undefined }, "ConstraintViolation", "price: A value is needed."],
    // The pattern of a stored field is the service's own, and is not said.
    [{ sku: "x" }, "ConstraintViolation", "sku: Is not written the way it must be."],
    [
      { size: "S", to_day: 1 },
      "InvariantViolation",
      'The values do not fit together: the rule "ends after start" does not hold. Change them, and try again.',
    ],
  ] as const) {
    assert.deepEqual(
      await refused("product.add", (tx) => tx.Product.create({ ...product, ...change })),
      [code, detail],
    );
  }
  const row = app.runtime.get(`SELECT "id" FROM "Product"`)!;
  assert.deepEqual(await refused("line.add", (tx) => tx.OrderLine.create({ product_id: A })), [
    "ReferenceViolation",
    "product_id: points to nothing. It may have been deleted: choose another.",
  ]);
  await refused("line.add", (tx) => tx.OrderLine.create({ product_id: row.id }));
  assert.deepEqual(await refused("product.remove", (tx) => tx.Product.delete(row.id)), [
    "ReferenceViolation",
    'This cannot be deleted, since one or more of "order line" still refers to it. Delete or change those first.',
  ]);
});

test("a sort order without a direction is told that it lacks one", async () => {
  const json = await post("/views/product.list", { sort_by: [{ field: "sku" }] });
  assert.deepEqual(json.errors, [
    {
      field: "sort_by",
      message: 'Each field needs a dir: { "field": "...", "dir": "asc" }, or "desc".',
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
