// How each type of the service is filled in. See "Types" in chapter 3 of vard-ui/1.
import { useEffect, useState } from "react";
import { useRows, useUi } from "./context.tsx";
import {
  at,
  errorText,
  type FieldMeta,
  formatValue,
  toState,
  type Uploaded,
  viewField,
} from "./core.ts";
import { ICONS } from "./icons.ts";

export function Icon({ name }: { name?: string }) {
  const path = name ? ICONS[name] : undefined;
  if (!path) return null;
  return (
    <svg className="vui-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/** Rows of a view to choose from: `value` is sent, and `label` is shown. */
export interface Options {
  view: string;
  params?: Record<string, unknown>;
  value: string;
  label: string;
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
  describedBy?: string;
}

/** What an input can be chosen among, and the error when it could not be read. */
interface Choices {
  choices: Choice[] | null;
  error: unknown;
  retry(): void;
}

/** The active options of a choice set, by label. */
function useChoiceSet(set: string | undefined): Choices {
  const { client } = useUi();
  const [choices, setChoices] = useState<Choice[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!set) return;
    let current = true;
    setError(null);
    client.options.list(set).then(
      ({ items }) =>
        current &&
        setChoices(items.filter((o) => o.active).map((o) => ({ value: o.id, label: o.label }))),
      (failure) => current && setError(failure ?? new Error("failed")),
    );
    return () => {
      current = false;
    };
  }, [client, set, again]);
  return { choices, error, retry: () => setAgain((n) => n + 1) };
}

/** The choices of an input, or `null` when the user types the value. */
function useChoices(field: FieldMeta, options: Options | undefined): Choices {
  const ui = useUi();
  // Every row can be reached: all the pages are read.
  const rows = useRows(options?.view ?? "", { params: options?.params ?? {} }, true);
  const fromSet = useChoiceSet(options ? undefined : field.choice_set);
  if (options) {
    const shown = viewField(ui.meta.views[options.view], options.label)?.field;
    const choices = rows.rows.map((row) => ({
      value: String(at(row, options.value)),
      label: formatValue(at(row, options.label), shown, ui),
    }));
    return { choices, error: rows.state === "error" ? rows.error : null, retry: rows.retry };
  }
  if (field.choice_set) return fromSet;
  const typed = { error: null, retry: () => {} };
  const values = ui.meta.types[field.type]?.values;
  if (values) {
    const choices = values.map((value) => ({ value, label: ui.enumLabel(field.type, value)! }));
    return { ...typed, choices };
  }
  return { ...typed, choices: null };
}

function FileInput({ id, field, state, onChange, disabled, upload, describedBy }: InputProps) {
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const uploaded = state as Uploaded | null;
  const choose = async (file: File | undefined) => {
    if (!file || !upload) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await ui.client.files.upload(upload.command, upload.input, file));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="vui-file">
      <input
        id={id}
        type="file"
        accept={field.file?.accept.join(",")}
        disabled={disabled || busy}
        aria-describedby={describedBy}
        onChange={(e) => void choose(e.target.files?.[0])}
      />
      {busy && <span className="vui-muted">{ui.words.uploading}</span>}
      {uploaded && (
        <span className="vui-uploaded">
          {uploaded.filename}
          <button type="button" className="vui-button vui-small" onClick={() => onChange(null)}>
            {ui.words.remove}
          </button>
        </span>
      )}
      {error !== null && (
        <span className="vui-field-error" role="alert">
          {errorText(error, ui.words)}
        </span>
      )}
    </div>
  );
}

/** One value: a field that fits its type. */
function One(props: InputProps & { choices: Choice[] | null }) {
  const { id, field, state, onChange, disabled, choices, describedBy } = props;
  const ui = useUi();
  const shared = { id, disabled, "aria-describedby": describedBy };
  const text = typeof state === "string" ? state : "";
  const canBeEmpty = field.optional || field.nullable || field.default !== undefined;

  if (field.type === "file") return <FileInput {...props} />;
  if (choices) {
    return (
      <select {...shared} value={text} onChange={(e) => onChange(e.target.value)}>
        {(canBeEmpty || text === "") && <option value="">{ui.words.none}</option>}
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
      return (
        <input
          {...shared}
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
  const kinds: Record<string, { type: string; inputMode?: "numeric" | "decimal" }> = {
    int: { type: "text", inputMode: "numeric" },
    float: { type: "text", inputMode: "decimal" },
    // A decimal stays text, so that no digit is lost on the way.
    decimal: { type: "text", inputMode: "decimal" },
    date: { type: "date" },
    timestamp: { type: "datetime-local" },
    email: { type: "email" },
  };
  return (
    <input
      {...shared}
      {...(kinds[field.type] ?? { type: "text" })}
      maxLength={field.constraints?.max_len}
      value={text}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** A list: several choices, or values that can be added and removed. */
function Many(props: InputProps & { choices: Choice[] | null }) {
  const { id, field, state, onChange, disabled, choices } = props;
  const ui = useUi();
  const list = Array.isArray(state) ? state : [];
  const one = { ...field, array: false };
  if (choices) {
    const toggle = (value: string, on: boolean) =>
      onChange(on ? [...list, value] : list.filter((v) => v !== value));
    return (
      <div className="vui-many" id={id}>
        {choices.map((choice) => (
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
      </div>
    );
  }
  const set = (index: number, value: unknown) =>
    onChange(list.map((v, i) => (i === index ? value : v)));
  return (
    <div className="vui-many" id={id}>
      {list.map((item, index) => (
        <div key={index} className="vui-many-row">
          <One
            {...props}
            id={`${id}-${index}`}
            field={one}
            state={item}
            choices={null}
            onChange={(value) => set(index, value)}
          />
          <button
            type="button"
            className="vui-button vui-small"
            disabled={disabled}
            onClick={() => onChange(list.filter((_, i) => i !== index))}
          >
            {ui.words.remove}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="vui-button vui-small"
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
  const ui = useUi();
  const { choices, error, retry } = useChoices(props.field, props.options);
  const input = props.field.array ? (
    <Many {...props} choices={choices} />
  ) : (
    <One {...props} choices={choices} />
  );
  if (error === null) return input;
  // An empty list of choices must not look like a service without any.
  return (
    <>
      {input}
      <span className="vui-field-error" role="alert">
        {errorText(error, ui.words)}{" "}
        <button type="button" className="vui-button vui-small" onClick={retry}>
          {ui.words.tryAgain}
        </button>
      </span>
    </>
  );
}
