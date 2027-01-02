// A bar for each group of a view, with its name and its number: a table that can be seen at a
// glance. Everyone has the same numbers, and the bars are only drawn beside them.
import { useEffect, useId, useRef } from "react";
import { button, useBase } from "./base.tsx";
import { Skeleton } from "./basic.tsx";
import { type Rows, useRows, useUi } from "./context.tsx";
import { at, type FieldMeta, fill, type Row, type Text, type ViewMeta } from "./core.ts";
import { Failure } from "./inputs.tsx";
import { metaOf, useLabel, useView, Value, Waiting } from "./values.tsx";

interface AnyChart {
  /** What the numbers are of. It is the name of the table too. */
  caption: Text;
  /** The path of what each bar is called. */
  name: string;
  /** The path of its number. */
  value: string;
  nameLabel?: Text;
  valueLabel?: Text;
  empty?: Text;
}

/** Bars over the rows of a view, such as one that is grouped. */
export interface ViewChartProps extends AnyChart {
  view: string;
  params?: Record<string, unknown>;
}

/** Bars over numbers that the page has. */
export interface RowsChartProps extends AnyChart {
  view?: undefined;
  /** `null` while they are on their way. */
  rows: readonly object[] | null;
  /** What the number is, such as `{ type: "decimal", scale: 2 }`. */
  type: FieldMeta | string;
}

export type BarChartProps = ViewChartProps | RowsChartProps;

/** Where a bar starts, and how long it is, in per cent of the room. */
export interface Bar {
  start: number;
  length: number;
}

/**
 * The bars of some values, all on one scale that has zero in it. A decimal is made a number here,
 * and only here: for a length it is near enough, and what is read is the text of the service. A
 * value that is missing, or that is no number, has no bar.
 */
export function barsOf(values: readonly unknown[]): (Bar | null)[] {
  const numbers = values.map((value) => {
    const text = typeof value === "string" && value.trim() !== "";
    const number = typeof value === "number" || text ? Number(value) : Number.NaN;
    return Number.isFinite(number) ? number : null;
  });
  const known = numbers.filter((number) => number !== null);
  const low = Math.min(0, ...known);
  const span = Math.max(0, ...known) - low;
  return numbers.map((number) => {
    if (number === null) return null;
    if (span === 0) return { start: 0, length: 0 };
    const share = (n: number) => ((n - low) / span) * 100;
    const start = share(Math.min(0, number));
    return { start, length: share(Math.max(0, number)) - start };
  });
}

/** One series as bars, each with its name and its number as text. */
export function BarChart(props: BarChartProps) {
  return props.view === undefined ? <OwnBars {...props} /> : <ViewBars {...props} />;
}

function ViewBars({ view, params = {}, ...chart }: ViewChartProps) {
  const { rights } = useUi();
  const meta = useView(view);
  const closed = rights.has("views", view) !== "yes";
  const found = useRows(view, { params }, closed);
  // What the caller cannot use is not shown, as with a list.
  return closed ? null : <Bars {...chart} meta={meta} found={found} />;
}

function OwnBars({ rows, type, view: _, ...chart }: RowsChartProps) {
  const found: Pick<Rows, "state" | "rows" | "error" | "hasMore"> & Partial<Rows> = {
    state: rows === null ? "waiting" : rows.length > 0 ? "rows" : "empty",
    rows: (rows ?? []) as Row[],
    error: null,
    hasMore: false,
  };
  const meta = metaOf({ [chart.name]: "string", [chart.value]: type });
  return <Bars {...chart} meta={meta} found={found} />;
}

function Bars(
  props: AnyChart & {
    meta: ViewMeta | undefined;
    found: Pick<Rows, "state" | "rows" | "error" | "hasMore"> & Partial<Rows>;
  },
) {
  const { meta, found, name, value } = props;
  const { t, words, language } = useBase();
  const label = useLabel();
  const id = useId();
  const bars = barsOf(found.rows.map((row) => at(row, value)));
  const busy = found.state === "waiting" || found.asking || undefined;
  // After "Show more" the keyboard, and a screen reader, go on at the first of the new bars. The
  // button may be gone by then.
  const body = useRef<HTMLTableSectionElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const from = useRef<number | null>(null);
  const count = found.rows.length;
  useEffect(() => {
    const start = from.current;
    if (start === null || count <= start) return;
    from.current = null;
    const lines = body.current?.querySelectorAll<HTMLElement>("tr") ?? [];
    lines[start]?.focus({ preventScroll: true });
  }, [count]);
  const more = () => {
    if (found.loadingMore || found.asking) return;
    from.current = count;
    found.more?.();
  };
  return (
    <div className="vui-list vui-chart" aria-busy={busy}>
      {busy && <Waiting quiet />}
      {found.state === "waiting" && <Skeleton quiet />}
      {found.error !== null && <Failure error={found.error} onRetry={found.retry} />}
      {found.state === "empty" && (
        <p className="vui-empty">{props.empty === undefined ? words.noRows : t(props.empty)}</p>
      )}
      {found.state === "rows" && (
        <table aria-labelledby={id}>
          <caption id={id}>{t(props.caption)}</caption>
          <thead>
            <tr>
              <th scope="col">{label({ field: name, label: props.nameLabel })}</th>
              <th scope="col" className="vui-number">
                {label({ field: value, label: props.valueLabel })}
              </th>
            </tr>
          </thead>
          <tbody ref={body}>
            {found.rows.map((row, index) => {
              const bar = bars[index];
              return (
                <tr key={index} tabIndex={-1}>
                  <th scope="row">
                    {at(row, name) === null ? (
                      <span className="vui-none">{words.notSet}</span>
                    ) : (
                      <Value meta={meta} row={row} path={name} />
                    )}
                    <span className="vui-chart-room" aria-hidden="true">
                      {bar && (
                        <span
                          data-below={
                            bar.length > 0 && Number(at(row, value)) < 0 ? true : undefined
                          }
                          style={{
                            insetInlineStart: `${bar.start}%`,
                            inlineSize: `${bar.length}%`,
                          }}
                        />
                      )}
                    </span>
                  </th>
                  <td className="vui-number">
                    <Value meta={meta} row={row} path={value} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {found.moreError != null && (
        <Failure
          error={found.moreError}
          onRetry={() => {
            moreButton.current?.focus();
            more();
          }}
        />
      )}
      {/* The bars are as long as the longest one of these, so it is said when there are more. */}
      {found.hasMore && (
        <div className="vui-paging">
          <span className="vui-muted" aria-live="polite">
            {fill(words.showing, {
              n: new Intl.NumberFormat(language).format(found.rows.length),
            })}
          </span>
          <button
            type="button"
            ref={moreButton}
            className={button()}
            aria-disabled={found.loadingMore || found.asking || undefined}
            aria-busy={found.loadingMore || undefined}
            onClick={more}
          >
            {words.more}
          </button>
        </div>
      )}
    </div>
  );
}
