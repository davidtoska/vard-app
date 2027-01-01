import type { TicketDeleteHandler } from "../../../gen/types.ts";

// ticket.delete: Deletes the ticket with its messages and attachments.
//   deletes Ticket
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: TicketDeleteHandler = (ctx) => {
  ctx.tx.Ticket.delete(ctx.target.id);
};
