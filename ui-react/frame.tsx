// What is around every field, in a generated form and in one written by hand: its label, its help,
// what it says of its value, and its errors, tied together for a screen reader.
import type { FocusEvent, KeyboardEvent, ReactNode } from "react";
import { useBase } from "./base.tsx";
import { fill } from "./core.ts";

/** How what is inside a frame is named and described. */
export interface FieldNames {
  id: string;
  /** The id of the label. */
  labelledBy: string;
  describedBy?: string;
  invalid: boolean;
}

export interface FrameProps {
  id: string;
  label: string;
  help?: string;
  errors?: readonly string[];
  /** What the user should know about the value, such as that someone else has changed it. */
  note?: string;
  /** How much of its limit a text has used. */
  counted?: { n: number; total: number } | null;
  /** A value is needed. It is marked for the eye here, and `aria-required` says it on the input. */
  needed?: boolean;
  /** It is several inputs: the label is then the name of the group, and of no one of them. */
  several?: boolean;
  /** The label stands beside the input, and is put there by what is inside. */
  beside?: boolean;
  /** The label is only for a screen reader. */
  labelHidden?: boolean;
  /** The errors come while the user types, and are read out when they do. */
  announce?: boolean;
  /** The user has left the whole field, or is about to send it with Enter. */
  onLeave?(): void;
  children(names: FieldNames): ReactNode;
}

export function FieldFrame(props: FrameProps) {
  const { id, label, help, errors = [], note, counted, announce, onLeave } = props;
  const { words } = useBase();
  const described = [
    help ? `${id}-help` : "",
    counted ? `${id}-count` : "",
    note ? `${id}-note` : "",
    errors.length ? `${id}-error` : "",
  ].filter(Boolean);
  const look = props.labelHidden ? "vui-hidden" : undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only hears when the user is done with what is inside it.
    <div
      className={props.needed ? "vui-field vui-needed" : "vui-field"}
      onBlur={
        onLeave &&
        ((event: FocusEvent) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLeave();
        })
      }
      onKeyDown={onLeave && ((event: KeyboardEvent) => event.key === "Enter" && onLeave())}
    >
      {props.beside ? null : props.several ? (
        <span id={`${id}-label`} className={look ?? "vui-label"}>
          {label}
        </span>
      ) : (
        <label id={`${id}-label`} htmlFor={id} className={look}>
          {label}
        </label>
      )}
      {props.children({
        id,
        labelledBy: `${id}-label`,
        describedBy: described.join(" ") || undefined,
        invalid: errors.length > 0,
      })}
      {help && (
        <span id={`${id}-help`} className="vui-muted">
          {help}
        </span>
      )}
      {counted && (
        <span id={`${id}-count`} className="vui-muted vui-count">
          {fill(words.typed, { n: counted.n, total: counted.total })}
        </span>
      )}
      {note && (
        <span id={`${id}-note`} className="vui-note" role="status">
          {note}
        </span>
      )}
      {errors.length > 0 && (
        <span id={`${id}-error`} className="vui-field-error" role={announce ? "alert" : undefined}>
          {errors.map((message, index) => (
            <span key={`${index} ${message}`}>{message}</span>
          ))}
        </span>
      )}
    </div>
  );
}

const WRITTEN = "input, select, textarea";

/**
 * Moves the keyboard to a field, or to the first input of a field that is several. What is wrong
 * with it is below it, and comes into sight too.
 */
export function focusField(id: string): void {
  const element = document.getElementById(id);
  const inside = Array.from(element?.querySelectorAll<HTMLElement>(WRITTEN) ?? []);
  const target = element?.matches(`${WRITTEN}, button`)
    ? element
    : // Among choices of which one is chosen, the keyboard is at that one.
      (inside.find(
        (one) => (one as HTMLInputElement).type === "radio" && (one as HTMLInputElement).checked,
      ) ??
      inside[0] ??
      element?.querySelector<HTMLElement>("button"));
  target?.focus();
  const error = document.getElementById(`${id}-error`);
  if (!target || !error) return;
  error.scrollIntoView?.({ block: "nearest" });
  // Where there is no room for both, it is the field that is seen.
  target.scrollIntoView?.({ block: "nearest" });
}
