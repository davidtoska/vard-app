import type { TaskAssignHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: TaskAssignHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, { owner_id: ctx.input.owner_id });
};
