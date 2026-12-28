import type { RecordPaymentHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const recordPayment: RecordPaymentHandler = async (input, ctx) => {
  const invoice = ctx.target.invoice;
  if (invoice.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("InvoiceNotFound", 404, "Invoice not found.");
  }
  const charge = await ctx.ports.PaymentGatewayPort.charge({
    reference: input.reference_code,
    amount_cents: input.amount_cents,
    currency_code: input.currency_code ?? "NOK",
  });
  if (!charge.accepted) {
    throw new SrvDomainError("PaymentDeclined", 422, "Payment was declined by gateway.");
  }
  const payment = await ctx.tx.Payment.insert({
    tenant_id: input.tenant_id,
    customer_invoice_id: invoice.id,
    amount_cents: input.amount_cents,
    reference_code: input.reference_code,
    paid_at: new Date().toISOString(),
    created_by_id: ctx.actor.id!,
  });
  if (input.amount_cents >= invoice.total_cents) {
    await ctx.tx.CustomerInvoice.update(invoice.id, { is_paid: true });
  }
  await ctx.tx.AuditLog.insert({
    tenant_id: input.tenant_id,
    actor_user_id: ctx.actor.id,
    action: "payment.recorded",
    resource_type: "Payment",
    resource_id: payment.id,
    created_by_id: ctx.actor.id!,
  });
  await ctx.emit.PaymentRecorded({ payment_id: payment.id, amount_cents: payment.amount_cents });
  return { payment_id: payment.id, transaction_id: charge.transaction_id };
};
