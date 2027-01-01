// The components of vard-ui/1 in React. Generated screens are made of these, and of nothing else.
// A text or a value is always given to React as text: nothing is read as HTML.
import {
  Children,
  createContext,
  type FormEvent,
  isValidElement,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type After,
  Provider,
  type ProviderProps,
  type Running,
  rowKey,
  useCommand,
  useOptions,
  useRows,
  useUi,
} from "./context.tsx";
import {
  address,
  at,
  blocked,
  broughtLabel,
  commandBody,
  errorCode,
  type FieldMeta,
  type Filter,
  type First,
  fieldErrors,
  filterField,
  filterFirst,
  firstOf,
  formatValue,
  type Go,
  isNothing,
  listRequest,
  type Mistake,
  offered,
  optionLabel,
  type Row,
  readableName,
  relationMeta,
  type Text as TextValue,
  tabKey,
  type ViewMeta,
  viewField,
} from "./core.ts";
import {
  button,
  type Emphasis,
  Failure,
  Field,
  focusField,
  Icon,
  type Options,
} from "./inputs.tsx";

export type { After, Interface, ScreenDef, UiClient } from "./context.tsx";
export type { Filter, Go, Row } from "./core.ts";
export { at } from "./core.ts";
export { Failure } from "./inputs.tsx";

/** Inside a row there is little room: a form is folded until the user asks for it. */
const InRow = createContext(false);

// --- The application ----------------------------------------------------------------------------

function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

function Shell({ screens }: Pick<ProviderProps, "screens">) {
  const ui = useUi();
  const name = ui.here.screen;
  const Component = Object.hasOwn(screens, name) ? screens[name]!.component : undefined;
  const place = address(ui.here);
  // On a new screen, the keyboard and a screen reader start at its top. Not on the first one.
  const main = useRef<HTMLElement>(null);
  const shown = useRef(place);
  useEffect(() => {
    if (shown.current === place) return;
    shown.current = place;
    main.current?.focus();
  }, [place]);
  return (
    <div className="vui-app">
      <header className="vui-header">
        <a className="vui-name" href={address({ screen: ui.ui.start })}>
          {ui.ui.name}
        </a>
        <nav className="vui-nav" aria-label={ui.words.menu}>
          {(ui.ui.navigation ?? []).map((item) => (
            <a
              key={item.screen}
              href={address({ screen: item.screen })}
              aria-current={name === item.screen ? "page" : undefined}
            >
              <Icon name={item.icon} />
              {ui.t(item.label)}
            </a>
          ))}
        </nav>
        {ui.ui.languages.length > 1 && (
          <select
            className="vui-language"
            aria-label={ui.words.language}
            value={ui.language}
            onChange={(e) => ui.setLanguage(e.target.value)}
          >
            {ui.ui.languages.map((tag) => (
              <option key={tag} value={tag} lang={tag}>
                {languageName(tag)}
              </option>
            ))}
          </select>
        )}
      </header>
      {/* A new address is a new screen: nothing the user typed follows along. */}
      <main className="vui-main" key={place} ref={main} tabIndex={-1} lang={ui.language}>
        {Component && <Component params={ui.here.params ?? {}} />}
      </main>
    </div>
  );
}

/** The whole interface: the menu, the language and the screen of the address. */
export function VardUi(props: Omit<ProviderProps, "children">) {
  return (
    <Provider {...props}>
      <Shell screens={props.screens} />
    </Provider>
  );
}

export function Screen({ title, children }: { title: TextValue; children: ReactNode }) {
  const ui = useUi();
  const text = ui.t(title);
  useEffect(() => {
    document.title = `${text} · ${ui.ui.name}`;
  }, [text, ui.ui.name]);
  return (
    <>
      <h1 className="vui-title">{text}</h1>
      {children}
    </>
  );
}

/** That a view is waiting, said so that a screen reader reads it too. */
function Waiting() {
  const ui = useUi();
  return (
    <p className="vui-muted vui-waiting" role="status">
      {ui.words.waiting}
    </p>
  );
}

// --- Values -------------------------------------------------------------------------------------

/** A file of a row: its name, and a way to download it when the row has its `id`. */
function FileValue({ row, path, entity }: { row: Row; path: string; entity?: string }) {
  const ui = useUi();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const filename = String(at(row, `${path}.filename`) ?? "");
  const parts = path.split(".");
  const field = parts.pop()!;
  const id = at(row, [...parts, "id"].join("."));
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
      setError(failure ?? new Error("failed"));
    } finally {
      setBusy(false);
    }
  };
  if (typeof id !== "string" || !entity) return <>{filename}</>;
  return (
    <>
      <button
        type="button"
        className="vui-file-link"
        disabled={busy}
        aria-busy={busy || undefined}
        title={ui.words.download}
        onClick={() => void download()}
      >
        <Icon name="download" />
        {filename}
      </button>
      {error !== null && <Failure small error={error} retry={() => void download()} />}
    </>
  );
}

/** A field with a choice set: the label of its option. */
function OptionValue({ set, row, path }: { set: string; row: Row; path: string }) {
  // The view may bring the option along. Then nothing more is asked for.
  const brought = broughtLabel(row, path);
  const read = useOptions(brought === null ? set : undefined);
  if (brought !== null) return <>{brought}</>;
  if (read.loading && !read.data) return <span aria-busy="true">…</span>;
  return <>{optionLabel(row, path, read.data)}</>;
}

/** The value at a path in a row of a view, as plain text. */
function Value({ meta, row, path }: { meta: ViewMeta | undefined; row: Row; path: string }) {
  const ui = useUi();
  const found = viewField(meta, path);
  const value = at(row, path);
  if (isNothing(value)) return null;
  if (found?.field.type === "file" && !found.field.array) {
    return <FileValue row={row} path={path} entity={found.entity} />;
  }
  if (found?.field.choice_set) {
    return <OptionValue set={found.field.choice_set} row={row} path={path} />;
  }
  return <>{formatValue(value, found?.field, ui)}</>;
}

/** A field to show: its path in the row, and the label when it is not made from the name. */
export interface Shown {
  field: string;
  label?: TextValue;
}

interface TableProps {
  meta: ViewMeta | undefined;
  columns: Shown[];
  rows: Row[];
  layout?: "table" | "cards";
  density?: "normal" | "compact";
  open?: (row: Row) => Go;
  rowActions?: (row: Row) => ReactNode;
  /** The rows are from the answer before, and a new one is on its way. */
  busy?: boolean;
  /** The id of the text that names the table. */
  labelledBy?: string;
}

/** Rows as a table: a column for each field, and the label of the column with each value. */
function Table(props: TableProps) {
  const ui = useUi();
  const { meta, columns, layout = "table", density = "normal" } = props;
  const label = (column: Shown) => (column.label ? ui.t(column.label) : readableName(column.field));
  return (
    <table
      className={`vui-table vui-${layout} vui-${density}`}
      aria-busy={props.busy || undefined}
      aria-labelledby={props.labelledBy}
    >
      <thead>
        <tr>
          {columns.map((column, place) => (
            <th key={`${place} ${column.field}`} scope="col">
              {label(column)}
            </th>
          ))}
          {props.rowActions && (
            <th scope="col">
              <span className="vui-hidden">{ui.words.actions}</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {props.rows.map((row, index) => {
          const to = props.open?.(row);
          return (
            <tr key={rowKey(row, index)}>
              {columns.map((column, place) => {
                const value = <Value meta={meta} row={row} path={column.field} />;
                // The text of the first column opens the row. A row without one, or with a file
                // there, is opened by a link of its own: every row can be opened.
                const opens = place === 0 && offered(to);
                const plain =
                  !isNothing(at(row, column.field)) &&
                  viewField(meta, column.field)?.field.type !== "file";
                return (
                  <td key={`${place} ${column.field}`} data-label={label(column)}>
                    {opens && plain ? <a href={address(to)}>{value}</a> : value}
                    {opens && !plain && (
                      <a className="vui-open" href={address(to)}>
                        {ui.words.open}
                      </a>
                    )}
                  </td>
                );
              })}
              {props.rowActions && (
                <td className="vui-actions">
                  <InRow.Provider value={true}>{props.rowActions(row)}</InRow.Provider>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// --- list ---------------------------------------------------------------------------------------

export interface ListProps {
  view: string;
  params?: Record<string, unknown>;
  /** Params of the view that the user may set: the name of one, or more about it. */
  filters?: (string | Filter)[];
  columns: Shown[];
  sort?: { field: string; dir: "asc" | "desc" }[];
  layout?: "table" | "cards";
  density?: "normal" | "compact";
  /** The way a row leads. */
  open?: (row: Row) => Go;
  rowActions?: (row: Row) => ReactNode;
  empty?: TextValue;
}

/** A value a little after it was set, so that a view is not asked for each letter. */
function useLater<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return late;
}

export function List(props: ListProps) {
  const ui = useUi();
  const id = useId();
  const meta = Object.hasOwn(ui.meta.views, props.view) ? ui.meta.views[props.view] : undefined;
  const given = JSON.stringify(props.filters ?? []);
  const filters = useMemo(
    () =>
      (JSON.parse(given) as (string | Filter)[]).map((filter) =>
        typeof filter === "string" ? { param: filter } : filter,
      ),
    [given],
  );
  // A filter with `initial` is set from the first request.
  const [first] = useState(() => filterFirst(meta, filters));
  const [states, setStates] = useState<Row>(() =>
    Object.fromEntries(Object.entries(first).map(([param, from]) => [param, from.state])),
  );
  const applied = useLater(states, 250);
  const asked = { params: props.params, filters, sort: props.sort };
  const { request, errors } = listRequest(meta, asked, applied, first);
  // What the user typed is not a value, or a param the view needs is empty: the view is not asked.
  const stopped = Object.keys(errors).length > 0;
  const rows = useRows(props.view, request, stopped);

  return (
    <div className="vui-list">
      {filters.length > 0 && (
        <div className="vui-filters">
          {filters.map((filter) => {
            const error = errors[filter.param];
            return (
              <Field
                key={filter.param}
                id={`${id}-${filter.param}`}
                label={filter.label ? ui.t(filter.label) : readableName(filter.param)}
                field={filterField(meta, filter.param).field}
                state={states[filter.param]}
                onChange={(state) => setStates((now) => ({ ...now, [filter.param]: state }))}
                options={filter.options}
                errors={error ? [ui.words[error]] : []}
                announce
              />
            );
          })}
        </div>
      )}
      {!stopped && (
        <>
          {(rows.state === "waiting" || rows.asking) && <Waiting />}
          {rows.state === "error" && <Failure error={rows.error} retry={rows.retry} />}
          {rows.state === "empty" && (
            <p className="vui-muted">{props.empty ? ui.t(props.empty) : ui.words.noRows}</p>
          )}
          {rows.state === "rows" && (
            <Table
              meta={meta}
              columns={props.columns}
              rows={rows.rows}
              layout={props.layout}
              density={props.density}
              open={props.open}
              rowActions={props.rowActions}
              busy={rows.asking}
            />
          )}
          {/* The rows that are shown stay when the next page could not be read. */}
          {rows.moreError !== null && <Failure error={rows.moreError} retry={rows.more} />}
          {rows.hasMore && rows.moreError === null && (
            <button
              type="button"
              className={button()}
              disabled={rows.loadingMore || rows.asking}
              aria-busy={rows.loadingMore || undefined}
              onClick={rows.more}
            >
              {ui.words.more}
            </button>
          )}
        </>
      )}
    </div>
  );
}

// --- detail -------------------------------------------------------------------------------------

/** The rows of a relation to many rows that the view brings along with the row. */
export interface Related {
  relation: string;
  title?: TextValue;
  columns: Shown[];
  empty?: TextValue;
}

export interface DetailProps {
  view: string;
  params?: Record<string, unknown>;
  fields: Shown[];
  rows?: Related[];
  actions?: (row: Row) => ReactNode;
  missing?: TextValue;
}

/** One table of `rows`: all the rows the view returned, in the order it gave them. */
function RelatedRows({
  view,
  row,
  table,
}: {
  view: ViewMeta | undefined;
  row: Row;
  table: Related;
}) {
  const ui = useUi();
  const id = useId();
  const found = at(row, table.relation);
  const rows = Array.isArray(found) ? (found as Row[]) : [];
  return (
    <section className="vui-related">
      {table.title && <h3 id={id}>{ui.t(table.title)}</h3>}
      {rows.length === 0 ? (
        <p className="vui-muted">{table.empty ? ui.t(table.empty) : ui.words.noRows}</p>
      ) : (
        <Table
          meta={relationMeta(view, table.relation)}
          columns={table.columns}
          rows={rows}
          labelledBy={table.title ? id : undefined}
        />
      )}
    </section>
  );
}

/** The first row the view returns, with a label for each field. */
export function Detail(props: DetailProps) {
  const ui = useUi();
  const meta = Object.hasOwn(ui.meta.views, props.view) ? ui.meta.views[props.view] : undefined;
  const rows = useRows(props.view, { params: props.params ?? {}, limit: 1 });
  const row = rows.rows[0];
  if (rows.state === "waiting") return <Waiting />;
  if (rows.state === "error") return <Failure error={rows.error} retry={rows.retry} />;
  if (!row) {
    return (
      <>
        {rows.asking && <Waiting />}
        <p className="vui-muted">{props.missing ? ui.t(props.missing) : ui.words.missing}</p>
      </>
    );
  }
  return (
    <div className="vui-detail" aria-busy={rows.asking || undefined}>
      {rows.asking && <Waiting />}
      <dl>
        {props.fields.map((shown, place) => (
          <div key={`${place} ${shown.field}`}>
            <dt>{shown.label ? ui.t(shown.label) : readableName(shown.field)}</dt>
            <dd>
              <Value meta={meta} row={row} path={shown.field} />
            </dd>
          </div>
        ))}
      </dl>
      {(props.rows ?? []).map((table) => (
        <RelatedRows key={table.relation} view={meta} row={row} table={table} />
      ))}
      {props.actions && (
        <div className="vui-actions">
          <InRow.Provider value={true}>{props.actions(row)}</InRow.Provider>
        </div>
      )}
    </div>
  );
}

// --- confirm ------------------------------------------------------------------------------------

interface ConfirmProps {
  /** What the user asked for: the label of the action, or the button of the form. */
  title: string;
  text: string;
  emphasis?: Emphasis;
  onYes(): void;
  onNo(): void;
}

/**
 * The question of an action or a form with `confirm`. The keyboard is moved into it, to the answer
 * that changes nothing, and back to where it was when the user has answered. Escape answers no.
 */
function Confirm({ title, text, emphasis, onYes, onNo }: ConfirmProps) {
  const ui = useUi();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    if (element && !element.open) {
      if (typeof element.showModal === "function") element.showModal();
      else element.setAttribute("open", "");
    }
    no.current?.focus();
    return () => {
      if (element?.open && typeof element.close === "function") element.close();
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="vui-confirm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(event) => {
        event.preventDefault();
        onNo();
      }}
    >
      <h2 id={`${id}-title`}>{title}</h2>
      <p id={`${id}-text`}>{text}</p>
      <div className="vui-actions">
        <button ref={no} type="button" className={button("normal")} onClick={onNo}>
          {ui.words.cancel}
        </button>
        <button type="button" className={button(emphasis ?? "primary")} onClick={onYes}>
          {ui.words.confirm}
        </button>
      </div>
    </dialog>
  );
}

/** The error of a command, where the user asked for it. Only a request without an answer is tried again. */
function CommandFailure({ running }: { running: Running }) {
  if (running.error === null) return null;
  const retry = errorCode(running.error) === null ? () => void running.retry() : undefined;
  return <Failure error={running.error} retry={retry} />;
}

// --- form ---------------------------------------------------------------------------------------

export interface FormField {
  input: string;
  label?: TextValue;
  help?: TextValue;
  /** The value the field starts with. Without the key, it starts with the default of the input. */
  initial?: unknown;
  options?: Options;
}

export interface FormProps {
  command: string;
  title?: TextValue;
  fields: FormField[];
  /** Values for the inputs the user does not fill in. */
  values?: Record<string, unknown>;
  submit?: TextValue;
  /** A text the user must agree to before the command runs. */
  confirm?: TextValue;
  emphasis?: Emphasis;
  after?: After;
}

interface Filled {
  first: Record<string, First>;
  states: Row;
}

export function Form(props: FormProps) {
  const ui = useUi();
  const id = useId();
  const folded = useContext(InRow);
  const known = Object.hasOwn(ui.meta.commands, props.command);
  const inputs = known ? ui.meta.commands[props.command]!.input : {};
  const fieldOf = (name: string): FieldMeta =>
    Object.hasOwn(inputs, name) ? inputs[name]! : { type: "string" };
  const start = (): Filled => {
    const first = Object.fromEntries(
      props.fields.map((field) => [field.input, firstOf(fieldOf(field.input), field)]),
    );
    const states = Object.fromEntries(Object.entries(first).map(([name, f]) => [name, f.state]));
    return { first, states };
  };
  const [filled, setFilled] = useState(start);
  const [mistakes, setMistakes] = useState<Record<string, Mistake>>({});
  const [uploading, setUploading] = useState(0);
  const [asking, setAsking] = useState<Row | null>(null);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  const [checked, setChecked] = useState(0);
  // After a command that went well, the form is shown again with its first values. Until the user
  // types, they follow the row: a form that stays after a save shows what was saved, and not what
  // the row held before it.
  const [touched, setTouched] = useState(false);
  const running = useCommand(props.command, props.after, () => {
    setTouched(false);
    setFilled(start());
    setOpen(false);
  });
  const firsts = JSON.stringify(props.fields.map((field) => firstOf(fieldOf(field.input), field)));
  useEffect(() => {
    if (!touched) setFilled(start());
  }, [firsts, touched]);

  const code = errorCode(running.error);
  const invalid = code === "ValidationError" ? fieldErrors(running.error) : [];
  const shownInputs = new Set(props.fields.map((f) => f.input));
  const others = invalid.filter((e) => !shownInputs.has(e.field));
  const label = props.submit ? ui.t(props.submit) : ui.words.submit;
  const messagesOf = (input: string) => {
    const messages = invalid.filter((e) => e.field === input).map((e) => String(e.message));
    const mistake = Object.hasOwn(mistakes, input) ? mistakes[input] : undefined;
    return mistake ? [...messages, ui.words[mistake]] : messages;
  };

  // The keyboard is moved to the first field with an error: after a check here, and after the
  // answer of the service.
  const wrong = props.fields.find((field) => messagesOf(field.input).length > 0)?.input;
  useEffect(() => {
    if (wrong !== undefined) focusField(`${id}-${wrong}`);
  }, [checked, running.error]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Nothing is sent while a file is on its way, or while the request before runs.
    if (running.busy || uploading > 0 || blocked(inputs, props.values)) return;
    const { body, errors } = commandBody(inputs, props.values, filled.states, filled.first);
    setMistakes(errors);
    setChecked((n) => n + 1);
    if (Object.keys(errors).length > 0) return;
    if (props.confirm) setAsking(body);
    else void running.send(body);
  };
  const change = (input: string, state: unknown) => {
    setTouched(true);
    setFilled((now) => ({ ...now, states: { ...now.states, [input]: state } }));
    setMistakes(({ [input]: _, ...rest }) => rest);
  };

  const form = (
    <>
      <form className="vui-form" onSubmit={submit} noValidate aria-busy={running.busy || undefined}>
        {props.title && !folded && <h2>{ui.t(props.title)}</h2>}
        {props.fields.map((field) => (
          <Field
            key={field.input}
            id={`${id}-${field.input}`}
            label={field.label ? ui.t(field.label) : readableName(field.input)}
            help={field.help ? ui.t(field.help) : undefined}
            errors={messagesOf(field.input)}
            field={fieldOf(field.input)}
            state={filled.states[field.input]}
            onChange={(state) => change(field.input, state)}
            options={field.options}
            upload={{ command: props.command, input: field.input }}
            onBusy={(busy) => setUploading((n) => n + (busy ? 1 : -1))}
          />
        ))}
        {others.length > 0 && (
          <ul className="vui-error" role="alert">
            {others.map((e, index) => (
              <li key={`${index} ${e.field}`}>{String(e.message)}</li>
            ))}
          </ul>
        )}
        {code !== "ValidationError" && <CommandFailure running={running} />}
        {code === "ValidationError" && invalid.length === 0 && <Failure error={running.error} />}
        <button
          type="submit"
          className={button(props.emphasis)}
          disabled={running.busy || uploading > 0 || blocked(inputs, props.values)}
        >
          {label}
        </button>
      </form>
      {asking && props.confirm && (
        <Confirm
          title={props.title ? ui.t(props.title) : label}
          text={ui.t(props.confirm)}
          emphasis={props.emphasis}
          onNo={() => setAsking(null)}
          onYes={() => {
            setAsking(null);
            void running.send(asking);
          }}
        />
      )}
    </>
  );
  if (!folded) return form;
  // A folded form asks for nothing, such as the rows to choose from, before it is opened.
  return (
    <details
      className="vui-fold"
      open={open}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (event.currentTarget.open) setSeen(true);
      }}
    >
      <summary className={button(props.emphasis, true)}>
        {props.title ? ui.t(props.title) : label}
      </summary>
      {(seen || open) && form}
    </details>
  );
}

// --- action -------------------------------------------------------------------------------------

export interface ActionProps {
  command: string;
  label: TextValue;
  icon?: string;
  values?: Record<string, unknown>;
  /** A text the user must agree to before the command runs. */
  confirm?: TextValue;
  emphasis?: Emphasis;
  after?: After;
}

export function Action(props: ActionProps) {
  const ui = useUi();
  const folded = useContext(InRow);
  const known = Object.hasOwn(ui.meta.commands, props.command);
  const inputs = known ? ui.meta.commands[props.command]!.input : {};
  const [asking, setAsking] = useState(false);
  const running = useCommand(props.command, props.after);
  const run = () => {
    setAsking(false);
    void running.send(commandBody(inputs, props.values).body);
  };
  return (
    <span className="vui-action">
      <button
        type="button"
        className={button(props.emphasis, folded)}
        disabled={running.busy || blocked(inputs, props.values)}
        aria-busy={running.busy || undefined}
        onClick={() => (props.confirm ? setAsking(true) : run())}
      >
        <Icon name={props.icon} />
        {ui.t(props.label)}
      </button>
      {asking && props.confirm && (
        <Confirm
          title={ui.t(props.label)}
          text={ui.t(props.confirm)}
          emphasis={props.emphasis}
          onYes={run}
          onNo={() => setAsking(false)}
        />
      )}
      <CommandFailure running={running} />
    </span>
  );
}

// --- group, text and link -----------------------------------------------------------------------

export interface GroupProps {
  title?: TextValue;
  layout?: "stack" | "columns";
  children: ReactNode;
}

export function Group({ title, layout = "stack", children }: GroupProps) {
  const ui = useUi();
  return (
    <section className={`vui-group vui-${layout}`}>
      {title && <h2>{ui.t(title)}</h2>}
      <div className="vui-children">{children}</div>
    </section>
  );
}

/** One tab of `Tabs`. Its title names the tab. */
export function Tab({ children }: { title: TextValue; children: ReactNode }) {
  return <>{children}</>;
}

/**
 * A group with the layout `tabs`: one child is shown at a time. A tab that has been shown stays
 * as it is when another one is shown, with what the user typed in it. The arrow keys, Home and
 * End move between the tabs.
 */
export function Tabs({ title, children }: { title?: TextValue; children: ReactNode }) {
  const ui = useUi();
  const id = useId();
  const [open, setOpen] = useState(0);
  const [seen, setSeen] = useState<readonly number[]>([0]);
  const tabs = Children.toArray(children).filter(isValidElement) as ReactElement<{
    title: TextValue;
  }>[];
  const show = (index: number) => {
    setOpen(index);
    setSeen((now) => (now.includes(index) ? now : [...now, index]));
  };
  const onKey = (event: KeyboardEvent, index: number) => {
    const to = tabKey(event.key, index, tabs.length);
    if (to === null) return;
    event.preventDefault();
    show(to);
    document.getElementById(`${id}-tab-${to}`)?.focus();
  };
  return (
    <section className="vui-group">
      {title && <h2 id={`${id}-title`}>{ui.t(title)}</h2>}
      <div className="vui-tabs" role="tablist" aria-labelledby={title ? `${id}-title` : undefined}>
        {tabs.map((tab, index) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-selected={index === open}
            aria-controls={`${id}-panel-${index}`}
            tabIndex={index === open ? 0 : -1}
            onClick={() => show(index)}
            onKeyDown={(event) => onKey(event, index)}
          >
            {ui.t(tab.props.title)}
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={tab.key}
          role="tabpanel"
          id={`${id}-panel-${index}`}
          aria-labelledby={`${id}-tab-${index}`}
          hidden={index !== open}
        >
          {seen.includes(index) && tab}
        </div>
      ))}
    </section>
  );
}

export interface TextProps {
  text: TextValue;
  tone?: "normal" | "muted" | "warning";
}

export function Text({ text, tone = "normal" }: TextProps) {
  const ui = useUi();
  return (
    <p className={`vui-text vui-tone-${tone}`}>
      {tone === "warning" && <Icon name="warning" />}
      {ui.t(text)}
    </p>
  );
}

export interface LinkProps {
  label: TextValue;
  icon?: string;
  to: Go;
}

/** A way to another screen. A way with a `null` for a param is not offered. */
export function Link({ label, icon, to }: LinkProps) {
  const ui = useUi();
  if (!offered(to)) return null;
  return (
    <a className="vui-link" href={address(to)}>
      <Icon name={icon} />
      {ui.t(label)}
    </a>
  );
}
