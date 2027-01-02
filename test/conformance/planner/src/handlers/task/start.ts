import type { TaskStartHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: TaskStartHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, { status: "doing" });
};
