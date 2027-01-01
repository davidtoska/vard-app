import type { PatientUpdateHandler } from "../../../gen/types.ts";

// patient.update
//   updates Patient (weight_kg, allergies, deceased)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: PatientUpdateHandler = (ctx) => {
  const patientRow = ctx.tx.Patient.update(ctx.target.id, {
    weight_kg: ctx.input.weight_kg,
    allergies: ctx.input.allergies,
    deceased: ctx.input.deceased,
  });
  return {
    version: patientRow.version,
  };
};
