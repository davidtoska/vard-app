import type { MemberUpdateHandler } from "../../../gen/types.ts";

// member.update
//   updates Member (max_loans, blocked, staff_notes)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: MemberUpdateHandler = (ctx) => {
  ctx.tx.Member.update(ctx.target.id, {
    max_loans: ctx.input.max_loans,
    blocked: ctx.input.blocked,
    staff_notes: ctx.input.staff_notes,
  });
};
