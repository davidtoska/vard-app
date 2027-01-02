// What the components know without React: texts, values, addresses and the body of a command.
// This folder is copied as it is into an app as gen/ui/lib, so it can only import from React.

/** A text in the first language, or one text for each language. */
export type Text = string | Record<string, string>;
export type Row = Record<string, unknown>;

/** What a value looks like, as gen/meta.ts says it. */
export interface FieldMeta {
  type: string;
  nullable?: boolean;
  optional?: boolean;
  array?: boolean;
  default?: unknown;
  scale?: number;
  constraints?: {
    min_len?: number;
    max_len?: number;
    min?: number | string;
    max?: number | string;
    pattern?: string;
  };
  choice_set?: string;
  file?: { accept: string[]; max_bytes: number };
}

export interface IncludeMeta {
  kind: "one" | "many" | "choice";
  entity?: string;
  fields: Record<string, FieldMeta>;
  include?: Record<string, IncludeMeta>;
}

export interface ViewMeta {
  entity: string;
  params: Record<string, FieldMeta>;
  fields: Record<string, FieldMeta>;
  include?: Record<string, IncludeMeta>;
  /** The fields the view can be ordered by. */
  sort_by?: string[];
  /** Whether the view can say how many rows there are in all. */
  count?: boolean;
  /** The most rows the view gives in one answer. Without it, that is 100. */
  max_limit?: number;
}

export interface CommandMeta {
  input: Record<string, FieldMeta>;
  idempotency?: string;
}

/** The part of gen/meta.ts that the components read. It holds names and types, and no rules. */
export interface ServiceMeta {
  types: Record<string, { values: string[] }>;
  views: Record<string, ViewMeta>;
  commands: Record<string, CommandMeta>;
}

/** A way to another screen, with its values in place. */
export interface Go {
  screen: string;
  params?: Record<string, unknown>;
}

// --- Texts --------------------------------------------------------------------------------------

/** The renderer's own words. A language without words of its own gets the English ones. */
const WORDS = {
  en: {
    waiting: "Loading…",
    noRows: "Nothing here.",
    missing: "Not found.",
    more: "Show more",
    tryAgain: "Try again",
    noAnswer: "The service did not answer.",
    failed: "That did not work.",
    signIn: "Sign in",
    mustSignIn: "You must sign in.",
    changed: "This has been changed by someone else. It is shown again as it is now.",
    submit: "Save",
    confirm: "Yes",
    cancel: "Cancel",
    yes: "Yes",
    no: "No",
    none: "–",
    add: "Add",
    remove: "Remove",
    download: "Download",
    uploading: "Uploading…",
    invalidJson: "This is not valid JSON.",
    invalidValue: "This is not a valid value.",
    language: "Language",
    menu: "Menu",
    open: "Open",
    actions: "Actions",
    needed: "A value is needed.",
    noValue: "No value",
    done: "Done",
    clear: "Clear",
    skip: "Skip to the content",
    showing: "Showing {n}",
    showingOf: "Showing {n} of {total}",
    tooLong: "At most {n} characters.",
    tooShort: "At least {n} characters.",
    tooSmall: "Must be at least {n}.",
    tooLarge: "Must be at most {n}.",
    badPattern: "This is not written in the right way.",
    badPatternLike: "This is not written in the right way. It can look like this: {n}",
    grouped: "Write the number without a thousands separator, such as {n}.",
    tooManyDecimals: "Too many decimals. At most {n}.",
    notDecimal: "This is not a number that fits here. At most {n} decimals, and 18 digits in all.",
    tooMany: "At most {n} values.",
    notEmail: "This is not an email address.",
    fileTooLarge: "The file is too large. At most {n}.",
    typed: "{n} of {total} characters",
    cannot: "This cannot be done here: a value is missing.",
    cannotSee: "This cannot be done here: it needs a value that is not shown to you.",
    hidden: "Not shown to you",
    unseen: "There may be a value here that is not shown to you.",
    inUse: "This is already in use. Change one of the values.",
    inUseOne: "{names}: this is already in use here. Choose something else.",
    inUseMore: "{names}: these values are already in use together. Change one of them.",
    close: "Close",
    changedTo: "Changed meanwhile to: {value}",
    changedToo: "This has been changed meanwhile.",
    changedAway: "It was not done: someone else had changed it.",
    notChosen: "Choose one from the list.",
    notAvailable: "Not available",
    noMatch: "Nothing matches.",
    toChoose: "{n} to choose from",
    /**
     * What the service says with a code of the standard. It writes `detail` in English, so here
     * it is shown as it is. An application cannot use these codes for errors of its own.
     */
    codes: {} as Record<string, string>,
  },
  nb: {
    waiting: "Laster…",
    noRows: "Ingenting her.",
    missing: "Ikke funnet.",
    more: "Vis flere",
    tryAgain: "Prøv igjen",
    noAnswer: "Tjenesten svarte ikke.",
    failed: "Det gikk ikke.",
    signIn: "Logg inn",
    mustSignIn: "Du må logge inn.",
    changed: "Dette er endret av noen andre. Det vises på nytt slik det er nå.",
    submit: "Lagre",
    confirm: "Ja",
    cancel: "Avbryt",
    yes: "Ja",
    no: "Nei",
    none: "–",
    add: "Legg til",
    remove: "Fjern",
    download: "Last ned",
    uploading: "Laster opp…",
    invalidJson: "Dette er ikke gyldig JSON.",
    invalidValue: "Dette er ikke en gyldig verdi.",
    language: "Språk",
    menu: "Meny",
    open: "Åpne",
    actions: "Handlinger",
    needed: "Her trengs en verdi.",
    noValue: "Ingen verdi",
    done: "Utført",
    clear: "Tøm",
    skip: "Hopp til innholdet",
    showing: "Viser {n}",
    showingOf: "Viser {n} av {total}",
    tooLong: "Høyst {n} tegn.",
    tooShort: "Minst {n} tegn.",
    tooSmall: "Må være minst {n}.",
    tooLarge: "Må være høyst {n}.",
    badPattern: "Dette er ikke skrevet på riktig måte.",
    badPatternLike: "Dette er ikke skrevet på riktig måte. Det kan se slik ut: {n}",
    grouped: "Skriv tallet uten tusenskille, for eksempel {n}.",
    tooManyDecimals: "For mange desimaler. Høyst {n}.",
    notDecimal: "Dette er ikke et tall som passer her. Høyst {n} desimaler, og 18 sifre i alt.",
    tooMany: "Høyst {n} verdier.",
    notEmail: "Dette er ikke en e-postadresse.",
    fileTooLarge: "Filen er for stor. Høyst {n}.",
    typed: "{n} av {total} tegn",
    cannot: "Dette kan ikke gjøres her: en verdi mangler.",
    cannotSee: "Dette kan ikke gjøres her: det trengs en verdi som ikke vises for deg.",
    hidden: "Vises ikke for deg",
    unseen: "Her kan det være en verdi som ikke vises for deg.",
    inUse: "Dette er allerede i bruk. Endre en av verdiene.",
    inUseOne: "{names}: dette er allerede i bruk her. Velg noe annet.",
    inUseMore: "{names}: disse verdiene er allerede i bruk sammen. Endre en av dem.",
    close: "Lukk",
    changedTo: "Endret i mellomtiden til: {value}",
    changedToo: "Dette er endret i mellomtiden.",
    changedAway: "Det ble ikke utført: noen andre hadde endret det.",
    notChosen: "Velg en fra listen.",
    notAvailable: "Ikke tilgjengelig",
    noMatch: "Ingen treff.",
    toChoose: "{n} å velge mellom",
    codes: {
      Forbidden: "Du har ikke tilgang til dette.",
      ClientNotAllowed: "Dette kan ikke brukes herfra.",
      NotFound: "Dette finnes ikke, eller du har ikke tilgang til det.",
      IdempotencyConflict: "Dette er allerede i gang. Vent litt, og prøv igjen.",
      FileTooLarge: "Filen er for stor.",
      PayloadTooLarge: "Dette er for stort til å sendes.",
      InvalidFile: "Denne filen kan ikke brukes her.",
      InvalidOption: "Et av valgene kan ikke brukes her.",
      OptionArchived: "Et av valgene kan ikke lenger brukes.",
      ReferenceViolation: "Dette er fortsatt i bruk, eller det viser til noe som ikke finnes.",
      ConstraintViolation: "En av verdiene kan ikke lagres slik den er.",
      InvariantViolation: "Verdiene passer ikke sammen.",
      ValidationError: "Noen av verdiene er ikke gyldige.",
      InternalError: "Noe gikk galt i tjenesten.",
    } as Record<string, string>,
  },
};

export type Words = typeof WORDS.en;

const base = (language: string) => language.toLowerCase().split("-")[0]!;

/** Whether the renderer has words of its own for a language, or shows the English ones. */
export function hasWordsFor(language: string): boolean {
  return ["en", "nb", "no", "nn"].includes(base(language));
}

export function wordsFor(language: string): Words {
  const tag = base(language);
  if (tag === "nb" || tag === "no" || tag === "nn") return WORDS.nb;
  return WORDS.en;
}

/** One of the renderer's words with its values in place: `{n}` becomes the value of `n`. */
export function fill(word: string, values: Record<string, string | number>): string {
  return word.replaceAll(/\{(\w+)\}/g, (all, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : all,
  );
}

/** The text in one language: that language, then the first of `languages`. */
export function textIn(text: Text, language: string, languages: readonly string[]): string {
  if (typeof text === "string") return text;
  return text[language] ?? text[languages[0]!] ?? "";
}

/** The label of a field, input or param that has none: `due_on` gives "Due on". */
export function readableName(name: string): string {
  const words = name.replaceAll(/[._]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The language of the interface that fits the user best, and the first when none does. */
export function pickLanguage(languages: readonly string[], wanted: readonly string[]): string {
  for (const tag of wanted) {
    const exact = languages.find((l) => l.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
    const close = languages.find((l) => base(l) === base(tag));
    if (close) return close;
  }
  return languages[0]!;
}

// --- Rows ---------------------------------------------------------------------------------------

/**
 * The value at a path in a row: `assignee.name`. Nothing on the way gives `null`. A key that is
 * not there gives `undefined`: the service leaves out what the caller may not read, and that is
 * not the same as a value that is `null`.
 */
export function at(row: unknown, path: string): unknown {
  let value = row;
  for (const part of path.split(".")) {
    if (value === undefined) return undefined;
    if (value === null || typeof value !== "object") return null;
    value = (value as Row)[part];
  }
  return value;
}

/** What the field at a path in a row of the view is, and the entity that has it. */
export function viewField(
  view: ViewMeta | undefined,
  path: string,
): { field: FieldMeta; entity?: string } | undefined {
  const parts = path.split(".");
  const last = parts.pop()!;
  let node: { entity?: string; fields: Record<string, FieldMeta>; include?: ViewMeta["include"] } =
    view ?? { fields: {} };
  for (const part of parts) {
    const inner = node.include?.[part];
    if (!inner || inner.kind === "many") return undefined;
    node = inner;
  }
  const field = node.fields[last];
  return field ? { field, entity: node.entity } : undefined;
}

/** The rows of a relation to many that a view brings along, as the fields of a view of their own. */
export function relationMeta(view: ViewMeta | undefined, relation: string): ViewMeta | undefined {
  if (!view?.include || !Object.hasOwn(view.include, relation)) return undefined;
  const inner = view.include[relation]!;
  if (inner.kind !== "many") return undefined;
  return { entity: inner.entity ?? "", params: {}, fields: inner.fields, include: inner.include };
}

/** Whether a value is shown as nothing: `null`, an empty text and an empty list. */
export function isNothing(value: unknown): boolean {
  return (
    value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)
  );
}

/**
 * Whether a field holds nothing. In JSON an empty list and an empty text are values like any
 * other, and only `null` is nothing.
 */
export function holdsNothing(value: unknown, field: FieldMeta | undefined): boolean {
  if (field?.type === "json" && !field.array) return value === null || value === undefined;
  return isNothing(value);
}

/**
 * The label of an option that the view brought along with the row: the option of `label_id` is
 * in the row as `label`. `null` when the view did not bring it.
 */
export function broughtLabel(row: unknown, path: string): string | null {
  if (!path.endsWith("_id") || Array.isArray(at(row, path))) return null;
  const label = at(row, `${path.slice(0, -3)}.label`);
  return typeof label === "string" ? label : null;
}

/**
 * The label of the option of a field with a choice set: the one the view brought along, or the
 * one among `options`, the options of the set. An option that neither has, such as one that is
 * archived, is shown as `unknown`: its id says nothing to the user.
 */
export function optionLabel(
  row: unknown,
  path: string,
  options: readonly { id: string; label: string }[] | null,
  unknown: string,
): string {
  const value = at(row, path);
  if (isNothing(value)) return "";
  const one = (id: unknown) => options?.find((o) => o.id === id)?.label ?? unknown;
  return broughtLabel(row, path) ?? (Array.isArray(value) ? value.map(one).join(", ") : one(value));
}

export interface Format {
  language: string;
  words: Words;
  /** The label of a value of an enum, or `undefined` when the type is not an enum. */
  enumLabel(type: string, value: string): string | undefined;
}

function formatOne(value: unknown, field: FieldMeta, format: Format): string {
  const text = typeof value === "string" ? value : "";
  switch (field.type) {
    case "bool":
      return value ? format.words.yes : format.words.no;
    case "int":
    case "float": {
      if (typeof value !== "number") return String(value);
      // Three decimals are enough for a number, but never make a small one look like 0.
      const small = value !== 0 && Math.abs(value) < 0.001;
      // A whole number has separators from five digits on, as in "12,500", so that a year is
      // never "2,026". Nothing in the service says which numbers are years.
      const whole = field.type === "int" ? ({ useGrouping: "min2" } as const) : {};
      const options = small ? { maximumSignificantDigits: 3 } : whole;
      return new Intl.NumberFormat(format.language, options).format(value);
    }
    case "decimal": {
      // A decimal is text all the way. The formatter reads the digits, and never makes a float.
      if (!/^-?\d+(\.\d+)?$/.test(text)) return String(value);
      const digits = field.scale ?? text.split(".")[1]?.length ?? 0;
      const options = { minimumFractionDigits: digits, maximumFractionDigits: digits };
      return new Intl.NumberFormat(format.language, options).format(text as `${number}`);
    }
    case "date": {
      const date = new Date(`${text}T00:00:00Z`);
      if (Number.isNaN(date.getTime())) return String(value);
      const options = { dateStyle: "medium", timeZone: "UTC" } as const;
      return new Intl.DateTimeFormat(format.language, options).format(date);
    }
    case "timestamp": {
      const date = new Date(text);
      if (Number.isNaN(date.getTime())) return String(value);
      const options = { dateStyle: "medium", timeStyle: "short" } as const;
      return new Intl.DateTimeFormat(format.language, options).format(date);
    }
    case "json":
      return JSON.stringify(value);
    case "file":
      return String(at(value, "filename") ?? "");
    case "string":
    case "email":
    case "uuid":
      return String(value);
    default:
      return format.enumLabel(field.type, String(value)) ?? String(value);
  }
}

/** A value of the service as plain text for the user. `null` is shown as nothing. */
export function formatValue(value: unknown, field: FieldMeta | undefined, format: Format): string {
  if (value === null || value === undefined) return "";
  if (!field) return typeof value === "object" ? JSON.stringify(value) : String(value);
  if (Array.isArray(value) && (field.array || field.type !== "json")) {
    return value.map((v) => formatValue(v, { ...field, array: false }, format)).join(", ");
  }
  return formatOne(value, field, format);
}

// --- Inputs -------------------------------------------------------------------------------------

/** A file that has been uploaded for an input. `file` is what the command gets. */
export interface Uploaded {
  file: string;
  filename: string;
}

/**
 * What an input holds when the user has begun on a value that is not whole, such as a date
 * without its year. The browser says that such a field is empty, and it is not.
 */
export const UNREAD = { unread: true } as const;

/**
 * What an input holds while the user searches for what to choose: the text, and what was chosen
 * before. It is no value: a form with it cannot be sent, so that what the user wrote is never
 * taken for a choice, and the old choice never for the new one.
 */
export interface Search {
  search: string;
  was: unknown;
}

export const isSearch = (state: unknown): state is Search =>
  typeof state === "object" && state !== null && Object.hasOwn(state, "search");

/** What is chosen in an input, whatever the user is searching for meanwhile. */
export function settled(state: unknown): unknown {
  if (Array.isArray(state)) return state.filter((item) => !isSearch(item));
  return isSearch(state) ? state.was : state;
}

/**
 * What of an input can be shown again in a new field: a state that is whole. What is unfinished is
 * partly in the field itself, and is gone with it: a date that is filled in halfway is `first`
 * again, and a search is what was chosen before it.
 */
export function finished(state: unknown, first: unknown): unknown {
  if (Array.isArray(state)) return (settled(state) as unknown[]).filter((item) => item !== UNREAD);
  return state === UNREAD ? first : settled(state);
}

/**
 * Whether a label has every word of a search in it. A letter without its mark finds the one with
 * it, so that "jose" finds "José", and not the other way round.
 */
export function matchesSearch(label: string, search: string): boolean {
  const plain = (text: string) => text.normalize("NFC").toLowerCase();
  const full = plain(label);
  const bare = full.normalize("NFD").replaceAll(/\p{M}/gu, "");
  const words = plain(search).split(/\s+/).filter(Boolean);
  return words.every((word) => full.includes(word) || bare.includes(word));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A timestamp as a date and time field wants it, in the user's time zone. */
function localTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // Seconds are kept when there are any, so that a time nobody changed is sent back as it was.
  const ms = d.getMilliseconds();
  const rest = d.getSeconds() || ms ? `:${pad(d.getSeconds())}` : "";
  return `${day}T${pad(d.getHours())}:${pad(d.getMinutes())}${rest}${ms ? `.${String(ms).padStart(3, "0")}` : ""}`;
}

/** A number with all of its digits and no exponent, as the user would write it: not `1e-7`. */
function writtenOut(value: number): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(String(value));
  if (!match) return String(value);
  const [, sign = "", whole = "", fraction = "", exponent] = match;
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  const end = digits.slice(point);
  return `${sign}${digits.slice(0, point).padEnd(point, "0")}${end ? `.${end}` : ""}`;
}

/**
 * What a field for a number holds when the user wrote something else than digits with the decimal
 * sign of their own language. What it means depends on that language: "1,250" is more than a
 * thousand in English, and a little more than one in Norwegian. Anything that is only digits is
 * held as the service writes it, with a point, and is shown with the sign of the language.
 */
export interface Written {
  written: string;
  language: string;
}

const isWritten = (state: unknown): state is Written =>
  typeof state === "object" && state !== null && Object.hasOwn(state, "written");

/** The sign before the decimals of a number in a language: a comma or a point. */
function decimalSign(language: string): "," | "." {
  const parts = new Intl.NumberFormat(language).formatToParts(1.5);
  return parts.find((part) => part.type === "decimal")?.value === "," ? "," : ".";
}

/** What a field for a number holds after the user wrote a text in it. */
export function numberState(text: string, language: string): string | Written {
  const sign = decimalSign(language);
  const plain = sign === "," ? /^-?\d*(,\d*)?$/ : /^-?\d*(\.\d*)?$/;
  return plain.test(text) ? text.replace(",", ".") : { written: text, language };
}

/** What the field shows for what it holds: see `numberState`. */
export function numberText(state: unknown, language: string): string {
  if (isWritten(state)) return state.written;
  return typeof state === "string" ? state.replaceAll(".", decimalSign(language)) : "";
}

/** A number with a sign between the thousands, whatever the sign is. */
const GROUPED = /^-?\d{1,3}([.,'’\s])(?:\d{2,3}\1)*\d{3}(?:[.,]\d+)?$/u;

/**
 * The number the user wrote, with a point before its decimals. Nothing is guessed: a sign that can
 * stand between the thousands, and is not the decimal sign of the language, is a mistake.
 */
function readNumber(text: string, sign: "," | "."): { number: string } | { error: Mistake } {
  const plain = text.trim();
  const [, whole, used, decimals] = /^(-?\d+)(?:([.,])(\d+))?$/.exec(plain) ?? [];
  if (whole === undefined) return { error: GROUPED.test(plain) ? "grouped" : "invalidValue" };
  if (used !== undefined && used !== sign && GROUPED.test(plain) && !/^-?0/.test(plain)) {
    return { error: "grouped" };
  }
  return { number: decimals === undefined ? whole : `${whole}.${decimals}` };
}

/** What an input holds while the user fills it in, from a value of the service. */
export function toState(value: unknown, field: FieldMeta): unknown {
  if (field.array) {
    const list = Array.isArray(value) ? value : [];
    return list.map((v) => toState(v, { ...field, array: false }));
  }
  if (field.type === "bool") {
    if (typeof value === "boolean") return value;
    // An input that may be left out starts as the service would fill it in, or as not answered,
    // so that a switch nobody touched never sends a false over a default of true.
    if (typeof field.default === "boolean") return field.default;
    return field.nullable || field.optional ? null : false;
  }
  if (field.type === "file") return null;
  if (value === null || value === undefined) return "";
  if (field.type === "timestamp") return localTime(String(value));
  if (field.type === "json") return JSON.stringify(value, null, 2);
  return typeof value === "number" ? writtenOut(value) : String(value);
}

/**
 * What is wrong with what the user typed, found before anything is sent: it is not a value of the
 * type, a value is needed, or it is outside a limit of the input. The service still decides.
 */
export type Mistake =
  | "invalidJson"
  | "invalidValue"
  | "needed"
  | "badPattern"
  | "notChosen"
  | "notEmail"
  /** A number with a sign between the thousands, or with one that may be that. */
  | "grouped"
  /** The caller may not read the value there is, so the form cannot know what to send. */
  | "unseen"
  | {
      limit:
        | "tooLong"
        | "tooShort"
        | "tooSmall"
        | "tooLarge"
        | "tooManyDecimals"
        | "notDecimal"
        | "tooMany";
      n: number | string;
    };

/** A mistake in the words of the renderer, with the limit in the form of the user's language. */
export function mistakeText(mistake: Mistake, format: Format, field?: FieldMeta): string {
  if (mistake === "grouped") {
    const digits = field?.type === "int" ? 0 : (field?.scale ?? 1);
    const options = { useGrouping: false, minimumFractionDigits: digits };
    const n = new Intl.NumberFormat(format.language, options).format(digits ? 1234.5 : 1234);
    return fill(format.words.grouped, { n });
  }
  if (mistake === "badPattern") {
    const n = field && exampleOf(field);
    return n ? fill(format.words.badPatternLike, { n }) : format.words.badPattern;
  }
  if (typeof mistake === "string") return format.words[mistake];
  const number =
    field &&
    ["int", "float", "decimal"].includes(field.type) &&
    (mistake.limit === "tooSmall" || mistake.limit === "tooLarge");
  const n = number
    ? formatValue(mistake.n, { ...field, array: false }, format)
    : new Intl.NumberFormat(format.language).format(Number(mistake.n));
  return fill(format.words[mistake.limit], { n });
}

/** The first characters of each kind that an example is made of. */
const KIND = { d: "1234567890", A: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", a: "abcdefghijklmnopqrstuvwxyz" };

/** The characters that a class such as `[A-Z0-9]` allows, as far as an example needs them. */
function classOf(inside: string): string | null {
  const range = /^(?:([A-Z])-([A-Z])|([a-z])-([a-z])|(\d)-(\d)|(\\d))/.exec(inside);
  if (range) {
    const [, A, Z, a, z, from, to] = range;
    if (A && Z) return KIND.A.slice(KIND.A.indexOf(A), KIND.A.indexOf(Z) + 1);
    if (a && z) return KIND.a.slice(KIND.a.indexOf(a), KIND.a.indexOf(z) + 1);
    if (from && to) return "0123456789".slice(Number(from), Number(to) + 1);
    return KIND.d;
  }
  return /^[A-Za-z0-9]+$/.test(inside) ? inside : null;
}

/**
 * A text that fits the pattern of an input, such as "ABC-1234", so that the user sees what is
 * asked for. Only for a pattern of plain characters, classes and counts, which is what a code or a
 * number has. Any other gives `null`, and so does an example that does not fit after all.
 */
export function exampleOf(field: FieldMeta): string | null {
  const pattern = field.constraints?.pattern;
  if (pattern === undefined) return null;
  const part =
    /(\\d|\[(?!\^)[^\]\\]*(?:\\d)?[^\]\\]*\]|\\[-./()+*?[\]{}|]|[^\\()[\]{}|.*+?^$])(?:\{(\d+)(,(\d*))?\}|([*+?]))?/uy;
  const used: Record<string, number> = {};
  let text = "";
  while (part.lastIndex < pattern.length) {
    const found = part.exec(pattern);
    if (!found) return null;
    const [, one = "", least, open, most, sign] = found;
    let count = 1;
    if (least !== undefined) count = Number(least);
    else if (sign === "+") count = 3;
    else if (sign) count = 0;
    if (open && count === 0 && most !== "0") count = 1;
    if (count > 40) return null;
    const allowed =
      one === "\\d"
        ? KIND.d
        : one.startsWith("[")
          ? classOf(one.slice(1, -1))
          : one.startsWith("\\")
            ? one.slice(1)
            : one;
    if (!allowed) return null;
    const characters = [...allowed];
    const literal = characters.length === 1;
    for (let i = 0; i < count; i++) {
      // The digits go on through the whole example, so that it looks like one.
      const place = used[allowed] ?? 0;
      text += characters[literal ? 0 : place % characters.length];
      used[allowed] = place + 1;
    }
  }
  return text !== "" && outside(text, { ...field, array: false }) === null ? text : null;
}

/**
 * A message of the service for one field, as a mistake that the renderer has words for. The
 * service writes to the one who calls it, in English. A message that is not known is `null`, and
 * is shown as it is.
 */
export function knownMessage(message: string): Mistake | null {
  if (message === "Is required." || message === "Must not be null.") return "needed";
  if (message === "Does not match the required pattern.") return "badPattern";
  if (message === "Must be an email address.") return "notEmail";
  if (
    /^Must be (a whole number|a number|true or false|a date, such as .+|a UUID|one of: .+|an RFC 3339 time with a time zone)\.$/.test(
      message,
    )
  ) {
    return "invalidValue";
  }
  const limits = [
    ["tooShort", /^Must have at least (\d+) characters\.$/],
    ["tooLong", /^Must have at most (\d+) characters\.$/],
    ["tooMany", /^Must have at most (\d+) items\.$/],
    ["notDecimal", /^Must be a decimal number in a text, with at most (\d+) decimals\.$/],
    ["tooSmall", /^Must be at least (-?\d+(?:\.\d+)?)\.$/],
    ["tooLarge", /^Must be at most (-?\d+(?:\.\d+)?)\.$/],
  ] as const;
  for (const [limit, form] of limits) {
    const n = form.exec(message)?.[1];
    if (n !== undefined) return { limit, n };
  }
  return null;
}

/** Compares two decimals as the texts they are, and never as floats: below 0, 0 or above 0. */
export function compareDecimal(a: string, b: string): number {
  const parts = (text: string) => {
    const negative = text.startsWith("-");
    const [whole = "", fraction = ""] = text.replace(/^[-+]/, "").split(".");
    return { negative, whole: whole.replace(/^0+(?=\d)/, ""), fraction };
  };
  const x = parts(a);
  const y = parts(b);
  const size = (p: typeof x, q: typeof x) => {
    if (p.whole.length !== q.whole.length) return p.whole.length - q.whole.length;
    const width = Math.max(p.fraction.length, q.fraction.length);
    const left = p.whole + p.fraction.padEnd(width, "0");
    const right = q.whole + q.fraction.padEnd(width, "0");
    return left < right ? -1 : left > right ? 1 : 0;
  };
  const zero = (p: typeof x) => /^0*$/.test(p.whole + p.fraction);
  if (zero(x) && zero(y)) return 0;
  if (x.negative !== y.negative) return x.negative ? -1 : 1;
  return x.negative ? size(y, x) : size(x, y);
}

/** The number of characters of a text, counted as the service counts them: in code points. */
export const lengthOf = (text: string) => [...text].length;

/**
 * Whether a value is outside a limit of its input: the first limit it breaks, or `null`. A
 * renderer may check before it sends, so that the user hears it at once and in their own language.
 */
export function outside(value: unknown, field: FieldMeta): Mistake | null {
  const limits = field.constraints;
  if (!limits || value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = outside(item, { ...field, array: false });
      if (found) return found;
    }
    return null;
  }
  if (typeof value === "string" && (field.type === "string" || field.type === "email")) {
    const length = lengthOf(value);
    if (limits.max_len !== undefined && length > limits.max_len) {
      return { limit: "tooLong", n: limits.max_len };
    }
    if (limits.min_len !== undefined && length < limits.min_len) {
      return { limit: "tooShort", n: limits.min_len };
    }
    if (limits.pattern !== undefined) {
      // A pattern is an I-Regexp for the whole value. One that this engine cannot read is left
      // to the service.
      try {
        if (!new RegExp(`^(?:${limits.pattern})$`, "u").test(value)) return "badPattern";
      } catch {}
    }
    return null;
  }
  const below = (limit: number | string) =>
    field.type === "decimal"
      ? compareDecimal(String(value), String(limit)) < 0
      : Number(value) < Number(limit);
  const above = (limit: number | string) =>
    field.type === "decimal"
      ? compareDecimal(String(value), String(limit)) > 0
      : Number(value) > Number(limit);
  if (!["int", "float", "decimal"].includes(field.type)) return null;
  if (limits.min !== undefined && below(limits.min)) return { limit: "tooSmall", n: limits.min };
  if (limits.max !== undefined && above(limits.max)) return { limit: "tooLarge", n: limits.max };
  return null;
}

/** A size in bytes as a person reads it: "5 MB". */
export function formatBytes(bytes: number, language: string): string {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  const options = { style: "unit", unit: units[unit], maximumFractionDigits: 1 } as const;
  try {
    return new Intl.NumberFormat(language, options).format(size);
  } catch {
    return `${bytes} B`;
  }
}

export type Sent = { value: unknown } | { empty: true } | { error: Mistake };

/** The value to send for what an input holds. An empty input has no value. */
export function fromState(state: unknown, field: FieldMeta): Sent {
  if (field.array) {
    const list: unknown[] = [];
    for (const item of Array.isArray(state) ? state : []) {
      const sent = fromState(item, { ...field, array: false });
      if ("error" in sent) return sent;
      if ("value" in sent) list.push(sent.value);
    }
    return { value: list };
  }
  if (state === UNREAD) return { error: "invalidValue" };
  if (isSearch(state)) return state.search.trim() ? { error: "notChosen" } : { empty: true };
  if (field.type === "bool") return typeof state === "boolean" ? { value: state } : { empty: true };
  if (field.type === "file") return state ? { value: (state as Uploaded).file } : { empty: true };
  const text = isWritten(state) ? state.written : typeof state === "string" ? state : "";
  // A field with only spaces in it is empty, for every type but a text.
  if (text === "" || (field.type !== "string" && text.trim() === "")) return { empty: true };
  switch (field.type) {
    case "int":
    case "float":
    case "decimal": {
      // Digits only: Number() also reads "0x10" and "1e3", and rounds a whole number that is
      // too large to another one.
      const read = readNumber(text, isWritten(state) ? decimalSign(state.language) : ".");
      if ("error" in read) {
        // A text that no user wrote is only right or wrong.
        return { error: isWritten(state) ? read.error : "invalidValue" };
      }
      const [whole = "", decimals = ""] = read.number.split(".");
      if (field.type === "decimal") {
        // Sent as text with its scale, and never as a float.
        const scale = field.scale ?? 0;
        if (decimals.length > scale) return { error: { limit: "tooManyDecimals", n: scale } };
        const plain = whole.replace(/^(-?)0+(?=\d)/, "$1");
        return { value: scale ? `${plain}.${decimals.padEnd(scale, "0")}` : plain };
      }
      const number = Number(read.number);
      const ok = field.type === "float" || (decimals === "" && Number.isSafeInteger(number));
      return ok ? { value: number } : { error: "invalidValue" };
    }
    case "timestamp": {
      const date = new Date(text);
      return Number.isNaN(date.getTime())
        ? { error: "invalidValue" }
        : { value: date.toISOString() };
    }
    case "json":
      try {
        return { value: JSON.parse(text) };
      } catch {
        return { error: "invalidJson" };
      }
    default:
      return { value: text };
  }
}

/**
 * Whether the user must fill in the input: it can be neither left out nor `null`. A switch always
 * has a value, and a list may be empty.
 */
export function needsValue(field: FieldMeta): boolean {
  if (field.array || (field.type === "bool" && !field.nullable)) return false;
  return !field.optional && !field.nullable && field.default === undefined;
}

/** A text that may be longer than this is written in a field of several lines. */
export const LONG_TEXT = 200;

/**
 * How a text is filled in: `long` over several lines, when its limit is far above one line.
 * `open` starts as one line and grows: a text without a limit, or one that has line breaks. A
 * field of one line takes the line breaks out of what it is given. `null` is such a field, and so
 * is a `short` one, such as a value in a list, until it is given a text with line breaks.
 */
export function textShape(field: FieldMeta, state: unknown, short = false): "long" | "open" | null {
  if (field.type !== "string") return null;
  const most = field.constraints?.max_len;
  if (most !== undefined && most > LONG_TEXT) return "long";
  return (most === undefined && !short) || (typeof state === "string" && /[\r\n]/.test(state))
    ? "open"
    : null;
}

/**
 * An action or a form with a `null` for an input that does not take `null` cannot be used. Neither
 * can one with a value that the caller may not read: what would be sent is not what there is.
 */
export function blocked(
  inputs: Record<string, FieldMeta>,
  values: Record<string, unknown> = {},
): boolean {
  return Object.entries(values).some(
    ([name, value]) => value === undefined || (value === null && !inputs[name]?.nullable),
  );
}

/** Why an action or a form is `blocked`, in the words of the renderer. */
export function blockedText(values: Record<string, unknown> = {}, words: Words): string {
  return Object.values(values).includes(undefined) ? words.cannotSee : words.cannot;
}

/** What a field of a form started with: the value of the service, and what the input then held. */
export interface First {
  value: unknown;
  state: unknown;
  /** Whether the value came from `initial`, and not from the default of the input. */
  initial: boolean;
  /** The caller may not read the value, so what it is now is not known. */
  hidden?: boolean;
}

/**
 * What a field of a form starts with: its `initial` when it has the key, also when the value
 * turned out to be `null`, and otherwise the default of the input.
 */
export function firstOf(field: FieldMeta, given: { initial?: unknown }): First {
  const initial = Object.hasOwn(given, "initial");
  const value = (initial ? given.initial : field.default) ?? null;
  const hidden = initial && given.initial === undefined;
  return { value, state: toState(value, field), initial, ...(hidden ? { hidden } : {}) };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// What a form holds is one thing for each input: what the user made of it, or nothing. An input the
// user has not changed is not held at all. It shows what the row says, now and after every answer,
// so nothing old can be sent for it. An input the user has changed stays theirs until it is saved.

/** What the user made of one input. */
export interface Typed {
  state: unknown;
  /** What the input held that the user knows of: what they typed over, and what they have sent. */
  known: readonly unknown[];
}

/** What each input of a form holds: what the user made of it, or what it starts with. */
export function shownStates(first: Record<string, First>, typed: Record<string, Typed>): Row {
  return Object.fromEntries(
    Object.entries(first).map(([name, { state }]) => [
      name,
      Object.hasOwn(typed, name) ? typed[name]!.state : state,
    ]),
  );
}

const without = (typed: Record<string, Typed>, name: string) => {
  const { [name]: _, ...rest } = typed;
  return rest;
};

/**
 * The user changed an input. One that is put back to what it started with is not changed any
 * more, except while a command runs: what the row holds is then about to be something else.
 */
export function typeOver(
  typed: Record<string, Typed>,
  name: string,
  state: unknown,
  first: First | undefined,
  running = false,
): Record<string, Typed> {
  if (!running && same(state, first?.state)) return without(typed, name);
  const known = Object.hasOwn(typed, name) ? typed[name]!.known : [first?.state];
  return { ...typed, [name]: { state, known } };
}

/** What is still the user's after the command that sent `sent` went well: what came after it. */
export function afterSave(
  typed: Record<string, Typed>,
  sent: Row,
  first: Record<string, First>,
): Record<string, Typed> {
  const kept: Record<string, Typed> = {};
  for (const [name, { state, known }] of Object.entries(typed)) {
    const from = Object.hasOwn(first, name) ? first[name] : undefined;
    // An input that does not follow a row, and is as it starts, is done with.
    const asNew = !from?.initial && same(state, from?.state);
    if (!same(state, sent[name]) && !asNew) kept[name] = { state, known: [...known, sent[name]] };
  }
  return kept;
}

/** Whether the row got another value for an input after the user began to change it. */
export function changedUnder(typed: Typed | undefined, first: First | undefined): boolean {
  if (!typed || !first?.initial || same(typed.state, first.state)) return false;
  return !typed.known.some((state) => same(state, first.state));
}

/** A time that nobody changed is sent back exactly as it was, whatever form it had. */
function untouched(state: unknown, field: FieldMeta, first: First | undefined): boolean {
  return (
    field.type === "timestamp" &&
    first !== undefined &&
    !isNothing(first.value) &&
    same(state, first.state)
  );
}

/**
 * The body of a command. A value from `initial` that the user emptied is sent as `null` when the
 * input may be `null`. Otherwise a field the user left empty is left out when the input may be
 * left out, and is sent as `null` when it may not. An input that takes neither is needed: that is
 * an error at the field, and nothing is sent.
 *
 * A list follows the same rule, so that a list nobody touched never empties a stored one: a list
 * that started empty and is empty is left out when it may be. Only a list that had values, and
 * that the user emptied, is sent as an empty list, or as `null` when it came from `initial` and
 * the input may be `null`.
 */
export function commandBody(
  inputs: Record<string, FieldMeta>,
  values: Record<string, unknown> = {},
  states: Record<string, unknown> = {},
  first: Record<string, First> = {},
): { body: Row; errors: Record<string, Mistake> } {
  const body: Row = {};
  const errors: Record<string, Mistake> = {};
  for (const [name, value] of Object.entries(values)) body[name] = value ?? null;
  for (const [name, state] of Object.entries(states)) {
    const field = inputs[name] ?? { type: "string" };
    const from = Object.hasOwn(first, name) ? first[name] : undefined;
    if (untouched(state, field, from)) {
      body[name] = from!.value;
      continue;
    }
    // What is stored is not known here, and the user has not said what it is to be. An empty
    // field would take away something that nobody has seen.
    if (from?.hidden && same(state, from.state)) {
      if (!field.optional && field.default === undefined) errors[name] = "unseen";
      continue;
    }
    const sent = fromState(state, field);
    if ("error" in sent) {
      errors[name] = sent.error;
      continue;
    }
    if ("value" in sent && !holdsNothing(sent.value, field)) {
      const limit = outside(sent.value, field);
      if (limit) errors[name] = limit;
      else body[name] = sent.value;
      continue;
    }
    // The field is empty. What it started with decides what that means.
    const start = from ? fromState(from.state, field) : { empty: true as const };
    const had = "value" in start && !holdsNothing(start.value, field);
    const free = field.optional || field.default !== undefined;
    if (field.nullable && from?.initial && had) body[name] = null;
    else if (field.array) {
      if (had || !free) body[name] = [];
    } else if (free) continue;
    else if (field.nullable) body[name] = null;
    else errors[name] = "needed";
  }
  return { body, errors };
}

// --- Filters ------------------------------------------------------------------------------------

/** Rows of a view to choose from: `value` is sent, and `label` is shown. */
export interface Options {
  view: string;
  params?: Record<string, unknown>;
  value: string;
  label: string;
}

/** A filter of a list: a param of the view, and what the document says about it. */
export interface Filter {
  param: string;
  label?: Text;
  options?: Options;
  /** The value the filter starts with. */
  initial?: unknown;
}

/**
 * The param of a filter as an input. A param that the view needs cannot be emptied. Any other
 * can, and is then not sent: the service fills in the default of the param itself.
 */
export function filterField(
  view: ViewMeta | undefined,
  param: string,
): { field: FieldMeta; needed: boolean } {
  const meta: FieldMeta =
    view && Object.hasOwn(view.params, param) ? view.params[param]! : { type: "string" };
  const needed = !meta.optional && meta.default === undefined;
  return { field: { ...meta, default: undefined, optional: false, nullable: !needed }, needed };
}

/** What each filter starts with. A filter without `initial` starts empty. */
export function filterFirst(
  view: ViewMeta | undefined,
  filters: readonly Filter[],
): Record<string, First> {
  const first: Record<string, First> = {};
  for (const filter of filters) {
    const { field } = filterField(view, filter.param);
    const value = filter.initial ?? null;
    first[filter.param] = { value, state: toState(value, field), initial: value !== null };
  }
  return first;
}

/**
 * The request of a list: the values of the component, the filters that are set, and the order.
 * A filter that is empty is not sent. With an error, the view must not be asked: what the user
 * typed is not a value, or a param the view needs is empty.
 */
export function listRequest(
  view: ViewMeta | undefined,
  given: {
    params?: Record<string, unknown>;
    filters: readonly Filter[];
    sort?: readonly { field: string; dir: "asc" | "desc" }[];
  },
  states: Record<string, unknown>,
  first: Record<string, First> = {},
): { request: { params: Row; sort_by?: unknown; count?: true }; errors: Record<string, Mistake> } {
  const params: Row = { ...given.params };
  const errors: Record<string, Mistake> = {};
  for (const { param } of given.filters) {
    const { field, needed } = filterField(view, param);
    const from = Object.hasOwn(first, param) ? first[param] : undefined;
    // A list is asked with what is chosen, also while the user searches for something else.
    const state = settled(states[param]);
    if (untouched(state, field, from)) {
      params[param] = from!.value;
      continue;
    }
    const sent = fromState(state, field);
    if ("error" in sent) errors[param] = sent.error;
    else if ("value" in sent && !holdsNothing(sent.value, field)) {
      const limit = outside(sent.value, field);
      if (limit) errors[param] = limit;
      else params[param] = sent.value;
    } else if (needed) errors[param] = "needed";
  }
  const request = {
    params,
    ...(given.sort?.length ? { sort_by: given.sort } : {}),
    // A view that can count says how many rows there are, so that the user knows where they are.
    ...(view?.count ? { count: true as const } : {}),
  };
  return { request, errors };
}

// --- Order --------------------------------------------------------------------------------------

export interface Sort {
  field: string;
  dir: "asc" | "desc";
}

/** What `aria-sort` says about a column: the first field of the order is the one that shows. */
export function sortState(
  sort: readonly Sort[] | undefined,
  field: string,
): "ascending" | "descending" | "none" {
  const first = sort?.[0];
  if (first?.field !== field) return "none";
  return first.dir === "asc" ? "ascending" : "descending";
}

/**
 * The order after the user asked for a column: first upwards, then downwards, and the third time
 * the order of the document again, which is `null` here.
 */
export function nextSort(chosen: Sort | null, field: string): Sort | null {
  if (chosen?.field !== field) return { field, dir: "asc" };
  return chosen.dir === "asc" ? { field, dir: "desc" } : null;
}

// --- Views --------------------------------------------------------------------------------------

/** What a component knows of its view: the state, the rows, and the requests that run. */
export interface Loaded {
  /** A view is waiting, has rows, has no rows, or failed. */
  state: "waiting" | "rows" | "empty" | "error";
  rows: Row[];
  cursor: string | null;
  /** How many rows the view has in all, when it said so. */
  total: number | null;
  /** Why the view could not be read. With rows, why it could not be asked again. */
  error: unknown;
  /** The view is asked again, and the rows shown are from the answer before. */
  asking: boolean;
  loadingMore: boolean;
  /** The next page could not be read. The rows stay. */
  moreError: unknown;
}

export const WAITING: Loaded = {
  state: "waiting",
  rows: [],
  cursor: null,
  total: null,
  error: null,
  asking: false,
  loadingMore: false,
  moreError: null,
};

export type RowsEvent =
  | { type: "ask" }
  | { type: "answer"; rows: Row[]; cursor: string | null; total?: number | null }
  /** With `keep`, the rows that are shown are still the right ones, and stay. See `keepsRows`. */
  | { type: "failed"; error: unknown; keep?: boolean }
  | { type: "more" }
  | { type: "page"; rows: Row[]; cursor: string | null; total?: number | null }
  | { type: "pageFailed"; error: unknown };

/**
 * Whether what was read before may still be shown after this error. Not when the service says that
 * the caller may not see it, or that it is not there.
 */
export function keepsRows(error: unknown): boolean {
  return !["Unauthorized", "Forbidden", "NotFound"].includes(errorCode(error) ?? "");
}

/** What a view is after something happened. */
export function rowsStep(now: Loaded, event: RowsEvent): Loaded {
  switch (event.type) {
    case "ask":
      // The rows that are shown stay until the answer is there. An error does not.
      if (now.state === "rows" || now.state === "empty") {
        return { ...now, asking: true, error: null, loadingMore: false, moreError: null };
      }
      return WAITING;
    case "answer": {
      const state = event.rows.length ? "rows" : "empty";
      const total = event.total ?? null;
      return { ...WAITING, state, rows: event.rows, cursor: event.cursor, total };
    }
    case "failed":
      // The forms in the rows hold what the user has typed.
      if (event.keep && now.state === "rows") {
        const error = event.error ?? new Error("failed");
        return { ...now, asking: false, loadingMore: false, error };
      }
      return { ...WAITING, state: "error", error: event.error ?? new Error("failed") };
    case "more":
      return { ...now, loadingMore: true, moreError: null };
    case "page":
      return {
        ...now,
        rows: [...now.rows, ...event.rows],
        cursor: event.cursor,
        total: event.total ?? now.total,
        loadingMore: false,
      };
    case "pageFailed":
      return { ...now, loadingMore: false, moreError: event.error ?? new Error("failed") };
  }
}

/** A page of a view, as the service answers. */
export interface Page {
  items: object[];
  page_info: { has_more: boolean; next_cursor: string | null; total?: number };
}

/** A choice among this few is made in a plain list. Among more, the user can search. */
export const FEW = 20;

/**
 * The order of rows to choose from, by what the user reads: numbers and times by their value, and
 * everything else as the language orders its words.
 */
export function byShown(field: FieldMeta | undefined, language: string) {
  const words = new Intl.Collator(language, { numeric: true });
  const dated = field?.type === "date" || field?.type === "timestamp";
  return (a: { value: unknown; label: string }, b: { value: unknown; label: string }): number => {
    const [x, y] = [a.value, b.value];
    if (typeof x === "number" && typeof y === "number") return x - y;
    if (typeof x === "string" && typeof y === "string") {
      if (field?.type === "decimal") return compareDecimal(x, y);
      if (dated) return x < y ? -1 : x > y ? 1 : 0;
    }
    return words.compare(a.label, b.label);
  };
}

/** The rows to choose from that have been read so far. */
export interface SoFar {
  rows: Row[];
  /** Where the next rows are, or `null` when there are no more. */
  cursor: string | null;
  /** The version of the view that the rows are from. Rows of an older one are read again. */
  version: number;
  /** Why the last request failed. The rows from before it stay. */
  error: unknown;
}

/**
 * Reads on in the rows to choose from: the next page, or, when nothing has been read for this
 * version of the view, from the start, as far as was read before. Not further: a view can have
 * more rows than anyone wants to wait for, so the rest is read when the user looks for it.
 */
export async function readOn(
  ask: (cursor: string | null) => Promise<Page>,
  before: SoFar | null,
  version: number,
): Promise<SoFar> {
  let cursor = before?.version === version ? before.cursor : null;
  const old = before?.rows ?? [];
  let rows = cursor ? old : [];
  const enough = cursor ? 0 : Math.max(old.length, FEW + 1);
  try {
    do {
      const page: Page = await ask(cursor);
      rows = [...rows, ...(page.items as Row[])];
      cursor = page.page_info.has_more ? page.page_info.next_cursor : null;
    } while (cursor && rows.length < enough);
    return { rows, cursor, version, error: null };
  } catch (failure) {
    const error = failure ?? new Error("failed");
    // A place in the rows that the service does not know any more: they are read from the start.
    const lost = errorCode(error) === "InvalidCursor";
    if (!keepsRows(error)) return { rows: [], cursor: null, version: Number.NaN, error };
    if (!lost && rows.length > 0 && rows.length >= old.length) {
      return { rows, cursor, version, error };
    }
    return { rows: old, cursor: null, version: Number.NaN, error };
  }
}

/** What has been read once for a screen, such as the rows to choose from. */
export interface Read<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
}

const NOT_READ: Read<never> = { data: null, error: null, loading: true };

/** Reads something. It gets what was read before, so that it can read on from there. */
type Load = (before: unknown) => Promise<unknown>;

interface Entry {
  read: Read<unknown>;
  version: number;
  run: number;
  listeners: Set<() => void>;
}

/**
 * What several components of a screen read together: each thing is asked for once, however many
 * of them show it. A new `version` asks again, and what was read stays until the answer is there.
 */
export class Reads {
  private entries = new Map<string, Entry>();

  private entry(key: string): Entry {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { read: NOT_READ, version: Number.NaN, run: 0, listeners: new Set() };
      this.entries.set(key, entry);
    }
    return entry;
  }

  get<T>(key: string): Read<T> {
    return (this.entries.get(key)?.read ?? NOT_READ) as Read<T>;
  }

  subscribe(key: string, listener: () => void): () => void {
    const { listeners } = this.entry(key);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }

  /** Reads what `key` names, unless it has been read, or is being read, for this version. */
  need(key: string, load: Load, version = 0): void {
    const entry = this.entry(key);
    if (entry.version === version) return;
    entry.version = version;
    this.load(entry, load);
  }

  /** Reads once more, after an error or to read further. Not while it is being read. */
  again(key: string, load: Load): void {
    const { read, run } = this.entry(key);
    if (run === 0 || !read.loading) this.load(this.entry(key), load);
  }

  private load(entry: Entry, load: Load): void {
    const run = ++entry.run;
    const set = (read: Read<unknown>) => {
      if (run !== entry.run) return;
      entry.read = read;
      for (const listener of [...entry.listeners]) listener();
    };
    const before = entry.read.data;
    set({ data: before, error: null, loading: true });
    Promise.resolve()
      .then(() => load(before))
      .then(
        (data) => set({ data, error: null, loading: false }),
        (error) => set({ data: null, error: error ?? new Error("failed"), loading: false }),
      );
  }
}

// --- Commands -----------------------------------------------------------------------------------

/** A key that is not used before. Outside https a browser has no `randomUUID`. */
export function newKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Sends the requests of one command: one at a time. The idempotency key is new each time the user
 * asks, and the same when the request is tried again.
 */
export class Sender<T> {
  private last: { body: Row; key?: string } | null = null;
  private running = false;
  private request: (body: Row, key?: string) => Promise<T>;
  private key: () => string | undefined;

  constructor(request: (body: Row, key?: string) => Promise<T>, key: () => string | undefined) {
    this.request = request;
    this.key = key;
  }

  /** Sends a new request. Gives `null`, and sends nothing, while another one runs. */
  send(body: Row): Promise<T> | null {
    if (this.running) return null;
    this.last = { body, key: this.key() };
    return this.again();
  }

  /** Sends the last request once more. */
  again(): Promise<T> | null {
    const last = this.last;
    if (!last || this.running) return null;
    this.running = true;
    return Promise.resolve()
      .then(() => this.request(last.body, last.key))
      .finally(() => {
        this.running = false;
      });
  }
}

// --- Tabs ---------------------------------------------------------------------------------------

/** The tab a key leads to from the tab at `index`, or `null` when the key is not for the tabs. */
export function tabKey(key: string, index: number, count: number): number | null {
  if (count === 0) return null;
  if (key === "ArrowRight") return (index + 1) % count;
  if (key === "ArrowLeft") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

// --- The question of a confirm ------------------------------------------------------------------

/**
 * What a key does in a question with `count` answers, when the keyboard is at the answer `at`:
 * Escape answers no, and Tab goes round among the answers, so that it never leaves the question.
 * `null` when the key is left to the browser.
 */
export function confirmKey(
  key: string,
  shift: boolean,
  at: number,
  count: number,
): "no" | number | null {
  if (key === "Escape") return "no";
  if (key !== "Tab" || count === 0) return null;
  if (at < 0) return 0;
  if (shift && at === 0) return count - 1;
  if (!shift && at === count - 1) return 0;
  return null;
}

// --- Addresses ----------------------------------------------------------------------------------

/** A way with a `null` for a param is not offered. */
export function offered(go: Go | null | undefined): go is Go {
  if (!go) return false;
  return Object.values(go.params ?? {}).every((v) => v !== null && v !== undefined);
}

/** The address of a screen. It holds the params, so that the user can come back to it. */
export function address(go: Go): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(go.params ?? {})) query.set(name, String(value));
  const text = query.toString();
  return `#/${go.screen}${text ? `?${text}` : ""}`;
}

/** The screen of an address. An address that fits no screen gives `null`. */
export function readAddress(
  hash: string,
  screens: Record<string, { params: Record<string, string> }>,
): Go | null {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const screen = screens[path];
  if (!screen || !Object.hasOwn(screens, path)) return null;
  const given = new URLSearchParams(query);
  const params: Record<string, unknown> = {};
  for (const [name, type] of Object.entries(screen.params)) {
    const text = given.get(name);
    if (text === null) return null;
    if (type === "int") {
      if (!/^-?\d+$/.test(text)) return null;
      params[name] = Number(text);
    } else if (type === "bool") {
      if (text !== "true" && text !== "false") return null;
      params[name] = text === "true";
    } else params[name] = text;
  }
  return { screen: path, params };
}

// --- Errors -------------------------------------------------------------------------------------

/** The `code` of an answer that is an error, or `null` when the request got no answer. */
export function errorCode(error: unknown): string | null {
  const code = at(error, "code");
  return typeof code === "string" ? code : null;
}

/** The messages for single fields in a `ValidationError`. */
export function fieldErrors(error: unknown): { field: string; message: string }[] {
  const errors = at(error, "errors");
  return Array.isArray(errors) ? errors : [];
}

/** The stored fields that a `UniqueConflict` is about. The service names them first in `detail`. */
export function conflictFields(error: unknown): string[] {
  if (errorCode(error) !== "UniqueConflict") return [];
  const named = /^(\w+(?:, \w+)*): /.exec(String(at(error, "message") ?? ""))?.[1];
  return named ? named.split(", ") : [];
}

/**
 * What to tell the user about a failed request: never the code or the status. An error of the
 * standard is said in the words of the renderer when the language is not the one the service
 * writes in, and the others with their `detail`. `label` gives the label of a field on the screen.
 */
export function errorText(
  error: unknown,
  words: Words,
  label: (field: string) => string | undefined = () => undefined,
): string {
  const code = errorCode(error);
  if (code === null) return words.noAnswer;
  if (code === "Unauthorized") return words.mustSignIn;
  if (code === "VersionConflict") return words.changed;
  if (code === "UniqueConflict") {
    // The name of a stored field says nothing to the user, and neither does one they cannot see.
    const names = conflictFields(error).flatMap((field) => label(field) ?? []);
    if (names.length === 0) return words.inUse;
    const text = names.length === 1 ? words.inUseOne : words.inUseMore;
    return fill(text, { names: names.join(", ") });
  }
  if (Object.hasOwn(words.codes, code)) return words.codes[code]!;
  const detail = at(error, "message");
  return typeof detail === "string" && detail !== "" && detail !== code ? detail : words.failed;
}
