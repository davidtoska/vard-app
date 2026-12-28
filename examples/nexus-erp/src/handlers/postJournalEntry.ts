import type { PostJournalEntryHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const postJournalEntry: PostJournalEntryHandler = async (input, ctx) => {
  const fy = await ctx.tx.FiscalYear.findById(input.fiscal_year_id);
  if (!fy || fy.tenant_id !== input.tenant_id || fy.is_closed) {
    throw new SrvDomainError("FiscalYearClosed", 422, "Fiscal year is missing or closed.");
  }
  const debitAcct = await ctx.tx.LedgerAccount.findById(input.debit_account_id);
  const creditAcct = await ctx.tx.LedgerAccount.findById(input.credit_account_id);
  if (debitAcct?.tenant_id !== input.tenant_id || creditAcct?.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("AccountNotFound", 404, "Ledger account not found.");
  }
  const entry = await ctx.tx.JournalEntry.insert({
    tenant_id: input.tenant_id,
    fiscal_year_id: fy.id,
    entry_number: input.entry_number,
    description: input.description,
    status: "approved",
    posted_at: new Date().toISOString(),
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.JournalLine.insert({
    tenant_id: input.tenant_id,
    journal_entry_id: entry.id,
    account_id: debitAcct.id,
    direction: "debit",
    amount_cents: input.amount_cents,
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.JournalLine.insert({
    tenant_id: input.tenant_id,
    journal_entry_id: entry.id,
    account_id: creditAcct.id,
    direction: "credit",
    amount_cents: input.amount_cents,
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.AuditLog.insert({
    tenant_id: input.tenant_id,
    actor_user_id: ctx.actor.id,
    action: "journal.posted",
    resource_type: "JournalEntry",
    resource_id: entry.id,
    created_by_id: ctx.actor.id!,
  });
  await ctx.emit.JournalPosted({ journal_entry_id: entry.id, tenant_id: input.tenant_id });
  return { journal_entry_id: entry.id, status: entry.status };
};
