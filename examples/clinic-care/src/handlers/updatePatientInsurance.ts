import type { UpdatePatientInsuranceHandler } from "../../gen/handlers.js";

export const updatePatientInsurance: UpdatePatientInsuranceHandler = async (input, ctx) => {
  const updated = await ctx.tx.Patient.update(ctx.target.patient.id, {
    insurance_provider: input.insurance_provider,
    insurance_member_id: input.insurance_member_id,
    insurance_verified: false,
    insurance_verified_at: null,
  });

  return {
    patient_id: updated.id,
    version: updated.version,
  };
};
