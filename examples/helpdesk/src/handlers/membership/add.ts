import type { MembershipAddHandler } from "../../../gen/types.ts";

// membership.add
//   creates Membership (organization_id, user_id, member_role)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: MembershipAddHandler = (ctx) => {
  const membershipRow = ctx.tx.Membership.create({
    organization_id: ctx.input.organization_id,
    user_id: ctx.input.user_id,
    member_role: ctx.input.member_role,
  });
  return {
    membership_id: membershipRow.id,
  };
};
