import type { CreateCustomerHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createCustomer: CreateCustomerHandler = async (input, ctx) => {
  const dup = await ctx.tx.Customer.findOne({ tenant_id: input.tenant_id, code: input.code });
  if (dup) {
    throw new SrvDomainError("CustomerCodeTaken", 409, "Customer code already exists.");
  }
  const customer = await ctx.tx.Customer.insert({
    tenant_id: input.tenant_id,
    code: input.code,
    name: input.name,
    account_owner_id: ctx.actor.id,
    credit_limit_cents: input.credit_limit_cents,
    is_active: true,
    created_by_id: ctx.actor.id!,
  });
  return { customer_id: customer.id };
};
