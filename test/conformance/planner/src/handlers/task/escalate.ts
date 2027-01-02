import type { TaskEscalateHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: TaskEscalateHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, { priority: "urgent" });
};
