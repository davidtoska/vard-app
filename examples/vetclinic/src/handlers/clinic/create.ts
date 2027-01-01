import type { ClinicCreateHandler } from "../../../gen/types.ts";

// clinic.create
//   creates Clinic (code, name, city, opens_at, closes_at)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: ClinicCreateHandler = (ctx) => {
  const clinicRow = ctx.tx.Clinic.create({
    code: ctx.input.code,
    name: ctx.input.name,
    city: ctx.input.city,
    opens_at: ctx.input.opens_at,
    closes_at: ctx.input.closes_at,
  });
  return {
    clinic_id: clinicRow.id,
  };
};
