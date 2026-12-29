import { readdirSync, readFileSync } from "node:fs";
import type { ExprIR, SrvSpec } from "@srv/format";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  compilePolicy,
  createSqliteAdapter,
  type DbAdapter,
  evaluatePolicyInMemory,
  executeViewQuery,
  findSchemaDrift,
  generateDDL,
  generateUuidV7,
  ParamCollector,
  purgeSystemTables,
  relayOutbox,
} from "../src/index.js";
import { openPgTestDb } from "./pg-client.js";

const examplesDir = new URL("../../../examples/", import.meta.url);
const examples = readdirSync(examplesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
const load = (name: string): SrvSpec =>
  JSON.parse(readFileSync(new URL(`${name}/dist/srv.json`, examplesDir), "utf8")) as SrvSpec;

/** Set SRV_TEST_PG_URL (trust auth, PostgreSQL 18 or a uuidv7() function) to include PostgreSQL. */
const pgUrl = process.env.SRV_TEST_PG_URL;
const dialects = [
  { name: "sqlite", open: async (): Promise<DbAdapter> => createSqliteAdapter() },
  ...(pgUrl ? [{ name: "postgres", open: () => openPgTestDb(pgUrl) }] : []),
];

describe.each(dialects)("$name", ({ open }) => {
  let db: DbAdapter;
  beforeAll(async () => {
    db = await open();
  });
  afterAll(async () => {
    await db.close();
  });

  it.each(examples)("creates the %s schema, twice", async (name) => {
    const own = await open();
    const ddl = generateDDL(load(name), own.dialect);
    await own.exec!(ddl);
    await own.exec!(ddl);
    expect(await findSchemaDrift(own, load(name))).toEqual([]);
    await own.close();
  });

  it("reports columns an existing database lacks", async () => {
    const own = await open();
    const spec = load("taskhub");
    await own.exec!(generateDDL(spec, own.dialect));
    const next = structuredClone(spec) as unknown as {
      entities: Record<string, { fields: Record<string, unknown> }>;
    };
    next.entities.Task!.fields.due_at = { type: "timestamp", nullable: true };
    await own.exec!(generateDDL(next as unknown as SrvSpec, own.dialect));
    expect(await findSchemaDrift(own, next as unknown as SrvSpec)).toEqual(["task.due_at"]);
    await own.close();
  });

  it("evaluates every policy operator like the in-memory evaluator, null included", async () => {
    const rows = [
      { id: 1, a: "x", b: "x", n: 1, flag: true },
      { id: 2, a: "Åse_1", b: "åse", n: 5, flag: false },
      { id: 3, a: null, b: "x", n: null, flag: null },
      { id: 4, a: "y", b: null, n: 3, flag: true },
    ];
    const pg = db.dialect === "postgres";
    await db.exec!(
      `CREATE TABLE "t" ("id" INTEGER PRIMARY KEY, "a" TEXT, "b" TEXT, "n" INTEGER, "flag" ${pg ? "BOOLEAN" : "INTEGER"});`,
    );
    for (const r of rows) {
      const c = new ParamCollector(db.dialect);
      const ph = [r.id, r.a, r.b, r.n, r.flag].map((v) => c.add(v)).join(", ");
      await db.execute(`INSERT INTO "t" VALUES (${ph})`, c.values);
    }
    const v = (name: string): ExprIR => ({ var: name });
    const lit = (value: string | number | boolean | null | string[]): ExprIR => ({ lit: value });
    const operands: Array<[ExprIR, ExprIR]> = [
      [v("row.a"), v("row.b")],
      [v("row.a"), lit("x")],
      [v("row.a"), lit(null)],
      [v("row.a"), v("input.missing")],
      [v("row.a"), v("input.text")],
      [v("input.missing"), lit("x")],
      [v("input.text"), lit("ÅSE")],
    ];
    const leaves: ExprIR[] = operands.flatMap(([left, right]) =>
      (["eq", "neq", "contains", "starts_with"] as const).map(
        (op) => ({ op, left, right }) as ExprIR,
      ),
    );
    for (const op of ["lt", "lte", "gt", "gte"] as const) {
      leaves.push({ op, left: v("row.n"), right: lit(3) });
    }
    leaves.push(
      { op: "in", left: v("row.a"), right: lit(["x", "y"]) },
      { op: "in", left: v("row.a"), right: lit([]) },
      { op: "in", left: v("input.missing"), right: lit(["x"]) },
      { op: "is_null", arg: v("row.a") },
      { op: "is_null", arg: v("input.missing") },
      v("row.flag"),
      v("input.yes"),
      v("input.missing"),
      lit(true),
      lit(false),
      lit("yes"),
    );
    const exprs: ExprIR[] = [
      ...leaves,
      ...leaves.map((arg): ExprIR => ({ op: "not", arg })),
      ...leaves.map((x): ExprIR => ({ op: "or", args: [x, { op: "not", arg: x }] })),
      ...leaves.map((x): ExprIR => ({ op: "and", args: [x, v("row.flag")] })),
    ];
    const actor = { id: "u1", role: "member", kind: "user" } as const;
    const input = { text: "ås", yes: true };
    for (const expr of exprs) {
      for (const policy of [
        { permit: [expr], forbid: [] },
        { permit: [lit(true)], forbid: [expr] },
      ]) {
        const collector = new ParamCollector(db.dialect);
        const sql = compilePolicy(policy, {
          spec: load("taskhub"),
          baseAlias: "_t",
          actor,
          input,
          collector,
          hopCounter: { value: 0 },
        });
        const got = await db.query<{ id: number }>(
          `SELECT "id" FROM "t" "_t" WHERE ${sql} ORDER BY "id"`,
          collector.values,
        );
        const want = rows.filter((row) => evaluatePolicyInMemory(policy, { actor, input, row }));
        expect(
          got.map((r) => r.id),
          JSON.stringify(policy),
        ).toEqual(want.map((r) => r.id));
      }
    }
  });

  describe("views", () => {
    const spec = load("taskhub");
    const admin = {
      id: "00000000-0000-7000-8000-000000000001",
      role: "admin",
      kind: "user",
    } as const;
    const project = "00000000-0000-7000-8000-000000000002";
    const insert = async (table: string, row: Record<string, unknown>) => {
      const c = new ParamCollector(db.dialect);
      const cols = Object.keys(row).map((k) => `"${k}"`);
      await db.execute(
        `INSERT INTO "${table}" (${cols.join(", ")}) VALUES (${Object.values(row)
          .map((x) => c.add(x))
          .join(", ")})`,
        c.values,
      );
    };
    const at = "2026-01-02T03:04:05.123Z";
    const stamps = { created_at: at, updated_at: at, version: 1 };

    beforeAll(async () => {
      await db.exec!(generateDDL(spec, db.dialect));
      await insert("user", { id: admin.id, ...stamps, email: "a@x.no", name: "A", role: "admin" });
      await insert("project", {
        id: project,
        ...stamps,
        created_by_id: admin.id,
        slug: "p",
        name: "P",
        is_private: false,
      });
      for (let i = 0; i < 5; i++) {
        await insert("task", {
          id: generateUuidV7(),
          ...stamps,
          created_by_id: admin.id,
          project_id: project,
          title: `Task ${i}`,
          status: "todo",
          internal_cost_cents: 3_000_000_000 + i,
        });
      }
    });

    it.each(["asc", "desc"] as const)(
      "pages over equal timestamps %s without loss",
      async (dir) => {
        const seen: string[] = [];
        let cursor: string | undefined;
        do {
          const page = await executeViewQuery<{ id: string }>(
            db,
            spec,
            "projectTasks",
            {
              params: { project_id: project },
              limit: 2,
              sort_by: [{ field: "created_at", dir }],
              cursor,
            },
            admin,
          );
          seen.push(...page.items.map((i) => i.id));
          cursor = page.page_info.next_cursor ?? undefined;
        } while (cursor && seen.length < 20);
        expect(new Set(seen).size).toBe(5);
        expect(seen).toHaveLength(5);
      },
    );

    it("returns integers above 2^31 as numbers", async () => {
      const page = await executeViewQuery<{ internal_cost_cents: number }>(
        db,
        spec,
        "adminTaskAudit",
        {},
        admin,
      );
      expect(page.items[0]!.internal_cost_cents).toBeGreaterThanOrEqual(3_000_000_000);
    });

    it("rejects a cursor from another sort order", async () => {
      const req = { params: { project_id: project }, limit: 2 };
      const first = await executeViewQuery(
        db,
        spec,
        "projectTasks",
        { ...req, sort_by: [{ field: "created_at", dir: "asc" }] },
        admin,
      );
      const cursor = first.page_info.next_cursor!;
      await expect(
        executeViewQuery(db, spec, "projectTasks", { ...req, cursor }, admin),
      ).rejects.toThrow("Invalid pagination cursor.");
      await expect(
        executeViewQuery(db, spec, "projectTasks", { ...req, cursor: "bm9wZQ" }, admin),
      ).rejects.toThrow("Invalid pagination cursor.");
    });

    it("purges expired idempotency records and delivered events only", async () => {
      for (const [key, expires] of [
        ["old1", "2020-05-01T00:00:00.000Z"],
        ["old2", "2020-05-01T00:00:00.000Z"],
        ["old3", "2020-05-31T23:59:59.000Z"],
        ["live", "2100-01-01T00:00:00.000Z"],
      ]) {
        await insert("_srv_idempotency", {
          actor_id: "a",
          command: "c",
          idem_key: key,
          request_hash: "h",
          status: "completed",
          created_at: at,
          expires_at: expires,
        });
      }
      for (const n of [1, 2]) {
        await insert("_srv_outbox", {
          id: generateUuidV7(),
          event_name: "E",
          payload_json: JSON.stringify({ n }),
          command: "c",
          created_at: at,
        });
      }
      const delivered: unknown[] = [];
      await expect(
        relayOutbox(db, async (e) => {
          if (delivered.length === 1) throw new Error("receiver down");
          delivered.push(e.payload);
        }),
      ).rejects.toThrow("receiver down");
      expect(delivered).toEqual([{ n: 1 }]);
      const later = new Date(Date.now() + 1000);
      expect(
        await purgeSystemTables(db, { now: later, outboxRetentionMs: 0, batchSize: 2 }),
      ).toEqual({
        idempotency: 3,
        outbox: 1,
      });
      expect(await relayOutbox(db, async (e) => void delivered.push(e.payload))).toBe(1);
      expect(delivered).toEqual([{ n: 1 }, { n: 2 }]);
      expect(await relayOutbox(db, async () => {})).toBe(0);
    });
  });

  it("isolates concurrent transactions and rolls back on error", async () => {
    await db.exec!(`CREATE TABLE "acc" ("id" INTEGER PRIMARY KEY, "n" INTEGER);`);
    await db.execute(`INSERT INTO "acc" VALUES (1, 0)`);
    const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
    const lock = db.dialect === "postgres" ? " FOR UPDATE" : "";
    const add = () =>
      db.transaction(async (tx) => {
        const [row] = await tx.query<{ n: number }>(`SELECT "n" FROM "acc" WHERE "id" = 1${lock}`);
        await pause();
        await tx.execute(`UPDATE "acc" SET "n" = ${row!.n + 1} WHERE "id" = 1`);
      });
    const failing = db.transaction(async (tx) => {
      await tx.execute(`UPDATE "acc" SET "n" = 100 WHERE "id" = 1`);
      await pause();
      throw new Error("boom");
    });
    const outside = pause().then(() => db.query<{ n: number }>(`SELECT "n" FROM "acc"`));
    await expect(
      Promise.all([failing.catch((e: Error) => e.message), add(), add(), add()]),
    ).resolves.toEqual(["boom", undefined, undefined, undefined]);
    expect((await outside)[0]!.n).toBeLessThanOrEqual(3);
    expect((await db.query<{ n: number }>(`SELECT "n" FROM "acc"`))[0]!.n).toBe(3);
  });
});

describe("generateUuidV7", () => {
  it("is strictly increasing within one process", () => {
    const ids = Array.from({ length: 20_000 }, generateUuidV7);
    expect(ids.every((id, i) => i === 0 || id > ids[i - 1]!)).toBe(true);
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("generateDDL", () => {
  it("keeps service metadata inside the header comment", async () => {
    const spec = structuredClone(load("taskhub")) as unknown as { service: { name: string } };
    spec.service.name = "TaskHub\nCREATE TABLE pwned (x TEXT);\n--";
    for (const dialect of ["sqlite", "postgres"] as const) {
      const lines = generateDDL(spec as unknown as SrvSpec, dialect).split("\n");
      expect(lines.filter((l) => l.includes("pwned")).every((l) => l.startsWith("--"))).toBe(true);
    }
  });
});

const POLICY_FIELDS = {
  s: ["", "a", "B", "Å", "æ", "a%", "\uffff", "😀"],
  n: [0, 1, 9, 10, -1],
  r: [0, 0.5, 1e21, -2.5],
  b: [true, false],
  t: ["2026-01-01T00:00:00.000Z", "2025-01-01T00:00:00.000Z"],
} as const;
type PolicyField = keyof typeof POLICY_FIELDS;

/** Deterministic pseudo-random numbers (mulberry32), so a failure can be repeated. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe.each(dialects)("expression semantics on $name", ({ open }) => {
  const entity = {
    table: "thing",
    fields: {
      id: { type: "string", primary: true },
      s: { type: "string", nullable: true },
      n: { type: "int", nullable: true },
      r: { type: "float", nullable: true },
      b: { type: "bool", nullable: true },
      t: { type: "timestamp", nullable: true },
    },
    visibility: { row: { permit: [{ lit: true }], forbid: [] } },
  };
  const base = load("taskhub");
  const spec = { ...base, choice_sets: {}, entities: { Thing: entity } } as unknown as SrvSpec;
  const thing = spec.entities.Thing!;
  const names = Object.keys(POLICY_FIELDS) as PolicyField[];
  const rnd = random(20261229);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
  const values = () =>
    Object.fromEntries(
      names.map((k) => [k, rnd() < 0.25 ? null : pick<unknown>(POLICY_FIELDS[k])]),
    );

  const expression = (depth: number, roots: string[]): ExprIR => {
    if (depth > 0 && rnd() < 0.5) {
      const op = pick(["and", "or", "not"] as const);
      if (op === "not") return { op, arg: expression(depth - 1, roots) };
      return { op, args: [expression(depth - 1, roots), expression(depth - 1, roots)] };
    }
    const k = pick(names);
    const operand = (): ExprIR =>
      rnd() < 0.4
        ? { lit: pick<string | number | boolean>(POLICY_FIELDS[k]) }
        : { var: `${pick(roots)}.${k}` };
    if (rnd() < 0.1) return { op: "is_null", arg: { var: `${pick(roots)}.${k}` } };
    const ordering = ["lt", "lte", "gt", "gte"] as const;
    const op = pick([
      "eq",
      "neq",
      ...(k === "b" ? [] : ordering),
      ...(k === "s" ? (["contains", "starts_with"] as const) : []),
    ] as const);
    return { op, left: operand(), right: operand() };
  };

  const rows = Array.from(
    { length: 40 },
    (_, i): Record<string, unknown> => ({
      id: `r${String(i).padStart(2, "0")}`,
      ...values(),
    }),
  );
  const setup = async (invariants?: Record<string, ExprIR>) => {
    const db = await open();
    const doc = { ...spec, entities: { Thing: { ...thing, invariants } } } as SrvSpec;
    await db.exec!(generateDDL(doc, db.dialect));
    return db;
  };
  const insert = (db: DbAdapter, row: Record<string, unknown>) => {
    const p = new ParamCollector(db.dialect);
    const cols = Object.keys(row);
    const sql = `INSERT INTO "thing" (${cols.map((c) => `"${c}"`).join()}) VALUES (${cols.map((c) => p.add(row[c])).join()})`;
    return db.execute(sql, p.values);
  };

  it("gives a policy the same answer in SQL as in memory", async () => {
    const db = await setup();
    for (const row of rows) await insert(db, row);
    const actor = { id: null, role: "member", kind: "user" as const };
    for (let i = 0; i < 400; i++) {
      const policy = {
        permit: [expression(2, ["target", "input"])],
        forbid: rnd() < 0.4 ? [expression(1, ["target", "input"])] : [],
      };
      const input = values();
      const inMemory = rows.filter((row) =>
        evaluatePolicyInMemory(policy, { actor, input, target: { name: "thing", row } }),
      );
      const collector = new ParamCollector(db.dialect);
      const sql = compilePolicy(policy, {
        spec,
        actor,
        input,
        baseEntity: thing,
        baseAlias: "_t",
        target: { name: "thing", entity: thing, alias: "_t" },
        collector,
        hopCounter: { value: 0 },
      });
      const inSql = await db.query(
        `SELECT id FROM "thing" "_t" WHERE ${sql} ORDER BY id`,
        collector.values,
      );
      expect(
        inSql.map((r) => r.id),
        JSON.stringify({ policy, input }),
      ).toEqual(inMemory.map((r) => r.id));
    }
    await db.close();
  });

  it("decides request.now the same way in SQL and in memory", async () => {
    const db = await setup();
    const now = "2026-03-01T12:00:00.000Z";
    const times = [null, "2026-03-01T11:59:59.999Z", now, "2026-03-01T12:00:00.001Z"];
    for (const [i, t] of times.entries()) await insert(db, { id: String(i), t });
    const permit: ExprIR[] = [{ op: "gt", left: { var: "row.t" }, right: { var: "request.now" } }];
    const policy = { permit, forbid: [] };
    const actor = { id: null, role: "member", kind: "user" as const };
    const doc = {
      ...spec,
      entities: { Thing: { ...thing, visibility: { row: policy } } },
      views: { things: { from: "Thing", access: policy, clients: [], fields: ["id"] } },
    } as SrvSpec;
    const { items } = await executeViewQuery(db, doc, "things", { now }, actor);
    expect(items).toEqual([{ id: "3" }]);
    expect(times.map((t) => evaluatePolicyInMemory(policy, { actor, now, row: { t } }))).toEqual([
      false,
      false,
      false,
      true,
    ]);
    // Without a clock the answer is an error, never a silent "no" that a forbid would turn around.
    expect(() => evaluatePolicyInMemory(policy, { actor, row: { t: now } })).toThrow(/no time/);
    await db.close();
  });

  it.each<[string, ExprIR, unknown, unknown]>([
    ["string order", { op: "lt", left: { var: "row.s" }, right: { lit: "a" } }, "B", "b"],
    ["contains", { op: "contains", left: { var: "row.s" }, right: { lit: "æ_" } }, "SÆ_R", "sæxr"],
    ["prefix", { op: "starts_with", left: { var: "row.s" }, right: { lit: "Å" } }, "åse", "aÅ"],
    ["column needle", { op: "contains", left: { lit: "x%y" }, right: { var: "row.s" } }, "%Y", "_"],
  ])("enforces the invariant: %s", async (_name, expr, good, bad) => {
    const db = await setup({ rule: expr });
    await insert(db, { id: "1", s: good });
    await expect(insert(db, { id: "2", s: bad })).rejects.toThrow(/chk_thing_rule/);
    await db.close();
  });
});
