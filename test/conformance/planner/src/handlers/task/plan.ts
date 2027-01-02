import type { TaskPlanHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: TaskPlanHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, { due_on: ctx.input.due_on });
};
