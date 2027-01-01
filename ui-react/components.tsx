// The components of vard-ui/1 in React. Generated screens are made of these, and of nothing else.
// A text or a value is always given to React as text: nothing is read as HTML.
import {
  Children,
  createContext,
  type FormEvent,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import {
  type After,
  Provider,
  type ProviderProps,
  rowKey,
  useCommand,
  useRows,
  useUi,
} from "./context.tsx";
import {
  address,
  at,
  blocked,
  commandBody,
  errorCode,
  errorText,
  type FieldMeta,
  fieldErrors,
  formatValue,
  fromState,
  type Go,
  offered,
  type Row,
  readableName,
  type Text as TextValue,
  toState,
  viewField,
} from "./core.ts";
import { Icon, type Options, ValueInput } from "./inputs.tsx";

export type { After, Interface, ScreenDef, UiClient } from "./context.tsx";
export type { Go, Row } from "./core.ts";
export { at } from "./core.ts";

type Emphasis = "normal" | "primary" | "danger";

const button = (emphasis: Emphasis = "normal", small = false) =>
  `vui-button vui-${emphasis}${small ? " vui-small" : ""}`;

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
  const Component = screens[ui.here.screen]?.component;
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
              aria-current={ui.here.screen === item.screen ? "page" : undefined}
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
              <option key={tag} value={tag}>
                {languageName(tag)}
              </option>
            ))}
          </select>
        )}
      </header>
      {/* A new address is a new screen: nothing the user typed follows along. */}
      <main className="vui-main" key={address(ui.here)}>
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

// --- Errors and values --------------------------------------------------------------------------

/** An error, where the request was made. It shows `detail`, and never the code or the status. */
export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  const ui = useUi();
  const code = errorCode(error);
  return (
    <div className="vui-error" role="alert">
      <span>{errorText(error, ui.words)}</span>
      {code === "Unauthorized" && ui.onSignIn && (
        <button type="button" className={button("normal", true)} onClick={ui.onSignIn}>
          {ui.words.signIn}
        </button>
      )}
      {code !== "Unauthorized" && retry && (
        <button type="button" className={button("normal", true)} onClick={retry}>
          {ui.words.tryAgain}
        </button>
      )}
    </div>
  );
}

/** A file of a row: its name, and a way to download it when the row has its `id`. */
function FileValue({ row, path, entity }: { row: Row; path: string; entity?: string }) {
  const ui = useUi();
  const [error, setError] = useState<unknown>(null);
  const filename = String(at(row, `${path}.filename`) ?? "");
  const parts = path.split(".");
  const field = parts.pop()!;
  const id = at(row, [...parts, "id"].join("."));
  const download = async () => {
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
      setError(failure);
    }
  };
  if (typeof id !== "string" || !entity) return <>{filename}</>;
  return (
    <>
      <button type="button" className="vui-file-link" onClick={() => void download()}>
        <Icon name="download" />
        {filename}
      </button>
      {error !== null && <Failure error={error} />}
    </>
  );
}

function Value({ view, row, path }: { view: string; row: Row; path: string }) {
  const ui = useUi();
  const found = viewField(ui.meta.views[view], path);
  const value = at(row, path);
  if (found?.field.type === "file" && !found.field.array && value !== null) {
    return <FileValue row={row} path={path} entity={found.entity} />;
  }
  return <>{formatValue(value, found?.field, ui)}</>;
}

/** A field to show: its path in the row, and the label when it is not made from the name. */
export interface Shown {
  field: string;
  label?: TextValue;
}

// --- list ---------------------------------------------------------------------------------------

export interface ListProps {
  view: string;
  params?: Record<string, unknown>;
  /** Params of the view that the user may set. */
  filters?: string[];
  columns: Shown[];
  sort?: { field: string; dir: "asc" | "desc" }[];
  layout?: "table" | "cards";
  density?: "normal" | "compact";
  /** The way a row leads. */
  open?: (row: Row) => Go;
  rowActions?: (row: Row) => ReactNode;
  empty?: TextValue;
}

export function List(props: ListProps) {
  const ui = useUi();
  const id = useId();
  const { columns, filters = [], layout = "table", density = "normal" } = props;
  // A filter can always be emptied, and an empty filter is not sent.
  const filterField = (name: string): FieldMeta => ({
    ...(ui.meta.views[props.view]?.params[name] ?? { type: "string" }),
    nullable: true,
  });
  const [states, setStates] = useState<Row>(() =>
    Object.fromEntries(filters.map((name) => [name, toState(null, filterField(name))])),
  );
  const request = useMemo(() => {
    const params: Row = { ...props.params };
    for (const name of filters) {
      const sent = fromState(states[name], filterField(name));
      const none = !("value" in sent) || (Array.isArray(sent.value) && sent.value.length === 0);
      if (!none) params[name] = sent.value;
    }
    return { params, ...(props.sort ? { sort_by: props.sort } : {}) };
  }, [JSON.stringify([props.params, props.sort, states])]);
  const rows = useRows(props.view, request);
  const label = (column: Shown) => (column.label ? ui.t(column.label) : readableName(column.field));

  return (
    <div className="vui-list">
      {filters.length > 0 && (
        <div className="vui-filters">
          {filters.map((name) => (
            <div key={name} className="vui-field">
              <label htmlFor={`${id}-${name}`}>{readableName(name)}</label>
              <ValueInput
                id={`${id}-${name}`}
                field={filterField(name)}
                state={states[name]}
                onChange={(state) => setStates((now) => ({ ...now, [name]: state }))}
              />
            </div>
          ))}
        </div>
      )}
      {rows.state === "waiting" && (
        <p className="vui-muted" role="status">
          {ui.words.waiting}
        </p>
      )}
      {rows.state === "error" && <Failure error={rows.error} retry={rows.retry} />}
      {rows.state === "empty" && (
        <p className="vui-muted">{props.empty ? ui.t(props.empty) : ui.words.noRows}</p>
      )}
      {rows.state === "rows" && (
        <table className={`vui-table vui-${layout} vui-${density}`}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.field} scope="col">
                  {label(column)}
                </th>
              ))}
              {props.rowActions && <td />}
            </tr>
          </thead>
          <tbody>
            {rows.rows.map((row, index) => {
              const to = props.open?.(row);
              return (
                <tr key={rowKey(row, index)}>
                  {columns.map((column, place) => {
                    const value = <Value view={props.view} row={row} path={column.field} />;
                    return (
                      <td key={column.field} data-label={label(column)}>
                        {place === 0 && offered(to) ? <a href={address(to)}>{value}</a> : value}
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
      )}
      {rows.hasMore && (
        <button type="button" className={button()} disabled={rows.loadingMore} onClick={rows.more}>
          {ui.words.more}
        </button>
      )}
    </div>
  );
}

// --- detail -------------------------------------------------------------------------------------

export interface DetailProps {
  view: string;
  params?: Record<string, unknown>;
  fields: Shown[];
  actions?: (row: Row) => ReactNode;
  missing?: TextValue;
}

/** The first row the view returns, with a label for each field. */
export function Detail(props: DetailProps) {
  const ui = useUi();
  const rows = useRows(props.view, { params: props.params ?? {}, limit: 1 });
  const row = rows.rows[0];
  if (rows.state === "waiting") {
    return (
      <p className="vui-muted" role="status">
        {ui.words.waiting}
      </p>
    );
  }
  if (rows.state === "error") return <Failure error={rows.error} retry={rows.retry} />;
  if (!row) {
    return <p className="vui-muted">{props.missing ? ui.t(props.missing) : ui.words.missing}</p>;
  }
  return (
    <div className="vui-detail">
      <dl>
        {props.fields.map((shown) => (
          <div key={shown.field}>
            <dt>{shown.label ? ui.t(shown.label) : readableName(shown.field)}</dt>
            <dd>
              <Value view={props.view} row={row} path={shown.field} />
            </dd>
          </div>
        ))}
      </dl>
      {props.actions && (
        <div className="vui-actions">
          <InRow.Provider value={true}>{props.actions(row)}</InRow.Provider>
        </div>
      )}
    </div>
  );
}

// --- form ---------------------------------------------------------------------------------------

export interface FormField {
  input: string;
  label?: TextValue;
  help?: TextValue;
  /** The value the field starts with. */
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
  emphasis?: Emphasis;
  after?: After;
}

export function Form(props: FormProps) {
  const ui = useUi();
  const id = useId();
  const folded = useContext(InRow);
  const inputs = ui.meta.commands[props.command]?.input ?? {};
  const fieldOf = (name: string): FieldMeta => inputs[name] ?? { type: "string" };
  const first = () =>
    Object.fromEntries(
      props.fields.map((f) => [f.input, toState(f.initial ?? null, fieldOf(f.input))]),
    );
  const [states, setStates] = useState<Row>(first);
  const [mistakes, setMistakes] = useState<Record<string, "invalidJson" | "invalidValue">>({});
  // After a command that went well, the form is shown again with its first values. Until the user
  // types, they follow the row: a form that stays after a save shows what was saved, and not what
  // the row held before it.
  const [touched, setTouched] = useState(false);
  const running = useCommand(props.command, props.after, () => {
    setTouched(false);
    setStates(first());
  });
  const initials = JSON.stringify(props.fields.map((f) => f.initial ?? null));
  // first() only reads what initials holds.
  useEffect(() => {
    if (!touched) setStates(first());
  }, [initials, touched]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { body, errors } = commandBody(inputs, props.values, states);
    setMistakes(errors);
    if (Object.keys(errors).length === 0) void running.send(body);
  };

  const code = errorCode(running.error);
  const invalid = code === "ValidationError" ? fieldErrors(running.error) : [];
  const shownInputs = new Set(props.fields.map((f) => f.input));
  const others = invalid.filter((e) => !shownInputs.has(e.field));
  const label = props.submit ? ui.t(props.submit) : ui.words.submit;

  const form = (
    <form className="vui-form" onSubmit={submit} noValidate>
      {props.title && !folded && <h2>{ui.t(props.title)}</h2>}
      {props.fields.map((field) => {
        const name = `${id}-${field.input}`;
        const messages = invalid.filter((e) => e.field === field.input).map((e) => e.message);
        const mistake = mistakes[field.input];
        if (mistake) messages.push(ui.words[mistake]);
        return (
          <div key={field.input} className="vui-field">
            <label htmlFor={name}>
              {field.label ? ui.t(field.label) : readableName(field.input)}
            </label>
            <ValueInput
              id={name}
              field={fieldOf(field.input)}
              state={states[field.input]}
              onChange={(state) => {
                setTouched(true);
                setStates((now) => ({ ...now, [field.input]: state }));
              }}
              options={field.options}
              upload={{ command: props.command, input: field.input }}
              describedBy={field.help ? `${name}-help` : undefined}
            />
            {field.help && (
              <span id={`${name}-help`} className="vui-muted">
                {ui.t(field.help)}
              </span>
            )}
            {messages.map((message) => (
              <span key={message} className="vui-field-error" role="alert">
                {message}
              </span>
            ))}
          </div>
        );
      })}
      {others.length > 0 && (
        <ul className="vui-error" role="alert">
          {others.map((e) => (
            <li key={`${e.field} ${e.message}`}>{e.message}</li>
          ))}
        </ul>
      )}
      {running.error !== null && code !== "ValidationError" && (
        <Failure error={running.error} retry={code === null ? running.retry : undefined} />
      )}
      {code === "ValidationError" && invalid.length === 0 && <Failure error={running.error} />}
      <button
        type="submit"
        className={button(props.emphasis)}
        disabled={running.busy || blocked(inputs, props.values)}
      >
        {label}
      </button>
    </form>
  );
  if (!folded) return form;
  return (
    <details className="vui-fold">
      <summary className={button(props.emphasis, true)}>
        {props.title ? ui.t(props.title) : label}
      </summary>
      {form}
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
  const inputs = ui.meta.commands[props.command]?.input ?? {};
  const [asking, setAsking] = useState(false);
  const running = useCommand(props.command, props.after);
  const code = errorCode(running.error);
  const run = () => {
    setAsking(false);
    void running.send(commandBody(inputs, props.values).body);
  };
  return (
    <span className="vui-action">
      {asking ? (
        <span className="vui-confirm" role="alertdialog" aria-label={ui.t(props.label)}>
          {ui.t(props.confirm!)}
          <button type="button" className={button(props.emphasis ?? "primary", true)} onClick={run}>
            {ui.words.confirm}
          </button>
          <button type="button" className={button("normal", true)} onClick={() => setAsking(false)}>
            {ui.words.cancel}
          </button>
        </span>
      ) : (
        <button
          type="button"
          className={button(props.emphasis, folded)}
          disabled={running.busy || blocked(inputs, props.values)}
          onClick={() => (props.confirm ? setAsking(true) : run())}
        >
          <Icon name={props.icon} />
          {ui.t(props.label)}
        </button>
      )}
      {running.error !== null && (
        <Failure error={running.error} retry={code === null ? running.retry : undefined} />
      )}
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

/** A group with the layout `tabs`: one child is shown at a time. */
export function Tabs({ title, children }: { title?: TextValue; children: ReactNode }) {
  const ui = useUi();
  const id = useId();
  const [open, setOpen] = useState(0);
  const tabs = Children.toArray(children).filter(isValidElement) as ReactElement<{
    title: TextValue;
  }>[];
  return (
    <section className="vui-group">
      {title && <h2>{ui.t(title)}</h2>}
      <div className="vui-tabs" role="tablist">
        {tabs.map((tab, index) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-selected={index === open}
            aria-controls={`${id}-panel`}
            onClick={() => setOpen(index)}
          >
            {ui.t(tab.props.title)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${open}`}>
        {tabs[open]}
      </div>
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
