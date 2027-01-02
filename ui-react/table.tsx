// Rows as a table, with what the user does with them: order, open, read on, and the totals below.
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { button, Drawing, InAnchor, InRow, inRow, OneThing, RowName } from "./base.tsx";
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
  type Row,
  rowKey,
  type Sort,
  sortState,
  type Text,
  under,
  type ViewMeta,
  viewField,
} from "./core.ts";
import { Failure } from "./inputs.tsx";
import { useNarrow } from "./narrow.ts";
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
import { looksOf, NotShown, type Shown, useLabel, useView, Value, Waiting } from "./values.tsx";

/** A column of a table: the field it shows, and how when the value alone is not enough. */
export interface Column<R extends object = Row> extends Shown {
  /** What the field is, for rows that are from no view: `"date"`, or more about it. */
  type?: FieldMeta | string;
  /** What is shown in the cell instead of the value. */
  cell?: (row: R) => ReactNode;
  /** The same as `cell` in words, for a file with the rows. Without it, the file has the value. */
  text?: (row: R) => string;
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

export interface TableLook {
  layout?: "table" | "cards";
  density?: "normal" | "compact";
  /** What the table is called, above it. */
  caption?: Text;
  /** The head stays while the rows are scrolled. The table then has a height of its own. */
  stickyHead?: boolean;
  /** The first column stays while the others are scrolled sideways. */
  stickyColumn?: boolean;
}

/** The rows the user chooses, for what is done with several at once. */
export interface Picks {
  keys: ReadonlySet<string>;
  /** What names a row among the chosen ones. A row without a name of its own cannot be chosen. */
  keyOf(row: Row): string | null;
  onPick(rows: readonly Row[], on: boolean): void;
  /** Something is being done with them. */
  busy: boolean;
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
  picks?: Picks;
  /** More about a row, below it, when the user folds it out. */
  details?: (row: Row) => ReactNode;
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
export function nameOf(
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

/** From so many columns, a table takes the room there is beside the page too. */
const MANY_COLUMNS = 6;

/** From so many, it takes more of the room than what stands beside it, such as a form. */
const SOME_COLUMNS = 4;

/** The class of what holds a table with many columns: the page is then wider, also before its rows. */
export function wideFor(columns: readonly unknown[], layout?: string): string {
  if (layout === "cards" || columns.length < SOME_COLUMNS) return "";
  return columns.length >= MANY_COLUMNS ? " vui-many-columns" : " vui-some-columns";
}

/** Whether an action takes something away. */
const isDanger = (action: ReactNode) =>
  isValidElement<{ emphasis?: string }>(action) && action.props.emphasis === "danger";

/** The actions of a row, one by one, also when they are inside a fragment. */
function actionsIn(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? actionsIn(child.props.children)
      : [child],
  );
}

/** How many actions a row could have. One that the screen leaves out for this row is `null`. */
function placesIn(children: ReactNode): number {
  let count = 0;
  Children.forEach(children, (child) => {
    const inside = isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment;
    count += inside ? placesIn(child.props.children) : 1;
  });
  return count;
}

/**
 * What can be done with a row. The first ones have a button each, and the rest are in a menu that
 * is named after the row. In a list with such a menu, what takes something away is always in it: the
 * same action is at the same place in every row, whatever else can be done with them. In a table that
 * is wider than its room, all of them are in it: the buttons would hide the columns.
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
  const places = placesIn(children);
  const crowded = useContext(Crowded) && places > 1;
  const menus = crowded || places > ROW_BUTTONS;
  const buttons = actions
    .filter((action, index) => isShown(parts[index]!) && !(menus && isDanger(action)))
    .slice(0, crowded ? 0 : ROW_BUTTONS);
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
        <OneThing>{actions.map(slot)}</OneThing>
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
      return formatValue(value, under(meta?.fields, name), ui);
    });
    return { label: named.length ? named.join(" · ") : label, row };
  });
  const follows = view.followsFilters ?? sameParams(view.params, params);
  return { lines, meta, label, found, follows };
}

// --- What is before the first column --------------------------------------------------------------

/** Chooses every row that is shown, and says with a line when only some of them are chosen. */
function PickAll({ picks, rows }: { picks: Picks; rows: readonly Row[] }) {
  const { words } = useUi();
  const box = useRef<HTMLInputElement>(null);
  const can = rows.filter((row) => picks.keyOf(row) !== null);
  const chosen = can.filter((row) => picks.keys.has(picks.keyOf(row)!)).length;
  const some = chosen > 0 && chosen < can.length;
  useEffect(() => {
    if (box.current) box.current.indeterminate = some;
  }, [some]);
  return (
    <label className="vui-pick">
      <input
        ref={box}
        type="checkbox"
        aria-disabled={picks.busy || undefined}
        disabled={can.length === 0}
        checked={can.length > 0 && chosen === can.length}
        onChange={() => !picks.busy && picks.onPick(can, chosen < can.length)}
      />
      <span className="vui-hidden">{words.chooseShown}</span>
    </label>
  );
}

// --- The room a table has --------------------------------------------------------------------------

/** Whether the table is wider than the room it has with all its buttons. */
const Crowded = createContext(false);

/** What must be left for the other columns, in pixels, beside the ones that stay in place. */
const LEFT_TO_SCROLL = 240;

interface Room {
  /** The table is wider than its frame. */
  wide: boolean;
  /** How wide it is, for the scroll bar. */
  width: number;
  /** Which columns stay in place: the name and the actions, only the actions, or none. */
  stays: "all" | "end" | "none";
  /** How much of each side they take. */
  start: number;
  end: number;
  /** Whether there is more of the table to the left, and to the right. */
  before: boolean;
  after: boolean;
  crowded: boolean;
}

const ALL_FITS: Room = {
  wide: false,
  width: 0,
  stays: "all",
  start: 0,
  end: 0,
  before: false,
  after: false,
  crowded: false,
};

/**
 * The frame that a wide table moves sideways in. It shows at its edges that there is more, and its
 * scroll bar is in sight however many rows there are. What stays in place never takes the room
 * from the other columns: each of them can be scrolled into sight.
 */
function Frame(props: {
  /** The first column stays. */
  named: boolean;
  /** The head stays: the frame has a height, and a scroll bar, of its own. */
  tall: boolean;
  labelledBy?: string;
  children: ReactNode;
}) {
  const { named, tall, children } = props;
  const narrow = useNarrow();
  const frame = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  /** How wide the table was with all its buttons, when there was no room for them. */
  const needs = useRef(0);
  const [room, setRoom] = useState(ALL_FITS);

  const measure = useCallback(() => {
    const box = frame.current;
    if (!box?.clientWidth) return;
    const { clientWidth: has, scrollWidth: width, scrollLeft: at } = box;
    const wide = width > has + 1;
    const heads = Array.from(box.querySelector("thead")?.querySelectorAll<HTMLElement>("th") ?? []);
    const lead = heads.find((head) => head.matches(".vui-lead"))?.offsetWidth ?? 0;
    const first = heads.find((head) => !head.matches(".vui-lead"))?.offsetWidth ?? 0;
    const end = heads.find((head) => head.matches(".vui-row-end"))?.offsetWidth ?? 0;
    const name = named ? lead + first : 0;
    const stays =
      has - name - end >= LEFT_TO_SCROLL ? "all" : has - end >= LEFT_TO_SCROLL ? "end" : "none";
    // A button that the user is at, or a dialog of it, is not moved into the menu meanwhile.
    const active = document.activeElement?.closest(".vui-row-actions");
    const held = active != null && box.contains(active);
    setRoom((now) => {
      let { crowded } = now;
      if (!held && !crowded && wide) {
        crowded = true;
        needs.current = width;
      } else if (!held && crowded && has >= needs.current) crowded = false;
      const next: Room = {
        wide,
        width,
        stays,
        start: stays === "all" ? name : 0,
        end: stays === "none" ? 0 : end,
        before: wide && at > 1,
        after: wide && at + has < width - 1,
        crowded,
      };
      const same = (Object.keys(next) as (keyof Room)[]).every((key) => next[key] === now[key]);
      return same ? now : next;
    });
  }, [named]);
  // After every change of the rows, before it is seen.
  useLayoutEffect(measure);
  useEffect(() => {
    const box = frame.current;
    const table = box?.querySelector("table");
    if (!box || !table || typeof ResizeObserver !== "function") return;
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    watch.observe(table);
    return () => watch.disconnect();
  }, [measure]);

  // As cards nothing is beside anything, and every button has room.
  const wide = room.wide && !narrow;
  const crowded = room.crowded && !narrow;
  const hasBar = wide && !tall;
  const follow = (from: HTMLElement | null, to: HTMLElement | null) => {
    if (from && to && Math.abs(from.scrollLeft - to.scrollLeft) > 1)
      to.scrollLeft = from.scrollLeft;
  };
  // A scroll bar that comes back starts where the table is.
  useLayoutEffect(() => {
    if (hasBar) follow(frame.current, bar.current);
  }, [hasBar]);
  const shared = {
    className: tall ? "vui-scroll vui-stick-head" : "vui-scroll",
    "data-stays": wide ? room.stays : undefined,
    "data-crowded": crowded || undefined,
    "data-bar": hasBar || undefined,
    onScroll: () => {
      follow(frame.current, bar.current);
      measure();
    },
  };
  return (
    <Crowded.Provider value={crowded}>
      <div className="vui-scroll-frame">
        {tall ? (
          <section
            {...shared}
            ref={frame}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: what can be scrolled can be reached by the keyboard.
            tabIndex={0}
            aria-labelledby={props.labelledBy}
          >
            {children}
          </section>
        ) : (
          <div {...shared} ref={frame as RefObject<HTMLDivElement | null>}>
            {children}
          </div>
        )}
        {wide && room.before && (
          <span className="vui-more-before" style={{ left: room.start }} aria-hidden="true" />
        )}
        {wide && room.after && (
          <span className="vui-more-after" style={{ right: room.end }} aria-hidden="true" />
        )}
        {/* The same place in the table as the frame, for the pointer. The keyboard has the frame. */}
        {hasBar && (
          <div
            ref={bar}
            className="vui-scroll-bar"
            aria-hidden="true"
            tabIndex={-1}
            onScroll={() => follow(bar.current, frame.current)}
          >
            <div style={{ width: room.width }} />
          </div>
        )}
      </div>
    </Crowded.Provider>
  );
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
  const { picks, details } = props;
  const leads = picks !== undefined || details !== undefined;
  const width = columns.length + (props.rowActions ? 1 : 0) + (leads ? 1 : 0);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const unfold = (key: string) =>
    setUnfolded((now) => {
      const next = new Set(now);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const many = columns.length >= MANY_COLUMNS;
  // What can be done with a row stays at its end, and with many columns its name does at the start:
  // the user sees which row it is when they press the button.
  const stays = props.stickyColumn ?? (many && props.rowActions !== undefined);
  const look = [
    "vui-table",
    `vui-${layout}`,
    `vui-${density}`,
    stays && "vui-stick-column",
    many && "vui-of-many",
    leads && "vui-has-lead",
    picks && details && "vui-wide-lead",
  ];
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
    const path = under(view?.fields, column.field) ?? column.field;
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
  const table = (
    <table
      {...PART.table}
      className={look.filter(Boolean).join(" ")}
      aria-busy={props.busy || undefined}
      aria-labelledby={named}
      aria-describedby={note}
    >
      {caption !== undefined && <caption id={`${id}-caption`}>{ui.t(caption)}</caption>}
      <thead {...PART.group}>
        <tr {...PART.row}>
          {leads && (
            <th {...PART.head} scope="col" className="vui-lead">
              {picks ? (
                <PickAll picks={picks} rows={props.rows} />
              ) : (
                <span className="vui-hidden">{ui.words.details}</span>
              )}
            </th>
          )}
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
            <th {...PART.head} scope="col" className="vui-row-end">
              <span className="vui-hidden">{ui.words.actions}</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody {...PART.group} ref={props.body}>
        {props.rows.map((row, index) => {
          const to = props.open?.(row);
          const name = nameOf(meta, row, columns, ui, groups);
          const key = keyOf(row, index);
          const pick = picks?.keyOf(row) ?? null;
          const isPicked = pick !== null && picks!.keys.has(pick);
          const more = details !== undefined && unfolded.has(key);
          const line = (
            <tr
              {...PART.row}
              data-chosen={isPicked || undefined}
              className={ui.leads(to) ? "vui-opens" : undefined}
              tabIndex={-1}
              onClick={ui.leads(to) ? (event) => follow(event, to) : undefined}
            >
              {leads && (
                <td {...PART.cell} className="vui-lead">
                  {picks && pick !== null && (
                    <label className="vui-pick">
                      <input
                        type="checkbox"
                        aria-disabled={picks.busy || undefined}
                        checked={isPicked}
                        onChange={() => !picks.busy && picks.onPick([row], !isPicked)}
                      />
                      <span className="vui-hidden">{inRow(ui.words.choose, name)}</span>
                    </label>
                  )}
                  {details && (
                    <button
                      type="button"
                      className={`${button("normal", true)} vui-icon-button vui-unfolds`}
                      aria-expanded={more}
                      aria-controls={more ? `${id}-${index}-more` : undefined}
                      aria-label={inRow(ui.words.details, name)}
                      onClick={() => unfold(key)}
                    >
                      <Drawing path="M9 5l7 7-7 7" />
                    </button>
                  )}
                </td>
              )}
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
                <td {...PART.cell} className="vui-row-actions vui-row-end">
                  <div className="vui-actions">
                    <RowActions name={name}>{props.rowActions(row)}</RowActions>
                  </div>
                </td>
              )}
            </tr>
          );
          // The line is at the same place when it is folded out: its button keeps the keyboard.
          return (
            <Fragment key={key}>
              {line}
              {more && (
                <tr {...PART.row} className="vui-fold" id={`${id}-${index}-more`}>
                  <td {...PART.cell} colSpan={width}>
                    {details(row)}
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
      {(totals.lines.length > 0 || found?.state === "waiting") && (
        <tfoot {...PART.group}>
          {found?.state === "waiting" && (
            <tr {...PART.row} aria-busy="true">
              <th {...PART.first} scope="row" colSpan={width}>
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
                  <th {...PART.first} key={key} scope="row" colSpan={leads ? 2 : undefined}>
                    {line.label}
                    {total !== null && <>: {total}</>}
                  </th>
                );
              })}
              {props.rowActions && <td {...PART.cell} className="vui-row-end" />}
            </tr>
          ))}
        </tfoot>
      )}
    </table>
  );
  return (
    <>
      {/* A wide table moves sideways inside its own frame, and the page stays where it is. */}
      <Frame named={stays} tall={props.stickyHead === true} labelledBy={named}>
        {table}
      </Frame>
      {found !== null && found.error !== null && (
        <Failure
          size="small"
          about={`${totals.label}:`}
          error={found.error}
          onRetry={found.retry}
        />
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

export interface ViewRowsProps extends Omit<TableProps, "rows" | "busy" | "body"> {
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
    // What is folded out below a row is a row of the table, and not one of the view.
    const lines = Array.from((body.current?.childNodes ?? []) as Iterable<HTMLElement>);
    const all = lines.filter((line) => line.className !== "vui-fold");
    all[start]?.focus({ preventScroll: true });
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
      {rows.error !== null && <Failure error={rows.error} onRetry={rows.retry} />}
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
          onRetry={() => {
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
