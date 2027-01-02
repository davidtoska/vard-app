import type { UserSetRoleHandler } from "../../../gen/types.ts";

// user.setRole
//   updates User (role)
//
// Step 4: what the command does. This file is yours.
// The role is read from the stored User on every request, so it holds from the next one.
export const handler: UserSetRoleHandler = (ctx) => {
  ctx.tx.User.update(ctx.target.id, {
    role: ctx.input.role,
  });
};
