import type { WorkOrderEscalateHiddenHandler } from "../../../gen/types.ts";

export const handler: WorkOrderEscalateHiddenHandler = (ctx) => {
  const note = `[ESKALERT ${ctx.now}] ${ctx.input.reason}`;
  const updated = ctx.tx.WorkOrder.update(ctx.target.id, {
    priority: "urgent",
    internal_notes: ctx.target.internal_notes ? `${ctx.target.internal_notes}\n${note}` : note,
  });
  return {
    work_order_id: updated.id,
    priority: updated.priority,
    version: updated.version,
  };
};
