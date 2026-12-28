import type { RejectTransferHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const rejectTransfer: RejectTransferHandler = async (input, ctx) => {
  const transfer = ctx.target.transfer;
  if (transfer.status !== "pending_approval") {
    throw new SrvDomainError(
      "InvalidTransferState",
      409,
      `Transfer "${transfer.reference_code}" cannot be rejected from state "${transfer.status}".`,
    );
  }

  const now = new Date().toISOString();
  const fromAccount = await ctx.tx.TreasuryAccount.findById(transfer.from_account_id);
  if (fromAccount) {
    await ctx.tx.TreasuryAccount.update(fromAccount.id, {
      reserved_cents: Math.max(0, fromAccount.reserved_cents - transfer.amount_cents),
    });
  }

  const updated = await ctx.tx.Transfer.update(transfer.id, {
    status: "rejected",
    approved_by_id: ctx.actor.id,
    approved_at: now,
    rejected_reason: input.reason,
  });

  await ctx.tx.ApprovalRecord.insert({
    organization_id: transfer.organization_id,
    transfer_id: transfer.id,
    approver_id: ctx.actor.id!,
    decision: "rejected",
    comment: input.reason,
    decided_at: now,
    created_by_id: ctx.actor.id!,
  });

  await ctx.emit.TransferRejected({
    transfer_id: transfer.id,
    organization_id: transfer.organization_id,
    reference_code: transfer.reference_code,
    approver_id: ctx.actor.id!,
    reason: input.reason,
  });

  return {
    transfer_id: updated.id,
    reference_code: updated.reference_code,
    status: updated.status,
    version: updated.version,
  };
};
