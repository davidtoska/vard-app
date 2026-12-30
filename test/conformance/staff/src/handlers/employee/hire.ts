import type { EmployeeHireHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: EmployeeHireHandler = (ctx) => {
  if (ctx.input.hired_on < "2000-01-01") ctx.fail("HiredTooEarly");
  return { employee_id: ctx.tx.Employee.create({ title: null, ...ctx.input }).id };
};
