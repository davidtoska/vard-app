import type { WorkOrderTriageHandler } from "../../../gen/types.ts";

export const handler: WorkOrderTriageHandler = (ctx) => {
  if (ctx.target.status !== "reported" && ctx.target.status !== "triaged") {
    ctx.fail("InvalidTransition", `Kan ikke triagere en ordre i status "${ctx.target.status}".`);
  }
  const fromStatus = ctx.target.status;
  const updated = ctx.tx.WorkOrder.update(ctx.target.id, {
    status: "triaged",
    priority: ctx.input.priority,
    category_id: ctx.input.category_id ?? ctx.target.category_id,
    hazard_id: ctx.input.hazard_id ?? ctx.target.hazard_id,
    triage_metadata: ctx.input.triage_metadata ?? ctx.target.triage_metadata,
  });
  ctx.emit("WorkOrderStatusChanged", {
    work_order_id: updated.id,
    from_status: fromStatus,
    to_status: updated.status,
  });
  return {
    work_order_id: updated.id,
    status: updated.status,
    priority: updated.priority,
    version: updated.version,
  };
};
