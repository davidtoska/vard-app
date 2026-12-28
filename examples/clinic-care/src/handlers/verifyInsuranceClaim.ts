import type { VerifyInsuranceClaimHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const verifyInsuranceClaim: VerifyInsuranceClaimHandler = async (input, ctx) => {
  const invoice = await ctx.tx.Invoice.findById(input.invoice_id);
  if (!invoice) {
    throw new SrvDomainError("InvoiceNotFound", 404, `Invoice "${input.invoice_id}" not found.`);
  }

  if (input.claimed_cents > invoice.amount_cents) {
    throw new SrvDomainError(
      "InvalidClaimAmount",
      422,
      "Claimed amount cannot exceed invoice total.",
    );
  }

  const result = await ctx.ports.InsuranceVerifyPort.verifyEligibility({
    member_id: input.member_id,
    payer_name: input.payer_name,
    service_date: input.service_date,
  });

  if (!result.eligible) {
    throw new SrvDomainError(
      "InsuranceIneligible",
      409,
      result.reason ?? "Insurance eligibility verification failed.",
    );
  }

  const approvedCents = Math.max(
    0,
    Math.min(input.claimed_cents, invoice.amount_cents - result.copay_cents),
  );
  const now = new Date().toISOString();

  const claim = await ctx.tx.InsuranceClaim.insert({
    created_by_id: ctx.actor.id!,
    invoice_id: invoice.id,
    patient_id: invoice.patient_id,
    payer_name: input.payer_name,
    member_id: input.member_id,
    claimed_cents: input.claimed_cents,
    approved_cents: approvedCents,
    status: "verified",
    external_ref: result.reference_code,
    checked_at: now,
  });

  await ctx.tx.Invoice.update(invoice.id, {
    insurance_covered_cents: approvedCents,
  });

  await ctx.emit.InsuranceClaimVerified({
    claim_id: claim.id,
    invoice_id: invoice.id,
    status: claim.status,
    external_ref: claim.external_ref,
  });

  return {
    claim_id: claim.id,
    status: claim.status,
    approved_cents: claim.approved_cents,
    external_ref: claim.external_ref,
  };
};
