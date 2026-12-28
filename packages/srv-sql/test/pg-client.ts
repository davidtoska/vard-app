import { connect, type Socket } from "node:net";
import {
  createPostgresAdapter,
  type DbAdapter,
  generateUuidV7,
  type PgPoolClientLike,
  type PgPoolLike,
} from "../src/index.js";

/**
 * Just enough of the PostgreSQL wire protocol to run the adapter against a real server without
 * adding a driver to the repository. Trust authentication only; values are parsed the way `pg` does.
 */
type Result = { rows: Record<string, unknown>[]; rowCount: number | null };

function parseValue(oid: number, text: string): unknown {
  if (oid === 16) return text === "t";
  if (oid === 21 || oid === 23 || oid === 700 || oid === 701) return Number(text);
  if (oid === 114 || oid === 3802) return JSON.parse(text);
  if (oid === 1184) return new Date(text.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  return text; // int8 included: pg returns it as a string
}

class PgConnection implements PgPoolClientLike {
  private buf = Buffer.alloc(0);
  private wake: (() => void) | undefined;
  private failure: Error | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly socket: Socket,
    private readonly onRelease: (c: PgConnection, err?: Error | boolean) => void,
  ) {
    socket.setNoDelay(true);
    socket.on("data", (d) => {
      this.buf = Buffer.concat([this.buf, d]);
      this.wake?.();
    });
    const fail = (e?: Error) => {
      this.failure = e ?? new Error("Connection closed");
      this.wake?.();
    };
    socket.on("error", fail);
    socket.on("close", () => fail());
  }

  private async next(): Promise<{ type: string; body: Buffer }> {
    for (;;) {
      if (this.buf.length >= 5) {
        const len = this.buf.readInt32BE(1) + 1;
        if (this.buf.length >= len) {
          const msg = { type: String.fromCharCode(this.buf[0]!), body: this.buf.subarray(5, len) };
          this.buf = this.buf.subarray(len);
          return msg;
        }
      }
      if (this.failure) throw this.failure;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
  }

  private send(type: string, ...parts: Array<Buffer | string>): void {
    const body = Buffer.concat(parts.map((p) => (typeof p === "string" ? cstr(p) : p)));
    const head = Buffer.alloc(type ? 5 : 4);
    if (type) head.write(type);
    head.writeInt32BE(body.length + 4, type ? 1 : 0);
    this.socket.write(Buffer.concat([head, body]));
  }

  async start(user: string, database: string): Promise<void> {
    const version = Buffer.alloc(4);
    version.writeInt32BE(196608);
    this.send("", version, "user", user, "database", database, Buffer.from([0]));
    await this.collect();
  }

  query(text: string, values?: unknown[]): Promise<Result> {
    const run = this.queue.then(() => {
      if (values && values.length > 0) {
        const bound = values.map((v) => {
          if (v === null || v === undefined) return int32(-1);
          const s =
            v instanceof Date
              ? v.toISOString()
              : typeof v === "object"
                ? JSON.stringify(v)
                : String(v);
          const b = Buffer.from(s);
          return Buffer.concat([int32(b.length), b]);
        });
        this.send("P", "", text, int16(0));
        this.send("B", "", "", int16(0), int16(values.length), ...bound, int16(0));
        this.send("D", Buffer.from("P"), "");
        this.send("E", "", int32(0));
        this.send("S");
      } else {
        this.send("Q", text);
      }
      return this.collect();
    });
    this.queue = run.catch(() => {});
    return run;
  }

  private async collect(): Promise<Result> {
    let cols: Array<{ name: string; oid: number }> = [];
    let rows: Record<string, unknown>[] = [];
    let rowCount: number | null = null;
    let error: Error | undefined;
    for (;;) {
      const { type, body } = await this.next();
      if (type === "R" && body.readInt32BE(0) !== 0)
        throw new Error("Only trust auth is supported.");
      if (type === "T") {
        cols = [];
        rows = [];
        let at = 2;
        for (let i = 0; i < body.readInt16BE(0); i++) {
          const end = body.indexOf(0, at);
          cols.push({ name: body.toString("utf8", at, end), oid: body.readInt32BE(end + 7) });
          at = end + 19;
        }
      } else if (type === "D") {
        const row: Record<string, unknown> = {};
        let at = 2;
        for (const col of cols) {
          const len = body.readInt32BE(at);
          at += 4;
          row[col.name] = len < 0 ? null : parseValue(col.oid, body.toString("utf8", at, at + len));
          if (len > 0) at += len;
        }
        rows.push(row);
      } else if (type === "C") {
        const n = Number(
          body
            .toString("utf8", 0, body.length - 1)
            .split(" ")
            .pop(),
        );
        rowCount = Number.isNaN(n) ? null : n;
      } else if (type === "E") {
        const fields = Object.fromEntries(
          body
            .toString("utf8")
            .split("\0")
            .filter(Boolean)
            .map((f) => [f[0], f.slice(1)]),
        );
        error = Object.assign(new Error(fields.M), {
          code: fields.C,
          detail: fields.D,
          constraint: fields.n,
        });
      } else if (type === "Z") {
        if (error) throw error;
        return { rows, rowCount };
      }
    }
  }

  release(err?: Error | boolean): void {
    this.onRelease(this, err);
  }
  destroy(): void {
    this.socket.destroy();
  }
}

const cstr = (s: string) => Buffer.from(`${s}\0`);
const int16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeInt16BE(n);
  return b;
};
const int32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(n);
  return b;
};

export function createPgTestPool(url: string): PgPoolLike & { end(): Promise<void> } {
  const u = new URL(url);
  const idle: PgConnection[] = [];
  const all = new Set<PgConnection>();
  const release = (c: PgConnection, err?: Error | boolean) => {
    if (err) {
      c.destroy();
      all.delete(c);
    } else {
      idle.push(c);
    }
  };
  const acquire = async (): Promise<PgConnection> => {
    const free = idle.pop();
    if (free) return free;
    const socket = connect(Number(u.port || 5432), u.hostname);
    const c = new PgConnection(socket, release);
    all.add(c);
    await c.start(u.username || "postgres", u.pathname.slice(1) || "postgres");
    return c;
  };
  return {
    connect: acquire,
    async query(text, values) {
      const c = await acquire();
      try {
        return await c.query(text, values);
      } finally {
        c.release();
      }
    },
    async end() {
      for (const c of all) c.destroy();
    },
  };
}

/** An adapter with an empty schema of its own, dropped again by close(). */
export async function openPgTestDb(url: string): Promise<DbAdapter> {
  const admin = createPgTestPool(url);
  const schema = `t_${generateUuidV7().replaceAll("-", "")}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = createPgTestPool(url);
  const connectAny = pool.connect.bind(pool);
  const inSchema = async () => {
    const c = await connectAny();
    await c.query(`SET search_path = ${schema}, public`);
    return c;
  };
  return createPostgresAdapter({
    connect: inSchema,
    async query(text, values) {
      const c = await inSchema();
      try {
        return await c.query(text, values);
      } finally {
        c.release();
      }
    },
    async end() {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end?.();
      await pool.end();
    },
  });
}
