import type { InvoicePayHandler } from "../../../gen/types.ts";
import { fromOre, toOre } from "../../money.ts";

export const handler: InvoicePayHandler = async (ctx) => {
  if (ctx.target.status !== "issued") return ctx.fail("NotIssued");
  const left = toOre(ctx.target.total) - toOre(ctx.target.paid) - toOre(ctx.input.amount);
  if (left < 0n) return ctx.fail("TooMuch");
  const charge = await ctx.ports.PaymentGateway.charge({
    amount: ctx.input.amount,
    method: ctx.input.method,
    reference: ctx.target.number,
  });
  if (!charge.approved) return ctx.fail("Declined");
  const payment = ctx.tx.Payment.create({
    invoice_id: ctx.target.id,
    method: ctx.input.method,
    amount: ctx.input.amount,
    reference: charge.transaction_id,
  });
  const invoice = ctx.tx.Invoice.update(ctx.target.id, {
    paid: fromOre(toOre(ctx.target.paid) + toOre(ctx.input.amount)),
    status: left === 0n ? "paid" : "issued",
  });
  ctx.emit("PaymentReceived", {
    invoice_id: invoice.id,
    amount: payment.amount,
    method: payment.method,
    paid_in_full: left === 0n,
  });
  return { payment_id: payment.id, status: invoice.status, left: fromOre(left) };
};
