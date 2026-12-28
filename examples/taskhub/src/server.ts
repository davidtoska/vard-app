import { createSqliteAdapter, type DbAdapter, findSchemaDrift } from "@srv/sql";
import { createServer } from "../gen/router.js";
import { SQLITE_DDL } from "../gen/schema.js";
import { SRV_SPEC } from "../gen/views.js";
import { authenticateRequest } from "./auth.js";
import { archiveTask } from "./handlers/archiveTask.js";
import { createTask } from "./handlers/createTask.js";

export async function initializeSchema(db: DbAdapter): Promise<void> {
  await db.exec!(SQLITE_DDL);
  // The DDL only creates missing tables. Refuse to start on a database that needs a migration.
  const drift = await findSchemaDrift(db, SRV_SPEC);
  if (drift.length > 0) throw new Error(`Database schema is out of date:\n${drift.join("\n")}`);
}

export async function seedDemoData(db: DbAdapter): Promise<void> {
  const now = "2026-01-01T10:00:00.000Z";
  await db.execute(
    `INSERT OR IGNORE INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
    ["u-admin", now, now, "admin@acme.test", "Ada Admin", "admin"],
  );
  await db.execute(
    `INSERT OR IGNORE INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
    ["u-member", now, now, "mads@acme.test", "Mads Member", "member"],
  );
  await db.execute(
    `INSERT OR IGNORE INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
    ["u-viewer", now, now, "vera@acme.test", "Vera Viewer", "viewer"],
  );
  await db.execute(
    `INSERT OR IGNORE INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
    ["u-agent", now, now, "agent@acme.test", "MCP Agent", "member"],
  );

  await db.execute(
    `INSERT OR IGNORE INTO "_srv_options" (id, set_key, key, label, color, sort_order, active, created_at, updated_at) VALUES (?, 'task_category', 'feature', 'Funksjon', '#2563eb', 1, 1, ?, ?)`,
    ["opt-feature", now, now],
  );
  await db.execute(
    `INSERT OR IGNORE INTO "_srv_options" (id, set_key, key, label, color, sort_order, active, created_at, updated_at) VALUES (?, 'task_category', 'bug', 'Feilmelding', '#dc2626', 2, 1, ?, ?)`,
    ["opt-bug", now, now],
  );

  await db.execute(
    `INSERT OR IGNORE INTO "project" (id, created_at, updated_at, version, created_by_id, slug, name, is_private) VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
    ["p-1", now, now, "u-admin", "taskhub-core", "TaskHub Core", false],
  );

  const tasks: Array<
    [string, string | null, string | null, string, string, number | null, string]
  > = [
    ["t1", "u-member", "opt-feature", "Implementer Guarded CTE", "todo", 50000, "u-admin"],
    ["t2", "u-admin", null, "Hemmelig sikkerhetsrevisjon", "in_progress", 999900, "u-admin"],
    ["t3", "u-admin", "opt-bug", "Arkivert prototype", "archived", 12000, "u-admin"],
    ["t4", "u-member", null, "Oppgave med ukjent kostnad", "todo", null, "u-member"],
  ];
  for (const [id, assigneeId, catId, title, status, cost, createdBy] of tasks) {
    await db.execute(
      `INSERT OR IGNORE INTO "task" (id, created_at, updated_at, version, created_by_id, project_id, assignee_id, category_id, title, status, internal_cost_cents) VALUES (?, ?, ?, 1, ?, 'p-1', ?, ?, ?, ?, ?)`,
      [id, now, now, createdBy, assigneeId, catId, title, status, cost],
    );
  }
}

export async function createTaskHubApp(options: { dbPath?: string; seed?: boolean } = {}) {
  const db = createSqliteAdapter(options.dbPath ?? ":memory:");
  await initializeSchema(db);
  if (options.seed) {
    await seedDemoData(db);
  }
  const server = createServer({
    db,
    authenticate: authenticateRequest,
    handlers: {
      createTask,
      archiveTask,
    },
  });
  return { db, server };
}
