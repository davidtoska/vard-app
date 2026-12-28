import type { SettleTransferHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const settleTransfer: SettleTransferHandler = async (_input, ctx) => {
  const transfer = ctx.target.transfer;
  if (transfer.status !== "approved") {
    throw new SrvDomainError(
      "InvalidTransferState",
      409,
      `Transfer "${transfer.reference_code}" must be approved before settlement (current: "${transfer.status}").`,
    );
  }

  // Lock both accounts in id order: a fixed order prevents deadlocks between opposite transfers.
  const [firstId, secondId] = [transfer.from_account_id, transfer.to_account_id].sort();
  const first = await ctx.tx.TreasuryAccount.findByIdForUpdate(firstId!);
  const second = await ctx.tx.TreasuryAccount.findByIdForUpdate(secondId!);
  const fromAccount = first?.id === transfer.from_account_id ? first : second;
  const toAccount = first?.id === transfer.to_account_id ? first : second;
  if (!fromAccount || !toAccount) {
    throw new SrvDomainError("InvalidTransferState", 409, "Transfer accounts could not be loaded.");
  }

  if (fromAccount.status !== "active" || toAccount.status !== "active") {
    throw new SrvDomainError(
      "AccountFrozen",
      409,
      "Both source and destination accounts must be active at settlement.",
    );
  }

  const now = new Date().toISOString();
  const updatedFrom = await ctx.tx.TreasuryAccount.update(fromAccount.id, {
    balance_cents: fromAccount.balance_cents - transfer.amount_cents,
    reserved_cents: Math.max(0, fromAccount.reserved_cents - transfer.amount_cents),
  });

  const updatedTo = await ctx.tx.TreasuryAccount.update(toAccount.id, {
    balance_cents: toAccount.balance_cents + transfer.amount_cents,
  });

  const recordedById =
    ctx.actor.kind === "service"
      ? (transfer.approved_by_id ?? transfer.created_by_id)
      : (ctx.actor.id ?? transfer.created_by_id);

  const journalEntry = await ctx.tx.JournalEntry.insert({
    organization_id: transfer.organization_id,
    transfer_id: transfer.id,
    entry_ref: `JE-${transfer.reference_code}`,
    description: `Double-entry settlement for transfer ${transfer.reference_code}`,
    posted_at: now,
    created_by_id: recordedById,
  });

  await ctx.tx.LedgerLine.insert({
    organization_id: transfer.organization_id,
    journal_entry_id: journalEntry.id,
    account_id: fromAccount.id,
    direction: "debit",
    amount_cents: transfer.amount_cents,
    currency: transfer.currency,
    balance_after_cents: updatedFrom.balance_cents,
    created_by_id: recordedById,
  });

  await ctx.tx.LedgerLine.insert({
    organization_id: transfer.organization_id,
    journal_entry_id: journalEntry.id,
    account_id: toAccount.id,
    direction: "credit",
    amount_cents: transfer.amount_cents,
    currency: transfer.currency,
    balance_after_cents: updatedTo.balance_cents,
    created_by_id: recordedById,
  });

  // The external payment comes last: every database constraint has been checked before money moves.
  const wire = await ctx.ports.WireSettlementPort.executeWire({
    reference_code: transfer.reference_code,
    from_account_code: fromAccount.code,
    to_account_code: toAccount.code,
    amount_cents: transfer.amount_cents,
    currency: transfer.currency,
    compliance_ref: transfer.compliance_ref,
  });

  if (!wire.accepted) {
    throw new SrvDomainError(
      "SettlementRejected",
      409,
      wire.failure_reason ?? "Wire settlement rejected by external rail.",
    );
  }

  const updatedTransfer = await ctx.tx.Transfer.update(transfer.id, {
    status: "settled",
    settlement_ref: wire.settlement_ref,
    settled_at: now,
  });

  await ctx.emit.TransferSettled({
    transfer_id: updatedTransfer.id,
    organization_id: updatedTransfer.organization_id,
    reference_code: updatedTransfer.reference_code,
    settlement_ref: wire.settlement_ref,
    amount_cents: updatedTransfer.amount_cents,
    currency: updatedTransfer.currency,
  });

  await ctx.emit.JournalPosted({
    journal_entry_id: journalEntry.id,
    transfer_id: updatedTransfer.id,
    entry_ref: journalEntry.entry_ref,
  });

  return {
    transfer_id: updatedTransfer.id,
    reference_code: updatedTransfer.reference_code,
    status: updatedTransfer.status,
    settlement_ref: wire.settlement_ref,
    journal_entry_id: journalEntry.id,
    version: updatedTransfer.version,
  };
};
