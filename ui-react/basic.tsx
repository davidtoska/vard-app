// The small components: buttons, what says how something goes, and what holds other things.
import {
  type ButtonHTMLAttributes,
  Children,
  createContext,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
  useContext,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Below,
  button,
  type Emphasis,
  Heading,
  Icon,
  type Tone,
  ToneMark,
  useBase,
  wraps,
} from "./base.tsx";
import type { Text } from "./core.ts";
import type { IconName } from "./icons.ts";
import { InRowMenu, useRowMenu } from "./row-menu.ts";
import { Tooltip } from "./tooltip.tsx";

// --- Buttons ------------------------------------------------------------------------------------

/** What an element of HTML may be given besides, such as `id`, `name` and `aria-expanded`. */
type Rest = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "className" | "disabled" | "title" | "aria-label" | "aria-disabled" | "aria-busy"
>;

interface AnyButton extends Rest {
  emphasis?: Emphasis;
  size?: "normal" | "small";
  /** What it started is on its way. It keeps the keyboard, and a press does nothing. */
  busy?: boolean;
  /**
   * It cannot be used. Give the reason as a text when there is one: the button then keeps the
   * keyboard, so that the reason can be read.
   */
  disabled?: boolean | Text;
  ref?: Ref<HTMLButtonElement>;
}

export interface ButtonProps extends AnyButton {
  label: Text;
  icon?: IconName;
}

/** What a button does with `busy` and `disabled`, and the reason when it has one. */
function useStopped({ busy, disabled, onClick }: AnyButton) {
  const { t } = useBase();
  const given = disabled !== undefined && typeof disabled !== "boolean" ? t(disabled) : "";
  const stopped = busy === true || given !== "";
  return {
    reason: given,
    props: {
      disabled: disabled === true,
      "aria-disabled": stopped || undefined,
      "aria-busy": busy || undefined,
      onClick: ((event) => {
        // Also a button that sends a form.
        if (stopped) event.preventDefault();
        else onClick?.(event);
      }) as Rest["onClick"],
    },
  };
}

/**
 * In a row without room for it, the button is a line of the menu of the row, and is pressed from
 * there. It is still in the page, unseen: what it does is done where it stands. `null` otherwise.
 */
function useInMenu(all: AnyButton & { label: Text; icon?: IconName }, props: object) {
  const { label, icon, emphasis, size, busy, disabled, onClick, ref, ...rest } = all;
  const { t } = useBase();
  const own = useRef<HTMLButtonElement>(null);
  const menu = useRowMenu({
    label: t(label),
    icon,
    danger: emphasis === "danger",
    disabled: typeof disabled === "object" ? t(disabled) : disabled,
    busy,
    onSelect: () => own.current?.click(),
  });
  useImperativeHandle(menu ? ref : null, () => own.current!);
  return menu && <button type="button" {...rest} {...props} ref={own} hidden />;
}

/** A button. Without a `type` it never sends a form. */
export function Button(all: ButtonProps) {
  const { label, icon, emphasis, size, busy, disabled, onClick, ...rest } = all;
  const { t } = useBase();
  const { reason, props } = useStopped(all);
  const said = t(label);
  const look = button(emphasis, size === "small", said);
  const inMenu = useInMenu(all, props);
  if (inMenu) return inMenu;
  // It is the same button with and without a reason, so that it keeps the keyboard.
  return (
    <Tooltip text={reason || undefined}>
      <button type="button" {...rest} {...props} className={look}>
        <Icon name={icon} />
        {said}
      </button>
    </Tooltip>
  );
}

export interface IconButtonProps extends AnyButton {
  icon: IconName;
  /** What the button does. It is its name, and is shown when the pointer or the keyboard is at it. */
  label: Text;
}

/** A button with only an icon to see. */
export function IconButton(all: IconButtonProps) {
  const { label, icon, emphasis, size, busy, disabled, onClick, ...rest } = all;
  const { t } = useBase();
  const { reason, props } = useStopped(all);
  const name = t(label);
  const inMenu = useInMenu(all, props);
  if (inMenu) return inMenu;
  return (
    <Tooltip text={reason ? `${name}: ${reason}` : name} named={!reason}>
      <button
        type="button"
        {...rest}
        {...props}
        className={`${button(emphasis, size === "small")} vui-icon-button`}
        aria-label={name}
      >
        <Icon name={icon} />
      </button>
    </Tooltip>
  );
}

/** Buttons that belong together. The label says what they are about. */
export function ButtonGroup({ label, children }: { label: Text; children: ReactNode }) {
  const { t } = useBase();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the fields of a form.
    <div className="vui-button-group" role="group" aria-label={t(label)}>
      {children}
    </div>
  );
}

// --- How something goes -------------------------------------------------------------------------

/** Something is on its way, and nobody knows how long it takes. */
export function Spinner({ label, quiet }: { label?: Text; quiet?: boolean }) {
  const { t, words } = useBase();
  const text = label === undefined ? words.waiting : t(label);
  return (
    <span className="vui-spinner" role="status">
      <span className="vui-ring" aria-hidden="true" />
      <span className={quiet ? "vui-hidden" : "vui-muted"}>{text}</span>
    </span>
  );
}

export interface ProgressProps {
  label: Text;
  /** How far it has come. Without it, nobody knows, and the bar says only that it goes on. */
  value?: number;
  max?: number;
  /** What is said of how far, such as "3 of 10 files". Without it, a percentage. */
  text?: Text;
}

/** How far something has come. */
export function Progress({ label, value, max = 100, text }: ProgressProps) {
  const { t, language } = useBase();
  const id = useId();
  const known = value !== undefined && Number.isFinite(value) && max > 0;
  const part = known ? Math.min(1, Math.max(0, value / max)) : 0;
  const percent = new Intl.NumberFormat(language, { style: "percent" }).format(part);
  const said = text !== undefined ? t(text) : known ? percent : "";
  return (
    <div className="vui-progress">
      <span id={id}>{t(label)}</span>
      {said && (
        <span className="vui-muted" aria-hidden="true">
          {said}
        </span>
      )}
      <div
        className="vui-bar"
        role="progressbar"
        aria-labelledby={id}
        aria-valuemin={known ? 0 : undefined}
        aria-valuemax={known ? max : undefined}
        aria-valuenow={known ? part * max : undefined}
        aria-valuetext={said || undefined}
      >
        <span
          className={known ? undefined : "vui-going"}
          style={known ? { width: `${part * 100}%` } : undefined}
        />
      </div>
    </div>
  );
}

/**
 * Where something will be: it takes about the room that will be needed, so that the screen does
 * not jump. With `quiet`, something beside it says to a screen reader that it waits.
 */
export function Skeleton({ lines = 3, quiet }: { lines?: number; quiet?: boolean }) {
  const { words } = useBase();
  return (
    <>
      {!quiet && (
        <span className="vui-hidden" role="status">
          {words.waiting}
        </span>
      )}
      <div className="vui-skeleton" aria-hidden="true">
        {Array.from({ length: lines }, (_, index) => (
          <span key={index} />
        ))}
      </div>
    </>
  );
}

/** A short word about something, such as its status. The word says it, and the colour helps. */
export function Badge({ text, tone }: { text: Text; tone?: Tone }) {
  const { t } = useBase();
  const said = t(text);
  const look = `vui-badge${tone ? ` vui-is-${tone}` : ""}${wraps(said, 24)}`;
  return <span className={look}>{said}</span>;
}

export interface AlertProps {
  tone?: Tone;
  title?: Text;
  children?: ReactNode;
  /** Buttons for what the user can do about it. */
  actions?: ReactNode;
  /** With it, the user can take the message away. */
  onClose?(): void;
}

/** A message that belongs to what is around it. An error is read out at once. */
export function Alert({ tone = "information", title, children, actions, onClose }: AlertProps) {
  const { t, words } = useBase();
  return (
    <div
      className={`vui-alert vui-tone-box vui-is-${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <ToneMark tone={tone} />
      <div className="vui-alert-body">
        {title !== undefined && <strong>{t(title)}</strong>}
        {children !== undefined && <div>{children}</div>}
        {actions && <div className="vui-actions">{actions}</div>}
      </div>
      {onClose && (
        <InRowMenu.Provider value={null}>
          <IconButton icon="close" size="small" label={words.close} onClick={onClose} />
        </InRowMenu.Provider>
      )}
    </div>
  );
}

export interface EmptyStateProps {
  title: Text;
  /** Why it is empty, and what the user can do. */
  text?: Text;
  icon?: IconName;
  actions?: ReactNode;
}

/** There is nothing here, said in the middle of where it would be. */
export function EmptyState({ title, text, icon, actions }: EmptyStateProps) {
  const { t } = useBase();
  return (
    <div className="vui-empty vui-empty-state">
      <Icon name={icon} />
      <strong>{t(title)}</strong>
      {text !== undefined && <p>{t(text)}</p>}
      {actions && <div className="vui-actions">{actions}</div>}
    </div>
  );
}

// --- What holds other things --------------------------------------------------------------------

export interface CardProps {
  title?: Text;
  children: ReactNode;
  /** Buttons at the foot of the card. */
  actions?: ReactNode;
}

/** A frame around what belongs together. With a title, a screen reader can go to it. */
export function Card({ title, children, actions }: CardProps) {
  const { t } = useBase();
  const id = useId();
  const titled = title !== undefined;
  return (
    <section className="vui-card" aria-labelledby={titled ? id : undefined}>
      {titled && <Heading id={id}>{t(title)}</Heading>}
      <Below titled={titled}>{children}</Below>
      {actions && <div className="vui-actions">{actions}</div>}
    </section>
  );
}

/** A line between two parts, with a text in it when it has one. */
export function Divider({ label }: { label?: Text }) {
  const { t } = useBase();
  if (label === undefined) return <hr className="vui-divider" />;
  return (
    <div className="vui-divider">
      <span>{t(label)}</span>
    </div>
  );
}

/** Which part is open, when only one of them can be. */
const OneOpen = createContext<{ open: string | null; show(id: string | null): void } | null>(null);

export interface AccordionProps {
  /** Opening one part closes the one that was open. */
  single?: boolean;
  /** Each is an `AccordionItem`. */
  children: ReactNode;
}

/** Parts that are folded until the user asks for them, each under its title. */
export function Accordion({ single, children }: AccordionProps) {
  const items = Children.toArray(children).filter(isValidElement) as ReactElement<{
    open?: boolean;
  }>[];
  const [open, show] = useState<string | null>(
    () => String(items.find((item) => item.props.open)?.key ?? "") || null,
  );
  return (
    <div className="vui-accordion">
      {items.map((item) => (
        <ItemKey.Provider key={item.key} value={String(item.key)}>
          <OneOpen.Provider value={single ? { open, show } : null}>{item}</OneOpen.Provider>
        </ItemKey.Provider>
      ))}
    </div>
  );
}

const ItemKey = createContext("");

export interface AccordionItemProps {
  title: Text;
  /** Whether it is open at first. */
  open?: boolean;
  children: ReactNode;
}

/** One part of an `Accordion`. What is in it stays as it is when it is folded again. */
export function AccordionItem({ title, open: first = false, children }: AccordionItemProps) {
  const { t } = useBase();
  const id = useId();
  const key = useContext(ItemKey);
  const one = useContext(OneOpen);
  const [mine, setMine] = useState(first);
  const open = one ? one.open === key : mine;
  const [seen, setSeen] = useState(open);
  if (open && !seen) setSeen(true);
  return (
    <div className="vui-accordion-item">
      <Heading>
        <button
          type="button"
          id={`${id}-title`}
          aria-expanded={open}
          aria-controls={`${id}-part`}
          onClick={() => {
            if (one) one.show(open ? null : key);
            else setMine(!open);
          }}
        >
          {t(title)}
        </button>
      </Heading>
      <section
        id={`${id}-part`}
        className="vui-accordion-part"
        aria-labelledby={`${id}-title`}
        hidden={!open}
      >
        {/* What is never opened asks for nothing. */}
        {(open || seen) && <Below titled>{children}</Below>}
      </section>
    </div>
  );
}
