import type { PrescribeMedicationHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const prescribeMedication: PrescribeMedicationHandler = async (input, ctx) => {
  const encounter = await ctx.tx.Encounter.findById(input.encounter_id);
  if (!encounter) {
    throw new SrvDomainError(
      "EncounterNotFound",
      404,
      `Encounter "${input.encounter_id}" not found.`,
    );
  }
  if (encounter.status === "closed") {
    throw new SrvDomainError(
      "EncounterClosed",
      409,
      `Cannot prescribe medication on closed encounter "${input.encounter_id}".`,
    );
  }

  const created = await ctx.tx.Prescription.insert({
    created_by_id: ctx.actor.id!,
    encounter_id: encounter.id,
    patient_id: encounter.patient_id,
    prescribed_by_id: ctx.actor.id!,
    medication_name: input.medication_name,
    dosage: input.dosage,
    frequency: input.frequency,
    quantity: input.quantity,
    refills_remaining: input.refills_remaining,
    status: "active",
    instructions: input.instructions ?? null,
  });

  return {
    prescription_id: created.id,
    status: created.status,
  };
};
