// What a value is refused with, for the one who filled in a form: a screen shows these texts as
// they are. vard-format decides what is refused, and this only says it in other words.
import type { FieldDef } from "./util.ts";

const NEEDED = "A value is needed.";

/**
 * The reason a value did not fit its field, in the words of the user. `own` is the field of an
 * input or a param, whose description and pattern the caller can read anyway: a stored field that
 * is refused names neither.
 */
export function explain(def: FieldDef, value: unknown, reason: string, own: boolean): string {
  if (value === undefined || value === null) return NEEDED;
  // In a list, the reason is about one item, and the texts for one value do not fit.
  if (def.array) return reason;
  if (def.type === "decimal" && !reason.startsWith("Must be at")) return decimalText(def, value);
  if (def.type === "timestamp") {
    return "Must be a date and a time with a time zone, such as 2026-05-01T09:30:00Z.";
  }
  if (reason === "Does not match the required pattern.") {
    if (!own) return "Is not written the way it must be.";
    const how = def.description
      ? ` ${def.description}`
      : ` It must match ${def.constraints?.pattern}`;
    return `Is not written the way it must be.${how}`;
  }
  return reason;
}

function decimalText(def: FieldDef, value: unknown): string {
  const example = `12.${"5".padEnd(def.scale, "0")}`;
  // Only a program does this, so it is told how to send it.
  if (typeof value !== "string") return `Must be a number, sent as a text such as "${example}".`;
  const number = /^-?(?:0|[1-9]\d*)(?:\.(\d+))?$/.exec(value);
  if (!number) return `Must be a number written with digits, such as ${example}.`;
  if ((number[1] ?? "").length > def.scale) {
    return `Must have at most ${def.scale} decimal${def.scale === 1 ? "" : "s"}, such as ${example}.`;
  }
  return "Is too large.";
}

/** A name of the service as words: `order_id` is "order", and `ends_after_start` is as it reads. */
const words = (name: string) =>
  name
    .replace(/_id$/, "")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .toLowerCase();

export const missing = (field: string | undefined) => (field ? `${field}: ${NEEDED}` : NEEDED);

export function taken(fields: string[]): string {
  if (fields.length < 2) {
    const named = fields[0] ? `${fields[0]}: ` : "";
    return `${named}A value that must be unique is already in use.`;
  }
  const names = fields.map(words);
  const all = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `There is already one with the same ${all}. Choose another, or change the one that is there.`;
}

export const pointsNowhere = (field: string) =>
  `${field}: points to nothing. It may have been deleted: choose another.`;

export const inUse = (entity: string) =>
  `This cannot be deleted, since one or more of "${words(entity)}" still refers to it. Delete or change those first.`;

export const ruleBroken = (rule: string) =>
  `The values do not fit together: the rule "${words(rule)}" does not hold. Change them, and try again.`;
