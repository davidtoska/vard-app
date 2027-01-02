// Things that are inside each other, such as the units of an organisation or a plan of accounts.
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { Drawing, Icon, useBase } from "./base.tsx";
import type { Text } from "./core.ts";
import type { IconName } from "./icons.ts";

export interface TreeItem {
  key: string;
  label: Text;
  icon?: IconName;
  /** What is said beside the label, such as how many there are. */
  note?: Text;
  /** What is inside it. `null` is something that has not been read yet: see `onOpen`. */
  children?: readonly TreeItem[] | null;
}

export interface TreeViewProps {
  label: Text;
  items: readonly TreeItem[];
  /** The key of the one that is chosen. */
  value?: string | null;
  onChange?(key: string): void;
  /** The ones that are open at first. What holds the chosen one is open too. */
  open?: readonly string[];
  /** One has been opened. When its `children` are `null`, this is when to read them. */
  onOpen?(key: string): void;
}

/** One line that can be seen. */
export interface TreeLine {
  item: TreeItem;
  level: number;
  /** Its place among the ones beside it, from 1, and how many they are. */
  place: number;
  count: number;
  /** The index of the line it is inside, or -1. */
  parent: number;
  /** `null` when there is nothing in it to open. */
  open: boolean | null;
}

/** The lines that can be seen, from the top: what is inside something closed is not there. */
export function treeLines(items: readonly TreeItem[], open: ReadonlySet<string>): TreeLine[] {
  const lines: TreeLine[] = [];
  const add = (inside: readonly TreeItem[], level: number, parent: number) => {
    inside.forEach((item, index) => {
      const can = item.children === null || (item.children?.length ?? 0) > 0;
      const isOpen = can ? open.has(item.key) : null;
      const at = lines.length;
      const place = index + 1;
      lines.push({ item, level, place, count: inside.length, parent, open: isOpen });
      if (isOpen && item.children) add(item.children, level + 1, at);
    });
  };
  add(items, 1, -1);
  return lines;
}

/** What a key does at the line `at`: goes to another one, or opens and closes some. */
export type TreeMove = { to: number } | { open: string[] } | { close: string } | null;

/** The keys of a tree, as in the pattern of WAI-ARIA. A letter leads to the next line with it. */
export function treeKey(
  key: string,
  at: number,
  lines: readonly TreeLine[],
  labels: readonly string[],
): TreeMove {
  const line = lines[at];
  if (!line) return null;
  if (key === "ArrowDown") return { to: Math.min(at + 1, lines.length - 1) };
  if (key === "ArrowUp") return { to: Math.max(at - 1, 0) };
  if (key === "Home") return { to: 0 };
  if (key === "End") return { to: lines.length - 1 };
  if (key === "ArrowRight") {
    if (line.open === false) return { open: [line.item.key] };
    return line.open && lines[at + 1]?.parent === at ? { to: at + 1 } : null;
  }
  if (key === "ArrowLeft") {
    if (line.open) return { close: line.item.key };
    return line.parent >= 0 ? { to: line.parent } : null;
  }
  if (key === "*") {
    const beside = lines.filter((one) => one.parent === line.parent && one.open === false);
    return { open: beside.map((one) => one.item.key) };
  }
  if ([...key].length !== 1 || key === " ") return null;
  const letter = key.toLowerCase();
  for (let step = 1; step <= lines.length; step++) {
    const to = (at + step) % lines.length;
    if (labels[to]!.trim().toLowerCase().startsWith(letter)) return { to };
  }
  return null;
}

/** The keys of what an item is inside, from the outermost. */
function around(items: readonly TreeItem[], key: string): string[] | null {
  for (const item of items) {
    if (item.key === key) return [];
    const inside = item.children ? around(item.children, key) : null;
    if (inside) return [item.key, ...inside];
  }
  return null;
}

/**
 * A tree: one stop for Tab, and the arrows move in it. Right opens and goes in, Left closes and
 * goes out, and Enter or Space chooses.
 */
export function TreeView(props: TreeViewProps) {
  const { label, items, value = null, onChange, onOpen } = props;
  const { t, words } = useBase();
  const id = useId();
  const tree = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set([...(props.open ?? []), ...(value ? (around(items, value) ?? []) : [])]),
  );
  const [stop, setStop] = useState<string | null>(null);
  const lines = treeLines(items, open);
  const has = (key: string | null) => lines.findIndex((line) => line.item.key === key);
  // Tab comes to where the user was, and otherwise to the chosen one.
  const tab = Math.max(0, has(stop) >= 0 ? has(stop) : has(value));
  const focus = (index: number) => {
    const line = lines[index];
    if (!line) return;
    setStop(line.item.key);
    tree.current?.querySelectorAll<HTMLElement>('[role="treeitem"]')[index]?.focus();
  };
  const unfold = (keys: readonly string[]) => {
    setOpen((now) => new Set([...now, ...keys]));
    for (const key of keys) onOpen?.(key);
  };
  const fold = (key: string, index: number) => {
    // What is in it is gone: the keyboard is never left there.
    const inside =
      tab > index &&
      lines.slice(index + 1, tab + 1).every((one) => one.level > lines[index]!.level);
    if (inside) focus(index);
    setOpen((now) => new Set([...now].filter((one) => one !== key)));
  };
  const choose = (line: TreeLine, index: number) => {
    setStop(line.item.key);
    if (onChange) onChange(line.item.key);
    // With nothing to choose, a press opens and closes.
    else if (line.open) fold(line.item.key, index);
    else if (line.open === false) unfold([line.item.key]);
  };
  const onKey = (event: KeyboardEvent, line: TreeLine, index: number) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(line, index);
      return;
    }
    const labels = lines.map((one) => t(one.item.label));
    const move = treeKey(event.key, index, lines, labels);
    if (move === null) return;
    event.preventDefault();
    if ("to" in move) focus(move.to);
    else if ("close" in move) fold(move.close, index);
    else unfold(move.open);
  };
  return (
    <div ref={tree} className="vui-tree" role="tree" aria-label={t(label)}>
      {lines.map((line, index) => {
        const { item } = line;
        const waits = line.open === true && item.children === null;
        return (
          <div
            key={item.key}
            role="treeitem"
            tabIndex={index === tab ? 0 : -1}
            aria-level={line.level}
            aria-posinset={line.place}
            aria-setsize={line.count}
            aria-expanded={line.open ?? undefined}
            aria-selected={onChange ? item.key === value : undefined}
            aria-busy={waits || undefined}
            aria-labelledby={`${id}-${index}`}
            className="vui-tree-line"
            style={{ paddingInlineStart: `${(line.level - 1) * 1.25 + 0.25}rem` }}
            onFocus={() => setStop(item.key)}
            onKeyDown={(event) => onKey(event, line, index)}
            onClick={() => choose(line, index)}
          >
            {/* For the pointer. The keyboard has the arrows, and a screen reader says the state. */}
            <span
              className="vui-tree-fold"
              data-open={line.open ?? undefined}
              aria-hidden="true"
              onClick={(event) => {
                if (line.open === null) return;
                event.stopPropagation();
                if (line.open) fold(item.key, index);
                else unfold([item.key]);
              }}
            >
              {line.open !== null && <Drawing path="M9 5l7 7-7 7" />}
            </span>
            <Icon name={item.icon} />
            <span id={`${id}-${index}`}>
              {t(item.label)}
              {item.note !== undefined && <span className="vui-muted"> {t(item.note)}</span>}
              {waits && <span className="vui-muted"> {words.waiting}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
