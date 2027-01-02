// What every part of the runtime shares: the document, the database, and how rows are stored.
import type { DatabaseSync } from "node:sqlite";
import { entityFields, parseValue } from "vard-format";
import { type Migrations, NO_MIGRATIONS } from "./changes.ts";
import { brokenRules, type Caller } from "./conditions.ts";
import { type LogEntry, outsideRequest, requestContext } from "./log.ts";
import { generationOf, migrateDatabase, migratedText } from "./migrate.ts";
import { databaseFile, fromDb, q, toDb } from "./schema.ts";
import { type Doc, type FieldDef, onlyOwn, Problem, shown, uuidv7 } from "./util.ts";

export type { LogEntry } from "./log.ts";

export interface StoredEvent {
  seq: number;
  name: string;
  payload: Record<string, any>;
  created_at: string;
}

export interface FileInfo {
  id: string;
  filename: string;
  content_type: string;
  size: number;
}

export interface RuntimeOptions {
  doc: Doc;
  db: DatabaseSync;
  handlers: Record<string, (ctx: any) => unknown>;
  ports?: Record<string, Record<string, (input: any) => unknown>>;
  log?: (entry: LogEntry) => void;
  /** Called after the transaction, at least once per event. Throw to get the event again. */
  onEvent?: (event: StoredEvent) => void | Promise<void>;
  /**
   * How many milliseconds `onEvent` may take for one event. One that takes longer is logged as
   * `event_delivery_failed` and sent again later, so that a service that never answers does not
   * stop every event after it. Default: as long as it wants. `startServer` gives 30 s.
   */
  eventTimeout?: number;
  /**
   * The time of a request, as a timestamp with a time zone: `2027-03-01T09:00:00.000Z`. Default:
   * the clock. What it gives is checked, and stored in UTC with milliseconds.
   */
  now?: () => string;
  /** What is in migrations/ of the app. `readMigrations` reads it. */
  migrations?: Migrations;
}

type Row = Record<string, any>;
type Params = Record<string, any>;

export interface Runtime extends RuntimeOptions {
  ports: Record<string, Record<string, (input: any) => unknown>>;
  log: (entry: LogEntry) => void;
  now: () => string;
  all(sql: string, params?: Params): Row[];
  get(sql: string, params?: Params): Row | undefined;
  run(sql: string, params?: Params): void;
  /** Runs one request at a time, so that nobody reads what a running command has not saved. */
  exclusive<T>(work: () => T | Promise<T>): Promise<T>;
  /**
   * Runs the work in one transaction, which is rolled back when it throws: `write` holds the
   * lock from the start, and `read` sees the database as it was when it started. Only inside
   * `exclusive`. When somebody has changed the tables since the server started, nothing is run.
   */
  transaction<T>(kind: "read" | "write", work: () => T | Promise<T>): Promise<T>;
  /** Whether the tables are still those that the server started on. */
  databaseFits(): boolean;
  files: {
    describe(id: string | null): Omit<FileInfo, "id"> | null;
    info(id: string | null): FileInfo | null;
  };
  options: { get(id: string): Row | undefined };
  /** Sends the events that wait, in order. Done when they are sent, or when one of them failed. */
  deliverEvents(): Promise<void>;
  /** The delivery that runs now, or one that is done. It starts none. */
  delivery(): Promise<void>;
  /** No more events are sent from here. Done when the one that is being sent is. */
  endDelivery(): Promise<void>;
  /** The name of the event that is given to `onEvent` now, or null. */
  sending(): string | null;
}

/** How many calls of `onEvent` may be left without an answer, before no more are made. */
const MOST_HUNG = 5;

/** Only the values that the SQL names, since SQLite rejects the ones it does not know. */
function used(sql: string, params: Params): Params {
  const out: Params = {};
  for (const [, name] of sql.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g)) out[name!] = params[name!];
  return out;
}

export function createRuntime(options: RuntimeOptions): Runtime {
  const { db, doc } = options;
  const started = migrateDatabase(db, doc, { migrations: options.migrations ?? NO_MIGRATIONS });
  // A port that is missing is found now, and not by the first caller of a command that uses it.
  for (const [port, def] of Object.entries<any>(doc.ports ?? {})) {
    for (const method of Object.keys(def.methods ?? {})) {
      if (typeof options.ports?.[port]?.[method] !== "function") {
        throw new Error(
          `The port ${port}.${method} is not set up. Give it to createApp: ports: { ${port}: { ${method}(input) { ... } } }.`,
        );
      }
    }
  }
  if (process.env.NODE_ENV === "production" && databaseFile(db)) {
    db.prepare(`INSERT OR IGNORE INTO "_vard_meta" VALUES ('production_since', ?)`).run(
      new Date().toISOString(),
    );
  }
  const log =
    options.log ??
    ((entry: LogEntry) => {
      if (entry.level === "error") console.error(`[vard] ${entry.event}`, entry);
      else if (entry.event === "database_migrated") console.log(entry.reason);
    });
  const clock = options.now ?? (() => new Date().toISOString());
  let queue: Promise<unknown> = Promise.resolve();
  let delivery: Promise<void> | null = null;
  let ended = false;
  let deliverAgain = false;
  let sending: string | null = null;
  let hung = 0;
  let hungSaid = Number.NEGATIVE_INFINITY;
  let changeSaid = false;
  const rt: Runtime = {
    ...options,
    ports: options.ports ?? {},
    log(entry) {
      const request = requestContext()?.id;
      log(request === undefined ? entry : { ...entry, request });
    },
    // Times are compared as texts, so a clock that gives another form would answer wrong.
    now: () => {
      const given = clock();
      const time = parseValue({ type: "timestamp" }, given);
      if (!time.ok) {
        throw new Error(
          `The clock "now" gave ${shown(given)}. It must give a time with a zone, such as "2027-03-01T09:00:00.000Z".`,
        );
      }
      return time.value as string;
    },
    all: (sql, params = {}) => db.prepare(sql).all(used(sql, params)) as Row[],
    get: (sql, params = {}) => db.prepare(sql).get(used(sql, params)) as Row | undefined,
    run: (sql, params = {}) => void db.prepare(sql).run(used(sql, params)),
    exclusive(work) {
      const result = queue.then(work);
      queue = result.catch(() => {});
      return result;
    },
    async transaction(kind, work) {
      db.exec(kind === "write" ? "BEGIN IMMEDIATE" : "BEGIN");
      try {
        // Compared inside the transaction, so that nothing can come between this and the work.
        if (!rt.databaseFits()) throw databaseChanged();
        const result = work();
        const done = result instanceof Promise ? await result : result;
        db.exec("COMMIT");
        return done;
      } catch (err) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw err;
      }
    },
    databaseFits: () => generationOf(db) === started.generation,
    files: {
      info(id) {
        if (id === null) return null;
        const sql = `SELECT "id", "filename", "content_type", "size" FROM "_vard_files" WHERE "id" = :id`;
        return (rt.get(sql, { id }) as FileInfo | undefined) ?? null;
      },
      describe(id) {
        const info = rt.files.info(id);
        return (
          info && { filename: info.filename, content_type: info.content_type, size: info.size }
        );
      },
    },
    options: {
      get(id) {
        const option = rt.get(`SELECT * FROM "_vard_options" WHERE "id" = :id`, { id });
        return option && { ...option, set: option.set_name, active: Boolean(option.active) };
      },
    },
    deliverEvents() {
      if (!rt.onEvent || ended) return Promise.resolve();
      // One that is stored while the last one is sent is not left behind.
      deliverAgain = true;
      // An event is nobody's request, also when one happened to start this.
      delivery ??= outsideRequest(deliver).finally(() => {
        delivery = null;
      });
      return delivery;
    },
    delivery: () => delivery ?? Promise.resolve(),
    endDelivery() {
      ended = true;
      return delivery ?? Promise.resolve();
    },
    sending: () => sending,
  };
  // A command may be waiting for a port with its transaction open on this connection.
  // The mark must not become a part of it, and be lost when that command fails.
  const delivered = (seq: number) =>
    rt.exclusive(() =>
      rt.transaction("write", () =>
        rt.run(
          `UPDATE "_vard_events" SET "delivered_at" = :at WHERE "seq" = :seq AND "delivered_at" IS NULL`,
          { at: new Date().toISOString(), seq },
        ),
      ),
    );
  /** Gives one event to `onEvent`, and throws when it has not ended in time. */
  async function send(event: StoredEvent): Promise<void> {
    const limit = options.eventTimeout;
    const work = (async () => rt.onEvent?.(event))();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((done) => {
      if (limit !== undefined) timer = setTimeout(() => done("late"), limit);
    });
    sending = event.name;
    try {
      if ((await Promise.race([work, late])) !== "late") return;
    } finally {
      clearTimeout(timer);
      sending = null;
    }
    // It may still end. When it does it was only slow, and the event is not sent once more.
    hung += 1;
    void work
      .finally(() => {
        hung -= 1;
      })
      .then(async () => {
        if (!rt.db.isOpen) return;
        await delivered(event.seq);
        void rt.deliverEvents();
      })
      .catch((error) => {
        if (rt.db.isOpen) rt.log({ level: "error", event: "event_delivery_failed", error });
      });
    throw new Error(
      `onEvent did not end in ${limit! / 1000} seconds for ${event.name}, number ${event.seq}. It is sent again later, and those after it wait. Give what onEvent calls a limit of its own, such as: fetch(url, { signal: AbortSignal.timeout(10_000) })`,
    );
  }
  async function deliver(): Promise<void> {
    const sql = `SELECT * FROM "_vard_events" WHERE "delivered_at" IS NULL ORDER BY "seq" LIMIT 1`;
    const next = () =>
      ended ? undefined : rt.exclusive(() => rt.transaction("read", () => rt.get(sql)));
    try {
      while (deliverAgain) {
        deliverAgain = false;
        for (let e = await next(); e; e = await next()) {
          // Each call that hangs can hold a connection, and the server needs some itself.
          if (hung >= MOST_HUNG) {
            if (performance.now() - hungSaid < 55_000) return;
            hungSaid = performance.now();
            const reason = `${hung} calls of onEvent have not ended, so no event is sent until one of them does, or the server is started again. Give what onEvent calls a limit of its own.`;
            rt.log({ level: "error", event: "event_delivery_failed", reason });
            return;
          }
          const { seq, name, created_at } = e as Row;
          await send({ seq, name, payload: JSON.parse(e.payload), created_at });
          await delivered(seq);
        }
      }
    } catch (error) {
      const known = error instanceof Problem && error.code === "DatabaseChanged";
      if (!known) rt.log({ level: "error", event: "event_delivery_failed", error });
    }
  }
  function databaseChanged(): Problem {
    if (!changeSaid) {
      changeSaid = true;
      rt.log({
        level: "error",
        event: "database_changed",
        reason:
          "The tables were changed while this server was running, so it answers nothing more. Start it again.",
      });
    }
    return new Problem(503, "DatabaseChanged", "The service is being changed. Try again soon.");
  }
  if (databaseFile(db) && (started.kind === "changed" || started.kind === "adopted")) {
    rt.log({
      level: "info",
      event: "database_migrated",
      reason: migratedText(databaseFile(db), started),
    });
  }
  return rt;
}

// --- Stored rows --------------------------------------------------------------------------------

/** A stored row as a handler sees it: every field, and a file as its description. */
export function presentRow(rt: Runtime, entity: string, raw: Row): Row {
  const out: Row = {};
  for (const [name, def] of Object.entries<any>(entityFields(rt.doc, entity))) {
    out[name] = def.type === "file" ? rt.files.info(raw[name]) : fromDb(def, raw[name]);
  }
  return out;
}

export const loadRow = (rt: Runtime, entity: string, id: string): Row | undefined =>
  rt.get(`SELECT * FROM ${q(entity)} WHERE "id" = :id`, { id });

const acceptable = (rule: any, type: string) =>
  rule.accept.includes("*/*") || rule.accept.includes(type);

/** The limits on a field hold for everything that is stored, not only for input. */
function storable(rt: Runtime, name: string, def: FieldDef, value: any, current: unknown): any {
  if (def.type === "file" && value !== null && value !== undefined) {
    const id = typeof value === "object" ? value.id : value;
    if (id === current) return id;
    const file =
      typeof id === "string"
        ? rt.get(`SELECT * FROM "_vard_files" WHERE "id" = :id AND "attached" = 0`, { id })
        : undefined;
    if (!file || !acceptable(def.file, file.content_type) || file.size > def.file.max_bytes) {
      const why = !file
        ? "there is no such file that is not already in use"
        : file.size > def.file.max_bytes
          ? `it is ${file.size} bytes, and at most ${def.file.max_bytes} are taken`
          : `it is ${file.content_type}, and the field takes ${def.file.accept.join(", ")}`;
      throw new Problem(422, "ConstraintViolation", `${name} does not accept this file: ${why}.`);
    }
    rt.run(`UPDATE "_vard_files" SET "attached" = 1 WHERE "id" = :id`, { id });
    return id;
  }
  const parsed = parseValue(def, value ?? null, rt.doc.types);
  if (!parsed.ok) throw new Problem(422, "ConstraintViolation", `${name}: ${parsed.message}`);
  return toDb(def, parsed.value);
}

function write(rt: Runtime, sql: string, params: Params): void {
  try {
    rt.run(sql, params);
  } catch (err: any) {
    throw storageProblem(err) ?? err;
  }
}

/** What SQLite refused, as the answer the standard asks for. */
export function storageProblem(err: any): Problem | null {
  switch (err?.errcode) {
    case 2067: // SQLITE_CONSTRAINT_UNIQUE
    case 1555: {
      // SQLITE_CONSTRAINT_PRIMARYKEY. SQLite names the columns: "... failed: User.email".
      const columns = /failed: (.+)$/.exec(String(err.message))?.[1] ?? "";
      const fields = columns.split(", ").map((column) => column.split(".").pop());
      const named = columns ? `${fields.join(", ")}: ` : "";
      const text =
        fields.length > 1
          ? "These values together must be unique, and are already in use."
          : "A value that must be unique is already in use.";
      return new Problem(409, "UniqueConflict", named + text);
    }
    case 787: // SQLITE_CONSTRAINT_FOREIGNKEY
      return new Problem(
        422,
        "ReferenceViolation",
        "A reference points to nothing, or to a row that is still in use.",
      );
    case 1299: // SQLITE_CONSTRAINT_NOTNULL
      return new Problem(422, "ConstraintViolation", "A value is missing.");
    default:
      return null;
  }
}

function checkInvariants(rt: Runtime, entity: string, id: string): void {
  const { rules, binder } = brokenRules(rt.doc, entity);
  if (rules.length === 0) return;
  const columns = rules.map(({ name, sql }) => `${sql} AS ${q(name)}`);
  const sql = `SELECT ${columns.join(", ")} FROM ${q(entity)} AS t0 WHERE t0."id" = ${binder.bind(id)}`;
  const row = rt.get(sql, binder.params) ?? {};
  for (const { name } of rules) {
    if (row[name]) throw new Problem(422, "InvariantViolation", `The rule ${name} does not hold.`);
  }
}

export function insertRow(rt: Runtime, caller: Caller, entity: string, given: Row): Row {
  const fields = entityFields(rt.doc, entity) as Record<string, FieldDef>;
  const values = onlyOwn(given);
  const at = caller.now;
  const row: Row = onlyOwn({ id: uuidv7(), created_at: at, updated_at: at, version: 1 });
  for (const [name, def] of Object.entries(fields)) {
    if (name in row) continue;
    if (name === "created_by_id") row[name] = caller.actor.id;
    else
      row[name] = storable(
        rt,
        name,
        def,
        values[name] === undefined ? def.default : values[name],
        null,
      );
  }
  const names = Object.keys(row);
  try {
    write(
      rt,
      `INSERT INTO ${q(entity)} (${names.map(q).join(", ")}) VALUES (${names.map((_, i) => `:v${i}`).join(", ")})`,
      Object.fromEntries(names.map((n, i) => [`v${i}`, row[n]])),
    );
  } catch (err) {
    // The most common reason is hard to guess: the caller is signed in, but is not a stored User.
    const creator = row.created_by_id;
    if (
      err instanceof Problem &&
      err.code === "ReferenceViolation" &&
      typeof creator === "string" &&
      !rt.get(`SELECT 1 AS "found" FROM "User" WHERE "id" = :id`, { id: creator })
    ) {
      rt.log({
        level: "error",
        event: "unknown_actor",
        operation: `create ${entity}`,
        reason: `The caller, with the id ${shown(creator)}, is not a row in User, so created_by_id cannot be stored. authenticate must return the id of a stored User.`,
      });
      throw new Problem(422, "ReferenceViolation", "The caller is not a stored user.");
    }
    throw namedReference(rt, fields, row, err);
  }
  checkInvariants(rt, entity, row.id);
  return presentRow(rt, entity, loadRow(rt, entity, row.id)!);
}

/**
 * SQLite does not say which reference pointed at nothing. The field is found here, so that the
 * answer names it, as the answer for a value that is not unique does.
 */
function namedReference(
  rt: Runtime,
  fields: Record<string, FieldDef>,
  values: Row,
  err: unknown,
): unknown {
  if (!(err instanceof Problem) || err.code !== "ReferenceViolation") return err;
  for (const [name, def] of Object.entries(fields)) {
    const id = values[name];
    const table = def.references ?? (def.choice_set ? "_vard_options" : undefined);
    if (!table || typeof id !== "string") continue;
    if (!rt.get(`SELECT 1 AS "found" FROM ${q(table)} WHERE "id" = :id`, { id })) {
      return new Problem(422, "ReferenceViolation", `${name}: points to nothing.`);
    }
  }
  return err;
}

export function updateRow(rt: Runtime, now: string, entity: string, id: string, patch: Row): Row {
  const fields = entityFields(rt.doc, entity) as Record<string, FieldDef>;
  const current = loadRow(rt, entity, id);
  if (!current) throw new Error(`There is no ${entity} ${id} to update.`);
  const params: Params = { id, now };
  const sets = [`"updated_at" = :now`, `"version" = "version" + 1`];
  const replaced: string[] = [];
  Object.entries(patch).forEach(([name, value], i) => {
    if (value === undefined) return;
    const def = fields[name]!;
    params[`v${i}`] = storable(rt, name, def, value, current[name]);
    sets.push(`${q(name)} = :v${i}`);
    if (def.type === "file" && current[name] !== null && current[name] !== params[`v${i}`]) {
      replaced.push(current[name]);
    }
  });
  try {
    write(rt, `UPDATE ${q(entity)} SET ${sets.join(", ")} WHERE "id" = :id`, params);
  } catch (err) {
    throw namedReference(rt, fields, patch, err);
  }
  // A file that is no longer on a row must not be possible to download.
  for (const file of replaced) rt.run(`DELETE FROM "_vard_files" WHERE "id" = :file`, { file });
  checkInvariants(rt, entity, id);
  return presentRow(rt, entity, loadRow(rt, entity, id)!);
}

/** Deletes a row, and does what `on_delete` says for every field that refers to it. */
export function removeRow(rt: Runtime, now: string, entity: string, id: string): void {
  // A cascade may delete rows that refer to each other, so references are checked at the end.
  rt.db.exec("PRAGMA defer_foreign_keys = ON;");
  const seen = new Set<string>();
  // Rows that lost a reference. Each is one change, however many of its fields became null.
  const emptied = new Map<string, { entity: string; id: string }>();
  const remove = (name: string, rowId: string) => {
    const key = `${name}:${rowId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const row = loadRow(rt, name, rowId);
    if (!row) return;
    for (const other of Object.keys(rt.doc.entities)) {
      for (const [field, def] of Object.entries<any>(entityFields(rt.doc, other))) {
        if (def.references !== name) continue;
        const sql = `SELECT "id" FROM ${q(other)} WHERE ${q(field)} = :id`;
        for (const referrer of rt.all(sql, { id: rowId })) {
          const referrerKey = `${other}:${referrer.id}`;
          if (seen.has(referrerKey)) continue;
          if (def.on_delete === "cascade") remove(other, referrer.id);
          else if (def.on_delete === "set_null") {
            // This counts as a change of that row: one change, the first time.
            const first = !emptied.has(referrerKey);
            emptied.set(referrerKey, { entity: other, id: referrer.id });
            const change = first ? `, "updated_at" = :now, "version" = "version" + 1` : "";
            write(rt, `UPDATE ${q(other)} SET ${q(field)} = NULL${change} WHERE "id" = :id`, {
              now,
              id: referrer.id,
            });
          } else {
            throw new Problem(422, "ReferenceViolation", `${other} still refers to this.`);
          }
        }
      }
    }
    rt.run(`DELETE FROM ${q(name)} WHERE "id" = :id`, { id: rowId });
    for (const [field, def] of Object.entries<any>(entityFields(rt.doc, name))) {
      if (def.type !== "file" || row[field] === null) continue;
      rt.run(`DELETE FROM "_vard_files" WHERE "id" = :file`, { file: row[field] });
    }
  };
  remove(entity, id);
  // The invariants must hold for the row as it ends, and a cascade may have deleted it since.
  for (const [key, row] of emptied) {
    if (!seen.has(key)) checkInvariants(rt, row.entity, row.id);
  }
}
