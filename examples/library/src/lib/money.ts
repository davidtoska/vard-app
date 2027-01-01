// Amounts are decimals with two decimals, as text. They are counted in whole hundredths, and
// never pass through a float.

/** "12.5" is 1250n. */
export function toCents(amount: string): bigint {
  const negative = amount.startsWith("-");
  const [whole = "0", decimals = ""] = (negative ? amount.slice(1) : amount).split(".");
  const cents = BigInt(whole) * 100n + BigInt(decimals.padEnd(2, "0"));
  return negative ? -cents : cents;
}

/** 1250n is "12.50". */
export function fromCents(cents: bigint): string {
  const abs = cents < 0n ? -cents : cents;
  const text = `${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
  return cents < 0n ? `-${text}` : text;
}
