// A process of its own for test/migrate.test.ts: one that is stopped in the middle, one of two
// that change the same database at once, and one of two servers that start at once.
import { DatabaseSync } from "node:sqlite";
import { dataPart, type Migrations, NO_MIGRATIONS } from "../runtime/changes.ts";
import { migrateDatabase } from "../runtime/migrate.ts";
import { createApp, openDatabase } from "./fixtures/tasks/gen/app.ts";

const [, , mode, path, stop] = process.argv as string[];
const kill = (point: string) => {
  if (point === stop) process.kill(process.pid, "SIGKILL");
};

if (mode === "serve") {
  createApp({ db: openDatabase(path), authenticate: () => null });
} else {
  const fields = { a: { type: "string" } };
  const doc = (task: object) => ({
    service: { id: "tasks" },
    types: {},
    choice_sets: {},
    entities: { User: { fields: {} }, Task: { fields: task } },
  });
  const before = doc(fields);
  const after = doc({ ...fields, b: { type: "int" } });
  const migrations: Migrations = {
    ...NO_MIGRATIONS,
    release: 2,
    files: [
      {
        name: "0001-b",
        hash: "h",
        before: dataPart(before),
        after: dataPart(after),
        released: true,
      },
    ],
  };
  const db = new DatabaseSync(path!, { timeout: 5000 });
  if (mode === "make") {
    migrateDatabase(db, before, { migrations: { ...NO_MIGRATIONS, release: 1 } });
    db.exec(`PRAGMA journal_mode = WAL;
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
      INSERT INTO "Task" ("id", "created_at", "updated_at", "version", "a")
        SELECT printf('%08d', i), '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 1, 'x' FROM n`);
  } else {
    const done = migrateDatabase(db, after, {
      migrations,
      at: kill,
      loaded: {
        "0001-b": {
          decides: ["fill Task.b"],
          run(m) {
            kill("before");
            m.run(`UPDATE "Task" SET "b" = 1`);
          },
        },
      },
    });
    console.log(done.kind);
  }
  db.close();
}
