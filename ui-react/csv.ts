// Rows as a CSV file, for a spreadsheet.
import { decimalSign, type FieldMeta, type Format, formatValue, localTime } from "./core.ts";

/** The first characters that a spreadsheet takes for the start of a formula, also the wide ones. */
const FORMULA = /^[\s\u00a0]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/;

/**
 * One cell. What a user has written is text, also when it starts as a formula: a spreadsheet would
 * run that one. A mark before it, which the spreadsheet shows or hides, keeps it a text.
 */
export function csvCell(text: string, number = false): string {
  const safe = !number && FORMULA.test(text) ? `'${text}` : text;
  return /[",;\t\r\n']/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const NUMBERS = ["int", "float", "decimal"];

/**
 * A value of a field as a spreadsheet reads it: a number with every digit and with the decimal
 * sign of the language, a date as 2027-01-15, and anything else as it is on the screen.
 */
export function csvValue(value: unknown, field: FieldMeta | undefined, format: Format): string {
  if (value === undefined) return csvCell(format.words.hidden);
  if (value === null) return "";
  const one = field !== undefined && !field.array;
  if (one && NUMBERS.includes(field.type) && /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(String(value))) {
    return csvCell(String(value).replace(".", decimalSign(format.language)), true);
  }
  if (one && field.type === "date") return csvCell(String(value));
  if (one && field.type === "timestamp") {
    return csvCell(localTime(String(value)).replace("T", " "));
  }
  return csvCell(formatValue(value, field, format));
}

/**
 * The file: a line for the heads and one for each row, of cells from `csvCell` and `csvValue`. It
 * begins with the mark that tells a spreadsheet how its letters are written. Where a comma is the
 * decimal sign, a semicolon stands between the cells, which is what a spreadsheet expects there.
 */
export function csvFile(lines: readonly (readonly string[])[], language: string): string {
  const between = decimalSign(language) === "," ? ";" : ",";
  return `\ufeff${lines.map((cells) => `${cells.join(between)}\r\n`).join("")}`;
}
