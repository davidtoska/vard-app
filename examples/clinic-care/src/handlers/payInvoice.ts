import type { PayInvoiceHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const payInvoice: PayInvoiceHandler = async (_input, ctx) => {
  const invoice = ctx.target.invoice;
  if (invoice.status === "paid") {
    throw new SrvDomainError(
      "InvoiceAlreadyPaid",
      409,
      `Invoice "${invoice.id}" has already been paid.`,
    );
  }

  if (invoice.status !== "issued") {
    throw new SrvDomainError(
      "InvoiceNotPayable",
      409,
      `Invoice "${invoice.id}" is ${invoice.status} and cannot be paid.`,
    );
  }

  const paidAt = new Date().toISOString();
  const updated = await ctx.tx.Invoice.update(invoice.id, {
    status: "paid",
    paid_at: paidAt,
  });

  await ctx.emit.InvoicePaid({
    invoice_id: updated.id,
    amount_cents: updated.amount_cents,
    paid_at: paidAt,
  });

  return {
    invoice_id: updated.id,
    status: updated.status,
    paid_at: paidAt,
    version: updated.version,
  };
};
