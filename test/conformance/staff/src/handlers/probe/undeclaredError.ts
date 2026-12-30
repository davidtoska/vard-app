import type { ProbeUndeclaredErrorHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/staff/handlers.md.
export const handler: ProbeUndeclaredErrorHandler = (ctx) => {
  ctx.tx.Employee.update(ctx.target.id, { title: "Changed" });
  // Breaks the rules on purpose: the command does not declare this error.
  (ctx as any).fail("SecretReason");
};
