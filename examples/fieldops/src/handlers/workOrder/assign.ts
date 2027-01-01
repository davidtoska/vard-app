import type { WorkOrderAssignHandler } from "../../../gen/types.ts";

export const handler: WorkOrderAssignHandler = async (ctx) => {
  if (ctx.target.status === "completed" || ctx.target.status === "cancelled") {
    ctx.fail("InvalidTransition", `Kan ikke tildele en ordre i status "${ctx.target.status}".`);
  }
  const assignee = ctx.tx.User.get(ctx.input.assignee_id);
  if (!assignee?.is_active) {
    return ctx.fail("AssigneeInactive", "Valgt tekniker finnes ikke eller er inaktiv.");
  }

  const fromStatus = ctx.target.status;
  const updated = ctx.tx.WorkOrder.update(ctx.target.id, {
    assignee_id: assignee.id,
    equipment_id: ctx.input.equipment_id ?? ctx.target.equipment_id,
    estimated_cost: ctx.input.estimated_cost ?? ctx.target.estimated_cost,
    due_on: ctx.input.due_on ?? ctx.target.due_on,
    status: "assigned",
  });

  ctx.emit("WorkOrderAssigned", {
    work_order_id: updated.id,
    assignee_id: assignee.id,
    due_on: updated.due_on,
  });
  ctx.emit("WorkOrderStatusChanged", {
    work_order_id: updated.id,
    from_status: fromStatus,
    to_status: updated.status,
  });

  await ctx.ports.NotificationPort.sendAlert({
    recipient_id: assignee.id,
    channel: "push",
    message: `Ny arbeidsordre tildelt: ${updated.order_number} – ${updated.title}`,
  });

  return {
    work_order_id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
