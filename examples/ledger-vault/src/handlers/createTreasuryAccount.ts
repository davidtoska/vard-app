import type { CreateTreasuryAccountHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createTreasuryAccount: CreateTreasuryAccountHandler = async (input, ctx) => {
  const org = await ctx.tx.Organization.findById(input.organization_id);
  if (!org) {
    throw new SrvDomainError("OrgNotFound", 404, "Organization not found.");
  }

  const legalEntity = await ctx.tx.LegalEntity.findById(input.legal_entity_id);
  if (!legalEntity || legalEntity.organization_id !== input.organization_id) {
    throw new SrvDomainError("LegalEntityNotFound", 404, "Legal entity not found in organization.");
  }

  const dup = await ctx.tx.TreasuryAccount.exists({ code: input.code });
  if (dup) {
    throw new SrvDomainError(
      "DuplicateAccountCode",
      409,
      `Treasury account code "${input.code}" already exists.`,
    );
  }

  const account = await ctx.tx.TreasuryAccount.insert({
    organization_id: input.organization_id,
    legal_entity_id: input.legal_entity_id,
    code: input.code,
    name: input.name,
    currency: input.currency,
    account_type: input.account_type,
    balance_cents: input.initial_balance_cents ?? 0,
    reserved_cents: 0,
    daily_limit_cents: input.daily_limit_cents ?? 10_000_000,
    category_id: input.category_id ?? null,
    status: "active",
    tax_account_ref: input.tax_account_ref ?? null,
    created_by_id: ctx.actor.id!,
  });

  await ctx.emit.AccountCreated({
    account_id: account.id,
    organization_id: account.organization_id,
    code: account.code,
    currency: account.currency,
  });

  return {
    account_id: account.id,
    code: account.code,
    balance_cents: account.balance_cents,
    currency: account.currency,
  };
};
