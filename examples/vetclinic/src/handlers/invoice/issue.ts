import type { InvoiceIssueHandler } from "../../../gen/types.ts";

export const handler: InvoiceIssueHandler = async (ctx) => {
  if (ctx.target.status !== "draft") return ctx.fail("NotDraft");
  if (ctx.target.total === "0.00") return ctx.fail("Empty");
  const invoice = ctx.tx.Invoice.update(ctx.target.id, {
    status: "issued",
    due_on: ctx.input.due_on,
  });
  const customer = ctx.tx.User.get(invoice.customer_id);
  if (customer?.phone) {
    await ctx.ports.Sms.send({
      to: customer.phone,
      text: `Faktura ${invoice.number} på kr ${invoice.total} forfaller ${invoice.due_on}.`,
    });
  }
  ctx.emit("InvoiceIssued", {
    invoice_id: invoice.id,
    number: invoice.number,
    total: invoice.total,
  });
  return { status: invoice.status };
};
