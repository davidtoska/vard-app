// Signing in, on an app that the generator has made: accounts, sessions, links, limits, requests
// from other sites, and the sign-in for development. See runtime/auth.ts.
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validate } from "vard-format";
import {
  allow,
  command,
  compile,
  defineService,
  entity,
  enumType,
  f,
  port,
  view,
  write,
} from "vard-spec";
import { isLoopback, place, publicAddress } from "../runtime/auth.ts";
import { checkPassword, hashed, hashPassword, weakness } from "../runtime/password.ts";
import { writeApp } from "../src/cli.ts";
import { generate } from "../src/generate.ts";

const UserRole = enumType("UserRole", ["member", "admin"]);
const User = entity("User", {
  fields: { name: f.string(), email: f.email().unique(), role: f.enum(UserRole) },
  visibility: {
    row: allow.any(allow.self(), allow.role("admin")),
    open: ["version", "name", "email", "role"],
  },
});
const Note = entity("Note", {
  fields: {
    title: f.string(),
    paper: f.file({ accept: ["text/plain"], max_bytes: 1000 }).nullable(),
  },
  visibility: {
    row: allow.any(allow.owner(), allow.role("admin")),
    open: ["version", "title", "paper"],
  },
});
const Mail = port("Mail", { methods: { send: { input: {}, output: {} } } });
const doc = compile(
  defineService({
    service: { id: "desk", name: "Front desk", version: "1.0.0" },
    clients: {
      web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
      helper: { label: "Helper", auth: "api_key", actor_kind: "agent" },
      open: { label: "Open", auth: "none", actor_kind: "anonymous" },
    },
    roles: ["member", "admin"],
    types: [UserRole],
    entities: [User, Note],
    ports: [Mail],
    views: [
      view("note.list", {
        from: Note,
        fields: ["id", "title", "paper"],
        clients: ["web", "helper"],
      }),
    ],
    commands: [
      command("note.create", {
        access: allow.authenticated(),
        input: { title: f.string(), paper: Note.fields.paper.optional() },
        output: { note_id: f.uuid() },
        writes: [write.create(Note, "title", "paper")],
      }),
      command("note.slow", {
        access: allow.authenticated(),
        uses_ports: [Mail],
        writes: [write.create(Note, "title")],
      }),
      command("user.setRole", {
        access: allow.role("admin"),
        input: { user_id: f.ref(User), role: f.enum(UserRole) },
        target: { entity: User, by: "user_id" },
        writes: [write.update(User, "role")],
      }),
      command("user.remove", {
        access: allow.role("admin"),
        input: { user_id: f.ref(User) },
        target: { entity: User, by: "user_id" },
        writes: [write.delete(User)],
      }),
      command("ping", { access: allow.public(), clients: ["web", "open"] }),
    ],
  }),
);
assert.deepEqual(validate(doc).errors, []);

// Inside the repository, so that the app finds the packages it imports.
const root = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(root, "test/.new-app-auth-"));
writeApp(dir, generate(doc, { scaffold: true }));
after(() => rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 }));
const load = (path: string): Promise<any> => import(pathToFileURL(join(dir, path)).href);
const { createTestApp, ok, failed } = await load("gen/testing.ts");
const { defineSignIn } = await load("gen/auth.ts");
const { createApp, openDatabase } = await load("gen/app.ts");
const appPassword = await load("gen/runtime/password.ts");

const PASSWORD = "a password for a test";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const handlers = {
  "note.create": (ctx: any) => ({ note_id: ctx.tx.Note.create(ctx.input).id }),
  "note.slow": async (ctx: any) => {
    ctx.tx.Note.create({ title: "not saved" });
    await ctx.ports.Mail.send({});
    throw new Error("The mail did not go.");
  },
  "user.setRole": (ctx: any) => void ctx.tx.User.update(ctx.target.id, { role: ctx.input.role }),
  "user.remove": (ctx: any) => ctx.tx.User.delete(ctx.target.id),
  ping: () => {},
};

/** An app with two members and an admin who have accounts, and a clock that a test moves. */
async function start(options: Record<string, any> = {}, settings: Record<string, any> = {}) {
  const clock = { at: Date.parse("2027-01-01T08:00:00.000Z") };
  const log: any[] = [];
  const t = createTestApp({
    authenticate: defineSignIn({ client: "web", managers: ["admin"], ...settings }),
    now: () => new Date(clock.at).toISOString(),
    log: (entry: any) => log.push(entry),
    handlers,
    ...options,
  });
  const person = async (name: string, role: string) => {
    const login = `${name.toLowerCase()}@example.com`;
    const user = t.seed("User", { name, email: login, role });
    await t.account(user.id, login, PASSWORD);
    return { id: user.id as string, login };
  };
  const ada = await person("Ada", "member");
  const bo = await person("Bo", "member");
  const cy = await person("Cy", "admin");
  /** A browser where this user has signed in. */
  const signedIn = async (user: { login: string }, from?: object) => {
    const browser = t.visitor(from);
    ok(await browser.auth("sign-in", { login: user.login, password: PASSWORD }));
    return browser;
  };
  return { t, clock, log, ada, bo, cy, signedIn };
}
const signIn = (browser: any, login: string, password = PASSWORD) =>
  browser.auth("sign-in", { login, password });
const rowsOf = (t: any, table: string) => t.db.prepare(`SELECT * FROM "${table}"`).all();

// --- Passwords ------------------------------------------------------------------------------------

test("a hash of a password has its own salt and parameters, and only the right password fits", async () => {
  const one = await hashPassword(PASSWORD);
  assert.match(one, /^scrypt\$32768\$8\$3\$[\w-]{22}\$[\w-]{43}$/);
  assert.notEqual(one, await hashPassword(PASSWORD));
  assert.deepEqual(await checkPassword(PASSWORD, one), { right: true, old: false });
  assert.equal((await checkPassword(`${PASSWORD}.`, one)).right, false);
  // The same letters, written in two ways.
  const accents = await hashPassword("pa\u030assord med ring", { N: 1024, r: 8, p: 1 });
  assert.deepEqual(await checkPassword("p\u00e5ssord med ring", accents), {
    right: true,
    old: true,
  });
});

test("a hash that is damaged or that asks for too much is refused, and is not run", async () => {
  const [, N, r, p, salt, hash] = (await hashPassword(PASSWORD)).split("$");
  for (const stored of [
    "",
    "plain",
    `scrypt$${2 ** 30}$${r}$${p}$${salt}$${hash}`,
    `scrypt$${N}$${r}$1000$${salt}$${hash}`,
    `scrypt$1000$${r}$${p}$${salt}$${hash}`,
    `scrypt$${N}$${r}$${p}$${salt}$`,
    `scrypt$${N}$${r}$${p}$$${hash}`,
    `bcrypt$${N}$${r}$${p}$${salt}$${hash}`,
  ]) {
    const before = hashed.count;
    assert.equal((await checkPassword(PASSWORD, stored)).right, false, stored);
    assert.equal(hashed.count, before + 1, "it takes as long as any other");
  }
});

test("a password that is short or easy to guess is refused", () => {
  const names = ["ada@example.com", "Front desk"];
  assert.equal(weakness("short", names), "Must have at least 12 characters.");
  for (const easy of [
    "aaaaaaaaaaaaaaa",
    "abcabcabcabcabc",
    "123456789012",
    "passwordpassword",
    "PasswordPassword",
    "ada@example.com",
    "ADA@example.com",
  ]) {
    assert.equal(weakness(easy, names), "Is too easy to guess.", easy);
  }
  assert.equal(weakness("correct horse battery", names), null);
  assert.ok(weakness(`${"å".repeat(600)}b`, names));
});

// --- What the caller can use ----------------------------------------------------------------------

test("what a caller can use follows who is signed in, and the role that is stored", async () => {
  const { t, log, clock, ada, bo, cy, signedIn } = await start();
  const promote = { command: "user.setRole", input: { user_id: ada.id, role: "admin" } };
  const asks = async (browser: any, checks: object[] = [promote]) => {
    const { actor, views, commands, checks: answers } = ok(await browser.caller(checks));
    return { id: actor.id, views, commands, answers };
  };
  // Nobody is signed in: what the client without sign-in has, and no more.
  const open = { id: null, views: [], commands: ["ping"] };
  const browser = t.visitor();
  assert.deepEqual(await asks(browser), { ...open, answers: [false] });

  ok(await signIn(browser, ada.login));
  const member = ["note.create", "note.slow", "ping"];
  const as = { id: ada.id, views: ["note.list"] };
  assert.deepEqual(await asks(browser), { ...as, commands: member, answers: [false] });
  assert.equal(await browser.can("note.create", { title: "x" }), true);

  // Another gives her a role. Her page is told at its next question, with no new sign-in.
  const admin = await signedIn(cy);
  ok(await admin.command("user.setRole", { user_id: ada.id, role: "admin" }));
  const more = [...member, "user.remove", "user.setRole"];
  assert.deepEqual(await asks(browser), { ...as, commands: more, answers: [true] });
  // And it is taken away again.
  ok(await admin.command("user.setRole", { user_id: ada.id, role: "member" }));
  assert.deepEqual(await asks(browser), { ...as, commands: member, answers: [false] });
  failed(await browser.command("user.setRole", promote.input), "Forbidden");

  // A question is no way around what protects the session: a page of somebody else, another site.
  for (const headers of [{ "vard-user": bo.id }, { origin: "https://evil.example.com" }]) {
    const page = t.visitor({ headers });
    for (const [name, value] of browser.cookies) page.cookies.set(name, value);
    failed(await page.caller([promote]), "Unauthorized");
  }

  // A session that is over is told, and is not answered as nobody.
  clock.at += 400 * 24 * HOUR;
  failed(await browser.caller([promote]), "Unauthorized");
  ok(await signIn(browser, ada.login));
  ok(await browser.auth("sign-out"));
  assert.deepEqual(await asks(browser), { ...open, answers: [false] });
  assert.deepEqual(
    log.filter((entry) => entry.event === "internal_error"),
    [],
  );
  t.close();
});

// --- Sign in and out ------------------------------------------------------------------------------

test("no password, session or link is stored or logged", async () => {
  const { t, log, ada, cy, signedIn } = await start();
  const admin = await signedIn(cy);
  const browser = await signedIn(ada);
  const { url } = ok(await admin.auth("invite", { user_id: ada.id }));
  const link = url.split("/").at(-1);
  await signIn(t.visitor(), "a password in the wrong field", "another password");
  const secrets = [link, PASSWORD, "another password", "a password in the wrong field"];
  for (const visitor of [admin, browser]) secrets.push(...visitor.cookies.values());
  const tables = t.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  const all = JSON.stringify([tables.map(({ name }: any) => rowsOf(t, name)), log]);
  for (const secret of secrets) {
    assert.ok(secret.length > 10);
    assert.equal(all.includes(secret), false, secret);
  }
  t.close();
});

test("the answer does not say whether the user name, the password or the account is wrong", async () => {
  const { t, ada, bo, cy, signedIn } = await start();
  const admin = await signedIn(cy);
  ok(await admin.auth("close", { user_id: bo.id }));
  const eve = t.seed("User", { name: "Eve", email: "eve@example.com", role: "member" });
  await t.link(eve.id, "eve@example.com");
  const answers = [];
  for (const [login, password] of [
    ["nobody@example.com", PASSWORD],
    [ada.login, "not the password"],
    [bo.login, PASSWORD],
    ["eve@example.com", PASSWORD],
    ["two\nlines", PASSWORD],
    ["", PASSWORD],
  ]) {
    const before = appPassword.hashed.count;
    const reply = await t.request({
      path: "/auth/sign-in",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      body: { login, password },
    });
    assert.equal(appPassword.hashed.count, before + 1, `one hash for ${login}`);
    answers.push(reply);
  }
  assert.equal(answers[0].status, 401);
  assert.equal(answers[0].json.code, "WrongSignIn");
  assert.equal(answers[0].headers["set-cookie"], undefined);
  for (const answer of answers) assert.deepEqual(answer, answers[0]);
  t.close();
});

test("the login is the same in any case, and is not the email of the user", async () => {
  const { t, ada } = await start();
  const { session } = ok(await signIn(t.visitor(), "  ADA@Example.com "));
  assert.deepEqual(session, {
    user_id: ada.id,
    name: "Ada",
    login: "ada@example.com",
    role: "member",
    manages: false,
    password: true,
  });
  await t.app.system((tx: any) => tx.User.update(ada.id, { email: "new@example.com" }));
  failed(await signIn(t.visitor(), "new@example.com"), "WrongSignIn");
  ok(await signIn(t.visitor(), ada.login));
  t.close();
});

test("a password stored with other parameters is hashed again when it is used", async () => {
  const { t, ada, signedIn } = await start();
  const stored = () =>
    rowsOf(t, "_vard_auth_accounts").find((a: any) => a.user_id === ada.id).password;
  assert.match(stored(), /^scrypt\$1024\$/);
  await signedIn(ada);
  const now = stored();
  assert.match(now, /^scrypt\$32768\$/);
  await signedIn(ada);
  assert.equal(stored(), now);
  t.close();
});

test("the right password of a user without a role gives no session", async () => {
  let role: unknown = null;
  const { t, log, ada } = await start({}, { role: () => role });
  for (role of [null, undefined, "owner"]) {
    const browser = t.visitor();
    const reply = failed(await signIn(browser, ada.login), "NoAccess");
    assert.equal(reply.status, 403);
    assert.equal(browser.cookies.size, 0);
  }
  assert.equal(rowsOf(t, "_vard_auth_sessions").length, 0);
  assert.ok(log.some((entry) => entry.event === "no_role" && entry.user_id === ada.id));
  // The same when the role is lost later.
  role = "member";
  const browser = t.visitor();
  ok(await signIn(browser, ada.login));
  role = "owner";
  failed(await browser.view("note.list"), "Unauthorized");
  assert.equal(ok(await browser.auth("me")).session.role, null);
  t.close();
});

// --- The cookie and the address -------------------------------------------------------------------

test("the cookie can only be read by the server, and only over https when the app is public", async () => {
  const local = await start();
  const sent = (reply: any) => reply.headers["set-cookie"].replace(/=[\w-]{43};/, "=...;");
  assert.equal(
    sent(ok(await signIn(local.t.visitor(), local.ada.login))),
    "desk_session=...; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800",
  );
  local.t.close();

  const { t, ada } = await start({ publicUrl: "https://desk.example.com" });
  const headers = { host: "desk.example.com", origin: "https://desk.example.com" };
  const browser = t.visitor({ headers });
  const reply = ok(await signIn(browser, ada.login));
  assert.equal(
    sent(reply),
    "__Host-desk_session=...; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800",
  );
  assert.equal(reply.headers["cache-control"], "no-store");
  ok(await browser.view("note.list"));
  assert.equal(
    ok(await browser.auth("sign-out")).headers["set-cookie"],
    "__Host-desk_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
  );
  // Two of the same name: one of them was put there by somebody else.
  const two = `${[...reply.headers["set-cookie"].split(";")][0]}; __Host-desk_session=x`;
  const asked = await t.request({
    path: "/api/views/note.list".replace("/api", ""),
    headers: { ...headers, cookie: two },
    body: {},
  });
  assert.equal(asked.status, 401);
  t.close();
});

test("a cookie that only looks like the one of the session is another cookie", async () => {
  const { t, ada, bo } = await start({ publicUrl: "https://desk.example.com" });
  const headers = { host: "desk.example.com", origin: "https://desk.example.com" };
  const tokenOf = async (user: { login: string }) => {
    const browser = t.visitor({ headers });
    ok(await signIn(browser, user.login));
    return browser.cookies.get("__Host-desk_session");
  };
  const [own, planted] = [await tokenOf(ada), await tokenOf(bo)];
  const me = async (cookie: string) => {
    const reply = await t.request({
      method: "GET",
      path: "/auth/me",
      headers: { ...headers, cookie },
    });
    return reply.json.session?.name ?? null;
  };
  // A browser lets any subdomain set these: none of them begins with "__Host-" to it.
  for (const before of ["\u00a0", "\u00a0\u00a0", " \u00a0"]) {
    const other = `${before}__Host-desk_session=${planted}`;
    assert.equal(await me(other), null, JSON.stringify(before));
    assert.equal(await me(`${other}; __Host-desk_session=${own}`), "Ada", JSON.stringify(before));
  }
  // The space that the standard has between cookies is no part of a name.
  assert.equal(await me(`a=b; \t __Host-desk_session=${own} \t; c=d`), "Ada");
  t.close();
});

test("the server does not start with an address that would send a password in the open", () => {
  assert.throws(
    () => publicAddress("http://app.example.com", false),
    /^Error: PUBLIC_URL is http:\/\/app\.example\.com\. Sign-in needs https, since a password and a session would be sent in the open\. http is only for localhost\.$/,
  );
  assert.throws(() => publicAddress("http://localhost.example.com", false), /needs https/);
  assert.throws(() => publicAddress("http://127.0.0.1.example.com", false), /needs https/);
  assert.throws(() => publicAddress("app.example.com", false), /must be a whole address/);
  assert.throws(() => publicAddress("https://example.com/app", false), /must be only the scheme/);
  assert.throws(() => publicAddress(undefined, true), /PUBLIC_URL is not set, and NODE_ENV is/);
  assert.throws(() => publicAddress("", true), /PUBLIC_URL is not set/);
  for (const address of ["http://localhost:3000", "http://127.0.0.1", "http://[::1]:3190"]) {
    assert.deepEqual(publicAddress(address, true), { origin: address, local: true });
  }
  assert.deepEqual(publicAddress("https://app.example.com/", true), {
    origin: "https://app.example.com",
    local: false,
  });
});

/** Runs with NODE_ENV as in production. */
function inProduction(work: () => void) {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    work();
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
}

test("what is wrong in the setup stops the start", () => {
  const settings = { client: "web", managers: ["admin"] };
  const begin = (given: object, options: object = {}) => {
    const db = openDatabase();
    const ports = { Mail: { send: () => ({}) } };
    const authenticate =
      "authenticate" in options ? options.authenticate : defineSignIn({ ...settings, ...given });
    try {
      createApp({ db, ports, log: () => {}, handlers, ...options, authenticate });
    } finally {
      db.close();
    }
  };
  begin({});
  inProduction(() => {
    assert.throws(() => begin({}), /PUBLIC_URL is not set, and NODE_ENV is production/);
    begin({}, { publicUrl: "http://localhost:3000" });
    assert.throws(
      () => begin({}, { publicUrl: "http://localhost:3000", developmentSignIn: true }),
      /^Error: Sign-in for development cannot be on here: NODE_ENV is production\. Start the server with "npm start", without VARD_DEV_AUTH\.$/,
    );
  });
  assert.throws(
    () => begin({}, { publicUrl: "https://app.example.com", developmentSignIn: true }),
    /cannot be on here: PUBLIC_URL is https:\/\/app\.example\.com/,
  );
  // The types refuse a client of an AI agent, and so does the start.
  assert.throws(
    () => begin({ client: "helper" }),
    /must be one that people sign in through: web\./,
  );
  assert.throws(() => begin({ client: "open" }), /must be one that people sign in through/);
  assert.throws(() => begin({ managers: ["boss"] }), /managers of defineSignIn have boss/);
  assert.throws(() => begin({ session: { idleHours: 0 } }), /must last from a minute/);
  assert.throws(() => begin({ session: { maxDays: Number.NaN } }), /must last from a minute/);
  assert.throws(() => begin({}, { conformance: true }), /cannot be used with defineSignIn/);
  assert.throws(() => begin({}, { prefix: "/auth" }), /is where sign-in answers/);
  assert.throws(
    () => begin({}, { authenticate: () => null, developmentSignIn: true }),
    /needs a sign-in made by defineSignIn/,
  );
});

// --- Sessions -------------------------------------------------------------------------------------

test("a session ends when it is not used, and after a week in any case", async () => {
  const { t, clock, ada, signedIn } = await start();
  const browser = await signedIn(ada);
  clock.at += 12 * HOUR - MINUTE;
  ok(await browser.view("note.list"));
  clock.at += 12 * HOUR - MINUTE;
  ok(await browser.view("note.list"));
  clock.at += 12 * HOUR;
  const reply = failed(await browser.view("note.list"), "Unauthorized");
  assert.equal(reply.detail, "Your session has ended. Sign in again.");
  // Not valid is not the same as none, also where everybody may ask.
  failed(await browser.command("ping", {}), "Unauthorized");
  const me = ok(await browser.auth("me"));
  assert.equal(me.session, null);
  assert.equal(browser.cookies.size, 0);

  const long = await signedIn(ada);
  for (let hours = 0; hours < 7 * 24 - 6; hours += 6) {
    clock.at += 6 * HOUR;
    ok(await long.view("note.list"));
  }
  clock.at += 6 * HOUR;
  failed(await long.view("note.list"), "Unauthorized");
  // Ended sessions are not kept.
  await signedIn(ada);
  assert.equal(rowsOf(t, "_vard_auth_sessions").length, 1);
  t.close();
});

test("the use of a session is not written at every request", async () => {
  const { t, clock, ada, signedIn } = await start();
  const browser = await signedIn(ada);
  const seen = () => rowsOf(t, "_vard_auth_sessions")[0].seen_at;
  const first = seen();
  clock.at += 4 * MINUTE;
  ok(await browser.view("note.list"));
  assert.equal(seen(), first);
  clock.at += MINUTE;
  ok(await browser.view("note.list"));
  assert.notEqual(seen(), first);
  t.close();
});

test("a session with a short idle time goes on while it is used, and ends when it is not", async () => {
  for (const minutes of [1, 3, 5, 6, 15]) {
    const session = { idleHours: minutes / 60 };
    const { t, clock, ada, signedIn } = await start({}, { session });
    const browser = await signedIn(ada);
    const idle = minutes * MINUTE;
    for (let i = 0; i < 40; i++) {
      clock.at += idle / 4;
      ok(await browser.view("note.list"));
    }
    clock.at += idle;
    failed(await browser.view("note.list"), "Unauthorized");
    t.close();
  }
});

test("a session ends at once when it is signed out, closed, or the password or the user is gone", async () => {
  const { t, ada, bo, cy, signedIn } = await start();
  const admin = await signedIn(cy);
  const ended = async (work: () => Promise<unknown>, user = ada) => {
    const browser = await signedIn(user);
    const [cookie] = [...browser.cookies].map((pair: any) => pair.join("="));
    ok(await browser.view("note.list"));
    await work.call(null);
    const reply = await t.request({
      path: "/views/note.list",
      headers: { host: "localhost:3000", origin: "http://localhost:3000", cookie },
      body: {},
    });
    assert.equal(reply.status, 401);
    return browser;
  };
  // Another browser of the same user stays signed in when one signs out.
  const other = await signedIn(ada);
  const mine = await signedIn(ada);
  const cookie = [...mine.cookies].map((pair: any) => pair.join("=")).join();
  ok(await mine.auth("sign-out"));
  ok(await other.view("note.list"));
  const headers = { host: "localhost:3000", origin: "http://localhost:3000", cookie };
  assert.equal((await t.request({ path: "/views/note.list", headers, body: {} })).status, 401);

  await ended(async () => {
    const next = { current: PASSWORD, password: "another long password" };
    ok(await other.auth("password", next));
    // The one who changed it has a new session.
    ok(await other.view("note.list"));
    ok(await other.auth("password", { current: next.password, password: PASSWORD }));
  });
  await ended(async () => void ok(await admin.auth("close", { user_id: ada.id })));
  await ended(async () => void ok(await admin.command("user.remove", { user_id: bo.id })), bo);
  for (const table of ["accounts", "sessions", "links"]) {
    const rows = rowsOf(t, `_vard_auth_${table}`);
    assert.equal(
      rows.some((row: any) => row.user_id === bo.id),
      false,
      table,
    );
  }
  t.close();
});

test("who signs in again leaves the session they had, and a closed account has none", async () => {
  const { t, ada, bo, signedIn } = await start();
  const browser = await signedIn(ada);
  ok(await signIn(browser, bo.login));
  const left = rowsOf(t, "_vard_auth_sessions").map((row: any) => row.user_id);
  assert.deepEqual(left, [bo.id]);
  // A session that is there all the same, as in a backup that was put back.
  t.db.exec(`UPDATE "_vard_auth_accounts" SET "closed_at" = '2027-01-01T00:00:00.000Z'`);
  failed(await browser.view("note.list"), "Unauthorized");
  t.close();
});

test("two users in one browser: a page for one is never answered as the other", async () => {
  const { t, ada, bo, signedIn } = await start();
  const browser = await signedIn(bo);
  const { note_id } = ok(await browser.command("note.create", { title: "Of Bo" })).data;
  const headers = { "vard-user": ada.id };
  const page = t.visitor({ headers });
  page.cookies.set(...[...browser.cookies][0]);
  const before = rowsOf(t, "Note").length;
  const bytes = Buffer.from("text");
  for (const reply of [
    await page.view("note.list"),
    await page.command("note.create", { title: "Of Ada" }),
    await page.command("ping", {}),
    await page.upload("note.create", "paper", bytes, "a.txt", "text/plain"),
    await page.download("Note", note_id, "paper"),
    await page.auth("me"),
    await page.auth("password", { current: PASSWORD, password: "another long password" }),
  ]) {
    const { detail } = failed(reply, "Unauthorized");
    assert.match(detail, /^Somebody else has signed in in this browser\. Sign in again\.$/);
  }
  assert.equal(rowsOf(t, "Note").length, before);
  assert.equal(rowsOf(t, "_vard_files").length, 0);
  // Without a session at all, it is not done as somebody who is not signed in.
  failed(await t.visitor({ headers }).command("ping", {}), "Unauthorized");
  // The header lets nobody in, and the right one changes nothing.
  page.cookies.clear();
  failed(await page.view("note.list"), "Unauthorized");
  const own = t.visitor({ headers: { "vard-user": bo.id } });
  own.cookies.set(...[...browser.cookies][0]);
  ok(await own.view("note.list"));
  t.close();
});

test("the role is the stored one, whatever the request says", async () => {
  const { t, ada, cy, signedIn } = await start();
  const browser = await signedIn(ada, { headers: { role: "admin", "vard-role": "admin" } });
  const admin = await signedIn(cy);
  const body = { user_id: ada.id, role: "admin" };
  failed(await browser.command("user.setRole", body), "Forbidden");
  ok(await browser.auth("me"));
  ok(await admin.command("user.setRole", body));
  // From the next request, in the same session.
  ok(await browser.command("user.setRole", { user_id: cy.id, role: "member" }));
  failed(await admin.command("user.setRole", { user_id: cy.id, role: "admin" }), "Forbidden");
  failed(await admin.auth("accounts"), "Forbidden");
  const given = await t.request({
    path: "/auth/sign-in",
    headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    body: { login: cy.login, password: PASSWORD, role: "admin" },
  });
  assert.equal(given.status, 422);
  t.close();
});

// --- Other sites ----------------------------------------------------------------------------------

test("a role that is taken away holds for what already waits for its turn", async () => {
  let go = () => {};
  const Mail = { send: () => new Promise<object>((done) => (go = () => done({}))) };
  const { t, ada, bo, cy, signedIn } = await start({ ports: { Mail } });
  const [slow, admin, other] = [await signedIn(ada), await signedIn(cy), await signedIn(bo)];
  ok(await admin.command("user.setRole", { user_id: bo.id, role: "admin" }));
  const note = t.seed("Note", { title: "of nobody" });
  assert.equal(ok(await other.view("note.list")).items.length, 1);

  // All of it arrives while a handler waits, and is let in with the roles of that moment.
  const waits = slow.command("note.slow", {});
  await new Promise((done) => setTimeout(done, 20));
  const demotes = admin.command("user.setRole", { user_id: bo.id, role: "member" });
  const command = other.command("user.setRole", { user_id: bo.id, role: "admin" });
  const view = other.view("note.list");
  const caller = other.caller();
  await new Promise((done) => setTimeout(done, 20));
  go();
  failed(await waits, "InternalError");
  ok(await demotes);
  failed(await command, "Forbidden");
  assert.deepEqual(ok(await view).items, []);
  assert.equal(ok(await caller).commands.includes("user.setRole"), false);
  assert.ok(note.id);

  // So does an account that is closed.
  const again = slow.command("note.slow", {});
  await new Promise((done) => setTimeout(done, 20));
  const closes = admin.auth("close", { user_id: bo.id });
  const late = other.command("note.create", { title: "late" });
  await new Promise((done) => setTimeout(done, 20));
  go();
  await again;
  ok(await closes);
  failed(await late, "Unauthorized");
  t.close();
});

test("a request that another site made the browser send is refused", async () => {
  const { t, log, ada, signedIn } = await start();
  const browser = await signedIn(ada);
  const paper = ok(
    await browser.upload("note.create", "paper", Buffer.from("x"), "a.txt", "text/plain"),
  );
  const made = await browser.command("note.create", { title: "One", paper: paper.file });
  const note = ok(made).data.note_id;
  const cookie = [...browser.cookies].map((pair: any) => pair.join("=")).join();
  const host = "localhost:3000";
  const own = "http://localhost:3000";
  const bad: Record<string, string>[] = [
    { origin: "https://evil.example.com" },
    { origin: "http://localhost:3000.evil.example.com" },
    { origin: "https://localhost:3000" },
    { origin: "null" },
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
    { "sec-fetch-site": "none" },
    { origin: own, "sec-fetch-site": "cross-site" },
    {},
  ];
  const text = { "content-type": "text/plain", "vard-filename": "a.txt" };
  const asks: [string, unknown, object?][] = [
    ["/views/note.list", {}],
    ["/commands/note.create", { title: "Two" }],
    ["/commands/ping", {}],
    ["/files/note.create/paper", Buffer.from("x"), text],
  ];
  for (const headers of bad) {
    for (const [path, body, more] of asks) {
      const reply = await t.request({ path, headers: { host, cookie, ...headers, ...more }, body });
      assert.equal(reply.status, 401, `${path} ${JSON.stringify(headers)}`);
      assert.equal(reply.json.code, "Unauthorized");
    }
    for (const name of ["sign-in", "sign-out", "password", "set-password", "accounts", "invite"]) {
      const sent = { host, cookie, ...headers };
      const reply = await t.request({ path: `/auth/${name}`, headers: sent, body: {} });
      assert.deepEqual([reply.status, reply.json.code], [403, "OtherSite"], name);
    }
  }
  assert.equal(rowsOf(t, "Note").length, 1);
  assert.ok(ok(await browser.auth("me")).session, "sign-out from another site did nothing");
  assert.equal(log.filter((entry) => entry.event === "wrong_public_url").length, 1);

  // A download is a page of its own: the browser says that nobody, or the app, asked for it.
  const path = `/files/Note/${note}/paper`;
  const get = (headers: object) =>
    t.request({ method: "GET", path, headers: { host, cookie, ...headers } });
  for (const site of ["none", "same-origin"]) {
    assert.equal((await get({ "sec-fetch-site": site })).status, 200);
  }
  assert.equal((await get({ "sec-fetch-site": "cross-site" })).status, 401);

  // On this machine the page can be on any port, such as the one of Vite. Not on another name.
  const list = (headers: object) =>
    t.request({ path: "/views/note.list", headers: { cookie, ...headers }, body: {} });
  const vite = { host: "localhost:5173", origin: "http://localhost:5173" };
  assert.equal((await list(vite)).status, 200);
  assert.equal((await list({ ...vite, origin: "http://localhost:5174" })).status, 401);
  const rebound = { host: "evil.example.com", origin: "http://evil.example.com" };
  assert.equal((await list(rebound)).status, 401);
  t.close();
});

test("the addresses under /auth take only what they are for", async () => {
  const { t } = await start();
  const headers = { host: "localhost:3000", origin: "http://localhost:3000" };
  const send = (given: object) => t.request({ path: "/auth/sign-in", headers, ...given });
  assert.equal((await send({ method: "GET" })).status, 405);
  assert.equal((await send({ body: Buffer.from("a=b") })).status, 415);
  const form = { ...headers, "content-type": "application/x-www-form-urlencoded" };
  assert.equal((await send({ headers: form, body: Buffer.from("a=b") })).status, 415);
  const json = { ...headers, "content-type": "application/json" };
  assert.equal((await send({ headers: json, body: Buffer.from("[]") })).status, 400);
  assert.equal((await send({ body: { login: "x".repeat(17_000), password: "" } })).status, 413);
  assert.equal((await send({ body: { login: 1 } })).status, 422);
  for (const path of ["/auth/", "/auth/constructor", "/auth/me/x", "/auth/development"]) {
    assert.equal((await t.request({ path, headers })).status, 404, path);
  }
  t.close();
});

// --- Limits ---------------------------------------------------------------------------------------

test("attempts to sign in are limited, also for a name that nobody has", async () => {
  const { t, clock, log, ada, signedIn } = await start();
  const open = await signedIn(ada);
  for (const login of [ada.login, "nobody@example.com"]) {
    const from = { remote: "203.0.113.7" };
    for (let i = 0; i < 10; i++) failed(await signIn(t.visitor(from), login, "no"), "WrongSignIn");
    const reply = failed(await signIn(t.visitor(from), login), "TooManyAttempts");
    assert.equal(reply.status, 429);
    assert.equal(reply.headers["retry-after"], "900");
    assert.equal(reply.detail, "Too many attempts. Try again in 15 minutes.");
  }
  assert.ok(log.some((e) => e.event === "sign_in_limited" && e.address === "203.0.113.7"));
  // Neither those who are signed in, nor the same user from another place.
  ok(await open.view("note.list"));
  ok(await signIn(t.visitor({ remote: "203.0.113.8" }), ada.login));
  clock.at += 15 * MINUTE;
  ok(await signIn(t.visitor({ remote: "203.0.113.7" }), ada.login));
  t.close();
});

test("attempts that are over are not kept, also when nobody gets in", async () => {
  const { t, clock } = await start();
  failed(await signIn(t.visitor(), "one@example.com", "no"), "WrongSignIn");
  assert.equal(counts(t).length, 3);
  clock.at += 15 * MINUTE;
  failed(
    await signIn(t.visitor({ remote: "203.0.113.9" }), "two@example.com", "no"),
    "WrongSignIn",
  );
  assert.deepEqual(counts(t), [1, 1, 1]);
  t.close();
});

test("a wrong PUBLIC_URL is in the log, and another site cannot put one there", async () => {
  const { t, log, ada } = await start({ publicUrl: "https://desk.example.com" });
  const from = (origin: string, site: string) =>
    signIn(t.visitor({ headers: { host: "x", origin, "sec-fetch-site": site } }), ada.login);
  failed(await from("https://evil.example.com", "cross-site"), "OtherSite");
  const said = () => log.filter((entry) => entry.event === "wrong_public_url");
  assert.equal(said().length, 0);
  failed(await from("https://www.desk.example.com", "same-origin"), "OtherSite");
  assert.equal(
    said()[0]?.reason,
    "A sign-in came from https://www.desk.example.com, and the app is set up for https://desk.example.com. Set PUBLIC_URL to the address people use.",
  );
  t.close();
});

test("the right password starts the count again", async () => {
  const { t, ada } = await start();
  const browser = t.visitor({ remote: "203.0.113.7" });
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 9; i++) failed(await signIn(browser, ada.login, "no"), "WrongSignIn");
    ok(await signIn(browser, ada.login));
  }
  t.close();
});

test("attempts at the same time are counted before a password is checked", async () => {
  const { t, ada } = await start();
  const before = appPassword.hashed.count;
  const replies = await Promise.all(
    Array.from({ length: 20 }, () => signIn(t.visitor(), ada.login, "no")),
  );
  assert.equal(appPassword.hashed.count - before, 10);
  assert.equal(replies.filter((reply) => reply.code === "WrongSignIn").length, 10);
  assert.equal(replies.filter((reply) => reply.code === "TooManyAttempts").length, 10);
  t.close();
});

/** What is counted, by how many. The keys say nothing, so a test knows them by their number. */
const counts = (t: any): number[] =>
  rowsOf(t, "_vard_auth_attempts")
    .map((row: any) => row.count)
    .sort((a: number, b: number) => a - b);
/** As if this many attempts more had been made, for each that has been counted. */
const pretend = (t: any, more: number) =>
  t.db.prepare(`UPDATE "_vard_auth_attempts" SET "count" = "count" + ?`).run(more);

test("one login is limited from all addresses together, and one address for all logins", async () => {
  const { t, ada, bo } = await start();
  const from = (remote: string) => t.visitor({ remote });
  failed(await signIn(from("203.0.113.1"), ada.login, "no"), "WrongSignIn");
  // The login with the address, the login, and the address.
  assert.deepEqual(counts(t), [1, 1, 1]);
  pretend(t, 48);
  failed(await signIn(from("203.0.113.2"), ada.login, "no"), "WrongSignIn");
  failed(await signIn(from("203.0.113.3"), ada.login), "TooManyAttempts");
  // An attempt that was refused is not counted, and others are let in.
  ok(await signIn(from("203.0.113.3"), bo.login));

  t.db.exec(`DELETE FROM "_vard_auth_attempts"`);
  failed(await signIn(from("203.0.113.1"), "one@example.com", "no"), "WrongSignIn");
  pretend(t, 98);
  failed(await signIn(from("203.0.113.1"), "two@example.com", "no"), "WrongSignIn");
  failed(await signIn(from("203.0.113.1"), bo.login), "TooManyAttempts");
  ok(await signIn(from("203.0.113.2"), bo.login));
  t.close();
});

test("an address is counted as the one who has it", () => {
  assert.equal(place("2001:db8:1:2:3:4:5:6"), place("2001:db8:1:2::9"));
  assert.notEqual(place("2001:db8:1:2::1"), place("2001:db8:1:3::1"));
  assert.equal(place("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(place("fe80::1%eth0"), place("fe80::2"));
  assert.equal(place("not an address"), null);
  for (const loopback of ["127.0.0.1", "127.8.8.8", "::1", "::ffff:127.0.0.1", "0:0:0:0:0:0:0:1"]) {
    assert.equal(isLoopback(loopback), true, loopback);
  }
  for (const other of ["::2", "1::1", "128.0.0.1", "10.0.0.1", "127.0.0.1.evil", "", undefined]) {
    assert.equal(isLoopback(other), false, String(other));
  }
});

test("without a known address, nobody can stop the others from signing in", async () => {
  const { t, log, ada, bo } = await start();
  const proxied = { remote: "10.0.0.5", headers: { "x-forwarded-for": "203.0.113.7" } };
  failed(await signIn(t.visitor(proxied), ada.login, "no"), "WrongSignIn");
  // Only the login is counted, and nothing that the others share.
  assert.deepEqual(counts(t), [1]);
  pretend(t, 48);
  ok(await signIn(t.visitor(proxied), bo.login));
  failed(await signIn(t.visitor(proxied), ada.login, "no"), "WrongSignIn");
  failed(await signIn(t.visitor(proxied), ada.login), "TooManyAttempts");
  const said = log.filter((entry) => entry.event === "unknown_address");
  assert.equal(said.length, 1);
  assert.equal(said[0].level, "error");
  assert.match(said[0].reason, /behind a proxy that is not set up/);
  // A public address is the caller, whatever header it sends.
  const spoofed = { remote: "203.0.113.9", headers: { "x-forwarded-for": "1.2.3.4" } };
  for (let i = 0; i < 10; i++) await signIn(t.visitor(spoofed), bo.login, "no");
  failed(await signIn(t.visitor(spoofed), bo.login), "TooManyAttempts");
  t.close();
});

test("a proxy that does not say who calls is in the log, since everybody then shares a limit", async () => {
  const publicUrl = "https://desk.example.com";
  const headers = { host: "desk.example.com", origin: publicUrl };
  for (const remote of ["127.0.0.1", "10.0.0.5"]) {
    const { t, log, ada } = await start({ publicUrl });
    const said = () => log.filter((entry) => entry.event === "unknown_address");
    const known = t.visitor({ remote: "203.0.113.7", headers });
    failed(await signIn(known, ada.login, "no"), "WrongSignIn");
    assert.equal(said().length, 0);
    for (let i = 0; i < 2; i++) {
      failed(await signIn(t.visitor({ remote, headers }), ada.login, "no"), "WrongSignIn");
    }
    assert.equal(said().length, 1);
    assert.equal(said()[0].level, "error");
    assert.ok(said()[0].reason.includes(`counted for ${remote},`));
    assert.match(said()[0].reason, /Let the proxy send X-Forwarded-For/);
    t.close();
  }
  // On this machine there is no proxy to set up.
  const { t, log, ada } = await start();
  failed(await signIn(t.visitor(), ada.login, "no"), "WrongSignIn");
  assert.equal(log.filter((entry) => entry.event === "unknown_address").length, 0);
  t.close();
});

test("when the attempts of a login are used up, its session goes on, and a link changes the password", async () => {
  const { t, ada, signedIn } = await start();
  const browser = await signedIn(ada);
  failed(await signIn(t.visitor({ remote: "203.0.113.1" }), ada.login, "no"), "WrongSignIn");
  pretend(t, 49);
  ok(await browser.view("note.list"));
  const change = { current: PASSWORD, password: "another long password" };
  failed(await browser.auth("password", change), "TooManyAttempts");
  const token = await t.link(ada.id);
  ok(await t.visitor().auth("set-password", { token, password: "another long password" }));
  t.close();
});

test("when too many passwords wait to be checked, the attempt is not counted", async () => {
  const { t } = await start();
  const replies = await Promise.all(
    Array.from({ length: 30 }, (_, i) => signIn(t.visitor(), `user${i}@example.com`, "no")),
  );
  const busy = replies.filter((reply) => reply.code === "Busy");
  assert.equal(busy.length, 8);
  assert.equal(busy[0].status, 503);
  assert.equal(busy[0].headers["retry-after"], "2");
  assert.equal(counts(t).at(-1), 22);
  t.close();
});

// --- At the same time -----------------------------------------------------------------------------

test("what changes while a password is checked makes the sign-in fail", async () => {
  const { t, ada, bo, cy, signedIn } = await start();
  const admin = await signedIn(cy);
  // The account is closed, and the password changed, while the hash is being worked out.
  const closing = signIn(t.visitor(), ada.login);
  ok(await admin.auth("close", { user_id: ada.id }));
  failed(await closing, "WrongSignIn");
  const changing = signIn(t.visitor(), bo.login);
  await t.account(bo.id, bo.login, "another long password");
  failed(await changing, "WrongSignIn");

  const browser = t.visitor();
  ok(await signIn(browser, bo.login, "another long password"));
  const change = browser.auth("password", {
    current: "another long password",
    password: "a third long password",
  });
  await new Promise((done) => setTimeout(done, 20));
  ok(await admin.auth("close", { user_id: bo.id }));
  failed(await change, "Unauthorized");
  failed(await signIn(t.visitor(), bo.login, "a third long password"), "WrongSignIn");
  t.close();
});

test("a link that is used twice at the same time works once", async () => {
  const { t, ada } = await start();
  const token = await t.link(ada.id);
  const replies = await Promise.all(
    ["the first password", "the second password"].map((password) =>
      t.visitor().auth("set-password", { token, password }),
    ),
  );
  assert.deepEqual(replies.map((reply) => reply.code ?? "ok").sort(), ["LinkNotValid", "ok"]);
  t.close();
});

test("signing in while a handler waits neither reads nor keeps what it has not saved", async () => {
  let go = () => {};
  const waiting = new Promise<void>((done) => {
    go = done;
  });
  const ports = { Mail: { send: () => waiting.then(() => ({})) } };
  const { t, ada, bo, signedIn } = await start({ ports });
  const browser = await signedIn(ada);
  const slow = browser.command("note.slow", {});
  await new Promise((done) => setTimeout(done, 20));
  const other = signIn(t.visitor(), bo.login);
  const me = browser.auth("me");
  await new Promise((done) => setTimeout(done, 20));
  go();
  failed(await slow, "InternalError");
  ok(await other);
  ok(await me);
  assert.equal(rowsOf(t, "Note").length, 0);
  t.close();
});

// --- Links and managers ---------------------------------------------------------------------------

test("a link lets a user choose a password, once and for a while", async () => {
  const { t, clock, ada, cy, signedIn } = await start();
  const admin = await signedIn(cy);
  const eve = t.seed("User", { name: "Eve", email: "eve@example.com", role: "member" });
  const made = ok(await admin.auth("invite", { user_id: eve.id, login: "Eve@example.com" }));
  assert.match(made.url, /^http:\/\/localhost:3000\/#\/vard-auth\/[\w-]{43}$/);
  assert.equal(Date.parse(made.expires_at) - clock.at, 7 * 24 * HOUR);
  const token = made.url.split("/").at(-1);
  const use = (given: object) =>
    t.visitor().auth("set-password", { token, password: PASSWORD, ...given });

  const count = appPassword.hashed.count;
  const wrong = failed(await use({ token: "x".repeat(43) }), "LinkNotValid");
  assert.equal(wrong.status, 410);
  assert.equal(appPassword.hashed.count, count, "nothing is hashed for a link that is not there");
  const short = failed(await use({ password: "short" }), "ValidationError");
  assert.deepEqual(short.errors, [
    { field: "password", message: "Must have at least 12 characters.", rule: "value" },
  ]);
  failed(await use({ password: "eve@example.com" }), "ValidationError");

  const { session } = ok(await use({}));
  assert.equal(session.login, "eve@example.com");
  failed(await use({}), "LinkNotValid");

  // For one who has a password the link is shorter, and the password works until it is used.
  const again = ok(await admin.auth("invite", { user_id: ada.id }));
  assert.equal(Date.parse(again.expires_at) - clock.at, 24 * HOUR);
  const browser = await signedIn(ada);
  const last = await t.link(ada.id);
  const next = { password: "another long password" };
  failed(await use({ ...next, token: again.url.split("/").at(-1) }), "LinkNotValid");
  ok(await use({ ...next, token: last }));
  failed(await browser.view("note.list"), "Unauthorized");
  failed(await signIn(t.visitor(), ada.login), "WrongSignIn");

  const late = await t.link(ada.id);
  clock.at += 24 * HOUR;
  failed(await use({ token: late }), "LinkNotValid");
  t.close();
});

test("a user changes their own password, and must know the one they have", async () => {
  const { t, ada, signedIn } = await start();
  const browser = await signedIn(ada);
  const link = await t.link(ada.id);
  const change = (current: string, password: string) =>
    browser.auth("password", { current, password });
  const wrong = failed(await change("not this", "another long password"), "ValidationError");
  assert.deepEqual(wrong.errors, [
    { field: "current", message: "Is not your password.", rule: "value" },
  ]);
  failed(await change(PASSWORD, "aaaaaaaaaaaaaaaa"), "ValidationError");
  const before = browser.cookies.get("desk_session");
  ok(await change(PASSWORD, "another long password"));
  assert.notEqual(browser.cookies.get("desk_session"), before);
  ok(await browser.view("note.list"));
  const use = { token: link, password: PASSWORD };
  failed(await t.visitor().auth("set-password", use), "LinkNotValid");
  for (let i = 0; i < 10; i++) await change("not this", "a third long password");
  failed(await change("another long password", "a third long password"), "TooManyAttempts");
  failed(await t.visitor().auth("password", { current: "", password: "" }), "Unauthorized");
  t.close();
});

test("only managers see and change accounts, and nobody closes their own", async () => {
  const { t, ada, bo, cy, signedIn } = await start();
  const member = await signedIn(ada);
  const admin = await signedIn(cy);
  for (const [name, body] of [
    ["accounts", {}],
    ["invite", { user_id: bo.id }],
    ["close", { user_id: bo.id }],
  ] as const) {
    assert.equal(failed(await member.auth(name, body), "Forbidden").status, 403);
    failed(await t.visitor().auth(name, body), "Unauthorized");
  }
  failed(await admin.auth("close", { user_id: cy.id }), "OwnAccount");
  const eve = t.seed("User", { name: "Eve", email: "eve@example.com", role: "member" });
  failed(await admin.auth("invite", { user_id: eve.id }), "ValidationError");
  assert.equal(
    failed(await admin.auth("invite", { user_id: eve.id, login: ada.login }), "LoginTaken").status,
    409,
  );
  failed(await admin.auth("close", { user_id: eve.id }), "NotFound");
  const states = async (search?: string) => {
    const { accounts } = ok(await admin.auth("accounts", search ? { search } : {}));
    return accounts.map((a: any) => [a.name, a.login, a.state, a.suggested]);
  };
  ok(await admin.auth("invite", { user_id: eve.id, login: "eve" }));
  ok(await admin.auth("close", { user_id: bo.id }));
  t.seed("User", { name: "Flo", email: "flo@example.com", role: "member" });
  assert.deepEqual(await states(), [
    ["Ada", "ada@example.com", "active", "ada@example.com"],
    ["Bo", "bo@example.com", "closed", "bo@example.com"],
    ["Cy", "cy@example.com", "active", "cy@example.com"],
    ["Eve", "eve", "invited", "eve@example.com"],
    ["Flo", null, "none", "flo@example.com"],
  ]);
  assert.deepEqual(
    (await states("FLO")).map(([name]: any[]) => name),
    ["Flo"],
  );
  assert.deepEqual(await states("%"), []);
  // A new link opens a closed account again, and another login takes the place of the old one.
  ok(await admin.auth("invite", { user_id: bo.id, login: "bo" }));
  assert.deepEqual((await states("bo"))[0]?.slice(1, 3), ["bo", "invited"]);
  for (let i = 0; i < 100; i++) {
    t.seed("User", { name: `User ${i}`, email: `u${i}@example.com`, role: "member" });
  }
  const many = ok(await admin.auth("accounts"));
  assert.deepEqual([many.accounts.length, many.more], [100, true]);
  t.close();
});

test("the service reaches nothing of sign-in", async () => {
  let tx: any;
  const { t, ada, signedIn } = await start({
    handlers: {
      ...handlers,
      ping: (ctx: any) => {
        tx = Object.keys(ctx.tx);
      },
    },
  });
  const browser = await signedIn(ada);
  ok(await browser.command("ping", {}));
  assert.equal(JSON.stringify(tx).includes("auth"), false);
  await t.app.system((system: any) => {
    assert.deepEqual(Object.keys(system).sort(), ["Note", "User"]);
    assert.equal(system._vard_auth_accounts, undefined);
  });
  for (const path of ["/views/_vard_auth_accounts", "/files/_vard_auth_sessions/x/token_hash"]) {
    const headers = { host: "localhost:3000", "sec-fetch-site": "same-origin" };
    const method = path.startsWith("/files") ? "GET" : "POST";
    const cookie = [...browser.cookies].map((pair: any) => pair.join("=")).join();
    const body = method === "GET" ? undefined : {};
    const reply = await t.request({ method, path, headers: { ...headers, cookie }, body });
    assert.equal(reply.status, 404);
  }
  const { gen } = generate(doc, { scaffold: false });
  for (const file of ["gen/types.ts", "gen/meta.ts", "gen/client.ts", "gen/handlers.ts"]) {
    assert.equal(gen[file]!.includes("_vard_auth"), false, file);
  }
  assert.match(gen["gen/schema.sql"]!, /_vard_auth_accounts/);
  t.close();
});

// --- Other ways in --------------------------------------------------------------------------------

test("an identity provider opens a session for an account that is open", async () => {
  const { t, log, ada, bo, cy, signedIn } = await start();
  const admin = await signedIn(cy);
  const { auth } = t.app;
  const { headers } = await auth.signInExternal({ provider: "entra", userId: ada.id });
  const browser = t.visitor();
  const [name, value] = headers["Set-Cookie"].split(";")[0].split("=");
  browser.cookies.set(name, value);
  ok(await browser.view("note.list"));
  assert.equal(ok(await browser.auth("me")).session.role, "member");
  assert.ok(log.some((e) => e.event === "signed_in" && e.reason === "By entra."));
  ok(await admin.auth("close", { user_id: bo.id }));
  const eve = t.seed("User", { name: "Eve", email: "eve@example.com", role: "member" });
  for (const userId of [bo.id, eve.id, "00000000-0000-7000-8000-000000000000"]) {
    await assert.rejects(auth.signInExternal({ provider: "entra", userId }), /NoAccess|no access/);
  }
  await assert.rejects(auth.signInExternal({ provider: "password", userId: ada.id }), /short name/);
  // And a link that the app sends itself.
  const { url } = await auth.makeLink(eve.id, "eve");
  ok(await t.visitor().auth("set-password", { token: url.split("/").at(-1), password: PASSWORD }));
  assert.equal(auth.hasAccounts(), true);
  t.close();
});

test("a key is asked for only when there is no session", async () => {
  const asked: string[] = [];
  const { t, ada, cy, signedIn } = await start(
    {},
    {
      otherwise: (request: any) => {
        asked.push(request.path);
        return request.headers["x-key"] === "k"
          ? { client: "helper", id: cy.id, role: "admin" }
          : null;
      },
    },
  );
  const headers = { "x-key": "k" };
  // Not a browser: no Origin, and nothing that says which site it is from.
  const robot = (given: object) =>
    t.request({ path: "/views/note.list", headers: { ...headers, ...given }, body: {} });
  assert.equal((await robot({})).status, 200);
  assert.equal((await robot({ "x-key": "no" })).status, 401);
  assert.equal(asked.length, 2);
  const browser = await signedIn(ada, { headers });
  ok(await browser.view("note.list"));
  failed(await browser.command("user.setRole", { user_id: ada.id, role: "admin" }), "Forbidden");
  assert.equal(asked.length, 2);
  assert.equal((await robot({ cookie: "desk_session=old" })).status, 401);
  assert.equal(asked.length, 2);
  t.close();
});

test("a key that comes in as a client of people is said once, and is let in as before", async () => {
  const log: any[] = [];
  let client = "helper";
  const { t, cy } = await start(
    { log: (entry: any) => log.push(entry) },
    { otherwise: async () => ({ client, id: cy.id, role: "admin" }) },
  );
  const call = async () => (await t.request({ path: "/views/note.list", body: {} })).status;
  const said = () => log.filter((entry) => entry.event === "key_as_user");
  assert.equal(await call(), 200);
  assert.deepEqual(said(), []);
  client = "web";
  assert.deepEqual([await call(), await call()], [200, 200]);
  assert.equal(said().length, 1);
  assert.equal(said()[0].level, "warn");
  assert.match(said()[0].reason, /returned the client "web".*Return the client.*: helper\.$/);
  t.close();
});

test("createTestApp runs a function of the app as well, and says who is calling as before", async () => {
  const user = { name: "Ada", email: "ada@example.com", role: "member" };
  const t = createTestApp({
    handlers,
    authenticate: (request: any) =>
      request.headers.key ? { client: "web", id: request.headers.key, role: "member" } : null,
  });
  const ada = t.seed("User", user);
  ok(await t.visitor({ headers: { key: ada.id } }).view("note.list"));
  failed(await t.visitor().view("note.list"), "Unauthorized");
  ok(await t.as({ id: ada.id, role: "admin", client: "web" }).view("note.list"));
  failed(await t.as(null).view("note.list"), "Unauthorized");
  assert.equal(t.app.auth, null);
  assert.equal((await t.request({ path: "/auth/me" })).status, 404);
  t.close();
});

// --- Development ----------------------------------------------------------------------------------

test("the sign-in for development works only on this machine, and for stored roles", async () => {
  const { t, ada, cy } = await start({ developmentSignIn: true });
  const dev = (actor: object, from: { headers?: object; remote?: string } = {}) =>
    t.visitor({
      ...from,
      headers: { "vard-dev-actor": JSON.stringify(actor), ...from.headers },
    });
  ok(await dev({ id: ada.id }).view("note.list"));
  ok(await dev({ id: ada.id, client: "web", role: "member" }).view("note.list"));
  const vite = { host: "localhost:5173", origin: "http://localhost:5173" };
  ok(
    await dev({ id: ada.id }, { headers: { ...vite, "x-forwarded-for": "::1" } }).view("note.list"),
  );
  const other = failed(await dev({ id: ada.id, role: "admin" }).view("note.list"), "Unauthorized");
  assert.equal(
    other.detail,
    "The role of this user is member, and is read from the stored User. Leave role out of Vard-Dev-Actor.",
  );
  failed(await dev({ id: ada.id, client: "helper" }).view("note.list"), "Unauthorized");
  failed(await dev({ id: "nobody" }).view("note.list"), "Unauthorized");
  failed(await dev({}).view("note.list"), "Unauthorized");
  // The pages for managers can be tried too.
  ok(await dev({ id: cy.id }).auth("accounts"));
  failed(await dev({ id: ada.id }).auth("accounts"), "Forbidden");
  const me = ok(await dev({ id: ada.id }).auth("me"));
  assert.deepEqual([me.session.name, me.session.password, me.development], ["Ada", false, true]);
  const { users } = ok(await t.visitor().auth("development"));
  assert.deepEqual(
    users.map((user: any) => [user.name, user.role]),
    [
      ["Ada", "member"],
      ["Bo", "member"],
      ["Cy", "admin"],
    ],
  );

  for (const from of [
    { headers: { host: "desk.example.com", origin: "http://desk.example.com" } },
    { headers: { host: "192.168.1.4:5173", origin: "http://192.168.1.4:5173" } },
    { remote: "192.168.1.9" },
    { remote: "" },
    { headers: { "x-forwarded-for": "192.168.1.9" } },
    { headers: { "x-forwarded-for": "127.0.0.1, 192.168.1.9" } },
    { headers: { "x-forwarded-for": "" } },
    { headers: { forwarded: "for=192.168.1.9" } },
  ]) {
    const said = JSON.stringify(from);
    assert.equal((await dev({ id: ada.id }, from).view("note.list")).status, 401, said);
    const users = await t.visitor(from).auth("development");
    assert.ok([403, 404].includes(users.status), said);
  }
  // An address that is not known is refused: a server that does not give it is closed.
  const headers = { host: "localhost:3000", "vard-dev-actor": JSON.stringify({ id: ada.id }) };
  const raw = new Request("http://localhost:3000/auth/me", { headers });
  assert.equal((await t.app.fetch(raw)).status, 401);
  t.close();

  const off = await start();
  const ask = off.t.visitor({ headers: { "vard-dev-actor": JSON.stringify({ id: off.ada.id }) } });
  failed(await ask.view("note.list"), "Unauthorized");
  assert.equal(ok(await ask.auth("me")).development, false);
  assert.equal((await ask.auth("development")).status, 404);
  off.t.close();
});

test("the Vite of a new app keeps the colours of the screens when it builds them", async () => {
  const { webScaffold } = await import("../src/react.ts");
  const place = join(dir, "vite-build");
  mkdirSync(join(place, "web"), { recursive: true });
  writeFileSync(join(place, "vite.config.ts"), webScaffold(doc)["vite.config.ts"]!);
  copyFileSync(join(root, "ui-react/ui.css"), join(place, "web/ui.css"));
  const page = '<!doctype html><link rel="stylesheet" href="./ui.css">';
  writeFileSync(join(place, "web/index.html"), page);
  const vite: any = await import("vite");
  await vite.build({
    configFile: join(place, "vite.config.ts"),
    root: join(place, "web"),
    logLevel: "silent",
  });
  const assets = join(place, "dist/web/assets");
  const css = readdirSync(assets).filter((file) => file.endsWith(".css"));
  const text = readFileSync(join(assets, css[0]!), "utf8");
  assert.match(text, /--vui-surface:light-dark\(/);
  assert.doesNotMatch(text, /--lightningcss/);
});

test("the Vite of a new app shows the server who is calling, and for which address", async () => {
  const { webScaffold } = await import("../src/react.ts");
  const seen: any[] = [];
  const api = createServer((request, response) => {
    seen.push({ url: request.url, ...request.headers });
    response.end("{}");
  });
  await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
  const config = webScaffold(doc)["vite.config.ts"]!;
  const port = process.env.PORT;
  process.env.PORT = String((api.address() as any).port);
  const vite: any = await import("vite");
  const place = join(dir, "vite-try");
  mkdirSync(join(place, "web"), { recursive: true });
  writeFileSync(join(place, "vite.config.ts"), config);
  const server = await vite.createServer({
    configFile: join(place, "vite.config.ts"),
    root: join(place, "web"),
    logLevel: "silent",
    server: { port: 0, host: "127.0.0.1", ws: false, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    await server.listen();
    const at = `127.0.0.1:${server.httpServer.address().port}`;
    for (const path of ["/api/views/note.list", "/auth/me", "/health"]) {
      await fetch(`http://${at}${path}`, { headers: { "x-forwarded-for": "127.0.0.1" } });
    }
    assert.deepEqual(
      seen.map(({ url, host }) => [url, host]),
      [
        ["/api/views/note.list", at],
        ["/auth/me", at],
        ["/health", at],
      ],
    );
    // What the caller wrote is first, and the address it has is added after it.
    for (const request of seen)
      assert.match(request["x-forwarded-for"], /^127\.0\.0\.1,\s?127\.0\.0\.1$/);
  } finally {
    await server.close();
    api.closeAllConnections();
    await new Promise((done) => api.close(done));
    if (port === undefined) delete process.env.PORT;
    else process.env.PORT = port;
  }
});
