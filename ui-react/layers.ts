// What opens above the page: where it is, how it closes, and where the keyboard goes then. Every
// dialog, menu, list of choices and tooltip uses this, so that they know of each other: when
// several are open, one key or one click closes one of them, the one on top.
import { type RefObject, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { confirmKey } from "./core.ts";

/** What asked for a layer to close: Escape, or a press on something outside it. */
export type Closing = "escape" | "outside";

/** One thing that is open above the page. */
export interface Layer {
  /** The <UiBase> it is in. What is said to the user is shown in its top dialog. */
  home: unknown;
  /** Nothing outside it can be used while it is open. */
  modal: boolean;
  /** It only says something, such as a tooltip: a press elsewhere is for what is below it. */
  passive?: boolean;
  element(): HTMLElement | null;
  /** What opened it, such as the button of a menu. A press there is not one outside. */
  anchor(): HTMLElement | null;
  close(how: Closing): void;
}

/** What is open, the top one last. */
let layers: readonly Layer[] = [];
const listeners = new Set<() => void>();

/** The last press of the pointer: where it was, and whether it has closed a layer already. */
let press: { target: unknown; closed: boolean } | null = null;

const top = () => layers[layers.length - 1];

/** Escape closes the layer on top. A component that has used the key itself has prevented it. */
function onKey(event: globalThis.KeyboardEvent) {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
  event.preventDefault();
  // A key that is held down closes one layer, and not all of them.
  if (!event.repeat) top()?.close("escape");
}

function onPress(event: Event) {
  const target = event.target as Node | null;
  press = { target, closed: false };
  const layer = layers.findLast((one) => !one.passive);
  // A modal layer hears of the click itself, when it is over.
  if (!layer || layer.modal) return;
  if (layer.element()?.contains(target) || layer.anchor()?.contains(target)) return;
  press.closed = true;
  layer.close("outside");
}

function change(next: readonly Layer[]) {
  if (layers.length === 0 && next.length > 0) {
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress, true);
  }
  if (layers.length > 0 && next.length === 0) {
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("pointerdown", onPress, true);
    press = null;
  }
  layers = next;
  for (const listener of [...listeners]) listener();
}

/** Puts a layer on top of the others. What is returned takes it away. */
export function addLayer(layer: Layer): () => void {
  change([...layers, layer]);
  return () => change(layers.filter((one) => one !== layer));
}

/** Closes the layer on top, for a browser that asks in another way than with the key Escape. */
export const closeTop = () => top()?.close("escape");

/**
 * Whether a click on what is behind a dialog was meant for it. It was not when the same press has
 * closed something else, or when it began inside the dialog, such as to mark a text.
 */
export function pressedBehind(dialog: unknown): boolean {
  const last = press;
  press = null;
  return last === null || (!last.closed && last.target === dialog);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The dialog on top of one <UiBase>, which is the only place where anything can be pressed. */
export function useTopDialog(home: unknown): Layer | null {
  const find = () => layers.findLast((layer) => layer.modal && layer.home === home) ?? null;
  return useSyncExternalStore(subscribe, find, () => null);
}

/** Whether a layer is the top one of the dialogs: only that one keeps the keyboard. */
export const isTopDialog = (layer: Layer) => layers.findLast((one) => one.modal) === layer;

/** Whether nothing that must be answered is open. */
export const noDialog = () => !layers.some((one) => one.modal);

/** A layer that is there as long as `open` is true, and that is not a dialog. */
export function useLayer(
  open: boolean,
  element: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null>,
  close: (how: Closing) => void,
  passive = false,
): void {
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => {
    if (!open) return;
    return addLayer({
      home: null,
      modal: false,
      passive,
      element: () => element.current,
      anchor: () => anchor.current,
      close: (how) => latest.current(how),
    });
  }, [open, element, anchor, passive]);
}

// --- The keyboard -------------------------------------------------------------------------------

const CAN_HAVE_IT = "a, button, input, select, textarea, summary, [tabindex]";

/** What Tab stops at inside an element, in its order. */
export function stops(element: HTMLElement | null, selector = CAN_HAVE_IT): HTMLElement[] {
  return Array.from(element?.querySelectorAll<HTMLElement>(selector) ?? []).filter(
    (one) =>
      !one.hasAttribute("disabled") &&
      one.getAttribute("tabindex") !== "-1" &&
      // What is not shown takes no room.
      (typeof one.getClientRects !== "function" || one.getClientRects().length > 0),
  );
}

/** Keeps Tab inside an element: after the last stop comes the first one. */
export function keepInside(
  element: HTMLElement | null,
  event: { key: string; shiftKey: boolean; preventDefault(): void },
): void {
  if (event.key !== "Tab") return;
  const all = stops(element);
  const active = document.activeElement as HTMLElement;
  let at = all.indexOf(active);
  if (at < 0 && element !== active && element?.contains(active)) {
    // It is at something that Tab does not stop at, such as a heading or a list of what is wrong.
    // The browser goes on from there, unless there is nothing more that way.
    const every = Array.from(element.querySelectorAll(CAN_HAVE_IT));
    const here = every.indexOf(active);
    const before = all.filter((one) => every.indexOf(one) < here).length;
    if (event.shiftKey ? before > 0 : before < all.length) return;
    at = event.shiftKey ? 0 : all.length - 1;
  }
  const to = confirmKey("Tab", event.shiftKey, at, all.length);
  if (typeof to !== "number") return;
  event.preventDefault();
  all[to]?.focus();
}

/**
 * Remembers where the keyboard is. What is returned says, before something closes, whether the
 * keyboard is in it, and then gives it back. When the user has gone on to something else, the
 * keyboard stays there.
 */
export function rememberKeyboard(
  anchor: HTMLElement | null = null,
): (closing: HTMLElement | null) => () => void {
  const active = document.activeElement;
  // Not every browser gives the keyboard to a button that is clicked.
  const before = active instanceof HTMLElement && active !== document.body ? active : anchor;
  return (closing) => {
    const now = document.activeElement;
    const mine = now === null || now === document.body || closing?.contains(now) === true;
    return () => {
      if (!mine || !before) return;
      before.focus();
      if (document.activeElement === before) return;
      // It is gone, such as a button in a row that was removed: the screen has it then.
      document.querySelector<HTMLElement>(".vui-main")?.focus({ preventScroll: true });
    };
  };
}

// --- The place ----------------------------------------------------------------------------------

/** How a layer stands to what it belongs to. */
export interface Placing {
  /** Which edges are in line. */
  align?: "start" | "end" | "center";
  /** As wide as what it belongs to. */
  sameWidth?: boolean;
  /** The height it takes when there is so much room. Without it, its own height. */
  most?: number;
  /** Above, when there is room. Otherwise it is below when there is room. */
  above?: boolean;
}

/** The room between a layer and what it belongs to, and the least to the edge of the window. */
const GAP = 4;
const EDGE = 8;

/** Where a layer is in the window: on the side with room, and never outside an edge. */
export function placeOf(
  anchor: { left: number; right: number; top: number; bottom: number },
  size: { width: number; height: number },
  window: { width: number; height: number },
  { align = "start", sameWidth, most, above }: Placing = {},
): { left: number; top: number | null; bottom: number | null; maxHeight: number } {
  const room = { above: anchor.top, below: window.height - anchor.bottom };
  const need = (most ?? size.height) + (most === undefined ? GAP + EDGE : 0);
  const over = above
    ? room.above >= need || room.above > room.below
    : room.below < need && room.above > room.below;
  const width = sameWidth ? anchor.right - anchor.left : size.width;
  const wanted =
    align === "start"
      ? anchor.left
      : align === "end"
        ? anchor.right - width
        : (anchor.left + anchor.right - width) / 2;
  const last = Math.max(EDGE, window.width - width - EDGE);
  return {
    left: sameWidth ? anchor.left : Math.min(Math.max(EDGE, wanted), last),
    top: over ? null : anchor.bottom + GAP,
    bottom: over ? window.height - anchor.top + GAP : null,
    maxHeight: Math.max(
      96,
      Math.min(most ?? Number.POSITIVE_INFINITY, (over ? room.above : room.below) - GAP - EDGE),
    ),
  };
}

/**
 * Keeps an open layer at what it belongs to, also when something around it scrolls. It is shown
 * above everything else, and is not cut off by a table that is wider than its frame.
 */
export function usePlaced(
  open: boolean,
  layer: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null>,
  placing: Placing = {},
): void {
  const { align, sameWidth, most, above } = placing;
  useLayoutEffect(() => {
    const element = layer.current;
    const at = anchor.current;
    if (!open || !element || !at || typeof at.getBoundingClientRect !== "function") return;
    const place = () => {
      const box = at.getBoundingClientRect();
      const { style } = element;
      if (sameWidth) style.width = `${box.width}px`;
      // Its own height is only known without a limit. What was scrolled to in it is kept.
      const { scrollTop } = element;
      if (most === undefined) style.maxHeight = "none";
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      // The width without the scroll bar of the page.
      const width = document.documentElement.clientWidth || window.innerWidth;
      const found = placeOf(
        box,
        size,
        { width, height: window.innerHeight },
        { align, sameWidth, most, above },
      );
      style.left = `${found.left}px`;
      style.top = found.top === null ? "auto" : `${found.top}px`;
      style.bottom = found.bottom === null ? "auto" : `${found.bottom}px`;
      style.maxHeight = `${found.maxHeight}px`;
      if (element.scrollTop !== scrollTop) element.scrollTop = scrollTop;
    };
    if (typeof element.showPopover === "function") element.showPopover();
    place();
    // What is scrolled inside the layer itself moves nothing.
    const moved = (event: Event) => {
      if (!element.contains(event.target as Node)) place();
    };
    window.addEventListener("scroll", moved, true);
    window.addEventListener("resize", place);
    const sized = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    sized?.observe(element);
    return () => {
      window.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", place);
      sized?.disconnect();
    };
  }, [open, layer, anchor, align, sameWidth, most, above]);
}
