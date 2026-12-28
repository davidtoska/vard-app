import type { RegisterCounterpartyHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const registerCounterparty: RegisterCounterpartyHandler = async (input, ctx) => {
  const org = await ctx.tx.Organization.findById(input.organization_id);
  if (!org) {
    throw new SrvDomainError("OrgNotFound", 404, "Organization not found.");
  }

  const dup = await ctx.tx.Counterparty.exists({ code: input.code });
  if (dup) {
    throw new SrvDomainError(
      "DuplicateCounterpartyCode",
      409,
      `Counterparty code "${input.code}" already exists.`,
    );
  }

  const cp = await ctx.tx.Counterparty.insert({
    organization_id: input.organization_id,
    code: input.code,
    name: input.name,
    routing_code: input.routing_code,
    account_number_last4: input.account_number_last4,
    country: input.country,
    bank_iban: input.bank_iban,
    risk_tier: input.risk_tier ?? "low",
    verified: false,
    category_id: input.category_id ?? null,
    created_by_id: ctx.actor.id!,
  });

  await ctx.emit.CounterpartyRegistered({
    counterparty_id: cp.id,
    organization_id: cp.organization_id,
    code: cp.code,
    risk_tier: cp.risk_tier,
  });

  return {
    counterparty_id: cp.id,
    code: cp.code,
  };
};
