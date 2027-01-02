// The table for a screen that an app writes itself: over a view or over rows of the page's own,
// with what the user can do with many rows, and how they want to see them.
import {
  type ReactNode,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { button, useBase } from "./base.tsx";
import { IconButton } from "./basic.tsx";
import { type Rows, useRows, useUi } from "./context.tsx";
import { saveFile } from "./copy.tsx";
import {
  at,
  fill,
  type Go,
  groupFields,
  nextSort,
  optionLabel,
  type Row,
  rowKey,
  type Sort,
  type Text,
  viewField,
} from "./core.ts";
import { csvCell, csvFile, csvValue } from "./csv.ts";
import { type BulkAction, ManyBar } from "./many.tsx";
import { Popover } from "./overlay.tsx";
import { type Column, nameOf, type TableLook, type Totals, ViewRows, wideFor } from "./table.tsx";
import { metaOf, useLabel, useView } from "./values.tsx";

/** How the user wants to see a table. */
export interface TableChoice {
  /** The names of the columns, in their order. A column that is not here is where it was. */
  order?: readonly string[];
  /** The ones that are not shown. */
  hidden?: readonly string[];
  density?: "normal" | "compact";
}

interface AnyDataTable<R extends object> extends TableLook {
  columns: readonly Column<R>[];
  empty?: Text;
  /** The way a row leads. */
  open?: (row: R) => Go;
  rowActions?: (row: R) => ReactNode;
  /** More about a row, which the user folds out below it. */
  details?: (row: R) => ReactNode;
  /** The user can choose rows. What is chosen is told by `onSelect`. */
  selectable?: boolean;
  /** The keys of the rows that are chosen: their `id`, or what `rowKey` gives. */
  selected?: readonly string[];
  onSelect?(keys: string[]): void;
  /** What can be done with the rows that are chosen. With it, the table is `selectable`. */
  bulk?: readonly BulkAction<R>[];
  /** The user can hide columns, put them in another order, and choose how close the rows are. */
  adjustable?: boolean;
  /** How the user wants it, for an app that keeps it. Without it, the table keeps it itself. */
  choice?: TableChoice;
  onChoice?(choice: TableChoice): void;
  /** A button that saves the rows that are shown as a CSV file with this name, such as "tasks". */
  csv?: string;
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
  /**
   * With it, the heads of the columns in `sortable` are buttons. The page puts the rows in order:
   * `nextSort` gives the order after the one there is.
   */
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

// --- The columns --------------------------------------------------------------------------------

/** A name for each column: its field, with a number when several show the same one. */
function namesOf(columns: readonly Column[]): string[] {
  const used = new Map<string, number>();
  return columns.map(({ field }) => {
    const n = (used.get(field) ?? 0) + 1;
    used.set(field, n);
    return n === 1 ? field : `${field} ${n}`;
  });
}

interface Named {
  name: string;
  column: Column;
}

/** The columns as the user wants them. One the app has added since then is where the app has it. */
export function inOrder(columns: readonly Column[], choice: TableChoice): Named[] {
  const names = namesOf(columns);
  const all = names.map((name, index) => ({ name, column: columns[index]! }));
  const order = (choice.order ?? []).filter((name) => names.includes(name));
  if (order.length === 0) return all;
  const found = order.map((name) => all.find((one) => one.name === name)!);
  all.forEach((one, index) => {
    if (order.includes(one.name)) return;
    const before = all[index - 1];
    found.splice(before ? found.indexOf(before) + 1 : 0, 0, one);
  });
  return found;
}

/** Which columns are shown, in which order, and how close the rows are. */
function Adjust(props: {
  all: readonly Named[];
  choice: TableChoice;
  density: "normal" | "compact";
  onChoice(choice: TableChoice): void;
}) {
  const { all, choice, density, onChoice } = props;
  const { words } = useBase();
  const label = useLabel();
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [said, setSaid] = useState("");
  const moved = useRef<{ name: string; way: string } | null>(null);
  const hidden = new Set(choice.hidden);
  const shown = all.filter(({ name }) => !hidden.has(name)).length;
  const order = all.map(({ name }) => name).join(" ");
  // A line that is moved in the page loses the keyboard. Its button gets it back.
  useLayoutEffect(() => {
    const last = moved.current;
    moved.current = null;
    if (!last) return;
    const row = all.findIndex(({ name }) => name === last.name);
    list.current?.querySelectorAll<HTMLElement>(`[data-move="${last.way}"]`)[row]?.focus();
  }, [order]);
  const move = (index: number, by: 1 | -1) => {
    const names = all.map(({ name }) => name);
    const [name] = names.splice(index, 1);
    names.splice(index + by, 0, name!);
    moved.current = { name: name!, way: by < 0 ? "up" : "down" };
    setSaid(
      fill(words.placed, { name: label(all[index]!.column), n: index + by + 1, total: all.length }),
    );
    onChoice({ ...choice, order: names });
  };
  const show = (name: string, on: boolean) => {
    const next = all.flatMap((one) =>
      (one.name === name ? on : !hidden.has(one.name)) ? [] : [one.name],
    );
    onChoice({ ...choice, hidden: next });
  };
  return (
    <Popover label={words.columns} icon="list" size="small" align="end">
      <div className="vui-adjust">
        {/* biome-ignore lint/a11y/noRedundantRoles: a list without marks is not read as one by every browser. */}
        <ul ref={list} role="list" aria-label={words.columns}>
          {all.map(({ name, column }, index) => {
            const text = label(column);
            const only = !hidden.has(name) && shown === 1;
            const way = (by: 1 | -1, ends: boolean) => (
              <IconButton
                icon={by < 0 ? "up" : "down"}
                size="small"
                label={`${by < 0 ? words.moveUp : words.moveDown}: ${text}`}
                data-move={by < 0 ? "up" : "down"}
                disabled={ends ? (by < 0 ? words.isFirst : words.isLast) : false}
                onClick={() => move(index, by)}
              />
            );
            return (
              <li key={name}>
                <label className="vui-check">
                  <input
                    type="checkbox"
                    checked={!hidden.has(name)}
                    aria-disabled={only || undefined}
                    aria-describedby={only ? `${id}-only` : undefined}
                    onChange={(event) => !only && show(name, event.target.checked)}
                  />
                  <span>{text}</span>
                </label>
                {way(-1, index === 0)}
                {way(1, index === all.length - 1)}
              </li>
            );
          })}
        </ul>
        {shown === 1 && (
          <p id={`${id}-only`} className="vui-muted">
            {words.oneColumn}
          </p>
        )}
        <span className="vui-hidden" role="status">
          {said}
        </span>
        <span id={`${id}-density`} className="vui-label">
          {words.density}
        </span>
        <div className="vui-segments" role="radiogroup" aria-labelledby={`${id}-density`}>
          {(["normal", "compact"] as const).map((one) => (
            <label key={one} className="vui-segment">
              <input
                type="radio"
                name={`${id}-density-one`}
                checked={density === one}
                onChange={() => onChoice({ ...choice, density: one })}
              />
              <span>{one === "normal" ? words.roomy : words.compact}</span>
            </label>
          ))}
        </div>
        <button type="button" className={button("normal", true)} onClick={() => onChoice({})}>
          {words.asAtFirst}
        </button>
      </div>
    </Popover>
  );
}

// --- The table with its tools -------------------------------------------------------------------

type Given = Omit<Parameters<typeof ViewRows>[0], "rows" | "picks" | "details"> & {
  rows: Rows;
} & Pick<
    AnyDataTable<Row>,
    | "details"
    | "selectable"
    | "selected"
    | "onSelect"
    | "bulk"
    | "adjustable"
    | "choice"
    | "onChoice"
    | "csv"
  >;

const NONE: readonly string[] = [];

function WithTools(given: Given) {
  const { selectable, selected, onSelect, bulk, adjustable, choice: wanted, onChoice, csv } = given;
  const {
    selectable: _a,
    selected: _b,
    onSelect: _c,
    bulk: _d,
    adjustable: _e,
    choice: _f,
    onChoice: _g,
    csv: _h,
    ...table
  } = given;
  const ui = useUi();
  const id = useId();
  const label = useLabel();
  const { meta, rows } = table;
  const [ownChoice, setOwnChoice] = useState<TableChoice>({});
  const choice = adjustable ? (wanted ?? ownChoice) : {};
  const all = inOrder(table.columns, choice);
  const visible = all.filter(({ name }) => !choice.hidden?.includes(name));
  // What is remembered may hide every column there is by now. Then all are shown.
  const columns = (visible.length ? visible : all).map(({ column }) => column);
  const density = choice.density ?? table.density ?? "normal";

  const groups = groupFields(meta);
  const keyOf = useCallback(
    (row: Row): string | null => {
      if (table.keyOf) return table.keyOf(row);
      const id = at(row, "id");
      if (!groups) return typeof id === "string" || typeof id === "number" ? String(id) : null;
      return rowKey(row, 0, groups);
    },
    [table.keyOf, JSON.stringify(groups)],
  );
  const [ownKeys, setOwnKeys] = useState<readonly string[]>(NONE);
  const [busy, setBusy] = useState(false);
  const chooses = selectable || bulk !== undefined || onSelect !== undefined;
  const keys = selected ?? ownKeys;
  // Only what is shown can be chosen: a row that is gone, or is not read again yet, is not done
  // anything with.
  const chosen = chooses
    ? rows.rows.flatMap((row) => {
        const key = keyOf(row);
        if (key === null || !keys.includes(key)) return [];
        return [{ key, row, name: nameOf(meta, row, table.columns, ui, groups) || key }];
      })
    : [];
  const choose = useCallback(
    (next: string[]) => {
      if (selected === undefined) setOwnKeys(next);
      onSelect?.(next);
    },
    [selected === undefined, onSelect],
  );
  const picks = chooses
    ? {
        keys: new Set(chosen.map(({ key }) => key)),
        keyOf,
        busy,
        onPick: (picked: readonly Row[], on: boolean) => {
          const now = new Set(chosen.map(({ key }) => key));
          for (const row of picked) {
            const key = keyOf(row);
            if (key === null) continue;
            if (on) now.add(key);
            else now.delete(key);
          }
          // In the order of the rows, whichever was chosen first.
          choose(rows.rows.flatMap((row) => keyOf(row) ?? []).filter((key) => now.has(key)));
        },
      }
    : undefined;

  const save = () => {
    const cellOf = (row: Row, column: Column) => {
      if (column.text) return csvCell(column.text(row));
      const field = viewField(meta, column.field)?.field;
      const value = at(row, column.field);
      if (field?.choice_set && value !== undefined) {
        // The cells have read them already.
        const { data } = ui.reads.get<{ id: string; label: string }[]>(
          `options ${field.choice_set}`,
        );
        return csvCell(optionLabel(row, column.field, data, ui.words.notAvailable));
      }
      if (value === null && groups?.includes(column.field)) return csvCell(ui.words.notSet);
      return csvValue(value, field, ui);
    };
    const lines = [
      columns.map((column) => csvCell(label(column))),
      ...rows.rows.map((row) => columns.map((column) => cellOf(row, column))),
    ];
    saveFile(`${csv}.csv`, "text/csv;charset=utf-8", csvFile(lines, ui.language));
  };
  const number = new Intl.NumberFormat(ui.language).format(rows.rows.length);
  const some = rows.state === "rows";
  return (
    <>
      {some && (adjustable || csv !== undefined) && (
        <div className="vui-table-tools">
          {csv !== undefined && (
            <>
              <span id={`${id}-csv`} className="vui-muted">
                {fill(rows.hasMore ? ui.words.csvSome : ui.words.csvAll, { n: number })}
              </span>
              <button
                type="button"
                className={button("normal", true)}
                aria-describedby={`${id}-csv`}
                onClick={save}
              >
                {ui.words.csv}
              </button>
            </>
          )}
          {adjustable && (
            <Adjust
              all={all}
              choice={choice}
              density={density}
              onChoice={(next) => {
                if (wanted === undefined) setOwnChoice(next);
                onChoice?.(next);
              }}
            />
          )}
        </div>
      )}
      {some && chooses && (
        <ManyBar
          actions={bulk ?? []}
          chosen={chosen}
          shown={rows.rows.length}
          onChosen={choose}
          onBusy={setBusy}
        />
      )}
      <ViewRows {...table} columns={columns} density={density} picks={picks} />
    </>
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
    <div
      className={`vui-list${wideFor(table.columns, table.layout)}`}
      aria-busy={found.state === "waiting" || busy || undefined}
    >
      <WithTools {...table} meta={meta} keyOf={keyOf} rows={found} />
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
    <div
      className={`vui-list${wideFor(table.columns, table.layout)}`}
      aria-busy={rows.state === "waiting" || rows.asking || undefined}
    >
      <WithTools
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
