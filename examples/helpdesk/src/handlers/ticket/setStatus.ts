import type { TicketSetStatusHandler, TicketStatus } from "../../../gen/types.ts";

const NEXT: Record<TicketStatus, TicketStatus[]> = {
  open: ["pending", "resolved"],
  pending: ["open", "resolved"],
  resolved: ["closed"],
  closed: [],
};

// ticket.setStatus: only the steps in NEXT. Resolving sets the time, and how long the ticket
// can be opened again. ticket.reopen takes a resolved ticket back.
export const handler: TicketSetStatusHandler = async (ctx) => {
  const ticket = ctx.target;
  const { status } = ctx.input;
  if (!NEXT[ticket.status].includes(status)) {
    return ctx.fail(
      "InvalidTransition",
      `A ticket that is ${ticket.status} cannot become ${status}.`,
    );
  }
  if (status !== "resolved") {
    const row = ctx.tx.Ticket.update(ticket.id, { status });
    return { version: row.version, status: row.status };
  }
  const org = ctx.tx.Organization.get(ticket.organization_id);
  const days = org?.reopen_days ?? 0;
  const row = ctx.tx.Ticket.update(ticket.id, {
    status,
    resolved_at: ctx.now,
    reopen_until: new Date(Date.parse(ctx.now) + days * 86_400_000).toISOString(),
  });
  ctx.emit("TicketResolved", { ticket_id: ticket.id, hours_spent: row.hours_spent });
  const requester = ctx.tx.User.get(ticket.requester_id);
  if (requester) {
    await ctx.ports.Mail.sendMail({
      to: requester.email,
      subject: `${ticket.reference} is resolved`,
      text: ticket.title,
    });
  }
  return { version: row.version, status: row.status };
};
