// The components of vard-ui/1 in React. Generated screens are made of these, and of nothing else.
// A text or a value is always given to React as text: nothing is read as HTML.
import {
  Children,
  createContext,
  type FormEvent,
  Fragment,
  isValidElement,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Below,
  button,
  type Emphasis,
  Heading,
  Icon,
  InRow,
  inRow,
  RowName,
  wraps,
} from "./base.tsx";
import { Badge, Skeleton } from "./basic.tsx";
import {
  type After,
  type Interface,
  Provider,
  type ProviderProps,
  type Reached,
  type Running,
  rowKey,
  type ScreenDef,
  useCommand,
  useKept,
  useOptions,
  useRemembered,
  useRows,
  useShown,
  useTheirs,
  useUi,
} from "./context.tsx";
import {
  address,
  afterSave,
  at,
  blocked,
  blockedText,
  broughtLabel,
  changedUnder,
  commandBody,
  conflictFields,
  errorCode,
  type FieldMeta,
  type Filter,
  type First,
  type Format,
  fieldErrors,
  fill,
  filterField,
  filterFirst,
  finished,
  firstOf,
  formatValue,
  type Go,
  holdsNothing,
  knownMessage,
  LONG_TEXT,
  listRequest,
  type Mistake,
  mistakeText,
  nextSort,
  offered,
  optionLabel,
  type Row,
  readableName,
  relationMeta,
  type ServiceMeta,
  type Sort,
  shownStates,
  sortState,
  type Text as TextValue,
  type Typed,
  tabKey,
  typeOver,
  type ViewMeta,
  viewField,
  withOwnScreens,
} from "./core.ts";
import { Failure, Field, focusField, type Options } from "./inputs.tsx";
import { ConfirmDialog, Dialog, MenuButton } from "./overlay.tsx";
import { type InMenu, InRowMenu, useRowMenu } from "./row-menu.ts";

export {
  type Emphasis,
  type Notice,
  type Tone,
  UiBase,
  type UiBaseProps,
  useNotify,
} from "./base.tsx";
export {
  Accordion,
  AccordionItem,
  type AccordionItemProps,
  type AccordionProps,
  Alert,
  type AlertProps,
  Badge,
  Button,
  ButtonGroup,
  type ButtonProps,
  Card,
  type CardProps,
  Divider,
  EmptyState,
  type EmptyStateProps,
  IconButton,
  type IconButtonProps,
  Progress,
  type ProgressProps,
  Skeleton,
  Spinner,
} from "./basic.tsx";
export type { After, Interface, ScreenDef, UiClient } from "./context.tsx";
export type { Filter, Go, Row } from "./core.ts";
export { at } from "./core.ts";
export type { IconName } from "./icons.ts";
export { Failure } from "./inputs.tsx";
export {
  ConfirmDialog,
  type ConfirmDialogProps,
  Dialog,
  type DialogProps,
  Drawer,
  type DrawerProps,
  Menu,
  MenuButton,
  type MenuButtonProps,
  type MenuEntry,
  type MenuItem,
  type MenuProps,
  Popover,
  type PopoverProps,
} from "./overlay.tsx";
export { Tooltip, type TooltipProps } from "./tooltip.tsx";
export { WORDS, type Words, type WordsByLanguage } from "./words.ts";

/**
 * How the view that a row is from is doing. While it is asked again, and after that failed, the row
 * may be another one than the service has: a form waits with what it takes from it.
 */
const Around = createContext<{ asking: boolean; failed: boolean; error?: unknown; retry(): void }>({
  asking: false,
  failed: false,
  retry: () => {},
});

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
    <div className="vui-app" lang={ui.language}>
      {/* The first stop of the keyboard: past the menu, which is the same on every screen. */}
      <button type="button" className="vui-skip" onClick={() => main.current?.focus()}>
        {ui.words.skip}
      </button>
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
      <main className="vui-main" key={place} ref={main} tabIndex={-1}>
        {Component && <Component params={ui.here.params ?? {}} />}
      </main>
    </div>
  );
}

export interface VardUiProps extends Omit<ProviderProps, "children"> {
  /** Screens the application has written itself, beside the ones of the interface. */
  ownScreens?: Record<string, ScreenDef>;
  /** More of the menu, after what the interface has there. */
  ownNavigation?: Interface["navigation"];
}

/** The whole interface: the menu, the language and the screen of the address. */
export function VardUi({ ownScreens, ownNavigation, ...props }: VardUiProps) {
  const { ui, screens } = useMemo(
    () => withOwnScreens(props.ui, props.screens, ownScreens, ownNavigation),
    [props.ui, props.screens, ownScreens, ownNavigation],
  );
  return (
    <Provider {...props} ui={ui} screens={screens}>
      <Shell screens={screens} />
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

/**
 * That a view is waiting, said so that a screen reader reads it too. With `quiet` it is only for
 * a screen reader: the eye is shown that the view waits in a way that moves nothing on the screen.
 */
function Waiting({ quiet }: { quiet?: boolean }) {
  const ui = useUi();
  return (
    <p className={quiet ? "vui-hidden" : "vui-muted vui-waiting"} role="status">
      {ui.words.waiting}
    </p>
  );
}

/** A value that is not there. A dash for the eye, and words for a screen reader. */
function NoValue() {
  const ui = useUi();
  return (
    <span className="vui-none">
      <span aria-hidden="true">{ui.words.none}</span>
      <span className="vui-hidden">{ui.words.noValue}</span>
    </span>
  );
}

/** A value that the service left out: the caller may not read it. It is not said to be empty. */
function NotShown() {
  const ui = useUi();
  return <span className="vui-none">{ui.words.hidden}</span>;
}

// --- Values -------------------------------------------------------------------------------------

/** A file of a row: its name, and a way to download it when the row has its `id`. */
function FileValue({ row, path, entity }: { row: Row; path: string; entity?: string }) {
  const ui = useUi();
  const [error, setError] = useTheirs<unknown>(null);
  const [busy, setBusy] = useTheirs(false);
  const shown = useShown();
  const filename = String(at(row, `${path}.filename`) ?? "");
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
          small
          error={error}
          retry={() => {
            button.current?.focus();
            void download();
          }}
        />
      )}
    </>
  );
}

/** A field with a choice set: the label of its option. */
function OptionValue({ set, row, path }: { set: string; row: Row; path: string }) {
  // The view may bring the option along. Then nothing more is asked for.
  const brought = broughtLabel(row, path);
  const ui = useUi();
  const read = useOptions(brought === null ? set : undefined);
  if (brought !== null) return <>{brought}</>;
  if (read.loading && !read.data) return <span aria-busy="true">…</span>;
  return <>{optionLabel(row, path, read.data, ui.words.notAvailable)}</>;
}

/**
 * The values of an enum in a field, as the service names them, or `null` for any other field. They
 * are names of the service and not something a user wrote.
 */
function enumValues(types: ServiceMeta["types"], value: unknown, field: FieldMeta | undefined) {
  if (!field || !Object.hasOwn(types, field.type)) return null;
  const { values } = types[field.type]!;
  const given = Array.isArray(value) ? value : [value];
  return given.filter((one): one is string => values.includes(one as string));
}

/**
 * What a style sheet may know of a value: its field, its type and, for an enum, which value it is.
 * A rule can then give a status a colour. Any other value is for the user, and is never here.
 */
function looksOf(types: ServiceMeta["types"], meta: ViewMeta | undefined, row: Row, path: string) {
  const field = viewField(meta, path)?.field;
  return {
    "data-field": path,
    "data-type": field?.type,
    "data-value": enumValues(types, at(row, path), field)?.join(" ") || undefined,
  };
}

/** The value at a path in a row of a view. */
function Value({ meta, row, path }: { meta: ViewMeta | undefined; row: Row; path: string }) {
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
  const known = enumValues(ui.meta.types, value, found?.field);
  const given = Array.isArray(value) ? value : [value];
  // A value the service did not have when the screens were made is shown as it is, as a text.
  if (known?.length && known.length === given.length) {
    const badge = (one: string) => (
      <Badge text={formatValue(one, { ...found!.field, array: false }, ui)} />
    );
    if (!Array.isArray(value)) return badge(known[0]!);
    return (
      <span className="vui-badges">
        {known.map((one, index) => (
          <Fragment key={`${index} ${one}`}>
            {index > 0 && <span className="vui-hidden">, </span>}
            {badge(one)}
          </Fragment>
        ))}
      </span>
    );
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
  /** The order the rows were asked for in. */
  sort?: readonly Sort[];
  /** The fields the user may order the rows by. */
  sortable?: readonly string[];
  onSort?(field: string): void;
  /** The rows, for the one that moves the keyboard to a row. */
  body?: RefObject<HTMLTableSectionElement | null>;
}

/**
 * The parts of a table, said once more. As cards, and on a narrow screen, the look gives the
 * parts another `display`, and some browsers then forget that they are a table. A role that is
 * written out is kept.
 */
const PART = {
  table: { role: "table" },
  group: { role: "rowgroup" },
  row: { role: "row" },
  head: { role: "columnheader" },
  cell: { role: "cell" },
} as const;

/** Whether a column is numbers, which are read by their last digit: they stand under each other. */
function isNumber(field: FieldMeta | undefined): boolean {
  if (!field || field.array || field.choice_set) return false;
  return ["int", "float", "decimal"].includes(field.type);
}

const SORT_MARK = { ascending: "↑", descending: "↓", none: "↕" } as const;

/** What a row is called: its first value that is a text of its own, and not a file or an option. */
function nameOf(meta: ViewMeta | undefined, row: Row, columns: Shown[], ui: Format): string {
  for (const column of columns) {
    const value = at(row, column.field);
    const field = viewField(meta, column.field)?.field;
    if (holdsNothing(value, field) || field?.type === "file" || field?.choice_set) continue;
    return formatValue(value, field, ui);
  }
  return "";
}

/** How many buttons a row has room for. */
const ROW_BUTTONS = 2;

/** The actions of a row, one by one, also when they are inside a fragment. */
function actionsIn(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? actionsIn(child.props.children)
      : [child],
  );
}

/** A way that is not offered shows nothing, and takes no room from the others. */
const isShown = (action: ReactNode) =>
  !(isValidElement<LinkProps>(action) && action.type === Link && !offered(action.props.to));

/**
 * What can be done with a row. The first ones have a button each, and the rest are in a menu that
 * is named after the row.
 */
function RowActions({ name, children }: { name: string; children: ReactNode }) {
  const ui = useUi();
  const menu = useRef<HTMLButtonElement>(null);
  type Entry = Parameters<InMenu["put"]>[1];
  const [entries, setEntries] = useState<ReadonlyMap<string, NonNullable<Entry>>>(new Map());
  const put = useCallback((id: string, entry: Entry) => {
    setEntries((now) => {
      const next = new Map(now);
      if (entry) next.set(id, entry);
      else next.delete(id);
      return next;
    });
  }, []);
  const focus = useCallback(() => menu.current?.focus(), []);
  const actions = actionsIn(children);
  const buttons = actions.filter(isShown).slice(0, ROW_BUTTONS);
  const inMenu = [...entries.values()].sort((a, b) => a.index - b.index);
  // The key is the place among all the actions: what was typed in one stays with it.
  const slot = (action: ReactNode, index: number) => (
    <InRowMenu.Provider key={index} value={buttons.includes(action) ? null : { index, put, focus }}>
      {action}
    </InRowMenu.Provider>
  );
  return (
    <InRow.Provider value={true}>
      <RowName.Provider value={name}>
        {actions.map(slot)}
        {inMenu.length > 0 && (
          <MenuButton
            ref={menu}
            iconOnly
            icon="more"
            size="small"
            align="end"
            label={inRow(ui.words.moreActions, name) ?? ui.words.moreActions}
            busy={inMenu.some((entry) => entry.busy)}
            items={inMenu.map((entry) => entry.item)}
          />
        )}
      </RowName.Provider>
    </InRow.Provider>
  );
}

/** Rows as a table: a column for each field, and the label of the column with each value. */
function Table(props: TableProps) {
  const ui = useUi();
  const { meta, columns, layout = "table", density = "normal", sortable = [] } = props;
  const label = (column: Shown) => (column.label ? ui.t(column.label) : readableName(column.field));
  // A click anywhere in a row opens it. The keyboard has the link in the row, and a click on a
  // button, a link or a field of the row is not a click on the row.
  const follow = (event: MouseEvent, to: Go) => {
    const target = event.target as Element;
    if (
      target.closest?.(
        "a, button, input, select, textarea, summary, label, dialog, form, .vui-layer, .vui-tooltip",
      )
    ) {
      return;
    }
    // The user is marking text, not opening the row.
    if (window.getSelection?.()?.toString()) return;
    ui.go(to);
  };
  return (
    // A wide table moves sideways inside its own frame, and the page stays where it is.
    <div className="vui-scroll">
      <table
        {...PART.table}
        className={`vui-table vui-${layout} vui-${density}`}
        aria-busy={props.busy || undefined}
        aria-labelledby={props.labelledBy}
      >
        <thead {...PART.group}>
          <tr {...PART.row}>
            {columns.map((column, place) => {
              // Rows are not ordered by what the caller may not read: the button would do nothing.
              const readable = props.rows.some((row) => at(row, column.field) !== undefined);
              const can = sortable.includes(column.field) && props.onSort !== undefined && readable;
              const state = sortState(props.sort, column.field);
              return (
                <th
                  {...PART.head}
                  key={`${place} ${column.field}`}
                  scope="col"
                  className={
                    isNumber(viewField(meta, column.field)?.field) ? "vui-number" : undefined
                  }
                  aria-sort={can ? state : undefined}
                >
                  {can ? (
                    <button
                      type="button"
                      className="vui-sort"
                      onClick={() => props.onSort!(column.field)}
                    >
                      {label(column)}
                      <span className="vui-sort-mark" aria-hidden="true">
                        {SORT_MARK[state]}
                      </span>
                    </button>
                  ) : (
                    label(column)
                  )}
                </th>
              );
            })}
            {props.rowActions && (
              <th {...PART.head} scope="col">
                <span className="vui-hidden">{ui.words.actions}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody {...PART.group} ref={props.body}>
          {props.rows.map((row, index) => {
            const to = props.open?.(row);
            const name = nameOf(meta, row, columns, ui);
            return (
              <tr
                {...PART.row}
                key={rowKey(row, index)}
                className={offered(to) ? "vui-opens" : undefined}
                tabIndex={-1}
                onClick={offered(to) ? (event) => follow(event, to) : undefined}
              >
                {columns.map((column, place) => {
                  const value = <Value meta={meta} row={row} path={column.field} />;
                  // The text of the first column opens the row. A row without one, or with a file
                  // there, is opened by a link of its own: every row can be opened.
                  const opens = place === 0 && offered(to);
                  const field = viewField(meta, column.field)?.field;
                  const plain =
                    !holdsNothing(at(row, column.field), field) && field?.type !== "file";
                  return (
                    <td
                      {...PART.cell}
                      key={`${place} ${column.field}`}
                      className={isNumber(field) ? "vui-number" : undefined}
                      data-label={label(column)}
                      {...looksOf(ui.meta.types, meta, row, column.field)}
                    >
                      {opens && plain ? <a href={address(to)}>{value}</a> : value}
                      {opens && !plain && (
                        <a
                          className="vui-open"
                          href={address(to)}
                          aria-label={inRow(ui.words.open, name)}
                        >
                          {ui.words.open}
                        </a>
                      )}
                    </td>
                  );
                })}
                {props.rowActions && (
                  <td {...PART.cell} className="vui-row-actions">
                    <div className="vui-actions">
                      <RowActions name={name}>{props.rowActions(row)}</RowActions>
                    </div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// --- list ---------------------------------------------------------------------------------------

export interface ListProps {
  /** The name of the component on its screen. With it, the list is as the user left it. */
  name?: string;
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
  // When the user comes back to the screen, the list is as they left it. The rows themselves are
  // asked for again: only what the user had set is remembered, and how far they had come.
  const { name } = props;
  const remembered = useRemembered(name);
  const [before] = useState(() => (remembered.get(`${name} reached`) as Reached) ?? null);
  const [states, setStates] = useKept<Row>(
    name,
    "filters",
    () => Object.fromEntries(Object.entries(first).map(([param, from]) => [param, from.state])),
    (now) =>
      Object.fromEntries(
        Object.entries(now).map(([param, state]) => [param, finished(state, first[param]?.state)]),
      ),
  );
  const applied = useLater(states, 250);
  // The user may order the rows by a column the view can be ordered by. The order of the document
  // comes after it, and is the whole order again when the user lets go of the column.
  const [chosen, setChosen] = useKept<Sort | null>(name, "order", () => null);
  const sort = useMemo(
    () =>
      chosen ? [chosen, ...(props.sort ?? []).filter((s) => s.field !== chosen.field)] : props.sort,
    [chosen, JSON.stringify(props.sort)],
  );
  const asked = { params: props.params, filters, sort };
  const { request, errors } = listRequest(meta, asked, applied, first);
  // What the user typed is not a value, or a param the view needs is empty: the view is not asked.
  const stopped = Object.keys(errors).length > 0;
  const rows = useRows(props.view, request, stopped, before);

  // After "Show more" the keyboard, and a screen reader, go on at the first of the new rows.
  const body = useRef<HTMLTableSectionElement>(null);
  const from = useRef<number | null>(null);
  const count = rows.rows.length;
  const answered = rows.state === "rows" && !rows.asking ? JSON.stringify(request) : null;
  useEffect(() => {
    if (answered !== null) remembered.set(`${name} reached`, { request: answered, count });
  }, [answered, count, remembered, name]);
  useEffect(() => {
    const start = from.current;
    if (start === null || count <= start) return;
    from.current = null;
    (body.current?.childNodes[start] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }, [count]);
  const moreButton = useRef<HTMLButtonElement>(null);
  const more = () => {
    if (rows.loadingMore || rows.asking) return;
    from.current = count;
    rows.more();
  };
  const number = (n: number) => new Intl.NumberFormat(ui.language).format(n);
  const waiting = rows.state === "waiting" || rows.asking;
  const failed = rows.error !== null;
  const around = useMemo(
    () => ({ asking: rows.asking, failed, error: rows.error, retry: rows.retry }),
    [rows.asking, failed, rows.error, rows.retry],
  );

  return (
    <div className="vui-list" aria-busy={(!stopped && waiting) || undefined}>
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
                lines="one"
                restores
                errors={
                  error ? [mistakeText(error, ui, filterField(meta, filter.param).field)] : []
                }
                announce
              />
            );
          })}
        </div>
      )}
      {!stopped && (
        <>
          {waiting && <Waiting quiet />}
          {rows.state === "waiting" && <Skeleton quiet />}
          {/* The rows that are shown stay when they could not be asked for again. */}
          {failed && <Failure error={rows.error} retry={rows.retry} />}
          {rows.state === "empty" && (
            <p className="vui-empty">{props.empty ? ui.t(props.empty) : ui.words.noRows}</p>
          )}
          {rows.state === "rows" && (
            <Around.Provider value={around}>
              <Table
                meta={meta}
                columns={props.columns}
                rows={rows.rows}
                layout={props.layout}
                density={props.density}
                open={props.open}
                rowActions={props.rowActions}
                busy={rows.asking}
                sort={sort}
                sortable={meta?.sort_by}
                onSort={(field) => setChosen((now) => nextSort(now, field))}
                body={body}
              />
            </Around.Provider>
          )}
          {/* The rows that are shown stay when the next page could not be read. */}
          {rows.moreError !== null && (
            <Failure
              error={rows.moreError}
              retry={() => {
                moreButton.current?.focus();
                more();
              }}
            />
          )}
          {/* Where the user is: how many rows are shown, of how many when the view says so. */}
          {rows.state === "rows" && (rows.hasMore || rows.total !== null) && (
            <div className="vui-paging">
              <span className="vui-muted" aria-live="polite">
                {rows.total === null
                  ? fill(ui.words.showing, { n: number(count) })
                  : fill(ui.words.showingOf, { n: number(count), total: number(rows.total) })}
              </span>
              {/* A button that is disabled, or taken away, loses the keyboard. It waits instead. */}
              {rows.hasMore && (
                <button
                  type="button"
                  ref={moreButton}
                  className={button()}
                  aria-disabled={rows.loadingMore || rows.asking || undefined}
                  aria-busy={rows.loadingMore || undefined}
                  onClick={more}
                >
                  {ui.words.more}
                </button>
              )}
            </div>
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
    <section className="vui-related" aria-labelledby={table.title ? id : undefined}>
      {table.title && <Heading id={id}>{ui.t(table.title)}</Heading>}
      {found === undefined ? (
        <p className="vui-empty">{ui.words.hidden}</p>
      ) : rows.length === 0 ? (
        <p className="vui-empty">{table.empty ? ui.t(table.empty) : ui.words.noRows}</p>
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
  const failed = rows.error !== null;
  const around = useMemo(
    () => ({ asking: rows.asking, failed, error: rows.error, retry: rows.retry }),
    [rows.asking, failed, rows.error, rows.retry],
  );
  if (rows.state === "waiting") {
    return (
      <div className="vui-detail" aria-busy="true">
        <Waiting quiet />
        <Skeleton quiet lines={Math.min(props.fields.length, 4)} />
      </div>
    );
  }
  if (rows.state === "error") return <Failure error={rows.error} retry={rows.retry} />;
  if (!row) {
    return (
      <div className="vui-detail" aria-busy={rows.asking || undefined}>
        {rows.asking && <Waiting quiet />}
        <p className="vui-empty">{props.missing ? ui.t(props.missing) : ui.words.missing}</p>
      </div>
    );
  }
  return (
    <div className="vui-detail" aria-busy={rows.asking || undefined}>
      {rows.asking && <Waiting quiet />}
      {failed && <Failure error={rows.error} retry={rows.retry} />}
      <dl>
        {props.fields.map((shown, place) => (
          <div key={`${place} ${shown.field}`}>
            <dt>{shown.label ? ui.t(shown.label) : readableName(shown.field)}</dt>
            <dd {...looksOf(ui.meta.types, meta, row, shown.field)}>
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
          <InRow.Provider value={true}>
            <Around.Provider value={around}>
              {/* Another row is another form: what was typed for one is never sent for the other. */}
              <Fragment key={rowKey(row, 0)}>{props.actions(row)}</Fragment>
            </Around.Provider>
          </InRow.Provider>
        </div>
      )}
    </div>
  );
}

// --- What a command says ------------------------------------------------------------------------

/** Why a button cannot be used: a value it needs is missing. Said to a screen reader too. */
function Stuck({ id, why }: { id: string; why: string }) {
  return (
    <span id={id} className="vui-muted vui-stuck">
      {why}
    </span>
  );
}

/** The error of a command, where the user asked for it. Only a request without an answer is tried again. */
function CommandFailure(props: {
  running: Running;
  retry?: () => void;
  label?: (field: string) => string | undefined;
}) {
  const { error } = props.running;
  if (error === null) return null;
  const retry = errorCode(error) === null ? props.retry : undefined;
  return <Failure error={error} retry={retry} label={props.label} />;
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

export function Form(props: FormProps) {
  const ui = useUi();
  // The fields have ids of `id`, a hyphen and the name of their input. The ids of the form itself
  // have two hyphens, so that an input may be called "title" too.
  const id = useId();
  const folded = useContext(InRow);
  const known = Object.hasOwn(ui.meta.commands, props.command);
  const inputs = known ? ui.meta.commands[props.command]!.input : {};
  const fieldOf = (name: string): FieldMeta =>
    Object.hasOwn(inputs, name) ? inputs[name]! : { type: "string" };
  // Only what the user has changed is kept. Everything else is read from the row each time, so a
  // form shows, and sends, what the row is now, until the user types in that very field.
  const first: Record<string, First> = Object.fromEntries(
    props.fields.map((field) => [field.input, firstOf(fieldOf(field.input), field)]),
  );
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const states = shownStates(first, typed);
  /** What the last request was made from. */
  const sent = useRef<{ body: string; states: Row } | null>(null);
  const [mistakes, setMistakes] = useState<Record<string, Mistake>>({});
  const [uploading, setUploading] = useState(0);
  const [asking, setAsking] = useTheirs(false);
  // The fields that were changed after the last answer: what it said about them is old.
  const [mended, setMended] = useState<readonly string[]>([]);
  // In a row the form is in a dialog. Another user who signs in does not find it open.
  const [open, setOpen] = useTheirs(false);
  const [checked, setChecked] = useState(0);
  const sendButton = useRef<HTMLButtonElement>(null);
  const label = props.submit ? ui.t(props.submit) : ui.words.submit;
  const name = props.title ? ui.t(props.title) : label;
  const row = useContext(RowName);
  const where = inRow(name, row) ?? name;
  // After a command that went well, the form is shown again with its first values, which are those
  // of the row. What the user typed while the command ran was not sent, and stays.
  const running = useCommand(props.command, { name, where }, props.after, (here) => {
    const kept = afterSave(typed, sent.current?.states ?? {}, first);
    setTyped(kept);
    if (Object.keys(kept).length > 0 || !here) return;
    // The dialog closes, and gives the keyboard back to the button that opened it.
    setOpen(false);
  });
  // The command failed after the user had closed the dialog: it is said where they are.
  const isOpen = useRef(open);
  isOpen.current = open;
  const [missed, setMissed] = useState<unknown>(null);
  useEffect(() => {
    setMissed(isOpen.current ? null : running.error);
  }, [running.error]);
  const show = () => {
    setMissed(null);
    setOpen(true);
  };
  const danger = props.emphasis === "danger";
  const menu = useRowMenu(
    folded ? { label: name, danger, busy: running.busy, onSelect: show } : null,
  );

  const code = errorCode(running.error);
  const invalid = code === "ValidationError" ? fieldErrors(running.error) : [];
  const shownInputs = new Set(props.fields.map((f) => f.input));
  const others = invalid.filter((e) => !shownInputs.has(e.field));
  const labelOf = (input: string) => {
    const field = props.fields.find((f) => f.input === input);
    return field && (field.label ? ui.t(field.label) : readableName(input));
  };
  const said = (message: string, field: FieldMeta) => {
    const known = knownMessage(message);
    return known ? mistakeText(known, ui, field) : message;
  };
  // A value that was in use is about the fields it names, and is old when one of them is changed.
  const settledSince = conflictFields(running.error).some((name) => mended.includes(name));
  const messagesOf = (input: string) => {
    const messages = mended.includes(input)
      ? []
      : invalid
          .filter((e) => e.field === input)
          .map((e) => said(String(e.message), fieldOf(input)));
    const mistake = Object.hasOwn(mistakes, input) ? mistakes[input] : undefined;
    return mistake ? [...messages, mistakeText(mistake, ui, fieldOf(input))] : messages;
  };
  const stuck = blocked(inputs, props.values);

  // The keyboard is moved to the first field with an error: after a check here, and after the
  // answer of the service.
  const wrong = props.fields.find((field) => messagesOf(field.input).length > 0)?.input;
  useEffect(() => {
    if (wrong !== undefined) focusField(`${id}-${wrong}`);
  }, [checked, running.error]);

  /** Sends what the form holds. With a `confirm`, the user is asked first. */
  const send = (agreed = false) => {
    // Nothing is sent while a file is on its way, or while the request before runs.
    if (running.busy || uploading > 0 || stuck) return;
    const { body, errors } = commandBody(inputs, props.values, states, first);
    setMistakes(errors);
    setChecked((n) => n + 1);
    if (Object.keys(errors).length > 0) return;
    if (props.confirm && !agreed) {
      setAsking(true);
      return;
    }
    sent.current = { body: JSON.stringify(body), states };
    setMended([]);
    void running.send(body);
  };
  // The same request is only tried again while the form still holds it. After a change there is
  // one way left, the button of the form, which sends what the fields say.
  const again = () => {
    if (running.error === null || uploading > 0 || !sent.current) return undefined;
    const { body, errors } = commandBody(inputs, props.values, states, first);
    if (Object.keys(errors).length > 0 || JSON.stringify(body) !== sent.current.body) {
      return undefined;
    }
    return () => {
      sent.current = { body: JSON.stringify(body), states };
      // The button of the error goes away, and the keyboard is at it.
      sendButton.current?.focus();
      setMended([]);
      void running.retry();
    };
  };

  // The row is being asked for again, such as after the save before. What the form takes from it
  // is old until the answer is there, so the form is sent then.
  const around = useContext(Around);
  // "agreed": the user has answered yes to the question of the form.
  const [queued, setQueued] = useTheirs<"asked" | "agreed" | null>(null);
  useEffect(() => {
    if (queued === null || around.asking) return;
    setQueued(null);
    // The row could not be read: the error is above it, and what was typed is still here.
    if (!around.failed) send(queued === "agreed");
  }, [queued, around.asking, around.failed]);
  const left = useRef(() => {});
  left.current = () => {
    if (queued !== null) ui.report(where, { code: "left" });
  };
  useEffect(() => () => left.current(), []);
  /** Sends the form when the row it takes its values from is the one the service has. */
  const sendWhenRead = (agreed: boolean) => {
    if (queued !== null || running.busy || uploading > 0 || stuck) return;
    if (!around.asking && !around.failed) {
      send(agreed);
      return;
    }
    if (!around.asking) around.retry();
    setQueued(agreed ? "agreed" : "asked");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    sendWhenRead(false);
  };
  /** That the row got another value for a field the user has changed. Saving writes over it. */
  const noteOf = (input: string) => {
    const from = first[input];
    if (from?.hidden && !Object.hasOwn(typed, input)) return ui.words.unseen;
    if (!from || !changedUnder(typed[input], from)) return undefined;
    const field = fieldOf(input);
    const options = props.fields.find((f) => f.input === input)?.options;
    // An id says nothing to the user.
    if (options || field.choice_set) return ui.words.changedToo;
    const value = holdsNothing(from.value, field)
      ? ui.words.noValue
      : formatValue(from.value, field, ui);
    const short = value.length > LONG_TEXT ? `${value.slice(0, LONG_TEXT)}…` : value;
    return fill(ui.words.changedTo, { value: short });
  };
  const change = (input: string, state: unknown) => {
    setTyped((now) => typeOver(now, input, state, first[input], running.busy));
    setMistakes(({ [input]: _, ...rest }) => rest);
    setMended((now) => (now.includes(input) ? now : [...now, input]));
  };

  const form = (
    <>
      <form
        className="vui-form"
        onSubmit={submit}
        noValidate
        aria-busy={running.busy || queued !== null || undefined}
        aria-labelledby={props.title && !folded ? `${id}--title` : undefined}
      >
        {props.title && !folded && <Heading id={`${id}--title`}>{ui.t(props.title)}</Heading>}
        {props.fields.map((field) => (
          <Field
            key={field.input}
            id={`${id}-${field.input}`}
            label={labelOf(field.input)!}
            help={field.help ? ui.t(field.help) : undefined}
            errors={messagesOf(field.input)}
            note={noteOf(field.input)}
            field={fieldOf(field.input)}
            state={states[field.input]}
            onChange={(state) => change(field.input, state)}
            options={field.options}
            upload={{ command: props.command, input: field.input }}
            onBusy={(busy) => setUploading((n) => n + (busy ? 1 : -1))}
          />
        ))}
        {/* The view says it too, and that is behind the dialog the form is in. */}
        {folded && around.failed && <Failure error={around.error} retry={around.retry} />}
        {others.length > 0 && (
          <ul className="vui-error" role="alert">
            {others.map((e, index) => (
              <li key={`${index} ${e.field}`}>{said(String(e.message), fieldOf(e.field))}</li>
            ))}
          </ul>
        )}
        {code !== "ValidationError" && !settledSince && (
          <CommandFailure running={running} retry={again()} label={labelOf} />
        )}
        {code === "ValidationError" && invalid.length === 0 && <Failure error={running.error} />}
        <button
          type="submit"
          ref={sendButton}
          className={button(props.emphasis, false, label)}
          // A button that is disabled loses the keyboard. `submit` sends nothing while it is busy.
          disabled={uploading > 0 || stuck}
          aria-disabled={running.busy || undefined}
          aria-busy={running.busy || queued !== null || undefined}
          aria-describedby={stuck ? `${id}--stuck` : undefined}
        >
          {label}
        </button>
        {stuck && <Stuck id={`${id}--stuck`} why={blockedText(props.values, ui.words)} />}
      </form>
      <ConfirmDialog
        open={asking && props.confirm !== undefined}
        title={name}
        text={props.confirm ?? ""}
        emphasis={props.emphasis}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          // The row may have been asked for again while the question was open.
          sendWhenRead(true);
        }}
      />
    </>
  );
  if (!folded) return form;
  // In a dialog the form asks for nothing, such as the rows to choose from, before it is opened.
  // What was typed is kept here, and is there again when it is opened again.
  return (
    <>
      {!menu && (
        <button
          type="button"
          className={button(props.emphasis, true, name)}
          aria-haspopup="dialog"
          aria-label={inRow(name, row)}
          aria-busy={(running.busy && !open) || undefined}
          onClick={(event) => {
            // Not every browser gives the keyboard to a button that is clicked.
            event.currentTarget.focus();
            show();
          }}
        >
          {name}
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={where}>
        {form}
      </Dialog>
      {missed !== null && <Failure error={missed} label={labelOf} />}
    </>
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
  const id = useId();
  const folded = useContext(InRow);
  const row = useContext(RowName);
  const known = Object.hasOwn(ui.meta.commands, props.command);
  const inputs = known ? ui.meta.commands[props.command]!.input : {};
  const [asking, setAsking] = useTheirs(false);
  const main = useRef<HTMLButtonElement>(null);
  const label = ui.t(props.label);
  const where = inRow(label, row);
  const running = useCommand(props.command, { name: label, where }, props.after);
  const run = () => {
    setAsking(false);
    void running.send(commandBody(inputs, props.values).body);
  };
  const stuck = blocked(inputs, props.values);
  const why = blockedText(props.values, ui.words);
  const press = () => {
    if (running.busy) return;
    if (props.confirm) setAsking(true);
    else run();
  };
  const menu = useRowMenu({
    label,
    icon: props.icon,
    danger: props.emphasis === "danger",
    why: stuck ? why : undefined,
    busy: running.busy,
    onSelect: press,
  });
  const rest = (
    <>
      <ConfirmDialog
        open={asking && props.confirm !== undefined}
        title={label}
        text={props.confirm ?? ""}
        emphasis={props.emphasis}
        onConfirm={run}
        onCancel={() => setAsking(false)}
      />
      <CommandFailure
        running={running}
        retry={() => {
          if (menu) menu.focus();
          else main.current?.focus();
          void running.retry();
        }}
      />
    </>
  );
  if (menu) return rest;
  return (
    <span className="vui-action">
      <button
        type="button"
        ref={main}
        className={button(props.emphasis, folded, label)}
        disabled={stuck}
        // A button that is disabled loses the keyboard, and the user their place in the list.
        aria-disabled={running.busy || undefined}
        aria-busy={running.busy || undefined}
        aria-label={inRow(label, row)}
        aria-describedby={stuck ? `${id}-stuck` : undefined}
        title={stuck ? why : undefined}
        onClick={press}
      >
        <Icon name={props.icon} />
        {label}
      </button>
      {stuck && (
        <span id={`${id}-stuck`} className="vui-hidden">
          {why}
        </span>
      )}
      {rest}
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
  const id = useId();
  return (
    <section className={`vui-group vui-${layout}`} aria-labelledby={title ? id : undefined}>
      {title && <Heading id={id}>{ui.t(title)}</Heading>}
      <div className="vui-children">
        <Below titled={title !== undefined}>{children}</Below>
      </div>
    </section>
  );
}

/** One tab of `Tabs`. Its title names the tab. */
export function Tab({ children }: { title: TextValue; children: ReactNode }) {
  return <>{children}</>;
}

export interface TabsProps {
  /** The name of the component on its screen. With it, the tab that was open is open again. */
  name?: string;
  title?: TextValue;
  children: ReactNode;
}

/**
 * A group with the layout `tabs`: one child is shown at a time. A tab that has been shown stays
 * as it is when another one is shown, with what the user typed in it. The arrow keys, Home and
 * End move between the tabs.
 */
export function Tabs({ name, title, children }: TabsProps) {
  const ui = useUi();
  const id = useId();
  const tabs = Children.toArray(children).filter(isValidElement) as ReactElement<{
    title: TextValue;
  }>[];
  // The tab that was open is open when the user comes back to the screen.
  const [open, setOpen] = useKept(name, "open", () => 0);
  const [seen, setSeen] = useState<readonly number[]>([open]);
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
    <section className="vui-group" aria-labelledby={title ? `${id}-title` : undefined}>
      {title && <Heading id={`${id}-title`}>{ui.t(title)}</Heading>}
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
      <Below titled={title !== undefined}>
        {tabs.map((tab, index) => (
          <div
            key={tab.key}
            role="tabpanel"
            id={`${id}-panel-${index}`}
            aria-labelledby={`${id}-tab-${index}`}
            hidden={index !== open}
          >
            {/* The name of a tab is the title of what is in it. */}
            {seen.includes(index) && <Below titled>{tab}</Below>}
          </div>
        ))}
      </Below>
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
  const row = useContext(RowName);
  const said = ui.t(label);
  const menu = useRowMenu(offered(to) ? { label: said, icon, to } : null);
  if (menu || !offered(to)) return null;
  return (
    <a className={`vui-link${wraps(said, 32)}`} href={address(to)} aria-label={inRow(said, row)}>
      <Icon name={icon} />
      {said}
    </a>
  );
}
