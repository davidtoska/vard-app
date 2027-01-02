// A copy of a database that is in use: whole, checked, and readable by nobody but those who can
// read the database itself.
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
} from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Makes sure that what was written is on the disk, and not only on its way there. */
function flush(path: string, flags: string): void {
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
 */
export function backupDatabase(file: string, target: string): void {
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
    const from = new DatabaseSync(file, { readOnly: true, timeout: 30_000 });
    try {
      from.prepare("VACUUM INTO ?").run(partial);
    } finally {
      from.close();
    }
    const copy = new DatabaseSync(partial, { readOnly: true });
    try {
      const [answer] = copy.prepare("PRAGMA quick_check").all() as Record<string, unknown>[];
      if (answer?.quick_check !== "ok") throw new Error("the copy is not whole");
    } finally {
      copy.close();
    }
    flush(partial, "r+");
    renameSync(partial, target);
  } catch (err) {
    rmSync(partial, { force: true });
    throw err;
  }
  try {
    flush(dirname(target), "r");
  } catch {
    // Windows cannot do this for a folder.
  }
}

/** Removes a copy, with the two files SQLite may have beside it. */
export function removeDatabase(file: string): void {
  for (const path of [file, `${file}-wal`, `${file}-shm`]) rmSync(path, { force: true });
}
