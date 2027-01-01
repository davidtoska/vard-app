// How each type of the service is filled in. See "Types" in chapter 3 of vard-ui/1.
import { useEffect, useRef, useState } from "react";
import { useAllRows, useOptions, useUi } from "./context.tsx";
import {
  at,
  errorCode,
  errorText,
  type FieldMeta,
  formatValue,
  isNothing,
  type Options,
  toState,
  type Uploaded,
  viewField,
} from "./core.ts";
import { ICONS } from "./icons.ts";

export type { Options } from "./core.ts";

export type Emphasis = "normal" | "primary" | "danger";

export const button = (emphasis: Emphasis = "normal", small = false) =>
  `vui-button vui-${emphasis}${small ? " vui-small" : ""}`;

export function Icon({ name }: { name?: string }) {
  const path = name && Object.hasOwn(ICONS, name) ? ICONS[name] : undefined;
  if (!path) return null;
  return (
    <svg className="vui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={path} />
    </svg>
  );
}

/**
 * An error, where the request was made. It shows `detail`, and never the code or the status.
 * `small` is an error at a field.
 */
export function Failure(props: { error: unknown; retry?: () => void; small?: boolean }) {
  const ui = useUi();
  const code = errorCode(props.error);
  return (
    <div className={props.small ? "vui-field-error vui-failure" : "vui-error"} role="alert">
      <span>{errorText(props.error, ui.words)}</span>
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

interface Choice {
  value: string;
  label: string;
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
}

/** What an input can be chosen among, and the error when it could not be read. */
interface Choices {
  /** `null` when the user types the value. */
  choices: Choice[] | null;
  loading: boolean;
  error: unknown;
  retry(): void;
}

const TYPED: Choices = { choices: null, loading: false, error: null, retry: () => {} };

/** The choices of an input: rows of a view, the active options of a set, or the values of an enum. */
function useChoices(field: FieldMeta, options: Options | undefined): Choices {
  const ui = useUi();
  const rows = useAllRows(options?.view, options?.params);
  const set = useOptions(options ? undefined : field.choice_set);
  if (options) {
    const shown = viewField(ui.meta.views[options.view], options.label)?.field;
    const choices = (rows.data ?? [])
      .filter((row) => !isNothing(at(row, options.value)))
      .map((row) => ({
        value: String(at(row, options.value)),
        label: formatValue(at(row, options.label), shown, ui),
      }));
    return { choices, loading: rows.loading, error: rows.error, retry: rows.retry };
  }
  if (field.choice_set) {
    const active = (set.data ?? []).filter((option) => option.active);
    const choices = active.map((option) => ({ value: option.id, label: option.label }));
    return { choices, loading: set.loading, error: set.error, retry: set.retry };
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
  const [error, setError] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);
  const chosen = useRef<File | null>(null);
  const uploaded = state as Uploaded | null;
  // A form that is shown again with its first values has no file in its field.
  useEffect(() => {
    if (!uploaded && !chosen.current && input.current) input.current.value = "";
  }, [uploaded]);

  const send = async (file: File | null | undefined) => {
    if (!file || !upload || busy) return;
    chosen.current = file;
    setBusy(true);
    onBusy?.(true);
    setError(null);
    try {
      onChange(await ui.client.files.upload(upload.command, upload.input, file));
      chosen.current = null;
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
    onChange(null);
  };
  return (
    <div className="vui-file">
      <input
        ref={input}
        id={id}
        type="file"
        accept={field.file?.accept.join(",")}
        disabled={disabled || busy}
        aria-describedby={rest.describedBy}
        aria-invalid={rest.invalid || error !== null || undefined}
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
          <button type="button" className={button("normal", true)} onClick={remove}>
            {ui.words.remove}
          </button>
        </span>
      )}
      {/* The file that was chosen is sent once more: the user does not have to find it again. */}
      {error !== null && <Failure small error={error} retry={() => void send(chosen.current)} />}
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

  if (field.type === "file") return <FileInput {...props} />;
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
        {text !== "" && !known && <option value={text}>{found.loading ? "…" : text}</option>}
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
  return (
    <input
      {...shared}
      {...(KINDS[field.type] ?? { type: "text" })}
      maxLength={field.constraints?.max_len}
      value={text}
      onChange={(e) => onChange(e.target.value)}
    />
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
  const one = { ...field, array: false };
  const { keys, remove } = useKeys(list.length);
  const group = {
    id,
    className: "vui-many",
    role: "group",
    "aria-labelledby": props.labelledBy,
    "aria-describedby": props.describedBy,
    "aria-invalid": props.invalid || undefined,
  };
  if (found.choices) {
    const { choices } = found;
    const toggle = (value: string, on: boolean) =>
      onChange(on ? [...list, value] : list.filter((v) => v !== value));
    // What is chosen and is not among the choices can still be seen, and taken away.
    const others = list
      .filter((value) => !choices.some((choice) => choice.value === value))
      .map((value) => ({ value: String(value), label: found.loading ? "…" : String(value) }));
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
            {choice.label}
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
  const set = (index: number, value: unknown) =>
    onChange(list.map((v, i) => (i === index ? value : v)));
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
            onChange={(value) => set(index, value)}
          />
          <button
            type="button"
            className={button("normal", true)}
            disabled={disabled}
            onClick={() => {
              remove(index);
              onChange(list.filter((_, i) => i !== index));
            }}
          >
            {ui.words.remove}
          </button>
        </div>
      ))}
      <button
        type="button"
        className={button("normal", true)}
        disabled={disabled}
        onClick={() => onChange([...list, toState(null, one)])}
      >
        {ui.words.add}
      </button>
    </div>
  );
}

/** An input for one field of the service. Its type and limits come from the service. */
export function ValueInput(props: InputProps) {
  const found = useChoices(props.field, props.options);
  return (
    <>
      {props.field.array ? <Many {...props} found={found} /> : <One {...props} found={found} />}
      {/* Choices that could not be read must not look like a service without any. */}
      {found.error !== null && <Failure small error={found.error} retry={found.retry} />}
    </>
  );
}

export interface FieldProps extends Omit<InputProps, "describedBy" | "labelledBy" | "invalid"> {
  label: string;
  help?: string;
  /** What is wrong with the value, in the words of the service or of the renderer. */
  errors?: string[];
  /** The errors come while the user types, and are read out when they do. */
  announce?: boolean;
}

/** An input with its label, its help and its errors, tied together for a screen reader. */
export function Field({ label, help, errors = [], announce, ...input }: FieldProps) {
  const { id, field } = input;
  const ids = [help ? `${id}-help` : "", errors.length ? `${id}-error` : ""].filter(Boolean);
  return (
    <div className="vui-field">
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

/** Moves the keyboard to a field, or to the first input of a field that is several. */
export function focusField(id: string): void {
  const element = document.getElementById(id);
  const target = element?.matches("input, select, textarea, button")
    ? element
    : element?.querySelector<HTMLElement>("input, select, textarea, button");
  target?.focus();
}
