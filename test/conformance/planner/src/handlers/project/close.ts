import type { ProjectCloseHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: ProjectCloseHandler = (ctx) => {
  ctx.tx.Project.update(ctx.target.id, { closed: true });
};
