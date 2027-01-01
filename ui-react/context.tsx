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
  type Format,
  type Go,
  offered,
  pickLanguage,
  type Row,
  readAddress,
  type ServiceMeta,
  type Text,
  textIn,
  type Uploaded,
  wordsFor,
} from "./core.ts";

/** What the components ask the service for. The client in gen/client.ts is one. */
export interface UiClient {
  view(
    name: string,
    body?: object,
  ): Promise<{ items: object[]; page_info: { has_more: boolean; next_cursor: string | null } }>;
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

export interface ProviderProps {
  client: UiClient;
  meta: ServiceMeta;
  ui: Interface;
  screens: Record<string, ScreenDef>;
  /** Lets the user sign in. How is up to the application. */
  onSignIn?: () => void;
  children: ReactNode;
}

export function Provider({ client, meta, ui, screens, onSignIn, children }: ProviderProps) {
  const [language, setLanguage] = useState(() => pickLanguage(ui.languages, navigator.languages));
  const hash = useSyncExternalStore(onHash, () => window.location.hash);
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
  const refresh = useCallback((views?: readonly string[]) => {
    for (const view of views ?? listeners.current.keys()) {
      for (const listener of [...(listeners.current.get(view) ?? [])]) listener();
    }
  }, []);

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
      onSignIn,
    };
  }, [client, meta, ui, language, here, go, back, subscribe, refresh, onSignIn]);

  return <Context.Provider value={shared}>{children}</Context.Provider>;
}

// --- Views --------------------------------------------------------------------------------------

export interface Rows {
  /** A view is waiting, has rows, has no rows, or failed. */
  state: "waiting" | "rows" | "empty" | "error";
  rows: Row[];
  error: unknown;
  hasMore: boolean;
  loadingMore: boolean;
  more(): void;
  retry(): void;
}

interface Loaded {
  state: Rows["state"];
  rows: Row[];
  cursor: string | null;
  error: unknown;
  loadingMore: boolean;
}

const WAITING: Loaded = {
  state: "waiting",
  rows: [],
  cursor: null,
  error: null,
  loadingMore: false,
};

/**
 * The rows of a view. Asks again when the request changes and when a command made the view out of
 * date. With `all`, every page is read, for a list the user chooses from.
 */
export function useRows(view: string, request: object, all = false): Rows {
  const { client, subscribe } = useUi();
  const key = JSON.stringify(request);
  const [loaded, setLoaded] = useState<Loaded>(WAITING);
  const [again, setAgain] = useState(0);
  const run = useRef(0);

  useEffect(() => {
    const id = ++run.current;
    // A component without a view asks for nothing.
    if (view === "") return;
    const current = () => id === run.current;
    const load = async () => {
      const rows: Row[] = [];
      let cursor: string | null = null;
      do {
        const body: object = cursor ? { ...JSON.parse(key), cursor } : JSON.parse(key);
        const page = await client.view(view, body);
        rows.push(...(page.items as Row[]));
        cursor = page.page_info.has_more ? page.page_info.next_cursor : null;
      } while (all && cursor && current());
      return { rows, cursor };
    };
    load().then(
      ({ rows, cursor }) => {
        if (!current()) return;
        const state = rows.length ? "rows" : "empty";
        setLoaded({ state, rows, cursor, error: null, loadingMore: false });
      },
      (error) => current() && setLoaded({ ...WAITING, state: "error", error }),
    );
  }, [client, view, key, all, again]);

  useEffect(() => subscribe(view, () => setAgain((n) => n + 1)), [view, subscribe]);

  const more = () => {
    const { cursor } = loaded;
    if (!cursor || loaded.loadingMore) return;
    const id = run.current;
    setLoaded((now) => ({ ...now, loadingMore: true }));
    client.view(view, { ...JSON.parse(key), cursor }).then(
      (page) => {
        if (id !== run.current) return;
        setLoaded((now) => ({
          ...now,
          rows: [...now.rows, ...(page.items as Row[])],
          cursor: page.page_info.has_more ? page.page_info.next_cursor : null,
          loadingMore: false,
        }));
      },
      (error) => id === run.current && setLoaded({ ...WAITING, state: "error", error }),
    );
  };

  return {
    state: loaded.state,
    rows: loaded.rows,
    error: loaded.error,
    hasMore: loaded.cursor !== null,
    loadingMore: loaded.loadingMore,
    more,
    retry: () => {
      setLoaded(WAITING);
      setAgain((n) => n + 1);
    },
  };
}

// --- Commands -----------------------------------------------------------------------------------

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

/** Runs a command: one request at a time, then the views it made out of date, then `after`. */
export function useCommand(command: string, after: After = "stay", onStay?: () => void): Running {
  const { client, meta, go, back, refresh } = useUi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const last = useRef<{ body: Row; key?: string } | null>(null);
  const running = useRef(false);

  const attempt = async (): Promise<boolean> => {
    const request = last.current;
    // While the request runs, the user cannot send it again.
    if (!request || running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await client.command(command, request.body, { idempotencyKey: request.key });
      refresh(result.invalidates);
      if (after === "back") back();
      else if (after === "stay") onStay?.();
      else {
        const to = after(result.data as Row);
        if (to) go(to);
      }
      return true;
    } catch (failure) {
      setError(failure);
      if (errorCode(failure) === "VersionConflict") refresh();
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const send = (body: Row) => {
    const idempotency = meta.commands[command]?.idempotency;
    const keyed = idempotency === "optional" || idempotency === "required";
    // The key is new each time the user asks, and the same when the request is tried again.
    last.current = { body, key: keyed ? crypto.randomUUID() : undefined };
    return attempt();
  };

  return { busy, error, send, retry: attempt, clear: () => setError(null) };
}

/** The id of a row as a key for React, and the place in the list when it has none. */
export const rowKey = (row: Row, index: number) => String(at(row, "id") ?? index);
