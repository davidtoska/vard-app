import type { OpenSupportTicketHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const openSupportTicket: OpenSupportTicketHandler = async (input, ctx) => {
  const dup = await ctx.tx.SupportTicket.findOne({
    tenant_id: input.tenant_id,
    ticket_number: input.ticket_number,
  });
  if (dup) {
    throw new SrvDomainError("TicketNumberTaken", 409, "Ticket number already exists.");
  }
  const ticket = await ctx.tx.SupportTicket.insert({
    tenant_id: input.tenant_id,
    ticket_number: input.ticket_number,
    subject: input.subject,
    status: "open",
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.TicketComment.insert({
    tenant_id: input.tenant_id,
    ticket_id: ticket.id,
    author_id: ctx.actor.id!,
    body: input.initial_comment,
    is_internal: input.is_internal,
    created_by_id: ctx.actor.id!,
  });
  return { ticket_id: ticket.id, status: ticket.status };
};
