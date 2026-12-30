import type { ProjectCreateHandler } from "../../../gen/types.ts";

// project.create
//   creates Project (slug, name, is_private)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: ProjectCreateHandler = (ctx) => {
  const projectRow = ctx.tx.Project.create({
    slug: ctx.input.slug,
    name: ctx.input.name,
    is_private: ctx.input.is_private,
  });
  return {
    project_id: projectRow.id,
  };
};
