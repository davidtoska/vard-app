// How each type of the service is filled in. See "Types" in chapter 3 of vard-ui/1.
import { useEffect, useRef, useState } from "react";
import { button, useBase } from "./base.tsx";
import {
  AS_TYPED,
  type Choice,
  type Choices,
  ComboInput,
  nothing,
  TYPED,
  useSearched,
} from "./combobox.tsx";
import { useOptions, useRowsToChoose, useService, useTheirs, useUi } from "./context.tsx";
import {
  CheckList,
  FileChooser,
  LongText,
  NumberInput,
  SelectInput,
  TickInput,
} from "./controls.tsx";
import {
  at,
  blocked,
  byShown,
  errorCode,
  errorText,
  type FieldMeta,
  fileKinds,
  fileName,
  fileRefused,
  fill,
  formatBytes,
  isNothing,
  isTags,
  labelFields,
  lengthOf,
  mostItems,
  needsValue,
  type Options,
  rowLabel,
  textShape,
  toState,
  type Uploaded,
  under,
  viewField,
} from "./core.ts";
import { DayInput, MomentInput } from "./dates.tsx";
import { FieldFrame, focusField } from "./frame.tsx";
import { Picking, Tagging } from "./tags.tsx";

export { button, type Emphasis, Icon } from "./base.tsx";
export type { Options } from "./core.ts";
export { focusField } from "./frame.tsx";

/** What stays on the screen while it is asked again, and the error with its button does not. */
const STAYS =
  ".vui-list, .vui-detail, .vui-stat, .vui-choice-set, .vui-field, dialog, .vui-main, .vui-app";
/** The keyboard waits here while something is asked again. */
const WAITS = "data-waits";

/**
 * The button that was pressed is about to go away with its error. The keyboard waits at what is
 * around it, unless the one who was asked has moved it, and is at the next error if there is one.
 */
function keepKeyboard(pressed: HTMLElement) {
  if (document.activeElement !== pressed) return;
  const place = focusAround(pressed);
  if (!place) return;
  place.setAttribute(WAITS, "");
  place.addEventListener("blur", () => place.removeAttribute(WAITS), { once: true });
}

/** Gives the keyboard to what is around something that goes away. Gives what that is. */
export function focusAround(goes: HTMLElement): HTMLElement | null {
  const place = goes.closest<HTMLElement>(STAYS);
  if (!place) return null;
  if (!place.hasAttribute("tabindex")) {
    place.setAttribute("tabindex", "-1");
    place.addEventListener("blur", () => place.removeAttribute("tabindex"), { once: true });
  }
  place.focus({ preventScroll: true });
  return place;
}

/**
 * An error, where the request was made. It shows `detail`, and never the code or the status.
 * `size="small"` is an error at a field. Inside <VardUi> it is in the words of the application too.
 */
export function Failure(props: {
  error: unknown;
  /** Tries again. */
  onRetry?: () => void;
  size?: "normal" | "small";
  /** The label of a stored field on the screen, for an error that is about some of them. */
  label?: (field: string) => string | undefined;
  /** What could not be read, when the error alone does not say it. */
  about?: string;
}) {
  const { words } = useBase();
  const ui = useService();
  const code = errorCode(props.error);
  const again = useRef<HTMLButtonElement>(null);
  // The user tried again with the keyboard, and it failed once more: they can go on trying.
  useEffect(() => {
    const now = document.activeElement;
    if (now?.hasAttribute(WAITS) && now.contains(again.current)) again.current?.focus();
  }, [props.error]);
  return (
    <div
      className={props.size === "small" ? "vui-field-error vui-failure" : "vui-error"}
      role="alert"
    >
      <span>
        {props.about && `${props.about} `}
        {errorText(props.error, words, props.label, ui?.ownError)}
      </span>
      {code === "Unauthorized" && ui?.onSignIn && (
        <button type="button" className={button("normal", true)} onClick={() => ui.onSignIn?.()}>
          {words.signIn}
        </button>
      )}
      {code !== "Unauthorized" && props.onRetry && (
        <button
          type="button"
          ref={again}
          className={button("normal", true)}
          onClick={(event) => {
            const own = event.currentTarget;
            props.onRetry?.();
            keepKeyboard(own);
          }}
        >
          {words.tryAgain}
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
  /** What the option that is stored is called, for one that is not among the choices any more. */
  storedLabel?: unknown;
  /** Says whether an option that is chosen is archived. */
  onArchived?(archived: boolean): void;
}

/** The same answer as the service would give, when it has said so already. */
const REFUSED = Object.assign(new Error("Forbidden"), { code: "Forbidden" });
const NO_CHOICES: Choices = { ...TYPED, choices: [], retry: undefined };

/** Whether the rows to choose from are in a view that the service says the caller cannot use. */
export const isClosed = ({ rights }: ReturnType<typeof useUi>, options: Options | undefined) =>
  options !== undefined && rights.has("views", options.view) === "no";

/** The choices of an input: rows of a view, the active options of a set, or the values of an enum. */
export function useChoices(field: FieldMeta, options: Options | undefined): Choices {
  const ui = useUi();
  const view = options && under(ui.meta.views, options.view);
  // A param that is `null` or unknown where the view takes none: nothing is asked, and nothing is
  // left out of the question either.
  const lacks = options !== undefined && blocked(view?.params ?? {}, options.params);
  const open = isClosed(ui, options) || lacks ? undefined : options;
  const rows = useRowsToChoose(open?.view, open?.params, open?.label);
  const set = useOptions(options ? undefined : field.choice_set);
  if (options) {
    // A view the caller cannot use is never asked. To try again would be of no use.
    if (isClosed(ui, options)) return { ...NO_CHOICES, error: REFUSED };
    if (lacks) return NO_CHOICES;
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
  const type = under(ui.meta.types, field.type);
  if (type) {
    const choices = type.values.map((value) => ({
      value,
      label: ui.enumLabel(field.type, value)!,
    }));
    return { ...TYPED, choices };
  }
  return TYPED;
}

function FileInput({ id, field, state, onChange, onBusy, disabled, upload, ...rest }: InputProps) {
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useTheirs<unknown>(null);
  const using = useRef(ui.who);
  using.current = ui.who;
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
    // A file that the input does not take is never sent: the user hears it before the wait.
    const { accept = [], max_bytes: most } = field.file ?? {};
    const why = fileRefused(file, accept, most);
    if (why) {
      chosen.current = null;
      if (input.current) input.current.value = "";
      setError(null);
      setRefused(
        why === "kind"
          ? fill(ui.words.fileWrongKind, { n: fileKinds(accept, ui.words) })
          : fill(ui.words.fileTooLarge, { n: formatBytes(most!, ui.language) }),
      );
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
      if (using.current === ui.who) onChange(sent);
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
      <FileChooser
        ref={input}
        id={id}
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
          {fileName(uploaded.filename)}
          <button
            type="button"
            className={button("normal", true)}
            aria-label={`${ui.words.remove}: ${fileName(uploaded.filename)}`}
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
          size="small"
          error={error}
          onRetry={() => {
            // The button goes away, and the keyboard is at it.
            input.current?.focus();
            void send(chosen.current);
          }}
        />
      )}
    </div>
  );
}

/** One value: a field that fits its type. */
function One(props: InputProps & { found: Choices }) {
  const { id, field, state, onChange, disabled, found } = props;
  const ui = useUi();
  const canBeEmpty =
    field.nullable === true || (field.optional === true && field.default === undefined);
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
      <ComboInput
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
    return (
      <SelectInput
        shared={shared}
        found={found}
        choices={found.choices}
        value={text}
        onValue={onChange}
        canBeEmpty={canBeEmpty}
      />
    );
  }
  if (field.type === "bool") {
    // A filter that nobody has answered is neither yes nor no.
    if (!field.nullable && !props.restores) {
      const { "aria-required": _, ...rest } = shared;
      return <TickInput asSwitch shared={rest} checked={state === true} onChecked={onChange} />;
    }
    const answers: Choice[] = [
      { value: "true", label: ui.words.yes },
      { value: "false", label: ui.words.no },
    ];
    return (
      <SelectInput
        shared={shared}
        found={TYPED}
        choices={answers}
        value={state === true ? "true" : state === false ? "false" : ""}
        onValue={(value) => onChange(value === "" ? null : value === "true")}
        canBeEmpty={canBeEmpty}
      />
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
  if (field.type === "date") {
    return (
      <DayInput
        shared={shared}
        state={state}
        onState={onChange}
        canBeEmpty={canBeEmpty}
        patient={props.restores}
      />
    );
  }
  if (["int", "float", "decimal"].includes(field.type)) {
    return (
      <NumberInput shared={shared} whole={field.type === "int"} state={state} onState={onChange} />
    );
  }
  if (field.type === "timestamp") {
    return (
      <MomentInput
        shared={shared}
        state={state}
        onState={onChange}
        canBeEmpty={canBeEmpty}
        patient={props.restores}
      />
    );
  }
  return (
    <input
      {...shared}
      {...(field.type === "string" ? {} : AS_TYPED)}
      type={field.type === "email" ? "email" : "text"}
      maxLength={field.constraints?.max_len}
      minLength={field.constraints?.min_len}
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
        <CheckList
          id={id}
          choices={[...choices, ...others]}
          value={list}
          onToggle={toggle}
          disabled={disabled}
        />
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
  const choices = useChoices(props.field, props.options);
  const { storedLabel: called } = props;
  const found = typeof called === "string" ? { ...choices, unknown: called } : choices;
  // Only the options that can be chosen are among the choices, when all of them are read.
  const archived =
    props.field.choice_set !== undefined &&
    !props.options &&
    found.done &&
    found.error === null &&
    [props.state]
      .flat()
      .some((id) => !isNothing(id) && !found.choices?.some((choice) => choice.value === id));
  const { onArchived } = props;
  const tell = useRef(onArchived);
  tell.current = onArchived;
  useEffect(() => tell.current?.(archived), [archived]);
  return (
    <>
      {props.field.array ? <Many {...props} found={found} /> : <One {...props} found={found} />}
      {/* Choices that could not be read must not look like a service without any. */}
      {found.error === REFUSED ? (
        <span className="vui-field-error" role="alert">
          {ui.words.cannotChoose}
        </span>
      ) : (
        found.error !== null && <Failure size="small" error={found.error} onRetry={found.retry} />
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
  /** Whether a value is needed, when the field alone does not say it. */
  needed?: boolean;
}

/** How much of the limit of a text is used before the field says how much. */
const NEAR_LIMIT = 0.8;

/** How much of its limit a text has used, when the user is near it, and not before. */
export function countOf(text: unknown, most: number | undefined) {
  if (most === undefined || typeof text !== "string") return null;
  const n = lengthOf(text);
  return n >= most * NEAR_LIMIT ? { n, total: most } : null;
}

/** An input with its label, its help and its errors, tied together for a screen reader. */
export function Field(props: FieldProps) {
  const { label, help, errors, note, announce, needed, ...input } = props;
  const { field } = input;
  const typed = !field.array && !input.options && !field.choice_set;
  const text = typed && ["string", "email"].includes(field.type) ? input.state : undefined;
  return (
    <FieldFrame
      id={input.id}
      label={label}
      help={help}
      errors={errors}
      note={note}
      counted={countOf(text, field.constraints?.max_len)}
      needed={needed ?? needsValue(field)}
      several={field.array}
      announce={announce}
    >
      {({ labelledBy, describedBy, invalid }) => (
        <ValueInput
          {...input}
          describedBy={describedBy}
          labelledBy={field.array ? labelledBy : undefined}
          invalid={invalid}
        />
      )}
    </FieldFrame>
  );
}
