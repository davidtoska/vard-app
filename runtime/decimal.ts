// Arithmetic for decimals. A decimal is a text such as "12.50", and is never made a float on its
// way: the digits are added and multiplied as whole numbers.

/** A decimal as a text, or a whole number. */
export type DecimalValue = string | number;

interface Parts {
  /** The digits as a whole number: "12.50" is 1250 with two decimals. */
  digits: bigint;
  decimals: number;
}

function parse(value: DecimalValue): Parts {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`${value} is not a whole number. Write a decimal as a text, such as "2.50".`);
    }
    return { digits: BigInt(value), decimals: 0 };
  }
  const found = typeof value === "string" ? /^(-?)(\d+)(?:\.(\d+))?$/.exec(value) : null;
  if (!found) throw new Error(`${JSON.stringify(value)} is not a decimal, such as "2.50".`);
  const [, sign, whole, fraction = ""] = found;
  return { digits: BigInt(`${sign}${whole}${fraction}`), decimals: fraction.length };
}

function format({ digits, decimals }: Parts): string {
  const negative = digits < 0n;
  const text = (negative ? -digits : digits).toString().padStart(decimals + 1, "0");
  const whole = text.slice(0, text.length - decimals);
  const out = decimals ? `${whole}.${text.slice(-decimals)}` : whole;
  return negative ? `-${out}` : out;
}

const scaled = (value: Parts, decimals: number): bigint =>
  value.digits * 10n ** BigInt(decimals - value.decimals);

function toDecimals(value: Parts, decimals: number): Parts {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error("The number of decimals must be a whole number, 0 or more.");
  }
  if (value.decimals <= decimals) return { digits: scaled(value, decimals), decimals };
  const unit = 10n ** BigInt(value.decimals - decimals);
  const negative = value.digits < 0n;
  const size = negative ? -value.digits : value.digits;
  // A half is rounded away from zero, as on an invoice: 2.345 is 2.35, and -2.345 is -2.35.
  const rounded = (size + unit / 2n) / unit;
  return { digits: negative ? -rounded : rounded, decimals };
}

function add(values: DecimalValue[]): Parts {
  const parts = values.map(parse);
  // Not Math.max(...parts): a long list has more values than a call can take.
  const decimals = parts.reduce((most, p) => Math.max(most, p.decimals), 0);
  return { digits: parts.reduce((total, p) => total + scaled(p, decimals), 0n), decimals };
}

export const decimal = {
  /**
   * `add("2.50", "0.25")` is `"2.75"`. The answer has the decimals of the longest value. Use `sum`
   * for a list.
   */
  add: (...values: DecimalValue[]): string => format(add(values)),
  /** `sub("2.50", "0.25")` is `"2.25"`. */
  sub(a: DecimalValue, b: DecimalValue): string {
    const negated = parse(b);
    return format(add([a, format({ ...negated, digits: -negated.digits })]));
  },
  /** The total of a list. An empty list is `"0"`. */
  sum: (values: DecimalValue[]): string => format(add(values)),
  /**
   * `mul("2.50", 3, 2)` is `"7.50"`. The answer has `decimals` decimals, as the field it is
   * stored in, and a half is rounded away from zero.
   */
  mul(a: DecimalValue, b: DecimalValue, decimals: number): string {
    const x = parse(a);
    const y = parse(b);
    const product = { digits: x.digits * y.digits, decimals: x.decimals + y.decimals };
    return format(toDecimals(product, decimals));
  },
  /** `round("2.345", 2)` is `"2.35"`, and `round("2", 2)` is `"2.00"`. */
  round: (value: DecimalValue, decimals: number): string =>
    format(toDecimals(parse(value), decimals)),
  /** Less than 0 when `a` is the smaller, 0 when they are equal, more than 0 otherwise. */
  compare(a: DecimalValue, b: DecimalValue): number {
    const x = parse(a);
    const y = parse(b);
    const decimals = Math.max(x.decimals, y.decimals);
    const difference = scaled(x, decimals) - scaled(y, decimals);
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  },
};
