import type { TaskCreateHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: TaskCreateHandler = (ctx) => ({
  task_id: ctx.tx.Task.create({ ...ctx.input, owner_id: ctx.input.owner_id ?? ctx.actor.id }).id,
});
