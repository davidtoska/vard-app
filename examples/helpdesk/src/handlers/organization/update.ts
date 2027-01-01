import type { OrganizationUpdateHandler } from "../../../gen/types.ts";

// organization.update: A key that is left out is not changed. notify_email can be set to null.
//   updates Organization (name, reopen_days, notify_email)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: OrganizationUpdateHandler = (ctx) => {
  const organizationRow = ctx.tx.Organization.update(ctx.target.id, {
    name: ctx.input.name,
    reopen_days: ctx.input.reopen_days,
    notify_email: ctx.input.notify_email,
  });
  return {
    version: organizationRow.version,
  };
};
