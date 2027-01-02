// An app that is in use, from one release to the next, with the commands its author runs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** A start app, and its commands. Inside the repository, so that it finds its packages. */
function app() {
  const dir = mkdtempSync(join(root, "test/.new-app-"));
  const env: Record<string, string | undefined> = {
    ...process.env,
    NODE_TEST_CONTEXT: undefined,
    DATABASE: undefined,
  };
  const run = (...args: string[]) => {
    const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", ...args], {
      cwd: dir,
      encoding: "utf8",
      env,
    });
    return { code: done.status, text: (done.stdout + done.stderr).replaceAll("\r\n", "\n") };
  };
  const path = (file: string) => join(dir, file);
  return {
    dir,
    env,
    path,
    run,
    vard: (...args: string[]) => run(join(root, "src/bin.ts"), ...args),
    migrate: (...args: string[]) => run("gen/migrate.ts", ...args),
    tsc: () => run(join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", dir),
    tests: () => run("--test", "--test-reporter=tap", "test/*.test.ts"),
    read: (file: string) => readFileSync(path(file), "utf8"),
    write: (file: string, text: string) => writeFileSync(path(file), text),
    edit(file: string, from: string | RegExp, to: string) {
      const before = readFileSync(path(file), "utf8");
      const after = before.replace(from, to);
      assert.notEqual(after, before, `${from} is not in ${file}`);
      writeFileSync(path(file), after);
    },
    close: () => rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 }),
  };
}

const fine = ({ code, text }: { code: number | null; text: string }, pattern = /(?:)/) => {
  assert.equal(code, 0, text);
  assert.match(text, pattern);
};
const no = ({ code, text }: { code: number | null; text: string }, ...patterns: RegExp[]) => {
  assert.equal(code, 1, text);
  for (const pattern of patterns) assert.match(text, pattern);
};

test("a service in use is changed: released, drafted, decided, checked, tried and applied", () => {
  const a = app();
  const db = () =>
    new DatabaseSync(
      readdirSync(a.path("data"))
        .map((f) => a.path(`data/${f}`))
        .find((f) => f.endsWith(".db") && !f.includes(".before-"))!,
    );
  try {
    fine(a.vard("new", a.dir));
    fine(a.vard("gen"));
    // Nothing is in use yet, and each command says what to do about it.
    no(a.vard("migration", "priority"), /Nothing is released yet/, /vard-app release --from/);
    no(a.vard("release", "--check"), /Nothing is released yet/);
    no(a.migrate("--status"), /There is no database at data\//);
    no(a.migrate(), /There is no database at .* To make a new one: --create/);
    assert.equal(a.migrate("--nonsense").code, 2);

    // The first release, and a database with rows.
    fine(a.vard("release"), /Release 1:/);
    fine(a.vard("release"), /is as in release 1\. Nothing was written/);
    fine(a.vard("release", "--check"));
    fine(a.migrate("--create"), /is now generation 1, release 1/);
    const first = db();
    first.exec(`INSERT INTO "User" ("id", "created_at", "updated_at", "version", "name", "email", "role") VALUES ('00000000-0000-7000-8000-000000000001', '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 1, 'Ada', 'ada@example.com', 'admin');
      INSERT INTO "Note" ("id", "created_at", "updated_at", "version", "title", "text", "done") VALUES ('00000000-0000-7000-8000-000000000002', '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 1, 'Buy milk', 'two', 0)`);
    first.close();
    fine(a.migrate("--status"), /The server starts with nothing to do/);

    // The change: a field that must have a value. gen says what the rows need.
    a.edit(
      "service.vard.ts",
      "done: f.bool().default(false),",
      "done: f.bool().default(false),\n    priority: f.int().min(1).max(5),",
    );
    a.edit(
      "service.vard.ts",
      "input: { title: Note.fields.title, text: Note.fields.text.optional() }",
      "input: { title: Note.fields.title, text: Note.fields.text.optional(), priority: Note.fields.priority.default(3) }",
    );
    a.edit(
      "service.vard.ts",
      'write.create(Note, "title", "text")',
      'write.create(Note, "title", "text", "priority")',
    );
    const told = a.vard("gen");
    fine(told, /since release 1 .*npx vard-app migration <name>\n {4}fill Note\.priority/);
    assert.match(told.text, /warning: the server will not start:\n.*does not fit the service/);
    a.edit(
      "src/handlers/note/create.ts",
      /title: ctx\.input\.title,/,
      "title: ctx.input.title,\n    priority: ctx.input.priority,",
    );
    no(a.vard("check"), /The service has changed since release 1/, /fill Note\.priority/);
    no(a.vard("release"), /The service has changed since release 1/);
    no(
      a.migrate("--status"),
      /The server does not start on it/,
      /Note\.priority must have a value, and 1 row has none/,
    );

    fine(a.vard("migration", "Note priority"), /new: migrations\/0001-note-priority\.ts/);
    const file = "migrations/0001-note-priority.ts";
    // The draft compiles, and its test does not fail the run. The check waits for the decision.
    fine(a.tsc());
    fine(a.tests(), /not ok \d+ - 0001-note-priority # TODO/);
    no(a.vard("check"), /is not finished: it has 1 todo\(\.\.\.\) left/);
    no(
      a.migrate("--try"),
      /0001-note-priority is not finished: "Note\.priority \(int\) must have a value/,
    );

    // A todo inside a loop that an empty table never enters is found all the same.
    const draft = a.read(file);
    a.write(
      file,
      draft.replace(
        / {4}todo\(.*\n/,
        '    for (const _ of db.all(`SELECT 1 FROM "Note"`)) todo("x");\n',
      ),
    );
    no(a.vard("check"), /it has 1 todo/);
    const done = draft
      .replace(/ {4}todo\(.*\n/, "")
      .replace(
        / {4}\/\/ (db\.run.*)\{ value: .* \}\);/,
        "    // No todo(...) is left.\n    $1{ value: 3 });",
      );
    a.write(
      file,
      done.replace("import { migration", 'import { sep } from "node:path";\nimport { migration'),
    );
    no(a.vard("check"), /imports node:path\. It may only import \.\.\/gen\/migration\.ts/);
    // SQL is not code, however it is written, and code inside a text is not one.
    const body = (text: string) => done.replace("    // No todo(...) is left.\n", text);
    for (const fair of [
      'for (const row of db.all(`select id from "Note"`)) void row;',
      "for (const row of db.all('select id from \"Note\"')) void row;",
      'void Array.from("abc");',
      `void ["a"].map((a) => \`\${a} \${[1].map((n) => \`\${n} from "Note"\`)}\`);`,
      '// import "node:fs"',
    ]) {
      a.write(file, body(`    ${fair}\n`));
      fine(a.vard("check"));
    }
    for (const foreign of [
      'void import("node:fs");',
      `void \`\${import("node:fs")}\`;`,
      "void import(/* x */ `node:fs`);",
    ]) {
      a.write(file, body(`    ${foreign}\n`));
      no(a.vard("check"), /imports node:fs\. It may only import/);
    }
    a.write(file, done.replace('"Note" SET', '"Nota" SET'));
    no(a.vard("check"), /does not run on an empty database/, /Nota is no table/);
    a.write(file, done);
    fine(a.vard("check"));
    a.edit("test/migration.0001-note-priority.test.ts", ', { todo: "a draft from vard-app" }', "");
    a.edit(
      "test/migration.0001-note-priority.test.ts",
      "assert.ok(row);",
      "assert.equal(row?.priority, 3);",
    );
    fine(a.tests(), /ok \d+ - 0001-note-priority\n/);

    // A later change in the same round goes into the same migration, and the tool says what.
    const service = a.read("service.vard.ts");
    a.edit("service.vard.ts", ".length(1, 4000).nullable()", ".length(1, 100).nullable()");
    fine(
      a.vard("gen"),
      /0001-note-priority\.ts does not decide everything that has changed\. Add to it:\n {4}"fit Note\.text"/,
    );
    no(a.vard("check"), /does not decide: fit Note\.text/);
    no(a.vard("migration", "other"), /is not released yet, and takes this change too/);
    a.write("service.vard.ts", service);
    fine(a.vard("gen"));

    // Tried on a copy, which changes nothing and leaves nothing.
    const files = readdirSync(a.path("data"));
    fine(
      a.migrate("--try"),
      /On a copy of data\/[\s\S]*\n {2}0001-note-priority: 1 change to rows/,
    );
    assert.deepEqual(readdirSync(a.path("data")).sort(), files.sort());
    no(a.migrate(), /0001-note-priority is not released, so it can still change/);

    fine(a.vard("release"), /Release 2:/);
    fine(a.vard("check"));
    fine(a.vard("release", "--check"));
    const server = a.run(
      "--input-type=module",
      "-e",
      'const { createApp, openDatabase, doc } = await import("./gen/app.ts"); createApp({ db: openDatabase("data/" + doc.service.id + ".db"), authenticate: () => null })',
    );
    no(server, /waits for 1 migration, and the server does not run on it:\n {2}0001-note-priority/);
    // Only the message, and not where in the runtime it was thrown.
    assert.doesNotMatch(server.text, /at migrateDatabase/);
    fine(
      a.migrate(),
      /is now generation 2, release 2\.[\s\S]*\n {2}0001-note-priority: 1 change to rows[\s\S]*Backup of what it was: data\//,
    );
    fine(a.migrate(), /There is nothing to do/);
    const second = db();
    assert.deepEqual(
      { ...second.prepare(`SELECT "priority", "version" FROM "Note"`).get() },
      { priority: 3, version: 1 },
    );
    second.close();

    // What is released is not changed again, other line ends apart.
    a.write(file, done.replaceAll("\n", "\r\n"));
    fine(a.vard("check"));
    fine(a.migrate("--status"));
    a.write(file, `${done}// one more thing\n`);
    no(a.vard("check"), /0001-note-priority is not as it was released/);
    no(
      a.migrate(),
      /was applied to .*, and the file is another one now/,
      /npm run db:reset removes it/,
    );
    a.write(file, done);

    // The next one starts from there, and a field that goes is for a person to approve.
    a.edit("service.vard.ts", "text: f.string().length(1, 4000).nullable(),", "");
    a.edit("service.vard.ts", /, text: Note\.fields\.text\.optional\(\)|, "text"/g, "");
    a.edit("src/handlers/note/create.ts", "text: ctx.input.text,", "");
    a.edit("interface.vard-ui.ts", /.*"text".*\n/, "");
    a.vard("gen");
    fine(
      a.vard("migration", "drop-text"),
      /Ask a person before you go on: Note\.text and its values are then gone for good/,
    );
    assert.match(a.read("migrations/0002-drop-text.ts"), /"drop Note\.text"/);
    assert.ok(existsSync(a.path("test/migration.0002-drop-text.test.ts")));

    // --out keeps the copy, and never writes over a file.
    a.write(
      "migrations/0002-drop-text.ts",
      a.read("migrations/0002-drop-text.ts").replace(/ {4}todo\(.*\n/, ""),
    );
    fine(a.migrate("--try", "--out", "data/copy.db"), /Note\.text removed, with 1 value/);
    no(a.migrate("--try", "--out", "data/copy.db"), /is already there/);
    const copy = new DatabaseSync(a.path("data/copy.db"));
    assert.equal(
      copy.prepare(`SELECT COUNT(*) AS n FROM pragma_table_info('Note') WHERE name = 'text'`).get()
        ?.n,
      0,
    );
    copy.close();
  } finally {
    a.close();
  }
});

test("what is said of a database that people use never leads to losing it", () => {
  const a = app();
  const file = "data/used.db";
  try {
    fine(a.vard("new", a.dir));
    fine(a.vard("gen"));
    fine(a.vard("release"));
    a.env.DATABASE = file;
    fine(a.migrate("--create"));
    const server = (env: object) => {
      Object.assign(a.env, env);
      const done = a.run("src/main.ts");
      for (const name of Object.keys(env)) delete a.env[name];
      a.env.DATABASE = file;
      assert.equal(done.code, 78, done.text);
      return done.text;
    };
    const production = {
      NODE_ENV: "production",
      PUBLIC_URL: "https://app.example.com",
      BACKUP_DIR: a.path("backups"),
      DATABASE: a.path(file),
      PORT: "0",
    };
    mkdirSync(a.path("backups"));
    const lossy = /for development|made again|db:reset|--unreleased/;

    // A change that no migration is written for.
    const done = "done: f.bool().default(false),";
    a.edit("service.vard.ts", done, `${done}\n    priority: f.int(),`);
    a.edit(
      "service.vard.ts",
      'writes: [write.create(Note, "title", "text")]',
      'writes: [write.create(Note, "title", "text", "priority")]',
    );
    a.vard("gen");
    const fill = new DatabaseSync(a.path(file));
    fill.exec(
      `INSERT INTO "Note" ("id", "created_at", "updated_at", "version", "title", "done") VALUES ('00000000-0000-7000-8000-000000000002', '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 1, 'Buy milk', 0)`,
    );
    fill.close();
    assert.match(server({ PORT: "0" }), /A database for development: remove data\/used\.db/);
    const unfit = server(production);
    assert.match(unfit, /does not fit the service[\s\S]*npx vard-app migration <name>/);
    assert.doesNotMatch(unfit, lossy);

    // A migration that is not released: it is released and deployed, and never applied as it is.
    fine(a.vard("migration", "priority"));
    a.edit("migrations/0001-priority.ts", / {4}todo\(.*\n/, "");
    assert.match(server({ PORT: "0" }), /node gen\/migrate\.ts --unreleased[\s\S]*for development/);
    const waits = server(production);
    assert.match(waits, /0001-priority is not released.*\n.*approve.*npx vard-app release.*deploy/);
    assert.doesNotMatch(waits, lossy);

    // The same is said without NODE_ENV, of a database that has been used in production.
    const mark = new DatabaseSync(a.path(file));
    mark.exec(`INSERT INTO "_vard_meta" VALUES ('production_since', '2027-01-02T03:04:05.006Z')`);
    mark.close();
    const status = a.migrate("--status");
    no(status, /0001-priority is not released/);
    assert.doesNotMatch(status.text, lossy);
    const plain = a.migrate();
    no(plain, /is not released, so it can still change/);
    assert.doesNotMatch(plain.text, lossy);
    const refused = a.migrate("--unreleased");
    no(refused, /--unreleased is only for development\. Nothing was done\.\n$/);
    assert.doesNotMatch(refused.text, /\.\.|Nothing was changed/);
  } finally {
    a.close();
  }
});

test("a database whose last writer was killed can still be looked at", () => {
  const a = app();
  try {
    fine(a.vard("new", a.dir));
    fine(a.vard("gen"));
    fine(a.vard("release"));
    a.env.DATABASE = "data/used.db";
    fine(a.migrate("--create"));
    // As a restore leaves it: not in WAL mode, so what is half written has a journal beside it.
    const db = new DatabaseSync(a.path("data/used.db"));
    db.exec(`PRAGMA journal_mode = DELETE; CREATE TABLE "filler" ("t" TEXT);
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
      INSERT INTO "filler" SELECT hex(zeroblob(100)) FROM n;
      PRAGMA cache_size = 2; BEGIN IMMEDIATE; UPDATE "filler" SET "t" = 'half written';`);
    for (const name of ["status", "try", "start"]) {
      for (const end of ["", "-journal"]) {
        copyFileSync(a.path(`data/used.db${end}`), a.path(`data/${name}.db${end}`));
      }
    }
    db.exec("ROLLBACK");
    db.close();
    a.env.DATABASE = "data/status.db";
    fine(a.migrate("--status"), /The server starts with nothing to do/);
    const found = new DatabaseSync(a.path("data/status.db"), { readOnly: true });
    const sql = `SELECT COUNT(*) AS n FROM "filler" WHERE "t" = 'half written'`;
    assert.equal(found.prepare(sql).get()?.n, 0);
    found.close();
    a.env.DATABASE = "data/try.db";
    fine(a.migrate("--try"), /There is nothing to do/);
    Object.assign(a.env, {
      DATABASE: a.path("data/start.db"),
      NODE_ENV: "production",
      PUBLIC_URL: "https://app.example.com",
      BACKUP_DIR: "off",
    });
    fine(a.run("src/main.ts", "--check"), /start\.db fits this version/);
  } finally {
    a.close();
  }
});

test("an app whose service changed before anything was released starts from the service in use", () => {
  const a = app();
  try {
    fine(a.vard("new", a.dir));
    fine(a.vard("gen"));
    renameSync(a.path("vard.json"), a.path("old.json"));
    a.edit(
      "service.vard.ts",
      "done: f.bool().default(false),",
      "done: f.bool().default(false),\n    priority: f.int().nullable(),",
    );
    fine(a.vard("gen"));
    fine(a.vard("release", "--from", "old.json"), /Release 1:/);
    a.write("bad.json", "{}");
    no(a.vard("release", "--from", "bad.json"), /is not valid vard\/1/);
    fine(a.vard("migration", "priority"));
    no(a.vard("release", "--from", "old.json"), /migrations\/ already has 0001-priority/);

    // An older app does not have migrations/ in its tsconfig. The draft test brings it along.
    a.edit("tsconfig.json", /\s*"migrations",/, "");
    a.edit(
      "migrations/0001-priority.ts",
      "run(db) {",
      "run(db) {\n    const wrong: number = db.now;",
    );
    const typed = a.tsc();
    assert.notEqual(typed.code, 0);
    assert.match(typed.text, /migrations\/0001-priority\.ts\(\d+,\d+\): error TS2322/);
  } finally {
    a.close();
  }
});

test("a field that was in use without a release can still be removed, and a name in another case is told about", () => {
  const a = app();
  const rows = (sql: string) => {
    const db = new DatabaseSync(
      readdirSync(a.path("data"))
        .filter((f) => f.endsWith(".db") && !f.includes(".before-"))
        .map((f) => a.path(`data/${f}`))[0]!,
    );
    try {
      return db.prepare(sql).all().length;
    } finally {
      db.close();
    }
  };
  try {
    fine(a.vard("new", a.dir));
    fine(a.vard("gen"));
    fine(a.vard("release"));
    fine(a.migrate("--create"));

    // The server makes a field that may be empty, and says that no release has it.
    const done = "done: f.bool().default(false),";
    const extra = "\n    extra: f.string().nullable(),";
    a.edit("service.vard.ts", done, done + extra);
    fine(a.vard("gen"));
    fine(
      a.migrate(),
      /Note\.extra added[\s\S]*this service is not released: run "npx vard-app release"/,
    );
    rows(
      `INSERT INTO "Note" ("id", "created_at", "updated_at", "version", "title", "done", "extra") VALUES ('00000000-0000-7000-8000-000000000002', '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 1, 'Buy milk', 0, 'x')`,
    );

    a.edit("service.vard.ts", extra, "");
    fine(a.vard("gen"));
    const way = /was never run for[\s\S]*add "drop Note\.extra" to "decides"/;
    no(a.migrate(), /Note\.extra is removed from the service\. 1 row has a value in it/, way);
    fine(a.vard("migration", "drop-extra"));
    const file = "migrations/0001-drop-extra.ts";
    a.edit(file, / {4}todo\(.*\n/, "");
    no(a.migrate("--unreleased"), /0001-drop-extra left rows that do not fit/, way);
    a.edit(file, "decides: []", 'decides: ["drop Note.extra"]');
    fine(a.vard("check"));
    fine(a.vard("release"));
    fine(a.migrate(), /Note\.extra removed, with 1 value/);
    assert.equal(rows(`SELECT * FROM "Note"`), 1);

    a.edit("service.vard.ts", 'entity("Note"', 'entity("NOte"');
    assert.match(a.vard("gen").text, /data: Note and NOte are the same name to the database/);
    no(a.vard("migration", "case"), /Note and NOte are the same name to the database/);
    no(a.vard("release"), /Note and NOte are the same name to the database/);
    a.edit("service.vard.ts", 'entity("NOte"', 'entity("Note"');

    // What the service has is no decision to drop.
    a.edit("service.vard.ts", done, `${done}${extra}`);
    fine(a.vard("gen"));
    fine(a.vard("migration", "wrong"));
    a.edit("migrations/0002-wrong.ts", / {4}todo\(.*\n/, "");
    a.edit("migrations/0002-wrong.ts", "decides: []", 'decides: ["drop Note.extra"]');
    no(a.vard("check"), /decides drop Note\.extra, which is no change of the service/);
  } finally {
    a.close();
  }
});

test("what a person approves, what the rows become and what production asks for are one story", () => {
  const a = app();
  /** What "production" says about these two, and nothing of the rest. */
  const production = () =>
    a
      .vard("production")
      .text.split("\n")
      .filter((line) => /^(FAIL|ok) +(approval|migrations) /.test(line))
      .map((line) => line.replace(/^(\w+) +(\w+) +/, "$1 $2: "));
  try {
    fine(a.vard("new", a.dir));
    const old = "\n    old: f.string().nullable(),";
    a.edit("service.vard.ts", "done: f.bool().default(false),", `$&${old}`);
    // While it is built nothing is said, and then both are asked for.
    assert.doesNotMatch(a.vard("gen").text, /review:|data:|approve/);
    const [early, unreleased] = production();
    assert.match(
      early!,
      /^FAIL approval: No person has approved the service\. .*npx vard-app approve/,
    );
    assert.match(unreleased!, /^FAIL migrations: Nothing is released yet/);
    fine(a.vard("release"), /A person has not approved all of it yet: npx vard-app approve/);
    fine(a.vard("approve", "--by", "Kari Nordmann"));
    const ready = production();
    assert.match(ready[0]!, /^ok approval: Kari Nordmann approved the service on \d{4}-/);
    assert.match(ready[1]!, /^ok migrations: The service is release 1/);

    // One change that lets more people in, and takes a field away.
    a.edit(
      "service.vard.ts",
      "row: allow.any(allow.owner(), allow.role(",
      "row: allow.any(allow.authenticated(), allow.role(",
    );
    a.edit("service.vard.ts", old, "");
    const told = a.vard("gen").text;
    // Each is said once: who sees more, and what must be decided about the rows.
    assert.equal(told.match(/ACCESS_WIDENED/g)?.length, 1, told);
    assert.equal(told.match(/drop Note\.old/g)?.length, 1, told);
    assert.match(told, /npx vard-app migration <name>/);
    assert.match(told, /until a person has approved it: npx vard-app approve --by/);
    assert.doesNotMatch(told, /release --from|db:reset/);
    const waits = JSON.parse(a.read("vard-review.json")).waiting.map((c: any) => c.level);
    assert.deepEqual([...new Set(waits)].sort(), ["data", "review"]);
    const [waiting, changed] = production();
    assert.match(waiting!, /^FAIL approval: Changes in who may see .* wait for a person/);
    assert.match(changed!, /^FAIL migrations: What the service stores has changed since release 1/);

    // The migration decides, and then the same two wait for the person, and nothing else.
    fine(a.vard("migration", "no old"), /Ask a person before you go on: Note\.old/);
    a.edit("migrations/0001-no-old.ts", / {4}todo\(.*\n/, "");
    const decided = a.vard("gen").text;
    assert.match(
      decided,
      /data: the migration in migrations\/ decides what becomes of stored rows/,
    );
    assert.doesNotMatch(decided, /npx vard-app migration <name>/);
    no(a.vard("approve"), /ACCESS_WIDENED/, /Note\/fields\/old/, /Nothing was approved/);
    fine(a.vard("release"), /is released.*[\s\S]*A person has not approved all of it yet/);
    fine(a.vard("approve", "--by", "Kari Nordmann"));
    assert.deepEqual(
      production().map((line) => line.split(":")[0]),
      ["ok approval", "ok migrations"],
    );
    assert.doesNotMatch(a.vard("gen").text, /review:|data:|approve/);
  } finally {
    a.close();
  }
});
