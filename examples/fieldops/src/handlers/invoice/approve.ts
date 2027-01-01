import type { InvoiceApproveHandler } from "../../../gen/types.ts";
import { addDecimal } from "../../decimals.ts";

export const handler: InvoiceApproveHandler = async (ctx) => {
  if (ctx.target.status !== "draft" && ctx.target.status !== "submitted") {
    ctx.fail("InvalidInvoiceState", `Faktura i status "${ctx.target.status}" kan ikke godkjennes.`);
  }
  const gross = addDecimal(ctx.target.amount, ctx.target.tax_amount, 2);
  const payout = await ctx.ports.PaymentPort.schedulePayout({
    invoice_number: ctx.target.invoice_number,
    amount: gross,
    currency: ctx.target.currency,
  });

  const updated = ctx.tx.Invoice.update(ctx.target.id, {
    status: "approved",
    approved_by_id: ctx.actor.id,
  });

  ctx.emit("InvoiceApproved", {
    invoice_id: updated.id,
    invoice_number: updated.invoice_number,
    reference: payout.reference,
  });

  return {
    invoice_id: updated.id,
    status: updated.status,
    payout_reference: payout.reference,
    version: updated.version,
  };
};
