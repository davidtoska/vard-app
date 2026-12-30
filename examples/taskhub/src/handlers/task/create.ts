import type { TaskCreateHandler } from "../../../gen/types.ts";

// task.create: adds a task to a project.
// Who may add to the project is decided by `access` in the spec, and is checked before this runs.
export const handler: TaskCreateHandler = (ctx) => {
  const { assignee_id } = ctx.input;
  if (assignee_id && !ctx.tx.User.get(assignee_id)) {
    ctx.fail("AssigneeNotFound", "There is no such user to give the task to.");
  }
  const task = ctx.tx.Task.create({
    project_id: ctx.target.id,
    title: ctx.input.title,
    assignee_id: assignee_id ?? null,
    category_id: ctx.input.category_id ?? null,
    internal_cost_cents: ctx.input.internal_cost_cents ?? null,
  });
  ctx.emit("TaskCreated", { task_id: task.id, project_id: task.project_id });
  return { task_id: task.id, version: task.version };
};
