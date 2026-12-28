import type { IssueCustomerInvoiceHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const issueCustomerInvoice: IssueCustomerInvoiceHandler = async (input, ctx) => {
  const customer = await ctx.tx.Customer.findById(input.customer_id);
  if (!customer || customer.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("CustomerNotFound", 404, "Customer not found.");
  }
  const inv = await ctx.tx.CustomerInvoice.insert({
    tenant_id: input.tenant_id,
    customer_id: customer.id,
    invoice_number: input.invoice_number,
    total_cents: input.total_cents,
    due_at: input.due_at,
    is_paid: false,
    created_by_id: ctx.actor.id!,
  });
  return { invoice_id: inv.id };
};
