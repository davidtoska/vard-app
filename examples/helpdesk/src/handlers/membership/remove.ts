import type { MembershipRemoveHandler } from "../../../gen/types.ts";

// membership.remove
//   deletes Membership
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: MembershipRemoveHandler = (ctx) => {
  ctx.tx.Membership.delete(ctx.target.id);
};
