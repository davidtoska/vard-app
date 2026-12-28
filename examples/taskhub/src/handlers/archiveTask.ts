import type { ArchiveTaskHandler } from "../../gen/handlers.js";
import { AlreadyArchivedError } from "../../gen/types.js";

// MANUAL BUSINESS HANDLER — never overwritten by @srv/codegen.
// ctx.target.task is pre-loaded (FOR UPDATE on Postgres) and optimistic-lock checked.
export const archiveTask: ArchiveTaskHandler = async (_input, ctx) => {
  const { task } = ctx.target;

  if (task.status === "archived") {
    throw new AlreadyArchivedError(`Task "${task.id}" is already archived.`);
  }

  const nextVersion = task.version + 1;

  await ctx.tx.Task.update(task.id, {
    status: "archived",
    version: nextVersion,
  });

  await ctx.emit.TaskArchived({
    task_id: task.id,
    archived_by_id: ctx.actor.id ?? "unknown",
  });

  return {
    task_id: task.id,
    status: "archived",
    version: nextVersion,
  };
};
