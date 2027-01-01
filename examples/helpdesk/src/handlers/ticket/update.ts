import type { TicketUpdateHandler } from "../../../gen/types.ts";

// ticket.update: A key that is left out is not changed.
//   updates Ticket (subject, priority, due_at, category_id)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: TicketUpdateHandler = (ctx) => {
  const ticketRow = ctx.tx.Ticket.update(ctx.target.id, {
    title: ctx.input.title,
    priority: ctx.input.priority,
    due_at: ctx.input.due_at,
    category_id: ctx.input.category_id,
  });
  return {
    version: ticketRow.version,
  };
};
