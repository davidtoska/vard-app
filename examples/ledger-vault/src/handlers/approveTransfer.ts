import type { ApproveTransferHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const approveTransfer: ApproveTransferHandler = async (input, ctx) => {
  const transfer = ctx.target.transfer;
  if (transfer.status !== "pending_approval") {
    throw new SrvDomainError(
      "InvalidTransferState",
      409,
      `Transfer "${transfer.reference_code}" cannot be approved from state "${transfer.status}".`,
    );
  }

  const now = new Date().toISOString();
  const updated = await ctx.tx.Transfer.update(transfer.id, {
    status: "approved",
    approved_by_id: ctx.actor.id,
    approved_at: now,
  });

  await ctx.tx.ApprovalRecord.insert({
    organization_id: transfer.organization_id,
    transfer_id: transfer.id,
    approver_id: ctx.actor.id!,
    decision: "approved",
    comment: input.comment ?? null,
    decided_at: now,
    created_by_id: ctx.actor.id!,
  });

  await ctx.emit.TransferApproved({
    transfer_id: transfer.id,
    organization_id: transfer.organization_id,
    reference_code: transfer.reference_code,
    approver_id: ctx.actor.id!,
  });

  return {
    transfer_id: updated.id,
    reference_code: updated.reference_code,
    status: updated.status,
    version: updated.version,
  };
};
