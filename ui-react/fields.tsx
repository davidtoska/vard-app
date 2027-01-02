// Fields for a form that an app writes itself. Each has a value and says when it changes, and is
// made of the same inputs as a generated form.
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Icon, useBase } from "./base.tsx";
import { AS_TYPED, type Choices, ComboInput, TYPED } from "./combobox.tsx";
import {
  CheckList,
  Clearable,
  ClockInput,
  LongText,
  NumberInput,
  RadioList,
  SelectInput,
  TickInput,
} from "./controls.tsx";
import {
  type FieldMeta,
  isNothing,
  isSearch,
  type Mistake,
  mistakeText,
  readState,
  type Text,
  toState,
} from "./core.ts";
import { type DayLimits, wrongDay } from "./dates.ts";
import { DayInput, RangeInput } from "./dates.tsx";
import { FieldFrame, type FieldNames } from "./frame.tsx";
import { countOf } from "./inputs.tsx";

/** What every field takes. */
export interface AnyField {
  label: Text;
  help?: Text;
  /** What is wrong with the value, such as what the service said. Several are a list. */
  error?: Text | readonly Text[] | null;
  /** A value is needed. The field is marked, and says so: that it is there is for the form to check. */
  required?: boolean;
  disabled?: boolean;
  /** It can be read and copied, and not changed. */
  readOnly?: boolean;
  /** The id of the field, for an `ErrorSummary` that leads to it. */
  id?: string;
}

/**
 * The value of a field where what the user writes may be no value. `null` is an empty field.
 * `undefined` is one with something in it that cannot be read, such as half a date: the field says
 * so, and the form must not be sent with it.
 */
export type Filled<T> = T | null | undefined;

/** The frame of a field written by hand, with the errors it found itself before the ones it got. */
export function Framed(
  props: AnyField & {
    several?: boolean;
    beside?: boolean;
    labelHidden?: boolean;
    counted?: { n: number; total: number } | null;
    own?: string | null;
    onLeave?(): void;
    children(names: FieldNames & { shared: SharedProps }): ReactNode;
  },
) {
  const { t } = useBase();
  const made = useId();
  const { error, own, required, disabled, readOnly } = props;
  const given =
    error === undefined || error === null || error === ""
      ? []
      : Array.isArray(error)
        ? (error as readonly Text[])
        : [error as Text];
  return (
    <FieldFrame
      id={props.id ?? made}
      label={t(props.label)}
      help={props.help === undefined ? undefined : t(props.help)}
      errors={own ? [own] : given.map(t)}
      counted={props.counted}
      needed={required}
      several={props.several}
      beside={props.beside}
      labelHidden={props.labelHidden}
      announce
      onLeave={props.onLeave}
    >
      {(names) =>
        props.children({
          ...names,
          shared: {
            id: names.id,
            disabled,
            readOnly,
            "aria-describedby": names.describedBy,
            "aria-invalid": names.invalid || undefined,
            "aria-required": required || undefined,
          },
        })
      }
    </FieldFrame>
  );
}

type SharedProps = Parameters<typeof NumberInput>[0]["shared"] & { id: string };

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * What a field holds while the user writes, between what the page gives it and what it says back.
 * What is no value yet, such as "12," or half a date, is only here. It is told when the user has
 * left the field, and not for each letter on the way.
 */
function useWritten<T>(
  value: Filled<T>,
  onChange: (value: Filled<T>) => void,
  field: FieldMeta,
  check?: (value: T) => Mistake | null,
  show: (value: T | null) => unknown = (given) => toState(given, field),
) {
  const base = useBase();
  const meta = { ...field, nullable: true };
  const read = (state: unknown): { value: Filled<T>; mistake: Mistake | null } => {
    const sent = readState(state, meta);
    if ("error" in sent) return { value: undefined, mistake: sent.error };
    if ("empty" in sent) return { value: null, mistake: null };
    const mistake = check?.(sent.value as T) ?? null;
    return { value: mistake ? undefined : (sent.value as T), mistake };
  };
  /** What the user wrote, what it was said to be, and the value the page had before that. */
  const mine = useRef<{ state: unknown; said: Filled<T>; over: Filled<T> } | null>(null);
  /** The last value that came from the page, and how it is shown: unchanged, it goes back as it was. */
  const first = useRef<{ value: Filled<T>; state: unknown } | null>(null);
  const [, again] = useState(0);
  if (mine.current && same(value, mine.current.said)) mine.current.over = mine.current.said;
  const isMine =
    mine.current !== null && (same(value, mine.current.said) || same(value, mine.current.over));
  if (!isMine) {
    mine.current = null;
    if (!first.current || !same(first.current.value, value)) {
      first.current = { value, state: show(value ?? null) };
    }
  }
  const state = mine.current ? mine.current.state : first.current!.state;
  const [left, setLeft] = useState(false);
  const { mistake } = read(state);
  const wrong = mistake !== null;
  useEffect(() => {
    if (!wrong) setLeft(false);
  }, [wrong]);
  return {
    state,
    wrong,
    own:
      wrong && left ? mistakeText(mistake, { ...base, enumLabel: () => undefined }, field) : null,
    onLeave: () => {
      // The field can have been read in this very moment, since it told nothing before.
      if (read((mine.current ?? first.current!).state).mistake !== null) setLeft(true);
    },
    onState: (next: unknown) => {
      const back =
        first.current && !isNothing(first.current.value) && same(next, first.current.state);
      const said = back ? first.current!.value : read(next).value;
      mine.current = { state: next, said, over: value };
      again((n) => n + 1);
      if (!same(said, value)) onChange(said);
    },
  };
}

// --- Text ---------------------------------------------------------------------------------------

export interface TextFieldProps extends AnyField {
  value: string;
  onChange(value: string): void;
  /** What is written, for the keys a phone shows and for what the browser can fill in. */
  type?: "text" | "email" | "tel" | "url" | "password";
  /** The most characters. The field says how many are used when the user is near it. */
  maxLength?: number;
  /** What the browser may fill in, such as "email" or "street-address". */
  autoComplete?: string;
}

/** A text on one line. */
export function TextField({ value, onChange, type = "text", ...props }: TextFieldProps) {
  const { maxLength, autoComplete, ...frame } = props;
  return (
    <Framed {...frame} counted={countOf(value, maxLength)}>
      {({ shared }) => (
        <input
          {...shared}
          {...(type === "text" ? {} : AS_TYPED)}
          type={type}
          maxLength={maxLength}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Framed>
  );
}

export interface TextAreaProps extends AnyField {
  value: string;
  onChange(value: string): void;
  maxLength?: number;
  /** How many lines it has when it is empty. It grows with its text. */
  rows?: number;
}

/** A text of several lines. */
export function TextArea({ value, onChange, maxLength, rows = 3, ...frame }: TextAreaProps) {
  return (
    <Framed {...frame} counted={countOf(value, maxLength)}>
      {({ shared }) => (
        <LongText
          {...(shared as object)}
          className={rows < 3 ? "vui-long vui-open-text" : "vui-long"}
          rows={rows}
          maxLength={maxLength}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Framed>
  );
}

export interface SearchFieldProps extends Omit<AnyField, "required" | "error"> {
  value: string;
  onChange(value: string): void;
  /**
   * The user has stopped writing for a moment, pressed Enter, or emptied the field. This is the one
   * to ask a service from.
   */
  onSearch?(value: string): void;
  /** The label is only for a screen reader. The field then says itself what it is, with an icon. */
  labelHidden?: boolean;
}

/** How long the user is still before what they wrote is searched for. */
const STILL_MS = 300;

/** A text to search for. Escape empties it. */
export function SearchField({ value, onChange, onSearch, ...frame }: SearchFieldProps) {
  const { words } = useBase();
  const latest = useRef(onSearch);
  latest.current = onSearch;
  const asked = useRef(value);
  const input = useRef<HTMLInputElement>(null);
  const search = (text: string) => {
    if (asked.current === text) return;
    asked.current = text;
    latest.current?.(text);
  };
  useEffect(() => {
    const timer = setTimeout(() => search(value), STILL_MS);
    return () => clearTimeout(timer);
  }, [value]);
  const empty = () => {
    onChange("");
    search("");
    input.current?.focus();
  };
  const still = frame.disabled || frame.readOnly;
  return (
    <Framed {...frame}>
      {({ shared }) => (
        <span className="vui-search">
          <Icon name="search" />
          <input
            {...shared}
            {...AS_TYPED}
            ref={input}
            type="search"
            autoComplete="off"
            enterKeyHint="search"
            placeholder={frame.labelHidden ? words.search : undefined}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") search(value);
              if (event.key !== "Escape" || value === "" || still) return;
              // What is around it, such as a dialog, stays open.
              event.preventDefault();
              empty();
            }}
          />
          {value !== "" && !still && (
            <button type="button" aria-label={words.emptySearch} onClick={empty}>
              <Icon name="close" />
            </button>
          )}
        </span>
      )}
    </Framed>
  );
}

// --- Numbers ------------------------------------------------------------------------------------

export interface NumberFieldProps extends AnyField {
  /** `undefined` is something that is not a number, or that is outside the limits. */
  value: Filled<number>;
  onChange(value: Filled<number>): void;
  /** With `false`, it may have decimals. An amount is a `DecimalField`. */
  whole?: boolean;
  min?: number;
  max?: number;
}

/** A number. It is written with the decimal sign of the language, and nothing is guessed. */
export function NumberField(props: NumberFieldProps) {
  const { value, onChange, whole = true, min, max, ...frame } = props;
  const field: FieldMeta = { type: whole ? "int" : "float", constraints: { min, max } };
  const { state, onState, own, onLeave } = useWritten(value, onChange, field);
  return (
    <Framed {...frame} own={own} onLeave={onLeave}>
      {({ shared }) => (
        <NumberInput shared={shared} whole={whole} state={state} onState={onState} />
      )}
    </Framed>
  );
}

export interface DecimalFieldProps extends AnyField {
  /** A text such as "1250.50", as the service has it. `undefined` is something that is no number. */
  value: Filled<string>;
  onChange(value: Filled<string>): void;
  /** How many decimals the value has. */
  scale: number;
  min?: string;
  max?: string;
}

/** An amount. It is a text all the way, and never a number in the browser: every digit is kept. */
export function DecimalField(props: DecimalFieldProps) {
  const { value, onChange, scale, min, max, ...frame } = props;
  const field: FieldMeta = { type: "decimal", scale, constraints: { min, max } };
  const { state, onState, own, onLeave } = useWritten(value, onChange, field);
  return (
    <Framed {...frame} own={own} onLeave={onLeave}>
      {({ shared }) => (
        <NumberInput shared={shared} whole={scale === 0} state={state} onState={onState} />
      )}
    </Framed>
  );
}

// --- Choices ------------------------------------------------------------------------------------

/** One thing to choose. */
export interface ChoiceOf<V extends string = string> {
  value: V;
  label: Text;
  /** Such as "#2f8a45". */
  color?: string | null;
}

/** One thing to choose where all of them are seen, and there is room to say more. */
export interface ShownChoice<V extends string = string> extends ChoiceOf<V> {
  help?: Text;
  disabled?: boolean;
}

/** Choices in the language of the user. */
function useSaid<C extends ShownChoice>(choices: readonly C[]) {
  const { t } = useBase();
  return choices.map(({ value, label, color, help, disabled }) => ({
    value: value as string,
    label: t(label),
    color,
    help: help === undefined ? undefined : t(help),
    disabled,
  }));
}

export interface SelectProps<V extends string = string> extends AnyField {
  choices: readonly ChoiceOf<V>[];
  value: V | null;
  onChange(value: NoInfer<V> | null): void;
}

/** One among a few, in a list that opens. Among many, use a `Combobox`. */
export function Select<V extends string>(props: SelectProps<V>) {
  const { choices, value, onChange, ...frame } = props;
  const said = useSaid(choices);
  return (
    <Framed {...frame}>
      {({ shared }) => (
        <SelectInput
          shared={shared}
          found={TYPED}
          choices={said}
          value={value ?? ""}
          onValue={(next) => onChange(next === "" ? null : (next as V))}
          canBeEmpty={!frame.required}
        />
      )}
    </Framed>
  );
}

export interface ComboboxProps<V extends string = string> extends AnyField {
  /** `null` while they are on their way. */
  choices: readonly ChoiceOf<V>[] | null;
  value: V | null;
  onChange(value: NoInfer<V> | null): void;
}

/** One among many: the user searches in the labels, or goes through the list. */
export function Combobox<V extends string>(props: ComboboxProps<V>) {
  const { choices, value, onChange, ...frame } = props;
  const said = useSaid(choices ?? []);
  // What the user searches for is no value, and is nobody else's to know.
  const [search, setSearch] = useState<unknown>(null);
  const waits = choices === null;
  const found: Choices = { ...TYPED, choices: said, loading: waits, done: !waits };
  return (
    <Framed {...frame}>
      {({ shared }) => (
        <ComboInput
          id={shared.id}
          shared={shared}
          found={found}
          state={search ?? value ?? ""}
          onState={(next) => {
            setSearch(isSearch(next) ? next : null);
            if (!isSearch(next) && next !== (value ?? ""))
              onChange(next === "" ? null : (next as V));
          }}
          canBeEmpty={!frame.required}
          none={!frame.required}
          restores
        />
      )}
    </Framed>
  );
}

export interface CheckboxProps extends AnyField {
  value: boolean;
  onChange(value: boolean): void;
}

function Ticked({ asSwitch, value, onChange, ...frame }: CheckboxProps & { asSwitch?: boolean }) {
  const { t } = useBase();
  return (
    <Framed {...frame} beside>
      {({ shared, labelledBy }) => {
        const { "aria-required": required, ...rest } = shared;
        return (
          <label id={labelledBy} className="vui-check" htmlFor={shared.id}>
            <TickInput
              // A switch is always on or off, so nothing more can be needed of it.
              shared={asSwitch ? rest : { ...rest, "aria-required": required }}
              asSwitch={asSwitch}
              checked={value}
              onChecked={onChange}
            />
            <span>{t(frame.label)}</span>
          </label>
        );
      }}
    </Framed>
  );
}

/** Yes or no, for what is sent with the rest of a form. */
export function Checkbox(props: CheckboxProps) {
  return <Ticked {...props} />;
}

/** On or off, for what is so from the moment it is pressed. */
export function Switch(props: Omit<CheckboxProps, "required">) {
  return <Ticked {...props} asSwitch />;
}

export interface CheckboxGroupProps<V extends string = string> extends AnyField {
  choices: readonly ShownChoice<V>[];
  value: readonly V[];
  onChange(value: NoInfer<V>[]): void;
}

/** Several among a few, where all of them are seen. Among many, use a `MultiSelect`. */
export function CheckboxGroup<V extends string>(props: CheckboxGroupProps<V>) {
  const { choices, value, onChange, ...frame } = props;
  const said = useSaid(choices);
  return (
    <Framed {...frame} several>
      {(names) => (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own.
        <div
          id={names.id}
          className="vui-many"
          role="group"
          aria-labelledby={names.labelledBy}
          aria-describedby={names.describedBy}
        >
          <CheckList
            id={names.id}
            choices={said}
            value={value}
            onToggle={(one, on) => {
              // They are in the order of the choices, whichever was pressed first.
              const next = choices.map((choice) => choice.value as string);
              const has = (v: string) => (v === one ? on : value.includes(v as V));
              onChange(next.filter(has) as V[]);
            }}
            disabled={frame.disabled}
            readOnly={frame.readOnly}
          />
        </div>
      )}
    </Framed>
  );
}

export interface RadioGroupProps<V extends string = string> extends AnyField {
  choices: readonly ShownChoice<V>[];
  value: V | null;
  onChange(value: NoInfer<V>): void;
}

function OneOfFew<V extends string>(props: RadioGroupProps<V> & { look: string; each: string }) {
  const { choices, value, onChange, look, each, ...frame } = props;
  const said = useSaid(choices);
  return (
    <Framed {...frame} several>
      {(names) => (
        <div
          id={names.id}
          className={look}
          role="radiogroup"
          aria-labelledby={names.labelledBy}
          aria-describedby={names.describedBy}
          aria-invalid={names.invalid || undefined}
          aria-required={frame.required || undefined}
          aria-readonly={frame.readOnly || undefined}
        >
          <RadioList
            id={names.id}
            className={each}
            choices={said}
            value={value ?? ""}
            onValue={(next) => onChange(next as V)}
            disabled={frame.disabled}
            readOnly={frame.readOnly}
          />
        </div>
      )}
    </Framed>
  );
}

/** One among a few, where all of them are seen, each with what it means when that is needed. */
export function RadioGroup<V extends string>(props: RadioGroupProps<V>) {
  return <OneOfFew {...props} look="vui-many" each="vui-check" />;
}

export interface SegmentedControlProps<V extends string = string> extends AnyField {
  /** From two to five, with short names. */
  choices: readonly Omit<ShownChoice<V>, "help">[];
  value: V;
  onChange(value: NoInfer<V>): void;
}

/** One of two to five, beside each other: for how something is shown, such as a day or a week. */
export function SegmentedControl<V extends string>(props: SegmentedControlProps<V>) {
  return <OneOfFew {...props} look="vui-segments" each="vui-segment" />;
}

// --- Dates and times ----------------------------------------------------------------------------

interface AnyDate extends AnyField, DayLimits {
  /** The numbers of the weeks. Without it, they are there when a week starts on a Monday. */
  weekNumbers?: boolean;
  /** The day it is, on a page without a service. Inside the app the service has said it. */
  today?: string | null;
}

export interface DateFieldProps extends AnyDate {
  /** A day such as "2027-01-15". `undefined` is half a date, or a day that cannot be chosen. */
  value: Filled<string>;
  onChange(value: Filled<string>): void;
}

const DATE: FieldMeta = { type: "date" };

/** A date: write it, or choose it in a calendar. */
export function DateField(props: DateFieldProps) {
  const { value, onChange, min, max, closed, weekNumbers, today, ...frame } = props;
  const limits = { min, max, closed };
  const written = useWritten(value, onChange, DATE, (day) => wrongDay(day, limits));
  return (
    <Framed {...frame} own={written.own} onLeave={written.onLeave}>
      {({ shared }) => (
        <DayInput
          shared={shared}
          state={written.state}
          onState={written.onState}
          canBeEmpty={!frame.required}
          limits={limits}
          weekNumbers={weekNumbers}
          today={today}
        />
      )}
    </Framed>
  );
}

/** A first and a last day. Each is as the value of a `DateField`. */
export interface DateRange {
  from: Filled<string>;
  to: Filled<string>;
}

export interface DateRangeFieldProps extends AnyDate {
  value: DateRange;
  onChange(value: DateRange): void;
}

/** A first and a last day, in one calendar. That the last one is not before the first is checked. */
export function DateRangeField(props: DateRangeFieldProps) {
  const { value, onChange, min, max, closed, weekNumbers, today, ...frame } = props;
  const { words } = useBase();
  const limits = { min, max, closed };
  const check = (day: string) => wrongDay(day, limits);
  // Both may change at once, and the page hears of it once.
  const next = useRef(value);
  next.current = value;
  const say = (name: "from" | "to") => (day: Filled<string>) => {
    next.current = { ...next.current, [name]: day };
  };
  const from = useWritten(value.from, say("from"), DATE, check);
  const to = useWritten(value.to, say("to"), DATE, check);
  const turned = Boolean(value.from && value.to && value.to < value.from);
  return (
    <Framed
      {...frame}
      several
      own={from.own ?? to.own ?? (turned ? words.wrongOrder : null)}
      onLeave={() => {
        from.onLeave();
        to.onLeave();
      }}
    >
      {(names) => (
        <RangeInput
          id={names.id}
          labelledBy={names.labelledBy}
          describedBy={names.describedBy}
          invalid={{
            from: from.own !== null || (names.invalid && to.own === null && !turned),
            to: to.own !== null || turned || (names.invalid && from.own === null),
          }}
          state={{ from: from.state, to: to.state }}
          onState={(state) => {
            if (!same(state.from, from.state)) from.onState(state.from);
            if (!same(state.to, to.state)) to.onState(state.to);
            if (!same(next.current, value)) onChange(next.current);
          }}
          limits={limits}
          weekNumbers={weekNumbers}
          today={today}
          required={frame.required}
          disabled={frame.disabled}
          readOnly={frame.readOnly}
        />
      )}
    </Framed>
  );
}

const TIME: FieldMeta = { type: "time" };

export interface TimeFieldProps extends AnyField {
  /** A time of the day such as "08:30", or "08:30:15". `undefined` is half a time. */
  value: Filled<string>;
  onChange(value: Filled<string>): void;
}

/** A time of the day, in the field of the browser. */
export function TimeField({ value, onChange, ...frame }: TimeFieldProps) {
  // The browser leaves out seconds that are zero. A time that is put back goes back as it was.
  const show = (time: string | null) => time?.replace(/^(\d\d:\d\d):00(\.0+)?$/, "$1") ?? "";
  const { state, onState, own, onLeave } = useWritten(value, onChange, TIME, undefined, show);
  return (
    <Framed {...frame} own={own} onLeave={onLeave}>
      {({ shared }) => (
        <Clocked {...frame} shared={shared} type="time" state={state} onState={onState} />
      )}
    </Framed>
  );
}

export interface DateTimeFieldProps extends AnyField {
  /**
   * A moment such as "2027-01-15T09:30:00Z". It is shown in the time zone of the user. One that is
   * not changed, or is put back, is the same text as it was. `undefined` is half a moment, or one
   * that there is none of, since the clocks are moved past it.
   */
  value: Filled<string>;
  onChange(value: Filled<string>): void;
}

const MOMENT: FieldMeta = { type: "timestamp" };

/** A date and a time, in the field of the browser. */
export function DateTimeField({ value, onChange, ...frame }: DateTimeFieldProps) {
  const { state, onState, own, onLeave } = useWritten(value, onChange, MOMENT);
  return (
    <Framed {...frame} own={own} onLeave={onLeave}>
      {({ shared }) => (
        <Clocked {...frame} shared={shared} type="datetime-local" state={state} onState={onState} />
      )}
    </Framed>
  );
}

function Clocked(props: {
  shared: SharedProps;
  type: "time" | "datetime-local";
  state: unknown;
  onState(state: unknown): void;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}) {
  const { shared, type, state, onState, required, disabled, readOnly } = props;
  const input = <ClockInput {...shared} type={type} state={state} onState={onState} />;
  if (required) return input;
  return (
    <Clearable
      id={shared.id}
      filled={state !== "" && !disabled && !readOnly}
      onClear={() => onState("")}
    >
      {input}
    </Clearable>
  );
}
