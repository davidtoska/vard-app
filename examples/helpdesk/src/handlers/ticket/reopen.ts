import type { TicketReopenHandler } from "../../../gen/types.ts";

// ticket.reopen: access has already checked that the ticket is resolved and that
// reopen_until has not passed.
export const handler: TicketReopenHandler = (ctx) => {
  const row = ctx.tx.Ticket.update(ctx.target.id, {
    status: "open",
    resolved_at: null,
    reopen_until: null,
  });
  return { version: row.version };
};
