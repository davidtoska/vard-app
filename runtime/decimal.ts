// Arithmetic for decimals. A decimal is a text such as "12.50", and is never made a float on its
// way: the digits are added and multiplied as whole numbers.

/** A decimal as a text, or a whole number. */
export type DecimalValue = string | number;

/**
 * What becomes of the digits that there is no room for.
 * - `half_up`: to the nearest, and a half away from zero, as on an invoice: 2.345 is 2.35.
 * - `half_even`: to the nearest, and a half to the even digit, as banks do: 2.345 is 2.34.
 * - `down`: towards zero: 2.349 is 2.34.
 * - `up`: away from zero: 2.341 is 2.35.
 */
export type Rounding = "half_up" | "half_even" | "down" | "up";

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

/** `a / b` as a whole number. Nothing is lost before it is rounded, and it is rounded once. */
function divide(a: bigint, b: bigint, rounding: Rounding): bigint {
  const negative = a < 0n !== b < 0n;
  const size = a < 0n ? -a : a;
  const by = b < 0n ? -b : b;
  const whole = size / by;
  const left = size % by;
  const more = {
    half_up: left * 2n >= by,
    half_even: left * 2n > by || (left * 2n === by && whole % 2n === 1n),
    down: false,
    up: left > 0n,
  }[rounding];
  // From a handler whose types were cast away: a wrong word must not round in some way.
  if (more === undefined) {
    throw new Error(
      `${JSON.stringify(rounding)} is not a way to round. Use "half_up", "half_even", "down" or "up".`,
    );
  }
  const rounded = more ? whole + 1n : whole;
  return negative ? -rounded : rounded;
}

function checkDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error("The number of decimals must be a whole number, 0 or more.");
  }
}

function toDecimals(value: Parts, decimals: number, rounding: Rounding = "half_up"): Parts {
  checkDecimals(decimals);
  const unit = 10n ** BigInt(Math.max(0, value.decimals - decimals));
  // Also when nothing is rounded, so that a wrong word is found by the first test.
  const digits = divide(value.digits, unit, rounding);
  return { digits: value.decimals > decimals ? digits : scaled(value, decimals), decimals };
}

/** `amount * part / whole`, rounded once. */
function partOf(
  amount: DecimalValue,
  part: DecimalValue,
  whole: DecimalValue,
  decimals: number,
  rounding: Rounding,
): string {
  checkDecimals(decimals);
  const [a, p, w] = [parse(amount), parse(part), parse(whole)];
  if (w.digits === 0n) {
    throw new Error(`${amount} cannot be divided by 0. Say what the answer is before you divide.`);
  }
  // The digits are whole numbers, so the decimals of each are moved over to the other side.
  const top = a.digits * p.digits * 10n ** BigInt(w.decimals + decimals);
  const bottom = w.digits * 10n ** BigInt(a.decimals + p.decimals);
  return format({ digits: divide(top, bottom, rounding), decimals });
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
   * stored in, and a half is rounded away from zero, unless `rounding` says otherwise.
   */
  mul(a: DecimalValue, b: DecimalValue, decimals: number, rounding?: Rounding): string {
    const x = parse(a);
    const y = parse(b);
    const product = { digits: x.digits * y.digits, decimals: x.decimals + y.decimals };
    return format(toDecimals(product, decimals, rounding));
  },
  /**
   * `div("200.00", 3, 2, "half_up")` is `"66.67"`. It throws when `b` is 0. To multiply and
   * divide, use `part`: it is rounded once, and two calls would round twice.
   */
  div: (a: DecimalValue, b: DecimalValue, decimals: number, rounding: Rounding): string =>
    partOf(a, 1, b, decimals, rounding),
  /**
   * So many percent of a value: `percent("416.42", "25.00", 2, "half_up")` is `"104.11"`, the
   * VAT of that amount. The VAT that is in a price with 25 % included: `part(price, 25, 125, ...)`.
   */
  percent: (value: DecimalValue, percent: DecimalValue, decimals: number, rounding: Rounding) =>
    partOf(value, percent, 100, decimals, rounding),
  /**
   * `amount * part / whole`, rounded once: the rent for 17 of 31 days is
   * `part("10000.00", 17, 31, 2, "half_up")`, which is `"5483.87"`. Parts that must add up to the
   * whole amount are made with `split`.
   */
  part: partOf,
  /**
   * Divides an amount by weights, so that the parts add up to exactly the amount:
   * `split("100.00", [1, 1, 1], 2)` is `["33.34", "33.33", "33.33"]`. What is left over after
   * rounding down is given out one cent at a time, first to the part that lost the most.
   */
  split(amount: DecimalValue, weights: DecimalValue[], decimals: number): string[] {
    checkDecimals(decimals);
    const total = parse(amount);
    if (total.decimals > decimals && total.digits % 10n ** BigInt(total.decimals - decimals)) {
      throw new Error(`${amount} has more than ${decimals} decimals. Round it before it is split.`);
    }
    const whole = toDecimals(total, decimals).digits;
    const given = weights.map(parse);
    const longest = given.reduce((most, w) => Math.max(most, w.decimals), 0);
    const parts = given.map((w) => scaled(w, longest));
    const sum = parts.reduce((all, w) => all + w, 0n);
    if (sum === 0n || parts.some((w) => w < 0n)) {
      throw new Error("The weights of a split must be 0 or more, and one of them more than 0.");
    }
    const size = whole < 0n ? -whole : whole;
    const shares = parts.map((w, i) => ({ i, digits: (size * w) / sum, lost: (size * w) % sum }));
    let left = size - shares.reduce((all, share) => all + share.digits, 0n);
    for (const share of [...shares].sort(
      (a, b) => Number(b.lost > a.lost) - Number(b.lost < a.lost) || a.i - b.i,
    )) {
      if (left === 0n) break;
      share.digits += 1n;
      left -= 1n;
    }
    return shares.map(({ digits }) => format({ digits: whole < 0n ? -digits : digits, decimals }));
  },
  /**
   * `round("2.345", 2)` is `"2.35"`, and `round("2", 2)` is `"2.00"`. A half is rounded away from
   * zero, unless `rounding` says otherwise.
   */
  round: (value: DecimalValue, decimals: number, rounding?: Rounding): string =>
    format(toDecimals(parse(value), decimals, rounding)),
  /** Less than 0 when `a` is the smaller, 0 when they are equal, more than 0 otherwise. */
  compare(a: DecimalValue, b: DecimalValue): number {
    const x = parse(a);
    const y = parse(b);
    const decimals = Math.max(x.decimals, y.decimals);
    const difference = scaled(x, decimals) - scaled(y, decimals);
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  },
};
