import type { TaskAttachHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: TaskAttachHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, { attachment: ctx.input.attachment });
};
