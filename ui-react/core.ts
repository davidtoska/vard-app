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
}

export interface CommandMeta {
  input: Record<string, FieldMeta>;
  idempotency?: string;
}

/** The part of gen/meta.ts that the components read. It holds names and types, and no rules. */
export interface ServiceMeta {
  service?: { time_zone?: string };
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
    badPattern: "This does not have the form that is needed.",
    fileTooLarge: "The file is too large. At most {n}.",
    typed: "{n} of {total} characters",
    cannot: "This cannot be done here: a value is missing.",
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
    badPattern: "Dette har ikke den formen som trengs.",
    fileTooLarge: "Filen er for stor. Høyst {n}.",
    typed: "{n} av {total} tegn",
    cannot: "Dette kan ikke gjøres her: en verdi mangler.",
  },
};

export type Words = typeof WORDS.en;

/** The words of signing in: see sign-in.tsx. */
const SIGN_IN_WORDS = {
  en: {
    login: "User name",
    password: "Password",
    both: "Write your user name and your password.",
    forgotten: "Forgotten your password? Ask an administrator for a new link.",
    wrong: "The user name or the password is wrong.",
    noAccess: "You have no access here yet. Ask an administrator.",
    tooMany: "Too many attempts. Try again in {n} minutes.",
    tooManyOne: "Too many attempts. Try again in a minute.",
    busy: "The server is busy. Try again in a moment.",
    linkNotValid: "This link has been used or is too old. Ask for a new one.",
    loginTaken: "Another user signs in with this name.",
    ownAccount: "You cannot close your own account.",
    ended: "Your session has ended. Sign in again.",
    again: "Sign in again",
    endedKept: "Your session has ended. What you have typed is kept until you are signed in again.",
    other: "{name} has signed in in this browser.",
    continueAs: "Continue as {name}",
    signOut: "Sign out",
    choose: "Choose a password",
    change: "Change password",
    current: "Your password now",
    newPassword: "New password",
    advice: "At least 12 characters. A few words together are easy to remember.",
    show: "Show the password",
    tooEasy: "This is too easy to guess.",
    notYours: "This is not your password.",
    accounts: "Accounts",
    back: "Back",
    search: "Search",
    invite: "Invite",
    newLink: "New link",
    makeLink: "Make a link",
    close: "Close the account",
    closeAsk: "Close the account of {name}? Nobody gets in with it any more.",
    linkMade:
      "A link for {name}, to choose a password with. It works once, until {time}. It is shown only now: send it in a way that nobody else can read.",
    link: "The link",
    copy: "Copy",
    copied: "Copied",
    moreAccounts: "The first {n} are shown. Search to find the others.",
    noRole: "no role",
    none: "no account",
    invited: "invited",
    active: "active",
    closed: "closed",
    development: "Development:",
    signedInAs: "signed in as",
    nobody: "the one who signs in",
  },
  nb: {
    login: "Brukernavn",
    password: "Passord",
    both: "Skriv brukernavnet og passordet ditt.",
    forgotten: "Glemt passordet? Be en administrator om en ny lenke.",
    wrong: "Brukernavnet eller passordet er feil.",
    noAccess: "Du har ikke tilgang her ennå. Spør en administrator.",
    tooMany: "For mange forsøk. Prøv igjen om {n} minutter.",
    tooManyOne: "For mange forsøk. Prøv igjen om et minutt.",
    busy: "Tjeneren er opptatt. Prøv igjen om litt.",
    linkNotValid: "Lenken er brukt eller for gammel. Be om en ny.",
    loginTaken: "En annen bruker logger inn med dette navnet.",
    ownAccount: "Du kan ikke stenge din egen konto.",
    ended: "Du er logget ut. Logg inn igjen.",
    again: "Logg inn igjen",
    endedKept: "Du er logget ut. Det du har skrevet, er tatt vare på til du er logget inn igjen.",
    other: "{name} har logget inn i denne nettleseren.",
    continueAs: "Fortsett som {name}",
    signOut: "Logg ut",
    choose: "Velg et passord",
    change: "Bytt passord",
    current: "Passordet ditt nå",
    newPassword: "Nytt passord",
    advice: "Minst 12 tegn. Noen ord etter hverandre er lette å huske.",
    show: "Vis passordet",
    tooEasy: "Dette er for lett å gjette.",
    notYours: "Dette er ikke passordet ditt.",
    accounts: "Kontoer",
    back: "Tilbake",
    search: "Søk",
    invite: "Inviter",
    newLink: "Ny lenke",
    makeLink: "Lag en lenke",
    close: "Steng kontoen",
    closeAsk: "Stenge kontoen til {name}? Ingen kommer inn med den lenger.",
    linkMade:
      "En lenke til {name}, for å velge et passord. Den virker én gang, til {time}. Den vises bare nå: send den slik at ingen andre kan lese den.",
    link: "Lenken",
    copy: "Kopier",
    copied: "Kopiert",
    moreAccounts: "De første {n} vises. Søk for å finne de andre.",
    noRole: "ingen rolle",
    none: "ingen konto",
    invited: "invitert",
    active: "aktiv",
    closed: "stengt",
    development: "Utvikling:",
    signedInAs: "logget inn som",
    nobody: "den som logger inn",
  },
};

export type SignInWords = typeof SIGN_IN_WORDS.en;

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

export const signInWordsFor = (language: string): SignInWords =>
  wordsFor(language) === WORDS.nb ? SIGN_IN_WORDS.nb : SIGN_IN_WORDS.en;

/** What a language is called in the language itself. */
export function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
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

/** The value at a path in a row: `assignee.name`. Nothing on the way gives `null`. */
export function at(row: unknown, path: string): unknown {
  let value = row;
  for (const part of path.split(".")) {
    if (value === null || typeof value !== "object") return null;
    value = (value as Row)[part];
  }
  return value ?? null;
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
 * one among `options`, the options of the set. An option that neither has is shown as its id.
 */
export function optionLabel(
  row: unknown,
  path: string,
  options: readonly { id: string; label: string }[] | null,
): string {
  const value = at(row, path);
  if (isNothing(value)) return "";
  const one = (id: unknown) => options?.find((o) => o.id === id)?.label ?? String(id);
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
    case "float":
      return typeof value === "number"
        ? new Intl.NumberFormat(format.language).format(value)
        : String(value);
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
  if (Array.isArray(value)) {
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
  return String(value);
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
  | { limit: "tooLong" | "tooShort" | "tooSmall" | "tooLarge"; n: number | string };

/** A mistake in the words of the renderer, with the limit in the form of the user's language. */
export function mistakeText(mistake: Mistake, format: Format, field?: FieldMeta): string {
  if (typeof mistake === "string") return format.words[mistake];
  const number = field && ["int", "float", "decimal"].includes(field.type);
  const n = number
    ? formatValue(mistake.n, { ...field, array: false }, format)
    : new Intl.NumberFormat(format.language).format(Number(mistake.n));
  return fill(format.words[mistake.limit], { n });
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
  if (field.type === "bool") return typeof state === "boolean" ? { value: state } : { empty: true };
  if (field.type === "file") return state ? { value: (state as Uploaded).file } : { empty: true };
  const text = typeof state === "string" ? state : "";
  // A field with only spaces in it is empty, for every type but a text.
  if (text === "" || (field.type !== "string" && text.trim() === "")) return { empty: true };
  switch (field.type) {
    case "int":
    case "float": {
      // Digits only: Number() also reads "0x10" and "1e3", and rounds a whole number that is
      // too large to another one.
      const plain = text.trim().replace(",", ".");
      const form = field.type === "int" ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/;
      const number = Number(plain);
      const ok = form.test(plain) && (field.type === "float" || Number.isSafeInteger(number));
      return ok ? { value: number } : { error: "invalidValue" };
    }
    case "decimal": {
      // Sent as text with its scale. More digits than the scale are sent as typed, and the
      // service answers. Anything that is not written with digits is never sent.
      const plain = text.trim().replace(",", ".");
      const match = /^(-?\d+)(?:\.(\d+))?$/.exec(plain);
      if (!match) return { error: "invalidValue" };
      const scale = field.scale ?? 0;
      if ((match[2]?.length ?? 0) > scale) return { value: plain };
      return { value: scale ? `${match[1]}.${(match[2] ?? "").padEnd(scale, "0")}` : match[1] };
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

/** Whether a text is filled in over several lines: its limit is far above one line. */
export function isLongText(field: FieldMeta): boolean {
  return field.type === "string" && (field.constraints?.max_len ?? 0) > LONG_TEXT;
}

/** An action or a form with a `null` for an input that does not take `null` cannot be used. */
export function blocked(
  inputs: Record<string, FieldMeta>,
  values: Record<string, unknown> = {},
): boolean {
  return Object.entries(values).some(
    ([name, value]) => (value === null || value === undefined) && !inputs[name]?.nullable,
  );
}

/** What a field of a form started with: the value of the service, and what the input then held. */
export interface First {
  value: unknown;
  state: unknown;
  /** Whether the value came from `initial`, and not from the default of the input. */
  initial: boolean;
}

/** When a form was made ready, and where the service is: its day is the one that counts. */
export interface Moment {
  now: number;
  timeZone?: string;
}

/** The day in a time zone, and so many days later in the calendar. `null` when it is not known. */
function dayOf({ now, timeZone }: Moment, days: number): string | null {
  if (!timeZone) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    }).formatToParts(now);
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const day = new Date(Date.UTC(part("year"), part("month") - 1, part("day") + days));
    const text = day.toISOString().slice(0, 10);
    return /^\d{4}-/.test(text) ? text : null;
  } catch {
    // A browser that does not know the time zone. The service does, and fills it in.
    return null;
  }
}

/**
 * The default of an input as a value. The day and the time of the request are worked out here, so
 * that the user sees what will be stored. A time is in whole minutes, as the field shows it. When
 * it cannot be worked out the field is empty, and the service fills it in.
 */
function defaultIn(field: FieldMeta, moment: Moment | undefined): unknown {
  const given = field.default;
  // The default of a field of JSON may be any object, and is a value as it is.
  if (field.type !== "date" && field.type !== "timestamp") return given;
  if (typeof given !== "object" || given === null || !("var" in given)) return given;
  if (!moment) return null;
  if (given.var === "request.now") {
    return new Date(Math.floor(moment.now / 60_000) * 60_000).toISOString();
  }
  return dayOf(moment, Number((given as { days?: number }).days ?? 0));
}

/**
 * What a field of a form starts with: its `initial` when it has the key, also when the value
 * turned out to be `null`, and otherwise the default of the input.
 */
export function firstOf(field: FieldMeta, given: { initial?: unknown }, moment?: Moment): First {
  const initial = Object.hasOwn(given, "initial");
  const value = (initial ? given.initial : defaultIn(field, moment)) ?? null;
  return { value, state: toState(value, field), initial };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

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
    const sent = fromState(state, field);
    if ("error" in sent) {
      errors[name] = sent.error;
      continue;
    }
    if ("value" in sent && !isNothing(sent.value)) {
      const limit = outside(sent.value, field);
      if (limit) errors[name] = limit;
      else body[name] = sent.value;
      continue;
    }
    // The field is empty. What it started with decides what that means.
    const start = from ? fromState(from.state, field) : { empty: true as const };
    const had = "value" in start && !isNothing(start.value);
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
  /** The value the filter starts with. Without the key, it starts with the default of the param. */
  initial?: unknown;
}

/**
 * The param of a filter as an input. It is needed, and cannot be emptied, when the view needs it,
 * and when it has a default and may not be `null`: it then always has a value.
 */
export function filterField(
  view: ViewMeta | undefined,
  param: string,
): { field: FieldMeta; needed: boolean } {
  const meta: FieldMeta =
    view && Object.hasOwn(view.params, param) ? view.params[param]! : { type: "string" };
  const needed = meta.default === undefined ? !meta.optional : !meta.nullable;
  return { field: { ...meta, default: undefined, optional: false, nullable: !needed }, needed };
}

/** What each filter starts with: its `initial`, or the default of the param, or nothing. */
export function filterFirst(
  view: ViewMeta | undefined,
  filters: readonly Filter[],
  moment?: Moment,
): Record<string, First> {
  const first: Record<string, First> = {};
  for (const filter of filters) {
    const { field } = filterField(view, filter.param);
    const given = Object.hasOwn(filter, "initial");
    const meta = view && Object.hasOwn(view.params, filter.param) && view.params[filter.param];
    const value = (given ? filter.initial : meta && defaultIn(meta, moment)) ?? null;
    first[filter.param] = { value, state: toState(value, field), initial: value !== null };
  }
  return first;
}

/**
 * The request of a list: the values of the component, the filters that are set, and the order.
 * A filter that is empty is not sent, or is sent as `null` when the service would fill in a default.
 * With an error, the view must not be asked: what the user typed is not a value, or a param that
 * must have a value is empty.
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
    const state = states[param];
    if (untouched(state, field, from)) {
      params[param] = from!.value;
      continue;
    }
    const sent = fromState(state, field);
    if ("error" in sent) errors[param] = sent.error;
    else if ("value" in sent && !isNothing(sent.value)) {
      const limit = outside(sent.value, field);
      if (limit) errors[param] = limit;
      else params[param] = sent.value;
    } else if (needed) errors[param] = "needed";
    else if (
      view &&
      Object.hasOwn(view.params, param) &&
      view.params[param]!.default !== undefined
    ) {
      params[param] = null;
    }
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
  | { type: "failed"; error: unknown }
  | { type: "more" }
  | { type: "page"; rows: Row[]; cursor: string | null; total?: number | null }
  | { type: "pageFailed"; error: unknown };

/** What a view is after something happened. */
export function rowsStep(now: Loaded, event: RowsEvent): Loaded {
  switch (event.type) {
    case "ask":
      // The rows that are shown stay until the answer is there. An error does not.
      if (now.state === "rows" || now.state === "empty") {
        return { ...now, asking: true, loadingMore: false, moreError: null };
      }
      return WAITING;
    case "answer": {
      const state = event.rows.length ? "rows" : "empty";
      const total = event.total ?? null;
      return { ...WAITING, state, rows: event.rows, cursor: event.cursor, total };
    }
    case "failed":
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

/** What has been read once for a screen, such as the rows to choose from. */
export interface Read<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
}

const NOT_READ: Read<never> = { data: null, error: null, loading: true };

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
  need(key: string, load: () => Promise<unknown>, version = 0): void {
    const entry = this.entry(key);
    if (entry.version === version) return;
    entry.version = version;
    this.load(entry, load);
  }

  /** Reads once more, after an error. */
  again(key: string, load: () => Promise<unknown>): void {
    this.load(this.entry(key), load);
  }

  private load(entry: Entry, load: () => Promise<unknown>): void {
    const run = ++entry.run;
    const set = (read: Read<unknown>) => {
      if (run !== entry.run) return;
      entry.read = read;
      for (const listener of [...entry.listeners]) listener();
    };
    set({ data: entry.read.data, error: null, loading: true });
    Promise.resolve()
      .then(load)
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

/** What to tell the user about a failed request: `detail`, never the code or the status. */
export function errorText(error: unknown, words: Words): string {
  const code = errorCode(error);
  if (code === null) return words.noAnswer;
  if (code === "Unauthorized") return words.mustSignIn;
  if (code === "VersionConflict") return words.changed;
  const detail = at(error, "message");
  return typeof detail === "string" && detail !== "" && detail !== code ? detail : words.failed;
}
