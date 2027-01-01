import type { AppointmentConfirmHandler } from "../../../gen/types.ts";

export const handler: AppointmentConfirmHandler = (ctx) => {
  if (ctx.target.status !== "requested") return ctx.fail("InvalidTransition");
  const works = ctx.tx.ClinicStaff.count({
    clinic_id: ctx.target.clinic_id,
    user_id: ctx.input.vet_id,
    staff_role: "vet",
  });
  if (works === 0) return ctx.fail("VetNotAtClinic");
  const busy = ctx.tx.Appointment.count({
    vet_id: ctx.input.vet_id,
    starts_at: ctx.target.starts_at,
    status: { in: ["confirmed", "checked_in"] },
  });
  if (busy > 0) return ctx.fail("VetBusy");
  const row = ctx.tx.Appointment.update(ctx.target.id, {
    vet_id: ctx.input.vet_id,
    status: "confirmed",
  });
  ctx.emit("AppointmentConfirmed", {
    appointment_id: row.id,
    vet_id: ctx.input.vet_id,
    starts_at: row.starts_at,
  });
  return { status: row.status, version: row.version };
};
