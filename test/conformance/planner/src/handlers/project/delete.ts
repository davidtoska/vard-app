import type { ProjectDeleteHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: ProjectDeleteHandler = (ctx) => ctx.tx.Project.delete(ctx.target.id);
