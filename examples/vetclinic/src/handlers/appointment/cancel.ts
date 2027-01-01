import type { AppointmentCancelHandler } from "../../../gen/types.ts";

export const handler: AppointmentCancelHandler = (ctx) => {
  if (!["requested", "confirmed"].includes(ctx.target.status)) return ctx.fail("InvalidTransition");
  const owner = ctx.tx.Patient.get(ctx.target.patient_id)?.owner_id === ctx.actor.id;
  const hoursLeft = (Date.parse(ctx.target.starts_at) - Date.parse(ctx.now)) / 3_600_000;
  if (owner && hoursLeft < 24) return ctx.fail("TooLate", "Ring klinikken.");
  const row = ctx.tx.Appointment.update(ctx.target.id, {
    status: "cancelled",
    cancelled_reason: ctx.input.reason,
  });
  ctx.emit("AppointmentCancelled", { appointment_id: row.id, by_owner: owner });
  return { status: row.status };
};
