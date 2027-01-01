import type { DistrictAddMemberHandler } from "../../../gen/types.ts";

export const handler: DistrictAddMemberHandler = (ctx) => {
  const user = ctx.tx.User.get(ctx.input.user_id);
  if (!user) ctx.fail("MemberAlreadyExists", "Brukeren finnes ikke i systemet.");
  const existing = ctx.tx.DistrictMember.find({
    district_id: ctx.target.id,
    user_id: ctx.input.user_id,
  });
  if (existing.length > 0) {
    ctx.fail("MemberAlreadyExists", "Brukeren er allerede medlem av dette driftsområdet.");
  }
  const member = ctx.tx.DistrictMember.create({
    district_id: ctx.target.id,
    user_id: ctx.input.user_id,
    can_dispatch: ctx.input.can_dispatch,
  });
  return { member_id: member.id };
};
