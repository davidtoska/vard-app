import type { TaskFinishHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: TaskFinishHandler = (ctx) => {
  const { version } = ctx.tx.Task.update(ctx.target.id, { status: "done" });
  ctx.emit("TaskFinished", { task_id: ctx.target.id });
  return { version };
};
