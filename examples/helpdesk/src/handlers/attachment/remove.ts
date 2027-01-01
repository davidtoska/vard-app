import type { AttachmentRemoveHandler } from "../../../gen/types.ts";

// attachment.remove: Staff remove any attachment. Others remove their own.
//   deletes Attachment
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: AttachmentRemoveHandler = (ctx) => {
  ctx.tx.Attachment.delete(ctx.target.id);
};
