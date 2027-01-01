import type { AppointmentRequestHandler } from "../../../gen/types.ts";

export const handler: AppointmentRequestHandler = (ctx) => {
  if (ctx.target.deceased) return ctx.fail("PatientDeceased");
  if (ctx.input.starts_at <= ctx.now) return ctx.fail("InThePast");
  const clinic = ctx.tx.Clinic.get(ctx.input.clinic_id);
  const hour = new Date(ctx.input.starts_at).getUTCHours();
  if (!clinic || hour < clinic.opens_at || hour >= clinic.closes_at) {
    return ctx.fail("OutsideOpeningHours");
  }
  const appointment = ctx.tx.Appointment.create({
    clinic_id: clinic.id,
    patient_id: ctx.target.id,
    starts_at: ctx.input.starts_at,
    duration_minutes: ctx.input.duration_minutes,
    complaint: ctx.input.complaint,
    service_id: ctx.input.service_id,
  });
  return { appointment_id: appointment.id, status: appointment.status };
};
