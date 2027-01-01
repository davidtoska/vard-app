import type { MemberRegisterHandler } from "../../../gen/types.ts";
import { dayOf } from "../../lib/dates.ts";

export const handler: MemberRegisterHandler = (ctx) => {
  if (!ctx.tx.User.get(ctx.input.user_id)) return ctx.fail("UserNotFound");
  const member = ctx.tx.Member.create({
    user_id: ctx.input.user_id,
    card_number: ctx.input.card_number,
    joined_on: dayOf(ctx.now),
    max_loans: ctx.input.max_loans,
  });
  return { member_id: member.id };
};
