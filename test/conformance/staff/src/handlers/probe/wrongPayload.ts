import type { ProbeWrongPayloadHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: ProbeWrongPayloadHandler = (ctx) => {
  ctx.tx.Employee.update(ctx.target.id, { title: "Changed" });
  // Breaks the rules on purpose: the event has the salary as a text. The cast gets around the types.
  ctx.emit("SalaryChanged", { employee_id: ctx.target.id, salary: 12 } as never);
};
