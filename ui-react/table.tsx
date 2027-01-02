// Rows as a table, with what the user does with them: order, open, read on, and the totals below.
import {
  Children,
  Fragment,
  isValidElement,
  type MouseEvent,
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
import { button, InAnchor, InRow, inRow, RowName } from "./base.tsx";
import { Skeleton } from "./basic.tsx";
import { Around, type Rows, useAround, useRows, useUi } from "./context.tsx";
import {
  address,
  at,
  type FieldMeta,
  type Format,
  fill,
  formatValue,
  type Go,
  groupFields,
  holdsNothing,
  nextSort,
  type Row,
  rowKey,
  type Sort,
  sortState,
  type Text,
  type ViewMeta,
  viewField,
} from "./core.ts";
import { Failure } from "./inputs.tsx";
import { MenuButton } from "./overlay.tsx";
import {
  CheckScope,
  ChecksFailed,
  type Part,
  partOf,
  useCommandRights,
  useKeepsKeyboard,
} from "./rights.tsx";
import { type InMenu, InRowMenu } from "./row-menu.ts";
import {
  looksOf,
  metaOf,
  NotShown,
  type Shown,
  useLabel,
  useView,
  Value,
  Waiting,
} from "./values.tsx";

/** A column of a table: the field it shows, and how when the value alone is not enough. */
export interface Column<R extends object = Row> extends Shown {
  /** What the field is, for rows that are from no view: `"date"`, or more about it. */
  type?: FieldMeta | string;
  /** What is shown in the cell instead of the value. */
  cell?: (row: R) => ReactNode;
}

/** Totals that the page has: for each column, or `undefined` for one the caller may not read. */
export interface TotalValues {
  values: Record<string, unknown>;
  /** Whether they are of the same rows as the table. When not, the table says so. */
  followsFilters: boolean;
  label?: Text;
}

/**
 * Totals that a view has worked out. Each of its rows is a line below the table. The table never
 * adds up rows by itself: the ones it has are a page, and not all of them.
 */
export interface TotalView {
  view: string;
  params?: Record<string, unknown>;
  /** The field of the view for a column, when the names are not the same. */
  fields?: Record<string, string>;
  /** Without it, they do when they have the same `params` as the table. */
  followsFilters?: boolean;
  label?: Text;
}

export type Totals = TotalValues | TotalView;

interface TableLook {
  layout?: "table" | "cards";
  density?: "normal" | "compact";
  /** What the table is called, above it. */
  caption?: Text;
  /** The head stays while the rows are scrolled. The table then has a height of its own. */
  stickyHead?: boolean;
  /** The first column stays while the others are scrolled sideways. */
  stickyColumn?: boolean;
}

interface TableProps extends TableLook {
  meta: ViewMeta | undefined;
  columns: readonly Column[];
  rows: readonly Row[];
  /** A name for a row that React can tell it by, when it has no `id`. */
  keyOf?: (row: Row) => string;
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
  totals?: Totals;
  /** The params of the rows, to know whether the totals are of the same ones. */
  params?: Record<string, unknown>;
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
  first: { role: "rowheader" },
} as const;

/** Whether a column is numbers, which are read by their last digit: they stand under each other. */
function isNumber(field: FieldMeta | undefined): boolean {
  if (!field || field.array || field.choice_set) return false;
  return ["int", "float", "decimal"].includes(field.type);
}

const SORT_MARK = { ascending: "↑", descending: "↓", none: "↕" } as const;

/** What a row is called: its first value that is a text of its own, and not a file or an option. */
function nameOf(
  meta: ViewMeta | undefined,
  row: Row,
  columns: readonly Shown[],
  ui: Format,
  groups: readonly string[] | null,
): string {
  for (const column of columns) {
    const value = at(row, column.field);
    const field = viewField(meta, column.field)?.field;
    if (value === null && groups?.includes(column.field)) return ui.words.notSet;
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

/**
 * What can be done with a row. The first ones have a button each, and the rest are in a menu that
 * is named after the row.
 */
function RowActions({ name, children }: { name: string; children: ReactNode }) {
  const ui = useUi();
  const own = useId();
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
  // What is not shown takes no room from the others, such as a command the service says no to.
  const parts = actions.map(partOf);
  const commands = parts.filter((part) => part?.kind === "command");
  const rights = useCommandRights(commands, useContext(CheckScope) ?? own);
  const isShown = (part: Part | null) => {
    if (part?.kind === "way") return ui.leads(part.to);
    return part?.kind === "command" ? rights[commands.indexOf(part)]!.shown : true;
  };
  const buttons = actions.filter((_, index) => isShown(parts[index]!)).slice(0, ROW_BUTTONS);
  const inMenu = [...entries.values()].sort((a, b) => a.index - b.index);
  useKeepsKeyboard(menu, inMenu.length > 0);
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

// --- Totals -------------------------------------------------------------------------------------

/** One line of totals, and what each of its values is. */
interface TotalLine {
  label: string;
  row: Row;
}

const sameParams = (a: Record<string, unknown> = {}, b: Record<string, unknown> = {}) => {
  const listed = (params: Record<string, unknown>) =>
    JSON.stringify(Object.entries(params).sort(([x], [y]) => (x < y ? -1 : 1)));
  return listed(a) === listed(b);
};

/** The lines below the table. They are given, or a view has worked them out. */
function useTotals(totals: Totals | undefined, params: Record<string, unknown> | undefined) {
  const ui = useUi();
  const view = totals && "view" in totals ? totals : null;
  const meta = useView(view?.view);
  const closed = view === null || ui.rights.has("views", view.view) !== "yes";
  const found = useRows(
    view?.view ?? "",
    { params: view?.params ?? {}, limit: meta?.max_limit ?? 100 },
    closed,
  );
  const label = totals?.label ? ui.t(totals.label) : ui.words.total;
  const none = { lines: [] as TotalLine[], meta, label, found: null, follows: true };
  if (!totals || (view && closed)) return none;
  if (!view) {
    const { values, followsFilters } = totals as TotalValues;
    return { ...none, lines: [{ label, row: values }], follows: followsFilters };
  }
  const groups = groupFields(meta) ?? [];
  const lines = found.rows.map((row) => {
    // A group of totals is named after what it is a group of.
    const named = groups.map((name) => {
      const value = at(row, name);
      if (value === undefined) return ui.words.hidden;
      if (value === null) return ui.words.notSet;
      return formatValue(value, meta?.fields[name], ui);
    });
    return { label: named.length ? named.join(" · ") : label, row };
  });
  const follows = view.followsFilters ?? sameParams(view.params, params);
  return { lines, meta, label, found, follows };
}

// --- The table ----------------------------------------------------------------------------------

/** Rows as a table: a column for each field, and the label of the column with each value. */
export function Table(props: TableProps) {
  const ui = useUi();
  const id = useId();
  const label = useLabel();
  const { meta, layout = "table", density = "normal", sortable = [], caption } = props;
  const groups = groupFields(meta);
  // A column that no row has is one the caller may not read: it goes, with its label.
  const columns = props.columns.filter(
    (column) => column.cell || props.rows.some((row) => at(row, column.field) !== undefined),
  );
  const totals = useTotals(props.totals, props.params);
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
  const numbers = (column: Column) =>
    isNumber(viewField(meta, column.field)?.field) ? "vui-number" : undefined;
  const used = new Map<string, number>();
  const keyOf = (row: Row, index: number) => {
    const key = props.keyOf?.(row) ?? rowKey(row, index, groups);
    const before = used.get(key) ?? 0;
    used.set(key, before + 1);
    return before ? `${key} ${before}` : key;
  };
  const totalOf = (column: Column, row: Row) => {
    const { totals: given } = props;
    const view = given && "view" in given ? given : null;
    const path = view?.fields?.[column.field] ?? column.field;
    const from = view ? totals.meta : meta;
    const known = view ? viewField(from, path) : Object.hasOwn(row, path);
    // A column without a total is empty. One whose total was left out says so, and is never zero.
    if (!known || (view && groupFields(from)?.includes(path))) return null;
    return Object.hasOwn(row, path) && at(row, path) === undefined ? (
      <NotShown />
    ) : (
      <Value meta={from} row={row} path={path} />
    );
  };
  const named = props.labelledBy ?? (caption === undefined ? undefined : `${id}-caption`);
  const note = totals.lines.length > 0 && !totals.follows ? `${id}-note` : undefined;
  const { found } = totals;
  const frame = ["vui-scroll", props.stickyHead && "vui-stick-head"].filter(Boolean).join(" ");
  const table = (
    <table
      {...PART.table}
      className={`vui-table vui-${layout} vui-${density}${props.stickyColumn ? " vui-stick-column" : ""}`}
      aria-busy={props.busy || undefined}
      aria-labelledby={named}
      aria-describedby={note}
    >
      {caption !== undefined && <caption id={`${id}-caption`}>{ui.t(caption)}</caption>}
      <thead {...PART.group}>
        <tr {...PART.row}>
          {columns.map((column, place) => {
            const can = sortable.includes(column.field) && props.onSort !== undefined;
            const state = sortState(props.sort, column.field);
            return (
              <th
                {...PART.head}
                key={`${place} ${column.field}`}
                scope="col"
                className={numbers(column)}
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
          const name = nameOf(meta, row, columns, ui, groups);
          return (
            <tr
              {...PART.row}
              key={keyOf(row, index)}
              className={ui.leads(to) ? "vui-opens" : undefined}
              tabIndex={-1}
              onClick={ui.leads(to) ? (event) => follow(event, to) : undefined}
            >
              {columns.map((column, place) => {
                const given = at(row, column.field);
                const field = viewField(meta, column.field)?.field;
                const unset = given === null && groups?.includes(column.field);
                const value = column.cell ? (
                  column.cell(row)
                ) : unset ? (
                  <span className="vui-none">{ui.words.notSet}</span>
                ) : (
                  <Value meta={meta} row={row} path={column.field} />
                );
                // The text of the first column opens the row. A row without one, or with a file
                // there, is opened by a link of its own: every row can be opened.
                const opens = place === 0 && ui.leads(to);
                const plain =
                  !column.cell &&
                  (unset || (!holdsNothing(given, field) && field?.type !== "file"));
                return (
                  <td
                    {...PART.cell}
                    key={`${place} ${column.field}`}
                    className={numbers(column)}
                    data-label={label(column)}
                    {...looksOf(ui.meta.types, meta, row, column.field)}
                  >
                    {opens && plain ? (
                      <InAnchor.Provider value={true}>
                        <a href={address(to)}>{value}</a>
                      </InAnchor.Provider>
                    ) : (
                      value
                    )}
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
      {(totals.lines.length > 0 || found?.state === "waiting") && (
        <tfoot {...PART.group}>
          {found?.state === "waiting" && (
            <tr {...PART.row} aria-busy="true">
              <th {...PART.first} scope="row" colSpan={columns.length}>
                {totals.label} <span className="vui-muted">…</span>
              </th>
            </tr>
          )}
          {totals.lines.map((line, index) => (
            <tr {...PART.row} key={`${index} ${line.label}`} aria-busy={found?.asking || undefined}>
              {columns.map((column, place) => {
                const total = totalOf(column, line.row);
                const key = `${place} ${column.field}`;
                if (place > 0) {
                  return (
                    <td
                      {...PART.cell}
                      key={key}
                      className={numbers(column)}
                      data-label={total === null ? undefined : label(column)}
                    >
                      {total}
                    </td>
                  );
                }
                return (
                  <th {...PART.first} key={key} scope="row">
                    {line.label}
                    {total !== null && <>: {total}</>}
                  </th>
                );
              })}
              {props.rowActions && <td {...PART.cell} />}
            </tr>
          ))}
        </tfoot>
      )}
    </table>
  );
  return (
    <>
      {/* A wide table moves sideways inside its own frame, and the page stays where it is. */}
      {props.stickyHead ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: what can be scrolled can be reached by the keyboard.
        <section className={frame} tabIndex={0} aria-labelledby={named}>
          {table}
        </section>
      ) : (
        <div className={frame}>{table}</div>
      )}
      {found !== null && found.error !== null && (
        <Failure small about={`${totals.label}:`} error={found.error} retry={found.retry} />
      )}
      {note && (
        <p id={note} className="vui-muted vui-total-note">
          {ui.words.totalOfAll}
        </p>
      )}
      {found?.hasMore && <p className="vui-muted">{ui.words.moreTotals}</p>}
    </>
  );
}

// --- The rows of a view -------------------------------------------------------------------------

export interface ViewRowsProps extends Omit<TableProps, "rows" | "busy" | "body" | "labelledBy"> {
  rows: Rows;
  empty?: Text;
}

/** The rows of a view in one of its four states, with the way to the rest of them. */
export function ViewRows({ rows, empty, ...table }: ViewRowsProps) {
  const ui = useUi();
  const scope = useId();
  const around = useAround(rows);
  const { rights } = ui;
  // Other rows, or the same ones after a change: what can be done with them is asked once more.
  const { round } = rows;
  useEffect(() => {
    if (round > 1) rights.again(scope);
  }, [rights, round, scope]);
  // After "Show more" the keyboard, and a screen reader, go on at the first of the new rows.
  const body = useRef<HTMLTableSectionElement>(null);
  const from = useRef<number | null>(null);
  const count = rows.rows.length;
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
  return (
    <>
      {(rows.state === "waiting" || rows.asking) && <Waiting quiet />}
      {rows.state === "waiting" && <Skeleton quiet />}
      {/* The rows that are shown stay when they could not be asked for again. */}
      {rows.error !== null && <Failure error={rows.error} retry={rows.retry} />}
      {rows.state === "empty" && (
        <p className="vui-empty">{empty ? ui.t(empty) : ui.words.noRows}</p>
      )}
      {rows.state === "rows" && (
        <Around.Provider value={around}>
          <ChecksFailed scope={scope} />
          <CheckScope.Provider value={scope}>
            <Table {...table} rows={rows.rows} busy={rows.asking} body={body} />
          </CheckScope.Provider>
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
  );
}

// --- For a screen written by hand ---------------------------------------------------------------

interface AnyDataTable<R extends object> extends TableLook {
  columns: readonly Column<R>[];
  empty?: Text;
  /** The way a row leads. */
  open?: (row: R) => Go;
  rowActions?: (row: R) => ReactNode;
}

/** A table over rows that the page has. */
export interface RowsTableProps<R extends object> extends AnyDataTable<R> {
  /** Without a view, the rows are the page's own. */
  view?: undefined;
  /** `null` while they are on their way. */
  rows: readonly R[] | null;
  /** What tells a row from the others, when it has no `id`. */
  rowKey?: (row: R) => string;
  /** The rows are being read again. */
  busy?: boolean;
  /** Why they could not be read. With rows, they are from before that. */
  error?: unknown;
  /** Tries again. */
  onRetry?: () => void;
  sort?: readonly Sort[];
  /** With it, the heads of the columns in `sortable` are buttons. The page puts them in order. */
  onSort?(field: string): void;
  sortable?: readonly string[];
  totals?: Totals & { followsFilters: boolean };
}

/** A table over the rows of a view. It reads them, and reads on when the user asks for more. */
export interface ViewTableProps extends AnyDataTable<Row> {
  view: string;
  params?: Record<string, unknown>;
  sort?: readonly Sort[];
  totals?: Totals;
}

export type DataTableProps<R extends object = Row> = RowsTableProps<R> | ViewTableProps;

/**
 * A table: over the rows of a view, or over rows that the page has. What a column shows is from
 * its `type`, or its own `cell`. Totals are never added up here: give them in `totals`, or name
 * the view that has them.
 */
export function DataTable<R extends object = Row>(props: DataTableProps<R>) {
  return props.view !== undefined ? (
    <ViewTable {...props} />
  ) : (
    <RowsTable {...(props as unknown as RowsTableProps<Row>)} />
  );
}

const nothing = () => {};

function RowsTable({
  rows,
  rowKey: keyOf,
  busy = false,
  error = null,
  onRetry,
  view: _,
  ...table
}: RowsTableProps<Row>) {
  const types = JSON.stringify(
    Object.fromEntries(table.columns.map(({ field, type = "string" }) => [field, type])),
  );
  const meta = useMemo(() => metaOf(JSON.parse(types)), [types]);
  const wrong = error !== null && error !== undefined;
  const found: Rows = {
    state: rows === null ? (wrong ? "error" : "waiting") : rows.length ? "rows" : "empty",
    rows: (rows ?? []) as Row[],
    total: null,
    error: wrong ? error : null,
    asking: busy && rows !== null,
    hasMore: false,
    round: 0,
    loadingMore: false,
    moreError: null,
    more: nothing,
    retry: onRetry as () => void,
  };
  return (
    <div className="vui-list" aria-busy={found.state === "waiting" || busy || undefined}>
      <ViewRows {...table} meta={meta} keyOf={keyOf} rows={found} />
    </div>
  );
}

function ViewTable({ view, params, sort: first, ...table }: ViewTableProps) {
  const { rights } = useUi();
  const known = useView(view);
  const [chosen, setChosen] = useState<Sort | null>(null);
  const sort = chosen
    ? [chosen, ...(first ?? []).filter((one) => one.field !== chosen.field)]
    : first;
  const closed = rights.has("views", view) !== "yes";
  const request = { params: params ?? {}, ...(sort?.length ? { sort_by: sort } : {}) };
  const rows = useRows(view, request, closed);
  // The service says that the caller cannot use the view: it is not asked, and nothing is shown.
  if (closed) return null;
  return (
    <div className="vui-list" aria-busy={rows.state === "waiting" || rows.asking || undefined}>
      <ViewRows
        {...table}
        meta={known}
        params={params}
        rows={rows}
        sort={sort}
        sortable={known?.sort_by}
        onSort={(field) => setChosen((now) => nextSort(now, field))}
      />
    </div>
  );
}
