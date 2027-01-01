// Eksakt desimalregning med BigInt (ingen float-avrunding for timer og penger).

export function parseScaled(value: string, scale: number): bigint {
  const negative = value.startsWith("-");
  const [whole = "0", frac = ""] = (negative ? value.slice(1) : value).split(".");
  const padded = frac.padEnd(scale, "0").slice(0, scale);
  const mag = BigInt(whole) * 10n ** BigInt(scale) + BigInt(padded || "0");
  return negative ? -mag : mag;
}

export function formatScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const mag = negative ? -value : value;
  const base = 10n ** BigInt(scale);
  const whole = mag / base;
  const frac = (mag % base).toString().padStart(scale, "0");
  const sign = negative && mag !== 0n ? "-" : "";
  return `${sign}${whole}.${frac}`;
}

/** Legger sammen to desimaler med samme antall desimaler. */
export function addDecimal(a: string, b: string, scale: number): string {
  return formatScaled(parseScaled(a, scale) + parseScaled(b, scale), scale);
}

/** Multipliserer hours(2) * rate(2) * overtimeFactor(4) -> beløp(2), avrundet half-up. */
export function calcBillableAmount(
  hours: string,
  hourlyRate: string,
  overtimeFactor: string,
): string {
  const product =
    parseScaled(hours, 2) * parseScaled(hourlyRate, 2) * parseScaled(overtimeFactor, 4);
  // Produktet har skala 2 + 2 + 4 = 8; del på 10^6 med half-up til skala 2.
  const divisor = 1_000_000n;
  const half = divisor / 2n;
  const rounded = (product + half) / divisor;
  return formatScaled(rounded, 2);
}
