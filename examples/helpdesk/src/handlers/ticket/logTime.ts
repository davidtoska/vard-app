import type { TicketLogTimeHandler } from "../../../gen/types.ts";

/** A decimal with at most two decimals, as a whole number of hundredths. Never through a float. */
const hundredths = (value: string): bigint => {
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
};
const decimal = (value: bigint): string => {
  const digits = value.toString().padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
};

// ticket.logTime: adds the hours to what is spent. The field's max stops a sum that is too large.
export const handler: TicketLogTimeHandler = (ctx) => {
  const sum = hundredths(ctx.target.hours_spent) + hundredths(ctx.input.hours);
  const row = ctx.tx.Ticket.update(ctx.target.id, { hours_spent: decimal(sum) });
  return { version: row.version, hours_spent: row.hours_spent };
};
