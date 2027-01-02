// What every component needs, also the ones that read and send nothing: the language, the words,
// and the place where the user is told that something happened.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type Go, offered, type Text } from "./core.ts";
import { ICONS, type IconName } from "./icons.ts";
import { useTopDialog } from "./layers.ts";
import type { Leaving } from "./leaving.ts";
import type { Words } from "./words.ts";

// --- Small parts that the others are made of ----------------------------------------------------

export type Emphasis = "normal" | "primary" | "danger";

/**
 * For a text that stays on one line while it is a few words. A long one takes several, so that it
 * never makes the page wider than the window.
 */
export const wraps = (text: string, most: number) => (text.length > most ? " vui-wraps" : "");

/** The class of a button. */
export const button = (emphasis: Emphasis = "normal", small = false, label = "") =>
  `vui-button vui-${emphasis}${small ? " vui-small" : ""}${wraps(label, 32)}`;

/** A drawing of one line, for the eye only: what it stands for is said in words beside it. */
export function Drawing({ path }: { path: string }) {
  return (
    <svg className="vui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={path} />
    </svg>
  );
}

export function Icon({ name }: { name?: string }) {
  if (!name || !Object.hasOwn(ICONS, name)) return null;
  return <Drawing path={ICONS[name as IconName]} />;
}

/** What something is about. It is said with an icon and a word too, and never by a colour alone. */
export type Tone = "information" | "success" | "warning" | "error";

const TONE_DRAWINGS: Record<Tone, string> = {
  information: ICONS.info,
  success: ICONS.check,
  warning: ICONS.warning,
  // Not the one of a warning: who does not see the colours tells them apart by this.
  error: "M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 7.5v5.5M12 16.5v.01",
};

/** The icon of a tone alone, where its word is said beside it. */
export const ToneDrawing = ({ tone }: { tone: Tone }) => <Drawing path={TONE_DRAWINGS[tone]} />;

/** The icon of a tone, and its word for a screen reader. */
export function ToneMark({ tone, silent }: { tone: Tone; silent?: boolean }) {
  const { words } = useBase();
  return (
    <>
      <Drawing path={TONE_DRAWINGS[tone]} />
      {!silent && <span className="vui-hidden">{`${words[tone]}: `}</span>}
    </>
  );
}

// --- Where a component stands -------------------------------------------------------------------

/** Inside a row there is little room: a form is opened in a dialog when the user asks for it. */
export const InRow = createContext(false);

/**
 * What a row of a table is called. Every row has the same buttons, so the name of a button in a
 * row says which row it is for.
 */
export const RowName = createContext("");

/** The name of a button or a link for a screen reader: its text, and the row it belongs to. */
export const inRow = (label: string, row: string) => (row ? `${label}: ${row}` : undefined);

/**
 * What can be done with one thing, such as a row, and who wants to know when some of it was done:
 * an error of what was tried before is old by then.
 */
export class Deeds {
  private listeners = new Set<() => void>();
  done() {
    for (const listener of [...this.listeners]) listener();
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}
export const DeedsHere = createContext<Deeds | null>(null);

/** Around the actions of one thing: what is done with another one says nothing about this one. */
export function OneThing({ children }: { children: ReactNode }) {
  const [deeds] = useState(() => new Deeds());
  return <DeedsHere.Provider value={deeds}>{children}</DeedsHere.Provider>;
}

/** Hears that something else was done with the same thing. */
export function useDeeds(onDone: () => void): void {
  const deeds = useContext(DeedsHere);
  const latest = useRef(onDone);
  latest.current = onDone;
  useEffect(() => deeds?.subscribe(() => latest.current()), [deeds]);
}

/** Whether a way is shown: one that lacks a value, or leads where the user cannot go, is not. */
export const Ways = createContext<(to: Go) => boolean>(offered);

/**
 * The day it is at the service, such as "2027-01-15", or `null` when nobody has said. The machine of
 * the user may have another day, and is never asked.
 */
export const Today = createContext<() => string | null>(() => null);

/** Who is signed in, as `SignIn` gives it to the header of the screens inside it. */
export interface SignedInHere {
  account: ReactNode;
  /** Says that a header shows it, until what is returned is called. */
  take(): () => void;
  /** What the user can do is another than before: so may what they can do with the accounts. */
  changed(): void;
}
export const AccountPlace = createContext<SignedInHere | null>(null);

/** Something is in front of the screens, and nobody can see or reach them. */
export const InFront = createContext(false);

/** Inside a link there can be no button. */
export const InAnchor = createContext(false);

/** The level of the next heading. A title inside a group with a title is one level below it. */
export const Level = createContext(2);

export function Heading({ id, children }: { id?: string; children: ReactNode }) {
  const Tag = `h${Math.min(useContext(Level), 6)}` as "h2";
  return <Tag id={id}>{children}</Tag>;
}

/** What is inside something with a title: its headings are one level down. */
export function Below({ titled, children }: { titled: boolean; children: ReactNode }) {
  const level = useContext(Level);
  return <Level.Provider value={titled ? level + 1 : level}>{children}</Level.Provider>;
}

// --- What the user has written ------------------------------------------------------------------

/**
 * Tells what is around that something in it holds what the user has written, or why it was not
 * taken. What is returned says that it does no longer.
 */
export const Written = createContext<(() => () => void) | null>(null);

/** Says to what is around whether this holds something the user has written. */
export function useWritten(holds: boolean): void {
  const tell = useContext(Written);
  useLayoutEffect(() => (holds && tell ? tell() : undefined), [holds, tell]);
}

/**
 * For what goes away when the service says that the user can use nothing in it: whether something
 * inside holds what they have written. Then it stays, until they leave it or it is sent. Give
 * `tell` to `Written` around what is inside.
 */
export function useHeld(): { held: boolean; tell: () => () => void } {
  const [count, setCount] = useState(0);
  const tell = useCallback(() => {
    setCount((n) => n + 1);
    return () => setCount((n) => n - 1);
  }, []);
  // What is around this one must stay too.
  useWritten(count > 0);
  return { held: count > 0, tell };
}

// --- What is said to the user -------------------------------------------------------------------

/** Something to tell the user, in a corner of the window. */
export interface Notice {
  text: Text;
  /** "information" when it is not given. An error is read out at once, and stays. */
  tone?: Tone;
  /** What the user can do about it. What is said then stays until it is closed. */
  action?: { label: Text; onAction(): void };
}

interface Note extends Notice {
  id: number;
  tone: Tone;
  /** What is said with the same key takes its place. */
  key?: string;
  /** The text says itself what it is about. */
  plain?: boolean;
}

/** How long the user is told something that does not stay: at least this, and longer for a text. */
const NOTICE_MS = 5000;
const LETTER_MS = 80;
/** How many are shown at once. An error is not one of them: it is never taken away by another. */
const AT_ONCE = 3;

const stays = (note: Note) => note.tone === "error" || note.action !== undefined;

/** What is said to the user now. */
export class Notices {
  all: readonly Note[] = [];
  private last = 0;
  private listeners = new Set<() => void>();

  private set(all: readonly Note[]) {
    this.all = all;
    for (const listener of [...this.listeners]) listener();
  }
  add(note: Omit<Note, "id" | "tone"> & { tone?: Tone }): () => void {
    const id = ++this.last;
    const others = this.all.filter((one) => note.key === undefined || one.key !== note.key);
    const all = [...others, { ...note, tone: note.tone ?? "information", id }];
    const quiet = all.filter((one) => one.tone !== "error");
    const old = quiet.slice(0, Math.max(0, quiet.length - AT_ONCE));
    this.set(all.filter((one) => !old.includes(one)));
    return () => this.remove((one) => one.id === id);
  }
  remove(which: (note: { id: number; key?: string }) => boolean) {
    if (this.all.some(which)) this.set(this.all.filter((one) => !which(one)));
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
}

function Said({ note, close }: { note: Note; close(closed: HTMLElement | null): void }) {
  const { t, words } = useBase();
  const place = useRef<HTMLDivElement>(null);
  const text = t(note.text);
  const keep = stays(note);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (keep) return;
    const timer = setTimeout(
      () => latest.current(null),
      Math.max(NOTICE_MS, text.length * LETTER_MS),
    );
    return () => clearTimeout(timer);
  }, [keep, text]);
  const error = note.tone === "error";
  const { action } = note;
  return (
    <div
      ref={place}
      className={error ? "vui-error" : `vui-toast vui-tone-box vui-is-${note.tone}`}
      role={error ? "alert" : undefined}
      aria-atomic="true"
    >
      <ToneMark tone={note.tone} silent={note.plain} />
      <span className="vui-said">{text}</span>
      {action && (
        <button
          type="button"
          className={button("normal", true)}
          onClick={() => {
            close(place.current);
            action.onAction();
          }}
        >
          {t(action.label)}
        </button>
      )}
      {keep && (
        <button
          type="button"
          className={button("normal", true)}
          onClick={() => close(place.current)}
        >
          {words.close}
        </button>
      )}
    </div>
  );
}

/**
 * The place for what is said. It is always there, so that a screen reader reads what comes into
 * it. While a dialog is open, nothing outside the dialog can be pressed: then what is said is in
 * the dialog, which has a place of its own. `dialog` is the one this place is in.
 */
export function NoticePlace({ dialog = null }: { dialog?: unknown }) {
  const { notices, language } = useBase();
  const get = () => notices.all;
  const all = useSyncExternalStore(notices.subscribe, get, get);
  const shown = useTopDialog(notices) === dialog ? all : [];
  const close = (id: number, closed: HTMLElement | null) => {
    const had = closed?.contains(document.activeElement);
    const around = closed?.closest("dialog") ?? null;
    notices.remove((note) => note.id === id);
    if (!had) return;
    // The keyboard was at a button that is gone.
    const next = around
      ? around.querySelector<HTMLElement>("h2")
      : document.querySelector<HTMLElement>(".vui-main");
    next?.focus({ preventScroll: true });
  };
  const list = (errors: boolean) =>
    shown
      .filter((note) => (note.tone === "error") === errors)
      .map((note) => <Said key={note.id} note={note} close={(closed) => close(note.id, closed)} />);
  return (
    <div className="vui-notices" lang={language}>
      <div className="vui-failures">{list(true)}</div>
      <div className="vui-toasts" aria-live="polite">
        {list(false)}
      </div>
    </div>
  );
}

// --- The base -----------------------------------------------------------------------------------

export interface Base {
  language: string;
  words: Words;
  /** A text in the language of the user. */
  t(text: Text): string;
  notices: Notices;
  /** Tells the user something. What is returned takes it away again. */
  notify(notice: Notice): () => void;
  /** What is lost when the user leaves the screen. */
  leaving: Leaving;
}

export const BaseContext = createContext<Base | null>(null);

export function useBase(): Base {
  const base = useContext(BaseContext);
  if (!base) throw new Error("This component must be inside <UiBase> or <VardUi>.");
  return base;
}

/**
 * A text in the language of the user: `const text = useText()`, and then
 * `text({ en: "Done", nb: "Ferdig" })`. The components take such a text as it is. This is for what
 * a screen writes itself.
 */
export function useText(): (text: Text) => string {
  return useBase().t;
}

/**
 * Tells the user that something happened, in a corner of the window, and reads it out:
 * `notify({ text: "The list is copied.", tone: "success" })`. An error stays until the user
 * closes it, and so does what has an action. An error that belongs to something on the screen is
 * better shown there, with an `Alert`.
 */
export function useNotify(): (notice: Notice) => () => void {
  return useBase().notify;
}
