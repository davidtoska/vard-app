import type { TicketScoreHandler } from "../../../gen/types.ts";

// ticket.score: Sets or clears the internal score. The assistant may do this.
//   updates Ticket (internal_score)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: TicketScoreHandler = (ctx) => {
  const ticketRow = ctx.tx.Ticket.update(ctx.target.id, {
    internal_score: ctx.input.internal_score,
  });
  return {
    version: ticketRow.version,
  };
};
