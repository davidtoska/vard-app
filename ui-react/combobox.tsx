// A field to choose in among many: the user searches, and reads on as they look.
import { type ComponentProps, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Dot } from "./badges.tsx";
import { useBase } from "./base.tsx";
import { FEW, fill, isSearch, matchesSearch, type Search, settled } from "./core.ts";
import { type Closing, useLayer, usePlaced } from "./layers.ts";

/** One thing to choose. */
export interface Choice {
  value: string;
  label: string;
  /** The colour of an option, as the service has it. */
  color?: string | null;
}

/** What an input can be chosen among, and the error when it could not be read. */
export interface Choices {
  /** `null` when the user types the value. */
  choices: Choice[] | null;
  loading: boolean;
  error: unknown;
  /** Every choice has been read. Otherwise `more` reads on. */
  done: boolean;
  more(): void;
  /** Without it, trying again is of no use. */
  retry?(): void;
  /** What to call the one that is chosen, when it is not among the choices. */
  unknown?: string;
}

export const nothing = () => {};
export const TYPED: Choices = {
  choices: null,
  loading: false,
  error: null,
  done: true,
  more: nothing,
  retry: nothing,
};

/** What is typed as it is: nothing corrects it, and nothing makes its first letter a capital. */
export const AS_TYPED = { spellCheck: false, autoCapitalize: "none", autoCorrect: "off" } as const;

/** How many of the choices are shown at first, and how many more each time the user asks. */
const AT_A_TIME = 50;
/** The room that a list of choices takes, when there is so much. */
const LIST_HEIGHT = 320;

/**
 * A field to choose among many: the user searches in the labels, or goes through the list. It can
 * be used when the first choices are there. The next ones are read while the user looks for them,
 * and not before, so the time it takes does not grow with the number of rows.
 *
 * What the user writes is not a value. It is in the state of the input as a `Search`, so that the
 * form knows that nothing is chosen yet.
 */
export function ComboInput(props: {
  id: string;
  shared: ComponentProps<"input">;
  found: Choices;
  /** The values that are not offered: they are chosen already, in a list. */
  taken?: readonly unknown[];
  state: unknown;
  onState(state: string | Search): void;
  canBeEmpty: boolean;
  /** Offers to choose nothing. */
  none?: boolean;
  restores?: boolean;
  /** Something else that is chosen has no name yet: it is read on until it has. */
  unnamed?: boolean;
  /** Backspace in an empty field, for what is chosen before it. */
  onBack?(): void;
}) {
  const { id, found, state, onState, canBeEmpty, taken } = props;
  const ui = useBase();
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [most, setMost] = useState(AT_A_TIME);
  const search = isSearch(state) ? state.search : null;
  const was = String(settled(state) ?? "");
  // While the list is open, the choices stay where they are, and new ones come after them.
  const places = useRef<Map<string, number> | null>(null);
  const given = found.choices ?? [];
  if (!open) places.current = null;
  else {
    places.current ??= new Map();
    for (const { value } of given) {
      if (!places.current.has(value)) places.current.set(value, places.current.size);
    }
  }
  const placed = places.current;
  const ordered = placed
    ? [...given].sort((a, b) => placed.get(a.value)! - placed.get(b.value)!)
    : given;
  const all = ordered.filter((choice) => !taken?.includes(choice.value));
  const chosen = was === "" ? undefined : all.find((choice) => choice.value === was);
  const matching = search?.trim() ? all.filter((c) => matchesSearch(c.label, search)) : all;
  const offered =
    props.none && !search?.trim() ? [{ value: "", label: ui.words.none }, ...matching] : matching;
  const shown = offered.slice(0, most);
  const current = open ? shown[active] : undefined;

  // More is read only for the user: to fill the list they look in, and to name what is chosen.
  const unnamed = was !== "" && !chosen;
  const wants =
    !found.done && ((open && offered.length <= most) || unnamed || props.unnamed === true);
  const { loading, error, more } = found;
  useEffect(() => {
    if (wants && !loading && error === null) more();
  }, [wants, loading, error, all.length]);

  const show = () => {
    const at = search?.trim() ? 0 : offered.findIndex((choice) => choice.value === was);
    setActive(at);
    setMost(Math.max(AT_A_TIME, at + AT_A_TIME));
    setOpen(true);
  };
  const further = () => {
    if (offered.length >= most) setMost(most + AT_A_TIME);
  };
  const choose = (choice: Choice) => {
    setOpen(false);
    onState(choice.value);
  };
  const leave = () => {
    setOpen(false);
    if (search === null) return;
    const text = search.trim().toLowerCase();
    // Who writes the whole label has chosen, when it can only be that one.
    const exact = text && found.done ? all.filter((c) => c.label.toLowerCase() === text) : [];
    if (exact.length === 1) onState(exact[0]!.value);
    else if (text === "" || props.restores) onState(was);
  };
  /** Escape: what is chosen is as it was. */
  const restore = () => {
    setOpen(false);
    if (search !== null) onState(was);
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    // The key belongs to the one who writes the letters, such as in Japanese.
    if (event.nativeEvent?.isComposing || props.shared.readOnly) return;
    if (event.key === "Backspace" && text === "" && props.onBack) {
      event.preventDefault();
      setOpen(false);
      props.onBack();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        show();
        return;
      }
      const to = active + (event.key === "ArrowDown" ? 1 : -1);
      if (to >= shown.length - 1) further();
      setActive(Math.max(0, Math.min(to, shown.length - 1)));
    } else if (event.key === "Enter" && current) {
      // Enter chooses here. It sends the form when the list is closed.
      event.preventDefault();
      choose(current);
    } else if (event.key === "Escape" && (open || search !== null)) {
      event.preventDefault();
      restore();
    }
  };

  // The list is above everything else, also outside a table that cuts off what is wider than it.
  useLayer(open, popup, input, (how: Closing) => {
    // A press outside takes the keyboard from the field, and that is what closes the list.
    if (how === "escape") restore();
  });
  usePlaced(open, popup, input, { sameWidth: true, most: LIST_HEIGHT });
  const currentId = current ? `${id}-choice-${active}` : undefined;
  useEffect(() => {
    if (currentId) document.getElementById(currentId)?.scrollIntoView?.({ block: "nearest" });
  }, [currentId]);

  const waiting = loading || (!found.done && error === null);
  const text = search ?? chosen?.label ?? "";
  // What is chosen and has no name is said where the name would be: an id is of no use.
  const placeholder = unnamed
    ? (found.unknown ?? (waiting ? "…" : ui.words.notAvailable))
    : undefined;
  const label = props.shared["aria-labelledby"] ?? `${id}-label`;
  const said = !open
    ? ""
    : offered.length === 0
      ? waiting
        ? ui.words.waiting
        : ui.words.noMatch
      : fill(ui.words.toChoose, {
          n: `${new Intl.NumberFormat(ui.language).format(matching.length)}${found.done ? "" : "+"}`,
        });
  return (
    <span className="vui-combobox">
      <input
        {...props.shared}
        {...AS_TYPED}
        ref={input}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={currentId}
        aria-busy={loading || undefined}
        placeholder={placeholder}
        value={text}
        onChange={(event) => {
          const { value } = event.target;
          setOpen(true);
          setMost(AT_A_TIME);
          setActive(value.trim() ? 0 : -1);
          onState(value === "" && canBeEmpty ? "" : { search: value, was });
        }}
        onClick={() => {
          if (open || props.shared.readOnly) return;
          show();
          input.current?.select?.();
        }}
        onKeyDown={onKey}
        onBlur={leave}
      />
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: what is pressed in the list does not take the keyboard from the field.
        <div
          ref={popup}
          popover="manual"
          className="vui-choices"
          onMouseDown={(event) => event.preventDefault()}
          onScroll={(event) => {
            const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
            if (scrollTop + clientHeight > scrollHeight - 100) further();
          }}
        >
          <div id={`${id}-list`} role="listbox" aria-labelledby={label}>
            {shown.map((choice, index) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are heard by the field.
              // biome-ignore lint/a11y/useFocusableInteractive: the keyboard stays in the field.
              <div
                key={`${index} ${choice.value}`}
                id={`${id}-choice-${index}`}
                role="option"
                aria-selected={choice.value === was}
                className={index === active ? "vui-choice vui-active" : "vui-choice"}
                onClick={() => choose(choice)}
              >
                <Dot color={choice.color} />
                {choice.label}
              </div>
            ))}
          </div>
          {(offered.length === 0 || waiting) && (
            <p className="vui-muted" aria-hidden="true">
              {waiting ? ui.words.waiting : ui.words.noMatch}
            </p>
          )}
        </div>
      )}
      <span className="vui-hidden" role="status">
        {said}
      </span>
    </span>
  );
}

/**
 * Whether the user searches among the choices. A few are shown in a plain list. A field that has
 * become one to search in stays so: it is not swapped for another while the user is in it.
 */
export function useSearched(found: Choices): boolean {
  const searched = useRef(false);
  const count = found.choices?.length ?? 0;
  if (count > FEW || (count > 0 && !found.done && !found.loading)) searched.current = true;
  return searched.current;
}
