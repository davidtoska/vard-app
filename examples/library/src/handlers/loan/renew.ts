import type { LoanRenewHandler } from "../../../gen/types.ts";
import { addDays, dayOf } from "../../lib/dates.ts";

const MAX_RENEWALS = 2;

// A renewal gives a new loan period from today.
export const handler: LoanRenewHandler = (ctx) => {
  if (ctx.target.renewals >= MAX_RENEWALS) return ctx.fail("RenewalLimitReached");
  const copy = ctx.tx.Copy.get(ctx.target.copy_id);
  const branch = copy ? ctx.tx.Branch.get(copy.branch_id) : null;
  const loan = ctx.tx.Loan.update(ctx.target.id, {
    due_on: addDays(dayOf(ctx.now), branch?.loan_days ?? 21),
    renewals: ctx.target.renewals + 1,
  });
  return { due_on: loan.due_on, renewals: loan.renewals };
};
