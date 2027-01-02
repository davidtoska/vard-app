import type { UserCreateHandler } from "../../../gen/types.ts";

// user.create
//   creates User (name, email, role)
//
// Step 4: what the command does. This file is yours.
// The user cannot sign in yet: an admin invites them in Accounts, or with "npm run user invite".
export const handler: UserCreateHandler = (ctx) => {
  const userRow = ctx.tx.User.create({
    name: ctx.input.name,
    email: ctx.input.email,
    role: ctx.input.role,
  });
  return {
    user_id: userRow.id,
  };
};
