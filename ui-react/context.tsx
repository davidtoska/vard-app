// What every component shares: the service, the language, the address and the views on the screen.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  address,
  at,
  errorCode,
  errorText,
  type Format,
  type Go,
  keepsRows,
  type Loaded,
  newKey,
  offered,
  pickLanguage,
  type Read,
  Reads,
  type Row,
  readAddress,
  rowsStep,
  Sender,
  type ServiceMeta,
  type Text,
  textIn,
  type Uploaded,
  WAITING,
  wordsFor,
} from "./core.ts";
import { ICONS } from "./icons.ts";

/** What the components ask the service for. The client in gen/client.ts is one. */
export interface UiClient {
  view(
    name: string,
    body?: object,
    /** A client that takes a signal stops the request when the screen is left. */
    request?: { signal?: AbortSignal },
  ): Promise<{
    items: object[];
    page_info: { has_more: boolean; next_cursor: string | null; total?: number };
  }>;
  command(
    name: string,
    input: object,
    request?: { idempotencyKey?: string },
  ): Promise<{ data: object; invalidates: string[] }>;
  options: {
    list(set: string): Promise<{ items: { id: string; label: string; active: boolean }[] }>;
  };
  files: {
    upload(command: string, input: string, file: File): Promise<Uploaded>;
    download(entity: string, id: string, field: string): Promise<Response>;
  };
}

/** The parts of a vard-ui/1 document that are not a screen. */
export interface Interface {
  name: string;
  languages: string[];
  start: string;
  navigation?: { screen: string; label: Text; icon?: string }[];
  enums?: Record<string, Record<string, Text>>;
}

export interface ScreenDef {
  // The address gives each param a value of its type before the screen is shown.
  component: (props: { params: any }) => ReactNode;
  /** The type of each param. */
  params: Record<string, string>;
}

interface Shared extends Format {
  client: UiClient;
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
  onSignIn?: () => void;
}

const Context = createContext<Shared | null>(null);

export function useUi(): Shared {
  const shared = useContext(Context);
  if (!shared) throw new Error("This component must be inside <VardUi>.");
  return shared;
}

const onHash = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};
const wanted = (): readonly string[] =>
  typeof navigator === "undefined" ? [] : (navigator.languages ?? []);

/**
 * Where the language the user chose is kept, so that it holds the next time too. It is the only
 * thing that is kept: what a view returned is never stored.
 */
const LANGUAGE_KEY = "vui-language";

/** The language the user chose before. A browser may refuse the store: then there is none. */
function keptLanguage(): string | null {
  try {
    return window.localStorage?.getItem(LANGUAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function keepLanguage(language: string): void {
  try {
    window.localStorage?.setItem(LANGUAGE_KEY, language);
  } catch {}
}

/** How long the user is told that something went well. */
const NOTICE_MS = 5000;

export interface ProviderProps {
  client: UiClient;
  meta: ServiceMeta;
  ui: Interface;
  screens: Record<string, ScreenDef>;
  /** Lets the user sign in. How is up to the application. */
  onSignIn?: () => void;
  /**
   * The language the application wants, such as the one of a profile. It comes before the one the
   * user chose here earlier, and before the ones of the browser.
   */
  language?: string;
  /** The user chose a language. The application may keep it where it keeps a profile. */
  onLanguage?: (language: string) => void;
  children: ReactNode;
}

export function Provider(props: ProviderProps) {
  const { client, meta, ui, screens, onSignIn, children } = props;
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

  // What went well is said in one place that is always there, so that a screen reader reads it.
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const said = useRef(0);
  const announce = useCallback((text: string | null) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = null;
    setNotice(text === null ? null : { id: ++said.current, text });
    if (text !== null) noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);
  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  // What failed where the user no longer is. It is theirs: another one who signs in never sees it.
  const [failures, setFailures] = useState<
    { id: number; what: string; error: unknown; retry?: () => void }[]
  >([]);
  const report = useCallback((what: string, error: unknown, retry?: () => void) => {
    const id = ++said.current;
    setFailures((now) => [...now, { id, what, error, retry }]);
  }, []);
  useEffect(() => () => setFailures([]), [client]);
  const close = (id: number) => {
    setFailures((now) => now.filter((failure) => failure.id !== id));
    // The keyboard was at a button that is gone.
    document.querySelector<HTMLElement>(".vui-main")?.focus({ preventScroll: true });
  };

  const hash = useSyncExternalStore(
    onHash,
    () => window.location.hash,
    () => "",
  );
  const here = useMemo(
    () => readAddress(hash, screens) ?? { screen: ui.start },
    [hash, screens, ui],
  );

  // The addresses the user has been at, so that "back" never leaves the application.
  const trail = useRef<string[]>([]);
  useEffect(() => {
    const steps = trail.current;
    if (steps[steps.length - 2] === hash) steps.pop();
    else if (steps[steps.length - 1] !== hash) steps.push(hash);
  }, [hash]);

  const go = useCallback((to: Go) => {
    if (offered(to)) window.location.hash = address(to);
  }, []);
  const back = useCallback(() => {
    if (trail.current.length > 1) window.history.back();
    else window.location.hash = address({ screen: ui.start });
  }, [ui]);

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
  const reads = useMemo(() => new Reads(), [client, place]);

  const shared = useMemo<Shared>(() => {
    const words = wordsFor(language);
    const t = (text: Text) => textIn(text, language, ui.languages);
    const enumLabel = (type: string, value: string) => {
      if (!Object.hasOwn(meta.types, type)) return undefined;
      const label = ui.enums?.[type]?.[value];
      return label === undefined ? value : t(label);
    };
    return {
      client,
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
      announce,
      report,
      onSignIn,
    };
  }, [
    client,
    meta,
    ui,
    language,
    setLanguage,
    here,
    go,
    back,
    subscribe,
    refresh,
    version,
    reads,
    announce,
    report,
    onSignIn,
  ]);

  return (
    <Context.Provider value={shared}>
      {children}
      <div className="vui-failures" lang={language}>
        {failures.map(({ id, what, error, retry }) => (
          <div key={id} className="vui-error" role="alert">
            <span>
              {`${what}: ${
                errorCode(error) === "VersionConflict"
                  ? shared.words.changedAway
                  : errorText(error, shared.words)
              }`}
            </span>
            {retry && errorCode(error) === null && (
              <button
                type="button"
                className="vui-button vui-normal vui-small"
                onClick={() => {
                  close(id);
                  retry();
                }}
              >
                {shared.words.tryAgain}
              </button>
            )}
            <button
              type="button"
              className="vui-button vui-normal vui-small"
              onClick={() => close(id)}
            >
              {shared.words.close}
            </button>
          </div>
        ))}
      </div>
      <div className="vui-toasts" aria-live="polite" aria-atomic="true" lang={language}>
        {notice && (
          <p key={notice.id} className="vui-toast">
            <svg className="vui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d={ICONS.check} />
            </svg>
            {notice.text}
          </p>
        )}
      </div>
    </Context.Provider>
  );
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
  loadingMore: boolean;
  /** The next page could not be read. The rows stay, and `more` tries again. */
  moreError: unknown;
  more(): void;
  retry(): void;
}

/**
 * The rows of a view. Asks again when the request changes and when a command made the view out of
 * date, and keeps the rows it has until the answer is there: as many as the user had asked for, so
 * that no row they are at goes away. With `skip`, nothing is asked.
 */
export function useRows(view: string, request: object, skip = false): Rows {
  const { client, subscribe } = useUi();
  const key = JSON.stringify(request);
  const [loaded, setLoaded] = useState<Loaded>(WAITING);
  const [again, setAgain] = useState(0);
  // The request that may still answer: a new one, or leaving the screen, stops the one before.
  const run = useRef<AbortController | null>(null);
  // What the rows that are shown are the answer to, and how many of them the user has asked for.
  const shown = useRef<{ client: UiClient; view: string; key: string } | null>(null);
  const wanted = useRef(0);

  useEffect(() => {
    if (skip) return;
    const control = new AbortController();
    run.current = control;
    const { signal } = control;
    const isSame =
      shown.current?.client === client && shown.current.view === view && shown.current.key === key;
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
          const page = await client.view(view, request, { signal });
          if (signal.aborted) return;
          rows.push(...(page.items as Row[]));
          cursor = page.page_info.has_more ? page.page_info.next_cursor : null;
          total = page.page_info.total ?? total;
        } while (cursor && isSame && rows.length < wanted.current);
        shown.current = { client, view, key };
        wanted.current = rows.length;
        setLoaded((now) => rowsStep(now, { type: "answer", rows, cursor, total }));
      } catch (error) {
        const keep = isSame && keepsRows(error);
        if (!signal.aborted) setLoaded((now) => rowsStep(now, { type: "failed", error, keep }));
      }
    };
    void start();
    return () => control.abort();
  }, [client, view, key, skip, again]);

  // The rows are out of date from now on, and not first when the request is on its way.
  const ask = useCallback(() => {
    if (!skip) setLoaded((now) => rowsStep(now, { type: "ask" }));
    setAgain((n) => n + 1);
  }, [skip]);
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
    hasMore: loaded.cursor !== null,
    loadingMore: loaded.loadingMore,
    moreError: loaded.moreError,
    more,
    retry: ask,
  };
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
  load: () => Promise<T>,
  view = "",
): Read<T> & { retry(): void } {
  const { reads, subscribe, version } = useUi();
  const [, changed] = useState(0);
  useEffect(
    () => (view ? subscribe(view, () => changed((n) => n + 1)) : undefined),
    [view, subscribe],
  );
  const count = view ? version(view) : 0;
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    if (key !== null) reads.need(key, () => latest.current(), count);
  }, [reads, key, count]);
  const listen = useCallback(
    (listener: () => void) => (key === null ? nothing() : reads.subscribe(key, listener)),
    [reads, key],
  );
  const get = () => (key === null ? NOT_ASKED : reads.get<T>(key));
  const read = useSyncExternalStore(listen, get, get);
  return { ...read, retry: () => key !== null && reads.again(key, () => latest.current()) };
}

export interface Option {
  id: string;
  label: string;
  active: boolean;
}

/** The options of a choice set that the caller may see. Without a set, nothing is asked. */
export function useOptions(set: string | undefined): Read<Option[]> & { retry(): void } {
  const { client } = useUi();
  return useRead(set === undefined ? null : `options ${set}`, async () => {
    const { items } = await client.options.list(set!);
    return items;
  });
}

/**
 * Every row of a view, for a list the user chooses from: all the pages are read, so that every
 * row can be reached. Without a view, nothing is asked.
 */
export function useAllRows(
  view: string | undefined,
  params: object = {},
): Read<Row[]> & { retry(): void } {
  const { client } = useUi();
  const body = JSON.stringify({ params });
  const key = view === undefined ? null : `view ${view} ${body}`;
  const load = async () => {
    const rows: Row[] = [];
    let cursor: string | null = null;
    do {
      const request: object = cursor ? { ...JSON.parse(body), cursor } : JSON.parse(body);
      const page = await client.view(view!, request);
      rows.push(...(page.items as Row[]));
      cursor = page.page_info.has_more ? page.page_info.next_cursor : null;
    } while (cursor);
    return rows;
  };
  return useRead(key, load, view);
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
}

type Result = { data: object; invalidates: string[] };

/**
 * Runs a command: one request at a time, then the views it made out of date, then `after`. The
 * user is told that what `name` names went well: nothing else on the screen may say so. When it
 * failed after they left, they are told that too, with `where`, which also says which row it was.
 */
export function useCommand(
  command: string,
  { name, where = name }: { name: string; where?: string },
  after: After = "stay",
  onStay?: () => void,
): Running {
  const { client, meta, go, back, refresh, announce, report, words } = useUi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const idempotency = meta.commands[command]?.idempotency;
  const keyed = idempotency === "optional" || idempotency === "required";
  // While the request runs, the user cannot send it again.
  const sender = useMemo(
    () =>
      new Sender<Result>(
        (body, key) => client.command(command, body, { idempotencyKey: key }),
        () => (keyed ? newKey() : undefined),
      ),
    [client, command, keyed],
  );
  // A command that answers after its screen was left does not move the user.
  const shown = useShown();
  const then = useRef({ after, onStay });
  then.current = { after, onStay };

  const follow = async (request: Promise<Result> | null): Promise<boolean> => {
    if (!request) return false;
    setBusy(true);
    setError(null);
    try {
      const result = await request;
      refresh(result.invalidates);
      announce(`${words.done}: ${name}`);
      if (!shown.current) return true;
      const { after, onStay } = then.current;
      if (after === "back") back();
      else if (after === "stay") onStay?.();
      else {
        const to = after(result.data as Row);
        if (to) go(to);
      }
      return true;
    } catch (failure) {
      if (shown.current) {
        setError(failure ?? new Error("failed"));
        // What went well before is not what the user reads now.
        announce(null);
      } else report(where, failure, () => void follow(sender.again()));
      if (errorCode(failure) === "VersionConflict") refresh();
      return false;
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    error,
    send: (body) => follow(sender.send(body)),
    retry: () => follow(sender.again()),
    clear: () => setError(null),
  };
}

/** The id of a row as a key for React, and the place in the list when it has none. */
export const rowKey = (row: Row, index: number) => {
  const id = at(row, "id");
  return typeof id === "string" || typeof id === "number" ? `id ${id}` : `at ${index}`;
};
