import type { LoanReturnHandler } from "../../../gen/types.ts";
import { dayOf, daysBetween } from "../../lib/dates.ts";
import { fromCents, toCents } from "../../lib/money.ts";

// The fine is the daily fine of the copy's branch for each day after the due date.
export const handler: LoanReturnHandler = async (ctx) => {
  const loan = ctx.target;
  const copy = ctx.tx.Copy.get(loan.copy_id);
  const branch = copy ? ctx.tx.Branch.get(copy.branch_id) : null;
  const returned_at = ctx.input.returned_at ?? ctx.now;

  ctx.tx.Loan.update(loan.id, { status: "returned", returned_at });
  ctx.tx.Copy.update(loan.copy_id, { status: "available" });

  const late_days = Math.max(0, daysBetween(loan.due_on, dayOf(returned_at)));
  const cents = BigInt(late_days) * toCents(branch?.daily_fine ?? "0");
  const fine = cents > 0n ? fromCents(cents) : null;
  if (fine !== null) {
    ctx.tx.Fine.create({
      loan_id: loan.id,
      member_id: loan.member_id,
      amount: fine,
      reason: `Returned ${late_days} day(s) late.`,
    });
  }
  ctx.emit("BookReturned", { loan_id: loan.id, late_days, fine });

  // The port is called last: what it does outside is not undone if the command fails.
  if (fine !== null) {
    const member = ctx.tx.Member.get(loan.member_id);
    const user = member ? ctx.tx.User.get(member.user_id) : null;
    if (user) await ctx.ports.Notifier.sendNotice({ to: user.email, text: `You owe ${fine}.` });
  }
  return { late_days, fine };
};
