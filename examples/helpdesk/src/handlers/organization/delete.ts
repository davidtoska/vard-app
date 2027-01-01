import type { OrganizationDeleteHandler } from "../../../gen/types.ts";

// organization.delete: Deletes the organization with its members, policies and tickets. Teams stop it.
//   deletes Organization
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: OrganizationDeleteHandler = (ctx) => {
  ctx.tx.Organization.delete(ctx.target.id);
};
