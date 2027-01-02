// What every part of the runtime shares: the document, the database, and how rows are stored.
import { AsyncLocalStorage } from "node:async_hooks";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { entityFields, parseValue } from "vard-format";
import { type Migrations, NO_MIGRATIONS } from "./changes.ts";
import { brokenRules, type Caller } from "./conditions.ts";
import { dates } from "./dates.ts";
import { type LogEntry, outsideRequest, requestContext } from "./log.ts";
import {
  explain,
  GONE_OR_IN_USE,
  IN_USE,
  LIMITS_BROKEN,
  POINTS_NOWHERE,
  POINTS_NOWHERE_FIELD,
  RULE_BROKEN,
  TAKEN,
  TAKEN_FIELD,
} from "./messages.ts";
import { generationOf, migrateDatabase, migratedText } from "./migrate.ts";
import { busyTimeout, databaseFile, fromDb, isBusy, productionSince, q, toDb } from "./schema.ts";
import {
  type Doc,
  defaultOf,
  type FieldDef,
  type FieldError,
  fieldError,
  own,
  ownMethod,
  Problem,
  RowProblem,
  shown,
  UNKNOWN_TYPE,
  uuidv7,
} from "./util.ts";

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
  /** What the commands call outside. A method gets its input, and a reader of the files in it. */
  ports?: Record<string, Record<string, (input: any, files: any) => unknown>>;
  log?: (entry: LogEntry) => void;
  /**
   * Called after the transaction, at least once per event, and with one event at a time. Throw to
   * get the event again: after a second, and then after longer and longer, up to five minutes. A
   * command that ends in between is also a reason to try.
   */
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
  /**
   * How long a handler may take, with the ports it waits for, in milliseconds. The service does
   * one thing at a time, so everyone waits meanwhile. After this the command is rolled back and
   * answered as an InternalError. Default: 30000. `Infinity` turns it off.
   */
  handlerTimeoutMs?: number;
  /** What is in migrations/ of the app. `readMigrations` reads it. */
  migrations?: Migrations;
}

/** How long to wait, in milliseconds, before an event that failed is delivered again. */
const FIRST_WAIT = 1000;
const LONGEST_WAIT = 300_000;

type Row = Record<string, any>;
type Params = Record<string, any>;

export interface Runtime extends RuntimeOptions {
  ports: Record<string, Record<string, (input: any, files: any) => unknown>>;
  log: (entry: LogEntry) => void;
  now: () => string;
  handlerTimeoutMs: number;
  all(sql: string, params?: Params): Row[];
  get(sql: string, params?: Params): Row | undefined;
  run(sql: string, params?: Params): void;
  /** Runs one request at a time, so that nobody reads what a running command has not saved. */
  exclusive<T>(work: () => T | Promise<T>): Promise<T>;
  /**
   * Does work inside `exclusive` that begins with a write, and tries it again while another process
   * is writing. The wait is as long as a handler may take there, and does not stop this process.
   * Nothing may be stored before the write that has to wait: the work is done from its start again.
   */
  whenFree<T>(work: () => T, waitMs?: number): Promise<T>;
  /**
   * Runs the work in one transaction, which is rolled back when it throws: `write` holds the
   * lock from the start, and `read` sees the database as it was when it started. Only inside
   * `exclusive`. When somebody has changed the tables since the server started, nothing is run.
   * `waitMs` is for the lock, as in `whenFree`.
   */
  transaction<T>(kind: "read" | "write", work: () => T | Promise<T>, waitMs?: number): Promise<T>;
  /**
   * For how many milliseconds nothing could be written, since another process has the lock. 0 when
   * something can. It is known from the first write that had to wait, and is then looked at again.
   */
  lockedFor(): number;
  /** Whether the tables are still those that the server started on. */
  databaseFits(): boolean;
  /** Throws inside the work of `exclusive`, where waiting for more of it would never end. */
  refuseInside(): void;
  files: {
    describe(id: string | null): Omit<FileInfo, "id"> | null;
    info(id: string | null): FileInfo | null;
  };
  options: { get(id: string): Row | undefined };
  /**
   * Delivers what is waiting, in order. Done when it is delivered, or when one of them failed: that
   * one is tried again later by itself. Inside `exclusive` it must not be waited for.
   */
  deliverEvents(): Promise<void>;
  /**
   * Adds work that goes on by itself, such as jobs at their times. `end` starts no more of it, and
   * is done when what runs is.
   */
  addWork(end: () => Promise<void>): void;
  /**
   * Nothing more is begun by the service itself: no event is delivered and no job is run. Done
   * when what runs is. For the one who stops a server.
   */
  endWork(): Promise<void>;
  /** The delivery that runs now, or one that is done. It starts none. */
  delivery(): Promise<void>;
  /** The name of the event that is given to `onEvent` now, or null. */
  sending(): string | null;
}

/** What is asked of a service whose tables are another version's now. */
export const isChanged = (err: unknown): boolean =>
  err instanceof Problem && err.code === "DatabaseChanged";

/** How much longer than one handler a write waits, in milliseconds: others may be before it. */
const EXTRA_WAIT = 10_000;
const BETWEEN_TRIES = 5;
/** A lock that nobody has met for this long, in milliseconds, is not the one that is met now. */
const SAME_LOCK = 120_000;

/** How many statements are kept ready. The SQL of an operation is the same each time it runs. */
const KEPT = 500;

interface Prepared {
  statement: StatementSync;
  names: string[];
}

/** Prepares each text once, since that takes longer than running most of them. */
function preparer(db: DatabaseSync) {
  const kept = new Map<string, Prepared>();
  const prepare = (sql: string): Prepared => ({
    statement: db.prepare(sql),
    names: [...new Set([...sql.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g)].map(([, name]) => name!))],
  });
  return (sql: string): Prepared => {
    // A statement holds on to its last values, and the content of a file can be large.
    if (sql.includes(":content")) return prepare(sql);
    const found = kept.get(sql) ?? prepare(sql);
    // The one that was used last is the last to go.
    kept.delete(sql);
    kept.set(sql, found);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
    return found;
  };
}

/** How many calls of `onEvent` may be left without an answer, before no more are made. */
const MOST_HUNG = 5;

/** Only the values that the SQL names, since SQLite rejects the ones it does not know. */
const used = (names: string[], params: Params): Params =>
  Object.fromEntries(names.map((name) => [name, params[name]]));

export function createRuntime(options: RuntimeOptions): Runtime {
  const { db, doc } = options;
  // Which day it is can decide who may do what, so a zone that is not known stops the start.
  const zone = doc.service?.time_zone;
  if (zone !== undefined) {
    try {
      dates.dayOf("2027-01-01T00:00:00.000Z", zone);
    } catch {
      throw new Error(
        `This Node.js does not know the time zone ${JSON.stringify(zone)} of the service. Correct time_zone in the service, or use a Node.js that has it.`,
      );
    }
  }
  const started = migrateDatabase(db, doc, { migrations: options.migrations ?? NO_MIGRATIONS });
  const timeout = busyTimeout(db);
  const prepared = preparer(db);
  // A port that is missing is found now, and not by the first caller of a command that uses it.
  for (const [port, def] of Object.entries<any>(doc.ports ?? {})) {
    for (const method of Object.keys(def.methods ?? {})) {
      if (!ownMethod(options.ports?.[port], method)) {
        throw new Error(
          `The port ${port}.${method} is not set up. Give it to the app in src/main.ts: ports: { ${port}: { ${method}(input) { ... } } }.`,
        );
      }
    }
  }
  const handlerTimeoutMs = options.handlerTimeoutMs ?? 30_000;
  if (!(handlerTimeoutMs > 0)) {
    throw new Error("handlerTimeoutMs must be more than 0. Infinity turns the time limit off.");
  }
  // Said once, so that a later start writes nothing, and waits for nobody who does.
  if (process.env.NODE_ENV === "production" && databaseFile(db) && !productionSince(db)) {
    db.prepare(`INSERT OR IGNORE INTO "_vard_meta" VALUES ('production_since', ?)`).run(
      new Date().toISOString(),
    );
  }
  const clock = options.now ?? (() => new Date().toISOString());
  let queue: Promise<unknown> = Promise.resolve();
  /** The delivery that is going on, and whether something was stored since it looked. */
  let delivery: Promise<void> | undefined;
  let deliverAgain = false;
  const ends: (() => Promise<void>)[] = [];
  let ended: Promise<void> | undefined;
  let changeSaid = false;
  /** The next attempt, while one is planned. */
  let retry: ReturnType<typeof setTimeout> | undefined;
  let wait = FIRST_WAIT;
  /** Whether a delivery has been tried since the start. */
  let tried = false;
  // Which work of `exclusive` the running code belongs to, also after an await. It is over when
  // `running` is false: what a handler left behind may then use the service as anyone else.
  const turns = new AsyncLocalStorage<{ running: boolean } | undefined>();
  const log =
    options.log ??
    ((entry: LogEntry) => {
      if (entry.level === "error") console.error(`[vard] ${entry.event}`, entry);
      else if (entry.event === "database_migrated") console.log(entry.reason);
    });
  /** The event that `onEvent` has now, and how many calls of it have not ended in time. */
  let sending: string | null = null;
  let hung = 0;
  let hungSaid = Number.NEGATIVE_INFINITY;
  /** Since when the database is locked by another process, and when that was last met. */
  let locked: { since: number; seen: number } | null = null;
  /** Does the work, and keeps whether another process was in its way. It waits for nothing. */
  const unlessLocked = <T>(work: () => T): T => {
    // SQLite would wait by stopping the whole process.
    db.exec("PRAGMA busy_timeout = 0;");
    try {
      const result = work();
      locked = null;
      return result;
    } catch (err) {
      if (isBusy(err)) {
        const now = Date.now();
        const since = locked && now - locked.seen < SAME_LOCK ? locked.since : now;
        locked = { since, seen: now };
      }
      throw err;
    } finally {
      db.exec(`PRAGMA busy_timeout = ${timeout};`);
    }
  };
  const rt: Runtime = {
    ...options,
    ports: options.ports ?? {},
    // Nothing waits for the log, so it may use the service, also when a handler is running.
    log: (entry) => {
      const request = requestContext()?.id;
      turns.run(undefined, () => log(request === undefined ? entry : { ...entry, request }));
    },
    handlerTimeoutMs,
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
    all(sql, params = {}) {
      const { statement, names } = prepared(sql);
      return statement.all(used(names, params)) as Row[];
    },
    get(sql, params = {}) {
      const { statement, names } = prepared(sql);
      return statement.get(used(names, params)) as Row | undefined;
    },
    run(sql, params = {}) {
      const { statement, names } = prepared(sql);
      statement.run(used(names, params));
    },
    exclusive(work) {
      rt.refuseInside();
      const turn = { running: true };
      const result = queue
        .then(() => turns.run(turn, work))
        .finally(() => {
          turn.running = false;
        });
      queue = result.catch(() => {});
      return result;
    },
    async whenFree(work, waitMs = handlerTimeoutMs + EXTRA_WAIT) {
      for (const end = Date.now() + waitMs; ; ) {
        try {
          return unlessLocked(work);
        } catch (err) {
          if (!isBusy(err) || Date.now() >= end) throw err;
        }
        await new Promise((done) => setTimeout(done, BETWEEN_TRIES));
      }
    },
    async transaction(kind, work, waitMs) {
      if (kind === "read") db.exec("BEGIN");
      // IMMEDIATE takes the write lock now, so nothing can change before the end.
      else await rt.whenFree(() => db.exec("BEGIN IMMEDIATE"), waitMs);
      try {
        // Compared inside the transaction, so that nothing can come between this and the work.
        if (!rt.databaseFits()) throw databaseChanged();
        const result = work();
        const done = result instanceof Promise ? await result : result;
        db.exec("COMMIT");
        return done;
      } catch (err) {
        if (db.isOpen && db.isTransaction) db.exec("ROLLBACK");
        throw err;
      }
    },
    lockedFor() {
      // In a transaction of our own the lock is ours.
      if (!locked || db.isTransaction) return 0;
      try {
        unlessLocked(() => db.exec("BEGIN IMMEDIATE; ROLLBACK;"));
      } catch (err) {
        if (!isBusy(err)) throw err;
      }
      return locked ? locked.seen - locked.since : 0;
    },
    databaseFits: () => generationOf(db) === started.generation,
    refuseInside() {
      if (!turns.getStore()?.running) return;
      throw new Error(
        "The service was called from inside a handler, a port or other work that it is running. It does one thing at a time, so that call would wait for itself. In a handler, use ctx.tx, and give a port what it needs as input. Do the rest before the command, or after it in onEvent.",
      );
    },
    files: {
      info(id) {
        if (id === null) return null;
        const sql = `SELECT "id", "filename", "content_type", "size" FROM "_vard_files" WHERE "id" = :id`;
        const file = rt.get(sql, { id }) as FileInfo | undefined;
        // A file that was stored before a missing type got one.
        return file ? { ...file, content_type: file.content_type || UNKNOWN_TYPE } : null;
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
      if (!rt.onEvent || ended || !db.isOpen) return Promise.resolve();
      tried = true;
      // One that is stored while the last one is delivered is not left behind.
      deliverAgain = true;
      // onEvent is outside the turn and the request that started this, so it may use the service.
      delivery ??= turns.run(undefined, () => outsideRequest(deliver));
      return delivery;
    },
    addWork(end) {
      ends.push(end);
      if (ended) void end();
    },
    endWork() {
      clearTimeout(retry);
      ended ??= Promise.all([delivery, ...ends.map((end) => end())]).then(() => {});
      return ended;
    },
    delivery: () => delivery ?? Promise.resolve(),
    sending: () => sending,
  };

  // A command may be waiting for a port with its transaction open on this connection.
  // The mark must not become a part of it, and be lost when that command fails. Gives the next one.
  const delivered = (seq: number) =>
    rt.exclusive(() =>
      rt.transaction("write", () => {
        rt.run(
          `UPDATE "_vard_events" SET "delivered_at" = :at WHERE "seq" = :seq AND "delivered_at" IS NULL`,
          { at: new Date().toISOString(), seq },
        );
        return undelivered();
      }),
    );
  const wentWell = () => {
    clearTimeout(retry);
    retry = undefined;
    wait = FIRST_WAIT;
  };
  /** Gives one event to `onEvent`, and throws when it has not ended in time. */
  async function send(event: StoredEvent): Promise<void> {
    const limit = options.eventTimeout;
    const work = (async () => rt.onEvent?.(event))();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((done) => {
      if (limit !== undefined && Number.isFinite(limit)) {
        timer = setTimeout(() => done("late"), limit);
      }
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
        wentWell();
        void rt.deliverEvents();
      })
      .catch((error) => {
        if (rt.db.isOpen) rt.log({ level: "error", event: "event_delivery_failed", error });
      });
    throw new Error(
      `onEvent did not end in ${limit! / 1000} seconds for ${event.name}, number ${event.seq}. It is sent again later, and those after it wait. Give what onEvent calls a limit of its own, such as: fetch(url, { signal: AbortSignal.timeout(10_000) })`,
    );
  }

  /**
   * The oldest event that is not delivered. It is only read and marked when no command is running,
   * since the event of a running command may still be rolled back.
   */
  const undelivered = () => {
    if (ended) return undefined;
    const sql = `SELECT * FROM "_vard_events" WHERE "delivered_at" IS NULL ORDER BY "seq" LIMIT 1`;
    return rt.get(sql);
  };
  async function deliver() {
    try {
      while (deliverAgain) {
        deliverAgain = false;
        let e = await rt.exclusive(() => rt.transaction("read", undelivered));
        while (e) {
          // Each call that hangs can hold a connection, and the server needs some itself.
          if (hung >= MOST_HUNG) {
            delivery = undefined;
            if (performance.now() - hungSaid >= 55_000) {
              hungSaid = performance.now();
              const reason = `${hung} calls of onEvent have not ended, so no event is sent until one of them does, or the server is started again. Give what onEvent calls a limit of its own.`;
              rt.log({ level: "error", event: "event_delivery_failed", reason });
            }
            return tryLater();
          }
          const { seq, name, payload, created_at } = e;
          await send({ seq, name, payload: JSON.parse(payload), created_at });
          wentWell();
          e = await delivered(seq);
        }
      }
      // Said here, and not after an await: a command may store an event before that.
      delivery = undefined;
    } catch (error) {
      delivery = undefined;
      // The application has stopped, or must. The event is delivered when it starts again.
      if (!db.isOpen || isChanged(error)) return;
      rt.log({ level: "error", event: "event_delivery_failed", error });
      tryLater();
    }
  }
  function tryLater() {
    // A command that tried before the planned attempt does not move it, and the wait is not
    // longer for it: otherwise a busy second would put the next attempt minutes away.
    if (retry || ended) return;
    retry = setTimeout(() => {
      retry = undefined;
      void rt.deliverEvents();
    }, wait);
    wait = Math.min(wait * 2, LONGEST_WAIT);
    // A process that is done does not stay for this.
    retry.unref();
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
  // What an earlier run did not deliver. Not at once: onEvent may use the app that is being made.
  // When a command has come first, all that waits was tried after it, and this is not one more try.
  if (rt.onEvent) setTimeout(() => void (tried || rt.deliverEvents()), 0).unref();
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

/** Fields that broke a rule, for the developer: the caller gets only those they sent. */
const say = (entity: string, broken: FieldError[]) =>
  broken.map((e) => `${entity}.${e.field}: ${e.message}`).join(" ");

/**
 * A value on its way to a field, as it is stored. The limits on a field hold for everything that
 * is stored, not only for input: a value that breaks one is added to `broken`.
 */
function storable(
  rt: Runtime,
  name: string,
  def: FieldDef,
  value: any,
  current: unknown,
  broken: FieldError[],
): any {
  if (def.type === "file" && value !== null && value !== undefined) {
    const id = typeof value === "object" ? value.id : value;
    if (id === current) return id;
    const file =
      typeof id === "string"
        ? rt.get(
            `SELECT "content_type", "size" FROM "_vard_files" WHERE "id" = :id AND "attached" = 0`,
            { id },
          )
        : undefined;
    if (!file || !acceptable(def.file, file.content_type) || file.size > def.file.max_bytes) {
      const why = !file
        ? "there is no such file that is not already in use"
        : file.size > def.file.max_bytes
          ? `it is ${file.size} bytes, and at most ${def.file.max_bytes} are taken`
          : `it is ${file.content_type}, and the field takes ${def.file.accept.join(", ")}`;
      broken.push({ field: name, message: `Does not accept this file: ${why}.`, rule: "value" });
      return null;
    }
    rt.run(`UPDATE "_vard_files" SET "attached" = 1 WHERE "id" = :id`, { id });
    return id;
  }
  const parsed = parseValue(def, value ?? null, rt.doc.types);
  if (parsed.ok) return toDb(def, parsed.value);
  broken.push(fieldError(name, parsed, explain(def, value, parsed.message, false)));
  return null;
}

function checkLimits(entity: string, broken: FieldError[]): void {
  if (broken.length === 0) return;
  throw new RowProblem(
    422,
    "ConstraintViolation",
    LIMITS_BROKEN,
    broken,
    `${LIMITS_BROKEN} ${say(entity, broken)}`,
  );
}

/**
 * Does all of the work on a row, or none of it. A handler may catch the error and go on, and what
 * was refused must then not be stored with the rest.
 */
function whole<T>(rt: Runtime, work: () => T): T {
  rt.db.exec("SAVEPOINT vard_row");
  try {
    const result = work();
    rt.db.exec("RELEASE vard_row");
    return result;
  } catch (err) {
    // SQLite ends the transaction itself for some errors, such as a full disk.
    if (rt.db.isTransaction) rt.db.exec("ROLLBACK TO vard_row; RELEASE vard_row");
    throw err;
  }
}

/** What SQLite refused, as the answer the standard asks for. It is not known which field it was. */
export function storageProblem(err: any): Problem | null {
  // SQLite names a column, which the caller may not know. It is for the developer.
  const more = (text: string) => `${text} (${String(err.message)})`;
  switch (err?.errcode) {
    case 2067: // SQLITE_CONSTRAINT_UNIQUE
    case 1555: // SQLITE_CONSTRAINT_PRIMARYKEY
      return new RowProblem(409, "UniqueConflict", TAKEN, [], more(TAKEN));
    case 787: // SQLITE_CONSTRAINT_FOREIGNKEY
      return new RowProblem(422, "ReferenceViolation", GONE_OR_IN_USE, [], more(GONE_OR_IN_USE));
    case 1299: // SQLITE_CONSTRAINT_NOTNULL
      return new RowProblem(422, "ConstraintViolation", LIMITS_BROKEN, [], more(LIMITS_BROKEN));
    default:
      return null;
  }
}

/**
 * Stores a row, and finds every field that broke a rule when SQLite refuses it: SQLite names only
 * the first unique index, and no reference at all. `row` is the whole row as it was to be stored.
 */
function write(rt: Runtime, entity: string, sql: string, params: Params, row: Row): void {
  try {
    rt.run(sql, params);
  } catch (err: any) {
    const problem = storageProblem(err);
    if (!problem) throw err;
    if (problem.code === "UniqueConflict") {
      const broken = takenFields(rt, entity, row).map((field) => ({
        field,
        message: TAKEN_FIELD,
        rule: "unique",
      }));
      throw new RowProblem(409, problem.code, TAKEN, broken, `${TAKEN} ${say(entity, broken)}`);
    }
    if (problem.code === "ReferenceViolation") {
      const broken = looseReferences(rt, entity, row).map((field) => ({
        field,
        message: POINTS_NOWHERE_FIELD,
        rule: "reference",
      }));
      if (broken.length === 0) throw problem;
      const message = `${POINTS_NOWHERE} ${say(entity, broken)}`;
      throw new RowProblem(422, problem.code, POINTS_NOWHERE, broken, message);
    }
    throw problem;
  }
}

/** The fields of a row whose values another row has, where they must be unique. */
function takenFields(rt: Runtime, entity: string, row: Row): string[] {
  const fields = entityFields(rt.doc, entity);
  const together: string[][] = [
    ...Object.keys(fields)
      .filter((name) => fields[name]!.unique)
      .map((name) => [name]),
    ...((rt.doc.entities[entity].indexes ?? []) as any[])
      .filter((index) => index.unique)
      .map((index) => index.fields as string[]),
  ];
  const taken = together.filter((names) => {
    if (names.some((name) => row[name] === null || row[name] === undefined)) return false;
    const same = names.map((name, i) => `${q(name)} = :v${i}`).join(" AND ");
    const other = names.includes("id") ? "" : ` AND "id" <> :id`;
    const values = Object.fromEntries(names.map((name, i) => [`v${i}`, row[name]]));
    const sql = `SELECT 1 AS "found" FROM ${q(entity)} WHERE ${same}${other} LIMIT 1`;
    return rt.get(sql, { ...values, id: row.id }) !== undefined;
  });
  return [...new Set(taken.flat())];
}

/** The fields of a row that refer to something that is not there. */
function looseReferences(rt: Runtime, entity: string, row: Row): string[] {
  return Object.entries<any>(entityFields(rt.doc, entity))
    .filter(([name, def]) => {
      const table = def.references ?? (def.choice_set ? "_vard_options" : undefined);
      const id = row[name];
      // A row may refer to itself.
      if (!table || typeof id !== "string" || (table === entity && id === row.id)) return false;
      return !rt.get(`SELECT 1 AS "found" FROM ${q(table)} WHERE "id" = :id`, { id });
    })
    .map(([name]) => name);
}

function checkInvariants(rt: Runtime, entity: string, id: string): void {
  const { rules, binder } = brokenRules(rt.doc, entity);
  if (rules.length === 0) return;
  const columns = rules.map(({ name, sql }) => `${sql} AS ${q(name)}`);
  const sql = `SELECT ${columns.join(", ")} FROM ${q(entity)} AS t0 WHERE t0."id" = ${binder.bind(id)}`;
  const row = rt.get(sql, binder.params) ?? {};
  for (const { name } of rules) {
    if (!own(row, name)) continue;
    // The rule can be about a field that the caller cannot read, so only the developer gets its name.
    const reason = `The invariant ${name} of ${entity} does not hold.`;
    rt.log({ level: "info", event: "invariant_broken", operation: entity, reason });
    throw new RowProblem(422, "InvariantViolation", RULE_BROKEN, [], `${RULE_BROKEN} (${name})`);
  }
}

export const insertRow = (rt: Runtime, caller: Caller, entity: string, values: Row): Row =>
  whole(rt, () => insert(rt, caller, entity, values));

function insert(rt: Runtime, caller: Caller, entity: string, values: Row): Row {
  const fields = entityFields(rt.doc, entity) as Record<string, FieldDef>;
  const row: Row = { id: uuidv7(), created_at: caller.now, updated_at: caller.now, version: 1 };
  const broken: FieldError[] = [];
  for (const [name, def] of Object.entries(fields)) {
    if (Object.hasOwn(row, name)) continue;
    if (name === "created_by_id") row[name] = caller.actor.id;
    else {
      const start = def.array ? [] : defaultOf(rt.doc, def, caller.now);
      const given = own(values, name);
      const value = given === undefined ? start : given;
      row[name] = storable(rt, name, def, value, null, broken);
    }
  }
  checkLimits(entity, broken);
  const names = Object.keys(row);
  write(
    rt,
    entity,
    `INSERT INTO ${q(entity)} (${names.map(q).join(", ")}) VALUES (${names.map((_, i) => `:v${i}`).join(", ")})`,
    Object.fromEntries(names.map((n, i) => [`v${i}`, row[n]])),
    row,
  );
  checkInvariants(rt, entity, row.id);
  return presentRow(rt, entity, loadRow(rt, entity, row.id)!);
}

export const updateRow = (rt: Runtime, now: string, entity: string, id: string, patch: Row): Row =>
  whole(rt, () => update(rt, now, entity, id, patch));

function update(rt: Runtime, now: string, entity: string, id: string, patch: Row): Row {
  const fields = entityFields(rt.doc, entity) as Record<string, FieldDef>;
  const current = loadRow(rt, entity, id);
  if (!current) throw new Error(`There is no ${entity} ${id} to update.`);
  const params: Params = { id, now };
  const sets = [`"updated_at" = :now`, `"version" = "version" + 1`];
  const replaced: string[] = [];
  const broken: FieldError[] = [];
  const row: Row = { ...current };
  Object.entries(patch).forEach(([name, value], i) => {
    if (value === undefined) return;
    const def = fields[name]!;
    row[name] = storable(rt, name, def, value, current[name], broken);
    params[`v${i}`] = row[name];
    sets.push(`${q(name)} = :v${i}`);
    if (def.type === "file" && current[name] !== null && current[name] !== row[name]) {
      replaced.push(current[name]);
    }
  });
  checkLimits(entity, broken);
  write(rt, entity, `UPDATE ${q(entity)} SET ${sets.join(", ")} WHERE "id" = :id`, params, row);
  // A file that is no longer on a row must not be possible to download.
  for (const file of replaced) rt.run(`DELETE FROM "_vard_files" WHERE "id" = :file`, { file });
  checkInvariants(rt, entity, id);
  return presentRow(rt, entity, loadRow(rt, entity, id)!);
}

/** Deletes a row, and does what `on_delete` says for every field that refers to it. */
export function removeRow(rt: Runtime, now: string, entity: string, id: string): void {
  // A cascade may delete rows that refer to each other, so references are checked at the end.
  rt.db.exec("PRAGMA defer_foreign_keys = ON;");
  try {
    whole(rt, () => remove(rt, now, entity, id));
  } finally {
    // What is written after this is checked at once again, so that the handler is told.
    rt.db.exec("PRAGMA defer_foreign_keys = OFF;");
  }
}

function remove(rt: Runtime, now: string, entity: string, id: string): void {
  const seen = new Set<string>();
  // Rows that lost a reference. Each is one change, however many of its fields became null.
  const emptied = new Map<string, { entity: string; id: string }>();
  const removeOne = (name: string, rowId: string) => {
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
          if (def.on_delete === "cascade") removeOne(other, referrer.id);
          else if (def.on_delete === "set_null") {
            // This counts as a change of that row: one change, the first time.
            const first = !emptied.has(referrerKey);
            emptied.set(referrerKey, { entity: other, id: referrer.id });
            const change = first ? `, "updated_at" = :now, "version" = "version" + 1` : "";
            rt.run(`UPDATE ${q(other)} SET ${q(field)} = NULL${change} WHERE "id" = :id`, {
              now,
              id: referrer.id,
            });
          } else {
            // The caller may not know that there is such an entity.
            const message = `${IN_USE} (${other}.${field})`;
            throw new RowProblem(422, "ReferenceViolation", IN_USE, [], message);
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
  removeOne(entity, id);
  // The invariants must hold for the row as it ends, and a cascade may have deleted it since.
  for (const [key, row] of emptied) {
    if (!seen.has(key)) checkInvariants(rt, row.entity, row.id);
  }
}
