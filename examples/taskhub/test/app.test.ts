import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp } from "../gen/testing.ts";

// The whole application on a database in memory: policies, the ten steps of a command and the
// handlers in src/handlers. Nothing is mocked.
function setup() {
  const t = createTestApp({ now: () => "2026-03-01T12:00:00.000Z" });
  const user = (name: string) => t.seed("User", { name, email: `${name}@example.com` });
  const anna = user("anna");
  const bo = user("bo");
  const admin = user("admin");
  const vera = user("vera");
  return {
    t,
    users: { anna, bo, admin, vera },
    anna: t.as({ id: anna.id, role: "member", client: "web" }),
    bo: t.as({ id: bo.id, role: "member", client: "web" }),
    admin: t.as({ id: admin.id, role: "admin", client: "admin" }),
    viewer: t.as({ id: vera.id, role: "viewer", client: "web" }),
    agent: t.as({ id: anna.id, role: "member", client: "mcp_agent" }),
  };
}

async function project(as: ReturnType<typeof setup>["anna"], slug: string, is_private = false) {
  const made = await as.command("project.create", { slug, name: `Project ${slug}`, is_private });
  assert.ok(made.ok);
  return made.data.project_id;
}

test("a private project and its tasks are only seen by the owner and admins", async () => {
  const s = setup();
  const open = await project(s.anna, "open");
  const secret = await project(s.anna, "secret", true);
  const task = await s.anna.command("task.create", { project_id: secret, title: "Hidden" });
  assert.ok(task.ok);

  const slugs = async (as: typeof s.anna) => {
    const page = await as.view("project.list", { sort_by: [{ field: "name", dir: "asc" }] });
    assert.ok(page.ok);
    return page.items.map((p) => p.slug);
  };
  assert.deepEqual(await slugs(s.anna), ["open", "secret"]);
  assert.deepEqual(await slugs(s.bo), ["open"]);
  assert.deepEqual(await slugs(s.admin), ["open", "secret"]);

  const tasks = await s.bo.view("task.byProject", { params: { project_id: secret } });
  assert.ok(tasks.ok);
  assert.deepEqual(tasks.items, []);
  // Bo cannot add to it either, and is told the same as if it did not exist.
  const tried = await s.bo.command("task.create", { project_id: secret, title: "Mine" });
  assert.equal(tried.ok, false);
  assert.equal(tried.status, 404);
  void open;
});

test("only the one who does a task and admins see what it costs", async () => {
  const s = setup();
  const p = await project(s.anna, "costs");
  const made = await s.anna.command("task.create", {
    project_id: p,
    title: "Paint",
    assignee_id: s.users.bo.id,
    internal_cost_cents: 5000,
  });
  assert.ok(made.ok);

  const cost = async (as: typeof s.anna) => {
    const page = await as.view("task.byProject", { params: { project_id: p } });
    assert.ok(page.ok);
    return page.items[0];
  };
  assert.equal((await cost(s.bo))?.internal_cost_cents, 5000);
  assert.equal((await cost(s.admin))?.internal_cost_cents, 5000);
  // The key is missing for Anna: left out is not the same as null.
  assert.equal(Object.hasOwn((await cost(s.anna))!, "internal_cost_cents"), false);
  // The email of the assignee is only for the assignee.
  assert.deepEqual((await cost(s.anna))?.assignee, { id: s.users.bo.id, name: "bo" });
  assert.equal((await cost(s.bo))?.assignee?.email, "bo@example.com");
});

test("task.create checks the assignee, the category and the role", async () => {
  const s = setup();
  const p = await project(s.anna, "work");
  const stranger = "00000000-0000-7000-8000-00000000dead";
  const missing = await s.anna.command("task.create", {
    project_id: p,
    title: "x",
    assignee_id: stranger,
  });
  assert.deepEqual([missing.ok, missing.status], [false, 422]);
  assert.equal(!missing.ok && missing.code, "AssigneeNotFound");

  const old = s.t.option("task_category", "old", "Old", false);
  const archived = await s.anna.command("task.create", {
    project_id: p,
    title: "x",
    category_id: old,
  });
  assert.equal(!archived.ok && archived.code, "OptionArchived");

  const viewer = await s.viewer.command("task.create", { project_id: p, title: "x" });
  assert.equal(!viewer.ok && viewer.code, "Forbidden");

  const invalid = await s.anna.command("task.create", { project_id: p, title: "" });
  assert.equal(!invalid.ok && invalid.code, "ValidationError");
  assert.deepEqual(!invalid.ok && invalid.errors?.map((e) => e.field), ["title"]);
  // Nothing was stored, and no event was emitted.
  assert.deepEqual(s.t.events(), []);
});

test("task.create emits an event and says which views to fetch again", async () => {
  const s = setup();
  const p = await project(s.anna, "events");
  const bug = s.t.option("task_category", "bug", "Bug");
  const made = await s.agent.command("task.create", {
    project_id: p,
    title: "Fix",
    category_id: bug,
  });
  assert.ok(made.ok);
  assert.deepEqual(made.invalidates, ["task.audit", "task.byProject", "task.mine"]);
  assert.deepEqual(s.t.events(), [
    { name: "TaskCreated", payload: { task_id: made.data.task_id, project_id: p } },
  ]);
  const page = await s.agent.view("task.byProject", { params: { project_id: p, status: "todo" } });
  assert.ok(page.ok);
  assert.deepEqual(page.items[0]?.category, {
    key: "bug",
    label: "Bug",
    color: null,
    active: true,
  });
});

test("task.archive needs a key and the right version, and runs once", async () => {
  const s = setup();
  const p = await project(s.anna, "archive");
  const made = await s.anna.command("task.create", { project_id: p, title: "Old" });
  assert.ok(made.ok);
  const input = { task_id: made.data.task_id, expected_version: 1 };

  const noKey = await s.anna.command("task.archive", input);
  assert.equal(!noKey.ok && noKey.code, "MissingIdempotencyKey");
  const stale = await s.anna.command(
    "task.archive",
    { ...input, expected_version: 7 },
    { idempotencyKey: "a" },
  );
  assert.equal(!stale.ok && stale.code, "VersionConflict");
  const other = await s.bo.command("task.archive", input, { idempotencyKey: "b" });
  assert.equal(!other.ok && other.code, "Forbidden");

  const done = await s.anna.command("task.archive", input, { idempotencyKey: "c" });
  assert.ok(done.ok);
  assert.deepEqual(done.data, { task_id: made.data.task_id, status: "archived", version: 2 });
  // The same key gives the same answer again, and the handler does not run twice.
  const again = await s.anna.command("task.archive", input, { idempotencyKey: "c" });
  assert.deepEqual(again.ok && again.data, done.data);
  assert.equal(s.t.events().filter((e) => e.name === "TaskArchived").length, 1);

  const twice = await s.anna.command(
    "task.archive",
    { ...input, expected_version: 2 },
    { idempotencyKey: "d" },
  );
  assert.equal(!twice.ok && twice.code, "AlreadyArchived");
});

test("viewers do not see archived tasks, and the agent cannot archive", async () => {
  const s = setup();
  const p = await project(s.anna, "viewers");
  const made = await s.anna.command("task.create", { project_id: p, title: "Gone" });
  assert.ok(made.ok);
  const count = async (as: typeof s.anna) => {
    const page = await as.view("task.byProject", { params: { project_id: p } });
    assert.ok(page.ok);
    return page.items.length;
  };
  assert.equal(await count(s.viewer), 1);
  const input = { task_id: made.data.task_id, expected_version: 1 };
  const agent = await s.agent.command("task.archive", input, { idempotencyKey: "k" });
  assert.equal(!agent.ok && agent.code, "ClientNotAllowed");
  assert.ok((await s.anna.command("task.archive", input, { idempotencyKey: "k" })).ok);
  assert.equal(await count(s.viewer), 0);
  assert.equal(await count(s.anna), 1);
});

test("task.mine and task.audit narrow what the caller sees", async () => {
  const s = setup();
  const p = await project(s.anna, "mine");
  for (const [title, assignee_id] of [
    ["a", s.users.bo.id],
    ["b", s.users.anna.id],
  ] as const) {
    assert.ok((await s.anna.command("task.create", { project_id: p, title, assignee_id })).ok);
  }
  const mine = await s.bo.view("task.mine");
  assert.deepEqual(mine.ok && mine.items.map((i) => i.title), ["a"]);

  const audit = await s.admin.view("task.audit");
  assert.equal(audit.ok && audit.items.length, 2);
  assert.equal(audit.ok && audit.items[0]?.created_by_id, s.users.anna.id);
  // The web client is not listed, whatever the role.
  const web = await s.t
    .as({ id: s.users.admin.id, role: "admin", client: "web" })
    .view("task.audit");
  assert.equal(!web.ok && web.code, "ClientNotAllowed");
  const anonymous = await s.t.as(null).view("project.list");
  assert.equal(!anonymous.ok && anonymous.code, "Unauthorized");
});

test("pages go through every row once, in a steady order", async () => {
  const s = setup();
  for (const slug of ["e", "c", "a", "d", "b"]) await project(s.anna, slug);
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await s.anna.view("project.list", {
      sort_by: [{ field: "name", dir: "desc" }],
      limit: 2,
      cursor,
      count: true,
    });
    assert.ok(page.ok);
    assert.equal(page.page_info.total, 5);
    seen.push(...page.items.map((p) => p.slug));
    cursor = page.page_info.next_cursor ?? undefined;
  } while (cursor);
  assert.deepEqual(seen, ["e", "d", "c", "b", "a"]);
});

test("a slug is unique", async () => {
  const s = setup();
  await project(s.anna, "same");
  const again = await s.bo.command("project.create", { slug: "same", name: "Other" });
  assert.equal(!again.ok && again.code, "UniqueConflict");
});
