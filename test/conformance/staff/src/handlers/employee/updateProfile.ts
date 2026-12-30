import type { EmployeeUpdateProfileHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: EmployeeUpdateProfileHandler = (ctx) => ({
  version: ctx.tx.Employee.update(ctx.target.id, { phone: ctx.input.phone }).version,
});
