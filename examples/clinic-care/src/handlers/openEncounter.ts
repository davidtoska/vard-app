import type { OpenEncounterHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const openEncounter: OpenEncounterHandler = async (input, ctx) => {
  const patient = await ctx.tx.Patient.findById(input.patient_id);
  if (!patient) {
    throw new SrvDomainError("PatientNotFound", 404, `Patient "${input.patient_id}" not found.`);
  }

  if (input.appointment_id) {
    const appt = await ctx.tx.Appointment.findById(input.appointment_id);
    if (!appt) {
      throw new SrvDomainError(
        "AppointmentNotFound",
        404,
        `Appointment "${input.appointment_id}" not found.`,
      );
    }
  }

  const doctor = await ctx.tx.User.findById(input.doctor_id);
  if (!doctor) {
    throw new SrvDomainError("DoctorNotFound", 404, `Doctor "${input.doctor_id}" not found.`);
  }

  const created = await ctx.tx.Encounter.insert({
    created_by_id: ctx.actor.id!,
    patient_id: input.patient_id,
    appointment_id: input.appointment_id ?? null,
    doctor_id: input.doctor_id,
    nurse_id: input.nurse_id ?? null,
    status: "open",
    chief_complaint: input.chief_complaint,
    diagnosis: input.diagnosis ?? null,
    clinical_notes: input.clinical_notes ?? null,
    started_at: new Date().toISOString(),
    closed_at: null,
  });

  await ctx.emit.EncounterOpened({
    encounter_id: created.id,
    patient_id: created.patient_id,
    doctor_id: created.doctor_id,
  });

  return {
    encounter_id: created.id,
    status: created.status,
  };
};
