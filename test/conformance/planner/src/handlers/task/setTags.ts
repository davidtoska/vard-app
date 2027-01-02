import type { TaskSetTagsHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: TaskSetTagsHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, { tags: ctx.input.tags });
};
