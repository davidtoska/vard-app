import type { ProbeOverreachHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: ProbeOverreachHandler = (ctx) => {
  // Breaks the rules on purpose: salary is not in writes. The cast gets around the types.
  ctx.tx.Employee.update(ctx.target.id, { title: "Changed", salary: "999999.00" } as never);
};
