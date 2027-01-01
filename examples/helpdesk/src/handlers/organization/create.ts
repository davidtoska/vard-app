import type { OrganizationCreateHandler } from "../../../gen/types.ts";

// organization.create
//   creates Organization (name, slug, ticket_prefix, reopen_days, notify_email)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: OrganizationCreateHandler = (ctx) => {
  const organizationRow = ctx.tx.Organization.create({
    name: ctx.input.name,
    slug: ctx.input.slug,
    ticket_prefix: ctx.input.ticket_prefix,
    reopen_days: ctx.input.reopen_days,
    notify_email: ctx.input.notify_email,
  });
  return {
    organization_id: organizationRow.id,
    version: organizationRow.version,
  };
};
