import type { AppointmentCompleteHandler } from "../../../gen/types.ts";

export const handler: AppointmentCompleteHandler = (ctx) => {
  if (ctx.target.status !== "checked_in" && !ctx.input.no_show)
    return ctx.fail("InvalidTransition");
  const row = ctx.tx.Appointment.update(ctx.target.id, {
    status: ctx.input.no_show ? "no_show" : "completed",
    internal_note: ctx.input.internal_note,
  });
  return { status: row.status };
};
