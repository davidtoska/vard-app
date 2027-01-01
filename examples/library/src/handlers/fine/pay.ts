import type { FinePayHandler } from "../../../gen/types.ts";
import { fromCents, toCents } from "../../lib/money.ts";

export const handler: FinePayHandler = (ctx) => {
  const paid = toCents(ctx.target.paid) + toCents(ctx.input.amount);
  const remaining = toCents(ctx.target.amount) - paid;
  if (remaining < 0n) return ctx.fail("Overpayment", "That is more than what is left to pay.");
  const settled = remaining === 0n;
  const fine = ctx.tx.Fine.update(ctx.target.id, {
    paid: fromCents(paid),
    ...(settled ? { status: "paid" as const, settled_at: ctx.now } : {}),
  });
  if (settled) ctx.emit("FineSettled", { fine_id: fine.id, status: fine.status });
  return { remaining: fromCents(remaining), status: fine.status };
};
