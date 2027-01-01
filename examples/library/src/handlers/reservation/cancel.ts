import type { ReservationCancelHandler } from "../../../gen/types.ts";

export const handler: ReservationCancelHandler = (ctx) => {
  ctx.tx.Reservation.update(ctx.target.id, { status: "cancelled" });
};
