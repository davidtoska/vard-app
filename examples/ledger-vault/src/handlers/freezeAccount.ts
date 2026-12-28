import type { FreezeAccountHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const freezeAccount: FreezeAccountHandler = async (input, ctx) => {
  const account = ctx.target.account;
  if (account.status === "closed") {
    throw new SrvDomainError(
      "AccountAlreadyClosed",
      409,
      `Account "${account.code}" is already closed and cannot be frozen.`,
    );
  }

  const updated = await ctx.tx.TreasuryAccount.update(account.id, {
    status: "frozen",
  });

  await ctx.emit.AccountFrozen({
    account_id: updated.id,
    organization_id: updated.organization_id,
    code: updated.code,
    reason: input.reason ?? null,
  });

  return {
    account_id: updated.id,
    code: updated.code,
    status: updated.status,
    version: updated.version,
  };
};
