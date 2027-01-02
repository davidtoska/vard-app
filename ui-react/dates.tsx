// Dates: a field to write one in, and a calendar to choose one from. Both are in the language of
// the screen, and not in the one of the browser.
import {
  type KeyboardEvent,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { button, Drawing, Today, useBase } from "./base.tsx";
import { AS_TYPED } from "./combobox.tsx";
import { Clearable, ClockInput, type Shared } from "./controls.tsx";
import { fill, type Halves, halvesOf, isUnread, joinHalves, type Text } from "./core.ts";
import {
  addDays,
  addMonths,
  type DayLimits,
  dayForm,
  dayKey,
  firstWeekday,
  isDay,
  readDay,
  sayDay,
  sayMonth,
  weekdays,
  weekOf,
  weeksOf,
  within,
  writeDay,
  wrongDay,
} from "./dates.ts";
import { ICONS } from "./icons.ts";
import { Beside } from "./overlay.tsx";
import { Tooltip } from "./tooltip.tsx";

// --- The calendar -------------------------------------------------------------------------------

const ONE_BACK = "M15 5l-7 7 7 7";
const ONE_ON = "M9 5l7 7-7 7";
const YEAR_BACK = "M12 5l-7 7 7 7M19 5l-7 7 7 7";
const YEAR_ON = "M12 5l7 7-7 7M5 5l7 7-7 7";

/** Said once more for each part: it is a grid because of its role, and not because it is a table. */
const GRID = { role: "grid" } as const;
const CELL = { role: "gridcell" } as const;

interface DaysProps extends DayLimits {
  /** What is chosen: one day, or the first and the last of several. */
  from: string | null;
  to: string | null;
  onPick(day: string): void;
  today: string | null;
  /** Without it, they are there when a week starts on a Monday, which is when they are in use. */
  weekNumbers?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}

/**
 * One month at a time, as a grid. The days are one stop for Tab: the arrow keys move by a day and
 * by a week, Home and End in the week, Page Up and Page Down by a month, and by a year with Shift.
 * A day that cannot be chosen can still be read.
 */
function Days(props: DaysProps) {
  const { from, to, today, min, max, closed, onPick } = props;
  const { language, words } = useBase();
  const id = useId();
  const limits = { min, max, closed };
  const first = firstWeekday(language);
  const grid = useRef<HTMLTableElement>(null);
  // Where nobody has said which day it is, the month of the machine is a place to start, and no more.
  const start = () =>
    within(isDay(from) ? from : (today ?? new Date().toISOString().slice(0, 10)), limits);
  const [at, setAt] = useState(start);
  // Another day was chosen from outside, or the day is known by now: the calendar is at that one.
  const given = `${from} ${today}`;
  const [seen, setSeen] = useState(given);
  if (seen !== given) {
    setSeen(given);
    setAt(start());
  }
  const follows = useRef(false);
  useEffect(() => {
    if (!follows.current) return;
    follows.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-day="${at}"]`)?.focus();
  }, [at]);
  const onKey = (event: KeyboardEvent) => {
    const to = dayKey(event.key, event.shiftKey, at, first);
    if (to === null) return;
    event.preventDefault();
    const next = within(to, limits);
    if (next === at) return;
    follows.current = true;
    setAt(next);
  };
  const way = (name: string, path: string, months: number) => {
    const next = within(addMonths(at, months), limits);
    // There is no month to go to that has a day to choose.
    const ends = next.slice(0, 7) === at.slice(0, 7);
    return (
      <Tooltip text={name} named>
        <button
          type="button"
          className={`${button("normal", true)} vui-icon-button`}
          aria-label={name}
          disabled={props.disabled}
          aria-disabled={ends || undefined}
          onClick={() => !ends && setAt(next)}
        >
          <Drawing path={path} />
        </button>
      </Tooltip>
    );
  };
  const numbers = props.weekNumbers ?? first === 1;
  const still = props.disabled || props.readOnly;
  const canToday = today !== null && !still && wrongDay(today, limits) === null;
  return (
    <div className="vui-days">
      <div className="vui-days-head">
        {way(words.yearBefore, YEAR_BACK, -12)}
        {way(words.monthBefore, ONE_BACK, -1)}
        <strong id={`${id}-month`} aria-live="polite">
          {sayMonth(at, language)}
        </strong>
        {way(words.monthAfter, ONE_ON, 1)}
        {way(words.yearAfter, YEAR_ON, 12)}
      </div>
      <table
        ref={grid}
        {...GRID}
        aria-labelledby={`${id}-month`}
        {...{ "aria-readonly": still || undefined }}
        onKeyDown={onKey}
      >
        <thead>
          <tr>
            {numbers && (
              <th scope="col">
                <span className="vui-hidden">{words.week}</span>
              </th>
            )}
            {weekdays(language, first).map(({ name, short }) => (
              <th key={name} scope="col" abbr={name}>
                <span aria-hidden="true">{short}</span>
                <span className="vui-hidden">{name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(at, first).map((week) => {
            const place = week.findIndex((day) => day !== null);
            const one = week[place]!;
            // It is the Thursday that says which week it is, also in one that starts on a Sunday.
            const number = weekOf(addDays(one, ((4 - first + 7) % 7) - place));
            return (
              <tr key={one}>
                {numbers && (
                  <th scope="row">
                    <span aria-hidden="true">{number}</span>
                    <span className="vui-hidden">{fill(words.weekNumber, { n: number })}</span>
                  </th>
                )}
                {week.map((day, place) => {
                  if (day === null) return <td key={`${place}`} {...CELL} />;
                  const isChosen =
                    day === from ||
                    day === to ||
                    (from !== null && to !== null && day > from && day < to);
                  const wrong = wrongDay(day, limits) !== null;
                  let name = sayDay(day, language);
                  if (day === today) name = fill(words.isToday, { day: name });
                  if (isChosen) name = fill(words.chosenDay, { day: name });
                  if (wrong) name = fill(words.isClosed, { day: name });
                  const ranged = from !== null && to !== null && from !== to;
                  const look = [
                    "vui-day",
                    isChosen && "vui-chosen",
                    ranged && day === from && "vui-first",
                    ranged && day === to && "vui-last",
                    ranged && isChosen && day !== from && day !== to && "vui-between",
                    wrong && "vui-closed-day",
                  ];
                  return (
                    <td key={day} {...CELL} {...{ "aria-selected": isChosen }}>
                      <button
                        type="button"
                        className={look.filter(Boolean).join(" ")}
                        data-day={day}
                        tabIndex={day === at ? 0 : -1}
                        aria-label={name}
                        aria-current={day === today ? "date" : undefined}
                        aria-disabled={wrong || props.readOnly || undefined}
                        disabled={props.disabled}
                        onFocus={() => setAt(day)}
                        onClick={() => {
                          if (!wrong && !still) onPick(day);
                        }}
                      >
                        {Number(day.slice(8))}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {canToday && (
        <button type="button" className={button("normal", true)} onClick={() => onPick(today)}>
          {words.today}
        </button>
      )}
    </div>
  );
}

/** The day at the service, or the one the page gives. */
function useToday(given: string | null | undefined): string | null {
  const today = useContext(Today);
  return given === undefined ? today() : given;
}

export interface CalendarProps extends DayLimits {
  /** What the calendar is for, for a screen reader. */
  label: Text;
  /** The day that is chosen, such as "2027-01-15". */
  value: string | null;
  onChange(day: string): void;
  /** The numbers of the weeks. Without it, they are there when a week starts on a Monday. */
  weekNumbers?: boolean;
  /** The day it is, on a page without a service. Inside the app the service has said it. */
  today?: string | null;
  disabled?: boolean;
  readOnly?: boolean;
}

/** A month to choose a day in, which is always open. For one day in a form, use a `DateField`. */
export function Calendar({ label, value, onChange, today, ...rest }: CalendarProps) {
  const { t } = useBase();
  const now = useToday(today);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own.
    <div className="vui-calendar" role="group" aria-label={t(label)}>
      <Days {...rest} from={value} to={value} today={now} onPick={onChange} />
    </div>
  );
}

// --- The button that opens it -------------------------------------------------------------------

function Opener(props: {
  id: string;
  /** What is chosen now, for a screen reader. */
  said?: string;
  text: string;
  labelledBy: string;
  disabled?: boolean;
  open: boolean;
  setOpen(open: boolean): void;
  anchor: RefObject<HTMLButtonElement | null>;
}) {
  const { id, text, open } = props;
  return (
    <Tooltip text={text} named>
      <button
        ref={props.anchor}
        type="button"
        id={`${id}-open`}
        className={`${button()} vui-icon-button`}
        aria-labelledby={`${id}-open ${props.labelledBy}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id}-days` : undefined}
        disabled={props.disabled}
        onClick={() => props.setOpen(!open)}
      >
        <Drawing path={ICONS.calendar} />
        <span className="vui-hidden">{text}</span>
      </button>
    </Tooltip>
  );
}

/** Where the keyboard starts in a calendar that is opened: at its day, and not at its buttons. */
const AT_DAY = '[data-day][tabindex="0"]';

// --- The field ----------------------------------------------------------------------------------

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A text to write a day in. What it holds is a day, "", or what is written and is no whole day. */
function DayText(props: {
  shared: Shared;
  state: unknown;
  onState(state: unknown): void;
  /** What is not a whole day is first told when the user leaves the field, or presses Enter. */
  patient?: boolean;
  onOpen?(): void;
}) {
  const { shared, state, onState } = props;
  const { language, words } = useBase();
  // What the user writes stays as they write it while they are in the field.
  const [draft, setDraft] = useState<{ text: string; waits?: { over: unknown } } | null>(null);
  const stateOf = (text: string) =>
    text.trim() === "" ? "" : (readDay(text, language) ?? { unread: true as const, text });
  const isMine =
    draft !== null &&
    (same(stateOf(draft.text), state) || (draft.waits && same(draft.waits.over, state)));
  const text = isMine
    ? draft.text
    : isUnread(state)
      ? (state.text ?? "")
      : isDay(state)
        ? writeDay(state, language)
        : typeof state === "string"
          ? state
          : "";
  const write = (next: string) => {
    const found = stateOf(next);
    const waits = props.patient && isUnread(found) ? { over: state } : undefined;
    setDraft({ text: next, waits });
    if (!waits && !same(found, state)) onState(found);
  };
  const settle = () => {
    if (isMine && draft.waits) onState(stateOf(draft.text));
    setDraft(null);
  };
  return (
    <input
      {...shared}
      {...AS_TYPED}
      type="text"
      // A phone shows the digits, and the sign between them is free to choose.
      inputMode="text"
      autoComplete="off"
      placeholder={dayForm(language, words)}
      value={text}
      onChange={(event) => write(event.target.value)}
      onBlur={settle}
      onKeyDown={(event) => {
        if (event.key === "Enter") settle();
        if (event.key !== "ArrowDown" || !props.onOpen || shared.readOnly) return;
        event.preventDefault();
        props.onOpen();
      }}
    />
  );
}

export interface DayInputProps {
  shared: Shared & { id: string };
  state: unknown;
  onState(state: unknown): void;
  canBeEmpty: boolean;
  patient?: boolean;
  limits?: DayLimits;
  today?: string | null;
  weekNumbers?: boolean;
}

/** A date: write it, or choose it in a calendar. */
export function DayInput(props: DayInputProps) {
  const { shared, state, onState, canBeEmpty, limits } = props;
  const { language, words } = useBase();
  const { id, disabled, readOnly } = shared;
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const today = useToday(props.today);
  const day = isDay(state) ? state : null;
  const label = shared["aria-labelledby"] ?? `${id}-label`;
  const close = () => setOpen(false);
  const fields = (
    <span className="vui-with-button">
      <DayText
        shared={shared}
        state={state}
        onState={onState}
        patient={props.patient}
        onOpen={() => setOpen(true)}
      />
      {!readOnly && (
        <Opener
          id={id}
          text={day ? `${words.chooseDate}, ${sayDay(day, language)}` : words.chooseDate}
          labelledBy={label}
          disabled={disabled}
          open={open}
          setOpen={setOpen}
          anchor={anchor}
        />
      )}
      {open && (
        <Beside
          id={`${id}-days`}
          label={words.chooseDate}
          align="end"
          anchor={anchor}
          close={close}
          start={AT_DAY}
        >
          <Days
            {...limits}
            from={day}
            to={day}
            today={today}
            weekNumbers={props.weekNumbers}
            onPick={(picked) => {
              close();
              onState(picked);
            }}
          />
        </Beside>
      )}
    </span>
  );
  if (!canBeEmpty) return fields;
  const filled = state !== "" && !disabled && !readOnly;
  return (
    <Clearable
      id={id}
      labelledBy={shared["aria-labelledby"]}
      filled={filled}
      onClear={() => onState("")}
    >
      {fields}
    </Clearable>
  );
}

// --- A date with a time -------------------------------------------------------------------------

export interface MomentInputProps {
  shared: Shared & { id: string };
  /** Such as "2027-01-15T08:30", in the time zone of the user. */
  state: unknown;
  onState(state: unknown): void;
  canBeEmpty: boolean;
  /** Only one half of it is first told when the user leaves the field, or presses Enter. */
  patient?: boolean;
}

/**
 * A date and a time, in a field each. The date is the same field as for a date alone: the one of the
 * browser for both has the order of the browser, and not the one of the screen around it.
 */
export function MomentInput({ shared, state, onState, canBeEmpty, patient }: MomentInputProps) {
  const { words } = useBase();
  const { id, disabled, readOnly } = shared;
  const label = shared["aria-labelledby"] ?? `${id}-label`;
  /** One half, which nobody has been told of, and what the field held before it. */
  const waits = useRef<{ state: unknown; over: unknown } | null>(null);
  const [, again] = useState(0);
  if (waits.current && !same(waits.current.over, state)) waits.current = null;
  const held = () => (waits.current ? waits.current.state : state);
  const halves = halvesOf(held());
  const set = (half: Partial<Halves>) => {
    const next = joinHalves({ ...halvesOf(held()), ...half });
    waits.current = patient && isUnread(next) ? { state: next, over: state } : null;
    again((n) => n + 1);
    if (!waits.current && !same(next, state)) onState(next);
  };
  const settle = () => {
    if (waits.current) onState(waits.current.state);
  };
  const fields = (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own.
    <span
      className="vui-moment"
      role="group"
      aria-labelledby={label}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) settle();
      }}
      onKeyDown={(event) => event.key === "Enter" && settle()}
    >
      <DayInput
        shared={shared}
        state={halves.day}
        onState={(day) => set({ day })}
        canBeEmpty={false}
      />
      <span id={`${id}-time-label`} className="vui-hidden">
        {words.timeOfDay}
      </span>
      <ClockInput
        {...shared}
        id={`${id}-time`}
        aria-labelledby={`${label} ${id}-time-label`}
        type="time"
        state={halves.time}
        onState={(time) => set({ time })}
      />
    </span>
  );
  if (!canBeEmpty) return fields;
  return (
    <Clearable
      id={id}
      labelledBy={shared["aria-labelledby"]}
      filled={held() !== "" && !disabled && !readOnly}
      onClear={() => {
        waits.current = null;
        onState("");
        again((n) => n + 1);
      }}
    >
      {fields}
    </Clearable>
  );
}

// --- Two dates ----------------------------------------------------------------------------------

export interface RangeStates {
  from: unknown;
  to: unknown;
}

/**
 * A first and a last day, in two fields and one calendar. In the calendar the user chooses one
 * after the other, and nothing is changed before both are chosen.
 */
export function RangeInput(props: {
  id: string;
  labelledBy: string;
  describedBy?: string;
  invalid: { from: boolean; to: boolean };
  state: RangeStates;
  onState(state: RangeStates): void;
  limits: DayLimits;
  today?: string | null;
  weekNumbers?: boolean;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}) {
  const { id, state, onState, disabled, readOnly } = props;
  const { language, words } = useBase();
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState<string | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const today = useToday(props.today);
  const show = (next: boolean) => {
    setFirst(null);
    setOpen(next);
  };
  const from = isDay(state.from) ? state.from : null;
  const to = isDay(state.to) ? state.to : null;
  const end = (name: "from" | "to", label: string) => (
    <span className="vui-range-end">
      <label id={`${id}-${name}-label`} htmlFor={`${id}-${name}`} className="vui-muted">
        {label}
      </label>
      <DayText
        shared={{
          id: `${id}-${name}`,
          disabled,
          readOnly,
          "aria-describedby": props.describedBy,
          "aria-invalid": props.invalid[name] || undefined,
          "aria-required": props.required || undefined,
        }}
        state={state[name]}
        onState={(next) => onState({ ...state, [name]: next })}
        onOpen={() => show(true)}
      />
    </span>
  );
  const chosen = [from, to].flatMap((day) => (day ? [sayDay(day, language)] : [])).join(" – ");
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look of its own.
    <div id={id} className="vui-range" role="group" aria-labelledby={props.labelledBy}>
      {end("from", words.from)}
      {end("to", words.until)}
      {!readOnly && (
        <Opener
          id={id}
          text={chosen ? `${words.chooseDates}, ${chosen}` : words.chooseDates}
          labelledBy={props.labelledBy}
          disabled={disabled}
          open={open}
          setOpen={show}
          anchor={anchor}
        />
      )}
      {open && (
        <Beside
          id={`${id}-days`}
          label={words.chooseDates}
          align="end"
          anchor={anchor}
          close={() => show(false)}
          start={AT_DAY}
        >
          <p className="vui-range-step" role="status">
            {first === null ? words.chooseFirst : words.chooseLast}
          </p>
          <Days
            {...props.limits}
            from={first ?? from}
            to={first ?? to}
            today={today}
            weekNumbers={props.weekNumbers}
            onPick={(picked) => {
              if (first === null) {
                setFirst(picked);
                return;
              }
              show(false);
              // The one that is chosen last may be the first of them.
              onState(picked < first ? { from: picked, to: first } : { from: first, to: picked });
            }}
          />
        </Beside>
      )}
    </div>
  );
}
