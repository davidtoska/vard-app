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
  constraints?: { max_len?: number; min?: number | string; max?: number | string };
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
  },
};

export type Words = typeof WORDS.en;

const base = (language: string) => language.toLowerCase().split("-")[0]!;

export function wordsFor(language: string): Words {
  const tag = base(language);
  if (tag === "nb" || tag === "no" || tag === "nn") return WORDS.nb;
  return WORDS.en;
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

export type Sent = { value: unknown } | { empty: true } | { error: "invalidJson" | "invalidValue" };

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
      // Sent as text with its scale. Anything else is sent as typed, and the service answers.
      const plain = text.trim().replace(",", ".");
      const match = /^(-?\d+)(?:\.(\d+))?$/.exec(plain);
      const scale = field.scale ?? 0;
      if (!match || (match[2]?.length ?? 0) > scale) return { value: plain };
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

/** An action or a form with a `null` for an input that does not take `null` cannot be used. */
export function blocked(
  inputs: Record<string, FieldMeta>,
  values: Record<string, unknown> = {},
): boolean {
  return Object.entries(values).some(
    ([name, value]) => (value === null || value === undefined) && !inputs[name]?.nullable,
  );
}

/**
 * The body of a command. A field the user left empty is left out when the input may be left out,
 * and is sent as `null` otherwise.
 */
export function commandBody(
  inputs: Record<string, FieldMeta>,
  values: Record<string, unknown> = {},
  states: Record<string, unknown> = {},
): { body: Row; errors: Record<string, "invalidJson" | "invalidValue"> } {
  const body: Row = {};
  const errors: Record<string, "invalidJson" | "invalidValue"> = {};
  for (const [name, value] of Object.entries(values)) body[name] = value ?? null;
  for (const [name, state] of Object.entries(states)) {
    const field = inputs[name] ?? { type: "string" };
    const sent = fromState(state, field);
    if ("error" in sent) errors[name] = sent.error;
    else if ("value" in sent) body[name] = sent.value;
    else if (!field.optional && field.default === undefined) body[name] = null;
  }
  return { body, errors };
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
