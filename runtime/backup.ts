// A copy of a database that is in use: whole, checked, and readable by nobody but those who can
// read the database itself.
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** SQLITE_READONLY_ROLLBACK: a change that was stopped halfway must be taken back first. */
const HALF_WRITTEN = 776;

/**
 * Opens a database to look at it, and not to change it. A process that was killed while it wrote
 * in a file that is not in WAL mode, such as one that was just restored, leaves the pages of
 * before beside it. Every program that opens the file puts them back first, which one that only
 * reads may not. So that is done by itself: no change that was stored is lost by it.
 */
export function openToRead(file: string, timeout = 5000): DatabaseSync {
  const look = (readOnly: boolean) => {
    const db = new DatabaseSync(file, { readOnly, timeout });
    try {
      db.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get();
      return db;
    } catch (err) {
      db.close();
      throw err;
    }
  };
  try {
    return look(true);
  } catch (err: any) {
    if (err?.errcode !== HALF_WRITTEN) throw err;
  }
  look(false).close();
  return look(true);
}

/** Makes sure that what was written is on the disk, and not only on its way there. */
export function flush(path: string, flags: string): void {
  const handle = openSync(path, flags);
  try {
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
}

/**
 * Copies the database to `target`, as it was when the last finished change was stored, also while
 * others use it. What is half written has the name `<target>.partial`, and never that of a backup.
 * `check` looks at the copy before it gets its name, and throws when it must not have it.
 */
export function backupDatabase(
  file: string,
  target: string,
  check: (copy: DatabaseSync) => void = quickCheck,
): void {
  if (existsSync(target)) throw new Error(`${target} is already there`);
  const size = statSync(file).size + (existsSync(`${file}-wal`) ? statSync(`${file}-wal`).size : 0);
  const disk = statfsSync(dirname(target));
  if (disk.bavail * disk.bsize < size) {
    throw new Error(`there is not enough room on the disk: it can take ${size} bytes`);
  }
  const partial = `${target}.partial`;
  rmSync(partial, { force: true });
  const mode = statSync(file).mode & 0o777;
  // The file is made first, so that it never is open to more people than the database.
  closeSync(openSync(partial, "wx", mode));
  try {
    chmodSync(partial, mode);
    const from = openToRead(file, 30_000);
    try {
      from.prepare("VACUUM INTO ?").run(partial);
    } finally {
      from.close();
    }
    const copy = new DatabaseSync(partial, { readOnly: true });
    try {
      check(copy);
    } finally {
      copy.close();
    }
    flush(partial, "r+");
    renameSync(partial, target);
  } catch (err) {
    rmSync(partial, { force: true });
    throw err;
  }
  flushFolder(dirname(target));
}

/** The name of a file is on the disk first when its folder is. Windows does it by itself. */
export function flushFolder(folder: string): void {
  try {
    flush(folder, "r");
  } catch {
    // Windows cannot do this for a folder.
  }
}

function quickCheck(copy: DatabaseSync): void {
  const [answer] = copy.prepare("PRAGMA quick_check").all() as Record<string, unknown>[];
  if (answer?.quick_check !== "ok") throw new Error("the copy is not whole");
}

/** Removes a copy, with the two files SQLite may have beside it. */
export function removeDatabase(file: string): void {
  for (const path of [file, `${file}-wal`, `${file}-shm`]) rmSync(path, { force: true });
}

// --- The backups of every day, and those that somebody asks for ---------------------------------

const has = (db: DatabaseSync, table: string) =>
  db
    .prepare(`SELECT 1 FROM main.sqlite_master WHERE "type" = 'table' AND "name" = ?`)
    .get(table) !== undefined;
const number = (db: DatabaseSync, sql: string) =>
  Number((db.prepare(sql).get() as { n: number }).n);

export const megabytes = (bytes: number) =>
  bytes < 1_000_000 ? `${Math.ceil(bytes / 1000)} kB` : `${Math.round(bytes / 1_000_000)} MB`;

/** The size of a database, with what is not written in its one file yet. */
export const sizeOf = (file: string): number =>
  statSync(file).size + (existsSync(`${file}-wal`) ? statSync(`${file}-wal`).size : 0);

/** Refuses to begin what the disk has no room for. The server writes to the same disk. */
export function needRoom(folder: string, bytes: number, what: string): void {
  const disk = statfsSync(folder);
  const free = disk.bavail * disk.bsize;
  const needed = Math.ceil(bytes * 1.2);
  if (free >= needed) return;
  throw new Error(
    `There are ${megabytes(free)} free in ${folder}, and ${what} needs about ${megabytes(needed)}. Nothing was written, and no backup was removed.`,
  );
}

/** The id of the service that a database says it is of, or null when it does not say. */
export function serviceOf(db: DatabaseSync): string | null {
  if (!has(db, "_vard_schema")) return null;
  const row = db
    .prepare(`SELECT "service" FROM "_vard_schema" ORDER BY "generation" DESC LIMIT 1`)
    .get() as { service: string } | undefined;
  return row ? (JSON.parse(row.service).service?.id ?? null) : null;
}

/** What is in a database: for the one who must know that it is the right one. */
export interface Contents {
  /** The tables of the service, with the number of rows in each. */
  tables: [name: string, rows: number][];
  rows: number;
  files: number;
  /** Events that are not sent. */
  waiting: number;
  /** How many commands it runs at their times. */
  jobs: number;
  /** What is odd in it, and no reason to refuse it: it was so in the database it was made from. */
  notes: string[];
}

/**
 * Reads the whole database, and throws when it is damaged or of another service. `services` are
 * the ids it may have: the one the service has now, and those it had before.
 */
export function checkDatabase(db: DatabaseSync, services: string[]): Contents {
  const [answer] = db.prepare("PRAGMA integrity_check(1)").all() as Record<string, unknown>[];
  if (answer?.integrity_check !== "ok") {
    throw new Error(`It is damaged: integrity_check says "${answer?.integrity_check}".`);
  }
  const names = (
    db
      .prepare(`SELECT "name" FROM main.sqlite_master WHERE "type" = 'table' ORDER BY "name"`)
      .all() as { name: string }[]
  ).map(({ name }) => name);
  if (!names.length) throw new Error("It is empty: there is not one table in it.");
  const service = serviceOf(db);
  if (service !== null && !services.includes(service)) {
    throw new Error(`It belongs to the service ${service}, and this is ${services[0]}.`);
  }
  const notes: string[] = [];
  if (service === null)
    notes.push("It does not say which service it is of: it is from before vard-app wrote that.");
  const loose = db.prepare("PRAGMA foreign_key_check").all().length;
  if (loose) notes.push(`${loose} references in it point to nothing.`);
  const files = has(db, "_vard_files")
    ? number(db, `SELECT COUNT(*) AS "n" FROM "_vard_files"`)
    : 0;
  const cut = files
    ? number(db, `SELECT COUNT(*) AS "n" FROM "_vard_files" WHERE length("content") <> "size"`)
    : 0;
  if (cut) notes.push(`${cut} stored files in it do not have the size they were stored with.`);
  const tables = names
    .filter((name) => !name.startsWith("_vard_") && !name.startsWith("sqlite_"))
    .map((name): [string, number] => [
      name,
      number(db, `SELECT COUNT(*) AS "n" FROM "${name.replaceAll('"', '""')}"`),
    ]);
  const waiting = has(db, "_vard_events")
    ? number(db, `SELECT COUNT(*) AS "n" FROM "_vard_events" WHERE "delivered_at" IS NULL`)
    : 0;
  const jobs = has(db, "_vard_schedule")
    ? number(db, `SELECT COUNT(*) AS "n" FROM "_vard_schedule"`)
    : 0;
  const rows = tables.reduce((sum, [, n]) => sum + n, 0);
  return { tables, rows, files, waiting, jobs, notes };
}

/** The checksum of a file, read a piece at a time. */
export function checksum(file: string): string {
  const hash = createHash("sha256");
  const handle = openSync(file, "r");
  const piece = Buffer.allocUnsafe(1 << 20);
  try {
    for (let n = readSync(handle, piece); n > 0; n = readSync(handle, piece)) {
      hash.update(piece.subarray(0, n));
    }
  } finally {
    closeSync(handle);
  }
  return hash.digest("hex");
}

/** Whether a backup is as it was written. Null when there is no checksum beside it. */
export function sameChecksum(file: string): boolean | null {
  if (!existsSync(`${file}.sha256`)) return null;
  return readFileSync(`${file}.sha256`, "utf8").trim().split(/\s+/)[0] === checksum(file);
}

/** The backups with a name that `makeBackup` gave, newest first. No other file is ever named. */
export function automaticBackups(folder: string, id: string): { file: string; time: number }[] {
  const start = `${id}-`;
  return readdirSync(folder)
    .flatMap((name) => {
      if (!name.startsWith(start)) return [];
      const t = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.db$/.exec(name.slice(start.length));
      if (!t) return [];
      const time = Date.parse(`${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}Z`);
      return Number.isNaN(time) ? [] : [{ file: join(folder, name), time }];
    })
    .sort((a, b) => b.time - a.time);
}

export const fileTime = (at = new Date()) => at.toISOString().replace(/[-:]|\.\d+/g, "");

/**
 * Makes a backup in a folder while the server runs, reads all of it again, and only then removes
 * the oldest ones beyond `keep`. Those with a time that has not come were made while a clock was
 * wrong. How old they are is not known, so they are not counted, and not removed: `ahead` is them.
 */
export function makeBackup(
  database: string,
  folder: string,
  { services, keep }: { services: string[]; keep: number },
): { file: string; size: number; contents: Contents; removed: string[]; ahead: string[] } {
  const [id] = services as [string];
  // Left by one that was stopped. One that is written to now is younger than this.
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (!name.startsWith(`${id}-`) || !name.endsWith(".db.partial")) continue;
    if (Date.now() - statSync(path).mtimeMs > 3_600_000) rmSync(path, { force: true });
  }
  needRoom(folder, sizeOf(database), "the backup");
  const file = join(folder, `${id}-${fileTime()}.db`);
  let contents!: Contents;
  backupDatabase(database, file, (copy) => {
    contents = checkDatabase(copy, services);
  });
  writeFileSync(`${file}.sha256`, `${checksum(file)}  ${basename(file)}\n`);
  flush(`${file}.sha256`, "r+");
  flushFolder(folder);
  const all = automaticBackups(folder, id);
  const now = Date.now();
  const removed = all
    .filter(({ time }) => time <= now)
    .slice(keep)
    .map((old) => old.file)
    // Never the one that was just made, also when the clock has gone backwards.
    .filter((old) => old !== file);
  for (const old of removed) {
    rmSync(old, { force: true });
    rmSync(`${old}.sha256`, { force: true });
  }
  const ahead = all.filter(({ time }) => time > now).map((one) => one.file);
  return { file, size: statSync(file).size, contents, removed, ahead };
}
