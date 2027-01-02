import type { ProjectCreateHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: ProjectCreateHandler = (ctx) => {
  const { name, code } = ctx.input;
  return { project_id: ctx.tx.Project.create({ name, code, slug: name.toLowerCase() }).id };
};
