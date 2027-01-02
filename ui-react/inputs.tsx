// How each type of the service is filled in. See "Types" in chapter 3 of vard-ui/1.
import { type ComponentProps, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Dot } from "./badges.tsx";
import { button } from "./base.tsx";
import {
  AS_TYPED,
  type Choice,
  type Choices,
  Combobox,
  nothing,
  TYPED,
  useSearched,
} from "./combobox.tsx";
import { useOptions, useRowsToChoose, useTheirs, useUi } from "./context.tsx";
import {
  at,
  byShown,
  errorCode,
  errorText,
  type FieldMeta,
  fill,
  formatBytes,
  isNothing,
  isTags,
  labelFields,
  lengthOf,
  mostItems,
  needsValue,
  numberState,
  numberText,
  type Options,
  rowLabel,
  textShape,
  toState,
  UNREAD,
  type Uploaded,
  viewField,
} from "./core.ts";
import { Picking, Tagging } from "./tags.tsx";

export { button, type Emphasis, Icon } from "./base.tsx";
export type { Options } from "./core.ts";

/**
 * An error, where the request was made. It shows `detail`, and never the code or the status.
 * `small` is an error at a field.
 */
export function Failure(props: {
  error: unknown;
  retry?: () => void;
  small?: boolean;
  /** The label of a stored field on the screen, for an error that is about some of them. */
  label?: (field: string) => string | undefined;
  /** What could not be read, when the error alone does not say it. */
  about?: string;
}) {
  const ui = useUi();
  const code = errorCode(props.error);
  return (
    <div className={props.small ? "vui-field-error vui-failure" : "vui-error"} role="alert">
      <span>
        {props.about && `${props.about} `}
        {errorText(props.error, ui.words, props.label, ui.ownError)}
      </span>
      {code === "Unauthorized" && ui.onSignIn && (
        <button type="button" className={button("normal", true)} onClick={ui.onSignIn}>
          {ui.words.signIn}
        </button>
      )}
      {code !== "Unauthorized" && props.retry && (
        <button type="button" className={button("normal", true)} onClick={props.retry}>
          {ui.words.tryAgain}
        </button>
      )}
    </div>
  );
}

export interface InputProps {
  id: string;
  field: FieldMeta;
  /** What the input holds. See `toState` and `fromState`. */
  state: unknown;
  onChange(state: unknown): void;
  disabled?: boolean;
  options?: Options;
  /** Where a file is uploaded to: the command and its input. */
  upload?: { command: string; input: string };
  /** Says whether the input is busy with an upload. Nothing is sent before it is done. */
  onBusy?(busy: boolean): void;
  describedBy?: string;
  /** The id of the label, for an input that is several fields. */
  labelledBy?: string;
  invalid?: boolean;
  /**
   * How many lines a text is filled in on, when it is not up to its limit: always one, or one
   * unless the text that is stored has more.
   */
  lines?: "one" | "stored";
  /**
   * What was searched for and not chosen is taken away when the user leaves the field: for a
   * filter, which has no button to send it with. Elsewhere it stays, and is an error when the
   * form is sent.
   */
  restores?: boolean;
}

/** The same answer as the service would give, when it has said so already. */
const REFUSED = Object.assign(new Error("Forbidden"), { code: "Forbidden" });
const NO_CHOICES: Choices = { ...TYPED, choices: [], retry: undefined };

/** Whether the rows to choose from are in a view that the service says the caller cannot use. */
export const isClosed = ({ rights }: ReturnType<typeof useUi>, options: Options | undefined) =>
  options !== undefined && rights.has("views", options.view) === "no";

/** The choices of an input: rows of a view, the active options of a set, or the values of an enum. */
function useChoices(field: FieldMeta, options: Options | undefined): Choices {
  const ui = useUi();
  const open = isClosed(ui, options) ? undefined : options;
  const rows = useRowsToChoose(open?.view, open?.params, open?.label);
  const set = useOptions(options ? undefined : field.choice_set);
  if (options) {
    // A view the caller cannot use is never asked. To try again would be of no use.
    if (isClosed(ui, options)) return { ...NO_CHOICES, error: REFUSED };
    const view = Object.hasOwn(ui.meta.views, options.view)
      ? ui.meta.views[options.view]
      : undefined;
    const [first = ""] = labelFields(options.label);
    const shown = viewField(view, first)?.field;
    const all = rows.rows
      .filter((row) => !isNothing(at(row, options.value)))
      .map((row) => ({
        id: String(at(row, options.value)),
        value: at(row, first),
        // A row whose name the caller may not read is not one without a name.
        label: rowLabel(row, options.label, view, ui) ?? ui.words.hidden,
      }));
    // A view has no order of its own. Until every row is read, they are as the service gave them.
    if (rows.done) all.sort(byShown(shown, ui.language));
    return { ...rows, choices: all.map(({ id, label }) => ({ value: id, label })) };
  }
  if (field.choice_set) {
    const active = (set.data ?? []).filter((option) => option.active);
    const choices = active.map(({ id, label, color }) => ({ value: id, label, color }));
    const { loading, error, retry } = set;
    return { choices, loading, error, done: set.data !== null, more: nothing, retry };
  }
  if (Object.hasOwn(ui.meta.types, field.type)) {
    const values = ui.meta.types[field.type]!.values;
    const choices = values.map((value) => ({ value, label: ui.enumLabel(field.type, value)! }));
    return { ...TYPED, choices };
  }
  return TYPED;
}

function FileInput({ id, field, state, onChange, onBusy, disabled, upload, ...rest }: InputProps) {
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useTheirs<unknown>(null);
  const using = useRef(ui.client);
  using.current = ui.client;
  const [refused, setRefused] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const chosen = useRef<File | null>(null);
  const uploaded = state as Uploaded | null;
  // A form that is shown again with its first values has no file in its field.
  useEffect(() => {
    if (!uploaded && !chosen.current && input.current) input.current.value = "";
  }, [uploaded]);

  const send = async (file: File | null | undefined) => {
    if (!file || !upload || busy) return;
    // A file above the limit of the input is never sent: the user hears it before the wait.
    const most = field.file?.max_bytes;
    if (most !== undefined && typeof file.size === "number" && file.size > most) {
      chosen.current = null;
      if (input.current) input.current.value = "";
      setError(null);
      setRefused(fill(ui.words.fileTooLarge, { n: formatBytes(most, ui.language) }));
      return;
    }
    setRefused(null);
    chosen.current = file;
    setBusy(true);
    onBusy?.(true);
    setError(null);
    try {
      const sent = await ui.client.files.upload(upload.command, upload.input, file);
      chosen.current = null;
      // A file is the one's who uploaded it. Someone else who is signed in by now gets none.
      if (using.current === ui.client) onChange(sent);
    } catch (failure) {
      setError(failure ?? new Error("failed"));
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  };
  const remove = () => {
    chosen.current = null;
    if (input.current) input.current.value = "";
    setRefused(null);
    onChange(null);
    input.current?.focus();
  };
  return (
    <div className="vui-file">
      <input
        ref={input}
        id={id}
        type="file"
        accept={field.file?.accept.join(",")}
        disabled={disabled}
        // A field that is disabled loses the keyboard. While a file is on its way, it takes no other.
        aria-disabled={busy || undefined}
        onClick={(e) => busy && e.preventDefault()}
        onDrop={(e) => busy && e.preventDefault()}
        aria-describedby={rest.describedBy}
        aria-invalid={rest.invalid || error !== null || refused !== null || undefined}
        required={needsValue(field)}
        onChange={(e) => void send(e.target.files?.[0])}
      />
      {busy && (
        <span className="vui-muted" role="status">
          {ui.words.uploading}
        </span>
      )}
      {uploaded && (
        <span className="vui-uploaded">
          {uploaded.filename}
          <button
            type="button"
            className={button("normal", true)}
            aria-label={`${ui.words.remove}: ${uploaded.filename}`}
            onClick={remove}
          >
            {ui.words.remove}
          </button>
        </span>
      )}
      {refused !== null && (
        <span className="vui-field-error" role="alert">
          {refused}
        </span>
      )}
      {/* The file that was chosen is sent once more: the user does not have to find it again. */}
      {error !== null && (
        <Failure
          small
          error={error}
          retry={() => {
            // The button goes away, and the keyboard is at it.
            input.current?.focus();
            void send(chosen.current);
          }}
        />
      )}
    </div>
  );
}

const KINDS: Record<string, { type: string; inputMode?: "numeric" | "decimal" }> = {
  // A number is text in the field: only digits are sent, and no digit is lost on the way.
  int: { type: "text", inputMode: "numeric" },
  float: { type: "text", inputMode: "decimal" },
  decimal: { type: "text", inputMode: "decimal" },
  date: { type: "date" },
  timestamp: { type: "datetime-local" },
  email: { type: "email" },
};

/** Makes a field as tall as its text. A field in a folded form has no height to read. */
function fit(element: HTMLTextAreaElement | null) {
  if (!element || typeof element.scrollHeight !== "number") return;
  element.style.height = "auto";
  if (element.scrollHeight === 0) return;
  const edges = element.offsetHeight - element.clientHeight;
  element.style.height = `${element.scrollHeight + edges}px`;
}

/** A text of several lines. The field is as tall as its text, up to what the look allows. */
function LongText(props: ComponentProps<"textarea">) {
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

/**
 * A date, or a date and a time. The browser says "" both for an empty field and for one that is
 * filled in halfway, and only tells them apart in `validity`. What is halfway is `UNREAD`, so that
 * it is never taken for a field that the user emptied.
 */
function DateInput({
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
    if ((now === UNREAD) !== (state === UNREAD)) onState(now);
  };
  // To React a field that is halfway is empty already, so what is in it is taken away here.
  useEffect(() => {
    const element = input.current;
    if (state === "" && element?.validity?.badInput) element.value = "";
  }, [state]);
  return (
    <input
      {...props}
      ref={input}
      value={typeof state === "string" ? state : ""}
      onChange={(e) => onState(read(e.target))}
      onBlur={(e) => look(e.currentTarget)}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && look(e.currentTarget)}
    />
  );
}

/** One value: a field that fits its type. */
function One(props: InputProps & { found: Choices }) {
  const { id, field, state, onChange, disabled, found } = props;
  const ui = useUi();
  const canBeEmpty = field.optional || field.nullable || field.default !== undefined;
  const shared = {
    id,
    disabled,
    "aria-describedby": props.describedBy,
    "aria-labelledby": props.labelledBy,
    "aria-invalid": props.invalid || undefined,
    "aria-required": !canBeEmpty || undefined,
  };
  const text = typeof state === "string" ? state : "";
  const searched = useSearched(found);
  // A field that has become one of several lines stays so: it is not swapped for another while the
  // user takes a line break away.
  const shape = useRef<"long" | "open" | null>(null);
  if (props.lines !== "one") {
    shape.current = textShape(field, state, props.lines === "stored") ?? shape.current;
  }

  if (field.type === "file") return <FileInput {...props} />;
  if (found.choices && searched) {
    return (
      <Combobox
        id={id}
        shared={shared}
        found={found}
        state={state}
        onState={onChange}
        canBeEmpty={canBeEmpty}
        none={canBeEmpty}
        restores={props.restores}
      />
    );
  }
  if (found.choices) {
    const { choices } = found;
    const known = choices.some((choice) => choice.value === text);
    // An empty list of choices is only shown when there are none.
    const unread = choices.length === 0 && (found.loading || found.error !== null);
    return (
      <select
        {...shared}
        disabled={disabled || unread}
        aria-busy={found.loading || undefined}
        value={text}
        onChange={(e) => onChange(e.target.value)}
      >
        {canBeEmpty ? (
          <option value="">{ui.words.none}</option>
        ) : (
          // Nothing is chosen yet. "Nothing" is not among the choices.
          text === "" && <option value="" disabled hidden />
        )}
        {/* A value that is not among the choices stays what it is until the user chooses. */}
        {text !== "" && !known && (
          <option value={text}>{found.loading ? "…" : ui.words.notAvailable}</option>
        )}
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === "bool") {
    if (!field.nullable) {
      const { "aria-required": _, ...rest } = shared;
      return (
        <input
          {...rest}
          type="checkbox"
          className="vui-switch"
          role="switch"
          aria-checked={state === true}
          checked={state === true}
          onChange={(e) => onChange(e.target.checked)}
        />
      );
    }
    const chosen = state === true ? "true" : state === false ? "false" : "";
    const pick = (value: string) => onChange(value === "" ? null : value === "true");
    return (
      <select {...shared} value={chosen} onChange={(e) => pick(e.target.value)}>
        <option value="">{ui.words.none}</option>
        <option value="true">{ui.words.yes}</option>
        <option value="false">{ui.words.no}</option>
      </select>
    );
  }
  if (field.type === "json") {
    return (
      <textarea
        {...shared}
        className="vui-code"
        rows={4}
        spellCheck={false}
        value={text}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (shape.current) {
    return (
      <LongText
        {...shared}
        className={shape.current === "open" ? "vui-long vui-open-text" : "vui-long"}
        rows={shape.current === "open" ? 1 : 3}
        maxLength={field.constraints?.max_len}
        value={text}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  const number = ["int", "float", "decimal"].includes(field.type);
  const dated = field.type === "date" || field.type === "timestamp";
  const input = dated ? (
    <DateInput {...shared} {...KINDS[field.type]} {...AS_TYPED} state={state} onState={onChange} />
  ) : (
    <input
      {...shared}
      {...(KINDS[field.type] ?? { type: "text" })}
      {...(field.type === "string" ? {} : AS_TYPED)}
      maxLength={field.constraints?.max_len}
      minLength={field.constraints?.min_len}
      // A number has the decimal sign of the language, in the field as everywhere else.
      value={number ? numberText(state, ui.language) : text}
      onChange={(e) => onChange(number ? numberState(e.target.value, ui.language) : e.target.value)}
    />
  );
  // Not every browser has a way to empty a date. A date that may be empty gets one here. The
  // frame around the field is there also when the button is not, so that the field is the same
  // one before and after, and keeps the keyboard.
  if (!dated || !canBeEmpty) return input;
  if ((text === "" && state !== UNREAD) || disabled)
    return <span className="vui-clearable">{input}</span>;
  return (
    <span className="vui-clearable">
      {input}
      <button
        type="button"
        id={`${id}-clear`}
        className={button("normal", true)}
        aria-labelledby={`${id}-clear ${props.labelledBy ?? `${id}-label`}`}
        onClick={() => {
          onChange("");
          focusField(id);
        }}
      >
        {ui.words.clear}
      </button>
    </span>
  );
}

/** A key for each value of a list that stays with the value when another one is removed. */
function useKeys(count: number) {
  const next = useRef(0);
  const keys = useRef<number[]>([]);
  while (keys.current.length < count) keys.current.push(next.current++);
  keys.current.length = count;
  return { keys: keys.current, remove: (index: number) => void keys.current.splice(index, 1) };
}

/** A list: several choices, or values that can be added and removed. */
function Many(props: InputProps & { found: Choices }) {
  const { id, field, state, onChange, disabled, found } = props;
  const ui = useUi();
  const list: unknown[] = Array.isArray(state) ? state : [];
  const searched = useSearched(found);
  // A file that was uploaded answers later, when the list may be another one.
  const latest = useRef(list);
  latest.current = list;
  const lined = useRef(false);
  const one = { ...field, array: false };
  const { keys, remove } = useKeys(list.length);
  // The keyboard goes to the value that was added, and is not lost with one that was removed.
  const add = useRef<HTMLButtonElement>(null);
  const added = useRef(false);
  const last = keys[keys.length - 1];
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    focusField(`${id}-${last}`);
  }, [id, last]);
  const group = {
    id,
    className: "vui-many",
    role: "group",
    "aria-labelledby": props.labelledBy,
    "aria-describedby": props.describedBy,
    "aria-invalid": props.invalid || undefined,
  };
  const several = {
    id,
    labelledBy: props.labelledBy,
    describedBy: props.describedBy,
    invalid: props.invalid,
    disabled,
    state: list,
    onChange,
    most: mostItems(field),
  };
  if (found.choices && searched) {
    return <Picking {...several} found={found} restores={props.restores} />;
  }
  if (found.choices) {
    const { choices } = found;
    const toggle = (value: string, on: boolean) =>
      onChange(on ? [...latest.current, value] : latest.current.filter((v) => v !== value));
    // What is chosen and is not among the choices can still be seen, and taken away.
    const others = list
      .filter((value) => !choices.some((choice) => choice.value === value))
      .map(
        (value): Choice => ({
          value: String(value),
          label: found.loading ? "…" : ui.words.notAvailable,
        }),
      );
    return (
      <div {...group} aria-busy={found.loading || undefined}>
        {[...choices, ...others].map((choice) => (
          <label key={choice.value} className="vui-check">
            <input
              type="checkbox"
              disabled={disabled}
              checked={list.includes(choice.value)}
              onChange={(e) => toggle(choice.value, e.target.checked)}
            />
            <Dot color={choice.color} />
            <span>{choice.label}</span>
          </label>
        ))}
        {found.loading && choices.length === 0 && (
          <span className="vui-muted" role="status">
            {ui.words.waiting}
          </span>
        )}
      </div>
    );
  }
  // Short values stand as tags. Long ones, and a text with several lines, are a field each.
  if (list.some((item) => typeof item === "string" && /[\r\n]/.test(item))) lined.current = true;
  if (isTags(field) && !lined.current) return <Tagging {...several} one={one} />;
  const set = (key: number | undefined, value: unknown) =>
    onChange(latest.current.map((v, i) => (keys[i] === key ? value : v)));
  return (
    <div {...group}>
      {list.map((item, index) => (
        <div key={keys[index]} className="vui-many-row">
          <One
            {...props}
            id={`${id}-${keys[index]}`}
            field={one}
            state={item}
            found={TYPED}
            lines={props.lines ?? "stored"}
            onChange={(value) => set(keys[index], value)}
          />
          <button
            type="button"
            className={button("normal", true)}
            disabled={disabled}
            aria-label={`${ui.words.remove}: ${index + 1}`}
            onClick={() => {
              remove(index);
              onChange(latest.current.filter((_, i) => i !== index));
              add.current?.focus();
            }}
          >
            {ui.words.remove}
          </button>
        </div>
      ))}
      <button
        type="button"
        className={button("normal", true)}
        ref={add}
        disabled={disabled}
        onClick={() => {
          added.current = true;
          onChange([...latest.current, toState(null, one)]);
        }}
      >
        {ui.words.add}
      </button>
    </div>
  );
}

/** An input for one field of the service. Its type and limits come from the service. */
export function ValueInput(props: InputProps) {
  const ui = useUi();
  const found = useChoices(props.field, props.options);
  return (
    <>
      {props.field.array ? <Many {...props} found={found} /> : <One {...props} found={found} />}
      {/* Choices that could not be read must not look like a service without any. */}
      {found.error === REFUSED ? (
        <span className="vui-field-error" role="alert">
          {ui.words.cannotChoose}
        </span>
      ) : (
        found.error !== null && <Failure small error={found.error} retry={found.retry} />
      )}
    </>
  );
}

export interface FieldProps extends Omit<InputProps, "describedBy" | "labelledBy" | "invalid"> {
  label: string;
  help?: string;
  /** What is wrong with the value, in the words of the service or of the renderer. */
  errors?: string[];
  /** What the user should know about the value, such as that someone else has changed it. */
  note?: string;
  /** The errors come while the user types, and are read out when they do. */
  announce?: boolean;
}

/** How much of the limit of a text is used before the field says how much. */
const NEAR_LIMIT = 0.8;

/** An input with its label, its help and its errors, tied together for a screen reader. */
export function Field({ label, help, errors = [], note, announce, ...input }: FieldProps) {
  const { id, field } = input;
  const ui = useUi();
  // A text with a limit says how much of it is used when the user is near it, and not before.
  const most = field.constraints?.max_len;
  const typed = !field.array && !input.options && !field.choice_set && most !== undefined;
  const length = typed && typeof input.state === "string" ? lengthOf(input.state) : 0;
  const counted = typed && length >= most * NEAR_LIMIT && ["string", "email"].includes(field.type);
  const ids = [
    help ? `${id}-help` : "",
    counted ? `${id}-count` : "",
    note ? `${id}-note` : "",
    errors.length ? `${id}-error` : "",
  ].filter(Boolean);
  // A field that must be filled in is marked for the eye by the look, and for a screen reader by
  // `aria-required` on its input.
  return (
    <div className={needsValue(field) ? "vui-field vui-needed" : "vui-field"}>
      {field.array ? (
        <span id={`${id}-label`} className="vui-label">
          {label}
        </span>
      ) : (
        <label id={`${id}-label`} htmlFor={id}>
          {label}
        </label>
      )}
      <ValueInput
        {...input}
        describedBy={ids.join(" ") || undefined}
        labelledBy={field.array ? `${id}-label` : undefined}
        invalid={errors.length > 0}
      />
      {help && (
        <span id={`${id}-help`} className="vui-muted">
          {help}
        </span>
      )}
      {counted && (
        <span id={`${id}-count`} className="vui-muted vui-count">
          {fill(ui.words.typed, { n: length, total: most })}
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

/** Moves the keyboard to a field, or to the first input of a field that is several. */
export function focusField(id: string): void {
  const element = document.getElementById(id);
  const target = element?.matches(`${WRITTEN}, button`)
    ? element
    : (element?.querySelector<HTMLElement>(WRITTEN) ??
      element?.querySelector<HTMLElement>("button"));
  target?.focus();
}
