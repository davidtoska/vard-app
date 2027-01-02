// Signing in: the screens in front of the interface, and the line above it with the one who is
// signed in. They talk to the addresses under /auth, and never to the service: what somebody may
// see and do is decided there. See docs/signing-in.md of vard-app.
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { keepLanguage, keptLanguage, onKeptLanguage } from "./context.tsx";
import {
  errorCode,
  errorText,
  fieldErrors,
  fill,
  languageName,
  lengthOf,
  pickLanguage,
  type Text,
  textIn,
} from "./core.ts";
import { button } from "./inputs.tsx";
import { type SignInWords, signInWordsFor, type Words, wordsFor } from "./words.ts";

/** The one who is signed in, as the server says it. */
interface Session {
  user_id: string;
  name: string;
  login: string | null;
  role: string | null;
  manages: boolean;
  password: boolean;
}
interface Answer {
  session: Session | null;
  development: boolean;
}
interface Account {
  user_id: string;
  name: string;
  login: string | null;
  suggested: string | null;
  role: string | null;
  state: "none" | "invited" | "active" | "closed";
}
interface Developer {
  id: string;
  name: string;
  role: string | null;
}

/** What the screens behind the sign-in get. */
export interface SignedIn<C> {
  /** Another one for another user: give it as `key` to what shows something of this one. */
  key: string;
  /** The client, made once for each time somebody signs in. */
  client: C;
  /** Lets the user sign in again, over the screens, which keep what is typed in them. */
  ask(): void;
  user: { id: string; name: string; role: string };
}

export interface SignInProps<C> {
  /** The name of the application: a text, or one for each language. */
  name: Text;
  languages: readonly string[];
  /** Makes the client of the service, with the headers that say which user the page is for. */
  client(headers: () => Record<string, string>): C;
  children(me: SignedIn<C>): ReactNode;
}

// --- Requests -----------------------------------------------------------------------------------

type Headers_ = Record<string, string>;

/** A request to /auth. An answer that is an error is thrown, with its `code`. */
async function request<T>(name: string, headers: Headers_, body?: object): Promise<T> {
  const reply = await fetch(`/auth/${name}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json", ...headers } : headers,
    body: body && JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
  });
  const answer = await reply.json();
  if (reply.ok) return answer as T;
  const wait = Number(reply.headers?.get("Retry-After") ?? 0);
  throw Object.assign(new Error(answer.detail ?? answer.code), {
    code: answer.code,
    errors: answer.errors,
    wait,
  });
}

/** What went wrong, in the language of the page. */
function said(error: unknown, words: Words, own: SignInWords): string {
  const minutes = Math.max(1, Math.ceil(Number((error as { wait?: number })?.wait ?? 0) / 60));
  switch (errorCode(error)) {
    case "WrongSignIn":
      return own.wrong;
    case "NoAccess":
      return own.noAccess;
    case "TooManyAttempts":
      return minutes === 1 ? own.tooManyOne : fill(own.tooMany, { n: minutes });
    case "Busy":
      return own.busy;
    case "LinkNotValid":
      return own.linkNotValid;
    case "LoginTaken":
      return own.loginTaken;
    case "OwnAccount":
      return own.ownAccount;
    case "Unauthorized":
      return own.ended;
    default:
      return fieldErrors(error)[0]?.message ?? errorText(error, words);
  }
}

// --- What the address says ---------------------------------------------------------------------

/** The token of a link, in the address. Nothing of it is ever sent or kept but to /auth. */
const LINK = /^#\/vard-auth\/([\w-]{20,200})$/;
const linkToken = (): string | null => LINK.exec(window.location.hash)?.[1] ?? null;
/** Takes what comes after the # out of the address, and out of the history of the browser. */
const clearAddress = () =>
  window.history.replaceState(null, "", window.location.pathname + window.location.search);

/** Who the one who develops chose to be. Only the id, and only with the sign-in for development. */
const DEVELOPER_KEY = "vui-developer";
function keptDeveloper(): string | null {
  try {
    return window.localStorage?.getItem(DEVELOPER_KEY) ?? null;
  } catch {
    return null;
  }
}
function keepDeveloper(id: string): void {
  try {
    window.localStorage?.setItem(DEVELOPER_KEY, id);
  } catch {}
}

const wanted = (): readonly string[] =>
  typeof navigator === "undefined" ? [] : (navigator.languages ?? []);

// --- The parts ---------------------------------------------------------------------------------

interface Shared {
  words: Words;
  own: SignInWords;
  language: string;
}

interface LineProps {
  label: string;
  type?: "text" | "password" | "search";
  value: string;
  onChange(value: string): void;
  autoComplete?: string;
  error?: string | null;
  help?: string;
  autoFocus?: boolean;
  needed?: boolean;
}

/** A field of one line, with its label, its help and its error tied to it. */
function Line({ label, type = "text", value, onChange, error, help, needed, ...rest }: LineProps) {
  const id = useId();
  const about = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ");
  const login = type === "text";
  return (
    <div className={needed ? "vui-field vui-needed" : "vui-field"}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-required={needed || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={about || undefined}
        autoCapitalize={login ? "none" : undefined}
        spellCheck={login ? false : undefined}
        {...rest}
      />
      {help && (
        <span id={`${id}-help`} className="vui-muted">
          {help}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className="vui-field-error">
          {error}
        </span>
      )}
    </div>
  );
}

const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <div className="vui-error" role="alert">
      {text}
    </div>
  ) : null;

/** Sends a form once at a time, and keeps what went wrong. */
function useSend(shared: Shared) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const running = useRef(false);
  const send = async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(failure ?? new Error("failed"));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  /** The error at a field, in words of the page where there are some. */
  const at = (field: string, text: string) =>
    fieldErrors(error).some((e) => e.field === field) ? text : null;
  const text = error === null ? null : said(error, shared.words, shared.own);
  return { busy, error, text, send, at, clear: () => setError(null) };
}

const submitted = (work: () => void) => (event: FormEvent) => {
  event.preventDefault();
  work();
};

/** Lets somebody sign in. */
function SignInForm(props: {
  shared: Shared;
  name: string;
  /** Somebody is signed in, and the screens wait behind this. */
  over?: { login: string | null; other: Session | null; take(): void; leave(): void };
  onDone(answer: Answer): void;
}) {
  const { shared, over } = props;
  const { own } = shared;
  const [login, setLogin] = useState(over?.login ?? "");
  const [password, setPassword] = useState("");
  const form = useSend(shared);
  const start = () =>
    form.send(async () => {
      if (!login.trim() || !password) throw Object.assign(new Error(own.both), { code: "Empty" });
      try {
        props.onDone(await request<Answer>("sign-in", {}, { login, password }));
      } catch (error) {
        setPassword("");
        throw error;
      }
    });
  return (
    <form className="vui-form vui-sign-in" onSubmit={submitted(start)}>
      <h1 className="vui-title">{over ? own.again : props.name}</h1>
      {over && <p>{over.other ? fill(own.other, { name: over.other.name }) : own.endedKept}</p>}
      <Problem text={form.text} />
      <Line
        label={own.login}
        value={login}
        onChange={setLogin}
        autoComplete="username"
        autoFocus={!login}
        needed
      />
      <Line
        label={own.password}
        type="password"
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
        autoFocus={login !== ""}
        needed
      />
      <div className="vui-actions">
        <button
          type="submit"
          className={button("primary")}
          disabled={form.busy}
          aria-busy={form.busy || undefined}
        >
          {shared.words.signIn}
        </button>
        {over?.other && (
          <button type="button" className={button()} onClick={over.take}>
            {fill(own.continueAs, { name: over.other.name })}
          </button>
        )}
        {over && (
          <button type="button" className={button()} onClick={over.leave}>
            {shared.words.cancel}
          </button>
        )}
      </div>
      <p className="vui-muted">{own.forgotten}</p>
    </form>
  );
}

const LEAST = 12;

/** Two ways to get a new password: from a link, or with the one that is used now. */
function PasswordForm(props: {
  shared: Shared;
  title: string;
  /** The login, so that a password manager stores the password for the right one. */
  login?: string | null;
  /** The password of today is asked for. */
  current?: boolean;
  send(password: string, current: string): Promise<void>;
  onCancel(): void;
}) {
  const { shared } = props;
  const { own, words } = shared;
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [short, setShort] = useState(false);
  const form = useSend(shared);
  const start = () => {
    const tooShort = lengthOf(password.normalize("NFKC")) < LEAST;
    setShort(tooShort);
    form.clear();
    if (!tooShort) void form.send(() => props.send(password, current));
  };
  const weak = short ? fill(words.tooShort, { n: LEAST }) : form.at("password", own.tooEasy);
  const wrong = form.at("current", own.notYours);
  return (
    <form className="vui-form vui-sign-in" onSubmit={submitted(start)}>
      <h1 className="vui-title">{props.title}</h1>
      <Problem text={weak || wrong ? null : form.text} />
      {props.login && (
        <input type="text" autoComplete="username" value={props.login} readOnly hidden />
      )}
      {props.current && (
        <Line
          label={own.current}
          type="password"
          value={current}
          onChange={setCurrent}
          autoComplete="current-password"
          error={wrong}
          autoFocus
          needed
        />
      )}
      <Line
        label={own.newPassword}
        type={shown ? "text" : "password"}
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        help={own.advice}
        error={weak}
        autoFocus={!props.current}
        needed
      />
      <label className="vui-check">
        <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
        {own.show}
      </label>
      <div className="vui-actions">
        <button
          type="submit"
          className={button("primary")}
          disabled={form.busy}
          aria-busy={form.busy || undefined}
        >
          {words.submit}
        </button>
        <button type="button" className={button()} onClick={props.onCancel}>
          {words.cancel}
        </button>
      </div>
    </form>
  );
}

/** Who can sign in, for a manager: invite, give a new link, and close. */
function Accounts(props: {
  shared: Shared;
  me: Session;
  headers: Headers_;
  onLeave(): void;
  onEnded(): void;
}) {
  const { shared, me, headers } = props;
  const { own, words } = shared;
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<{ accounts: Account[]; more: boolean } | null>(null);
  const [again, setAgain] = useState(0);
  const [link, setLink] = useState<{ name: string; url: string; until: string } | null>(null);
  const [copied, setCopied] = useState(false);
  /** What is being asked about one user: the login of a new account, or whether to close it. */
  const [asking, setAsking] = useState<{ id: string; what: "invite" | "close" } | null>(null);
  const [login, setLogin] = useState("");
  const form = useSend(shared);
  const ended = useRef(props.onEnded);
  ended.current = props.onEnded;
  const failed = useRef(form.send);
  failed.current = form.send;

  /** When the session has ended, the sign-in is shown, and not an error here. */
  const call = useCallback(
    async <T,>(name: string, body: object): Promise<T> => {
      try {
        return await request<T>(name, headers, body);
      } catch (error) {
        if (errorCode(error) === "Unauthorized") ended.current();
        throw error;
      }
    },
    [headers],
  );

  useEffect(() => {
    let left = false;
    const timer = setTimeout(
      () => {
        const body = search.trim() ? { search: search.trim() } : {};
        call<{ accounts: Account[]; more: boolean }>("accounts", body).then(
          (answer) => left || setFound(answer),
          (error) => left || void failed.current(() => Promise.reject(error)),
        );
      },
      search ? 250 : 0,
    );
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [call, search, again]);

  const invite = (account: Account, name?: string) =>
    form.send(async () => {
      const body = { user_id: account.user_id, ...(name === undefined ? {} : { login: name }) };
      const made = await call<{ url: string; expires_at: string }>("invite", body);
      setLink({ name: account.name, url: made.url, until: made.expires_at });
      setCopied(false);
      setAsking(null);
      setAgain((n) => n + 1);
    });
  const close = (account: Account) =>
    form.send(async () => {
      await call("close", { user_id: account.user_id });
      setAsking(null);
      setLink(null);
      setAgain((n) => n + 1);
    });
  const time = (iso: string) =>
    new Intl.DateTimeFormat(shared.language, { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(iso),
    );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!.url);
      setCopied(true);
    } catch {
      // The link is in a field, where the user can copy it.
    }
  };

  return (
    <section className="vui-list" aria-label={own.accounts}>
      <h1 className="vui-title">{own.accounts}</h1>
      <Problem text={form.text} />
      {link && (
        <div className="vui-link-made" role="status">
          <p>{fill(own.linkMade, { name: link.name, time: time(link.until) })}</p>
          <div className="vui-clearable">
            <input
              type="text"
              readOnly
              value={link.url}
              aria-label={own.link}
              onFocus={(event) => event.target.select?.()}
            />
            <button type="button" className={button("primary")} onClick={() => void copy()}>
              {copied ? own.copied : own.copy}
            </button>
          </div>
        </div>
      )}
      <Line label={own.search} type="search" value={search} onChange={setSearch} />
      {!found && form.text === null && <p role="status">{words.waiting}</p>}
      {found?.accounts.length === 0 && <p className="vui-empty">{words.noRows}</p>}
      <ul className="vui-accounts">
        {found?.accounts.map((account) => {
          const asked = asking?.id === account.user_id ? asking.what : null;
          const of = (label: string) => `${label}: ${account.name}`;
          const open = account.state === "active" || account.state === "invited";
          return (
            <li key={account.user_id}>
              <div className="vui-account">
                <strong>{account.name}</strong>
                <span className="vui-muted">
                  {[account.login, account.role ?? own.noRole, own[account.state]]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              {asked === null && (
                <div className="vui-actions">
                  <button
                    type="button"
                    className={button("normal", true)}
                    disabled={form.busy}
                    aria-label={of(account.state === "none" ? own.invite : own.newLink)}
                    onClick={() => {
                      if (account.state !== "none") return void invite(account);
                      setLogin(account.suggested ?? "");
                      setAsking({ id: account.user_id, what: "invite" });
                    }}
                  >
                    {account.state === "none" ? own.invite : own.newLink}
                  </button>
                  {open && account.user_id !== me.user_id && (
                    <button
                      type="button"
                      className={button("normal", true)}
                      disabled={form.busy}
                      aria-label={of(own.close)}
                      onClick={() => setAsking({ id: account.user_id, what: "close" })}
                    >
                      {own.close}
                    </button>
                  )}
                </div>
              )}
              {asked === "invite" && (
                <form className="vui-asked" onSubmit={submitted(() => void invite(account, login))}>
                  <Line label={own.login} value={login} onChange={setLogin} autoFocus needed />
                  <div className="vui-actions">
                    <button type="submit" className={button("primary")} disabled={form.busy}>
                      {own.makeLink}
                    </button>
                    <button type="button" className={button()} onClick={() => setAsking(null)}>
                      {words.cancel}
                    </button>
                  </div>
                </form>
              )}
              {asked === "close" && (
                <div className="vui-asked" role="alert">
                  <p>{fill(own.closeAsk, { name: account.name })}</p>
                  <div className="vui-actions">
                    <button
                      type="button"
                      className={button("danger")}
                      disabled={form.busy}
                      onClick={() => void close(account)}
                    >
                      {own.close}
                    </button>
                    <button type="button" className={button()} onClick={() => setAsking(null)}>
                      {words.cancel}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {found?.more && (
        <p className="vui-muted">{fill(own.moreAccounts, { n: found.accounts.length })}</p>
      )}
      <div className="vui-actions">
        <button type="button" className={button()} onClick={props.onLeave}>
          {own.back}
        </button>
      </div>
    </section>
  );
}

// --- The whole ---------------------------------------------------------------------------------

/**
 * Shows the sign-in until somebody is signed in, and then what is inside. When a session ends,
 * what is inside is hidden and kept, so that nothing the user has typed is lost. When somebody
 * signs out, or another user signs in, it is gone at once.
 */
export function SignIn<C>(props: SignInProps<C>) {
  const { languages } = props;
  const kept = useSyncExternalStore(onKeptLanguage, keptLanguage, () => null);
  const language = useMemo(
    () =>
      pickLanguage(
        languages,
        [kept, ...wanted()].filter((l) => l !== null),
      ),
    [languages, kept],
  );
  const shared = useMemo<Shared>(
    () => ({ language, words: wordsFor(language), own: signInWordsFor(language) }),
    [language],
  );
  const { words, own } = shared;
  const name = textIn(props.name, language, languages);

  /** `undefined` until the server has answered. */
  const [me, setMe] = useState<Session | null | undefined>(undefined);
  const [failure, setFailure] = useState<unknown>(null);
  /** Counts the times somebody signed in: each has a client of its own, which asks again. */
  const [round, setRound] = useState(0);
  const [place, setPlace] = useState<"screens" | "password" | "accounts">("screens");
  /** The sign-in is shown over the screens, which wait. `other` has signed in meanwhile. */
  const [over, setOver] = useState<{ other: Session | null } | null>(null);
  // Read when this starts, and taken out of the address afterwards: React starts twice while
  // developing, and the second time would find nothing.
  const [token, setToken] = useState<string | null>(linkToken);
  /** The users to choose among with the sign-in for development, and the one that is chosen. */
  const [developers, setDevelopers] = useState<Developer[] | null>(null);
  const [developer, setDeveloper] = useState("");

  const headers = useMemo<Headers_>(
    () => ({
      ...(me ? { "Vard-User": me.user_id } : {}),
      ...(developer ? { "Vard-Dev-Actor": JSON.stringify({ id: developer }) } : {}),
    }),
    [me?.user_id, developer],
  );

  /** Only the last question is answered: a slow answer never brings back who was there before. */
  const turn = useRef(0);
  const load = useCallback(async (choice: string | null) => {
    const mine = ++turn.current;
    setFailure(null);
    try {
      let answer = await request<Answer>("me", {});
      let users: Developer[] | null = null;
      let id = "";
      if (answer.development) {
        ({ users } = await request<{ users: Developer[] }>("development", {}));
        const first = answer.session ? "" : (users[0]?.id ?? "");
        // The one who was chosen can be gone with the database. Then it is the first user.
        id = choice === "" || users.some((u) => u.id === choice) ? (choice ?? "") : first;
        if (id) {
          answer = await request<Answer>("me", { "Vard-Dev-Actor": JSON.stringify({ id }) });
        }
      }
      if (mine !== turn.current) return;
      setDevelopers(users);
      setDeveloper(id);
      setMe(answer.session);
      setRound((n) => n + 1);
    } catch (error) {
      if (mine === turn.current) setFailure(error ?? new Error("failed"));
    }
  }, []);
  useEffect(() => {
    void load(keptDeveloper());
    return () => {
      turn.current++;
    };
  }, [load]);

  useEffect(() => {
    if (linkToken()) clearAddress();
    const changed = () => {
      const found = linkToken();
      if (!found) return;
      clearAddress();
      setToken(found);
    };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);

  useEffect(() => {
    if (me === null) document.title = name;
  }, [me, name]);

  /** Somebody signed in. The screens of the same user are as they were, and ask again. */
  const arrived = (answer: Answer) => {
    turn.current++;
    if (developers) {
      // A real session is used, and not the one of the sign-in for development.
      keepDeveloper("");
      setDeveloper("");
    }
    if (me && answer.session?.user_id !== me.user_id) setPlace("screens");
    setToken(null);
    setOver(null);
    setFailure(null);
    setMe(answer.session);
    setRound((n) => n + 1);
  };

  const latest = useRef({ headers, me });
  latest.current = { headers, me };
  /** The service said that the user must sign in. It may be that only this request was too late. */
  const ask = useCallback(async () => {
    const before = latest.current.me?.user_id;
    const { "Vard-User": _, ...who } = latest.current.headers;
    let session: Session | null = null;
    try {
      ({ session } = await request<Answer>("me", who));
    } catch {
      // The sign-in says what is wrong, when it is tried.
    }
    if (latest.current.me?.user_id !== before) return;
    if (session && session.user_id === before) {
      setMe(session);
      setRound((n) => n + 1);
    } else setOver({ other: session });
  }, []);

  const [leaving, setLeaving] = useState(false);
  const signOut = async () => {
    if (leaving) return;
    setLeaving(true);
    setFailure(null);
    try {
      await request("sign-out", headers, {});
      turn.current++;
      // The address can have the id of something that the next one has no business with.
      clearAddress();
      setPlace("screens");
      setOver(null);
      setMe(null);
    } catch (error) {
      // Somebody else is signed in now, or nobody. Otherwise the session is still there.
      if (errorCode(error) === "Unauthorized") {
        setMe(undefined);
        void load(keptDeveloper());
      } else setFailure(error ?? new Error("failed"));
    } finally {
      setLeaving(false);
    }
  };

  const choose = (id: string) => {
    keepDeveloper(id);
    setPlace("screens");
    setOver(null);
    setMe(undefined);
    void load(id);
  };

  // The function that makes the client is often a new one each time. The client is not: each new
  // one makes every view ask again.
  const make = useRef(props.client);
  make.current = props.client;
  const client = useMemo(() => {
    const now = headers;
    return make.current(() => ({ ...now }));
  }, [headers, round]);

  const bar = (me || developers) && (
    <div className="vui-who">
      {developers && (
        <label className="vui-developer">
          <strong>{own.development}</strong> {own.signedInAs}{" "}
          <select value={developer} onChange={(event) => choose(event.target.value)}>
            <option value="">{own.nobody}</option>
            {developers.map((user) => (
              <option key={user.id} value={user.id}>
                {user.role ? `${user.name} (${user.role})` : user.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {me && (
        <>
          {!developer && <span className="vui-who-name">{me.name}</span>}
          {me.manages && (
            <button
              type="button"
              className={button("normal", true)}
              onClick={() => setPlace("accounts")}
            >
              {own.accounts}
            </button>
          )}
          {me.password && (
            <button
              type="button"
              className={button("normal", true)}
              onClick={() => setPlace("password")}
            >
              {own.change}
            </button>
          )}
          {!developer && (
            <button
              type="button"
              className={button("normal", true)}
              disabled={leaving}
              aria-busy={leaving || undefined}
              onClick={() => void signOut()}
            >
              {own.signOut}
            </button>
          )}
        </>
      )}
    </div>
  );

  let front: ReactNode = null;
  if (token) {
    front = (
      <PasswordForm
        key={token}
        shared={shared}
        title={own.choose}
        send={async (password) => {
          arrived(await request<Answer>("set-password", {}, { token, password }));
          setPlace("screens");
        }}
        onCancel={() => setToken(null)}
      />
    );
  } else if (me === undefined) {
    front = failure ? null : <p role="status">{words.waiting}</p>;
  } else if (me === null) {
    front = <SignInForm shared={shared} name={name} onDone={arrived} />;
  } else if (over) {
    front = (
      <SignInForm
        shared={shared}
        name={name}
        over={{
          login: me.login,
          other: over.other,
          take: () => over.other && arrived({ session: over.other, development: false }),
          leave: () => setOver(null),
        }}
        onDone={arrived}
      />
    );
  } else if (me.role === null) front = <Problem text={own.noAccess} />;
  else if (place === "password") {
    front = (
      <PasswordForm
        shared={shared}
        title={own.change}
        login={me.login}
        current
        send={async (password, current) => {
          try {
            arrived(await request<Answer>("password", headers, { current, password }));
            setPlace("screens");
          } catch (error) {
            if (errorCode(error) === "Unauthorized") void ask();
            throw error;
          }
        }}
        onCancel={() => setPlace("screens")}
      />
    );
  } else if (place === "accounts") {
    front = (
      <Accounts
        shared={shared}
        me={me}
        headers={headers}
        onLeave={() => setPlace("screens")}
        onEnded={() => void ask()}
      />
    );
  }

  const covered = front !== null;
  return (
    <>
      {(bar || covered || failure !== null) && (
        <div className="vui-app vui-signing" lang={language}>
          {bar}
          {(covered || failure !== null) && (
            <main className="vui-main">
              {failure !== null && (
                <div className="vui-error" role="alert">
                  {said(failure, words, own)}
                  {me === undefined && (
                    <button
                      type="button"
                      className={button("normal", true)}
                      onClick={() => void load(keptDeveloper())}
                    >
                      {words.tryAgain}
                    </button>
                  )}
                </div>
              )}
              {front}
              {!me && languages.length > 1 && (
                <select
                  className="vui-language"
                  aria-label={words.language}
                  value={language}
                  onChange={(event) => keepLanguage(event.target.value)}
                >
                  {languages.map((tag) => (
                    <option key={tag} value={tag} lang={tag}>
                      {languageName(tag)}
                    </option>
                  ))}
                </select>
              )}
            </main>
          )}
        </div>
      )}
      {me && me.role !== null && (
        <div key={me.user_id} hidden={covered} inert={covered}>
          {props.children({
            key: me.user_id,
            client,
            ask: () => void ask(),
            user: { id: me.user_id, name: me.name, role: me.role },
          })}
        </div>
      )}
    </>
  );
}
