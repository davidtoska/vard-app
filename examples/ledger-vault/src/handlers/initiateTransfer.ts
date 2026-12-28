import type { InitiateTransferHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const initiateTransfer: InitiateTransferHandler = async (input, ctx) => {
  const source = await ctx.tx.TreasuryAccount.findOne({
    code: input.from_account_code,
  });
  // Lock before reading the balance, so two transfers cannot reserve the same money.
  const fromAccount = source && (await ctx.tx.TreasuryAccount.findByIdForUpdate(source.id));
  if (!fromAccount || fromAccount.organization_id !== input.organization_id) {
    throw new SrvDomainError(
      "AccountNotFound",
      404,
      `Source account "${input.from_account_code}" not found in organization.`,
    );
  }

  const toAccount = await ctx.tx.TreasuryAccount.findOne({
    code: input.to_account_code,
  });
  if (!toAccount || toAccount.organization_id !== input.organization_id) {
    throw new SrvDomainError(
      "AccountNotFound",
      404,
      `Destination account "${input.to_account_code}" not found in organization.`,
    );
  }

  if (fromAccount.id === toAccount.id) {
    throw new SrvDomainError(
      "SameAccountTransfer",
      422,
      "Source and destination accounts must be distinct.",
    );
  }

  if (fromAccount.status !== "active" || toAccount.status !== "active") {
    throw new SrvDomainError(
      "AccountFrozen",
      409,
      "Both source and destination accounts must be active.",
    );
  }

  if (fromAccount.currency !== input.currency || toAccount.currency !== input.currency) {
    throw new SrvDomainError(
      "CurrencyMismatch",
      422,
      "Transfer currency must match both source and destination accounts.",
    );
  }

  const available = fromAccount.balance_cents - fromAccount.reserved_cents;
  if (available < input.amount_cents) {
    throw new SrvDomainError(
      "InsufficientFunds",
      409,
      `Insufficient available balance (${available} < ${input.amount_cents}).`,
    );
  }

  let counterpartyCode: string | null = null;
  if (input.counterparty_id) {
    const cp = await ctx.tx.Counterparty.findById(input.counterparty_id);
    if (!cp || cp.organization_id !== input.organization_id) {
      throw new SrvDomainError(
        "CounterpartyNotFound",
        404,
        "Counterparty not found in organization.",
      );
    }
    counterpartyCode = cp.code;
  }

  const screening = await ctx.ports.ComplianceCheckPort.screenTransfer({
    reference_code: input.reference_code,
    organization_id: input.organization_id,
    from_account_code: fromAccount.code,
    to_account_code: toAccount.code,
    amount_cents: input.amount_cents,
    currency: input.currency,
    counterparty_code: counterpartyCode,
  });

  if (screening.verdict === "blocked") {
    throw new SrvDomainError(
      "ComplianceBlocked",
      409,
      screening.notes ?? `Transfer blocked by compliance screening (${screening.screening_ref}).`,
    );
  }

  const transfer = await ctx.tx.Transfer.insert({
    organization_id: input.organization_id,
    reference_code: input.reference_code,
    from_account_id: fromAccount.id,
    to_account_id: toAccount.id,
    counterparty_id: input.counterparty_id ?? null,
    amount_cents: input.amount_cents,
    currency: input.currency,
    memo: input.memo ?? null,
    purpose_id: input.purpose_id ?? null,
    status: "pending_approval",
    requires_dual_control: true,
    compliance_ref: screening.screening_ref,
    settlement_ref: null,
    approved_by_id: null,
    approved_at: null,
    settled_at: null,
    rejected_reason: null,
    created_by_id: ctx.actor.id!,
  });

  await ctx.tx.ComplianceScreening.insert({
    organization_id: input.organization_id,
    transfer_id: transfer.id,
    screening_ref: screening.screening_ref,
    verdict: screening.verdict,
    risk_score: screening.risk_score,
    notes: screening.notes ?? null,
    created_by_id: ctx.actor.id!,
  });

  await ctx.tx.TreasuryAccount.update(fromAccount.id, {
    reserved_cents: fromAccount.reserved_cents + input.amount_cents,
  });

  await ctx.emit.TransferInitiated({
    transfer_id: transfer.id,
    organization_id: transfer.organization_id,
    reference_code: transfer.reference_code,
    amount_cents: transfer.amount_cents,
    currency: transfer.currency,
  });

  await ctx.emit.ComplianceScreened({
    transfer_id: transfer.id,
    screening_ref: screening.screening_ref,
    verdict: screening.verdict,
    risk_score: screening.risk_score,
  });

  return {
    transfer_id: transfer.id,
    reference_code: transfer.reference_code,
    status: transfer.status,
    screening_ref: screening.screening_ref,
    verdict: screening.verdict,
  };
};
