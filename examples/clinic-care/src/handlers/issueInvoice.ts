import type { IssueInvoiceHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const issueInvoice: IssueInvoiceHandler = async (input, ctx) => {
  const patient = await ctx.tx.Patient.findById(input.patient_id);
  if (!patient) {
    throw new SrvDomainError("PatientNotFound", 404, `Patient "${input.patient_id}" not found.`);
  }

  if (input.encounter_id) {
    const encounter = await ctx.tx.Encounter.findById(input.encounter_id);
    if (!encounter) {
      throw new SrvDomainError(
        "EncounterNotFound",
        404,
        `Encounter "${input.encounter_id}" not found.`,
      );
    }
  }

  const insuranceCovered = input.insurance_covered_cents ?? 0;
  if (insuranceCovered > input.amount_cents) {
    throw new SrvDomainError(
      "InvalidAmount",
      422,
      "insurance_covered_cents cannot exceed amount_cents.",
    );
  }

  const existsNum = await ctx.tx.Invoice.exists({ invoice_number: input.invoice_number });
  if (existsNum) {
    throw new SrvDomainError(
      "DuplicateInvoiceNumber",
      409,
      `Invoice number "${input.invoice_number}" already exists.`,
    );
  }

  const created = await ctx.tx.Invoice.insert({
    created_by_id: ctx.actor.id!,
    patient_id: input.patient_id,
    encounter_id: input.encounter_id ?? null,
    invoice_number: input.invoice_number,
    status: "issued",
    amount_cents: input.amount_cents,
    insurance_covered_cents: insuranceCovered,
    due_at: input.due_at ?? null,
    paid_at: null,
  });

  return {
    invoice_id: created.id,
    status: created.status,
  };
};
