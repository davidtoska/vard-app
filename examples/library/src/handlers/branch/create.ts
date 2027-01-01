import type { BranchCreateHandler } from "../../../gen/types.ts";

// branch.create
//   creates Branch (name, address, daily_fine, loan_days)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: BranchCreateHandler = (ctx) => {
  const branchRow = ctx.tx.Branch.create({
    name: ctx.input.name,
    address: ctx.input.address,
    daily_fine: ctx.input.daily_fine,
    loan_days: ctx.input.loan_days,
  });
  return {
    branch_id: branchRow.id,
  };
};
