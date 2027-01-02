// The inputs themselves, without their labels. A generated form and a field for a form written by
// hand are made of the same ones, so that a number is read, and a choice is made, in one way.
import {
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import { Dot } from "./badges.tsx";
import { button, useBase } from "./base.tsx";
import { AS_TYPED, type Choice, type Choices } from "./combobox.tsx";
import { isUnread, numberState, numberText, UNREAD } from "./core.ts";
import { focusField } from "./frame.tsx";

/** What an input is given besides its value: its id, its name and what describes it. */
export type Shared = Pick<
  ComponentProps<"input">,
  "id" | "disabled" | "aria-describedby" | "aria-labelledby" | "aria-invalid" | "aria-required"
> & { readOnly?: boolean };

// --- Text ---------------------------------------------------------------------------------------

/** Makes a field as tall as its text. A field in a folded form has no height to read. */
function fit(element: HTMLTextAreaElement | null) {
  if (!element || typeof element.scrollHeight !== "number") return;
  element.style.height = "auto";
  if (element.scrollHeight === 0) return;
  const edges = element.offsetHeight - element.clientHeight;
  element.style.height = `${element.scrollHeight + edges}px`;
}

/** A text of several lines. The field is as tall as its text, up to what the look allows. */
export function LongText(props: ComponentProps<"textarea">) {
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => fit(area.current), [props.value]);
  // A field that gets another width, or that is shown again, has other lines. The height is the
  // user's to change.
  useEffect(() => {
    if (!area.current || typeof ResizeObserver !== "function") return;
    let width = area.current.offsetWidth;
    const watch = new ResizeObserver(() => {
      const now = area.current?.offsetWidth ?? width;
      if (now !== width) fit(area.current);
      width = now;
    });
    watch.observe(area.current);
    return () => watch.disconnect();
  }, []);
  return <textarea ref={area} rows={3} {...props} />;
}

// --- Numbers ------------------------------------------------------------------------------------

/**
 * A number is text in the field: only digits are sent, and no digit is lost on the way. It has the
 * decimal sign of the language, in the field as everywhere else.
 */
export function NumberInput(props: {
  shared: Shared;
  whole?: boolean;
  state: unknown;
  onState(state: unknown): void;
}) {
  const { language } = useBase();
  return (
    <input
      {...props.shared}
      {...AS_TYPED}
      type="text"
      inputMode={props.whole ? "numeric" : "decimal"}
      value={numberText(props.state, language)}
      onChange={(event) => props.onState(numberState(event.target.value, language))}
    />
  );
}

// --- Times --------------------------------------------------------------------------------------

/**
 * A time in a field of the browser. The browser says "" both for an empty
 * field and for one that is filled in halfway, and only tells them apart in `validity`. What is
 * halfway is `UNREAD`, so that it is never taken for a field that the user emptied.
 */
export function ClockInput({
  state,
  onState,
  ...props
}: ComponentProps<"input"> & { state: unknown; onState(state: unknown): void }) {
  const input = useRef<HTMLInputElement>(null);
  const read = (element: HTMLInputElement) => (element.validity?.badInput ? UNREAD : element.value);
  // From empty to halfway the browser tells nobody. It is read when the user leaves the field, and
  // when Enter is about to send the form.
  const look = (element: HTMLInputElement) => {
    const now = read(element);
    if (isUnread(now) !== isUnread(state)) onState(now);
  };
  // To React a field that is halfway is empty already, so what is in it is taken away here.
  useEffect(() => {
    const element = input.current;
    if (state === "" && element?.validity?.badInput) element.value = "";
  }, [state]);
  return (
    <input
      {...props}
      {...AS_TYPED}
      ref={input}
      value={typeof state === "string" ? state : ""}
      onChange={(e) => onState(read(e.target))}
      onBlur={(e) => look(e.currentTarget)}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && look(e.currentTarget)}
    />
  );
}

/**
 * A field that can be emptied with a button, for what the browser may have no other way to empty.
 * The frame around the field is there also when the button is not, so that the field is the same
 * one before and after, and keeps the keyboard.
 */
export function Clearable(props: {
  id: string;
  labelledBy?: string;
  /** There is something to take away. */
  filled: boolean;
  onClear(): void;
  children: ReactNode;
}) {
  const { words } = useBase();
  const { id } = props;
  return (
    <span className="vui-clearable">
      {props.children}
      {props.filled && (
        <button
          type="button"
          id={`${id}-clear`}
          className={button("normal", true)}
          aria-labelledby={`${id}-clear ${props.labelledBy ?? `${id}-label`}`}
          onClick={() => {
            props.onClear();
            focusField(id);
          }}
        >
          {words.clear}
        </button>
      )}
    </span>
  );
}

// --- Files --------------------------------------------------------------------------------------

/**
 * Where the user chooses a file: the field of the browser under a button of ours. The words of the
 * browser are in its own language, and it looks like no other field. It is still the one that is
 * pressed, that has the keyboard, and that a file is dropped on.
 */
export function FileChooser({
  ref,
  ...props
}: Omit<ComponentProps<"input">, "type"> & { ref: RefObject<HTMLInputElement | null> }) {
  const { words } = useBase();
  return (
    <span className="vui-choose-file">
      <input {...props} ref={ref} type="file" />
      <span className={button()} aria-hidden="true">
        {props.multiple ? words.chooseFiles : words.chooseFile}
      </span>
    </span>
  );
}

// --- Choices ------------------------------------------------------------------------------------

/** One choice among a few, in the list of the browser. */
export function SelectInput(props: {
  shared: Shared;
  found: Pick<Choices, "loading" | "error" | "unknown">;
  choices: readonly Choice[];
  /** The value that is chosen, or "". */
  value: string;
  onValue(value: string): void;
  canBeEmpty: boolean;
}) {
  const { shared, found, choices, value, canBeEmpty } = props;
  const { words } = useBase();
  const unknown = found.unknown ?? (found.loading ? "…" : words.notAvailable);
  const known = choices.some((choice) => choice.value === value);
  // An empty list of choices is only shown when there are none.
  const unread = choices.length === 0 && (found.loading || found.error !== null);
  const { readOnly, ...rest } = shared;
  // A list of the browser cannot be read only. What is chosen is then a text to read.
  if (readOnly) {
    const chosen = choices.find((choice) => choice.value === value)?.label;
    return (
      <input
        {...rest}
        type="text"
        readOnly
        value={chosen ?? (value === "" ? words.none : unknown)}
      />
    );
  }
  return (
    <select
      {...(rest as ComponentProps<"select">)}
      disabled={rest.disabled || unread}
      aria-busy={found.loading || undefined}
      value={value}
      onChange={(e) => props.onValue(e.target.value)}
    >
      {canBeEmpty ? (
        <option value="">{words.none}</option>
      ) : (
        // Nothing is chosen yet. "Nothing" is not among the choices.
        value === "" && <option value="" disabled hidden />
      )}
      {/* A value that is not among the choices stays what it is until the user chooses. */}
      {value !== "" && !known && <option value={value}>{unknown}</option>}
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  );
}

/** A box to tick that is read only: the browser has none, so a press on it does nothing. */
const held = (readOnly: boolean | undefined) =>
  readOnly
    ? {
        "aria-readonly": true,
        onClick: (event: MouseEvent) => event.preventDefault(),
      }
    : {};

/** On or off. */
export function TickInput(props: {
  shared: Shared;
  /** As a switch, for what is so from now on. */
  asSwitch?: boolean;
  checked: boolean;
  onChecked(checked: boolean): void;
}) {
  const { readOnly, ...rest } = props.shared;
  return (
    <input
      {...rest}
      {...held(readOnly)}
      type="checkbox"
      {...(props.asSwitch
        ? { className: "vui-switch", role: "switch", "aria-checked": props.checked }
        : {})}
      checked={props.checked}
      onChange={(e) => !readOnly && props.onChecked(e.target.checked)}
    />
  );
}

/** What is beside a box to tick. */
function ChoiceText({ choice, id }: { choice: Choice & { help?: string }; id?: string }) {
  return (
    <>
      <Dot color={choice.color} />
      <span>
        {choice.label}
        {choice.help && (
          <span id={id} className="vui-muted vui-choice-help">
            {choice.help}
          </span>
        )}
      </span>
    </>
  );
}

/** Several among a few: a box for each. */
export function CheckList(props: {
  id: string;
  choices: readonly (Choice & { help?: string; disabled?: boolean })[];
  value: readonly unknown[];
  onToggle(value: string, on: boolean): void;
  disabled?: boolean;
  readOnly?: boolean;
}) {
  const { id, value } = props;
  return props.choices.map((choice, index) => (
    <label key={choice.value} className="vui-check">
      <input
        {...held(props.readOnly)}
        type="checkbox"
        disabled={props.disabled || choice.disabled}
        aria-describedby={choice.help ? `${id}-choice-${index}` : undefined}
        checked={value.includes(choice.value)}
        onChange={(e) => !props.readOnly && props.onToggle(choice.value, e.target.checked)}
      />
      <ChoiceText choice={choice} id={`${id}-choice-${index}`} />
    </label>
  ));
}

/** One among a few: all of them are seen. The arrow keys of the browser move between them. */
export function RadioList(props: {
  id: string;
  choices: readonly (Choice & { help?: string; disabled?: boolean })[];
  value: string;
  onValue(value: string): void;
  className: string;
  disabled?: boolean;
  readOnly?: boolean;
  /** Something is wrong, or is said, about the whole group: each of them is described by it. */
  describedBy?: string;
}) {
  const { id, value } = props;
  return props.choices.map((choice, index) => (
    <label key={choice.value} className={props.className}>
      <input
        type="radio"
        name={`${id}-one`}
        value={choice.value}
        // The keyboard can be at the one that is chosen, and the others cannot be.
        disabled={props.disabled || choice.disabled || (props.readOnly && value !== choice.value)}
        aria-describedby={choice.help ? `${id}-choice-${index}` : undefined}
        checked={value === choice.value}
        onChange={() => !props.readOnly && props.onValue(choice.value)}
      />
      <ChoiceText choice={choice} id={`${id}-choice-${index}`} />
    </label>
  ));
}
