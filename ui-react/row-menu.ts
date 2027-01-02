// The actions of a row that there is no room for. Each one is still in its row, with what was
// typed in it, its question and its error. Only its button is in the menu of the row.
import { createContext, useContext, useId, useLayoutEffect, useRef } from "react";
import type { Go } from "./core.ts";
import type { MenuItem } from "./overlay.tsx";

/** What an action says to the menu of its row. */
export interface RowItem {
  label: string;
  icon?: string;
  danger?: boolean;
  /** It cannot be used, and why when that is known. */
  disabled?: boolean | string;
  /** Its command runs. */
  busy?: boolean;
  onSelect?(): void;
  to?: Go;
}

export interface InMenu {
  /** Where the action is among the actions of the row. */
  index: number;
  put(id: string, entry: { index: number; busy: boolean; item: MenuItem } | null): void;
  /** Moves the keyboard to the button of the menu. */
  focus(): void;
}

export const InRowMenu = createContext<InMenu | null>(null);

/**
 * Puts an action in the menu of its row, when that is where it belongs. Without a menu, the answer
 * is `null`, and the action shows its own button. With `null` there is nothing to put there.
 */
export function useRowMenu(item: RowItem | null): InMenu | null {
  const menu = useContext(InRowMenu);
  const id = useId();
  const latest = useRef(item);
  latest.current = item;
  const said = JSON.stringify(item);
  const put = menu?.put;
  const index = menu?.index ?? 0;
  useLayoutEffect(() => {
    const now = latest.current;
    if (!put || !now) return;
    const { label, icon, danger, disabled, busy = false, to } = now;
    const shown = {
      label,
      icon: icon as MenuItem["icon"],
      emphasis: danger ? ("danger" as const) : undefined,
      disabled: disabled || undefined,
    };
    put(id, {
      index,
      busy,
      item: to ? { ...shown, to } : { ...shown, onSelect: () => latest.current?.onSelect?.() },
    });
    return () => put(id, null);
  }, [put, index, id, said]);
  return menu;
}
