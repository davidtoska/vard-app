import type { ProbeSetTitleHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: ProbeSetTitleHandler = (ctx) => {
  ctx.tx.Employee.update(ctx.target.id, { title: ctx.input.title });
};
