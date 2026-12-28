import type { RegisterPatientHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const registerPatient: RegisterPatientHandler = async (input, ctx) => {
  const user = await ctx.tx.User.findById(input.user_id);
  if (!user) {
    throw new SrvDomainError("UserNotFound", 404, `User "${input.user_id}" not found.`);
  }

  const existingForUser = await ctx.tx.Patient.exists({ user_id: input.user_id });
  if (existingForUser) {
    throw new SrvDomainError(
      "PatientAlreadyExists",
      409,
      `Patient record already exists for user "${input.user_id}".`,
    );
  }

  const existingMrn = await ctx.tx.Patient.exists({ mrn: input.mrn });
  if (existingMrn) {
    throw new SrvDomainError("DuplicateMrn", 409, `MRN "${input.mrn}" is already assigned.`);
  }

  const created = await ctx.tx.Patient.insert({
    created_by_id: ctx.actor.id!,
    user_id: input.user_id,
    primary_doctor_id: input.primary_doctor_id ?? null,
    mrn: input.mrn,
    date_of_birth: input.date_of_birth,
    phone: input.phone ?? null,
    ssn_last4: input.ssn_last4 ?? null,
    insurance_provider: input.insurance_provider ?? null,
    insurance_member_id: input.insurance_member_id ?? null,
    insurance_verified: false,
    insurance_verified_at: null,
    status: "active",
  });

  await ctx.emit.PatientRegistered({
    patient_id: created.id,
    user_id: created.user_id,
    mrn: created.mrn,
  });

  return {
    patient_id: created.id,
    mrn: created.mrn,
  };
};
