// Signing in: the screens in front of the interface, and the menu under the name of the one who is
// signed in, which the header of the interface shows. A line above the interface has the same when
// it has no such header, and with the sign-in for development. They talk to the addresses under /auth, and never to the service: what somebody may
// see and do is decided there. See docs/signing-in.md of vard-app.
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AccountPlace, button, Heading, InFront, Level, useBase } from "./base.tsx";
import { Alert, Badge, Button, Skeleton } from "./basic.tsx";
import { keepLanguage, keptLanguage, onKeptLanguage, speaksFor } from "./context.tsx";
import { CopyButton } from "./copy.tsx";
import {
  at,
  errorCode,
  errorText,
  fieldErrors,
  fill,
  languageName,
  lengthOf,
  pickLanguage,
  type Text,
  type Theme,
  under,
} from "./core.ts";
import { Checkbox, SearchField, TextField } from "./fields.tsx";
import { FormLayout } from "./form.tsx";
import { focusField } from "./frame.tsx";
import { focusAround } from "./inputs.tsx";
import { ConfirmDialog, Dialog, type MenuItem } from "./overlay.tsx";
import { BaseProvider } from "./provider.tsx";
import { AccountMenu, PageHeader } from "./shell.tsx";
import {
  type SignInWords,
  type SignInWordsByLanguage,
  signInWordsFor,
  type Words,
  type WordsByLanguage,
} from "./words.ts";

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
  /**
   * Lets the user sign in again, over the screens, which keep what is typed in them. With
   * `someoneElse`, the one who is signed in wants to be another user.
   */
  ask(someoneElse?: boolean): void;
  user: { id: string; name: string; role: string };
}

export interface SignInProps<C> {
  /** The name of the application: a text, or one for each language. */
  name: Text;
  languages: readonly string[];
  /** Words for a language the components have none for, or other ones than theirs, as in `App`. */
  words?: WordsByLanguage;
  /** The same for the words of signing in. */
  signInWords?: SignInWordsByLanguage;
  /** What each role is called, by its name in the service. One that is not here is its name. */
  roleNames?: Record<string, Text>;
  /** Light, dark, or as the device. Give `App` the same. */
  theme?: Theme;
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

/**
 * The accounts are a step in the history of the browser, so that its button leads from them to the
 * screen the user came from. They have the address of that screen: what is behind them stays.
 */
const ACCOUNTS = "vui-accounts";
const inAccounts = (): boolean => at(window.history.state, ACCOUNTS) === true;
function stepIntoAccounts(): void {
  const state = { ...Object(window.history.state), [ACCOUNTS]: true };
  // A browser may refuse, such as when it is asked too often. Then only the page's own button leads back.
  try {
    window.history.pushState(state, "");
  } catch {}
}
/** The step is there and the accounts are not: it is one of the screens now. */
function forgetAccounts(): void {
  if (!inAccounts()) return;
  const { [ACCOUNTS]: _, ...state } = Object(window.history.state);
  try {
    window.history.replaceState(state, "");
  } catch {}
}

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

/** Sends a form once at a time, and keeps what went wrong. */
function useSend(own: SignInWords) {
  const { words } = useBase();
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
  const text = error === null ? null : said(error, words, own);
  return { busy, error, text, send, at, clear: () => setError(null) };
}

/**
 * Something in front of the screens: a page of its own, or a dialog when there are screens behind
 * it. One of those may be a dialog that is open, and nothing but another dialog is in front of it.
 */
function Front(props: { title: string; onClose?(): void; children: ReactNode }) {
  const { title, onClose } = props;
  if (onClose) {
    return (
      <Dialog open title={title} closeOnOutside={false} onClose={onClose}>
        {props.children}
      </Dialog>
    );
  }
  return (
    <section className="vui-card vui-sign-in">
      <Level.Provider value={1}>
        <Heading>{title}</Heading>
      </Level.Provider>
      {props.children}
    </section>
  );
}

const Problem = ({ text }: { text: string | null }) =>
  text ? <Alert tone="error">{text}</Alert> : null;

/** Lets somebody sign in. */
function SignInForm(props: {
  own: SignInWords;
  name: string;
  /** Somebody is signed in, and the screens wait behind this. */
  over?: {
    login: string | null;
    other: Session | null;
    /** The name of the one who is signed in, and wants to be another user. */
    instead: string | null;
    take(): void;
    leave(): void;
  };
  onDone(answer: Answer): void;
}) {
  const { own, over } = props;
  const { words } = useBase();
  const id = useId();
  const [login, setLogin] = useState(over?.login ?? "");
  const [password, setPassword] = useState("");
  const [empty, setEmpty] = useState({ login: false, password: false });
  const form = useSend(own);
  const names = { login: `${id}-login`, password: `${id}-password` };
  useEffect(() => focusField(over?.login ? names.password : names.login), []);
  const start = () => {
    const missing = { login: login.trim() === "", password: password === "" };
    setEmpty(missing);
    if (missing.login || missing.password) {
      form.clear();
      focusField(missing.login ? names.login : names.password);
      return;
    }
    void form.send(async () => {
      try {
        props.onDone(await request<Answer>("sign-in", {}, { login, password }));
      } catch (error) {
        setPassword("");
        focusField(names.password);
        throw error;
      }
    });
  };
  const title = over ? (over.instead === null ? own.again : words.signIn) : props.name;
  const why = () => {
    if (over?.other) return fill(own.other, { name: over.other.name });
    return over?.instead ? fill(own.someoneElse, { name: over.instead }) : own.endedKept;
  };
  return (
    <Front title={title} onClose={over?.leave}>
      {over && <p>{why()}</p>}
      <Problem text={form.text} />
      <FormLayout
        onSubmit={start}
        busy={form.busy}
        actions={
          <>
            <Button type="submit" emphasis="primary" label={words.signIn} busy={form.busy} />
            {over?.other && (
              <Button
                label={fill(own.continueAs, { name: over.other.name })}
                onClick={() => over.take()}
              />
            )}
            {over && <Button label={words.cancel} onClick={() => over.leave()} />}
          </>
        }
      >
        <TextField
          id={names.login}
          label={own.login}
          value={login}
          onChange={(value) => {
            setLogin(value);
            setEmpty((now) => ({ ...now, login: false }));
          }}
          autoComplete="username"
          asTyped
          error={empty.login ? words.needed : null}
          required
        />
        <TextField
          id={names.password}
          label={own.password}
          type="password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            setEmpty((now) => ({ ...now, password: false }));
          }}
          autoComplete="current-password"
          error={empty.password ? words.needed : null}
          required
        />
      </FormLayout>
      <p className="vui-muted">{own.forgotten}</p>
    </Front>
  );
}

const LEAST = 12;

/** Two ways to get a new password: from a link, or with the one that is used now. */
function PasswordForm(props: {
  own: SignInWords;
  title: string;
  /** The login, so that a password manager stores the password for the right one. */
  login?: string | null;
  /** The password of today is asked for. */
  current?: boolean;
  /** There are screens behind it. */
  over: boolean;
  /** What the user must know before they choose. */
  about?: string;
  send(password: string, current: string): Promise<void>;
  onCancel(): void;
}) {
  const { own, onCancel } = props;
  const { words } = useBase();
  const id = useId();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [short, setShort] = useState(false);
  const form = useSend(own);
  const names = { current: `${id}-current`, password: `${id}-password` };
  useEffect(() => focusField(props.current ? names.current : names.password), []);
  const start = () => {
    const tooShort = lengthOf(password.normalize("NFKC")) < LEAST;
    setShort(tooShort);
    form.clear();
    if (tooShort) focusField(names.password);
    else void form.send(() => props.send(password, current));
  };
  const weak = short ? fill(words.tooShort, { n: LEAST }) : form.at("password", own.tooEasy);
  const wrong = form.at("current", own.notYours);
  // The keyboard goes to the field the server says something about.
  useEffect(() => {
    if (form.error !== null && wrong) focusField(names.current);
    else if (form.error !== null && weak) focusField(names.password);
  }, [form.error]);
  return (
    <Front title={props.title} onClose={props.over ? onCancel : undefined}>
      {props.about && <p>{props.about}</p>}
      <Problem text={weak || wrong ? null : form.text} />
      <FormLayout
        onSubmit={start}
        busy={form.busy}
        actions={
          <>
            <Button type="submit" emphasis="primary" label={words.submit} busy={form.busy} />
            <Button label={words.cancel} onClick={() => onCancel()} />
          </>
        }
      >
        {props.login && (
          <input type="text" autoComplete="username" value={props.login} readOnly hidden />
        )}
        {props.current && (
          <TextField
            id={names.current}
            label={own.current}
            type="password"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            error={wrong}
            required
          />
        )}
        <TextField
          id={names.password}
          label={own.newPassword}
          type={shown ? "text" : "password"}
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          asTyped
          help={own.advice}
          error={weak}
          required
        />
        <Checkbox label={own.show} value={shown} onChange={setShown} />
      </FormLayout>
    </Front>
  );
}

/** The field for the user name of a new account. */
function Invite(props: {
  own: SignInWords;
  account: Account;
  busy: boolean;
  problem: string | null;
  onSend(login: string): void;
  onClose(): void;
}) {
  const { own, account, busy } = props;
  const { words } = useBase();
  const [login, setLogin] = useState(account.suggested ?? "");
  const [empty, setEmpty] = useState(false);
  return (
    <Dialog open size="small" title={`${own.invite}: ${account.name}`} onClose={props.onClose}>
      <Problem text={props.problem} />
      <FormLayout
        busy={busy}
        onSubmit={() => {
          setEmpty(login.trim() === "");
          if (login.trim() !== "") props.onSend(login);
        }}
        actions={
          <>
            <Button type="submit" emphasis="primary" label={own.makeLink} busy={busy} />
            <Button label={words.cancel} onClick={() => props.onClose()} />
          </>
        }
      >
        <TextField
          label={own.login}
          value={login}
          onChange={setLogin}
          autoComplete="off"
          asTyped
          error={empty ? words.needed : null}
          required
        />
      </FormLayout>
    </Dialog>
  );
}

const STATE_TONES = { active: "success", invited: "information", closed: "warning" } as const;

/** Who can sign in, for a manager: invite, give a new link, and close. */
function Accounts(props: {
  own: SignInWords;
  me: Session;
  roleName(role: string): string;
  headers: Headers_;
  onLeave(): void;
  onEnded(): void;
  /** The server says that this user does not manage accounts. */
  onRefused(): void;
}) {
  const { own, me, headers } = props;
  const { words, language, notify } = useBase();
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState("");
  const [found, setFound] = useState<{ accounts: Account[]; more: boolean } | null>(null);
  const [again, setAgain] = useState(0);
  const [link, setLink] = useState<{ name: string; url: string; until: string } | null>(null);
  /** What is being asked about one user: the login of a new account, or whether to close it. */
  const [asking, setAsking] = useState<{ account: Account; what: "invite" | "close" } | null>(null);
  const form = useSend(own);
  const told = useRef(props);
  told.current = props;
  const failed = useRef(form.send);
  failed.current = form.send;

  /** When the session has ended, the sign-in is shown, and not an error here. */
  const call = useCallback(
    async <T,>(name: string, body: object): Promise<T> => {
      try {
        return await request<T>(name, headers, body);
      } catch (error) {
        if (errorCode(error) === "Unauthorized") told.current.onEnded();
        if (errorCode(error) === "Forbidden") told.current.onRefused();
        throw error;
      }
    },
    [headers],
  );

  useEffect(() => {
    let left = false;
    const text = asked.trim();
    call<{ accounts: Account[]; more: boolean }>("accounts", text ? { search: text } : {}).then(
      (answer) => left || setFound(answer),
      (error) => left || void failed.current(() => Promise.reject(error)),
    );
    return () => {
      left = true;
    };
  }, [call, asked, again]);

  const invite = (account: Account, login?: string) =>
    form.send(async () => {
      const body = { user_id: account.user_id, ...(login === undefined ? {} : { login }) };
      const made = await call<{ url: string; expires_at: string }>("invite", body);
      setLink({ name: account.name, url: made.url, until: made.expires_at });
      setAsking(null);
      setAgain((n) => n + 1);
    });
  const close = (account: Account) =>
    form.send(async () => {
      try {
        await call("close", { user_id: account.user_id });
        setLink(null);
        setAgain((n) => n + 1);
        notify({ text: `${account.name}: ${own.closed}`, tone: "success" });
      } finally {
        setAsking(null);
      }
    });
  const time = (iso: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(iso),
    );
  /** What can be done with an account. Every row has the same buttons, so each says whose it is. */
  const way = (label: string, account: Account, onClick: () => void) => (
    <button
      type="button"
      className={button("normal", true)}
      aria-label={`${label}: ${account.name}`}
      aria-disabled={form.busy || undefined}
      onClick={() => !form.busy && onClick()}
    >
      {label}
    </button>
  );
  const ask = (account: Account, what: "invite" | "close") => {
    form.clear();
    setAsking({ account, what });
  };

  return (
    <>
      <PageHeader
        title={own.accounts}
        actions={<Button icon="back" label={own.back} onClick={props.onLeave} />}
      />
      {asking?.what !== "invite" && <Problem text={form.text} />}
      {link && (
        <Alert tone="success" actions={<CopyButton text={link.url} label={own.copy} />}>
          <p>{fill(own.linkMade, { name: link.name, time: time(link.until) })}</p>
          <input
            type="text"
            className="vui-made-link"
            readOnly
            value={link.url}
            aria-label={own.link}
            onFocus={(event) => event.target.select?.()}
          />
        </Alert>
      )}
      <SearchField label={own.search} value={search} onChange={setSearch} onSearch={setAsked} />
      {!found && form.text === null && <Skeleton />}
      {found?.accounts.length === 0 && <p className="vui-empty">{words.noRows}</p>}
      <ul className="vui-accounts" aria-label={own.accounts}>
        {found?.accounts.map((account) => (
          <li key={account.user_id}>
            <div className="vui-account-row">
              <strong>{account.name}</strong>
              <span className="vui-muted">
                {[account.login, account.role ? props.roleName(account.role) : own.noRole]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            <Badge
              text={own[account.state]}
              tone={account.state === "none" ? undefined : STATE_TONES[account.state]}
            />
            <div className="vui-actions">
              {account.state === "none"
                ? way(own.invite, account, () => ask(account, "invite"))
                : way(own.newLink, account, () => void invite(account))}
              {(account.state === "active" || account.state === "invited") &&
                account.user_id !== me.user_id &&
                way(own.close, account, () => ask(account, "close"))}
            </div>
          </li>
        ))}
      </ul>
      {found?.more && (
        <p className="vui-muted">{fill(own.moreAccounts, { n: found.accounts.length })}</p>
      )}
      {asking?.what === "invite" && (
        <Invite
          own={own}
          account={asking.account}
          busy={form.busy}
          problem={form.text}
          onSend={(login) => void invite(asking.account, login)}
          onClose={() => setAsking(null)}
        />
      )}
      <ConfirmDialog
        open={asking?.what === "close"}
        title={own.close}
        text={fill(own.closeAsk, { name: asking?.account.name ?? "" })}
        confirmLabel={own.close}
        emphasis="danger"
        busy={form.busy}
        onConfirm={() => asking && void close(asking.account)}
        onCancel={() => setAsking(null)}
      />
    </>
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
  return (
    <BaseProvider language={language} languages={languages} words={props.words} theme={props.theme}>
      <Inside {...props} />
    </BaseProvider>
  );
}

function Inside<C>(props: SignInProps<C>) {
  const { languages } = props;
  const { words, language, t, notify, leaving: unsaved } = useBase();
  const own = useMemo(
    () => signInWordsFor(language, props.signInWords),
    [language, props.signInWords],
  );
  const name = t(props.name);
  const roleName = (role: string) => t(under(props.roleNames, role) ?? role);

  /** `undefined` until the server has answered. */
  const [me, setMe] = useState<Session | null | undefined>(undefined);
  const [failure, setFailure] = useState<unknown>(null);
  /** Somebody has just signed in, and the screens have not come back yet. */
  const came = useRef(false);
  /** Counts the times somebody signed in: each has a client of its own, which asks again. */
  const [round, setRound] = useState(0);
  const [place, goTo] = useState<"screens" | "password" | "accounts">("screens");
  const setPlace = useCallback((to: "screens" | "password" | "accounts") => {
    if (to !== "accounts") forgetAccounts();
    else if (!inAccounts()) stepIntoAccounts();
    goTo(to);
  }, []);
  useEffect(() => {
    // After a reload the screens are shown.
    forgetAccounts();
    const moved = () =>
      goTo((now) => (inAccounts() ? "accounts" : now === "accounts" ? "screens" : now));
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, []);
  /**
   * The sign-in is shown over the screens, which wait. `other` has signed in meanwhile. `instead` is
   * when the user is signed in, and wants to be somebody else.
   */
  const [over, setOver] = useState<{ other: Session | null; instead?: boolean } | null>(null);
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

  // The title of the window is that of the screens again when they are back.
  const titled = me === null ? name : place === "accounts" ? `${own.accounts} · ${name}` : null;
  useEffect(() => {
    if (titled === null) return;
    const before = document.title;
    document.title = titled;
    return () => {
      document.title = before;
    };
  }, [titled]);

  /** Somebody signed in. The screens of the same user are as they were, and ask again. */
  const arrived = (answer: Answer) => {
    turn.current++;
    came.current = true;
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
  /** Who the server says is signed in. Not `same`: the page is for another one since it was asked. */
  const whoNow = async () => {
    const before = latest.current.me?.user_id;
    const { "Vard-User": _, ...who } = latest.current.headers;
    let session: Session | null = null;
    try {
      ({ session } = await request<Answer>("me", who));
    } catch {
      // The sign-in says what is wrong, when it is tried.
    }
    return { session, same: latest.current.me?.user_id === before };
  };
  /** The service said that the user must sign in. It may be that only this request was too late. */
  const ask = useCallback(async (someoneElse?: boolean) => {
    const { same, session } = await whoNow();
    if (!same) return;
    if (session === null || session.user_id !== latest.current.me?.user_id) {
      setOver({ other: session });
      return;
    }
    setMe(session);
    // A button may give what it was pressed with.
    if (someoneElse === true) setOver({ other: null, instead: true });
    else setRound((n) => n + 1);
  }, []);
  /** The role of the user may be another one: what they can do with the accounts follows it. */
  const changed = useCallback(async () => {
    const { same, session } = await whoNow();
    if (same && session && session.user_id === latest.current.me?.user_id) setMe(session);
  }, []);

  const [leaving, setLeaving] = useState(false);
  const signOut = async () => {
    if (leaving) return;
    setLeaving(true);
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
      } else {
        const text = said(error ?? new Error("failed"), words, own);
        notify({ text: `${own.signOut}: ${text}`, tone: "error" });
      }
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
  const made = useRef<{ client: C; who: string } | null>(null);
  const user = me?.user_id;
  const client = useMemo(() => {
    const now = headers;
    const client = make.current(() => ({ ...now }));
    const before = made.current;
    // The same user again: what the screens show and hold is still theirs.
    if (user === undefined) made.current = null;
    else {
      if (before?.who === user) speaksFor(client as object, before.client as object);
      made.current = { client, who: user };
    }
    return client;
  }, [headers, round, user]);

  // The header of the screens shows who is signed in, when they have one. The line above them is
  // for other screens, and for when the header is out of sight.
  const [taken, setTaken] = useState(0);
  const take = useCallback(() => {
    setTaken((n) => n + 1);
    return () => setTaken((n) => n - 1);
  }, []);
  const latestSignOut = useRef(signOut);
  latestSignOut.current = signOut;
  const real = me != null && !developer;
  const account = useMemo(() => {
    if (!me) return null;
    const items: MenuItem[] = [];
    if (me.manages) items.push({ label: own.accounts, onSelect: () => setPlace("accounts") });
    if (me.password) items.push({ label: own.change, onSelect: () => setPlace("password") });
    const signOut = () => unsaved.ask(() => void latestSignOut.current());
    return {
      account: <AccountMenu name={me.name} items={items} onSignOut={real ? signOut : undefined} />,
      take,
      changed: () => void changed(),
    };
  }, [me, real, own, take, unsaved, changed]);

  const small = (label: string, onClick: () => void, busy = false) => (
    <Button size="small" label={label} busy={busy} onClick={onClick} />
  );

  let front: ReactNode = null;
  if (token) {
    front = (
      <PasswordForm
        key={token}
        own={own}
        over={Boolean(me)}
        title={own.choose}
        about={me ? fill(own.linkOver, { name: me.name }) : undefined}
        send={async (password) => {
          arrived(await request<Answer>("set-password", {}, { token, password }));
          setPlace("screens");
        }}
        onCancel={() => setToken(null)}
      />
    );
  } else if (me === undefined) {
    front = failure ? null : <Skeleton />;
  } else if (me === null) {
    front = <SignInForm own={own} name={name} onDone={arrived} />;
  } else if (over) {
    front = (
      <SignInForm
        own={own}
        name={name}
        over={{
          login: over.instead ? null : me.login,
          other: over.other,
          instead: over.instead ? me.name : null,
          take: () => over.other && arrived({ session: over.other, development: false }),
          leave: () => setOver(null),
        }}
        onDone={arrived}
      />
    );
  } else if (me.role === null) front = <Problem text={own.noAccess} />;
  else if (place === "accounts") {
    front = (
      <Accounts
        own={own}
        me={me}
        roleName={roleName}
        headers={headers}
        onLeave={() => (inAccounts() ? window.history.back() : setPlace("screens"))}
        onEnded={() => void ask()}
        onRefused={() => void changed()}
      />
    );
  }

  const covered = front !== null;
  // A password is changed over the screens, which are still in sight.
  const changing = me && me.role !== null && place === "password" && !covered && (
    <PasswordForm
      own={own}
      title={own.change}
      login={me.login}
      current
      over
      send={async (password, current) => {
        try {
          arrived(await request<Answer>("password", headers, { current, password }));
          setPlace("screens");
          notify({ text: own.changed, tone: "success" });
        } catch (error) {
          if (errorCode(error) === "Unauthorized") void ask();
          throw error;
        }
      }}
      onCancel={() => setPlace("screens")}
    />
  );

  // What the keyboard was at before something came in front of the screens has it again afterwards.
  const main = useRef<HTMLElement>(null);
  const was = useRef<Element | null>(null);
  const behind = useRef<HTMLDivElement>(null);
  const had = useRef(covered);
  // Read before anything is in front: a dialog takes the keyboard as soon as it is there.
  if (covered && !had.current && behind.current?.contains(document.activeElement)) {
    was.current = document.activeElement;
  }
  useLayoutEffect(() => {
    if (had.current === covered) return;
    had.current = covered;
    if (covered) {
      if (!main.current?.contains(document.activeElement)) main.current?.focus();
      return;
    }
    const before = was.current;
    const again = came.current;
    was.current = null;
    came.current = false;
    const screens = behind.current;
    if (!screens) return;
    const now = document.activeElement;
    const there = screens.contains(now);
    const back = (
      there
        ? now
        : before && screens.contains(before)
          ? before
          : (screens.querySelector("dialog[open]") ?? screens.querySelector(".vui-main"))
    ) as HTMLElement | null;
    // The button that led here goes away with its error, now that somebody has signed in.
    if (again && back?.closest('[role="alert"]')) focusAround(back);
    else if (!there) back?.focus({ preventScroll: true });
  }, [covered]);

  const shows = me && (taken === 0 || (covered && !over));
  const failed = failure !== null && (
    <Alert
      tone="error"
      actions={
        me === undefined && (
          <Button
            size="small"
            label={words.tryAgain}
            onClick={() => {
              main.current?.focus();
              void load(keptDeveloper());
            }}
          />
        )
      }
    >
      {said(failure, words, own)}
    </Alert>
  );
  return (
    <>
      {(shows || developers || covered || failed || changing) && (
        <div className="vui-app vui-signing" lang={language}>
          {(shows || developers) && (
            <div className="vui-who">
              {developers && (
                <label className="vui-developer">
                  <strong>{own.development}</strong> {own.signedInAs}{" "}
                  <select value={developer} onChange={(event) => choose(event.target.value)}>
                    <option value="">{own.nobody}</option>
                    {developers.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.role ? `${user.name} (${roleName(user.role)})` : user.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {shows && (
                <>
                  {!developer && <span className="vui-who-name">{me.name}</span>}
                  {me.manages && small(own.accounts, () => setPlace("accounts"))}
                  {me.password && small(own.change, () => setPlace("password"))}
                  {!developer &&
                    small(own.signOut, () => unsaved.ask(() => void signOut()), leaving)}
                </>
              )}
            </div>
          )}
          {(covered || failed) && (
            <main className="vui-main" ref={main} tabIndex={-1}>
              {failed}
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
          {changing}
        </div>
      )}
      {me && me.role !== null && (
        <div key={me.user_id} ref={behind} hidden={covered} inert={covered}>
          <AccountPlace.Provider value={account}>
            <InFront.Provider value={covered}>
              {props.children({
                key: me.user_id,
                client,
                ask: (someoneElse) => void ask(someoneElse),
                user: { id: me.user_id, name: me.name, role: me.role },
              })}
            </InFront.Provider>
          </AccountPlace.Provider>
        </div>
      )}
    </>
  );
}
