import type { ResolveSupportTicketHandler } from "../../gen/handlers.js";

export const resolveSupportTicket: ResolveSupportTicketHandler = async (_input, ctx) => {
  const ticket = ctx.target.ticket;
  const updated = await ctx.tx.SupportTicket.update(ticket.id, { status: "resolved" });
  await ctx.emit.TicketResolved({ ticket_id: updated.id, tenant_id: updated.tenant_id });
  return {
    ticket_id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
