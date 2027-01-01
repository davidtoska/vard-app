import type { TreatmentRecordHandler } from "../../../gen/types.ts";

export const handler: TreatmentRecordHandler = (ctx) => {
  if (ctx.target.status !== "checked_in") return ctx.fail("NotCheckedIn");
  const treatment = ctx.tx.Treatment.create({
    appointment_id: ctx.target.id,
    patient_id: ctx.target.patient_id,
    vet_id: ctx.actor.id,
    diagnosis: ctx.input.diagnosis,
    notes: ctx.input.notes,
    attachment: ctx.input.attachment,
    follow_up_on: ctx.input.follow_up_on,
  });
  return { treatment_id: treatment.id };
};
