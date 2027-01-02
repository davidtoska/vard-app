// The filters of a list: the fields, and what is set, each with a way to take it away.
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { button, Icon, useBase } from "./base.tsx";
import type { Text } from "./core.ts";
import { focusField } from "./frame.tsx";
import { Drawer } from "./overlay.tsx";
import { Tags } from "./tags.tsx";

/** The same width as the look has for a narrow screen. */
const NARROW = "(max-width: 640px)";

function useNarrow(): boolean {
  const query = () =>
    typeof window.matchMedia === "function" ? window.matchMedia(NARROW) : undefined;
  return useSyncExternalStore(
    (listener) => {
      const asked = query();
      asked?.addEventListener("change", listener);
      return () => asked?.removeEventListener("change", listener);
    },
    () => query()?.matches ?? false,
    () => false,
  );
}

/** A filter that is set. */
export interface SetFilter {
  key: string;
  label: Text;
  /** What it is set to, as the user reads it. Without it, the label says it all. */
  value?: Text;
  onRemove(): void;
}

export interface FilterBarProps {
  /** The ones that are set, in the order of the fields. */
  set: readonly SetFilter[];
  /** Takes all of them away. Without it, each is removed in turn. */
  onClear?(): void;
  /** One of the fields has something in it that cannot be used, so the list is not shown. */
  wrong?: boolean;
  /** The fields. */
  children: ReactNode;
}

/**
 * The fields that say which rows a list has, and below them what is set. On a narrow screen the
 * fields are in a drawer, and what is set is still in sight.
 */
export function FilterBar({ set, onClear, wrong, children }: FilterBarProps) {
  const { words, t } = useBase();
  const id = useId();
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // A window that is made wider has the fields in the page again.
  useEffect(() => {
    if (!narrow) setOpen(false);
  }, [narrow]);
  // Nothing is set any more: what was pressed is gone, and the keyboard goes to the fields.
  const toFields = () => (narrow ? opener.current?.focus() : focusField(`${id}-fields`));
  const label = set.length > 0 ? `${words.filters} (${set.length})` : words.filters;
  const fields = (
    <div id={`${id}-fields`} className="vui-filters">
      {children}
    </div>
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own.
    <div className="vui-filter-bar" role="group" aria-label={words.filters}>
      {narrow ? (
        <>
          <button
            type="button"
            ref={opener}
            className={button()}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <Icon name="filter" />
            {label}
          </button>
          <Drawer
            open={open}
            onClose={() => setOpen(false)}
            title={words.filters}
            actions={
              <button type="button" className={button("primary")} onClick={() => setOpen(false)}>
                {words.showRows}
              </button>
            }
          >
            {fields}
          </Drawer>
        </>
      ) : (
        fields
      )}
      {/* The error is at the field, and nobody sees that one in a drawer that is closed. */}
      {wrong && narrow && !open && (
        <p className="vui-field-error" role="alert">
          {words.filterWrong}
        </p>
      )}
      {set.length > 0 && (
        <div className="vui-set-filters">
          <span id={`${id}-set`} className="vui-hidden">
            {words.filtersSet}
          </span>
          <Tags
            list={list}
            labelledBy={`${id}-set`}
            tags={set.map((one) => ({
              label: one.value === undefined ? t(one.label) : `${t(one.label)}: ${t(one.value)}`,
            }))}
            onRemove={(index) => set[index]?.onRemove()}
            toField={toFields}
            stays
          />
          {onClear && set.length > 1 && (
            <button
              type="button"
              className={button("normal", true)}
              onClick={() => {
                onClear();
                toFields();
              }}
            >
              {words.clearAll}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
