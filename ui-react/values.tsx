// A value of the service, as the user reads it: in a table, in a detail, and as a key figure.
import { createContext, type ReactNode, useContext, useRef } from "react";
import { BadgeList, OptionBadge } from "./badges.tsx";
import { Icon } from "./base.tsx";
import { Badge } from "./basic.tsx";
import { useOptions, useRows, useShown, useTheirs, useUi } from "./context.tsx";
import {
  at,
  broughtColor,
  broughtLabel,
  type FieldMeta,
  fileName,
  formatValue,
  holdsNothing,
  isColor,
  optionLabel,
  type Row,
  readableName,
  type ServiceMeta,
  type Text,
  under,
  type ViewMeta,
  viewField,
} from "./core.ts";
import { Failure } from "./inputs.tsx";

/**
 * That a view is waiting, said so that a screen reader reads it too. With `quiet` it is only for
 * a screen reader: the eye is shown that the view waits in a way that moves nothing on the screen.
 */
export function Waiting({ quiet }: { quiet?: boolean }) {
  const ui = useUi();
  return (
    <p className={quiet ? "vui-hidden" : "vui-muted vui-waiting"} role="status">
      {ui.words.waiting}
    </p>
  );
}

/** A value that is not there. A dash for the eye, and words for a screen reader. */
export function NoValue() {
  const ui = useUi();
  return (
    <span className="vui-none">
      <span aria-hidden="true">{ui.words.none}</span>
      <span className="vui-hidden">{ui.words.noValue}</span>
    </span>
  );
}

/** A value that the service left out: the caller may not read it. It is not said to be empty. */
export function NotShown() {
  const ui = useUi();
  return <span className="vui-none">{ui.words.hidden}</span>;
}

/** A file of a row: its name, and a way to download it when the row has its `id`. */
function FileValue({ row, path, entity }: { row: Row; path: string; entity?: string }) {
  const ui = useUi();
  const [error, setError] = useTheirs<unknown>(null);
  const [busy, setBusy] = useTheirs(false);
  const shown = useShown();
  const filename = fileName(at(row, `${path}.filename`));
  const parts = path.split(".");
  const field = parts.pop()!;
  const id = at(row, [...parts, "id"].join("."));
  const button = useRef<HTMLButtonElement>(null);
  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const reply = await ui.client.files.download(entity!, String(id), field);
      const url = URL.createObjectURL(await reply.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (failure) {
      if (shown.current) setError(failure ?? new Error("failed"));
      else ui.report(filename, failure, () => void download());
    } finally {
      setBusy(false);
    }
  };
  if (typeof id !== "string" || !entity) return <>{filename}</>;
  return (
    <>
      <button
        type="button"
        ref={button}
        className="vui-file-link"
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        title={ui.words.download}
        onClick={() => void download()}
      >
        <Icon name="download" />
        {filename}
      </button>
      {error !== null && (
        <Failure
          size="small"
          error={error}
          onRetry={() => {
            button.current?.focus();
            void download();
          }}
        />
      )}
    </>
  );
}

/** An option as a badge when it has a colour, and otherwise its label. Several are badges. */
function OptionValue({ set, row, path }: { set: string; row: Row; path: string }) {
  // The view may bring the option along. Then nothing more is asked for, unless it is a list.
  const brought = broughtLabel(row, path);
  const ui = useUi();
  const value = at(row, path);
  const read = useOptions(brought === null ? set : undefined);
  if (brought === null && read.loading && !read.data) return <span aria-busy="true">…</span>;
  const unknown = ui.words.notAvailable;
  const colorOf = (id: unknown) => read.data?.find((option) => option.id === id)?.color;
  if (Array.isArray(value)) {
    return (
      <BadgeList>
        {value.map((id, index) => (
          <OptionBadge
            key={index}
            label={optionLabel({ id }, "id", read.data, unknown)}
            color={colorOf(id)}
          />
        ))}
      </BadgeList>
    );
  }
  const label = optionLabel(row, path, read.data, unknown);
  const color = brought === null ? colorOf(value) : broughtColor(row, path);
  return isColor(color) ? <OptionBadge label={label} color={color} /> : label;
}

/**
 * The values of an enum in a field, as the service names them, or `null` for any other field. They
 * are names of the service and not something a user wrote.
 */
function enumValues(types: ServiceMeta["types"], value: unknown, field: FieldMeta | undefined) {
  const values = field && under(types, field.type)?.values;
  if (!values) return null;
  const given = Array.isArray(value) ? value : [value];
  return given.filter((one): one is string => values.includes(one as string));
}

/**
 * What a style sheet may know of a value: its field, its type and, for an enum, which value it is.
 * A rule can then give a status a colour. Any other value is for the user, and is never here.
 */
export function looksOf(
  types: ServiceMeta["types"],
  meta: ViewMeta | undefined,
  row: Row,
  path: string,
) {
  const field = viewField(meta, path)?.field;
  return {
    "data-field": path,
    "data-type": field?.type,
    "data-value": enumValues(types, at(row, path), field)?.join(" ") || undefined,
  };
}

/** The value at a path in a row of a view. */
export function Value({ meta, row, path }: { meta: ViewMeta | undefined; row: Row; path: string }) {
  const ui = useUi();
  const found = viewField(meta, path);
  const value = at(row, path);
  if (value === undefined) return <NotShown />;
  // An empty cell looks like a mistake of the screen. Nothing is shown as a dash.
  if (holdsNothing(value, found?.field)) return <NoValue />;
  if (found?.field.type === "file" && !found.field.array) {
    return <FileValue row={row} path={path} entity={found.entity} />;
  }
  if (found?.field.choice_set) {
    return <OptionValue set={found.field.choice_set} row={row} path={path} />;
  }
  const field = found?.field;
  const known = enumValues(ui.meta.types, value, field);
  if (Array.isArray(value) && field?.array && field.type !== "file" && field.type !== "json") {
    const one = { ...field, array: false };
    return (
      <BadgeList>
        {value.map((item, index) => (
          <Badge key={index} text={formatValue(item, one, ui)} />
        ))}
      </BadgeList>
    );
  }
  // A value the service did not have when the screens were made is shown as it is, as a text.
  if (known?.length && !Array.isArray(value)) return <Badge text={formatValue(value, field, ui)} />;
  const said = formatValue(value, field, ui);
  // A text is shown with the lines it was written in.
  return /[\r\n]/.test(said) ? <span className="vui-lines">{said}</span> : said;
}

/** A field to show: its path in the row, and the label when it is not made from the name. */
export interface Shown {
  field: string;
  label?: Text;
}

/** The name of a field: the label it is given, or one made from its own name. */
export function useLabel(): (shown: Shown) => string {
  const ui = useUi();
  return ({ field, label }) => (label ? ui.t(label) : readableName(field));
}

/** What the service says about a view, or `undefined` for one it does not have. */
export function useView(view: string | undefined): ViewMeta | undefined {
  const { views } = useUi().meta;
  return view === undefined ? undefined : under(views, view);
}

// --- A row, field by field ----------------------------------------------------------------------

export interface DescriptionListProps<R extends object = Row> {
  row: R;
  fields: readonly Shown[];
  /** The view the row is from: it says what each field is. Without it, `types` does. */
  view?: string;
  /** What a field is, by its path, for a row that is from no view. */
  types?: Record<string, FieldMeta | string>;
}

/**
 * The fields of one row, each with its label. A field that the service left out of the row is not
 * shown, and neither is its label: the caller may not read it.
 */
export function DescriptionList<R extends object>(props: DescriptionListProps<R>) {
  const ui = useUi();
  const label = useLabel();
  const known = useView(props.view);
  const meta = props.types ? metaOf(props.types) : known;
  const row = props.row as Row;
  return (
    <dl className="vui-fields">
      {props.fields.map((shown, place) => {
        if (at(row, shown.field) === undefined) return null;
        return (
          <div key={`${place} ${shown.field}`}>
            <dt>{label(shown)}</dt>
            <dd {...looksOf(ui.meta.types, meta, row, shown.field)}>
              <Value meta={meta} row={row} path={shown.field} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** What the fields of rows from no view are. A path is made a field of its own. */
export function metaOf(types: Record<string, FieldMeta | string>): ViewMeta {
  const meta: ViewMeta = { entity: "", params: {}, fields: {} };
  for (const [path, given] of Object.entries(types)) {
    const parts = path.split(".");
    const last = parts.pop()!;
    let node: Pick<ViewMeta, "fields" | "include"> = meta;
    for (const part of parts) {
      node.include ??= {};
      const inner = under(node.include, part) ?? { kind: "one", fields: {} };
      node.include[part] = inner;
      node = inner;
    }
    node.fields[last] = typeof given === "string" ? { type: given } : given;
  }
  return meta;
}

// --- Key figures --------------------------------------------------------------------------------

interface AnyStat {
  label: Text;
  /** What the figure is about, such as the time it is from. */
  note?: ReactNode;
}

/** A figure the page has. `undefined` is one the caller may not read, and never zero. */
export interface StatValue extends AnyStat {
  value: unknown;
  /** What the value is, such as `{ type: "decimal", scale: 2 }`. */
  type?: FieldMeta | string;
}

/** A figure that a view has worked out: the field is in its first row. */
export interface StatView extends AnyStat {
  view: string;
  field: string;
  params?: Record<string, unknown>;
}

export type StatProps = StatValue | StatView;

/** One figure to see at a glance, with what it is of. Several of them are in a `StatGroup`. */
export function Stat(props: StatProps) {
  return "view" in props ? <ViewStat {...props} /> : <ValueStat {...props} />;
}

/** A name and its value belong in a list. A figure that stands alone is a list of one. */
const InStats = createContext(false);

function Figure({ label, note, children }: AnyStat & { children: ReactNode }) {
  const ui = useUi();
  const inGroup = useContext(InStats);
  const figure = (
    <div className="vui-stat">
      <dt>{ui.t(label)}</dt>
      <dd className="vui-figure">{children}</dd>
      {note !== undefined && <dd className="vui-muted">{note}</dd>}
    </div>
  );
  return inGroup ? figure : <dl className="vui-stats">{figure}</dl>;
}

function ValueStat({ value, type = "string", ...about }: StatValue) {
  return (
    <Figure {...about}>
      <Value meta={metaOf({ value: type })} row={{ value }} path="value" />
    </Figure>
  );
}

function ViewStat({ view, field, params = {}, ...about }: StatView) {
  const { rights } = useUi();
  const meta = useView(view);
  const closed = rights.has("views", view) !== "yes";
  const rows = useRows(view, { params, limit: 1 }, closed);
  const row = rows.rows[0];
  // A figure that the caller cannot use is not shown. It is not zero, and not an error.
  if (closed) return null;
  return (
    <Figure {...about}>
      {rows.error !== null && <Failure size="small" error={rows.error} onRetry={rows.retry} />}
      {rows.state === "waiting" && <Waiting />}
      {rows.state === "empty" && <NoValue />}
      {row && (
        <span aria-busy={rows.asking || undefined}>
          <Value meta={meta} row={row} path={field} />
        </span>
      )}
    </Figure>
  );
}

/** Figures beside each other. The label says what they are figures of. */
export function StatGroup({ label, children }: { label?: Text; children: ReactNode }) {
  const ui = useUi();
  return (
    <dl className="vui-stats" aria-label={label === undefined ? undefined : ui.t(label)}>
      <InStats.Provider value={true}>{children}</InStats.Provider>
    </dl>
  );
}
