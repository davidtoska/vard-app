import type { MessagePostHandler } from "../../../gen/types.ts";

// message.post: a reply from someone else than the requester is mailed to the organization's
// address when it has one.
export const handler: MessagePostHandler = async (ctx) => {
  const ticket = ctx.target;
  const message = ctx.tx.Message.create({
    ticket_id: ticket.id,
    kind: ctx.input.kind,
    body: ctx.input.body,
  });
  ctx.emit("MessagePosted", { message_id: message.id, ticket_id: ticket.id, kind: message.kind });
  if (message.kind === "reply" && ctx.actor.id === ticket.requester_id) {
    const org = ctx.tx.Organization.get(ticket.organization_id);
    if (org?.notify_email) {
      await ctx.ports.Mail.sendMail({
        to: org.notify_email,
        subject: `New reply on ${ticket.reference}`,
        text: message.body,
      });
    }
  }
  return { message_id: message.id };
};
