// A screen for the options of a choice set: who manages the set adds, renames, orders and archives.
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Dot, OptionBadge } from "./badges.tsx";
import { useBase } from "./base.tsx";
import { Badge, Button, ButtonGroup, IconButton, Skeleton } from "./basic.tsx";
import { AS_TYPED } from "./combobox.tsx";
import { type Option, useOptions, useShown, useTheirs, useUi } from "./context.tsx";
import {
  errorCode,
  fieldErrorText,
  fill,
  inputErrors,
  isColor,
  lengthOf,
  mistakeText,
  orderChanges,
  suggestKey,
} from "./core.ts";
import { type AnyField, Framed } from "./framed.tsx";
import { Failure, Field, focusField } from "./inputs.tsx";
import { useLeaveGuard } from "./leave.tsx";
import { Dialog } from "./overlay.tsx";
import { isPart, Listed } from "./rights.tsx";
import { Waiting } from "./values.tsx";

// --- The colour ---------------------------------------------------------------------------------

/** Ready colours. Each can be told from the page in light and in dark. */
export const COLORS = {
  red: "#d8575c",
  orange: "#cf630f",
  yellow: "#a97a00",
  green: "#32944a",
  teal: "#159094",
  blue: "#4881db",
  purple: "#9c6ad6",
  grey: "#7b838d",
} as const;

export interface ColorFieldProps extends Omit<AnyField, "readOnly"> {
  /** `#` and six hexadecimal digits, or `null` for no colour. */
  value: string | null;
  /** What the user chose, or has written so far: see `onChange` of a field. */
  onChange(value: string | null): void;
}

/**
 * A colour: one of a few that are ready, or one that the user writes. What is written is given on
 * as it is, and is an error at the field until it is a colour. It is never used in a style before.
 */
export function ColorField({ value, onChange, ...frame }: ColorFieldProps) {
  const { words } = useBase();
  // The text is an error when the user has left it, and not for each letter on the way.
  const [left, setLeft] = useState(value !== null && !isColor(value));
  const wrong = left && value !== null && !isColor(value);
  const chosen = value?.toLowerCase() ?? null;
  // What the page says is wrong comes before what is seen here.
  const given = Array.isArray(frame.error) ? frame.error.length > 0 : Boolean(frame.error);
  return (
    <Framed {...frame} error={wrong && !given ? words.badColor : frame.error} several>
      {(names) => (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset has a look and a name of its own.
        <div
          id={names.id}
          className="vui-color"
          role="group"
          aria-labelledby={names.labelledBy}
          aria-describedby={names.describedBy}
        >
          <div className="vui-swatches">
            {[null, ...Object.entries(COLORS)].map((ready) => {
              const name = ready ? words[ready[0] as keyof typeof COLORS] : words.noColor;
              const color = ready ? ready[1] : null;
              return (
                <label key={name} className="vui-swatch">
                  <input
                    type="radio"
                    name={`${names.id}-ready`}
                    checked={chosen === color}
                    disabled={frame.disabled}
                    onChange={() => {
                      setLeft(false);
                      onChange(color);
                    }}
                  />
                  <Dot color={color} />
                  <span>{name}</span>
                </label>
              );
            })}
          </div>
          <label className="vui-own-color">
            <span>{words.ownColor}</span>
            <span className="vui-adding">
              <input
                {...AS_TYPED}
                type="text"
                value={value ?? ""}
                disabled={frame.disabled}
                aria-invalid={names.invalid || undefined}
                aria-describedby={names.describedBy}
                onChange={(event) => onChange(event.target.value.trim() || null)}
                onBlur={() => setLeft(true)}
              />
              <Dot color={value} />
            </span>
          </label>
        </div>
      )}
    </Framed>
  );
}

// --- The set ------------------------------------------------------------------------------------

/**
 * All the options of a choice set, also the archived ones, for who manages it. It is not there when
 * the service says that the caller does not. An option is never deleted: rows still refer to it.
 */
export const ChoiceSet = /* @__PURE__ */ isPart(
  function ChoiceSet({ set }: { set: string }) {
    return (
      <Listed list="choice_sets" name={set} waiting={<Waiting />}>
        <Manager key={set} set={set} />
      </Listed>
    );
  },
  ({ set }: { set: string }) => ({ kind: "choice_sets", name: set }),
);

/** The longest label and the longest key that the service takes. */
const MOST_LABEL = 200;
const MOST_KEY = 60;

function useChanges() {
  const { client, refresh, rights } = useUi();
  const { create, update } = client.options;
  if (!create || !update) {
    throw new Error("<ChoiceSet> needs `options.create` and `options.update` of the client.");
  }
  /** Sends one change. Everything on the screen that may show an option is then asked again. */
  const done = async <T,>(request: Promise<T>): Promise<T> => {
    try {
      const answer = await request;
      refresh();
      return answer;
    } catch (error) {
      rights.refused(error);
      throw error ?? new Error("failed");
    }
  };
  return { create: create.bind(client.options), update: update.bind(client.options), done };
}

function Manager({ set }: { set: string }) {
  const ui = useUi();
  const { words } = ui;
  const read = useOptions(set, true);
  const { update, done } = useChanges();
  const [adding, setAdding] = useTheirs(false);
  const [editing, setEditing] = useTheirs<Option | null>(null);
  const [busy, setBusy] = useTheirs<string | null>(null);
  const [failed, setFailed] = useTheirs<{ id: string; error: unknown } | null>(null);
  const given = read.data ?? [];

  // The order the user has asked for. It is shown at once, and sent as one change after the other.
  const [order, setOrder] = useState<readonly string[] | null>(null);
  const [said, setSaid] = useState("");
  const wanted = useRef<readonly string[] | null>(null);
  const places = useRef(new Map<string, number>());
  const sending = useRef(false);
  const list = useRef<HTMLOListElement>(null);
  const pressed = useRef<{ id: string; way: "up" | "down" } | null>(null);
  useEffect(() => {
    if (sending.current) return;
    places.current.clear();
    setOrder(null);
  }, [read.data]);
  const items = order
    ? [...given].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    : given;
  const total = items.length;

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setFailed(null);
    let at = "";
    try {
      // The user may ask for another order while one is on its way.
      while (wanted.current) {
        const now = given.map((one) => ({
          ...one,
          sort_order: places.current.get(one.id) ?? one.sort_order,
        }));
        const [next] = orderChanges(now, wanted.current);
        if (!next) break;
        at = next.id;
        await update(set, next);
        places.current.set(next.id, next.sort_order);
      }
      await done(Promise.resolve());
    } catch (error) {
      // The order is again the one the service has.
      setOrder(null);
      setSaid("");
      setFailed({ id: at, error: error ?? new Error("failed") });
      ui.rights.refused(error);
      ui.refresh();
    } finally {
      sending.current = false;
      wanted.current = null;
    }
  };
  const move = (option: Option, from: number, way: "up" | "down") => {
    const to = from + (way === "up" ? -1 : 1);
    const ids = items.map((one) => one.id);
    ids.splice(from, 1);
    ids.splice(to, 0, option.id);
    pressed.current = { id: option.id, way };
    wanted.current = ids;
    setOrder(ids);
    setSaid(fill(words.placed, { name: option.label, n: to + 1, total }));
    void send();
  };
  // A row that is moved in the page loses the keyboard. The button that moved it gets it back.
  useLayoutEffect(() => {
    const last = pressed.current;
    pressed.current = null;
    if (!last) return;
    const row = items.findIndex((one) => one.id === last.id);
    const moved = list.current?.querySelectorAll<HTMLElement>(`[data-move="${last.way}"]`)[row];
    moved?.focus();
  }, [order]);

  const setActive = async (option: Option, active: boolean) => {
    if (busy !== null) return;
    setBusy(option.id);
    setFailed(null);
    try {
      await done(update(set, { id: option.id, active }));
      if (active) {
        ui.announce(`${words.broughtBack}: ${option.label}`);
        return;
      }
      ui.announce(null);
      undo.current = notify({
        text: `${words.archived}: ${option.label}`,
        tone: "success",
        action: {
          label: words.undo,
          onAction: () => {
            done(update(set, { id: option.id, active: true })).then(
              () => ui.announce(`${words.broughtBack}: ${option.label}`),
              (error) => ui.report(`${words.bringBack}: ${option.label}`, error),
            );
          },
        },
      });
    } catch (error) {
      setFailed({ id: option.id, error });
    } finally {
      setBusy(null);
    }
  };
  const { notify } = useBase();
  // One way back at a time: what was archived last.
  const undo = useRef<(() => void) | null>(null);
  const archive = (option: Option) => {
    undo.current?.();
    undo.current = null;
    void setActive(option, option.active === false);
  };

  return (
    <div className="vui-choice-set" aria-busy={read.loading || undefined}>
      {read.loading && <Waiting quiet />}
      {read.data === null && read.loading && <Skeleton quiet />}
      {read.error !== null && <Failure error={read.error} onRetry={read.retry} />}
      {read.data !== null && total === 0 && <p className="vui-empty">{words.noOptions}</p>}
      {total > 0 && (
        <ol ref={list} className="vui-options">
          {items.map((option, index) => (
            <li key={option.id} className={option.active ? undefined : "vui-archived"}>
              <span className="vui-option-name">
                <OptionBadge label={option.label} color={option.color} />
                {option.key !== undefined && <code className="vui-muted">{option.key}</code>}
                {!option.active && <Badge text={words.archived} tone="warning" />}
              </span>
              <ButtonGroup label={option.label}>
                <IconButton
                  icon="up"
                  size="small"
                  label={`${words.moveUp}: ${option.label}`}
                  data-move="up"
                  disabled={index === 0 ? words.isFirst : false}
                  onClick={() => move(option, index, "up")}
                />
                <IconButton
                  icon="down"
                  size="small"
                  label={`${words.moveDown}: ${option.label}`}
                  data-move="down"
                  disabled={index === total - 1 ? words.isLast : false}
                  onClick={() => move(option, index, "down")}
                />
                <IconButton
                  icon="edit"
                  size="small"
                  label={`${words.edit}: ${option.label}`}
                  aria-haspopup="dialog"
                  onClick={() => setEditing(option)}
                />
                <IconButton
                  icon={option.active ? "archive" : "refresh"}
                  size="small"
                  label={`${option.active ? words.archive : words.bringBack}: ${option.label}`}
                  busy={busy === option.id}
                  onClick={() => archive(option)}
                />
              </ButtonGroup>
              {failed?.id === option.id && <Failure size="small" error={failed.error} />}
            </li>
          ))}
        </ol>
      )}
      <span className="vui-hidden" role="status">
        {said}
      </span>
      {read.data !== null && (
        <Button
          icon="add"
          label={words.newOption}
          aria-haspopup="dialog"
          onClick={() => setAdding(true)}
        />
      )}
      {adding && <AddOption set={set} options={given} onClose={() => setAdding(false)} />}
      {editing && <EditOption set={set} option={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

// --- One option ---------------------------------------------------------------------------------

/** What is wrong with a label before it is sent, in the words of the renderer. */
function useLabelErrors() {
  const ui = useUi();
  return (label: string): string[] => {
    if (label.trim() === "") return [ui.words.needed];
    if (lengthOf(label.trim()) <= MOST_LABEL) return [];
    return [mistakeText({ limit: "tooLong", n: MOST_LABEL }, ui)];
  };
}

/**
 * The dialog with the fields of an option: one request at a time, and its error. The answer may
 * come after the user has closed it. It then closes nothing, and an error is said where they are.
 */
function OptionForm(props: {
  title: string;
  /** What is said to have failed, when the dialog is closed by then. */
  what: string;
  submit: string;
  /** What the fields hold, and what they hold when nothing is typed. */
  held: readonly unknown[];
  first: readonly unknown[];
  /** Gives what sends it, or `null` when there is nothing to send, or something is wrong. */
  send(): (() => Promise<unknown>) | null;
  /** The field the keyboard goes to, when something is wrong with one. */
  wrong(): string | undefined;
  /** What is said above the button: nothing for an error that is said at a field. */
  error: unknown;
  /** The last answer, also when its error is said at a field. */
  answer: unknown;
  setError(error: unknown): void;
  /** The inputs that have a field, which say their own errors. */
  inputs: readonly string[];
  onClose(): void;
  children: ReactNode;
}) {
  const ui = useUi();
  // What is on its way, as the fields held it. It is not lost when the user leaves.
  const [sent, setSent] = useState<string | null>(null);
  const held = JSON.stringify(props.held);
  const typed = held !== (sent ?? JSON.stringify(props.first));
  const latest = useRef(typed);
  latest.current = typed;
  const leave = useLeaveGuard(typed, null);
  const shown = useShown();
  const busy = sent !== null;
  const [checked, setChecked] = useState(0);
  const running = useRef(false);
  const { error } = props;
  const wrong = useRef(props.wrong);
  wrong.current = props.wrong;
  useEffect(() => {
    const field = checked > 0 ? wrong.current() : undefined;
    if (field) focusField(field);
  }, [checked, props.answer]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (running.current) return;
    setChecked((n) => n + 1);
    const request = props.send();
    if (!request) return;
    running.current = true;
    setSent(held);
    props.setError(null);
    await follow(request);
    running.current = false;
    setSent(null);
  };
  const follow = async (request: () => Promise<unknown>) => {
    try {
      await request();
      ui.announce(`${ui.words.done}: ${props.submit}`);
      // What was typed while it ran was not sent, and stays.
      if (shown.current && !latest.current) props.onClose();
    } catch (failure) {
      if (shown.current) props.setError(failure);
      else ui.report(props.what, failure, () => void follow(request));
    }
  };
  const errors = inputErrors(error);
  const others = errors.filter((one) => !props.inputs.includes(one.field));
  return (
    <Dialog open onClose={() => leave(props.onClose)} title={props.title}>
      <form className="vui-form" noValidate onSubmit={submit} aria-busy={busy || undefined}>
        {props.children}
        {others.length > 0 && (
          <ul className="vui-error" role="alert">
            {others.map((one, index) => (
              <li key={`${index} ${one.field}`}>{fieldErrorText(one, undefined, ui)}</li>
            ))}
          </ul>
        )}
        {error !== null && errors.length === 0 && <Failure error={error} />}
        <Button type="submit" emphasis="primary" label={props.submit} busy={busy} />
      </form>
    </Dialog>
  );
}

const LABEL = { type: "string", constraints: { max_len: MOST_LABEL } };
const KEY = { type: "string", constraints: { max_len: MOST_KEY } };

/** What the service said about one input, and what was found here before it was sent. */
const messagesAt = (ui: ReturnType<typeof useUi>, error: unknown, input: string, own: string[]) => [
  ...own,
  ...inputErrors(error)
    .filter((one) => one.field === input)
    .map((one) => fieldErrorText(one, undefined, ui)),
];

/** The id of the first field that something is wrong with. */
const firstWrong = (errors: Checked, id: string): string | undefined => {
  const input = (["label", "key", "color"] as const).find((name) => errors[name].length > 0);
  // The field of a colour has an id of its own. Its error is read out when it comes.
  return input && input !== "color" ? `${id}-${input}` : undefined;
};

interface Checked {
  label: string[];
  key: string[];
  color: string[];
}
const FINE: Checked = { label: [], key: [], color: [] };

function AddOption(props: { set: string; options: readonly Option[]; onClose(): void }) {
  const ui = useUi();
  const { words } = ui;
  const { create, done } = useChanges();
  const labelErrors = useLabelErrors();
  const [label, setLabel] = useState("");
  // The key follows the label until the user writes one.
  const [own, setOwn] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [errors, setErrors] = useState(FINE);
  const taken = props.options.flatMap((option) => option.key ?? []);
  const key = own ?? suggestKey(label, taken);
  const id = `${useId()}-new`;
  const keyErrors = (): string[] => {
    if (key === "") return [words.needed];
    if (!/^[a-z][a-z0-9_]*$/.test(key)) return [words.badKey];
    if (key.length > MOST_KEY) return [mistakeText({ limit: "tooLong", n: MOST_KEY }, ui)];
    return taken.includes(key) ? [words.taken] : [];
  };
  // An error of the service that is about the key has no field of its own in every version.
  const conflict = errorCode(error) === "UniqueConflict" && inputErrors(error).length === 0;
  const shown: Checked = {
    label: messagesAt(ui, error, "label", errors.label),
    key: [...messagesAt(ui, error, "key", errors.key), ...(conflict ? [words.taken] : [])],
    color: messagesAt(ui, error, "color", errors.color),
  };
  return (
    <OptionForm
      title={words.newOption}
      what={`${words.newOption}: ${label.trim()}`}
      submit={words.add}
      held={[label, own || null, color]}
      first={["", null, null]}
      inputs={["label", "key", "color"]}
      error={conflict ? null : error}
      answer={error}
      setError={setError}
      onClose={props.onClose}
      wrong={() => firstWrong(shown, id)}
      send={() => {
        const found = {
          label: labelErrors(label),
          key: keyErrors(),
          color: color !== null && !isColor(color) ? [words.badColor] : [],
        };
        setErrors(found);
        if (Object.values(found).some((one) => one.length > 0)) return null;
        // A new option comes last.
        const orders = props.options.flatMap((option) => option.sort_order ?? []);
        const option = {
          key,
          label: label.trim(),
          ...(color === null ? {} : { color }),
          ...(orders.length ? { sort_order: Math.max(...orders) + 1 } : {}),
        };
        return () => done(create(props.set, option));
      }}
    >
      <Field
        id={`${id}-label`}
        label={words.label}
        field={LABEL}
        lines="one"
        state={label}
        errors={shown.label}
        onChange={(state) => {
          setLabel(String(state));
          setErrors((now) => ({ ...now, label: [], key: own === null ? [] : now.key }));
        }}
      />
      <Field
        id={`${id}-key`}
        label={words.key}
        help={words.keyHelp}
        field={KEY}
        lines="one"
        state={key}
        errors={shown.key}
        onChange={(state) => {
          setOwn(String(state));
          setError(null);
          setErrors((now) => ({ ...now, key: [] }));
        }}
      />
      <ColorField label={words.color} value={color} onChange={setColor} error={shown.color} />
    </OptionForm>
  );
}

function EditOption(props: { set: string; option: Option; onClose(): void }) {
  const ui = useUi();
  const { words } = ui;
  const { update, done } = useChanges();
  const labelErrors = useLabelErrors();
  const { option } = props;
  // What the service has: what is saved while the user goes on writing is not sent once more.
  const [before, setBefore] = useState({ label: option.label, color: option.color ?? null });
  const [label, setLabel] = useState(before.label);
  const [color, setColor] = useState(before.color);
  const [error, setError] = useState<unknown>(null);
  const [errors, setErrors] = useState(FINE);
  const id = `${useId()}-edit`;
  const shown: Checked = {
    label: messagesAt(ui, error, "label", errors.label),
    key: [],
    color: messagesAt(ui, error, "color", errors.color),
  };
  return (
    <OptionForm
      title={`${words.edit}: ${option.label}`}
      what={`${words.edit}: ${option.label}`}
      submit={words.submit}
      held={[label, color]}
      first={[before.label, before.color]}
      inputs={["label", "color"]}
      error={error}
      answer={error}
      setError={setError}
      onClose={props.onClose}
      wrong={() => firstWrong(shown, id)}
      send={() => {
        // Only what was changed is sent. What was there before, and is not a colour, is left alone.
        const change = {
          ...(label.trim() === before.label ? {} : { label: label.trim() }),
          ...(color === before.color ? {} : { color }),
        };
        const found = {
          ...FINE,
          label: labelErrors(label),
          color:
            color !== before.color && color !== null && !isColor(color) ? [words.badColor] : [],
        };
        setErrors(found);
        if (Object.values(found).some((one) => one.length > 0)) return null;
        if (Object.keys(change).length === 0) {
          props.onClose();
          return null;
        }
        return async () => {
          await done(update(props.set, { id: option.id, ...change }));
          setBefore({ label: label.trim(), color });
        };
      }}
    >
      {option.key !== undefined && (
        <p>
          <span className="vui-label">{words.key}</span> <code>{option.key}</code>
        </p>
      )}
      <Field
        id={`${id}-label`}
        label={words.label}
        field={LABEL}
        lines="one"
        state={label}
        errors={shown.label}
        onChange={(state) => {
          setLabel(String(state));
          setErrors((now) => ({ ...now, label: [] }));
        }}
      />
      <ColorField label={words.color} value={color} onChange={setColor} error={shown.color} />
    </OptionForm>
  );
}
