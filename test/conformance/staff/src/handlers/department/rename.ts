import type { DepartmentRenameHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: DepartmentRenameHandler = (ctx) => {
  ctx.tx.Department.update(ctx.target.id, { name: ctx.input.name });
};
