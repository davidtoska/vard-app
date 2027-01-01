import type { ReservationPlaceHandler } from "../../../gen/types.ts";

// The caller reserves for themselves: the member is found from who is calling.
export const handler: ReservationPlaceHandler = (ctx) => {
  const [member] = ctx.tx.Member.find({ user_id: ctx.actor.id }, { limit: 1 });
  if (!member) return ctx.fail("NotAMember");
  const waiting = ctx.tx.Reservation.count({
    book_id: ctx.target.id,
    member_id: member.id,
    status: "waiting",
  });
  if (waiting > 0) return ctx.fail("AlreadyReserved");
  const reservation = ctx.tx.Reservation.create({
    book_id: ctx.target.id,
    member_id: member.id,
    branch_id: ctx.input.branch_id,
    reserved_at: ctx.now,
  });
  return { reservation_id: reservation.id };
};
