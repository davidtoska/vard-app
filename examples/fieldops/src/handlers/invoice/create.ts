import type { InvoiceCreateHandler } from "../../../gen/types.ts";

// invoice.create: Oppretter faktura på en arbeidsordre, med valgfri PDF-kvittering.
//   creates Invoice (invoice_number, work_order_id, amount, tax_amount, currency, receipt_pdf)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: InvoiceCreateHandler = (ctx) => {
  const invoiceRow = ctx.tx.Invoice.create({
    invoice_number: ctx.input.invoice_number,
    work_order_id: ctx.input.work_order_id,
    amount: ctx.input.amount,
    tax_amount: ctx.input.tax_amount,
    currency: ctx.input.currency,
    receipt_pdf: ctx.input.receipt_pdf,
  });
  return {
    invoice_id: invoiceRow.id,
    version: invoiceRow.version,
  };
};
