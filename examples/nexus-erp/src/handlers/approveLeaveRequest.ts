import type { ApproveLeaveRequestHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const approveLeaveRequest: ApproveLeaveRequestHandler = async (_input, ctx) => {
  const leave = ctx.target.leave_request;
  if (leave.status !== "submitted" && leave.status !== "draft") {
    throw new SrvDomainError(
      "InvalidState",
      409,
      "Leave request cannot be approved in this state.",
    );
  }
  const updated = await ctx.tx.LeaveRequest.update(leave.id, {
    status: "approved",
    approved_by_id: ctx.actor.id,
  });
  await ctx.tx.AuditLog.insert({
    tenant_id: leave.tenant_id,
    actor_user_id: ctx.actor.id,
    action: "leave.approved",
    resource_type: "LeaveRequest",
    resource_id: leave.id,
    created_by_id: ctx.actor.id!,
  });
  await ctx.emit.LeaveApproved({
    leave_request_id: updated.id,
    approved_by_id: ctx.actor.id!,
  });
  await ctx.ports.NotificationPort.sendEmail({
    to: "hr@nexus.test",
    subject: "Leave approved",
    body: `Leave ${updated.id} approved.`,
  });
  return {
    leave_request_id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
