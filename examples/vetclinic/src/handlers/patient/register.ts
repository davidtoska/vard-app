import type { PatientRegisterHandler } from "../../../gen/types.ts";

export const handler: PatientRegisterHandler = (ctx) => {
  const forOther = ctx.input.owner_id !== undefined && ctx.input.owner_id !== ctx.actor.id;
  if (forOther && ctx.actor.role !== "receptionist") return ctx.fail("OnlyStaffCanChooseOwner");
  const patient = ctx.tx.Patient.create({
    owner_id: ctx.input.owner_id ?? ctx.actor.id,
    name: ctx.input.name,
    species: ctx.input.species,
    breed: ctx.input.breed,
    born_on: ctx.input.born_on,
    chip_number: ctx.input.chip_number,
  });
  return { patient_id: patient.id, version: patient.version };
};
