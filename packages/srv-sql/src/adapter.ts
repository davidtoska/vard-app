import { AsyncLocalStorage } from "node:async_hooks";
import type { SQLInputValue } from "node:sqlite";
import type { SqlDialect } from "./dialect.js";

export interface DbQueryResult<T = Record<string, unknown>> {
  rows: T[];
}

export interface DbExecutor {
  readonly dialect: SqlDialect;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  exec?(sql: string): Promise<void>;
}

export interface DbAdapter extends DbExecutor {
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

let lastUuidMs = 0;
let uuidSeq = 0;

/**
 * Generates an RFC 9562 UUIDv7 (time-ordered, ideal for DB primary keys).
 * Ids made by one process are strictly increasing, also within a millisecond (method 1 counter).
 * NOTE: Never use UUIDv7 for session IDs, password reset tokens, or API keys.
 */
export function generateUuidV7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const now = Date.now();
  if (now > lastUuidMs) {
    lastUuidMs = now;
    uuidSeq = ((bytes[6]! & 0x07) << 8) | bytes[7]!; // random start, top bit free for counting
  } else if (++uuidSeq > 0xfff) {
    lastUuidMs++;
    uuidSeq = 0;
  }
  const ms = BigInt(lastUuidMs);
  for (let i = 0; i < 6; i++) bytes[i] = Number((ms >> BigInt(40 - i * 8)) & 0xffn);
  bytes[6] = 0x70 | (uuidSeq >> 8); // version 7
  bytes[7] = uuidSeq & 0xff;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant 10
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function coerceSqliteParam(val: unknown): SQLInputValue {
  if (val === undefined || val === null) return null;
  if (typeof val === "boolean") return val ? 1 : 0;
  if (typeof val === "number" && !Number.isFinite(val)) {
    throw new TypeError(`Cannot store ${val} in SQLite.`);
  }
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "string" || typeof val === "number" || typeof val === "bigint") return val;
  if (val instanceof Uint8Array) return val;
  return JSON.stringify(val);
}

export interface SqliteAdapterOptions {
  /** Journal mode for file databases. Default "wal". */
  journalMode?: "wal" | "delete";
  /** Milliseconds to wait for a lock held by another process. Blocks the event loop. Default 2000. */
  busyTimeoutMs?: number;
}

interface TxScope {
  depth: number;
  done: boolean;
}

/**
 * Creates a SQLite adapter backed by Node's built-in `node:sqlite`.
 * Zero external dependencies.
 *
 * SQLite has one connection and therefore one transaction at a time: work from other requests waits
 * in a queue until the running transaction is done, so it can never see or join it.
 */
export function createSqliteAdapter(
  filename = ":memory:",
  options: SqliteAdapterOptions = {},
): DbAdapter {
  // Loaded on demand: the module prints an ExperimentalWarning that PostgreSQL users and the CLI can do without.
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const db = new DatabaseSync(filename);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.trunc(options.busyTimeoutMs ?? 2000))};`);
  if (filename !== ":memory:") {
    db.exec(`PRAGMA journal_mode = ${options.journalMode === "delete" ? "DELETE" : "WAL"};`);
    db.exec("PRAGMA synchronous = FULL;");
  }
  // SQLite's LOWER() and LIKE fold ASCII only; fold like the in-memory evaluator does.
  db.function("srv_lower", { deterministic: true }, (v) =>
    typeof v === "string" ? v.toLowerCase() : v,
  );

  const runQuery = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> => {
    const stmt = db.prepare(sql);
    const bound = params.map(coerceSqliteParam);
    const rows = stmt.all(...bound);
    return rows.map((r) => ({ ...r })) as T[];
  };

  const runExecute = async (sql: string, params: unknown[] = []): Promise<{ changes: number }> => {
    const stmt = db.prepare(sql);
    const bound = params.map(coerceSqliteParam);
    const info = stmt.run(...bound);
    return { changes: Number(info.changes) };
  };

  const runExec = async (sql: string): Promise<void> => {
    db.exec(sql);
  };

  const scope = new AsyncLocalStorage<TxScope>();
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job);
    tail = run.catch(() => {});
    return run;
  };
  const current = (): TxScope | undefined => {
    const s = scope.getStore();
    return s && !s.done ? s : undefined;
  };
  // Calls made from inside the running transaction go straight through; everything else waits.
  const serial = <T>(job: () => Promise<T>): Promise<T> => (current() ? job() : enqueue(job));
  const tx: DbExecutor = {
    dialect: "sqlite",
    query: runQuery,
    execute: runExecute,
    exec: runExec,
  };

  return {
    dialect: "sqlite",
    query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) =>
      serial(() => runQuery<T>(sql, params)),
    execute: (sql, params) => serial(() => runExecute(sql, params)),
    exec: (sql) => serial(() => runExec(sql)),
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const outer = current();
      if (outer) {
        const savepoint = `sp_${++outer.depth}`;
        db.exec(`SAVEPOINT ${savepoint};`);
        try {
          const result = await fn(tx);
          db.exec(`RELEASE SAVEPOINT ${savepoint};`);
          return result;
        } catch (err) {
          db.exec(`ROLLBACK TO SAVEPOINT ${savepoint};`);
          db.exec(`RELEASE SAVEPOINT ${savepoint};`);
          throw err;
        } finally {
          outer.depth--;
        }
      }
      return enqueue(async () => {
        const s: TxScope = { depth: 0, done: false };
        db.exec("BEGIN IMMEDIATE;");
        try {
          const result = await scope.run(s, () => fn(tx));
          db.exec("COMMIT;");
          return result;
        } catch (err) {
          // SQLite may already have rolled back (disk full, I/O error); keep the original error.
          if (db.isTransaction !== false) db.exec("ROLLBACK;");
          throw err;
        } finally {
          s.done = true;
        }
      });
    },
    close: () =>
      enqueue(async () => {
        db.close();
      }),
  };
}

export interface PgQueryable {
  query(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

export interface PgPoolClientLike extends PgQueryable {
  release(err?: Error | boolean): void;
  on?(event: "error", listener: (err: Error) => void): unknown;
  removeListener?(event: "error", listener: (err: Error) => void): unknown;
}

export interface PgPoolLike extends PgQueryable {
  connect(): Promise<PgPoolClientLike>;
  end?(): Promise<void>;
}

/**
 * Wraps a standard `pg.Pool` into the srv/1 DbAdapter interface.
 */
export function createPostgresAdapter(pool: PgPoolLike): DbAdapter {
  const makeExecutor = (client: PgQueryable): DbExecutor => ({
    dialect: "postgres",
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await client.query(sql, params);
      return res.rows as T[];
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
      const res = await client.query(sql, params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql: string): Promise<void> {
      await client.query(sql);
    },
  });

  const base = makeExecutor(pool);
  return {
    ...base,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      const tx = makeExecutor(client);
      // Without a listener, a connection that dies while checked out crashes the process.
      let connError: Error | undefined;
      const onError = (e: Error) => {
        connError = e;
      };
      client.on?.("error", onError);
      try {
        await client.query("BEGIN");
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch (rbErr) {
          connError ??= rbErr as Error;
        }
        throw err;
      } finally {
        client.removeListener?.("error", onError);
        client.release(connError);
      }
    },
    async close(): Promise<void> {
      if (pool.end) await pool.end();
    },
  };
}
