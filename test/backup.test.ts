// A backup of a database in use, and everything that can happen while it is put back.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, test } from "node:test";
import { fileTime, makeBackup } from "../runtime/backup.ts";
import { readMigrations } from "../runtime/changes.ts";
import { createDatabase } from "../runtime/migrate.ts";
import { readBackup, readCurrent, restoreBackup } from "../runtime/restore.ts";
import { refuseRestoring } from "../runtime/schema.ts";
import { uuidv7 } from "../runtime/util.ts";
import { makeApp, root, shelf, type TestApp } from "./server-app.ts";

const doc = shelf();
const NONE = readMigrations(tmpdir(), "test");
const now = "2027-01-02T03:04:05.006Z";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vard-backup-"));
});
const clean = (work: () => void | Promise<void>) => async () => {
  try {
    await work();
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // A database that a failed test left open. Why it failed is what must be seen.
    }
  }
};
const at = (name: string) => join(dir, name);

/** A database with so many notes, a file, and an event that waits. */
function filled(name: string, notes: string[], keepOpen = false): DatabaseSync {
  createDatabase(at(name), doc, NONE);
  const db = new DatabaseSync(at(name));
  db.exec("PRAGMA journal_mode = WAL");
  add(db, notes);
  const bytes = Buffer.from([0, 1, 2, 255, 254]);
  db.prepare(
    `INSERT INTO "_vard_files" ("id", "filename", "content_type", "size", "content", "command", "input", "owner_id", "created_at") VALUES (?, 'a.txt', 'text/plain', 5, ?, 'note.attach', 'attachment', ?, ?)`,
  ).run(uuidv7(), bytes, uuidv7(), now);
  db.prepare(
    `INSERT INTO "_vard_events" ("name", "payload", "created_at") VALUES ('Noted', '{}', ?)`,
  ).run(now);
  db.prepare(`INSERT OR IGNORE INTO "_vard_meta" VALUES ('production_since', ?)`).run(now);
  if (!keepOpen) db.close();
  return db;
}
function add(db: DatabaseSync, notes: string[]) {
  for (const text of notes) {
    db.prepare(
      `INSERT INTO "Note" ("id", "text", "version", "created_at", "updated_at") VALUES (?, ?, 1, ?, ?)`,
    ).run(uuidv7(), text, now, now);
  }
}
const look = <T>(file: string, work: (db: DatabaseSync) => T): T => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return work(db);
  } finally {
    db.close();
  }
};
const texts = (name: string) =>
  look(at(name), (db) =>
    (db.prepare(`SELECT "text" FROM "Note" ORDER BY "text"`).all() as { text: string }[]).map(
      (r) => r.text,
    ),
  );
const waiting = (name: string) =>
  look(at(name), (db) =>
    Number(
      db.prepare(`SELECT COUNT(*) AS n FROM "_vard_events" WHERE "delivered_at" IS NULL`).get()!.n,
    ),
  );
const backup = (name = "app.db", keep = 14) => {
  mkdirSync(at("backups"), { recursive: true });
  return makeBackup(at(name), at("backups"), { services: ["shelf"], keep });
};
const restore = (file: string, more: Partial<Parameters<typeof restoreBackup>[0]> = {}) =>
  restoreBackup({
    backup: readBackup(file, doc, NONE),
    database: at("app.db"),
    current: readCurrent(at("app.db")),
    skipEvents: false,
    production: true,
    ...more,
  });

test(
  "a backup is made while the database is used, and has all of it",
  clean(() => {
    const db = filled("app.db", ["a", "b"], true);
    db.exec("BEGIN IMMEDIATE");
    add(db, ["half"]);
    const made = backup();
    db.exec("COMMIT");
    db.close();
    assert.match(basename(made.file), /^shelf-\d{8}T\d{6}Z\.db$/);
    assert.deepEqual(
      [made.contents.rows, made.contents.files, made.contents.waiting, made.contents.notes],
      [2, 1, 1, []],
    );
    const hash = createHash("sha256").update(readFileSync(made.file)).digest("hex");
    assert.equal(readFileSync(`${made.file}.sha256`, "utf8"), `${hash}  ${basename(made.file)}\n`);
    const stored = look(made.file, (d) => d.prepare(`SELECT "content" FROM "_vard_files"`).get());
    assert.deepEqual([...(stored!.content as Uint8Array)], [0, 1, 2, 255, 254]);
    assert.deepEqual(readdirSync(at("backups")).sort(), [
      basename(made.file),
      `${basename(made.file)}.sha256`,
    ]);
  }),
);

test(
  "only old backups of this service are removed, and only when there is a new one",
  clean(() => {
    filled("app.db", ["a"]);
    mkdirSync(at("backups"));
    const put = (name: string) => writeFileSync(join(at("backups"), name), "x");
    const days = ["20260101T000000Z", "20260102T000000Z", "20260103T000000Z"];
    for (const day of days) {
      put(`shelf-${day}.db`);
      put(`shelf-${day}.db.sha256`);
    }
    const others = [
      "shelf-mine.db",
      "shelf_two-20260101T000000Z.db",
      "notes.txt",
      "app.db.before-3-20260101T000000Z.db",
      "shelf-20260101T000000Z.db.partial",
    ];
    for (const name of others) put(name);
    utimesSync(join(at("backups"), others[4]!), new Date(0), new Date(0));
    // A database that is damaged gives no backup, and takes none away.
    writeFileSync(at("bad.db"), "this is not a database at all, whatever its name says it is");
    assert.throws(() => backup("bad.db", 1));
    assert.ok(days.every((day) => existsSync(join(at("backups"), `shelf-${day}.db`))));
    const made = backup("app.db", 2);
    assert.equal(made.removed.length, 2);
    assert.deepEqual(
      readdirSync(at("backups")).sort(),
      [
        ...others.slice(0, 4),
        "shelf-20260103T000000Z.db",
        "shelf-20260103T000000Z.db.sha256",
        basename(made.file),
        `${basename(made.file)}.sha256`,
      ].sort(),
    );
  }),
);

test(
  "the backup is what the app has afterwards, whatever lay beside the old database",
  clean(() => {
    filled("app.db", ["old"]);
    const { file } = backup();
    // A server that was killed leaves its last rows in the file beside the database.
    const db = new DatabaseSync(at("app.db"));
    db.exec("PRAGMA wal_autocheckpoint = 0");
    add(db, ["new"]);
    for (const end of ["", "-wal"]) copyFileSync(at(`app.db${end}`), at(`killed.db${end}`));
    db.close();
    for (const end of ["", "-wal"]) copyFileSync(at(`killed.db${end}`), at(`app.db${end}`));
    assert.deepEqual(texts("app.db"), ["new", "old"]);
    const kept = restore(file)!;
    assert.deepEqual(texts("app.db"), ["old"]);
    // What was there is whole too, and nothing of it is gone.
    assert.deepEqual(texts(basename(kept)), ["new", "old"]);
    assert.ok(!readdirSync(dir).some((name) => name.includes("restoring")));
    assert.equal(waiting("app.db"), 1);
    const since = look(at("app.db"), (d) => d.prepare(`SELECT "value" FROM "_vard_meta"`).get());
    assert.equal(since!.value, now);
  }),
);

for (const point of ["copied", "ready", "moved"] as const) {
  test(
    `a restore that is stopped when it is ${point} keeps every server out, and is finished by another`,
    clean(() => {
      filled("app.db", ["old"]);
      const { file } = backup();
      const db = new DatabaseSync(at("app.db"));
      add(db, ["new"]);
      db.close();
      const stop = (now: string) => {
        if (now === point) throw new Error("the power went");
      };
      assert.throws(() => restore(file, { at: stop }), /the power went/);
      assert.ok(existsSync(at("app.db.restoring")));
      assert.throws(() => refuseRestoring(at("app.db")), /Run the restore again/);
      restore(file);
      assert.deepEqual(texts("app.db"), ["old"]);
      assert.ok(!existsSync(at("app.db.restoring")));
      refuseRestoring(at("app.db"));
      const kept = readdirSync(dir).filter((name) => name.includes(".replaced-"));
      assert.deepEqual(texts(kept[0]!), ["new", "old"]);
    }),
  );
}

test(
  "a database in use is not replaced, and nothing is left behind",
  clean(() => {
    const db = filled("app.db", ["old"], true);
    const { file } = backup();
    add(db, ["new"]);
    assert.throws(
      () => restore(file),
      /is in use, by the server or another program\. Stop it first\. Nothing was changed\./,
    );
    add(db, ["newer"]);
    db.close();
    assert.deepEqual(texts("app.db"), ["new", "newer", "old"]);
    assert.ok(!readdirSync(dir).some((name) => /restoring|replaced/.test(name)));
  }),
);

test(
  "a backup that is damaged, cut off, changed or of another service is refused",
  clean(() => {
    filled("app.db", ["old"]);
    const { file } = backup();
    const was = readFileSync(at("app.db"));
    const refused = (path: string, pattern: RegExp, service = doc) => {
      assert.throws(
        () => readBackup(path, service, NONE),
        (err: Error) => {
          assert.match(err.message, pattern);
          assert.match(err.message, /Nothing was changed\.$/);
          return true;
        },
      );
    };
    refused(at("nowhere.db"), /There is no file/);
    copyFileSync(file, at("cut.db"));
    truncateSync(at("cut.db"), 20_000);
    refused(at("cut.db"), /cannot be used/);
    copyFileSync(`${file}.sha256`, at("cut.db.sha256"));
    refused(at("cut.db"), /its checksum is another/);
    writeFileSync(at("empty.db"), "");
    refused(at("empty.db"), /It is empty/);
    const other = structuredClone(doc);
    other.service.id = "desk";
    refused(file, /belongs to the service shelf, and this is desk/, other);
    // The file of a server that runs, copied by hand, lacks what is beside it.
    const db = new DatabaseSync(at("app.db"));
    add(db, ["new"]);
    refused(at("app.db"), /is a database in use or a copy of one/);
    db.close();
    assert.equal(readFileSync(at("app.db")).length >= was.length, true);
    // One without a checksum is used, and it is said.
    rmSync(`${file}.sha256`);
    assert.equal(readBackup(file, doc, NONE).compared, false);
  }),
);

test(
  "a backup is put back where there is no database, and where it is too damaged to read",
  clean(() => {
    filled("app.db", ["old"]);
    const { file } = backup();
    rmSync(at("app.db"));
    assert.equal(readCurrent(at("app.db")), null);
    assert.equal(restore(file), null);
    assert.deepEqual(texts("app.db"), ["old"]);
    writeFileSync(at("app.db"), "x".repeat(5000));
    assert.equal(readCurrent(at("app.db"))!.rows, null);
    const kept = restore(file)!;
    assert.deepEqual(texts("app.db"), ["old"]);
    assert.equal(readFileSync(kept, "utf8"), "x".repeat(5000));
  }),
);

test(
  "sessions and links do not come back, and a copy for a developer sends nothing",
  clean(() => {
    filled("app.db", ["old"]);
    const user = uuidv7();
    const db = new DatabaseSync(at("app.db"));
    db.exec("PRAGMA foreign_keys = OFF");
    const columns = (table: string) =>
      db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string; type: string }[];
    for (const table of ["_vard_auth_sessions", "_vard_auth_links"]) {
      const all = columns(table);
      const values = all.map((c) =>
        /INT|REAL/.test(c.type) ? 1 : /BLOB/.test(c.type) ? Buffer.from("x") : user,
      );
      db.prepare(`INSERT INTO "${table}" VALUES (${all.map(() => "?").join(", ")})`).run(...values);
    }
    db.close();
    const { file } = backup();
    restore(file, { production: false, skipEvents: true });
    look(at("app.db"), (d) => {
      const rows = (table: string) => d.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get()!.n;
      assert.deepEqual(
        ["_vard_auth_sessions", "_vard_auth_links", "_vard_meta"].map(rows),
        [0, 0, 0],
      );
    });
    assert.equal(waiting("app.db"), 0);
  }),
);

// --- The commands ---------------------------------------------------------------------------------

let a: TestApp;
before(() => {
  a = makeApp();
  assert.equal(a.ops("create").code, 0);
});
after(() => a.close());

test("the commands back up, try, explain, ask, and put back", async () => {
  const create = (text: string) =>
    server.ask("POST", "/api/commands/note.create", {
      body: { text },
      as: "ada",
      headers: { "idempotency-key": uuidv7() },
    });
  const server = await a.start({ ...a.production, PAUSE: "2000" });
  // One is made while commands run, and has every one that was answered before it began.
  await create("first");
  const more = Array.from({ length: 20 }, (_, i) => create(`later ${i}`));
  const made = a.ops("backup", "--to", a.backups);
  assert.equal(made.code, 0, made.err);
  assert.match(
    made.out,
    /^Backup made and checked: .*shelf-\d{8}T\d{6}Z\.db \(\d+ kB, 2 tables, 0 stored files\)\.\n$/,
  );
  await Promise.all(more);
  const [name] = readdirSync(a.backups).filter((file) => file.endsWith(".db"));
  const file = join(a.backups, name!);
  const notes = look(file, (db) => db.prepare(`SELECT COUNT(*) AS n FROM "Note"`).get()!.n);
  assert.ok(Number(notes) >= 1);

  const tried = a.ops("restore", file, "--try");
  assert.equal(tried.code, 0, tried.err);
  assert.match(
    tried.out,
    /is whole: Note \d+, User 1, and 0 stored files[\s\S]*It can be put back/,
  );
  const busy = a.ops("restore", file, "--confirm", "shelf");
  assert.equal(busy.code, 1);
  assert.match(busy.err, /is in use, by the server/);
  assert.equal((await server.ask("GET", "/health/ready")).status, 200);
  await server.stop();

  const asked = a.ops("restore", file);
  assert.equal(asked.code, 1);
  assert.match(asked.out, /This replaces .*\(22 rows, last changed /);
  assert.match(
    asked.out,
    /waited when the backup was made, and may have been sent since.*--skip-events/,
  );
  assert.match(asked.out, /Nothing was changed\. To go on, add: --confirm shelf/);
  const wrong = a.ops("restore", file, "--confirm", "yes");
  assert.equal(wrong.code, 1);
  assert.equal(a.ops("restore", file, "--sure").code, 2);
  assert.equal(a.ops("backup", "--keep", "0").code, 2);
  assert.match(a.ops("backup").err, /There is no folder for the backup/);

  const done = a.ops("restore", file, "--confirm", "shelf", "--skip-events");
  assert.equal(done.code, 0, done.err);
  assert.match(done.out, /is now the backup\. What was there is .*\.replaced-/);
  const again = await a.start();
  const list = await again.ask("POST", "/api/views/note.list", { body: {}, as: "ada" });
  assert.equal(list.json.items.length, notes);
  await again.stop();
});

test("BACKUP_KEEP says how many backups are left, for the command and for the server", async () => {
  const folder = a.path("run/kept");
  mkdirSync(folder);
  const old = (day: number) => `shelf-202601${String(day).padStart(2, "0")}T030405Z.db`;
  const fill = () => {
    for (let day = 1; day <= 4; day++) writeFileSync(join(folder, old(day)), "x");
  };
  const left = () => readdirSync(folder).filter((name) => name.endsWith(".db"));
  const env = { ...a.production, BACKUP_DIR: folder, BACKUP_KEEP: "3" };
  const backup = (more: Record<string, string>, ...args: string[]) => {
    // A backup has its second in its name, and never replaces another.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    return a.run(["gen/ops.ts", "backup", ...args], { ...env, ...more });
  };
  fill();
  const made = backup({});
  assert.equal(made.code, 0, made.err);
  assert.match(made.out, /Removed 2 older: 3 are kept\. BACKUP_KEEP changes it\./);
  assert.equal(left().length, 3);
  // More for one run is undone by the next one of the day, and that is said.
  const more = backup({}, "--keep", "9");
  assert.match(more.out, /leaves only 3 in this folder\. To keep 9, set BACKUP_KEEP=9/);
  assert.doesNotMatch(backup({}, "--keep", "3").out, /leaves only/);

  for (const wrong of ["0", "many", "1.5", "100000"]) {
    const refused = backup({ BACKUP_KEEP: wrong });
    assert.equal(refused.code, 1);
    assert.match(
      refused.err,
      /BACKUP_KEEP is ".*"\. It must be a whole number.*No backup was made/,
    );
    const start = a.run(["src/main.ts", "--check"], { ...env, BACKUP_KEEP: wrong });
    assert.equal(start.code, 78);
    assert.match(start.err, /BACKUP_KEEP is "/);
  }

  for (const name of readdirSync(folder)) rmSync(join(folder, name));
  fill();
  const server = await a.start({ ...env, BACKUP_KEEP: "2" });
  try {
    await server.until("backup_made");
    assert.equal(left().length, 2);
    assert.ok(left().includes(old(4)));
  } finally {
    await server.stop();
  }
});

test("backups with a time that has not come take no place from the real ones", () => {
  const folder = a.path("run/future");
  mkdirSync(folder);
  const day = (days: number) =>
    `shelf-${fileTime(new Date(Date.now() + days * 24 * 3_600_000))}.db`;
  const ahead = [400, 401, 402].map(day);
  const real = [-1, -2, -3].map(day);
  for (const name of [...ahead, ...real]) writeFileSync(join(folder, name), "x");
  const done = a.run(["gen/ops.ts", "backup"], {
    ...a.production,
    BACKUP_DIR: folder,
    BACKUP_KEEP: "3",
  });
  assert.equal(done.code, 0, done.err);
  const left = readdirSync(folder).filter((name) => name.endsWith(".db"));
  // The new one, and the two before it. Those from the future are neither counted nor removed.
  assert.equal(left.length, 6, left.join());
  for (const name of [...ahead, real[0]!, real[1]!]) assert.ok(left.includes(name), name);
  assert.match(done.out, /Removed 1 older: 3 are kept\. BACKUP_KEEP changes it\./);
  assert.match(done.out, /Note: 3 backups in this folder have a time that has not come/);
  assert.ok(done.out.includes(ahead[0]!), done.out);
});

test("in another folder than BACKUP_DIR nothing is removed, unless --keep says how many", () => {
  const archive = a.path("run/archive");
  const daily = a.path("run/not-the-archive");
  for (const folder of [archive, daily]) mkdirSync(folder);
  for (let day = 10; day < 30; day++) {
    writeFileSync(join(archive, `shelf-202601${day}T030405Z.db`), "x");
  }
  const left = () => readdirSync(archive).filter((name) => name.endsWith(".db")).length;
  const backup = (env: Record<string, string>, ...args: string[]) => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    const done = a.run(["gen/ops.ts", "backup", "--to", archive, ...args], {
      ...a.production,
      ...env,
    });
    assert.equal(done.code, 0, done.err);
    return done.out;
  };
  assert.doesNotMatch(backup({ BACKUP_DIR: daily, BACKUP_KEEP: "3" }), /Removed/);
  assert.equal(left(), 21);
  assert.doesNotMatch(backup({ BACKUP_DIR: "off" }), /Removed/);
  assert.equal(left(), 22);
  assert.match(
    backup({ BACKUP_DIR: daily, BACKUP_KEEP: "3" }, "--keep", "5"),
    /Removed 18 older: 5 are kept\. --keep changes it\./,
  );
  assert.equal(left(), 5);
  // The same folder is the same, whatever it is named with.
  const out = backup({ BACKUP_DIR: join(archive, "..", "archive"), BACKUP_KEEP: "3" });
  assert.match(out, /Removed 3 older: 3 are kept\. BACKUP_KEEP changes it\./);
});

test("an option that npm keeps for itself stops the command, which says how to write it", () => {
  const file = a.path("run/npm.db");
  const env = {
    ...a.production,
    DATABASE: file,
    NODE_OPTIONS: "--disable-warning=ExperimentalWarning",
  };
  const npm = (line: string) => {
    const done = spawnSync(`npm run --silent ${line}`, {
      cwd: a.dir,
      encoding: "utf8",
      env: { ...a.environment(env) },
      shell: true,
    });
    return { code: done.status, err: done.stderr };
  };
  assert.equal(npm("db:create").code, 0);
  for (const [line, said] of [
    ["backup --keep 3", "node gen/ops.ts backup --keep <value>"],
    ["backup --to run", "node gen/ops.ts backup --to <value>"],
    ["restore x --try", "node gen/ops.ts restore <backup> --try"],
    ["restore x --confirm shelf", "node gen/ops.ts restore <backup> --confirm <value>"],
    ["restore x --skip-events", "node gen/ops.ts restore <backup> --skip-events"],
    ["db:migrate --status", "node gen/migrate.ts --status"],
  ] as const) {
    const { code, err } = npm(line);
    assert.equal(code, 1, line + err);
    assert.match(err, /npm kept --[a-z-]+ for itself, .*Nothing was done\./, line);
    assert.ok(err.includes(said), err);
  }
  // What did get here is done, also when npm has an opinion about the name.
  const given = a.run(["gen/migrate.ts", "--status"], { ...env, npm_config_status: "true" });
  assert.equal(given.code, 0, given.err);
  for (const [args, option] of [
    [["release"], "check"],
    [["production"], "files"],
  ] as const) {
    const kept = a.run([join(root, "src/bin.ts"), ...args], { [`npm_config_${option}`]: "true" });
    assert.equal(kept.code, 1);
    assert.ok(kept.err.includes(`npx vard-app ${args[0]} --${option}`), kept.err);
  }
  assert.equal(a.there("migrations/released.json"), false);
});

test("a backup from an earlier version is put back, and the command that follows is named", () => {
  const database = a.path("run/other.db");
  const env = { ...a.production, DATABASE: database };
  const ops = (...args: string[]) => a.run(["gen/ops.ts", ...args], env);
  assert.equal(ops("create").code, 0);
  assert.equal(ops("backup", "--to", a.path("run")).code, 0);
  const file = a.path(
    `run/${readdirSync(a.path("run")).find((name) => /^shelf-.*\.db$/.test(name))}`,
  );
  const now = a.read("gen/vard.json");
  const newer = JSON.parse(now);
  newer.entities.Note.fields.extra = { type: "string", nullable: true };
  a.write("gen/vard.json", JSON.stringify(newer));
  try {
    assert.match(ops("restore", file, "--try").out, /not of this version.*node gen\/migrate\.ts/);
  } finally {
    a.write("gen/vard.json", now);
  }
});

test("the server makes the backup of the day itself, and stops one that runs when it stops", async () => {
  const folder = a.path("run/daily");
  mkdirSync(folder);
  const env = { ...a.production, BACKUP_DIR: folder };
  const server = await a.start(env);
  const entry = await server.until("backup_made");
  assert.match(entry.reason, /^Backup made and checked: /);
  await server.stop();
  // One from today is enough.
  const next = await a.start(env);
  await new Promise((done) => setTimeout(done, 6000));
  assert.equal(next.entries("backup_made").length, 0);
  assert.equal(await next.stop(), 0);
  assert.equal(readdirSync(folder).filter((name) => name.endsWith(".db")).length, 1);
});

test("a backup with a time that has not come does not stop the one of the day", async () => {
  const folder = a.path("run/ahead");
  mkdirSync(folder);
  const ahead = "shelf-20990101T000000Z.db";
  writeFileSync(join(folder, ahead), "x");
  const env = { ...a.production, BACKUP_DIR: folder };
  const server = await a.start(env);
  try {
    await server.until("backup_made");
  } finally {
    await server.stop();
  }
  assert.ok(existsSync(join(folder, ahead)));
  // The one that was made counts, also behind the one that is ahead.
  const next = await a.start(env);
  await new Promise((done) => setTimeout(done, 6000));
  assert.equal(next.entries("backup_made").length, 0);
  await next.stop();
  assert.equal(readdirSync(folder).filter((name) => name.endsWith(".db")).length, 2);
});
