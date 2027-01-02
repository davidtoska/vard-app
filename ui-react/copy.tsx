// What the user takes with them: a text on the clipboard, and a file.
import { useEffect, useRef, useState } from "react";
import { button, Icon, useBase } from "./base.tsx";
import type { Text } from "./core.ts";

/** Gives the user a file that the page has made. */
export function saveFile(name: string, type: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export interface CopyButtonProps {
  /** What is copied, or a function that gives it when the button is pressed. */
  text: string | (() => string);
  /** Without it, "Copy". */
  label?: Text;
  size?: "small" | "normal";
  disabled?: boolean;
}

/** How long the button says that it went well. */
const SAID_MS = 2500;

/**
 * Copies a text. The browser can say no to that, such as on a page without https: the text is then
 * shown, marked, for the user to copy.
 */
export function CopyButton({ text, label, size = "normal", disabled }: CopyButtonProps) {
  const { t, words } = useBase();
  const [state, setState] = useState<{ copied: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = useRef<HTMLInputElement>(null);
  const there = useRef(true);
  useEffect(() => {
    there.current = true;
    return () => {
      there.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const failed = state !== null && !state.copied;
  useEffect(() => {
    if (!failed) return;
    shown.current?.focus();
    shown.current?.select?.();
  }, [failed]);
  const copy = async () => {
    const wanted = typeof text === "function" ? text() : text;
    if (timer.current) clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(wanted);
      if (!there.current) return;
      setState({ copied: true, text: wanted });
      timer.current = setTimeout(() => setState(null), SAID_MS);
    } catch {
      if (there.current) setState({ copied: false, text: wanted });
    }
  };
  const name = label === undefined ? words.copy : t(label);
  return (
    <span className="vui-copy">
      <button
        type="button"
        className={button("normal", size === "small", name)}
        disabled={disabled}
        onClick={() => void copy()}
      >
        {state?.copied && <Icon name="check" />}
        {name}
      </button>
      <span className="vui-muted" role="status">
        {state?.copied ? words.copied : ""}
      </span>
      {failed && (
        <span className="vui-copy-failed">
          <span className="vui-field-error" role="alert">
            {words.notCopied}
          </span>
          <input ref={shown} type="text" readOnly aria-label={name} value={state.text} />
        </span>
      )}
    </span>
  );
}
