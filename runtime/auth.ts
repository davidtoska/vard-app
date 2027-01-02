// Signing in: accounts with a password, sessions, one-time links and the addresses under /auth.
// docs/signing-in.md of vard-app says how it works, and why.
//
// Everything here is stored beside the tables of the service, where no view, command or handler
// can reach it. What a user may do is never stored here: the role is read from the stored User on
// every request.
import { createHash, randomBytes } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { entityFields } from "vard-format";
import type { Credentials, ReadStored, Request, Response } from "./app.ts";
import { checkPassword, hashPassword, weakness } from "./password.ts";
import { loadRow, presentRow, type Runtime } from "./runtime.ts";
import { q } from "./schema.ts";
import { invalid, isForPeople, isObject, Problem, parseFields } from "./util.ts";

type Row = Record<string, any>;
type Authenticate = (
  request: Request,
  read: ReadStored,
) => Credentials | null | Promise<Credentials | null>;

export interface SignInSettings {
  client: string;
  managers: readonly string[];
  /** The role of a stored User. Null, or a role the service does not have: no access. */
  role: (user: any) => unknown;
  session?: { idleHours?: number; maxDays?: number };
  otherwise?: Authenticate;
}

/** How people sign in. Made by `defineSignIn` in gen/auth.ts, and given to `createApp`. */
export class SignIn {
  readonly settings: SignInSettings;
  /** Asked before anything else, by the test app only. `undefined`: it does not know the caller. */
  readonly before: ((request: Request) => Credentials | undefined) | undefined;
  constructor(settings: SignInSettings, before?: (request: Request) => Credentials | undefined) {
    this.settings = settings;
    this.before = before;
  }
}

/** Who an external identity provider says that somebody is, when the app has checked its answer. */
export interface ExternalIdentity {
  /** A name for the provider, such as `entra`. It is stored with the session. */
  provider: string;
  /** The stored `User` it is. */
  userId: string;
}

/** What the application itself can do with sign-in. Each waits for its turn: not from a handler. */
export interface Auth {
  /** True when somebody has an account that is not closed. */
  hasAccounts(): boolean;
  /**
   * Makes a one-time link where the user chooses a password, as an invitation in the screens
   * does: for an app that sends it by email. `login` is needed when the user has no account.
   */
  makeLink(userId: string, login?: string): Promise<{ url: string; expires_at: string }>;
  /**
   * Opens a session for somebody that an external identity provider has signed in. The app has
   * then checked the answer of the provider and its `state`, and found which stored `User` it is.
   * Give the headers to the answer of that request. The user must have an account that is open.
   */
  signInExternal(who: ExternalIdentity): Promise<{ headers: { "Set-Cookie": string } }>;
}

/** The codes of the answers under /auth, besides those of the standard. */
export type AuthErrorCode =
  | "WrongSignIn"
  | "NoAccess"
  | "TooManyAttempts"
  | "Busy"
  | "LinkNotValid"
  | "OtherSite"
  | "OwnAccount"
  | "LoginTaken";

/** Who is signed in, as `/auth/me` says it. */
export interface SessionInfo {
  user_id: string;
  name: string;
  login: string | null;
  role: string | null;
  /** May invite, reset and close accounts. */
  manages: boolean;
  /** Signs in with a password, and can change it. */
  password: boolean;
}
export interface MeAnswer {
  session: SessionInfo | null;
  /** The sign-in for development can be used by this request. */
  development: boolean;
}
export interface AccountInfo {
  user_id: string;
  name: string;
  login: string | null;
  /** What to suggest as the login of a user who has none: the email of the user. */
  suggested: string | null;
  role: string | null;
  state: "none" | "invited" | "active" | "closed";
}
/** What each address under /auth answers with. */
export interface AuthAnswers {
  me: MeAnswer;
  "sign-in": MeAnswer;
  "sign-out": { session: null };
  password: MeAnswer;
  "set-password": MeAnswer;
  accounts: { accounts: AccountInfo[]; more: boolean };
  invite: { url: string; expires_at: string };
  close: { closed: true };
  development: { users: { id: string; name: string; role: string | null }[] };
}

export const AUTH_LIMIT = 16 * 1024;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** How old the last use that is written may get. Less when a session ends after a short time. */
const SEEN_EVERY = 5 * MINUTE;
const WINDOW = 15 * MINUTE;
const MOST_SHOWN = 100;

const later = (now: string, ms: number) => new Date(Date.parse(now) + ms).toISOString();
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

// --- Addresses ------------------------------------------------------------------------------------

/** An IP address in one form: an IPv4 address that is written as IPv6 is the IPv4 address. */
function plainAddress(given: string): string | null {
  const address = given.trim().toLowerCase().replace(/%.*$/, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address)?.[1];
  if (mapped && isIPv4(mapped)) return mapped;
  return isIPv4(address) || isIPv6(address) ? address : null;
}

/** The eight groups of an IPv6 address. */
function groups(address: string): number[] {
  // The last two groups can be written as an IPv4 address.
  const text = address.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) =>
    [Number(a) * 256 + Number(b), Number(c) * 256 + Number(d)].map((n) => n.toString(16)).join(":"),
  );
  const [head = "", tail] = text.split("::");
  const read = (part: string) => (part ? part.split(":").map((g) => Number.parseInt(g, 16)) : []);
  const first = read(head);
  if (tail === undefined) return first;
  const last = read(tail);
  return [...first, ...Array(Math.max(0, 8 - first.length - last.length)).fill(0), ...last];
}

/** What attempts are counted for: an IPv4 address, or the /64 that one subscriber has in IPv6. */
export function place(given: string): string | null {
  const address = plainAddress(given);
  if (!address || isIPv4(address)) return address;
  return `${groups(address)
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

export function isLoopback(given: string | undefined): boolean {
  const address = given === undefined ? null : plainAddress(given);
  if (!address) return false;
  return isIPv4(address)
    ? address.startsWith("127.")
    : groups(address).join() === "0,0,0,0,0,0,0,1";
}

function isPrivate(given: string): boolean {
  const address = plainAddress(given);
  if (!address) return false;
  if (isIPv4(address)) {
    const [a, b] = address.split(".").map(Number) as [number, number];
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b < 128)
    );
  }
  const first = groups(address)[0]!;
  return isLoopback(address) || (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
}

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

/** Whether the address a request was made for is one of this machine. */
export const isLoopbackHost = (host: string | undefined): boolean =>
  LOOPBACK_HOST.test((host ?? "").toLowerCase());

/** The address in one part of `X-Forwarded-For`, which can have a port. Null: it is none. */
export function addressIn(part: string): string | null {
  const text = part.trim();
  const plain =
    /^\[([^\]]+)\](?::\d+)?$/.exec(text)?.[1] ?? /^([\d.]+):\d+$/.exec(text)?.[1] ?? text;
  return plainAddress(plain);
}

export interface PublicAddress {
  origin: string;
  /** http on this machine: then the address is found from each request, with any port. */
  local: boolean;
}

/** The address people use. Throws when a password would be sent in the open. */
export function publicAddress(given: string | undefined, production: boolean): PublicAddress {
  if (given === undefined || given === "") {
    if (production) {
      throw new Error(
        "PUBLIC_URL is not set, and NODE_ENV is production. Set it to the address people use, such as https://app.example.com. To try the app on this machine: http://localhost:3000.",
      );
    }
    return { origin: "http://localhost:3000", local: true };
  }
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw new Error(
      `PUBLIC_URL is ${given}. It must be a whole address, such as https://app.example.com.`,
    );
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`PUBLIC_URL is ${given}. It must begin with https://.`);
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new Error(
      `PUBLIC_URL is ${given}. It must be only the scheme, the name and the port, such as https://app.example.com: the screens and /auth are at the top of the address.`,
    );
  }
  const local = url.protocol === "http:";
  if (local && !LOOPBACK_HOST.test(url.host)) {
    throw new Error(
      `PUBLIC_URL is ${given}. Sign-in needs https, since a password and a session would be sent in the open. http is only for localhost.`,
    );
  }
  return { origin: url.origin, local };
}

// --- Accounts: inside a transaction, for the addresses, the command line and the tests ------------

/** A login in the form it is stored in, or null when it cannot be one. */
export function normalLogin(given: string): string | null {
  const login = given.normalize("NFKC").trim().toLowerCase();
  const length = Array.from(login).length;
  return length >= 1 && length <= 254 && !/\p{Cc}/u.test(login) ? login : null;
}

/** The fields of User that say who it is, when it has them as plain texts. */
function shownFields(rt: Runtime): { name: boolean; email: boolean } {
  const fields = entityFields(rt.doc, "User") as Record<string, any>;
  const text = (name: string) =>
    ["string", "email"].includes(fields[name]?.type) && !fields[name].array;
  return { name: text("name"), email: text("email") };
}

/** What a user is called: the name, the email, or how they sign in. */
export function userName(rt: Runtime, user: Row, login: string | null): string {
  const has = shownFields(rt);
  return String((has.name && user.name) || (has.email && user.email) || login || user.id);
}

export const accountOf = (rt: Runtime, userId: string): Row | undefined =>
  rt.get(`SELECT * FROM "_vard_auth_accounts" WHERE "user_id" = :id`, { id: userId });

export const accountNamed = (rt: Runtime, login: string): Row | undefined =>
  rt.get(`SELECT * FROM "_vard_auth_accounts" WHERE "login" = :login`, { login });

export function endSessions(rt: Runtime, userId: string): void {
  rt.run(`DELETE FROM "_vard_auth_sessions" WHERE "user_id" = :id`, { id: userId });
}

/**
 * Makes a link where a user chooses a password, and the account when there is none. The link
 * before it stops working, and the password the user has works until the new one is chosen.
 */
export function makeLink(
  rt: Runtime,
  userId: string,
  given?: string,
): { token: string; expires_at: string; login: string } {
  const now = rt.now();
  if (!loadRow(rt, "User", userId)) throw new Problem(404, "NotFound", "There is no such user.");
  const account = accountOf(rt, userId);
  const login = given === undefined ? account?.login : normalLogin(given);
  if (login === undefined) {
    throw invalid([
      { field: "login", message: "Is needed: the user has no account.", rule: "required" },
    ]);
  }
  if (login === null) {
    throw invalid([
      { field: "login", message: "Must have 1 to 254 characters, on one line.", rule: "value" },
    ]);
  }
  const other = accountNamed(rt, login);
  if (other && other.user_id !== userId) {
    throw new Problem(409, "LoginTaken", "Another user signs in with this name.");
  }
  rt.run(
    account
      ? `UPDATE "_vard_auth_accounts" SET "login" = :login, "closed_at" = NULL WHERE "user_id" = :id`
      : `INSERT INTO "_vard_auth_accounts" ("user_id", "login", "created_at") VALUES (:id, :login, :now)`,
    { id: userId, login, now },
  );
  const token = newToken();
  const expires_at = later(now, account?.password ? DAY : 7 * DAY);
  rt.run(
    `INSERT OR REPLACE INTO "_vard_auth_links" ("user_id", "token_hash", "created_at", "expires_at") VALUES (:id, :hash, :now, :until)`,
    { id: userId, hash: sha256(token), now, until: expires_at },
  );
  return { token, expires_at, login };
}

/** Nobody gets in with the account any more: no password, no session and no link. */
export function closeAccount(rt: Runtime, userId: string): void {
  rt.run(
    `UPDATE "_vard_auth_accounts" SET "password" = NULL, "closed_at" = :now WHERE "user_id" = :id`,
    { id: userId, now: rt.now() },
  );
  endSessions(rt, userId);
  rt.run(`DELETE FROM "_vard_auth_links" WHERE "user_id" = :id`, { id: userId });
}

/** Gives the account a password that is already hashed. Every session and the link end. */
export function storePassword(rt: Runtime, userId: string, hash: string): void {
  rt.run(
    `UPDATE "_vard_auth_accounts" SET "password" = :hash, "password_changed_at" = :now WHERE "user_id" = :id`,
    { id: userId, hash, now: rt.now() },
  );
  endSessions(rt, userId);
  rt.run(`DELETE FROM "_vard_auth_links" WHERE "user_id" = :id`, { id: userId });
}

/** Where a link leads. The token is in the fragment, so it reaches no server log and no Referer. */
export const linkUrl = (origin: string, token: string) => `${origin}/#/vard-auth/${token}`;

export const accountState = (account: Row | undefined): AccountInfo["state"] =>
  !account ? "none" : account.closed_at ? "closed" : account.password ? "active" : "invited";

// --- Attempts -------------------------------------------------------------------------------------

interface Limit {
  key: string;
  most: number;
}

/** Counts one attempt for each limit, or says when the first of them that is used up ends. */
function countAttempt(rt: Runtime, limits: Limit[]): string | null {
  const now = rt.now();
  // What is over goes each time, or somebody who never gets in could fill the table.
  rt.run(`DELETE FROM "_vard_auth_attempts" WHERE "until" <= :now`, { now });
  let until: string | null = null;
  const counted = limits.map(({ key, most }) => {
    const row = rt.get(`SELECT * FROM "_vard_auth_attempts" WHERE "key" = :key`, { key });
    if (row && row.count >= most && (until === null || row.until > until)) until = row.until;
    return { key, count: (row?.count ?? 0) + 1, until: row?.until ?? later(now, WINDOW) };
  });
  if (until !== null) return until;
  for (const row of counted) {
    rt.run(
      `INSERT OR REPLACE INTO "_vard_auth_attempts" ("key", "count", "until") VALUES (:key, :count, :until)`,
      row,
    );
  }
  return null;
}

function giveBack(rt: Runtime, limits: Limit[]): void {
  for (const { key } of limits) {
    rt.run(
      `UPDATE "_vard_auth_attempts" SET "count" = "count" - 1 WHERE "key" = :key AND "count" > 0`,
      { key },
    );
  }
  rt.run(`DELETE FROM "_vard_auth_attempts" WHERE "count" <= 0`);
}

/** A limit is reached. Thrown inside a transaction, which is rolled back: nothing was counted. */
class Limited extends Problem {
  log: { user_id?: string; address: string | null };
  constructor(log: Limited["log"], seconds: number, minutes: number) {
    super(
      429,
      "TooManyAttempts",
      `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
      undefined,
      undefined,
      { "Retry-After": String(seconds) },
    );
    this.log = log;
  }
}

// --- The sign-in of an application ----------------------------------------------------------------

export interface OpenSignIn {
  /** Who a request under the prefix comes from. */
  authenticate(req: Request): Promise<Credentials | null>;
  /**
   * The role that is stored now for the caller of a request that was let in, inside the transaction
   * of what it asks for. Throws when the session is over or the role is gone. `undefined`: it is
   * not a session that says who it is.
   */
  roleNow(req: Request): string | undefined;
  /** What there is under /auth, for the log: an address that is not one of them has no name. */
  addresses: string[];
  /** Answers a request under /auth. Its path is the whole one. */
  answer(req: Request): Promise<Response>;
  auth: Auth;
}

export interface SignInEnvironment {
  publicUrl?: string;
  developmentSignIn?: boolean;
}

/** Who a request proves that it comes from. */
interface Who {
  user: Row;
  /** A role of the service, or null: the user has no access now. */
  role: string | null;
  login: string | null;
  password: boolean;
  /** The session, or null with the sign-in for development. */
  session: Row | null;
}

const ended = () => new Problem(401, "Unauthorized", "Your session has ended. Sign in again.");

export function openSignIn(
  rt: Runtime,
  signIn: SignIn,
  environment: SignInEnvironment,
  read: ReadStored,
): OpenSignIn {
  const { doc } = rt;
  const { settings } = signIn;
  const production = process.env.NODE_ENV === "production";

  // --- What is wrong is found at the start, and not by the first user ---------------------------

  const people = Object.keys(doc.clients).filter((name) => isForPeople(doc.clients[name]));
  if (!people.includes(settings.client)) {
    throw new Error(
      `The client of defineSignIn is ${JSON.stringify(settings.client)}. It must be one that people sign in through: ${people.join(", ") || "the service has none"}. The caller of a service or an AI agent comes from "otherwise".`,
    );
  }
  const strangers = settings.managers.filter((role) => !doc.roles.includes(role));
  if (strangers.length) {
    throw new Error(
      `The managers of defineSignIn have ${strangers.join(", ")}. The roles of the service are ${doc.roles.join(", ")}.`,
    );
  }
  if (typeof settings.role !== "function") {
    throw new Error("defineSignIn does not say where the role of a user is: give it role(user).");
  }
  const idle = (settings.session?.idleHours ?? 12) * HOUR;
  const longest = (settings.session?.maxDays ?? 7) * DAY;
  if (!(idle >= MINUTE) || !(longest >= MINUTE) || !(longest <= 400 * DAY)) {
    throw new Error("A session must last from a minute to 400 days: see session in defineSignIn.");
  }
  // Well within the idle time, or a session would end while it is in use.
  const seenEvery = Math.min(SEEN_EVERY, idle / 10);
  const address = publicAddress(environment.publicUrl, production);
  const development = environment.developmentSignIn === true;
  if (development && (production || !address.local)) {
    throw new Error(
      `Sign-in for development cannot be on here: ${production ? "NODE_ENV is production" : `PUBLIC_URL is ${address.origin}`}. Start the server with "npm start", without VARD_DEV_AUTH.`,
    );
  }

  const cookieName = `${address.local ? "" : "__Host-"}${doc.service.id}_session`;
  const cookie = (token: string, seconds: number) =>
    `${cookieName}=${token}; Path=/; HttpOnly; ${address.local ? "" : "Secure; "}SameSite=Strict; Max-Age=${seconds}`;
  const noCookie = { "Set-Cookie": cookie("", 0) };

  const said = new Set<string>();
  /** A mistake in how the app is set up. It is said once, or anyone could fill the log. */
  function mistake(event: string, reason: string): void {
    if (said.has(event)) return;
    said.add(event);
    rt.log({ level: "error", event, reason });
  }

  // --- What a request says about itself ---------------------------------------------------------

  /** The address that attempts are counted for, or null when it is not known. */
  function addressOf(req: Request): string | null {
    if (req.remote === undefined) return null;
    const forwarded = req.headers["x-forwarded-for"] ?? req.headers.forwarded;
    const behind = forwarded !== undefined && isPrivate(req.remote);
    // Vite in development is a proxy too, on the same machine as the one who uses it.
    if (behind && !(isLoopback(req.remote) && onlyLoopback(req))) {
      mistake(
        "unknown_address",
        "The app is behind a proxy that is not set up, so the addresses of callers are not known. Attempts to sign in are limited for each user name only.",
      );
      return null;
    }
    // Only a proxy handles https, and one that does not say who calls makes everybody one address.
    if (!address.local && isPrivate(req.remote)) {
      mistake(
        "unknown_address",
        `Attempts to sign in are counted for ${place(req.remote)}, an address of a private network. If it is the one of your proxy, everybody shares one limit, and anyone can use it up and stop all the others from signing in. Let the proxy send X-Forwarded-For: see "Where others use the app" in docs/signing-in.md.`,
      );
    }
    return place(req.remote);
  }

  /** Every address that a proxy has passed on is of this machine. */
  function onlyLoopback(req: Request): boolean {
    if (req.headers.forwarded !== undefined) return false;
    const passed = req.headers["x-forwarded-for"];
    return passed === undefined || passed.split(",").every((one) => isLoopback(one));
  }

  /**
   * Whether the request comes from this machine and was made for it. An address that is not known
   * is refused, so a server that forgets to give it is closed. What a proxy passed on is looked at
   * because of Vite: open to the network, it makes every caller look like this machine.
   */
  const fromThisMachine = (req: Request) =>
    LOOPBACK_HOST.test((req.headers.host ?? "").toLowerCase()) &&
    isLoopback(req.remote) &&
    onlyLoopback(req);

  /** The address of the app as this request has it. On this machine any port is its own. */
  function ownOrigin(req: Request): string | null {
    if (!address.local) return address.origin;
    const host = (req.headers.host ?? "").toLowerCase();
    return LOOPBACK_HOST.test(host) ? `http://${host}` : null;
  }

  /** Whether the request was made by a page of the app itself, and not by one on another site. */
  function fromOwnPage(req: Request): boolean {
    const { origin } = req.headers;
    const site = req.headers["sec-fetch-site"];
    const reads = req.method === "GET" || req.method === "HEAD";
    if (origin !== undefined && origin !== ownOrigin(req)) {
      // A browser that says "same-origin" has a page of the app itself: then it is PUBLIC_URL that
      // is wrong. One that says nothing is old, or has a page that is not on https.
      if (origin !== "null" && (site === undefined || site === "same-origin")) {
        mistake(
          "wrong_public_url",
          `A sign-in came from ${origin.slice(0, 200)}, and the app is set up for ${address.origin}. Set PUBLIC_URL to the address people use.`,
        );
      }
      return false;
    }
    if (site !== undefined && site !== "same-origin" && !(reads && site === "none")) return false;
    return reads || origin !== undefined || site !== undefined;
  }

  /** The token of the session cookie. `undefined`: there is none. Null: there are several. */
  function tokenOf(req: Request): string | null | undefined {
    // Only what the standard for cookies calls space is taken away. "trim" takes more, such as the
    // byte A0, and a name that begins with that is another name to a browser: it lets any
    // subdomain set it, since it does not see the "__Host-".
    const bare = (text: string) => text.replace(/^[ \t]+|[ \t]+$/g, "");
    const found = (req.headers.cookie ?? "").split(";").flatMap((part) => {
      const at = part.indexOf("=");
      return at >= 0 && bare(part.slice(0, at)) === cookieName ? [bare(part.slice(at + 1))] : [];
    });
    return found.length > 1 ? null : found[0];
  }

  // --- Who is calling: inside a transaction -----------------------------------------------------

  function roleOf(user: Row): string | null {
    const role = settings.role(user);
    return typeof role === "string" && doc.roles.includes(role) ? role : null;
  }
  const userOf = (id: string): Row | null => {
    const row = loadRow(rt, "User", id);
    return row ? presentRow(rt, "User", row) : null;
  };

  /** The session of a token, when it has not ended and its account is open. */
  function sessionOf(token: string | null): Row | null {
    if (!token || !/^[\w-]{43}$/.test(token)) return null;
    const now = rt.now();
    return (
      rt.get(
        `SELECT s.*, a."login", a."password" IS NOT NULL AS "has_password" FROM "_vard_auth_sessions" AS s JOIN "_vard_auth_accounts" AS a ON a."user_id" = s."user_id" WHERE s."token_hash" = :hash AND a."closed_at" IS NULL AND s."expires_at" > :now AND s."seen_at" > :idle`,
        { hash: sha256(token), now, idle: later(now, -idle) },
      ) ?? null
    );
  }

  /** The user that the header for development names. Only with that sign-in on. */
  function developer(header: string, req: Request): Who {
    const no = (why: string) => new Problem(401, "Unauthorized", why);
    if (!fromThisMachine(req)) {
      throw no("Sign-in for development works only on the machine that runs the server.");
    }
    let given: unknown;
    try {
      given = JSON.parse(header);
    } catch {}
    if (!isObject(given) || typeof given.id !== "string") {
      throw no('Vard-Dev-Actor must be {"id":"<a User id>"}.');
    }
    if (given.client !== undefined && given.client !== settings.client) {
      throw no(
        `Sign-in is through the client ${settings.client}. Leave client out of Vard-Dev-Actor.`,
      );
    }
    const user = userOf(given.id);
    if (!user) throw no(`There is no User with the id ${given.id.slice(0, 100)}.`);
    const role = roleOf(user);
    if (given.role !== undefined && given.role !== role) {
      throw no(
        `The role of this user is ${role ?? "none"}, and is read from the stored User. Leave role out of Vard-Dev-Actor.`,
      );
    }
    return { user, role, login: null, password: false, session: null };
  }

  /**
   * Who the request comes from: null when it does not say, and "ended" when it has a session that
   * is not valid. The page says which user it is for, since all tabs of a browser share one
   * cookie: when somebody else has signed in there, nothing is done in their name.
   */
  function whoIs(req: Request): Who | null | "ended" {
    const named = req.headers["vard-user"];
    const header = development ? req.headers["vard-dev-actor"] : undefined;
    let who: Who;
    if (header !== undefined) who = developer(header, req);
    else {
      const token = tokenOf(req);
      if (token === undefined) return named === undefined ? null : "ended";
      const session = sessionOf(token);
      const user = session && userOf(session.user_id);
      if (!user) return "ended";
      const password = Boolean(session.has_password);
      who = { user, role: roleOf(user), login: session.login, password, session };
    }
    if (named !== undefined && named !== who.user.id) {
      throw new Problem(
        401,
        "Unauthorized",
        "Somebody else has signed in in this browser. Sign in again.",
      );
    }
    return who;
  }

  /** Remembers that the session was used. Not on every request: a write is dearer than a read. */
  const oldSeen = (who: Who | null | "ended"): who is Who & { session: Row } =>
    who !== null &&
    who !== "ended" &&
    who.session !== null &&
    later(who.session.seen_at, seenEvery) <= rt.now();

  const find = (req: Request) =>
    rt.exclusive(async () => {
      const who = await rt.transaction("read", () => whoIs(req));
      if (oldSeen(who)) {
        const { token_hash: hash } = who.session;
        await rt.transaction("write", () =>
          rt.run(`UPDATE "_vard_auth_sessions" SET "seen_at" = :now WHERE "token_hash" = :hash`, {
            hash,
            now: rt.now(),
          }),
        );
      }
      return who;
    });

  async function authenticate(req: Request): Promise<Credentials | null> {
    const first = signIn.before?.(req);
    if (first !== undefined) return first;
    const byHeader = development && req.headers["vard-dev-actor"] !== undefined;
    // The browser sends the cookie by itself, so what asked the browser to is looked at.
    if (!byHeader && tokenOf(req) !== undefined && !fromOwnPage(req)) {
      throw new Problem(401, "Unauthorized", "This request did not come from the app itself.");
    }
    const who = await find(req);
    if (who === "ended") throw ended();
    if (who === null) {
      const other = (await settings.otherwise?.(req, read)) ?? null;
      if (people.includes(other?.client ?? "")) keyAsUser(other!.client);
      return other;
    }
    return { client: settings.client, id: who.user.id, role: roleFor(who) };
  }

  let keySaid = false;
  /** What was sent is no session, and the rules take the caller for a person. Said once. */
  function keyAsUser(client: string): void {
    if (keySaid) return;
    keySaid = true;
    const others = Object.keys(doc.clients).filter(
      (name) => !people.includes(name) && doc.clients[name].auth !== "none",
    );
    rt.log({
      level: "warn",
      event: "key_as_user",
      reason: `"otherwise" in src/auth.ts returned the client ${JSON.stringify(client)}, which people sign in through. A rule for a service or an AI agent does not hold for that caller. Return the client that the key is for: ${others.join(", ") || "the service has none yet, so give it one in service.vard.ts"}.`,
    });
  }

  function roleNow(req: Request): string | undefined {
    if (signIn.before?.(req) !== undefined) return undefined;
    const who = whoIs(req);
    if (who === "ended") throw ended();
    return who === null ? undefined : roleFor(who);
  }

  /** The role of a caller, who is refused without one. */
  function roleFor(who: Who): string {
    if (who.role === null) {
      const reason = `The user ${who.user.id} has no role that the service has, so the request is refused. See role in src/auth.ts.`;
      rt.log({ level: "info", event: "no_role", reason, user_id: who.user.id });
      throw new Problem(401, "Unauthorized", "You have no access here. Ask an administrator.");
    }
    return who.role;
  }

  // --- Sessions: inside a transaction that writes -----------------------------------------------

  function sweep(): void {
    const now = rt.now();
    rt.run(`DELETE FROM "_vard_auth_sessions" WHERE "expires_at" <= :now OR "seen_at" <= :idle`, {
      now,
      idle: later(now, -idle),
    });
    rt.run(`DELETE FROM "_vard_auth_links" WHERE "expires_at" <= :now`, { now });
    rt.run(`DELETE FROM "_vard_auth_attempts" WHERE "until" <= :now`, { now });
  }

  /** A new session, and its cookie. Only the hash of the token is stored. */
  function openSession(userId: string, provider: string): { "Set-Cookie": string } {
    const now = rt.now();
    const token = newToken();
    sweep();
    rt.run(
      `INSERT INTO "_vard_auth_sessions" ("token_hash", "user_id", "provider", "created_at", "seen_at", "expires_at") VALUES (:hash, :user, :provider, :now, :now, :until)`,
      { hash: sha256(token), user: userId, provider, now, until: later(now, longest) },
    );
    return { "Set-Cookie": cookie(token, Math.floor(longest / 1000)) };
  }

  /** The session that the request came with is over when it gets another one. */
  function leaveSession(req: Request): void {
    const token = tokenOf(req);
    if (token)
      rt.run(`DELETE FROM "_vard_auth_sessions" WHERE "token_hash" = :h`, { h: sha256(token) });
  }

  const sessionInfo = (who: Omit<Who, "session">): SessionInfo => ({
    user_id: who.user.id,
    name: userName(rt, who.user, who.login),
    login: who.login,
    role: who.role,
    manages: who.role !== null && settings.managers.includes(who.role),
    password: who.password,
  });
  const meAnswer = (req: Request, who: Omit<Who, "session"> | null): MeAnswer => ({
    session: who && sessionInfo(who),
    development: development && fromThisMachine(req),
  });

  const write = <T>(work: () => T) => rt.exclusive(() => rt.transaction("write", work));

  // --- Attempts ---------------------------------------------------------------------------------

  const limit = (most: number, ...of: string[]): Limit => ({
    key: sha256(JSON.stringify(of)),
    most,
  });
  /** The limits of a login. The first of them is forgotten when the password was right. */
  function limitsFor(login: string, from: string | null): { own: Limit[]; shared: Limit[] } {
    const all = limit(50, "login", login);
    // Without an address, a limit for everybody together would let one stop all the others.
    if (from === null) return { own: [], shared: [all] };
    return {
      own: [limit(10, "login and address", login, from)],
      shared: [all, limit(100, "address", from)],
    };
  }

  function count(limits: Limit[], log: Limited["log"]): void {
    const until = countAttempt(rt, limits);
    if (until === null) return;
    const seconds = Math.max(1, Math.ceil((Date.parse(until) - Date.parse(rt.now())) / 1000));
    const minutes = Math.ceil(seconds / 60);
    throw new Limited(log, seconds, minutes);
  }

  /** Hashes, outside the transaction. When there is no room, the attempt was not one. */
  async function hashing<T>(limits: Limit[], work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (err instanceof Problem && err.code === "Busy") await write(() => giveBack(rt, limits));
      throw err;
    }
  }

  const noAccess = () =>
    new Problem(403, "NoAccess", "You have no access here yet. Ask an administrator.");
  const refuseWeak = (password: string, login: string) => {
    const why = weakness(password, [login, doc.service.name, doc.service.id]);
    if (why) throw invalid([{ field: "password", message: why, rule: "value" }]);
  };

  // --- The addresses ----------------------------------------------------------------------------

  const text = { type: "string" };
  const fields = (given: unknown, wanted: Record<string, any>) =>
    parseFields(doc, wanted, given, rt.now());

  async function signInWith(req: Request, body: unknown): Promise<Response> {
    const given = fields(body, { login: text, password: text });
    const login = normalLogin(given.login);
    const from = addressOf(req);
    // A login that cannot be one is counted and answered as one that nobody has.
    const { own, shared } = limitsFor(login ?? "", from);
    const limits = [...own, ...shared];
    const account = await write(() => {
      const found = login === null ? undefined : accountNamed(rt, login);
      count(limits, { user_id: found?.user_id, address: from });
      return found;
    });
    const stored: string | null = account && !account.closed_at ? account.password : null;
    const { right, old } = await hashing(limits, () => checkPassword(given.password, stored));
    const wrong = () => {
      // The name is not written: people type their password in that field too.
      const reason = account ? undefined : "There is no account with that user name.";
      const event = "sign_in_failed";
      rt.log({ level: "info", event, reason, user_id: account?.user_id, address: from });
      return new Problem(401, "WrongSignIn", "The user name or the password is wrong.");
    };
    if (!right || !account) throw wrong();
    const renewed = old ? await hashing(limits, () => hashPassword(given.password)) : null;
    const done = await write(() => {
      // What the check rested on can have changed while the password was hashed.
      const now = accountOf(rt, account.user_id);
      if (!now || now.closed_at || now.password !== stored || now.login !== login) return null;
      if (renewed) {
        rt.run(`UPDATE "_vard_auth_accounts" SET "password" = :renewed WHERE "user_id" = :id`, {
          renewed,
          id: account.user_id,
        });
      }
      for (const { key } of own) {
        rt.run(`DELETE FROM "_vard_auth_attempts" WHERE "key" = :key`, { key });
      }
      giveBack(rt, shared);
      const user = userOf(account.user_id)!;
      const role = roleOf(user);
      if (role === null) return { user, role };
      leaveSession(req);
      return { user, role, headers: openSession(user.id, "password") };
    });
    if (!done) throw wrong();
    if (!done.headers) {
      const reason = `The user ${done.user.id} gave the right password, and has no role that the service has. See role in src/auth.ts.`;
      rt.log({ level: "info", event: "no_role", reason, user_id: done.user.id, address: from });
      throw noAccess();
    }
    rt.log({ level: "info", event: "signed_in", user_id: done.user.id, address: from });
    const who = { user: done.user, role: done.role, login, password: true };
    return ok(meAnswer(req, who), done.headers);
  }

  async function signOut(req: Request): Promise<Response> {
    const who = await write(() => {
      const found = whoIs(req);
      leaveSession(req);
      return found;
    });
    if (who !== null && who !== "ended" && who.session) {
      const address = addressOf(req);
      rt.log({ level: "info", event: "signed_out", user_id: who.user.id, address });
    }
    return ok({ session: null }, noCookie);
  }

  async function changePassword(req: Request, body: unknown): Promise<Response> {
    const given = fields(body, { current: text, password: text });
    const from = addressOf(req);
    const { who, account, limits, own, shared } = await write(() => {
      const who = signedIn(req);
      const account = accountOf(rt, who.user.id);
      if (!who.session || !account?.password) {
        throw new Problem(403, "Forbidden", "You do not sign in with a password here.");
      }
      refuseWeak(given.password, account.login);
      const { own, shared } = limitsFor(account.login, from);
      const limits = [...own, ...shared];
      count(limits, { user_id: who.user.id, address: from });
      return { who, account, limits, own, shared };
    });
    const { right } = await hashing(limits, () => checkPassword(given.current, account.password));
    if (!right)
      throw invalid([{ field: "current", message: "Is not your password.", rule: "value" }]);
    const hash = await hashing(limits, () => hashPassword(given.password));
    const headers = await write(() => {
      const now = accountOf(rt, who.user.id);
      if (!sessionOf(tokenOf(req) ?? null) || now?.password !== account.password) throw ended();
      storePassword(rt, who.user.id, hash);
      for (const { key } of own) {
        rt.run(`DELETE FROM "_vard_auth_attempts" WHERE "key" = :key`, { key });
      }
      giveBack(rt, shared);
      return openSession(who.user.id, "password");
    });
    rt.log({ level: "info", event: "password_changed", user_id: who.user.id, address: from });
    return ok(meAnswer(req, who), headers);
  }

  async function setPassword(req: Request, body: unknown): Promise<Response> {
    const given = fields(body, { token: text, password: text });
    const from = addressOf(req);
    const limits = from === null ? [] : [limit(100, "address", from)];
    const hash = sha256(given.token);
    /** The link and its account, as long as the link works. */
    const linked = () =>
      rt.get(
        `SELECT a.* FROM "_vard_auth_links" AS l JOIN "_vard_auth_accounts" AS a ON a."user_id" = l."user_id" WHERE l."token_hash" = :hash AND l."expires_at" > :now AND a."closed_at" IS NULL`,
        { hash, now: rt.now() },
      );
    const notValid = () =>
      new Problem(410, "LinkNotValid", "This link has been used or is too old. Ask for a new one.");
    const account = await write(() => {
      count(limits, { address: from });
      const found = linked();
      if (found) giveBack(rt, limits);
      return found;
    });
    if (!account) throw notValid();
    refuseWeak(given.password, account.login);
    const password = await hashPassword(given.password);
    const done = await write(() => {
      const now = linked();
      if (!now) throw notValid();
      const user = userOf(now.user_id)!;
      const role = roleOf(user);
      // The link is left, so that it works when the user has got a role.
      if (role === null) throw noAccess();
      storePassword(rt, user.id, password);
      leaveSession(req);
      const who = { user, role, login: now.login as string, password: true };
      return { who, headers: openSession(user.id, "password") };
    });
    rt.log({ level: "info", event: "link_used", user_id: done.who.user.id, address: from });
    return ok(meAnswer(req, done.who), done.headers);
  }

  /** The caller, inside a transaction. Throws when nobody is signed in. */
  function signedIn(req: Request): Who {
    const who = whoIs(req);
    if (who === "ended") throw ended();
    if (who === null) throw new Problem(401, "Unauthorized", "Sign in first.");
    return who;
  }

  /** The caller, when the stored role is one that manages accounts. */
  function manager(req: Request): Who {
    const who = signedIn(req);
    if (who.role === null || !settings.managers.includes(who.role)) {
      throw new Problem(403, "Forbidden", "You cannot manage accounts.");
    }
    return who;
  }

  async function accounts(req: Request, body: unknown): Promise<Response> {
    const { search = "" } = fields(body, { search: { type: "string", optional: true } });
    const has = shownFields(rt);
    const shown = [...(has.name ? ['u."name"'] : []), ...(has.email ? ['u."email"'] : [])];
    const where = [...shown, 'a."login"'].map((c) => `vard_contains(${c}, :search)`).join(" OR ");
    const order = [...shown, 'a."login"', 'u."id"'].map((c) => `${c} COLLATE NOCASE`).join(", ");
    const sql = `SELECT u.*, a."user_id" AS "__account", a."login" AS "__login", a."closed_at" AS "__closed", a."password" IS NOT NULL AS "__password" FROM ${q("User")} AS u LEFT JOIN "_vard_auth_accounts" AS a ON a."user_id" = u."id" ${search ? `WHERE ${where}` : ""} ORDER BY ${order} LIMIT ${MOST_SHOWN + 1}`;
    const answer = await rt.exclusive(() =>
      rt.transaction("read", () => {
        manager(req);
        const rows = rt.all(sql, search ? { search } : {});
        const accounts = rows.slice(0, MOST_SHOWN).map((row): AccountInfo => {
          const user = presentRow(rt, "User", row);
          const account = row.__account
            ? { closed_at: row.__closed, password: row.__password }
            : undefined;
          return {
            user_id: user.id,
            name: userName(rt, user, row.__login),
            login: row.__login,
            suggested: has.email ? (user.email ?? null) : null,
            role: roleOf(user),
            state: accountState(account),
          };
        });
        return { accounts, more: rows.length > MOST_SHOWN };
      }),
    );
    return ok(answer);
  }

  const uuid = { type: "uuid" };

  async function invite(req: Request, body: unknown): Promise<Response> {
    const given = fields(body, { user_id: uuid, login: { type: "string", optional: true } });
    const { by, link } = await write(() => ({
      by: manager(req).user.id,
      link: makeLink(rt, given.user_id, given.login),
    }));
    const address = addressOf(req);
    rt.log({ level: "info", event: "link_made", user_id: given.user_id, by, address });
    // On this machine the page can be on the port of Vite: the link leads back to the same one.
    const url = linkUrl(ownOrigin(req) ?? publicOrigin, link.token);
    return ok({ url, expires_at: link.expires_at });
  }

  async function close(req: Request, body: unknown): Promise<Response> {
    const given = fields(body, { user_id: uuid });
    const by = await write(() => {
      const { id } = manager(req).user;
      if (id === given.user_id) {
        throw new Problem(422, "OwnAccount", "You cannot close your own account.");
      }
      if (!accountOf(rt, given.user_id)) {
        throw new Problem(404, "NotFound", "There is no such account.");
      }
      closeAccount(rt, given.user_id);
      return id;
    });
    const address = addressOf(req);
    rt.log({ level: "info", event: "account_closed", user_id: given.user_id, by, address });
    return ok({ closed: true });
  }

  async function me(req: Request): Promise<Response> {
    const who = await find(req);
    return who === "ended" ? ok(meAnswer(req, null), noCookie) : ok(meAnswer(req, who));
  }

  async function developers(req: Request): Promise<Response> {
    if (!development || !fromThisMachine(req)) throw nothingHere();
    const users = await rt.exclusive(() =>
      rt.transaction("read", () =>
        rt.all(`SELECT * FROM ${q("User")} ORDER BY "id" LIMIT 200`).map((row) => {
          const user = presentRow(rt, "User", row);
          return { id: user.id, name: userName(rt, user, null), role: roleOf(user) };
        }),
      ),
    );
    return ok({ users });
  }

  const nothingHere = () =>
    new Problem(404, "UnknownOperation", "There is nothing at this address.");
  const publicOrigin = address.origin;

  type Operation = (req: Request, body: unknown) => Promise<Response>;
  const READS: Record<string, Operation> = { me, development: developers };
  const WRITES: Record<string, Operation> = {
    "sign-in": signInWith,
    "sign-out": signOut,
    password: changePassword,
    "set-password": setPassword,
    accounts,
    invite,
    close,
  };

  async function answer(req: Request): Promise<Response> {
    const name = req.path.slice("/auth/".length);
    const reads = Object.hasOwn(READS, name) ? READS[name] : undefined;
    const writes = Object.hasOwn(WRITES, name) ? WRITES[name] : undefined;
    const operation = reads ?? writes;
    if (!operation) throw nothingHere();
    const method = reads ? "GET" : "POST";
    if (req.method !== method) throw new Problem(405, "MethodNotAllowed", `Use ${method}.`);
    if (!fromOwnPage(req)) {
      throw new Problem(403, "OtherSite", "This request did not come from the app itself.");
    }
    try {
      return await operation(req, reads ? undefined : bodyOf(req));
    } catch (err) {
      if (err instanceof Limited) {
        const { user_id, address } = err.log;
        rt.log({ level: "info", event: "sign_in_limited", user_id, address });
      }
      throw err;
    }
  }

  // What ended while the server was not running.
  sweep();

  return {
    authenticate,
    roleNow,
    addresses: [...Object.keys(READS), ...Object.keys(WRITES)],
    answer,
    auth: {
      hasAccounts: () =>
        rt.get(`SELECT 1 AS "one" FROM "_vard_auth_accounts" WHERE "closed_at" IS NULL LIMIT 1`) !==
        undefined,
      async makeLink(userId, login) {
        const { token, expires_at } = await write(() => makeLink(rt, userId, login));
        rt.log({ level: "info", event: "link_made", user_id: userId });
        return { url: linkUrl(publicOrigin, token), expires_at };
      },
      async signInExternal({ provider, userId }) {
        if (!/^[a-z][a-z0-9_-]{0,39}$/.test(provider) || provider === "password") {
          throw new Error(
            `The provider ${JSON.stringify(provider)} must be a short name in lower case, and not "password".`,
          );
        }
        const headers = await write(() => {
          const account = accountOf(rt, userId);
          const user = userOf(userId);
          if (!account || account.closed_at || !user || roleOf(user) === null) throw noAccess();
          return openSession(userId, provider);
        });
        rt.log({ level: "info", event: "signed_in", user_id: userId, reason: `By ${provider}.` });
        return { headers };
      },
    },
  };
}

function bodyOf(req: Request): unknown {
  const type = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/json") {
    throw new Problem(415, "UnsupportedMediaType", "Send application/json.");
  }
  if (req.truncated || (req.body?.length ?? 0) > AUTH_LIMIT) {
    throw new Problem(413, "PayloadTooLarge", "The body is too large.");
  }
  try {
    const value = JSON.parse(Buffer.from(req.body ?? []).toString("utf8"));
    if (isObject(value)) return value;
  } catch {}
  throw new Problem(400, "BadRequest", "The body must be a JSON object.");
}

const ok = (json: unknown, headers: Record<string, string> = {}): Response => ({
  status: 200,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  json,
});
