// What opens above the page: dialogs, a drawer, a popover and menus. How they close, and where the
// keyboard goes then, is the same for all of them: see layers.ts.
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type Emphasis, Icon, InRow, Level, NoticePlace, RowName, useBase, Ways } from "./base.tsx";
import { Button, type ButtonProps, IconButton, type IconButtonProps } from "./basic.tsx";
import { address, type Go, menuKey, type Text } from "./core.ts";
import type { IconName } from "./icons.ts";
import {
  addLayer,
  closeTop,
  isTopDialog,
  keepInside,
  type Layer,
  pressedBehind,
  rememberKeyboard,
  stops,
  useLayer,
  usePlaced,
} from "./layers.ts";
import { InRowMenu } from "./row-menu.ts";

// --- Dialogs ------------------------------------------------------------------------------------

interface ModalProps {
  className: string;
  role?: "dialog" | "alertdialog";
  titleId: string;
  textId?: string;
  emphasis?: Emphasis;
  /** Whether a click on what is behind it closes it. */
  outside?: boolean;
  /** Where the keyboard starts. Without it: at the first field, or at the title. */
  start?: RefObject<HTMLElement | null>;
  onClose(): void;
  children: ReactNode;
}

/**
 * A dialog that is open. Nothing else can be used meanwhile: the keyboard is moved into it, stays
 * there, and is back where it was when the dialog is closed.
 */
function Modal(props: ModalProps) {
  const { notices } = useBase();
  const dialog = useRef<HTMLDialogElement>(null);
  const latest = useRef(props.onClose);
  latest.current = props.onClose;
  const [layer] = useState<Layer>(() => ({
    home: notices,
    modal: true,
    element: () => dialog.current,
    anchor: () => null,
    close: () => latest.current(),
  }));
  const { start } = props;
  useLayoutEffect(() => {
    const element = dialog.current!;
    const leave = rememberKeyboard();
    const remove = addLayer(layer);
    if (!element.open) {
      // A browser that cannot show it above the page shows it in the page.
      if (typeof element.showModal === "function") element.showModal();
      else element.setAttribute("open", "");
    }
    const first =
      start?.current ??
      stops(element, "input, select, textarea")[0] ??
      element.querySelector<HTMLElement>("h2");
    first?.focus();
    return () => {
      const giveBack = leave(element);
      remove();
      // What is behind it can only have the keyboard when it is closed.
      if (element.open && typeof element.close === "function") element.close();
      giveBack();
    };
  }, [layer, start]);
  return (
    <dialog
      ref={dialog}
      className={props.className}
      role={props.role}
      aria-modal="true"
      aria-labelledby={props.titleId}
      aria-describedby={props.textId}
      data-emphasis={props.emphasis}
      onCancel={(event) => {
        // A field for a file says "cancel" too, when no file was chosen.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        closeTop();
      }}
      onClose={(event) => {
        // The browser closed it on its own.
        if (event.target === event.currentTarget && !event.currentTarget.open) latest.current();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget || !pressedBehind(event.target)) return;
        if (props.outside !== false) latest.current();
      }}
      onKeyDown={(event) => {
        if (!event.defaultPrevented && isTopDialog(layer)) keepInside(dialog.current, event);
      }}
    >
      {/* What is in a dialog stands on its own: it is not in the row that opened it. */}
      <InRow.Provider value={false}>
        <RowName.Provider value="">
          <InRowMenu.Provider value={null}>
            <Level.Provider value={3}>{props.children}</Level.Provider>
          </InRowMenu.Provider>
        </RowName.Provider>
      </InRow.Provider>
      <NoticePlace dialog={layer} />
    </dialog>
  );
}

export interface DialogProps {
  open: boolean;
  /** The user wants to close it: with Escape, with the button, or with a click outside it. */
  onClose(): void;
  title: Text;
  size?: "small" | "normal" | "large";
  children: ReactNode;
  /** Buttons at the foot, which are always in sight. */
  actions?: ReactNode;
  /** With `false`, a click outside does not close it. Escape and the button still do. */
  closeOnOutside?: boolean;
  /**
   * Where the keyboard starts: at the first field, or at the title. "title" is for what has more
   * than text above its fields. Without a field, it is the title either way.
   */
  startAt?: "field" | "title";
}

function Framed(props: DialogProps & { className: string }) {
  const { t, words } = useBase();
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <Modal
      className={`${props.className} vui-size-${props.size ?? "normal"}`}
      titleId={id}
      outside={props.closeOnOutside}
      start={props.startAt === "title" ? title : undefined}
      onClose={props.onClose}
    >
      <div className="vui-dialog-frame">
        <div className="vui-dialog-head">
          <h2 ref={title} id={id} tabIndex={-1}>
            {t(props.title)}
          </h2>
          <IconButton icon="close" size="small" label={words.close} onClick={props.onClose} />
        </div>
        <div className="vui-dialog-body">{props.children}</div>
        {props.actions && <div className="vui-actions vui-dialog-foot">{props.actions}</div>}
      </div>
    </Modal>
  );
}

/**
 * Something the user does before they go on. It is open when `open` is true, and only the one who
 * uses it changes that: `onClose` says that the user wants it closed. What is in it is gone when
 * it is closed, so what the user typed is kept outside it when it must last.
 */
export function Dialog(props: DialogProps) {
  return props.open ? <Framed {...props} className="vui-dialog" /> : null;
}

export interface DrawerProps extends DialogProps {
  /** The side of the window it stands at. */
  side?: "start" | "end";
}

/** A dialog along a side of the window, for what is long or stands beside the page. */
export function Drawer({ side = "end", ...props }: DrawerProps) {
  return props.open ? (
    <Framed {...props} className={`vui-dialog vui-drawer vui-at-${side}`} />
  ) : null;
}

export interface ConfirmDialogProps {
  open: boolean;
  /** What the user asked for, in the words of the button they pressed. */
  title: Text;
  /** What happens when they say yes. */
  text: Text;
  /** The answers. Without them, "Yes" and "Cancel". Say what is done: "Delete". */
  confirmLabel?: Text;
  cancelLabel?: Text;
  /** "danger" for what cannot be taken back. */
  emphasis?: Emphasis;
  /** What they said yes to is on its way. */
  busy?: boolean;
  onConfirm(): void;
  onCancel(): void;
}

function Question(props: ConfirmDialogProps) {
  const { t, words } = useBase();
  const id = useId();
  const no = useRef<HTMLButtonElement>(null);
  const { emphasis, busy, confirmLabel, cancelLabel } = props;
  return (
    <Modal
      className="vui-confirm"
      role="alertdialog"
      titleId={`${id}-title`}
      textId={`${id}-text`}
      emphasis={emphasis}
      start={no}
      onClose={props.onCancel}
    >
      <div className="vui-confirm-body">
        <h2 id={`${id}-title`} tabIndex={-1}>
          {t(props.title)}
        </h2>
        <p id={`${id}-text`}>{t(props.text)}</p>
        <div className="vui-actions">
          <Button ref={no} label={cancelLabel ?? words.cancel} onClick={props.onCancel} />
          <Button
            label={confirmLabel ?? words.confirm}
            emphasis={emphasis ?? "primary"}
            busy={busy}
            onClick={props.onConfirm}
          />
        </div>
      </div>
    </Modal>
  );
}

/**
 * A question before something is done. The keyboard starts at the answer that changes nothing, and
 * Escape is the same answer.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  return props.open ? <Question {...props} /> : null;
}

// --- Popover ------------------------------------------------------------------------------------

/** The button that opens something: with a text, or with only an icon to see. */
type Opener = Pick<ButtonProps, "label" | "emphasis" | "size" | "busy" | "disabled"> & {
  icon?: IconName;
  /** Only the icon is shown. The label is then its name. */
  iconOnly?: boolean;
};

function OpenButton({
  opener: { iconOnly, icon, ...opener },
  ...rest
}: { opener: Opener } & Partial<IconButtonProps>) {
  // What it opens is beside it, so it is in its row also when other buttons are in the menu there.
  return (
    <InRowMenu.Provider value={null}>
      {iconOnly ? (
        <IconButton {...rest} {...opener} icon={icon ?? "more"} />
      ) : (
        <Button {...rest} {...opener} icon={icon} />
      )}
    </InRowMenu.Provider>
  );
}

export interface PopoverProps extends Opener {
  /** What it is called, when that is not the text of the button. */
  title?: Text;
  align?: "start" | "end";
  /** What is in it. A function gets a way to close it. */
  children: ReactNode | ((close: () => void) => ReactNode);
}

/**
 * A button, and something small that it opens beside itself. The page can still be used: Escape,
 * a press outside, or Tab past its end closes it.
 */
export function Popover({ title, align, children, ...opener }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => setOpen(false);
  return (
    <>
      <OpenButton
        opener={opener}
        ref={anchor}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      />
      {open && (
        <Beside id={id} label={title ?? opener.label} align={align} anchor={anchor} close={close}>
          {typeof children === "function" ? children(close) : children}
        </Beside>
      )}
    </>
  );
}

/** What is open beside its button, such as what a popover holds, and the calendar of a date. */
export function Beside(props: {
  id: string;
  label: Text;
  align?: "start" | "end";
  anchor: RefObject<HTMLElement | null>;
  close(): void;
  children: ReactNode;
  /** Where the keyboard starts, by a selector. Without it, at the first thing that can have it. */
  start?: string;
}) {
  const { t } = useBase();
  const panel = useRef<HTMLDivElement>(null);
  const { anchor, close, start } = props;
  // In the middle of a move the browser says that nothing has the keyboard. It is not fetched back.
  const wentOn = useRef(false);
  // It is given back by what is here, and the user has not gone anywhere.
  const giving = useRef(false);
  useLayer(true, panel, anchor, close);
  usePlaced(true, panel, anchor, { align: props.align });
  useLayoutEffect(() => {
    const element = panel.current;
    const leave = rememberKeyboard(anchor.current);
    const first = start ? element?.querySelector<HTMLElement>(start) : null;
    (first ?? stops(element)[0] ?? element)?.focus({ preventScroll: true });
    return () => {
      giving.current = true;
      if (!wentOn.current) leave(element)();
      giving.current = false;
    };
  }, [anchor, start]);
  return (
    <div
      ref={panel}
      id={props.id}
      popover="manual"
      role="dialog"
      aria-label={t(props.label)}
      tabIndex={-1}
      className="vui-layer vui-popover"
      onBlur={(event) => {
        // The keyboard went on to something else in the page.
        const to = event.relatedTarget;
        if (
          giving.current ||
          !to ||
          event.currentTarget.contains(to) ||
          anchor.current?.contains(to)
        )
          return;
        wentOn.current = true;
        close();
      }}
    >
      <InRowMenu.Provider value={null}>{props.children}</InRowMenu.Provider>
    </div>
  );
}

// --- Menu ---------------------------------------------------------------------------------------

interface AnyItem {
  label: Text;
  icon?: IconName;
  /** "danger" for what cannot be taken back. */
  emphasis?: "normal" | "danger";
  /** It cannot be used now. Give the reason as a text when there is one: the item says it. */
  disabled?: boolean | Text;
  /** It leads to the screen that is shown. */
  current?: boolean;
}

/** One line of a menu: something that is done, or a way to another screen. */
export type MenuItem =
  (AnyItem & { onSelect(): void; to?: undefined }) | (AnyItem & { to: Go; onSelect?: undefined });

export type MenuEntry = MenuItem | "separator";

export interface MenuProps {
  open: boolean;
  onClose(): void;
  /** What the menu is called. */
  label: Text;
  items: readonly MenuEntry[];
  /** What it opens beside. */
  anchor: RefObject<HTMLElement | null>;
  align?: "start" | "end";
  /** The item the keyboard starts at. */
  start?: "first" | "last";
  id?: string;
}

/**
 * What can be done with something, as a list beside it. The arrow keys, Home, End and the first
 * letter of an item move in it. `MenuButton` has the button too.
 */
export function Menu(props: MenuProps) {
  return props.open ? <OpenMenu {...props} /> : null;
}

/** The items that are shown: not a way the user cannot go, and no line with nothing beside it. */
function shownItems(items: readonly MenuEntry[], leads: (to: Go) => boolean): MenuEntry[] {
  const shown = items.filter((item) => item === "separator" || !item.to || leads(item.to));
  return shown.filter(
    (item, index) =>
      item !== "separator" ||
      (index > 0 && index < shown.length - 1 && shown[index + 1] !== "separator"),
  );
}

function OpenMenu({ onClose, label, items: given, anchor, align, start, id }: MenuProps) {
  const { t } = useBase();
  const items = shownItems(given, useContext(Ways));
  const own = useId();
  const list = useRef<HTMLDivElement>(null);
  const all = () =>
    Array.from(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
  useLayer(true, list, anchor, onClose);
  usePlaced(true, list, anchor, { align });
  useLayoutEffect(() => {
    const element = list.current;
    const leave = rememberKeyboard(anchor.current);
    const found = all();
    (found[start === "last" ? found.length - 1 : 0] ?? element)?.focus({ preventScroll: true });
    return () => leave(element)();
  }, [anchor, start]);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Tab") {
      // The menu closes, and the key goes on from what opened it.
      anchor.current?.focus();
      onClose();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const found = all();
    const at = found.indexOf(document.activeElement as HTMLElement);
    const labels = items.flatMap((item) => (item === "separator" ? [] : [t(item.label)]));
    const to = menuKey(event.key, at, labels);
    if (to !== null) {
      event.preventDefault();
      found[to]?.focus();
    } else if (event.key === " " && found[at]?.localName === "a") {
      event.preventDefault();
      found[at]!.click();
    }
  };
  return (
    <div
      ref={list}
      id={id}
      popover="manual"
      role="menu"
      aria-label={t(label)}
      tabIndex={-1}
      className="vui-layer vui-menu"
      onKeyDown={onKey}
    >
      {items.map((item, index) => {
        if (item === "separator") {
          return <hr key={index} />;
        }
        const name = t(item.label);
        const { disabled = false } = item;
        const why = typeof disabled === "boolean" ? "" : t(disabled);
        const stopped = disabled === true || why !== "";
        const whyId = `${own}-why-${index}`;
        const shared = {
          role: "menuitem",
          tabIndex: -1,
          className: item.emphasis === "danger" ? "vui-menu-item vui-danger" : "vui-menu-item",
          // The reason is a description, and not a part of the name.
          "aria-label": why ? name : undefined,
          "aria-disabled": stopped || undefined,
          "aria-describedby": why ? whyId : undefined,
        } as const;
        const inside = (
          <>
            <Icon name={item.icon} />
            <span>
              {name}
              {why && (
                <span id={whyId} className="vui-muted vui-why">
                  {why}
                </span>
              )}
            </span>
          </>
        );
        const key = `${index} ${name}`;
        if (item.to && !stopped) {
          return (
            <a
              {...shared}
              key={key}
              href={address(item.to)}
              aria-current={item.current ? "page" : undefined}
              onClick={onClose}
            >
              {inside}
            </a>
          );
        }
        return (
          <button
            {...shared}
            key={key}
            type="button"
            onClick={() => {
              if (stopped) return;
              onClose();
              item.onSelect?.();
            }}
          >
            {inside}
          </button>
        );
      })}
    </div>
  );
}

export interface MenuButtonProps extends Opener {
  items: readonly MenuEntry[];
  align?: "start" | "end";
  ref?: RefObject<HTMLButtonElement | null>;
}

/**
 * What makes a button open a menu: what the button is given, and the menu itself. For a button
 * with a look of its own, such as the one with who is signed in.
 */
export function useMenuOf(
  { label, items, align }: Pick<MenuProps, "label" | "items" | "align">,
  ref?: RefObject<HTMLButtonElement | null>,
  stopped = false,
) {
  const [open, setOpen] = useState<"first" | "last" | null>(null);
  const own = useRef<HTMLButtonElement>(null);
  const anchor = ref ?? own;
  const id = useId();
  const props = {
    ref: anchor,
    "aria-haspopup": "menu",
    "aria-expanded": open !== null,
    "aria-controls": open ? id : undefined,
    onClick: () => setOpen(open ? null : "first"),
    onKeyDown: (event: KeyboardEvent) => {
      if (stopped || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
      event.preventDefault();
      setOpen(event.key === "ArrowDown" ? "first" : "last");
    },
  } as const;
  const menu = (
    <Menu
      id={id}
      open={open !== null}
      start={open ?? "first"}
      onClose={() => setOpen(null)}
      label={label}
      items={items}
      anchor={anchor}
      align={align}
    />
  );
  return { props, menu };
}

/** A button that opens a menu. With `iconOnly` it is three dots, or the icon it is given. */
export function MenuButton({ items, align, ref, ...opener }: MenuButtonProps) {
  const stopped = opener.busy === true || (opener.disabled ?? false) !== false;
  const { props, menu } = useMenuOf({ label: opener.label, items, align }, ref, stopped);
  return (
    <>
      <OpenButton opener={opener} {...props} />
      {menu}
    </>
  );
}
