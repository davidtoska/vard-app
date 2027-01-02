// A list of values: what is in it stands as tags, and the user adds to them. The order is the one
// they were added in.
import {
  type ClipboardEvent,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Dot } from "./badges.tsx";
import { button, Icon, useBase } from "./base.tsx";
import { AS_TYPED, type Choice, type Choices, Combobox, TYPED } from "./combobox.tsx";
import {
  type FieldMeta,
  fill,
  isSearch,
  type Mistake,
  mistakeText,
  mostItems,
  numberState,
  numberText,
  settled,
  splitPasted,
  type Text,
  tabKey,
  wrongItem,
} from "./core.ts";

// --- The values that are there ------------------------------------------------------------------

interface Tag {
  label: string;
  color?: string | null;
  wrong?: boolean;
}

/**
 * The values, each with a button that removes it. They are one stop for Tab: the arrow keys, Home
 * and End move between them, and Delete and Backspace remove one.
 */
function Tags(props: {
  tags: readonly Tag[];
  list: RefObject<HTMLUListElement | null>;
  onRemove(index: number): void;
  /** Gives the keyboard to the field the values come from. */
  toField(): void;
  disabled?: boolean;
  labelledBy?: string;
}) {
  const { words } = useBase();
  const { tags, list, toField } = props;
  const [stop, setStop] = useState(0);
  // Where the keyboard goes when the value it was at is gone.
  const next = useRef<number | null>(null);
  const buttons = () => Array.from(list.current?.querySelectorAll<HTMLElement>("button") ?? []);
  useEffect(() => {
    const at = next.current;
    next.current = null;
    if (at === null) return;
    const all = buttons();
    if (all.length === 0) toField();
    else all[Math.min(at, all.length - 1)]?.focus();
  }, [tags.length]);
  const onKey = (event: KeyboardEvent, index: number) => {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      next.current = index;
      props.onRemove(index);
      return;
    }
    if (event.key === "ArrowRight" && index === tags.length - 1) {
      event.preventDefault();
      toField();
      return;
    }
    const to = tabKey(event.key, index, tags.length);
    if (to === null) return;
    event.preventDefault();
    buttons()[to]?.focus();
  };
  if (tags.length === 0) return null;
  const current = Math.min(stop, tags.length - 1);
  return (
    // biome-ignore lint/a11y/noRedundantRoles: a list without marks is not read as one by every browser.
    <ul ref={list} role="list" className="vui-tags" aria-labelledby={props.labelledBy}>
      {tags.map((tag, index) => (
        <li
          key={`${index} ${tag.label}`}
          className={tag.wrong ? "vui-tag vui-wrong" : "vui-tag"}
          data-wrong={tag.wrong || undefined}
        >
          <Dot color={tag.color} />
          <span>{tag.label}</span>
          <button
            type="button"
            aria-label={`${words.remove}: ${tag.label}`}
            disabled={props.disabled}
            tabIndex={index === current ? 0 : -1}
            onFocus={() => setStop(index)}
            onKeyDown={(event) => onKey(event, index)}
            onClick={() => {
              props.onRemove(index);
              toField();
            }}
          >
            <Icon name="close" />
          </button>
        </li>
      ))}
    </ul>
  );
}

const lastOf = (list: RefObject<HTMLUListElement | null>) =>
  Array.from(list.current?.querySelectorAll<HTMLElement>("button") ?? []).at(-1);

/** What the group around the values and their field is called, and what is wrong with it. */
export interface GroupProps {
  id: string;
  labelledBy?: string;
  describedBy?: string;
  invalid?: boolean;
  disabled?: boolean;
}

const groupOf = (props: GroupProps) => ({
  id: props.id,
  className: "vui-many",
  role: "group",
  "aria-labelledby": props.labelledBy,
  "aria-describedby": props.describedBy,
  "aria-invalid": props.invalid || undefined,
});

// --- Values the user writes ---------------------------------------------------------------------

export interface TaggingProps extends GroupProps {
  /** What one value is, with its limits. */
  one: FieldMeta;
  /** What each value holds, as an input does: see `toState`. */
  state: readonly unknown[];
  onChange(state: unknown[]): void;
  /** The most values there can be. */
  most: number;
  /** Each value can only be there once. */
  unique?: boolean;
}

/**
 * Values the user writes. Enter adds one, and so does leaving the field. Several are added when
 * they are pasted. A value that is wrong is stopped at Enter. When it is pasted, or left in the
 * field, it is added and marked: nothing the user wrote goes away without them knowing.
 */
export function Tagging(props: TaggingProps) {
  const { id, one, state, most, disabled } = props;
  const ui = useBase();
  const format = { ...ui, enumLabel: () => undefined };
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [mistake, setMistake] = useState<Mistake | null>(null);
  const [said, setSaid] = useState("");
  const latest = useRef(state);
  latest.current = state;
  const number = ["int", "float", "decimal"].includes(one.type);
  const shown = (value: unknown) =>
    number ? numberText(value, ui.language) : typeof value === "string" ? value : String(value);
  const change = (next: unknown[]) => {
    latest.current = next;
    props.onChange(next);
  };

  const add = (texts: readonly string[], all: boolean): boolean => {
    const before = latest.current;
    const next = [...before];
    const twice: string[] = [];
    for (const part of texts) {
      const value = number ? numberState(part.trim(), ui.language) : part.trim();
      if (value === "") continue;
      if (props.unique && next.includes(value)) {
        twice.push(shown(value));
        continue;
      }
      const wrong =
        wrongItem(value, one) ??
        (next.length >= most ? ({ limit: "tooMany", n: most } as const) : null);
      if (wrong && !all) {
        setMistake(wrong);
        return false;
      }
      next.push(value);
    }
    setMistake(null);
    setSaid(
      twice.length
        ? fill(ui.words.already, { value: twice.join(", ") })
        : fill(ui.words.added, { value: next.slice(before.length).map(shown).join(", ") }),
    );
    if (next.length > before.length) change(next);
    return true;
  };
  const remove = (index: number) => {
    setSaid(fill(ui.words.removed, { value: shown(latest.current[index]) }));
    setMistake(null);
    change(latest.current.filter((_, at) => at !== index));
  };
  const addText = () => {
    if (add([text], false)) setText("");
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    // The key belongs to the one who writes the letters, such as in Japanese.
    if (event.nativeEvent?.isComposing) return;
    // Enter in an empty field sends the form, as in any other.
    if (event.key === "Enter" && text.trim() !== "") {
      event.preventDefault();
      addText();
    } else if ((event.key === "Backspace" || event.key === "ArrowLeft") && text === "") {
      const last = lastOf(list);
      if (!last) return;
      event.preventDefault();
      last.focus();
    }
  };
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const parts = splitPasted(event.clipboardData?.getData("text") ?? "", one.type);
    if (parts.length < 2) return;
    event.preventDefault();
    add(parts, true);
  };
  const wrong = state.map((value) => wrongItem(value, one));
  const first = wrong.findIndex((one) => one !== null);
  const problem =
    mistake !== null
      ? mistakeText(mistake, format, one)
      : first >= 0
        ? fill(ui.words.ofItem, { n: first + 1, text: mistakeText(wrong[first]!, format, one) })
        : null;
  const describedBy = [`${id}-how`, problem ? `${id}-wrong` : "", props.describedBy]
    .filter(Boolean)
    .join(" ");
  return (
    <div {...groupOf(props)}>
      <Tags
        list={list}
        tags={state.map((value, index) => ({ label: shown(value), wrong: wrong[index] !== null }))}
        onRemove={remove}
        toField={() => input.current?.focus()}
        disabled={disabled}
        labelledBy={props.labelledBy}
      />
      <span className="vui-adding">
        <input
          {...(one.type === "string" ? {} : AS_TYPED)}
          ref={input}
          id={`${id}-add`}
          type={one.type === "email" ? "email" : "text"}
          inputMode={one.type === "int" ? "numeric" : number ? "decimal" : undefined}
          autoComplete="off"
          enterKeyHint="enter"
          disabled={disabled}
          aria-labelledby={props.labelledBy}
          aria-describedby={describedBy}
          aria-invalid={props.invalid || problem !== null || undefined}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setMistake(null);
          }}
          onKeyDown={onKey}
          onPaste={onPaste}
          onBlur={() => {
            if (text.trim() !== "") add([text], true);
            setText("");
          }}
        />
        <button
          type="button"
          className={button("normal", true)}
          disabled={disabled}
          onClick={() => {
            if (text.trim() !== "") addText();
            input.current?.focus();
          }}
        >
          {ui.words.add}
        </button>
      </span>
      <span id={`${id}-how`} className="vui-hidden">
        {ui.words.howToAdd}
      </span>
      {problem && (
        <span id={`${id}-wrong`} className="vui-field-error" role="alert">
          {problem}
        </span>
      )}
      <span className="vui-hidden" role="status">
        {said}
      </span>
    </div>
  );
}

// --- Values that are chosen ---------------------------------------------------------------------

export interface PickingProps extends GroupProps {
  found: Choices;
  /** What is chosen, and the `Search` while the user looks for one more. */
  state: readonly unknown[];
  onChange(state: unknown[]): void;
  most: number;
  restores?: boolean;
}

/** Values chosen among many: what is chosen stands as tags, and the user searches for the next. */
export function Picking(props: PickingProps) {
  const { id, found, state, most, disabled } = props;
  const ui = useBase();
  const list = useRef<HTMLUListElement>(null);
  const latest = useRef(state);
  latest.current = state;
  const [full, setFull] = useState(false);
  const [said, setSaid] = useState("");
  const chosen = settled(state) as unknown[];
  const search = state.find(isSearch);
  const choiceOf = (value: unknown) => found.choices?.find((choice) => choice.value === value);
  const named = (value: unknown) =>
    choiceOf(value)?.label ?? (found.loading || !found.done ? "…" : ui.words.notAvailable);
  const shared: ComponentProps<"input"> = {
    id: `${id}-search`,
    disabled,
    "aria-labelledby": props.labelledBy,
    "aria-describedby": props.describedBy,
    "aria-invalid": props.invalid || undefined,
  };
  return (
    <div {...groupOf(props)}>
      <Tags
        list={list}
        tags={chosen.map((value) => ({ label: named(value), color: choiceOf(value)?.color }))}
        disabled={disabled}
        labelledBy={props.labelledBy}
        toField={() => document.getElementById(`${id}-search`)?.focus()}
        onRemove={(index) => {
          const now = settled(latest.current) as unknown[];
          setSaid(fill(ui.words.removed, { value: named(now[index]) }));
          setFull(false);
          props.onChange(now.filter((_, at) => at !== index));
        }}
      />
      <Combobox
        id={`${id}-search`}
        shared={shared}
        found={found}
        taken={chosen}
        unnamed={chosen.some((value) => !choiceOf(value))}
        state={search ?? ""}
        onState={(next) => {
          const kept = settled(latest.current) as unknown[];
          const more = next !== "" && !isSearch(next);
          setFull(more && kept.length >= most);
          if (more && kept.length >= most) {
            props.onChange(kept);
            return;
          }
          if (more) setSaid(fill(ui.words.added, { value: named(next) }));
          props.onChange(next === "" ? kept : [...kept, next]);
        }}
        onBack={() => lastOf(list)?.focus()}
        canBeEmpty
        restores={props.restores}
      />
      {full && (
        <span className="vui-field-error" role="alert">
          {mistakeText({ limit: "tooMany", n: most }, { ...ui, enumLabel: () => undefined })}
        </span>
      )}
      <span className="vui-hidden" role="status">
        {said}
      </span>
    </div>
  );
}

// --- For a screen written by hand ---------------------------------------------------------------

interface AnyList {
  label: Text;
  help?: Text;
  /** What is wrong with the list, such as what the service said. */
  errors?: readonly string[];
  disabled?: boolean;
  /** The most values there can be. The service takes 1000. */
  max?: number;
}

/** The label, the help and the errors of a field that is several. */
export function Labelled(props: {
  label: Text;
  help?: Text;
  errors?: readonly string[];
  children(names: GroupProps): ReactNode;
  disabled?: boolean;
}) {
  const { t } = useBase();
  const id = useId();
  const { help, errors = [] } = props;
  const described = [help ? `${id}-help` : "", errors.length ? `${id}-error` : ""];
  return (
    <div className="vui-field">
      <span id={`${id}-label`} className="vui-label">
        {t(props.label)}
      </span>
      {props.children({
        id,
        labelledBy: `${id}-label`,
        describedBy: described.filter(Boolean).join(" ") || undefined,
        invalid: errors.length > 0,
        disabled: props.disabled,
      })}
      {help !== undefined && (
        <span id={`${id}-help`} className="vui-muted">
          {t(help)}
        </span>
      )}
      {errors.length > 0 && (
        <span id={`${id}-error`} className="vui-field-error" role="alert">
          {errors.map((message, index) => (
            <span key={`${index} ${message}`}>{message}</span>
          ))}
        </span>
      )}
    </div>
  );
}

export interface TagInputProps extends AnyList {
  value: readonly string[];
  onChange(value: string[]): void;
  /** The most characters in each value. */
  maxLength?: number;
  /** Each value can only be there once. Without it, the same one may come twice. */
  unique?: boolean;
}

/** A list of short texts that the user writes, such as the tags of an article. */
export function TagInput({ value, onChange, maxLength, unique, max, ...frame }: TagInputProps) {
  const one: FieldMeta = { type: "string" };
  if (maxLength !== undefined) one.constraints = { max_len: maxLength };
  const most = mostItems({ ...one, constraints: { max_items: max } });
  return (
    <Labelled {...frame}>
      {(names) => (
        <Tagging
          {...names}
          one={one}
          most={most}
          unique={unique}
          state={value}
          onChange={(next) => onChange(next as string[])}
        />
      )}
    </Labelled>
  );
}

export interface MultiSelectProps extends AnyList {
  choices: readonly { value: string; label: Text; color?: string | null }[];
  value: readonly string[];
  onChange(value: string[]): void;
}

/** Several values chosen among the ones there are. The order is the one they were chosen in. */
export function MultiSelect({ choices, value, onChange, max, ...frame }: MultiSelectProps) {
  const { t } = useBase();
  // What the user searches for is no value, and is nobody else's to know.
  const [search, setSearch] = useState<unknown>(null);
  const found: Choices = {
    ...TYPED,
    choices: choices.map((choice): Choice => ({ ...choice, label: t(choice.label) })),
  };
  return (
    <Labelled {...frame}>
      {(names) => (
        <Picking
          {...names}
          found={found}
          most={mostItems({ type: "string", constraints: { max_items: max } })}
          state={search === null ? value : [...value, search]}
          onChange={(next) => {
            setSearch(next.find(isSearch) ?? null);
            const chosen = settled(next) as string[];
            if (JSON.stringify(chosen) !== JSON.stringify(value)) onChange(chosen);
          }}
          restores
        />
      )}
    </Labelled>
  );
}
