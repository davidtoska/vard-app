import type { InvoiceVoidHandler } from "../../../gen/types.ts";

export const handler: InvoiceVoidHandler = (ctx) => {
  if (ctx.tx.Payment.count({ invoice_id: ctx.target.id }) > 0) return ctx.fail("HasPayments");
  for (const line of ctx.tx.InvoiceLine.find({ invoice_id: ctx.target.id })) {
    ctx.tx.InvoiceLine.delete(line.id);
  }
  ctx.tx.Invoice.update(ctx.target.id, { status: "void", total: "0.00" });
};
