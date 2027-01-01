import type { AppointmentArriveHandler } from "../../../gen/types.ts";

export const handler: AppointmentArriveHandler = (ctx) => {
  if (ctx.target.status !== "confirmed") return ctx.fail("InvalidTransition");
  if (ctx.input.weight_kg)
    ctx.tx.Patient.update(ctx.target.patient_id, { weight_kg: ctx.input.weight_kg });
  const row = ctx.tx.Appointment.update(ctx.target.id, { status: "checked_in" });
  return { status: row.status };
};
