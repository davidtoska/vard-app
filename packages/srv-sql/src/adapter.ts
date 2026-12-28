import { DatabaseSync, type SQLInputValue } from "node:sqlite";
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

/**
 * Generates an RFC 9562 UUIDv7 (time-ordered, ideal for DB primary keys).
 * NOTE: Never use UUIDv7 for session IDs, password reset tokens, or API keys.
 */
export function generateUuidV7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const now = BigInt(Date.now());
  bytes[0] = Number((now >> 40n) & 0xffn);
  bytes[1] = Number((now >> 32n) & 0xffn);
  bytes[2] = Number((now >> 24n) & 0xffn);
  bytes[3] = Number((now >> 16n) & 0xffn);
  bytes[4] = Number((now >> 8n) & 0xffn);
  bytes[5] = Number(now & 0xffn);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant 10
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function coerceSqliteParam(val: unknown): SQLInputValue {
  if (val === undefined || val === null) return null;
  if (typeof val === "boolean") return val ? 1 : 0;
  if (typeof val === "string" || typeof val === "number" || typeof val === "bigint") return val;
  if (val instanceof Uint8Array) return val;
  return JSON.stringify(val);
}

/**
 * Creates a SQLite adapter backed by Node 24 built-in `node:sqlite`.
 * Zero external dependencies.
 */
export function createSqliteAdapter(filename = ":memory:"): DbAdapter {
  const db = new DatabaseSync(filename);
  db.exec("PRAGMA foreign_keys = ON;");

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

  let txDepth = 0;

  return {
    dialect: "sqlite",
    query: runQuery,
    execute: runExecute,
    exec: runExec,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const savepoint = txDepth > 0 ? `sp_${txDepth}` : null;
      txDepth++;
      try {
        db.exec(savepoint ? `SAVEPOINT ${savepoint};` : "BEGIN IMMEDIATE;");
        const tx: DbExecutor = {
          dialect: "sqlite",
          query: runQuery,
          execute: runExecute,
          exec: runExec,
        };
        const result = await fn(tx);
        db.exec(savepoint ? `RELEASE SAVEPOINT ${savepoint};` : "COMMIT;");
        return result;
      } catch (err) {
        db.exec(savepoint ? `ROLLBACK TO SAVEPOINT ${savepoint};` : "ROLLBACK;");
        if (savepoint) db.exec(`RELEASE SAVEPOINT ${savepoint};`);
        throw err;
      } finally {
        txDepth--;
      }
    },
    async close(): Promise<void> {
      db.close();
    },
  };
}

export interface PgQueryable {
  query(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

export interface PgPoolLike extends PgQueryable {
  connect(): Promise<PgQueryable & { release(): void }>;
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
      try {
        await client.query("BEGIN");
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      if (pool.end) await pool.end();
    },
  };
}
