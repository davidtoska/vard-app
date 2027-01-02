// A short text about something, shown while the pointer or the keyboard is at it.
import { cloneElement, type ReactElement, useEffect, useId, useRef, useState } from "react";
import { useBase } from "./base.tsx";
import type { Text } from "./core.ts";
import { useLayer, usePlaced } from "./layers.ts";

/** How long the pointer rests before the text is shown, and how long it may be away from it. */
const REST_MS = 400;
const AWAY_MS = 150;

export interface TooltipProps {
  /** Without a text there is nothing to show. */
  text: Text | undefined;
  /** One element that the keyboard can be at, such as a `Button`. */
  children: ReactElement<{ "aria-describedby"?: string }>;
  /** The text is the name of the element, which a screen reader has already. */
  named?: boolean;
}

/**
 * A text about what is inside it: on hover, and when the keyboard comes to it. Escape closes it,
 * and the pointer can be moved onto it. A screen reader always gets it, as a description.
 *
 * Who points with a finger never sees it, so it is not the place for what the user must know.
 */
export function Tooltip({ text, children, named }: TooltipProps) {
  const { t } = useBase();
  const id = useId();
  const [open, setOpen] = useState(false);
  const around = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = (show: boolean, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(show), ms);
  };
  const now = (show: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(show);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const empty = text === undefined;
  useLayer(open && !empty, tip, around, () => now(false), true);
  usePlaced(open && !empty, tip, around, { align: "center", above: true });
  const described = [children.props["aria-describedby"], named || empty ? undefined : id];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only hears what is done with what is inside it.
    <span
      ref={around}
      className="vui-has-tooltip"
      onPointerEnter={(event) => event.pointerType !== "touch" && later(true, REST_MS)}
      onPointerLeave={() => later(false, AWAY_MS)}
      // Who presses a button knows what it is.
      onPointerDown={() => now(false)}
      onFocus={(event) => event.target.matches(":focus-visible") && now(true)}
      onBlur={() => now(false)}
    >
      {cloneElement(children, {
        "aria-describedby": described.filter(Boolean).join(" ") || undefined,
      })}
      {!empty && (
        <span
          ref={tip}
          id={id}
          role="tooltip"
          className={open ? "vui-tooltip" : "vui-tooltip vui-hidden"}
          popover={open ? "manual" : undefined}
          aria-hidden={named || undefined}
        >
          {t(text)}
        </span>
      )}
    </span>
  );
}
