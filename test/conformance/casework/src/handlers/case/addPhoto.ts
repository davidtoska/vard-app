import type { CaseAddPhotoHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/casework/handlers.md.
export const handler: CaseAddPhotoHandler = (ctx) => ({
  photo_id: ctx.tx.CasePhoto.create(ctx.input).id,
});
