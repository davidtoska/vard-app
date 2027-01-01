import type { FieldLike, VardDocument } from "vard-format";

export const FORMAT: "vard-ui/1";

export interface Diagnostic {
  severity: "error" | "warning";
  /** See spec/4-rules.md. */
  code: string;
  /** JSON Pointer (RFC 6901) to the place in the interface document. */
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

/**
 * Checks an interface document against the vard/1 document of its service.
 * Accepts anything, and never throws.
 */
export function validate(doc: unknown, service: unknown): ValidationResult;

/** A text in the first language, or one text for each language. */
export type Text = string | Record<string, string>;

/** Where a value comes from. */
export type Value = { param: string } | { field: string } | { output: string } | { value: unknown };

/** A way to another screen. */
export interface Go {
  screen: string;
  params?: Record<string, Value>;
}

export type After = "stay" | "back" | Go;
export type Emphasis = "normal" | "primary" | "danger";
export type Icon =
  | "add"
  | "archive"
  | "back"
  | "calendar"
  | "check"
  | "close"
  | "delete"
  | "download"
  | "edit"
  | "file"
  | "filter"
  | "folder"
  | "forward"
  | "home"
  | "info"
  | "link"
  | "list"
  | "lock"
  | "mail"
  | "more"
  | "phone"
  | "refresh"
  | "search"
  | "settings"
  | "star"
  | "time"
  | "upload"
  | "user"
  | "users"
  | "warning";

export interface Shown {
  field: string;
  label?: Text;
}

export interface Options {
  view: string;
  params?: Record<string, Value>;
  value: string;
  label: string;
}

/** A param of the view that the user may set, with more than its name. */
export interface Filter {
  param: string;
  label?: Text;
  options?: Options;
  /** What the filter starts with: a param of the screen, or a fixed value. */
  initial?: { param: string } | { value: unknown };
}

/** The rows of a relation to many that the view of a detail brings along. */
export interface Rows {
  relation: string;
  title?: Text;
  columns: Shown[];
  empty?: Text;
}

export interface FormField {
  input: string;
  label?: Text;
  help?: Text;
  initial?: Value;
  options?: Options;
}

export type Component =
  | {
      type: "list";
      view: string;
      params?: Record<string, Value>;
      filters?: (string | Filter)[];
      columns: Shown[];
      sort?: { field: string; dir: "asc" | "desc" }[];
      layout?: "table" | "cards";
      density?: "normal" | "compact";
      open?: Go;
      row_actions?: string[];
      empty?: Text;
    }
  | {
      type: "detail";
      view: string;
      params?: Record<string, Value>;
      fields: Shown[];
      rows?: Rows[];
      actions?: string[];
      missing?: Text;
    }
  | {
      type: "form";
      command: string;
      title?: Text;
      fields: FormField[];
      values?: Record<string, Value>;
      submit?: Text;
      confirm?: Text;
      emphasis?: Emphasis;
      after?: After;
    }
  | {
      type: "action";
      command: string;
      label: Text;
      icon?: Icon;
      values?: Record<string, Value>;
      confirm?: Text;
      emphasis?: Emphasis;
      after?: After;
    }
  | { type: "group"; title?: Text; layout?: "stack" | "columns" | "tabs"; children: string[] }
  | { type: "text"; text: Text; tone?: "normal" | "muted" | "warning" }
  | { type: "link"; label: Text; icon?: Icon; to: Go };

export interface Screen {
  title: Text;
  params?: Record<string, { type: string }>;
  root: string;
  components: Record<string, Component>;
}

/** A document that `validate` has accepted. */
export interface InterfaceDocument {
  format: "vard-ui/1";
  interface: { id: string; name: string; version: string; description?: string };
  service: { id: string; version: string };
  client: string;
  languages: string[];
  start: string;
  navigation?: { screen: string; label: Text; icon?: Icon }[];
  enums?: Record<string, Record<string, Text>>;
  screens: Record<string, Screen>;
}

export const ICONS: readonly Icon[];
export const COMPONENT_TYPES: readonly Component["type"][];
export const PARAM_TYPES: readonly string[];

/** The fields of one row of a view, by path. Expects a service that vard-format has accepted. */
export function viewFields(service: VardDocument, view: string): Record<string, FieldLike>;
/**
 * For each include of a view that is a relation to many rows of the row itself, by name: the
 * fields of one of its rows, by path. Expects a service that vard-format has accepted.
 */
export function viewRelations(
  service: VardDocument,
  view: string,
): Record<string, Record<string, FieldLike>>;
/** The label of a field, input or param that has none: `due_on` gives "Due on". */
export function readableName(name: string): string;
/** The text in one language: that language, then the first of `languages`. */
export function textIn(text: Text, language: string, languages: readonly string[]): string;
