// A list with what is chosen in it beside it.
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { button, Icon, useBase } from "./base.tsx";
import type { Text } from "./core.ts";
import { useNarrow } from "./narrow.ts";

export interface SplitViewProps {
  /** What the list is called, and what is beside it. */
  listLabel: Text;
  detailLabel: Text;
  list: ReactNode;
  /** What is chosen, or `null` when nothing is. */
  detail: ReactNode | null;
  /** The user wants the list again, on a narrow screen. Nothing is chosen any more. */
  onBack(): void;
  /** What is said where the detail will be, when nothing is chosen. */
  empty?: Text;
}

/**
 * A list and its detail beside each other. On a narrow screen they are two steps: the list, and
 * then the detail with a way back. The list stays as it was meanwhile.
 */
export function SplitView(props: SplitViewProps) {
  const { listLabel, detailLabel, list, detail, onBack, empty } = props;
  const { t, words } = useBase();
  const narrow = useNarrow();
  const chosen = detail !== null && detail !== undefined && detail !== false;
  const beside = useRef<HTMLElement>(null);
  const listed = useRef<HTMLElement>(null);
  // Where the keyboard was in the list, for when the user comes back to it.
  const from = useRef<HTMLElement | null>(null);
  const before = useRef(chosen);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = chosen;
    if (!narrow || was === chosen) return;
    if (chosen) beside.current?.focus();
    else {
      const back = from.current;
      if (back && listed.current?.contains(back)) back.focus();
      else listed.current?.focus();
    }
  }, [chosen, narrow]);
  return (
    <div className="vui-split">
      <section
        ref={listed}
        className="vui-split-list"
        aria-label={t(listLabel)}
        tabIndex={-1}
        hidden={narrow && chosen}
        onFocus={(event) => {
          if (event.target !== event.currentTarget) from.current = event.target as HTMLElement;
        }}
      >
        {list}
      </section>
      <section
        ref={beside}
        className="vui-split-detail"
        aria-label={t(detailLabel)}
        tabIndex={-1}
        hidden={narrow && !chosen}
      >
        {narrow && chosen && (
          <button type="button" className={`${button("normal", true)} vui-back`} onClick={onBack}>
            <Icon name="back" />
            {words.backToList}
          </button>
        )}
        {chosen ? (
          detail
        ) : (
          <p className="vui-empty">{empty === undefined ? words.chooseInList : t(empty)}</p>
        )}
      </section>
    </div>
  );
}
