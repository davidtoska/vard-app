import type { AttachmentAddHandler } from "../../../gen/types.ts";

// attachment.add
//   creates Attachment (ticket_id, file, label, internal)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: AttachmentAddHandler = (ctx) => {
  const attachmentRow = ctx.tx.Attachment.create({
    ticket_id: ctx.input.ticket_id,
    file: ctx.input.file,
    label: ctx.input.label,
    internal: ctx.input.internal,
  });
  return {
    attachment_id: attachmentRow.id,
  };
};
