import type { TicketOpenHandler } from "../../../gen/types.ts";

// ticket.open: the ticket gets the next reference of its organization, and a due time from the
// SLA policy of its priority when the caller gave none.
export const handler: TicketOpenHandler = async (ctx) => {
  const org = ctx.target;
  const counter = org.ticket_counter + 1;
  ctx.tx.Organization.update(org.id, { ticket_counter: counter });
  const reference = `${org.ticket_prefix}-${counter}`;

  let due_at = ctx.input.due_at ?? null;
  if (ctx.input.due_at === undefined) {
    const [policy] = ctx.tx.SlaPolicy.find(
      { organization_id: org.id, priority: ctx.input.priority },
      { limit: 1 },
    );
    if (policy) {
      due_at = new Date(Date.parse(ctx.now) + policy.response_minutes * 60_000).toISOString();
    }
  }

  const ticket = ctx.tx.Ticket.create({
    organization_id: org.id,
    requester_id: ctx.actor.id,
    reference,
    title: ctx.input.title,
    channel: ctx.input.channel,
    priority: ctx.input.priority,
    category_id: ctx.input.category_id,
    due_at,
  });
  ctx.tx.Message.create({ ticket_id: ticket.id, kind: "reply", body: ctx.input.body });
  ctx.emit("TicketOpened", { ticket_id: ticket.id, organization_id: org.id, reference });
  if (org.notify_email) {
    await ctx.ports.Mail.sendMail({
      to: org.notify_email,
      subject: `New ticket ${reference}`,
      text: ctx.input.title,
    });
  }
  return { ticket_id: ticket.id, reference, due_at: ticket.due_at };
};
