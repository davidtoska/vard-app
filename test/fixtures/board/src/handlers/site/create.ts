import type { SiteCreateHandler } from "../../../gen/types.ts";

// site.create
//   creates Site (name)
//
// This file is yours. vard-app wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that creates a Site from the input. Check that it is what you want.
export const handler: SiteCreateHandler = (ctx) => {
  const siteRow = ctx.tx.Site.create({
    name: ctx.input.name,
  });
  return {
    site_id: siteRow.id,
  };
};
