// What every component shares: the service, the language, the address and the views on the screen.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AccountPlace,
  BaseContext,
  DeedsHere,
  Today,
  useBase,
  useHeld,
  Ways,
  Written,
} from "./base.tsx";
import {
  address,
  at,
  type CallerAnswer,
  type Check,
  errorCode,
  errorText,
  type Format,
  type Go,
  keepsRows,
  type Loaded,
  labelFields,
  newKey,
  type Options,
  offered,
  openScreens,
  type Page,
  pickLanguage,
  type Read,
  Reads,
  type Row,
  type RowsRequest,
  readAddress,
  readOn,
  rowsStep,
  Sender,
  type ServiceMeta,
  type SoFar,
  type Text,
  type Theme,
  type Uploaded,
  type Uses,
  under,
  WAITING,
} from "./core.ts";
import { type Leaving, writtenNow } from "./leaving.ts";
import { BaseProvider } from "./provider.tsx";
import { Rights } from "./rights.ts";
import type { WordsByLanguage } from "./words.ts";

/** What the components ask the service for. The client in gen/client.ts is one. */
export interface UiClient {
  view(
    name: string,
    body?: object,
    /** A client that takes a signal stops the request when the screen is left. */
    request?: { signal?: AbortSignal },
  ): Promise<Page>;
  command(
    name: string,
    input: object,
    request?: { idempotencyKey?: string },
  ): Promise<{ data: object; invalidates: string[] }>;
  options: {
    /** With `include_archived`, also the ones that are archived. Only who changes them may ask. */
    list(set: string, body?: { include_archived?: boolean }): Promise<{ items: Option[] }>;
    create?(set: string, body: NewOption): Promise<{ data: object }>;
    update?(set: string, body: OptionChange): Promise<{ data: object }>;
  };
  files: {
    upload(command: string, input: string, file: File): Promise<Uploaded>;
    download(entity: string, id: string, field: string): Promise<Response>;
  };
  /**
   * What this caller can use, and a yes or no for each check: `POST /caller`. Without it, the
   * screens show everything, and the service refuses what it refuses.
   */
  caller?(checks?: Check[]): Promise<CallerAnswer>;
}

/**
 * The clients that were made for somebody who was here already: a session ended, and the same user
 * has signed in again. Any other new client is another user, who gets nothing of the one before.
 */
const madeAgain = new WeakMap<object, object>();

/** Who a client speaks for: the same thing for each client of the same user. */
export const whoOf = (client: object): object => madeAgain.get(client) ?? client;

/** Says that a client speaks for the same user as the one before it. */
export function speaksFor(client: object, before: object): void {
  madeAgain.set(client, whoOf(before));
}

/** An option of a choice set. */
export interface Option {
  id: string;
  label: string;
  active: boolean;
  /** The name other systems know it by. */
  key?: string;
  color?: string | null;
  sort_order?: number;
}

export interface NewOption {
  key: string;
  label: string;
  color?: string | null;
  sort_order?: number;
}

/** What is changed of an option: only what is here. */
export interface OptionChange {
  id: string;
  label?: string;
  color?: string | null;
  sort_order?: number;
  active?: boolean;
}

/** The parts of a vard-ui/1 document that are not a screen. */
export interface Interface {
  name: Text;
  languages: string[];
  start: string;
  navigation?: { screen: string; label: Text; icon?: string }[];
  enums?: Record<string, Record<string, Text>>;
  /** What the user reads when a command stops with an error code of its own. */
  errors?: Record<string, Text>;
}

export interface ScreenDef {
  // The address gives each param a value of its type before the screen is shown.
  component: (props: { params: any }) => ReactNode;
  /** The type of each param. */
  params: Record<string, string>;
  /**
   * What is in it, by name. The screen is closed when the service says that the caller can use
   * none of it. Without this, it is always open.
   */
  uses?: Uses;
}

interface Shared extends Format {
  client: UiClient;
  /** Who is signed in. It is the same when they have signed in again, with another client. */
  who: object;
  meta: ServiceMeta;
  ui: Interface;
  setLanguage(language: string): void;
  t(text: Text): string;
  /** The screen that is shown. */
  here: Go;
  go(to: Go): void;
  /** The screen the user came from, or the first screen when there is none. */
  back(): void;
  subscribe(view: string, listener: () => void): () => void;
  /** Asks again for the views a command made out of date. Without names: every view. */
  refresh(views?: readonly string[]): void;
  /** How many times a view has been made out of date. */
  version(view: string): number;
  /** What the components of this screen read together. It is new for each screen. */
  reads: Reads;
  /** What is remembered of the screen that is shown, for when the user comes back to it. */
  remembered(): Map<string, unknown>;
  /**
   * Tells the user that something went well, in a way a screen reader reads out too. With
   * `null`, what was said is taken away: it is no longer true.
   */
  announce(text: string | null): void;
  /**
   * Tells the user that something failed after they left the place where they asked for it. It
   * stays until the user closes it. `what` is what they asked for.
   */
  report(what: string, error: unknown, retry?: () => void): void;
  onSignIn?: (someoneElse?: boolean) => void;
  /** What the service answered about the caller, and about each check. */
  rights: Rights;
  /** The screens the caller can use, or `null` when nobody has said. */
  open: ReadonlySet<string> | null;
  /** The first screen: `start`, or the first one in the menu that can be used. */
  home: string | null;
  /** Whether a way has what it needs, and leads to a screen the caller can use. */
  leads(to: Go | null | undefined): to is Go;
  /** The text of the interface for an error code. */
  ownError(code: string): string | undefined;
}

const Context = createContext<Shared | null>(null);

/** The service, or `null` on a page that has none. */
export const useService = (): Shared | null => useContext(Context);

export function useUi(): Shared {
  const shared = useContext(Context);
  if (!shared) throw new Error("This component must be inside <VardUi>.");
  return shared;
}

/** The name of the number that each step of the user gets in the history of the browser. */
const STEP = "vui-step";

function stepOf(state: unknown): number | null {
  const step = at(state, STEP);
  return typeof step === "number" ? step : null;
}

/**
 * The steps the user has taken through the screens. Each one has its number in the history of the
 * browser, so it is known after a reload too, and whichever way the user came to it. The address
 * alone cannot tell a step back from a link to the screen before.
 */
class Trail {
  now: { step: number; hash: string };
  /**
   * What is remembered of each step: how the user had set the lists, and never their rows. It is
   * only here in the memory, and is gone when the page is loaded again.
   */
  private kept = new Map<number, Map<string, unknown>>();
  private leaving: Leaving;
  /** The browser is on its way back to this step, while the user is asked. */
  private returning = false;
  /** The user has said that they leave. */
  private passing = false;

  constructor(leaving: Leaving) {
    this.leaving = leaving;
    this.now = { step: stepOf(window.history.state) ?? 0, hash: window.location.hash };
    this.mark();
  }

  private mark() {
    const { state } = window.history;
    if (stepOf(state) !== null) return;
    // A browser may refuse, such as when it is asked too often. Then the step is only known here.
    try {
      window.history.replaceState({ ...Object(state), [STEP]: this.now.step }, "");
    } catch {}
  }

  /** Where the browser is, when that is another step than this. */
  private elsewhere() {
    const { hash } = window.location;
    const known = stepOf(window.history.state);
    if (hash === this.now.hash && (known === null || known === this.now.step)) return null;
    return { hash, known };
  }

  /**
   * Whether the user is kept where they are. The browser has moved already when it tells: it is sent
   * back to this step, and goes on when the user says that they leave.
   */
  private stopped(): boolean {
    const to = this.elsewhere();
    if (!to || this.passing) {
      if (to) this.passing = false;
      else this.returning = false;
      return false;
    }
    if (this.returning) return true;
    const by = to.known === null ? 1 : to.known - this.now.step;
    if (by === 0 || !this.leaving.holds()) return false;
    this.returning = true;
    this.leaving.ask(() => {
      this.passing = true;
      if (to.known === null) window.location.hash = to.hash;
      else window.history.go(by);
    });
    window.history.go(-by);
    return true;
  }

  /** Reads where the user is. The browser can tell about one step twice. */
  look() {
    const to = this.elsewhere();
    if (!to) return;
    const { hash, known } = to;
    this.now = { step: known ?? this.now.step + 1, hash };
    if (known !== null) return;
    // A new step: what was ahead of the user is gone from the history, and from here.
    for (const step of [...this.kept.keys()]) if (step >= this.now.step) this.kept.delete(step);
    this.mark();
  }

  remembered(): Map<string, unknown> {
    const { step } = this.now;
    if (!this.kept.has(step)) this.kept.set(step, new Map());
    return this.kept.get(step)!;
  }

  /** Forgets everything: someone else is signed in. */
  forget() {
    for (const one of this.kept.values()) one.clear();
  }

  subscribe = (listener: () => void) => {
    const heard = () => {
      if (this.stopped()) return;
      this.look();
      listener();
    };
    // A step back to the same address is told by the first one only.
    window.addEventListener("popstate", heard);
    window.addEventListener("hashchange", heard);
    return () => {
      window.removeEventListener("popstate", heard);
      window.removeEventListener("hashchange", heard);
    };
  };
}

const wanted = (): readonly string[] =>
  typeof navigator === "undefined" ? [] : (navigator.languages ?? []);

/**
 * Where the language the user chose is kept, so that it holds the next time too. It is the only
 * thing that is kept: what a view returned is never stored.
 */
const LANGUAGE_KEY = "vui-language";

/** The language the user chose before. A browser may refuse the store: then there is none. */
export function keptLanguage(): string | null {
  try {
    return window.localStorage?.getItem(LANGUAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function keepLanguage(language: string): void {
  try {
    window.localStorage?.setItem(LANGUAGE_KEY, language);
  } catch {}
  for (const listener of [...languageListeners]) listener();
}

/** The sign-in is outside the screens, and follows the language that is chosen in them. */
const languageListeners = new Set<() => void>();
export function onKeptLanguage(listener: () => void): () => void {
  languageListeners.add(listener);
  return () => void languageListeners.delete(listener);
}

/** What went well is said in one place: the next one takes the place of the one before. */
const WENT_WELL = "went well";

export interface ProviderProps {
  client: UiClient;
  meta: ServiceMeta;
  ui: Interface;
  screens: Record<string, ScreenDef>;
  /**
   * Lets the user sign in. How is up to the application. `someoneElse` is when they are signed in
   * already, and want to be another user.
   */
  onSignIn?: (someoneElse?: boolean) => void;
  /**
   * The language the application wants, such as the one of a profile. It comes before the one the
   * user chose here earlier, and before the ones of the browser.
   */
  language?: string;
  /** The user chose a language. The application may keep it where it keeps a profile. */
  onLanguage?: (language: string) => void;
  /**
   * Words for a language that the components have none for, such as `{ de: { … } }`, or other ones
   * than theirs. They are what the components say themselves, and not the texts of a screen.
   */
  words?: WordsByLanguage;
  /** Light, dark, or what the device asks for. The application keeps it: see `ThemeSwitch`. */
  theme?: Theme;
  children: ReactNode;
}

export function Provider(props: ProviderProps) {
  const { ui } = props;
  const given = props.language;
  const [chosen, setChosen] = useState<string | null>(keptLanguage);
  const language = useMemo(
    () =>
      pickLanguage(
        ui.languages,
        [given, chosen, ...wanted()].filter((l) => l != null),
      ),
    [ui, given, chosen],
  );
  const told = useRef(props.onLanguage);
  told.current = props.onLanguage;
  const setLanguage = useCallback((to: string) => {
    setChosen(to);
    keepLanguage(to);
    told.current?.(to);
  }, []);
  // The whole page is in the language of the screens: a screen reader reads it with that voice.
  useEffect(() => {
    document.documentElement.setAttribute("lang", language);
  }, [language]);
  return (
    <BaseProvider
      language={language}
      languages={ui.languages}
      words={props.words}
      theme={props.theme}
    >
      <Service {...props} setLanguage={setLanguage} />
    </BaseProvider>
  );
}

/** The service and the address, inside the base that every component needs. */
function Service(props: ProviderProps & { setLanguage(language: string): void }) {
  const { client, meta, ui, screens, onSignIn, children, setLanguage } = props;
  const base = useBase();
  const { language, words, t, notices } = base;

  // What went well, and what failed, is said to the one who asked for it: a new client is someone
  // else, unless the same user has signed in again. What was asked for with the client before keeps its own `announce`, `report` and
  // `notify`, and these say nothing when the one they belong to is gone.
  const who = whoOf(client);
  const using = useRef(client);
  using.current = client;
  const isHere = useCallback(() => whoOf(using.current) === who, [who]);
  const announce = useCallback(
    (text: string | null) => {
      if (!isHere()) return;
      if (text === null) notices.remove((note) => note.key === WENT_WELL);
      else notices.add({ text, tone: "success", key: WENT_WELL, plain: true });
    },
    [isHere, notices],
  );
  const ownError = useCallback(
    (code: string) => {
      const { errors } = ui;
      const text = under(errors, code);
      return text === undefined ? undefined : t(text);
    },
    [ui, t],
  );
  const report = useCallback(
    (what: string, error: unknown, retry?: () => void) => {
      if (!isHere()) return;
      const code = errorCode(error);
      const said =
        code === "VersionConflict"
          ? words.changedAway
          : errorText(error, words, undefined, ownError);
      notices.add({
        text: `${what}: ${said}`,
        tone: "error",
        plain: true,
        action: retry && code === null ? { label: words.tryAgain, onAction: retry } : undefined,
      });
    },
    [isHere, notices, words, ownError],
  );
  const mine = useMemo(
    () => ({
      ...base,
      notify: (notice: Parameters<typeof base.notify>[0]) =>
        isHere() ? base.notify(notice) : () => {},
    }),
    [base, isHere],
  );
  // Before the next one sees the screen, what was said to this one is gone.
  const { leaving } = base;
  useLayoutEffect(
    () => () => {
      notices.remove(() => true);
      leaving.answer(false);
    },
    [who, notices, leaving],
  );

  const [trail] = useState(() => new Trail(base.leaving));
  const { hash } = useSyncExternalStore(
    trail.subscribe,
    () => trail.now,
    () => trail.now,
  );
  useEffect(() => () => trail.forget(), [who, trail]);
  const remembered = useCallback(() => trail.remembered(), [trail]);
  // Another caller gets an answer of their own, and until it is there nothing is shown to them.
  const asks = client.caller !== undefined;
  const rights = useMemo(
    () => new Rights(asks ? (checks) => using.current.caller!(checks) : undefined),
    [who, asks],
  );
  useEffect(() => {
    rights.start();
    return () => rights.stop();
  }, [rights]);
  const lists = useSyncExternalStore(rights.subscribe, rights.lists, rights.lists);
  // Who is signed in may have another role by now. The sign-in around the screens asks about it.
  const account = useContext(AccountPlace);
  const heard = useRef<{ rights: Rights; lists: string } | null>(null);
  useEffect(() => {
    if (rights.answer === null) return;
    const before = heard.current;
    heard.current = { rights, lists };
    if (before?.rights === rights && before.lists !== lists) account?.changed();
  }, [rights, lists]);
  const open = useMemo(
    () => (rights.answer ? openScreens(screens, rights.answer) : null),
    [rights, lists, screens],
  );
  // It is a new one with each answer, so that what shows the day is shown again.
  const today = useMemo(
    () => () => rights.today(meta.service?.time_zone),
    [rights, lists, meta.service?.time_zone],
  );
  const home = useMemo(() => {
    const can = (screen: string) => !open || !Object.hasOwn(screens, screen) || open.has(screen);
    if (can(ui.start)) return ui.start;
    return (ui.navigation ?? []).find((item) => can(item.screen))?.screen ?? null;
  }, [open, screens, ui]);
  const leads = useCallback(
    (to: Go | null | undefined): to is Go =>
      offered(to) && (!open || !Object.hasOwn(screens, to.screen) || open.has(to.screen)),
    [open, screens],
  );
  const first = home ?? ui.start;
  // An address without a screen is the first one the caller can use. That may be another one by
  // now: what the user has written in the one they are at is not taken from them.
  const { held, tell } = useHeld();
  const holds = useRef(held);
  holds.current = held;
  const stood = useRef<{ who: object; hash: string; here: Go } | null>(null);
  const here = useMemo(() => {
    const before = stood.current;
    const stays = before?.who === who && before.hash === hash && holds.current;
    return readAddress(hash, screens) ?? (stays ? before.here : { screen: first });
  }, [who, hash, screens, first]);
  useEffect(() => {
    stood.current = { who, hash, here };
  }, [who, hash, here]);

  const go = useCallback((to: Go) => {
    if (offered(to)) window.location.hash = address(to);
  }, []);
  // The first step is where the user came to the application: "back" never leaves it.
  const back = useCallback(() => {
    if (trail.now.step > 0) window.history.back();
    else window.location.hash = address({ screen: first });
  }, [first, trail]);

  const listeners = useRef(new Map<string, Set<() => void>>());
  const subscribe = useCallback((view: string, listener: () => void) => {
    const all = listeners.current;
    if (!all.has(view)) all.set(view, new Set());
    all.get(view)!.add(listener);
    return () => void all.get(view)?.delete(listener);
  }, []);
  const versions = useRef({ all: 0, views: new Map<string, number>() });
  const refresh = useCallback((views?: readonly string[]) => {
    const counted = versions.current;
    if (!views) counted.all++;
    for (const view of views ?? []) counted.views.set(view, (counted.views.get(view) ?? 0) + 1);
    // A view that is named twice is asked once.
    for (const view of new Set(views ?? listeners.current.keys())) {
      for (const listener of [...(listeners.current.get(view) ?? [])]) listener();
    }
  }, []);
  const version = useCallback(
    (view: string) => versions.current.all + (versions.current.views.get(view) ?? 0),
    [],
  );
  // What a screen has read is gone with the screen, and with the one who was signed in.
  const place = address(here);
  const reads = useMemo(() => new Reads(), [who, place]);
  // The same user has signed in again. What they see and have typed is theirs, and stays. Everything
  // is asked again: it may be a while since the session ended.
  const spoke = useRef({ client, who });
  useEffect(() => {
    const before = spoke.current;
    spoke.current = { client, who };
    if (before.client === client || before.who !== who) return;
    rights.again();
    refresh();
  }, [client, who, rights, refresh]);

  const shared = useMemo<Shared>(() => {
    const enumLabel = (type: string, value: string) => {
      if (!under(meta.types, type)) return undefined;
      const label = under(under(ui.enums, type), value);
      return label === undefined ? value : t(label);
    };
    return {
      client,
      who,
      meta,
      ui,
      language,
      setLanguage,
      words,
      t,
      enumLabel,
      here,
      go,
      back,
      subscribe,
      refresh,
      version,
      reads,
      remembered,
      announce,
      report,
      onSignIn,
      rights,
      open,
      home,
      leads,
      ownError,
    };
  }, [
    client,
    who,
    meta,
    ui,
    language,
    words,
    t,
    setLanguage,
    here,
    go,
    back,
    subscribe,
    refresh,
    version,
    reads,
    remembered,
    announce,
    report,
    onSignIn,
    rights,
    // The same rights with another answer: what reads them is shown again.
    lists,
    open,
    home,
    leads,
    ownError,
  ]);

  return (
    <BaseContext.Provider value={mine}>
      <Ways.Provider value={leads}>
        <Today.Provider value={today}>
          <Written.Provider value={tell}>
            <Context.Provider value={shared}>{children}</Context.Provider>
          </Written.Provider>
        </Today.Provider>
      </Ways.Provider>
    </BaseContext.Provider>
  );
}

// --- What a screen remembers --------------------------------------------------------------------

/**
 * A place for what the user has set on this screen, so that it is the same when they come back to
 * it. It is the place of the step the screen was opened in, also while the user leaves it. All the
 * components of the screen share it, so each one needs a `name` of its own. One without a name
 * cannot be told from another like it, and remembers nothing.
 */
export function useRemembered(name: string | undefined): Map<string, unknown> {
  const { remembered } = useUi();
  const [mine] = useState(() => (name === undefined ? new Map<string, unknown>() : remembered()));
  return mine;
}

/**
 * A state that is the same when the user comes back to the screen. `what` is what it is of the
 * component `name`. `keep` gives what is remembered of it, when that is not all of it.
 */
export function useKept<T>(
  name: string | undefined,
  what: string,
  first: () => T,
  keep: (value: T) => T = (value) => value,
) {
  const mine = useRemembered(name);
  const key = `${name} ${what}`;
  const [value, set] = useState<T>(() => (mine.has(key) ? (mine.get(key) as T) : first()));
  useEffect(() => void mine.set(key, keep(value)), [mine, key, value]);
  return [value, set] as const;
}

// --- Views --------------------------------------------------------------------------------------

export interface Rows {
  /** A view is waiting, has rows, has no rows, or failed. */
  state: Loaded["state"];
  rows: Row[];
  /** How many rows the view has in all, when it said so. */
  total: number | null;
  /** With rows, the view could not be asked again, and the rows are from the answer before. */
  error: unknown;
  /** The view is asked again. The rows shown are from the answer before. */
  asking: boolean;
  hasMore: boolean;
  /** How many times the view has been answered from its start. */
  round: number;
  loadingMore: boolean;
  /** The next page could not be read. The rows stay, and `more` tries again. */
  moreError: unknown;
  more(): void;
  retry(): void;
}

/** How many rows the user had asked for, and with which request. */
export interface Reached {
  request: string;
  count: number;
}

/**
 * The rows of a view. Asks again when the request changes and when a command made the view out of
 * date, and keeps the rows it has until the answer is there: as many as the user had asked for, so
 * that no row they are at goes away. With `skip`, nothing is asked. `before` is how far the user
 * had come when they left the screen: the first answer goes as far.
 */
export function useRows(
  view: string,
  request: RowsRequest,
  skip = false,
  before: Reached | null = null,
): Rows {
  const { client, who, subscribe, rights } = useUi();
  // The one who signs in again has another client, and every view is then asked again.
  const latest = useRef(client);
  latest.current = client;
  const key = JSON.stringify(request);
  // The rows are the ones of the caller who asked. To the next one, the view only waits.
  const [held, setHeld] = useState({ who, loaded: WAITING, round: 0 });
  const mine = held.who === who ? held : { who, loaded: WAITING, round: 0 };
  const { loaded, round } = mine;
  const setLoaded = useCallback(
    (step: (now: Loaded) => Loaded, answered = false) =>
      setHeld((now) => {
        const own = now.who === who;
        return {
          who,
          loaded: step(own ? now.loaded : WAITING),
          round: (own ? now.round : 0) + (answered ? 1 : 0),
        };
      }),
    [who],
  );
  const [again, setAgain] = useState(0);
  // The request that may still answer: a new one, or leaving the screen, stops the one before.
  const run = useRef<AbortController | null>(null);
  // What the rows that are shown are the answer to, and how many of them the user has asked for.
  const shown = useRef<{ who: object; view: string; key: string } | null>(null);
  const wanted = useRef(0);

  useEffect(() => {
    if (skip) {
      // What was read was the answer to another question than the one that is not asked now.
      shown.current = null;
      setLoaded((now) => (now.state === "waiting" ? now : WAITING));
      return;
    }
    const control = new AbortController();
    run.current = control;
    const { signal } = control;
    const isSame =
      shown.current?.who === who && shown.current.view === view && shown.current.key === key;
    const reached = !shown.current && before?.request === key ? before.count : 0;
    const enough = isSame ? wanted.current : reached;
    setLoaded((now) => rowsStep(now, { type: "ask" }));
    // Asked a moment later: React shows a component twice while developing, and takes the first
    // one away at once. That one has then asked for nothing.
    const start = async () => {
      await Promise.resolve();
      if (signal.aborted) return;
      try {
        const rows: Row[] = [];
        let cursor: string | null = null;
        let total: number | undefined;
        do {
          const request: object = cursor ? { ...JSON.parse(key), cursor } : JSON.parse(key);
          const page = await latest.current.view(view, request, { signal });
          if (signal.aborted) return;
          rows.push(...(page.items as Row[]));
          cursor = page.page_info.has_more ? page.page_info.next_cursor : null;
          total = page.page_info.total ?? total;
        } while (cursor && rows.length < enough);
        shown.current = { who, view, key };
        wanted.current = rows.length;
        setLoaded((now) => rowsStep(now, { type: "answer", rows, cursor, total }), true);
      } catch (error) {
        const keep = isSame && keepsRows(error);
        if (signal.aborted) return;
        setLoaded((now) => rowsStep(now, { type: "failed", error, keep }));
        rights.refused(error);
      }
    };
    void start();
    return () => control.abort();
  }, [who, view, key, skip, again, setLoaded, rights]);

  // The rows are out of date from now on, and not first when the request is on its way.
  const ask = useCallback(() => {
    if (!skip) setLoaded((now) => rowsStep(now, { type: "ask" }));
    setAgain((n) => n + 1);
  }, [skip, setLoaded]);
  useEffect(() => subscribe(view, ask), [view, subscribe, ask]);

  const more = () => {
    const { cursor } = loaded;
    const signal = run.current?.signal;
    if (!cursor || loaded.loadingMore || loaded.asking || !signal || signal.aborted) return;
    wanted.current = loaded.rows.length + 1;
    setLoaded((now) => rowsStep(now, { type: "more" }));
    client.view(view, { ...JSON.parse(key), cursor }, { signal }).then(
      (page) => {
        if (signal.aborted) return;
        const next = page.page_info.has_more ? page.page_info.next_cursor : null;
        const rows = page.items as Row[];
        const { total } = page.page_info;
        wanted.current = loaded.rows.length + rows.length;
        setLoaded((now) => rowsStep(now, { type: "page", rows, cursor: next, total }));
      },
      (error) => signal.aborted || setLoaded((now) => rowsStep(now, { type: "pageFailed", error })),
    );
  };

  return {
    state: loaded.state,
    rows: loaded.rows,
    total: loaded.total,
    error: loaded.error,
    asking: loaded.asking,
    round,
    hasMore: loaded.cursor !== null,
    loadingMore: loaded.loadingMore,
    moreError: loaded.moreError,
    more,
    retry: ask,
  };
}

/**
 * How the view that a row is from is doing. While it is asked again, and after that failed, the row
 * may be another one than the service has: a form waits with what it takes from it.
 */
export const Around = createContext<{
  asking: boolean;
  failed: boolean;
  error?: unknown;
  retry(): void;
}>({ asking: false, failed: false, retry: () => {} });

/** What a component inside the rows of a view is told about the view. */
export function useAround({ asking, error, retry }: Pick<Rows, "asking" | "error" | "retry">) {
  const failed = error !== null;
  return useMemo(() => ({ asking, failed, error, retry }), [asking, failed, error, retry]);
}

// --- What a screen reads once -------------------------------------------------------------------

const NOT_ASKED: Read<never> = { data: null, error: null, loading: false };
const nothing = () => () => {};

/**
 * Something that several components of the screen show, read once for all of them. With the name
 * of a view, it is read again when a command made the view out of date. Without a key, nothing.
 */
function useRead<T>(
  key: string | null,
  load: (before: unknown, version: number) => Promise<T>,
  view = "",
): Read<T> & { retry(): void } {
  const { reads, subscribe, version, rights } = useUi();
  const [, changed] = useState(0);
  useEffect(
    () => (view ? subscribe(view, () => changed((n) => n + 1)) : undefined),
    [view, subscribe],
  );
  const count = view ? version(view) : 0;
  const latest = useRef(load);
  latest.current = load;
  const run = async (before: unknown) => {
    try {
      return await latest.current(before, count);
    } catch (error) {
      rights.refused(error);
      throw error;
    }
  };
  useEffect(() => {
    if (key !== null) reads.need(key, run, count);
  }, [reads, key, count]);
  const listen = useCallback(
    (listener: () => void) => (key === null ? nothing() : reads.subscribe(key, listener)),
    [reads, key],
  );
  const get = () => (key === null ? NOT_ASKED : reads.get<T>(key));
  const read = useSyncExternalStore(listen, get, get);
  return { ...read, retry: () => key !== null && reads.again(key, run) };
}

/** What the lists of options are asked again by, as a view is by its name. No view is called so. */
const OPTIONS = "(options)";

/**
 * The options of a choice set that the caller may see. Without a set, nothing is asked. With
 * `archived`, also the ones that are archived.
 */
export function useOptions(
  set: string | undefined,
  archived = false,
): Read<Option[]> & { retry(): void } {
  const { client } = useUi();
  const key = set === undefined ? null : `${archived ? "all " : ""}options ${set}`;
  return useRead(
    key,
    async () => {
      const { items } = archived
        ? await client.options.list(set!, { include_archived: true })
        : await client.options.list(set!);
      return items;
    },
    OPTIONS,
  );
}

/** The rows of a view that the user chooses from, as far as they are read. */
export interface RowsToChoose {
  rows: Row[];
  loading: boolean;
  error: unknown;
  /** Every row has been read. */
  done: boolean;
  /** Reads the next rows, when there are more and nothing stands in the way. */
  more(): void;
  /** Tries again after an error. */
  retry(): void;
}

/**
 * The rows of a view, for a list the user chooses from. The first ones are read at once, as many
 * as the view gives in one answer, and the rest when they are looked for: every row can be
 * reached, and nobody waits for all of them. Without a view, nothing is asked. `label` is what
 * the user reads, and its first field is the order of the rows.
 */
export function useRowsToChoose(
  view: string | undefined,
  params: object = {},
  label: Options["label"] = "",
): RowsToChoose {
  const { client, meta, rights } = useUi();
  const known = view === undefined ? undefined : under(meta.views, view);
  // Not every row is read at once, so the service puts them in order when it can.
  const [first = ""] = labelFields(label);
  const sort = known?.sort_by?.includes(first) ? { sort_by: [{ field: first, dir: "asc" }] } : {};
  const body = JSON.stringify({ params, ...sort, limit: known?.max_limit ?? 100 });
  const key = view === undefined ? null : `view ${view} ${body}`;
  const load = async (before: unknown, version: number) => {
    const read = await readOn(
      (cursor) => client.view(view!, { ...JSON.parse(body), ...(cursor ? { cursor } : {}) }),
      before as SoFar | null,
      version,
    );
    rights.refused(read.error);
    return read;
  };
  const read = useRead<SoFar>(key, load, view);
  const { data, loading, retry } = read;
  const error = data?.error ?? read.error;
  const done = data !== null && error === null && data.cursor === null;
  return {
    rows: data?.rows ?? [],
    loading,
    error: loading ? null : error,
    done,
    more: () => {
      if (!loading && !done && error === null) retry();
    },
    retry,
  };
}

// --- Commands -----------------------------------------------------------------------------------

/** Whether the component is still on the screen, for what answers after the user has left. */
export function useShown() {
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  return shown;
}

/**
 * A state that belongs to the one who is signed in, such as an error, or a request that waits. It
 * is `none` for the next one, and what is set by something the one before asked for is dropped.
 */
export function useTheirs<T>(none: T): readonly [T, (value: T) => void] {
  const { client, who } = useUi();
  const [held, hold] = useState({ client, who, value: none });
  const using = useRef({ client, who });
  using.current = { client, who };
  const set = useCallback(
    (value: T) => {
      if (using.current.who === who) hold({ client: using.current.client, who, value });
    },
    [who],
  );
  // That they must sign in is no longer so when they have.
  const ended = held.client !== client && mustSignIn(held.value);
  return [held.who === who && !ended ? held.value : none, set];
}

/** Whether something that is kept is that the session has ended, as it is or as an `error` in it. */
const mustSignIn = (held: unknown) =>
  errorCode(held) === "Unauthorized" || errorCode(at(held, "error")) === "Unauthorized";

/** What follows a command that went well. A function gets the output, and gives the way. */
export type After = "stay" | "back" | ((output: Row) => Go | null);

export interface Running {
  busy: boolean;
  error: unknown;
  /** Sends the command. Resolves to whether it went well. */
  send(body: Row): Promise<boolean>;
  /** Sends the last request once more, with the same idempotency key. */
  retry(): Promise<boolean>;
  clear(): void;
  /**
   * What is written on the page is what was sent, and it is on its way, or saved and the user is
   * being moved. `useLeaveGuard` asks it, so that nobody is asked about what is not lost.
   */
  isSent(): boolean;
}

type Result = { data: object; invalidates: string[] };

/**
 * Runs a command: one request at a time, then the views it made out of date, then `after`. The
 * user is told that what `name` names went well: nothing else on the screen may say so. When it
 * failed after they left, they are told that too, with `where`, which also says which row it was.
 */
export function useCommand(
  command: string,
  { name, where = name }: { name: Text; where?: Text },
  after: After = "stay",
  /** The command went well and the user stays. Not `here`: someone else is signed in by now. */
  onStay?: (here: boolean) => void,
): Running {
  const ui = useUi();
  const deeds = useContext(DeedsHere);
  const { client, who, meta, here, go, back, refresh, announce, report, words, rights, leads, t } =
    ui;
  const place = useRef(here);
  place.current = here;
  const [busy, setBusy] = useTheirs(false);
  const [error, setError] = useTheirs<unknown>(null);
  const idempotency = under(meta.commands, command)?.idempotency;
  const keyed = idempotency === "optional" || idempotency === "required";
  const using = useRef({ client, who });
  using.current = { client, who };
  // While the request runs, the user cannot send it again.
  const sender = useMemo(
    () =>
      new Sender<Result>(
        (body, key) => using.current.client.command(command, body, { idempotencyKey: key }),
        () => (keyed ? newKey() : undefined),
      ),
    [who, command, keyed],
  );
  // A command that answers after its screen was left does not move the user.
  const shown = useShown();
  const then = useRef({ after, onStay, leads });
  then.current = { after, onStay, leads };
  // Who is signed in now, and who sent the last request from here.
  const asked = useRef(who);
  // What was written when the last request was sent, and whether that request has it.
  const written = useRef("");
  const holds = useRef(false);

  const follow = async (request: Promise<Result> | null): Promise<boolean> => {
    if (!request) return false;
    asked.current = who;
    holds.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await request;
      rights.again();
      refresh(result.invalidates);
      announce(`${words.done}: ${t(name)}`);
      deeds?.done();
      if (!shown.current) return true;
      // When the user stays, the page clears what was sent, and what is written then is new.
      const stays = (here: boolean) => {
        holds.current = false;
        then.current.onStay?.(here);
      };
      if (using.current.who !== who) {
        // The next one is not moved by it. What was sent is done with, and is not theirs to send.
        if (asked.current === who) stays(false);
        return true;
      }
      const { after, leads } = then.current;
      if (after === "back") back();
      else if (after === "stay") stays(true);
      else {
        const to = after(result.data as Row);
        // A way to the screen the user is at, or to one they cannot use, is no way: they stay, and
        // what was sent is done with.
        if (leads(to) && address(to) !== address(place.current)) go(to);
        else stays(true);
      }
      return true;
    } catch (failure) {
      holds.current = false;
      // An answer that refuses is an answer too: what can be done now may be something else.
      if (errorCode(failure) !== null) rights.again();
      if (shown.current) {
        setError(failure ?? new Error("failed"));
        // What went well before is not what the user reads now.
        announce(null);
      } else report(t(where), failure, () => void follow(sender.again()));
      if (errorCode(failure) === "VersionConflict") refresh();
      // The choices are old: one of them was archived after they were read.
      if (errorCode(failure) === "OptionArchived") refresh([OPTIONS]);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    error,
    send: (body) => {
      const request = sender.send(body);
      if (request) written.current = writtenNow();
      return follow(request);
    },
    retry: () => follow(sender.again()),
    clear: () => setError(null),
    isSent: () => holds.current && written.current === writtenNow(),
  };
}
