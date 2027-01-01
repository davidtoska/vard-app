import type { LoanCheckoutHandler } from "../../../gen/types.ts";
import { addDays, dayOf } from "../../lib/dates.ts";

// The target is the copy with the barcode, and it is available: the command forbids the others.
export const handler: LoanCheckoutHandler = (ctx) => {
  const [member] = ctx.tx.Member.find({ card_number: ctx.input.card_number }, { limit: 1 });
  if (!member) return ctx.fail("MemberNotFound");
  if (member.blocked) return ctx.fail("MemberBlocked");
  const active = ctx.tx.Loan.count({ member_id: member.id, status: "active" });
  if (active >= member.max_loans) return ctx.fail("LoanLimitReached");

  const branch = ctx.tx.Branch.get(ctx.target.branch_id);
  const due_on = addDays(dayOf(ctx.now), branch?.loan_days ?? 21);
  const loan = ctx.tx.Loan.create({
    copy_id: ctx.target.id,
    member_id: member.id,
    loaned_at: ctx.now,
    due_on,
  });
  ctx.tx.Copy.update(ctx.target.id, { status: "on_loan" });
  return { loan_id: loan.id, due_on };
};
