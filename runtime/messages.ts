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

// What an answer says of a row that was refused. It names no field, entity or rule: the one who
// asked may not know that it is there. Inputs they sent themselves are named in `errors`.

export const LIMITS_BROKEN = "A value is outside the limits of what can be stored.";
export const TAKEN = "A value that must be unique is already in use.";
export const TAKEN_FIELD = "Is already in use.";
export const POINTS_NOWHERE = "This refers to something that is not there.";
export const POINTS_NOWHERE_FIELD = "Points to nothing. It may have been deleted: choose another.";
export const IN_USE =
  "This cannot be deleted, since something else still refers to it. Delete or change that first.";
export const GONE_OR_IN_USE =
  "This refers to something that is gone, or is still in use by something else.";
export const RULE_BROKEN = "The values do not fit together. Change them, and try again.";
/** An error of a command with a condition. It must not say what was compared. */
export const STOPPED = "This is not possible as things are now.";
