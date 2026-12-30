import type { EmployeeChangeSalaryHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: EmployeeChangeSalaryHandler = (ctx) => {
  const { version, salary } = ctx.tx.Employee.update(ctx.target.id, { salary: ctx.input.salary });
  ctx.emit("SalaryChanged", { employee_id: ctx.target.id, salary });
  return { version, salary };
};
