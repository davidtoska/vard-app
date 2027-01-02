// Goes to a screen, or does something, by writing a little of what it is called.
import {
  type KeyboardEvent,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon, InFront, useBase } from "./base.tsx";
import { address, type Go, matchesSearch, type Text } from "./core.ts";
import type { IconName } from "./icons.ts";
import { noDialog } from "./layers.ts";
import { Dialog } from "./overlay.tsx";

interface AnyEntry {
  label: Text;
  icon?: IconName;
  /** What it belongs to. It is shown beside the label, and can be searched for. */
  note?: Text;
}

/** One line: a way to a screen, or something that is done. */
export type PaletteEntry =
  (AnyEntry & { to: Go; onSelect?: undefined }) | (AnyEntry & { onSelect(): void; to?: undefined });

export interface CommandPaletteProps {
  open: boolean;
  /** The user has pressed Ctrl+K, or Cmd+K on a Mac. */
  onOpen(): void;
  onClose(): void;
  /** In the order they are shown. */
  entries: readonly PaletteEntry[];
}

const isMac = () => /Mac|iPhone|iPad/.test(window.navigator?.platform ?? "");

/** The keys as they are written, and as a screen reader is told. */
export const paletteKeys = () =>
  isMac() ? { shown: "⌘K", aria: "Meta+K" } : { shown: "Ctrl+K", aria: "Control+K" };

/** Whether the keys are the ones that open it. On a Mac, Ctrl+K belongs to the field that is written in. */
function opens(event: globalThis.KeyboardEvent): boolean {
  const mac = isMac();
  return (
    event.key.toLowerCase() === "k" &&
    event.ctrlKey === !mac &&
    event.metaKey === mac &&
    !event.altKey &&
    !event.shiftKey &&
    !event.isComposing
  );
}

/**
 * A field to write in and the lines that match, over the page. `App` has it for the screens of the
 * menu that the caller can use, and for what the application adds. It searches in no data.
 */
export function CommandPalette({ open, onOpen, onClose, entries }: CommandPaletteProps) {
  const { words } = useBase();
  const behind = useContext(InFront);
  const latest = useRef({ open, onOpen, onClose, behind });
  latest.current = { open, onOpen, onClose, behind };
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || !opens(event)) return;
      const now = latest.current;
      // Over another dialog it would hide what the user must answer first.
      if (now.behind || (!now.open && !noDialog())) return;
      event.preventDefault();
      if (event.repeat) return;
      if (now.open) now.onClose();
      else now.onOpen();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Dialog open={open} onClose={onClose} title={words.goTo}>
      <Lines entries={entries} onClose={onClose} />
    </Dialog>
  );
}

function Lines({ entries, onClose }: Pick<CommandPaletteProps, "entries" | "onClose">) {
  const { t, words } = useBase();
  const id = useId();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const noteOf = (entry: PaletteEntry) => (entry.note === undefined ? "" : t(entry.note));
  const found = entries.filter((entry) =>
    matchesSearch(`${t(entry.label)} ${noteOf(entry)}`, text),
  );
  const current = Math.min(at, found.length - 1);
  useLayoutEffect(() => {
    const line = list.current?.querySelectorAll<HTMLElement>('[role="option"]')[current];
    line?.scrollIntoView?.({ block: "nearest" });
  }, [current]);
  const choose = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    // It is closed first: what comes then has the keyboard.
    onClose();
    if (entry.to) window.location.hash = address(entry.to);
    else entry.onSelect();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const last = found.length - 1;
    const to =
      event.key === "ArrowDown"
        ? current >= last
          ? 0
          : current + 1
        : event.key === "ArrowUp"
          ? current <= 0
            ? last
            : current - 1
          : null;
    if (to !== null) {
      event.preventDefault();
      setAt(Math.max(0, to));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(found[current]);
    }
  };
  return (
    <div className="vui-palette">
      <input
        type="text"
        role="combobox"
        aria-label={words.goToSearch}
        aria-expanded={found.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={found.length > 0 ? `${id}-${current}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={words.goToSearch}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setAt(0);
        }}
        onKeyDown={onKey}
      />
      <p className={found.length > 0 ? "vui-hidden" : "vui-muted"} role="status">
        {found.length > 0 ? "" : words.noMatch}
      </p>
      <div ref={list} id={`${id}-list`} role="listbox" aria-label={words.goTo} tabIndex={-1}>
        {found.map((entry, index) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are heard by the field, which keeps the keyboard.
          <div
            key={`${index} ${t(entry.label)}`}
            id={`${id}-${index}`}
            role="option"
            tabIndex={-1}
            aria-selected={index === current}
            className="vui-palette-line"
            // The field keeps the keyboard.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(entry)}
          >
            <Icon name={entry.icon} />
            <span>{t(entry.label)}</span>
            {entry.note !== undefined && <span className="vui-muted">{noteOf(entry)}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
