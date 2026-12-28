import type { CreateTaskHandler } from "../../gen/handlers.js";
import { AssigneeNotFoundError } from "../../gen/types.js";

// MANUAL BUSINESS HANDLER — never overwritten by @srv/codegen.
// Notice: zero HTTP parsing, zero auth checks, zero idempotency code.
// ctx.tx only exposes Project (read), User (read), and Task (read/write).
export const createTask: CreateTaskHandler = async (input, ctx) => {
  if (input.assignee_id) {
    const assignee = await ctx.tx.User.findById(input.assignee_id);
    if (!assignee) {
      throw new AssigneeNotFoundError(`User "${input.assignee_id}" does not exist.`);
    }
  }

  const task = await ctx.tx.Task.insert({
    project_id: ctx.target.project.id,
    title: input.title,
    assignee_id: input.assignee_id ?? null,
    category_id: input.category_id ?? null,
    internal_cost_cents: input.internal_cost_cents ?? null,
    status: "todo",
  });

  await ctx.emit.TaskCreated({
    task_id: task.id,
    project_id: task.project_id,
  });

  return {
    task_id: task.id,
    version: task.version,
  };
};
