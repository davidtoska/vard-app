// Puts a backup back as the database. Nothing is deleted, no server can start while it happens,
// and when it is stopped at any point, running it again finishes it.
import {
  chmodSync,
  chownSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type Contents,
  checkDatabase,
  fileTime,
  flush,
  flushFolder,
  needRoom,
  sameChecksum,
  serviceOf,
  sizeOf,
} from "./backup.ts";
import type { Migrations } from "./changes.ts";
import { isCurrent } from "./migrate.ts";
import { addFunctions, restoringFile } from "./schema.ts";
import type { Doc } from "./util.ts";

const SIDES = ["-wal", "-shm", "-journal"];

/** What a backup is refused for. Nothing was changed. */
export class RestoreRefused extends Error {}
const refused = (text: string) => new RestoreRefused(`${text} Nothing was changed.`);

/** The ids that a database of this service can have: what it is called now, and was before. */
export const serviceIds = (doc: Doc, migrations: Migrations): string[] => [
  doc.service.id,
  ...migrations.files.flatMap(({ before }) => (before?.service?.id ? [before.service.id] : [])),
];

const tableThere = (db: DatabaseSync, name: string) =>
  db.prepare(`SELECT 1 FROM main.sqlite_master WHERE "name" = ?`).get(name) !== undefined;

export interface Backup {
  file: string;
  contents: Contents;
  /** Whether this version of the service can start on it with nothing to do. */
  current: boolean;
  /** False when there is no checksum beside it to compare with. */
  compared: boolean;
}

/** Reads a whole backup, and throws when it cannot be put back. */
export function readBackup(given: string, doc: Doc, migrations: Migrations): Backup {
  const file = resolve(given);
  if (!existsSync(file) || !statSync(file).isFile()) throw refused(`There is no file ${file}.`);
  // A copy of the file of a running server lacks what was in the one beside it.
  if (existsSync(`${file}-wal`) && statSync(`${file}-wal`).size > 0) {
    throw refused(
      `${file}-wal is beside it, so this is a database in use or a copy of one, and no backup. Make one with: node gen/ops.ts backup`,
    );
  }
  const same = sameChecksum(file);
  if (same === false) {
    throw refused(
      "The backup is not as it was written: its checksum is another than the one in the .sha256 beside it.",
    );
  }
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const contents = checkDatabase(db, serviceIds(doc, migrations));
      addFunctions(db);
      return { file, contents, current: isCurrent(db, doc, migrations), compared: same === true };
    } finally {
      db.close();
    }
  } catch (err: any) {
    throw refused(
      `The backup cannot be used. ${err?.message ?? err}${/[.!]$/.test(err?.message ?? "") ? "" : "."}`,
    );
  }
}

export interface Current {
  /** Null when it is too damaged to be read. */
  rows: number | null;
  changed: Date;
  /** Who cannot sign in now. */
  closed: string[];
}

/** What is in the database now, or null when there is none. */
export function readCurrent(database: string): Current | null {
  if (!existsSync(database) || sizeOf(database) === 0) return null;
  const wal = `${database}-wal`;
  const changed = new Date(
    Math.max(statSync(database).mtimeMs, existsSync(wal) ? statSync(wal).mtimeMs : 0),
  );
  try {
    const db = new DatabaseSync(database, { readOnly: true, timeout: 5000 });
    try {
      const { rows } = checkDatabase(db, ownService(db));
      return { rows, changed, closed: closedAccounts(db) };
    } finally {
      db.close();
    }
  } catch {
    return { rows: null, changed, closed: [] };
  }
}
/** The rows are looked at, and not whose they are. */
const ownService = (db: DatabaseSync) => [serviceOf(db) ?? ""];

function closedAccounts(db: DatabaseSync): string[] {
  if (!tableThere(db, "_vard_auth_accounts")) return [];
  const sql = `SELECT "login" FROM "_vard_auth_accounts" WHERE "closed_at" IS NOT NULL ORDER BY "login"`;
  return (db.prepare(sql).all() as { login: string }[]).map(({ login }) => login);
}

/**
 * True when a server or another program has the database open. It also writes everything in the
 * one file. Only while nobody else has it open can SQLite leave the mode that the server uses.
 */
function inUse(database: string): boolean {
  const db = new DatabaseSync(database, { timeout: 0 });
  try {
    const { journal_mode: mode } = db.prepare("PRAGMA journal_mode = DELETE").get() as Record<
      string,
      unknown
    >;
    return mode !== "delete";
  } catch (err: any) {
    if (err?.errcode === 5 || err?.errcode === 261 || err?.errcode === 517) return true;
    throw err;
  } finally {
    db.close();
  }
}

export interface RestoreOptions {
  backup: Backup;
  database: string;
  current: Current | null;
  /**
   * Leaves the events that waited when the backup was made unsent, and what was to run at a time
   * since then undone.
   */
  skipEvents: boolean;
  production: boolean;
  /** For tests: called on the way, so that one can stop the process there. */
  at?: (point: "copied" | "ready" | "moved") => void;
}

/** What must not come back with the rows: see docs/production.md. */
function afterRestore(db: DatabaseSync, { skipEvents, production }: RestoreOptions): void {
  db.exec("BEGIN IMMEDIATE");
  // Sessions that were ended since, and links that were used, would work again.
  for (const table of ["_vard_auth_sessions", "_vard_auth_links", "_vard_auth_attempts"]) {
    if (tableThere(db, table)) db.exec(`DELETE FROM "${table}"`);
  }
  const now = new Date();
  if (skipEvents && tableThere(db, "_vard_events")) {
    db.prepare(`UPDATE "_vard_events" SET "delivered_at" = ? WHERE "delivered_at" IS NULL`).run(
      now.toISOString(),
    );
  }
  // The times until now count as done, so each job runs at its next one.
  if (skipEvents && tableThere(db, "_vard_schedule")) {
    db.prepare(`UPDATE "_vard_schedule" SET "slot" = :now WHERE "slot" < :now`).run({
      now: now.toISOString(),
    });
  }
  // The number of an event is what a service outside knows it by. One that is emitted from now on
  // must not have the number of another that was sent after the backup was made. The time is above
  // every number that was ever given.
  if (tableThere(db, "_vard_events")) {
    db.exec(`DELETE FROM "sqlite_sequence" WHERE "name" = '_vard_events'`);
    db.prepare(
      `INSERT INTO "sqlite_sequence" ("name", "seq") SELECT '_vard_events', MAX(?, COALESCE(MAX("seq"), 0)) FROM "_vard_events"`,
    ).run(now.getTime());
  }
  // A copy on the machine of a developer is not the database that people use.
  if (!production && tableThere(db, "_vard_meta")) {
    db.exec(`DELETE FROM "_vard_meta" WHERE "key" = 'production_since'`);
  }
  db.exec("COMMIT");
}

/** Gives the path that the database before was moved to, or null when there was none. */
export function restoreBackup(options: RestoreOptions): string | null {
  const { backup, database, current } = options;
  if (resolve(database) === backup.file) throw refused("The backup is the database itself.");
  const folder = dirname(database);
  const restoring = restoringFile(database);
  const clean = () => {
    for (const end of ["", ...SIDES]) rmSync(`${restoring}${end}`, { force: true });
  };
  /**
   * Nothing came of it. One that was stopped before this can have moved the database away: then
   * the mark must stay, or a server would make a new and empty database at the path.
   */
  const giveUp = () => {
    if (existsSync(database)) clean();
  };
  needRoom(folder, statSync(backup.file).size, "the restore");
  // From here no server starts on the path. What one that was stopped has left is written over.
  for (const end of SIDES) rmSync(`${restoring}${end}`, { force: true });
  try {
    copyFileSync(backup.file, restoring);
  } catch (err) {
    giveUp();
    throw err;
  }
  options.at?.("copied");
  if (current && current.rows !== null) {
    let busy = true;
    try {
      busy = inUse(database);
    } finally {
      if (busy) clean();
    }
    if (busy) {
      throw refused(
        `The database ${database} is in use, by the server or another program. Stop it first.`,
      );
    }
  }
  try {
    const like = statSync(existsSync(database) ? database : folder);
    chmodSync(restoring, existsSync(database) ? like.mode & 0o777 : 0o600);
    // Run as root, the file would be one that the server may not write.
    if (process.getuid?.() === 0) chownSync(restoring, like.uid, like.gid);
    const db = new DatabaseSync(restoring);
    try {
      afterRestore(db, options);
      db.exec("PRAGMA journal_mode = DELETE");
      checkDatabase(db, ownService(db));
    } finally {
      db.close();
    }
    flush(restoring, "r+");
  } catch (err) {
    giveUp();
    throw err;
  }
  options.at?.("ready");

  // The files beside the database first: with an old one of them, SQLite answers with old rows.
  let kept: string | null = null;
  const name = `${database}.replaced-${fileTime()}`;
  for (const end of [...SIDES, ""]) {
    if (!existsSync(`${database}${end}`)) continue;
    renameSync(`${database}${end}`, `${name}${end}`);
    if (end === "") kept = name;
  }
  options.at?.("moved");
  const left = ["", ...SIDES].filter((end) => existsSync(`${database}${end}`));
  if (left.length) {
    throw new RestoreRefused(
      `${left.map((end) => `${database}${end}`).join(" and ")} came back while the backup was put in place. Is a server running? Stop it, and run this again.`,
    );
  }
  renameSync(restoring, database);
  flushFolder(folder);
  return kept;
}

/** Puts the backup back in a temporary folder, and removes it again. Throws when it does not work. */
export function tryRestore(backup: Backup): void {
  const folder = mkdtempSync(join(tmpdir(), "vard-restore-"));
  try {
    const database = join(folder, "try.db");
    restoreBackup({ backup, database, current: null, skipEvents: true, production: false });
    const db = new DatabaseSync(database);
    try {
      const { rows } = checkDatabase(db, ownService(db));
      if (rows !== backup.contents.rows) throw new Error("Rows were lost on the way.");
    } finally {
      db.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
