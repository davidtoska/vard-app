import type { WorkOrderStatus, WorkOrderTransitionHandler } from "../../../gen/types.ts";

const ALLOWED: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  reported: ["triaged", "assigned", "cancelled"],
  triaged: ["assigned", "cancelled"],
  assigned: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export const handler: WorkOrderTransitionHandler = (ctx) => {
  const fromStatus = ctx.target.status;
  const toStatus = ctx.input.status;
  if (!ALLOWED[fromStatus].includes(toStatus)) {
    ctx.fail("InvalidTransition", `Ugyldig overgang fra "${fromStatus}" til "${toStatus}".`);
  }
  const summary = ctx.input.resolution_summary ?? ctx.target.resolution_summary;
  if (toStatus === "completed" && !summary) {
    ctx.fail("ResolutionRequired", "Ferdigstilling krever en kort oppsummering av løsningen.");
  }
  const updated = ctx.tx.WorkOrder.update(ctx.target.id, {
    status: toStatus,
    resolution_summary: summary,
    internal_notes: ctx.input.internal_notes ?? ctx.target.internal_notes,
    is_public: toStatus === "cancelled" ? false : ctx.target.is_public,
  });
  ctx.emit("WorkOrderStatusChanged", {
    work_order_id: updated.id,
    from_status: fromStatus,
    to_status: updated.status,
  });
  return {
    work_order_id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
