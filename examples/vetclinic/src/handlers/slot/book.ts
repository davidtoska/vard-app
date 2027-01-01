import type { SlotBookHandler } from "../../../gen/types.ts";

export const handler: SlotBookHandler = (ctx) => {
  if (ctx.target.taken) return ctx.fail("SlotTaken");
  const patient = ctx.tx.Patient.get(ctx.input.patient_id);
  if (!patient || (ctx.actor.role === "customer" && patient.owner_id !== ctx.actor.id)) {
    return ctx.fail("NotYourPatient");
  }
  ctx.tx.Slot.update(ctx.target.id, { taken: true });
  const appointment = ctx.tx.Appointment.create({
    clinic_id: ctx.target.clinic_id,
    patient_id: patient.id,
    vet_id: ctx.target.vet_id,
    starts_at: ctx.target.starts_at,
    duration_minutes: ctx.target.duration_minutes,
    status: "confirmed",
    complaint: ctx.input.complaint,
    service_id: ctx.input.service_id,
  });
  ctx.emit("AppointmentConfirmed", {
    appointment_id: appointment.id,
    vet_id: ctx.target.vet_id,
    starts_at: appointment.starts_at,
  });
  return { appointment_id: appointment.id };
};
