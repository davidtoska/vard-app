// Shared helpers of the vard/1 runtime. This folder is copied into every generated app as
// gen/runtime, so that an app has no dependency on the generator.
import { randomBytes } from "node:crypto";
import { compareDecimals, parseValue } from "vard-format";

export type Doc = Record<string, any>;
export type FieldDef = Record<string, any> & { type: string };
export interface FieldError {
  field: string;
  message: string;
}

/** An answer that is an error, as in chapter 4 of the standard. */
export class Problem extends Error {
  status: number;
  code: string;
  detail: string;
  errors: FieldError[] | undefined;
  /** Headers that the answer has besides its own, such as `Retry-After`. */
  headers: Record<string, string> | undefined;
  constructor(
    status: number,
    code: string,
    detail: string,
    errors?: FieldError[],
    headers?: Record<string, string>,
  ) {
    super(detail);
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.errors = errors;
    this.headers = headers;
  }
}

export const invalid = (errors: FieldError[]) =>
  new Problem(422, "ValidationError", "The request has invalid values.", errors);

/**
 * An option that npm kept for itself, or null. `npm run restore <backup> --try` runs the script
 * without `--try`, and only the environment tells. `given` is what did arrive.
 */
export function lostToNpm(options: string[], given: Record<string, unknown>): string | null {
  const kept = (name: string) => process.env[`npm_config_${name.replaceAll("-", "_")}`];
  return (
    options.find(
      (name) =>
        given[name] === undefined &&
        // npm takes --to for the beginning of an option of its own.
        (kept(name) || (name === "to" && kept("token-description"))),
    ) ?? null
  );
}

/**
 * The same values, in an object where only they are found. Of a plain one every object would have
 * a field named `constructor`, which the format lets a field be called.
 */
export const onlyOwn = <T>(values: Record<string, T>): Record<string, T> =>
  Object.assign(Object.create(null), values);

export const isObject = (v: unknown): v is Record<string, any> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Checks an object against its fields, and gives the canonical values. Unknown keys are errors. */
export function parseFields(
  doc: Doc,
  fields: Record<string, FieldDef>,
  given: unknown,
  prefix = "",
): Record<string, any> {
  if (!isObject(given))
    throw invalid([{ field: prefix.replace(/\.$/, "") || "body", message: "Must be an object." }]);
  const errors: FieldError[] = Object.keys(given)
    .filter((k) => !Object.hasOwn(fields, k))
    .map((k) => ({ field: prefix + k, message: "Is not known." }));
  // An object as any other, since it is what a handler gets as `ctx.input`. Only where a field that
  // can be left out has the name of something that every object has, such as `constructor`, is it
  // one without: a handler that asks for the field must not find that instead.
  const hidden = Object.entries(fields).some(([name, def]) => def.optional && name in {});
  const values: Record<string, any> = hidden ? onlyOwn({}) : {};
  const sent = onlyOwn(given);
  for (const [name, def] of Object.entries(fields)) {
    let v = sent[name];
    if (v === undefined && def.default !== undefined) v = def.default;
    if (v === undefined && def.optional) continue;
    const r = parseValue(def, v, doc.types);
    if (r.ok) values[name] = r.value;
    else errors.push({ field: prefix + name, message: r.message });
  }
  if (errors.length) throw invalid(errors);
  return values;
}

export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (!isObject(v)) return JSON.stringify(v);
  const keys = Object.keys(v).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
}

/**
 * A value in a message for the developer. In production the log must not have what people wrote,
 * so it is only described there.
 */
export function shown(value: unknown): string {
  if (process.env.NODE_ENV !== "production") return JSON.stringify(value) ?? "nothing";
  if (typeof value === "string") return `a text of ${Array.from(value).length} characters`;
  if (value === null || value === undefined) return "nothing";
  return Array.isArray(value) ? "a list" : `a value of the type ${typeof value}`;
}

let lastMs = 0n;
let counter = 0;

/**
 * A UUID version 7: the time first, so that new rows sort last and indexes stay compact. The ids
 * that one process makes sort in the order they were made, also within one millisecond: twelve
 * bits after the time count them.
 */
export function uuidv7(): string {
  const b = randomBytes(16);
  let ms = BigInt(Date.now());
  if (ms > lastMs) {
    // Start low, so that there is room to count, and not at 0, so that the start cannot be guessed.
    counter = ((b[6]! & 0x07) << 8) | b[7]!;
  } else {
    ms = lastMs;
    counter += 1;
    if (counter > 0xfff) {
      ms += 1n;
      counter = 0;
    }
  }
  lastMs = ms;
  for (let i = 0; i < 6; i++) b[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = 0x70 | (counter >> 8);
  b[7] = counter & 0xff;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Orders texts by Unicode code point, as the standard says, and not by UTF-16 unit. */
export function compareText(a: string, b: string): number {
  const x = Array.from(a, (ch) => ch.codePointAt(0)!);
  const y = Array.from(b, (ch) => ch.codePointAt(0)!);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return x[i]! - y[i]!;
  }
  return x.length - y.length;
}

export function compareValues(type: string | undefined, a: any, b: any): number {
  if (type === "decimal") return compareDecimals(a, b);
  if (typeof a === "string") return compareText(a, b);
  return Number(a) - Number(b);
}

/** A text that sorts like the decimal it is made from. Used for ORDER BY and cursors. */
export function decimalSortKey(value: string): string {
  const negative = value.startsWith("-");
  const [whole = "0", fraction = ""] = (negative ? value.slice(1) : value).split(".");
  const digits = whole.padStart(18, "0") + fraction.padEnd(12, "0");
  if (!negative) return `1${digits}`;
  return `0${Array.from(digits, (d) => 9 - Number(d)).join("")}`;
}

/** A client that people sign in through: not one for a service, an AI agent or for nobody. */
export const isForPeople = (client: any): boolean =>
  client?.auth !== "none" && client?.actor_kind === "user";
