import type { ProbeFailAfterWriteHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: ProbeFailAfterWriteHandler = (ctx) => {
  ctx.tx.Employee.update(ctx.target.id, { title: "Changed" });
  ctx.emit("SalaryChanged", { employee_id: ctx.target.id, salary: "1.00" });
  ctx.fail("Stopped");
};
