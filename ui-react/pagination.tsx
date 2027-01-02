// Pages, for a list that the app itself divides.
import { useId } from "react";
import { button, useBase } from "./base.tsx";
import { fill, type Text } from "./core.ts";

export interface PaginationProps {
  /** What is divided, for a screen reader. Without it, "Pages". */
  label?: Text;
  /** The page that is shown. The first one is 1. */
  page: number;
  onPage(page: number): void;
  /** How many rows there are in all. */
  total: number;
  pageSize: number;
  /** How many rows a page can have, when the user may choose. */
  sizes?: readonly number[];
  onPageSize?(size: number): void;
}

/**
 * The pages to show a button for: the first, the last, and the ones around the one that is shown.
 * `null` is a gap. It is always as many, so that the buttons stay where they are.
 */
export function pagesAround(page: number, last: number): (number | null)[] {
  const all = (from: number, to: number) =>
    Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  if (last <= 7) return all(1, last);
  if (page <= 4) return [...all(1, 5), null, last];
  if (page >= last - 3) return [1, null, ...all(last - 4, last)];
  return [1, null, ...all(page - 1, page + 1), null, last];
}

/**
 * The way between the pages of a list that the app has divided. A list of a view has no pages: it
 * reads on with "Show more", since the service cannot jump to page seven.
 */
export function Pagination(props: PaginationProps) {
  const { total, pageSize, onPage, sizes, onPageSize } = props;
  const { words, t, language } = useBase();
  const id = useId();
  const last = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, props.page), last);
  const number = (n: number) => new Intl.NumberFormat(language).format(n);
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const step = (to: number, label: string) => {
    const ends = to < 1 || to > last;
    return (
      <button
        type="button"
        className={button("normal", true)}
        // A button that is disabled loses the keyboard.
        aria-disabled={ends || undefined}
        onClick={() => !ends && onPage(to)}
      >
        {label}
      </button>
    );
  };
  return (
    <div className="vui-pages">
      <span className="vui-muted" role="status">
        {fill(words.rowsFrom, {
          from: number(from),
          to: number(Math.min(total, page * pageSize)),
          total: number(total),
        })}
      </span>
      <nav aria-label={props.label === undefined ? words.pages : t(props.label)}>
        {step(page - 1, words.before)}
        {/* biome-ignore lint/a11y/noRedundantRoles: a list without marks is not read as one by every browser. */}
        <ul role="list">
          {pagesAround(page, last).map((one, index) => (
            <li key={one ?? `gap ${index}`}>
              {one === null ? (
                <span aria-hidden="true">…</span>
              ) : (
                <button
                  type="button"
                  className={button(one === page ? "primary" : "normal", true)}
                  aria-label={fill(words.pageN, { n: number(one) })}
                  aria-current={one === page ? "page" : undefined}
                  onClick={() => one !== page && onPage(one)}
                >
                  {number(one)}
                </button>
              )}
            </li>
          ))}
        </ul>
        {step(page + 1, words.next)}
      </nav>
      {sizes && onPageSize && (
        <span className="vui-page-size">
          <label htmlFor={id}>{words.perPage}</label>
          <select
            id={id}
            value={pageSize}
            onChange={(event) => onPageSize(Number(event.target.value))}
          >
            {[...new Set([...sizes, pageSize])]
              .sort((a, b) => a - b)
              .map((size) => (
                <option key={size} value={size}>
                  {number(size)}
                </option>
              ))}
          </select>
        </span>
      )}
    </div>
  );
}
