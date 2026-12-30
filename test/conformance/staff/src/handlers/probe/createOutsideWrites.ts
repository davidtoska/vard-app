import type { ProbeCreateOutsideWritesHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: ProbeCreateOutsideWritesHandler = (ctx) => {
  // Breaks the rules on purpose: the command cannot create rows.
  const { user_id, department_id, name, salary, hired_on } = ctx.target;
  (ctx.tx.Employee as any).create({ user_id, department_id, name, salary, hired_on });
};
