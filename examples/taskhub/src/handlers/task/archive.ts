import type { TaskArchiveHandler } from "../../../gen/types.ts";

// task.archive: the target is found, the caller may archive it, and expected_version matched.
export const handler: TaskArchiveHandler = (ctx) => {
  if (ctx.target.status === "archived") ctx.fail("AlreadyArchived");
  const task = ctx.tx.Task.update(ctx.target.id, { status: "archived" });
  // Anonymous callers cannot reach this command, so the actor always has an id.
  ctx.emit("TaskArchived", { task_id: task.id, archived_by_id: ctx.actor.id! });
  return { task_id: task.id, status: task.status, version: task.version };
};
