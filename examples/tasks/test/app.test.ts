import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp } from "../gen/testing.ts";

// The handlers of this app are the drafts that vard-gen wrote, unchanged.
function setup() {
  const t = createTestApp();
  const anna = t.seed("User", { name: "Anna", email: "anna@example.com" });
  const bo = t.seed("User", { name: "Bo", email: "bo@example.com" });
  const project = t.seed("Project", { name: "Garden", private: false, created_by_id: anna.id });
  return {
    t,
    project,
    users: { anna, bo },
    anna: t.as({ id: anna.id, role: "member", client: "web" }),
    bo: t.as({ id: bo.id, role: "member", client: "web" }),
    admin: t.as({ id: anna.id, role: "admin", client: "web" }),
    agent: t.as({ id: bo.id, role: "admin", client: "assistant" }),
  };
}

test("a task is created, given a cost, and read with the cost hidden from the agent", async () => {
  const s = setup();
  const made = await s.bo.command("task.create", {
    project_id: s.project.id,
    title: "Cut the hedge",
    due_on: "2026-05-01",
  });
  assert.ok(made.ok);
  const cost = await s.admin.command("task.setCost", { task_id: made.data.task_id, cost: "120.5" });
  assert.ok(cost.ok);

  const list = async (as: typeof s.bo) => {
    const page = await as.view("task.list", { params: { project_id: s.project.id } });
    assert.ok(page.ok);
    return page.items;
  };
  // Decimals come back with all their decimals.
  assert.equal((await list(s.admin))[0]?.cost, "120.50");
  // An agent never sees the cost, even with the admin role.
  assert.equal(Object.hasOwn((await list(s.agent))[0]!, "cost"), false);
  assert.equal(Object.hasOwn((await list(s.bo))[0]!, "cost"), false);
});

test("only the owner and admins add tasks to a private project", async () => {
  const s = setup();
  const secret = s.t.seed("Project", {
    name: "Secret",
    private: true,
    created_by_id: s.users.anna.id,
  });
  const input = { project_id: secret.id, title: "Plan" };
  // Bo cannot see the project, so it does not exist for him.
  const bo = await s.bo.command("task.create", input);
  assert.equal(!bo.ok && bo.code, "NotFound");
  assert.ok((await s.anna.command("task.create", input)).ok);
});

test("setStatus needs the version the caller saw", async () => {
  const s = setup();
  const task = s.t.seed("Task", {
    project_id: s.project.id,
    title: "Water",
    status: "todo",
    assignee_id: s.users.bo.id,
  });
  const stale = await s.bo.command("task.setStatus", {
    task_id: task.id,
    status: "done",
    expected_version: 4,
  });
  assert.equal(!stale.ok && stale.code, "VersionConflict");
  const done = await s.bo.command("task.setStatus", {
    task_id: task.id,
    status: "done",
    expected_version: 1,
  });
  assert.ok(done.ok);
  // Anna is not doing the task, and is not an admin here.
  const anna = await s.anna.command("task.setStatus", {
    task_id: task.id,
    status: "todo",
    expected_version: 2,
  });
  assert.equal(!anna.ok && anna.code, "Forbidden");
  const page = await s.anna.view("task.list", {
    params: { project_id: s.project.id, status: "done" },
  });
  assert.deepEqual(page.ok && page.items.map((i) => [i.title, i.version]), [["Water", 2]]);
});
