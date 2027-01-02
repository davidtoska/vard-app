// Shared helpers of the vard/1 runtime. This folder is copied into every generated app as
// gen/runtime, so that an app has no dependency on the generator.
import { randomBytes } from "node:crypto";
import { compareDecimals, parseValue } from "vard-format";
import { dates } from "./dates.ts";
import { explain } from "./messages.ts";

export type Doc = Record<string, any>;
export type FieldDef = Record<string, any> & { type: string };

/** One entry of `errors` in an answer: see "Errors" in chapter 4 of the standard. */
export interface FieldError {
  field: string;
  message: string;
  /** Which rule was broken, for a client that says it in its own words. */
  rule: string;
  /** The limit, when the rule has one. */
  limit?: number | string;
  /** The place in a list, from 1. */
  item?: number;
}

/** What `parseValue` of vard-format found wrong. */
type Refused = { message: string; rule: string; limit?: number | string; item?: number };

export const fieldError = (field: string, refused: Refused, message: string): FieldError => ({
  field,
  message,
  rule: refused.rule,
  ...(refused.limit === undefined ? {} : { limit: refused.limit }),
  ...(refused.item === undefined ? {} : { item: refused.item }),
});

/** An answer that is an error, as in chapter 4 of the standard. */
export class Problem extends Error {
  status: number;
  code: string;
  detail: string;
  errors: FieldError[] | undefined;
  /** Headers that the answer has besides its own, such as `Retry-After`. */
  headers: Record<string, string> | undefined;
  /** `detail` is for the user, and `message` for the developer, when it says more. */
  constructor(
    status: number,
    code: string,
    detail: string,
    errors?: FieldError[],
    message = detail,
    headers?: Record<string, string>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.errors = errors;
    this.headers = headers;
  }
}

/**
 * A row that breaks a rule on what is stored. `broken` has every field that did, and may name one
 * the caller knows nothing about. So it is never sent as it is: a command keeps those that are
 * inputs the caller sent, and nobody else is told any of them. `message` is for the developer.
 */
export class RowProblem extends Problem {
  broken: FieldError[];
  constructor(
    status: number,
    code: string,
    detail: string,
    broken: FieldError[] = [],
    message = detail,
  ) {
    super(status, code, detail, undefined, message);
    this.broken = broken;
  }
  /** The answer to a caller who sent these inputs. */
  for(sent: (field: string) => boolean): Problem {
    const named = this.broken.filter((e) => sent(e.field));
    const errors = named.length ? named : undefined;
    return new Problem(this.status, this.code, this.detail, errors, this.message);
  }
}

export const invalid = (errors: FieldError[]) =>
  new Problem(422, "ValidationError", "The request has invalid values.", errors);

/** The type of a file that came without one. */
export const UNKNOWN_TYPE = "application/octet-stream";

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

const isVariable = (def: FieldDef): boolean => isObject(def.default);

/**
 * What an object itself has by a name. Every object of JavaScript has a `constructor`, a `toString`
 * and more that nobody gave it, and a field, an input or an operation may be called that.
 */
export const own = <T>(
  object: Record<string, T> | null | undefined,
  name: string,
): T | undefined =>
  object !== null && object !== undefined && Object.hasOwn(object, name) ? object[name] : undefined;

/** A method that somebody wrote, also in a class: what every object has is none. */
export function ownMethod(object: any, name: string): ((...args: any[]) => unknown) | undefined {
  if (object === null || object === undefined) return undefined;
  const found = name === "constructor" ? own<any>(object, name) : object[name];
  const common = (Object.prototype as Record<string, any>)[name];
  return typeof found === "function" && found !== common ? found : undefined;
}

/** The day of a moment in the time zone of the service, and so many days later in the calendar. */
export function todayOf(doc: Doc, now: string, days = 0): string {
  const zone = doc.service?.time_zone;
  if (!zone) throw new Error("The service has no time_zone, so it has no today.");
  const day = dates.dayOf(now, zone);
  return days ? dates.addDays(day, days) : day;
}

/** The default of a field: as it is written, or the day or the time of the request. */
export function defaultOf(doc: Doc, def: FieldDef, now: string): unknown {
  if (!isVariable(def)) return def.default;
  return def.default.var === "request.now" ? now : todayOf(doc, now, def.default.days);
}

/**
 * Checks an object against its fields, and gives the canonical values, with the defaults that
 * `now` decides filled in. Unknown keys are errors.
 */
export function parseFields(
  doc: Doc,
  fields: Record<string, FieldDef>,
  given: unknown,
  now: string,
  prefix = "",
): Record<string, any> {
  if (!isObject(given)) {
    const field = prefix.replace(/\.$/, "") || "body";
    throw invalid([{ field, message: "Must be an object.", rule: "type" }]);
  }
  const errors: FieldError[] = Object.keys(given)
    .filter((k) => !Object.hasOwn(fields, k))
    .map((k) => ({ field: prefix + k, message: "Is not known.", rule: "unknown" }));
  // An object as any other, since it is what a handler gets as `ctx.input`. Only where a field that
  // can be left out has the name of something that every object has, such as `constructor`, is it
  // one without: a handler that asks for the field must not find that instead.
  const hidden = Object.entries(fields).some(([name, def]) => def.optional && name in {});
  const values: Record<string, any> = hidden ? onlyOwn({}) : {};
  for (const [name, def] of Object.entries(fields)) {
    let v = own(given, name);
    if (v === undefined) v = defaultOf(doc, def, now);
    if (v === undefined && def.optional) continue;
    const r = parseValue(def, v, doc.types);
    if (r.ok) values[name] = r.value;
    else errors.push(fieldError(prefix + name, r, explain(def, v, r.message, true)));
  }
  if (errors.length) throw invalid(errors);
  return values;
}

/** The input of a command, checked. */
export interface Input {
  /** The canonical values, with the defaults. */
  values: Record<string, any>;
  /** The inputs that the caller sent. */
  sent: Set<string>;
  /**
   * The values that make a repeated request the same: without a default that is the day or the
   * time, or a retry after midnight would be another request.
   */
  same: Record<string, any>;
}

export function parseInput(
  doc: Doc,
  fields: Record<string, FieldDef>,
  given: unknown,
  now: string,
): Input {
  const values = parseFields(doc, fields, given, now);
  const sent = new Set(
    Object.entries(given as Record<string, unknown>)
      .filter(([, value]) => value !== undefined)
      .map(([name]) => name),
  );
  const same = Object.fromEntries(
    Object.entries(values).filter(([name]) => sent.has(name) || !isVariable(fields[name]!)),
  );
  return { values, sent, same };
}

/** The status of an error of a command, which is written alone or together with its condition. */
export const errorStatus = (error: any): number | undefined =>
  isObject(error) ? error.status : error;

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

/** The digits before the decimal point that a sum has room for: more rows than a database holds. */
export const SUM_DIGITS = 36;

/**
 * A text that sorts like the decimal it is made from. Used for ORDER BY and cursors. It has room
 * for a sum, which can have more digits than a value.
 */
export function decimalSortKey(value: string): string {
  const negative = value.startsWith("-") && /[1-9]/.test(value);
  const [whole = "0", fraction = ""] = value.replace("-", "").split(".");
  const digits = whole.padStart(SUM_DIGITS, "0") + fraction.padEnd(12, "0");
  if (!negative) return `1${digits}`;
  return `0${Array.from(digits, (d) => 9 - Number(d)).join("")}`;
}

/**
 * The simple lower case mapping of Unicode, one code point at a time, as the standard says.
 * JavaScript has the full one. The two differ for two letters only: a sigma, which becomes another
 * letter at the end of a word, and an I with a dot, which becomes two code points.
 */
export function lowerCase(text: string): string {
  if (!/[\u03a3\u0130]/.test(text)) return text.toLowerCase();
  return text.replaceAll("\u03a3", "\u03c3").replaceAll("\u0130", "i").toLowerCase();
}

/** A client that people sign in through: not one for a service, an AI agent or for nobody. */
export const isForPeople = (client: any): boolean =>
  client?.auth !== "none" && client?.actor_kind === "user";
