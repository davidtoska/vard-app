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
    open: "Open",
    actions: "Actions",
    needed: "A value is needed.",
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

/** What the user typed is not a value of the type. */
export type Mistake = "invalidJson" | "invalidValue";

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

/**
 * What a field of a form starts with: its `initial` when it has the key, also when the value
 * turned out to be `null`, and otherwise the default of the input.
 */
export function firstOf(field: FieldMeta, given: { initial?: unknown }): First {
  const initial = Object.hasOwn(given, "initial");
  const value = (initial ? given.initial : field.default) ?? null;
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
 * left out, and is sent as `null` when it may not.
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
    if ("error" in sent) errors[name] = sent.error;
    else if ("value" in sent) body[name] = sent.value;
    else if (field.nullable && from?.initial && "value" in fromState(from.state, field)) {
      body[name] = null;
    } else if (!field.optional && field.default === undefined) body[name] = null;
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
): { request: { params: Row; sort_by?: unknown }; errors: Record<string, Mistake | "needed"> } {
  const params: Row = { ...given.params };
  const errors: Record<string, Mistake | "needed"> = {};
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
    else if ("value" in sent && !isNothing(sent.value)) params[param] = sent.value;
    else if (needed) errors[param] = "needed";
  }
  return { request: { params, ...(given.sort ? { sort_by: given.sort } : {}) }, errors };
}

// --- Views --------------------------------------------------------------------------------------

/** What a component knows of its view: the state, the rows, and the requests that run. */
export interface Loaded {
  /** A view is waiting, has rows, has no rows, or failed. */
  state: "waiting" | "rows" | "empty" | "error";
  rows: Row[];
  cursor: string | null;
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
  error: null,
  asking: false,
  loadingMore: false,
  moreError: null,
};

export type RowsEvent =
  | { type: "ask" }
  | { type: "answer"; rows: Row[]; cursor: string | null }
  | { type: "failed"; error: unknown }
  | { type: "more" }
  | { type: "page"; rows: Row[]; cursor: string | null }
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
      return { ...WAITING, state, rows: event.rows, cursor: event.cursor };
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
