// The screens of signing in, shown by React over a document that is only nodes (see ui-dom.ts),
// and answered by a whole application: what a screen asks is what the server takes.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement as h, type ReactNode, StrictMode, useEffect, useState } from "react";
import { createServer } from "vite";
import { defineSignIn } from "./fixtures/tasks/gen/auth.ts";
import { createClient } from "./fixtures/tasks/gen/client.ts";
import { createTestApp } from "./fixtures/tasks/gen/testing.ts";
import { type FakeElement, fire, installDom, textOf, typeIn } from "./ui-dom.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const dom = installDom();
const PASSWORD = "a password for a test";
let createRoot: typeof import("react-dom/client").createRoot;
let SignIn: typeof import("../ui-react/sign-in.tsx").SignIn;
let stop = async () => {};
before(async () => {
  ({ createRoot } = await import("react-dom/client"));
  const vite = await createServer({
    configFile: false,
    root: join(root, "ui-react"),
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  stop = () => vite.close();
  ({ SignIn } = (await vite.ssrLoadModule("/sign-in.tsx")) as any);
});
after(() => stop());

/** An app with two users, one of them a manager, and a browser whose requests it answers. */
async function start(options: { developmentSignIn?: boolean } = {}) {
  const t = createTestApp({
    prefix: "/api",
    log: () => {},
    authenticate: defineSignIn({
      client: "web",
      managers: ["admin"],
      role: (user) => (user.name === "Cy" ? "admin" : "member"),
    }),
    ...options,
  });
  const person = async (name: string) => {
    const login = `${name.toLowerCase()}@example.com`;
    const user = t.seed("User", { name, email: login });
    await t.account(user.id, login, PASSWORD);
    return { id: user.id, login };
  };
  const ada = await person("Ada");
  const cy = await person("Cy");
  const cookies = new Map<string, string>();
  const asked: string[] = [];
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (async (path: string, init: RequestInit = {}) => {
    asked.push(path);
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const body =
      init.body === undefined || init.body === null ? undefined : Buffer.from(init.body as string);
    const reply = await t.request({
      method: init.method ?? "GET",
      path,
      headers: {
        host: "localhost:5173",
        origin: "http://localhost:5173",
        ...(cookie ? { cookie } : {}),
        ...Object.fromEntries(new Headers(init.headers)),
      },
      body,
    });
    const set = /^([^=]+)=([^;]*)/.exec(reply.headers["set-cookie"] ?? "");
    if (set?.[2]) cookies.set(set[1]!, set[2]);
    else if (set) cookies.delete(set[1]!);
    return new Response(JSON.stringify(reply.json), {
      status: reply.status,
      headers: reply.headers,
    });
  }) as typeof fetch;
  dom.window.localStorage.clear();
  dom.window.location.hash = "";
  /** What the screens behind the sign-in asked the service for. */
  const views = () => asked.filter((path) => path.startsWith("/api/views/")).length;
  /** Ends every session, as a manager or time does. */
  const end = () => t.db.exec(`DELETE FROM "_vard_auth_sessions"`);
  const close = () => {
    globalThis.fetch = fetchBefore;
    t.close();
  };
  return { t, ada, cy, cookies, asked, views, end, close };
}

/** In place of the screens of an interface: a view, a field that is typed in, and a way to sign in. */
function Screens({ client, ask, who }: { client: any; ask(other?: boolean): void; who: string }) {
  const [said, setSaid] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    client.view("project.list").then(
      () => setSaid("seen"),
      (error: any) => setSaid(error.code),
    );
  }, [client]);
  return h(
    "section",
    { id: "screens" },
    h("p", { id: "who" }, `Screens of ${who}`),
    h("p", { id: "said" }, said),
    h("input", {
      id: "typed",
      type: "text",
      value: typed,
      onChange: (e: any) => setTyped(e.target.value),
    }),
    h("button", { type: "button", onClick: ask }, "Ask"),
    h("button", { type: "button", onClick: () => ask(true) }, "Ask for another"),
  );
}

const settle = (ms = 0) =>
  act(async () => void (await new Promise((done) => setTimeout(done, ms))));
/** Waits until something is there. A password takes a while to check. */
async function until<T>(what: string, find: () => T | null | undefined | false): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const found = find();
    if (found) return found;
    await settle(10);
  }
  return assert.fail(`${what}, and the page says: ${textOf(dom.document.body)}`);
}

async function mount(languages = ["en", "nb"], more: object = {}) {
  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const reactRoot = createRoot(host as unknown as Element);
  const page = (): ReactNode =>
    h(
      StrictMode,
      null,
      h(SignIn<any>, {
        name: "Tasks",
        languages,
        ...more,
        client: (headers) => createClient({ url: "/api", headers }),
        children: (me) =>
          h(Screens, { key: me.key, client: me.client, ask: me.ask, who: me.user.name }),
      }),
    );
  await act(async () => reactRoot.render(page()));
  const buttons = () => host.querySelectorAll("button");
  const named = (b: FakeElement) => b.getAttribute("aria-label") ?? textOf(b);
  const field = (label: string) => {
    const found = host.querySelectorAll("label").find((l) => textOf(l) === label);
    return found && dom.document.getElementById(found.getAttribute("for") ?? "");
  };
  return {
    host,
    text: () => textOf(host),
    button: (label: string) => buttons().find((b) => named(b) === label),
    press: async (label: string) => {
      const button = await until(`no button ${label}`, () =>
        buttons().find((b) => named(b) === label),
      );
      await act(async () => button.click());
    },
    field,
    write: async (label: string, value: string) => {
      const found = await until(`no field ${label}`, () => field(label));
      await act(async () => typeIn(found, value));
    },
    /** Sends the form that is in front. */
    send: () => act(async () => void fire(host.querySelector<FakeElement>("form")!, "submit")),
    says: (text: string) => until(`it does not say "${text}"`, () => textOf(host).includes(text)),
    again: () => act(async () => reactRoot.render(page())),
    screens: () => dom.document.getElementById("screens"),
    async close() {
      await act(async () => reactRoot.unmount());
      dom.document.body.removeChild(host);
    },
  };
}
type Page = Awaited<ReturnType<typeof mount>>;
async function signIn(page: Page, login: string, password = PASSWORD) {
  await page.write("User name", login);
  await page.write("Password", password);
  await page.send();
}

test("nothing of the app is shown or asked for before somebody has signed in", async () => {
  const app = await start();
  const page = await mount();
  await page.says("Forgotten your password?");
  assert.equal(page.screens(), null);
  assert.equal(dom.document.title, "Tasks");
  assert.equal(page.field("User name")!.getAttribute("autocomplete"), "username");
  assert.equal(page.field("Password")!.getAttribute("autocomplete"), "current-password");
  assert.equal(page.field("Password")!.type, "password");

  await signIn(page, app.ada.login, "not the password");
  await page.says("The user name or the password is wrong.");
  // The name is still there, and the password is not.
  assert.equal(page.field("User name")!.value, app.ada.login);
  assert.equal(page.field("Password")!.value, "");
  assert.equal(app.views(), 0);

  await signIn(page, app.ada.login);
  await page.says("Screens of Ada");
  await page.says("seen");
  assert.equal(page.button("Accounts"), undefined, "Ada manages nobody");

  // The screens are not asked for again when what is around them is shown again.
  const before = app.views();
  await page.again();
  await page.again();
  await settle(20);
  assert.equal(app.views(), before);

  await page.press("Sign out");
  await page.says("Forgotten your password?");
  assert.equal(page.screens(), null);
  assert.equal(app.cookies.size, 0);
  await page.close();
  app.close();
});

test("the sign-in is in the language that the user chooses", async () => {
  const app = await start();
  const page = await mount();
  await page.says("Forgotten your password?");
  const select = page.host.querySelector<FakeElement>("select")!;
  await act(async () => typeIn(select, "nb"));
  await page.says("Glemt passordet? Be en administrator om en ny lenke.");
  await page.write("Brukernavn", app.ada.login);
  await page.write("Passord", "feil");
  await page.send();
  await page.says("Brukernavnet eller passordet er feil.");
  assert.equal(page.host.querySelector<FakeElement>("[lang]")?.getAttribute("lang"), "nb");
  await page.close();
  app.close();
});

test("a session that ends takes nothing away from the same user", async () => {
  const app = await start();
  const page = await mount();
  await signIn(page, app.ada.login);
  await page.says("seen");
  const typed = dom.document.getElementById("typed")!;
  await act(async () => typeIn(typed, "half a sentence"));
  app.end();
  await page.press("Ask");
  await page.says("What you have typed is kept");
  // The screens wait, where nobody can see or reach them.
  const around = page.screens()!.parentElement as FakeElement;
  assert.ok(around.hasAttribute("hidden"));
  assert.ok(around.hasAttribute("inert"));
  assert.equal(page.field("User name")!.value, app.ada.login);
  const before = app.views();
  await page.write("Password", PASSWORD);
  await page.send();
  await until("the sign-in is still there", () => !page.text().includes("What you have typed"));
  assert.ok(dom.document.getElementById("typed") === typed, "the same field");
  assert.equal(typed.value, "half a sentence");
  assert.equal((page.screens()!.parentElement as FakeElement).hasAttribute("hidden"), false);
  // They ask again, with the new session.
  await until("the view is not asked for again", () => app.views() > before);
  await page.says("seen");

  // Another user gets nothing of it.
  app.end();
  await page.press("Ask");
  await page.says("What you have typed is kept");
  await signIn(page, app.cy.login);
  await page.says("Screens of Cy");
  assert.equal(page.text().includes("Screens of Ada"), false);
  assert.equal(dom.document.getElementById("typed")!.value, "");
  await page.close();
  app.close();
});

test("when somebody else has signed in in the same browser, the page says so", async () => {
  const app = await start();
  const page = await mount();
  await signIn(page, app.ada.login);
  await page.says("seen");
  const other = await mount();
  await other.says("Ada");
  await other.press("Sign out");
  await signIn(other, app.cy.login);
  await other.says("Screens of Cy");
  await other.close();

  await page.press("Ask");
  await page.says("Cy has signed in in this browser.");
  assert.ok(page.screens()!.parentElement instanceof Object);
  await page.press("Continue as Cy");
  await page.says("Screens of Cy");
  assert.equal(page.text().includes("Screens of Ada"), false);
  await page.close();
  app.close();
});

test("somebody who is signed in can sign in as someone else, or go back", async () => {
  const app = await start();
  const page = await mount();
  await signIn(page, app.ada.login);
  await page.says("seen");
  await page.press("Ask for another");
  await page.says("You are signed in as Ada. Sign in as someone else.");
  assert.equal(page.field("User name")!.value, "");
  await page.press("Cancel");
  await page.says("Screens of Ada");
  assert.equal(page.field("User name"), undefined);
  await page.press("Ask for another");
  await page.says("You are signed in as Ada.");
  await signIn(page, app.cy.login);
  await page.says("Screens of Cy");
  await page.close();
  app.close();
});

test("a link lets a user choose a password, and is taken out of the address", async () => {
  const app = await start();
  const token = await app.t.link(app.ada.id);
  dom.window.location.hash = `#/vard-auth/${token}`;
  // StrictMode starts everything twice, as React does while developing.
  const page = await mount();
  await page.says("Choose a password");
  assert.equal(dom.window.location.hash, "");
  await page.write("New password", "short");
  await page.send();
  const field = page.field("New password")!;
  assert.equal(field.getAttribute("autocomplete"), "new-password");
  const said = () =>
    (field.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => textOf(dom.document.getElementById(id)));
  assert.equal(said().at(-1), "At least 12 characters.");
  assert.equal(app.asked.includes("/auth/set-password"), false);
  await page.write("New password", "aaaaaaaaaaaaaaaa");
  await page.send();
  await page.says("This is too easy to guess.");
  await page.write("New password", "another long password");
  await page.send();
  await page.says("Screens of Ada");

  // A used link that is opened in a page where somebody is signed in.
  await act(async () => dom.go(`#/vard-auth/${token}`));
  assert.equal(dom.window.location.hash, "");
  await page.write("New password", "a third long password");
  await page.send();
  await page.says("This link has been used or is too old. Ask for a new one.");
  // Whoever opens it is told that it may not be theirs: a manager can have made it.
  await page.says("You are signed in as Ada. This link is for one user");
  await page.press("Cancel");
  await until("the screens are not back", () => !page.field("New password"));
  assert.equal((page.screens()!.parentElement as FakeElement).hasAttribute("hidden"), false);
  await page.close();
  app.close();
});

test("a user changes their own password, and stays signed in", async () => {
  const app = await start();
  const page = await mount();
  await signIn(page, app.ada.login);
  await page.press("Change password");
  await page.write("Your password now", "not this one");
  await page.write("New password", "another long password");
  await page.send();
  await page.says("This is not your password.");
  await page.write("Your password now", PASSWORD);
  await page.send();
  await until("the form is still there", () => !page.field("New password"));
  await page.says("seen");
  await page.press("Sign out");
  await signIn(page, app.ada.login, "another long password");
  await page.says("Screens of Ada");
  await page.close();
  app.close();
});

test("a manager invites a user, and closes an account", async () => {
  const app = await start();
  app.t.seed("User", { name: "Bo", email: "bo@example.com" });
  const page = await mount();
  await signIn(page, app.cy.login);
  await page.press("Accounts");
  await page.press("Invite: Bo");
  // The email is suggested as the user name.
  assert.equal(page.field("User name")!.value, "bo@example.com");
  await page.press("Cancel");
  await page.press("Invite: Bo");
  await page.send();
  await page.says("A link for Bo, to choose a password with.");
  const link = () => page.host.querySelector<FakeElement>('[aria-label="The link"]')?.value ?? "";
  // On this machine it leads to where the page is, and not to another port.
  assert.match(link(), /^http:\/\/localhost:5173\/#\/vard-auth\/[\w-]{43}$/);
  await until("no new state", () => page.button("New link: Bo"));
  assert.equal(page.button("Close the account: Cy"), undefined, "not your own");
  await page.press("Close the account: Bo");
  await page.says("Close the account of Bo?");
  await page.press("Close the account");
  await page.says("closed");
  assert.equal(link(), "", "a link that no longer works is not shown");

  // When the session ends here, the sign-in is shown, and then the accounts again.
  app.end();
  await page.press("New link: Bo");
  await page.says("Sign in again");
  await page.write("Password", PASSWORD);
  await page.send();
  await until("the accounts are not back", () => page.button("New link: Bo"));
  await page.press("Back");
  await page.says("Screens of Cy");
  await page.close();
  app.close();
});

test("the button of the browser leads from the accounts to the screen that was there", async () => {
  const app = await start();
  const page = await mount();
  await signIn(page, app.cy.login);
  await page.says("seen");
  await act(async () => dom.go("#/tasks"));
  const waits = () => (page.screens()!.parentElement as FakeElement).hasAttribute("hidden");
  await page.press("Accounts");
  await until("no accounts", () => page.button("New link: Ada"));
  assert.ok(waits());
  await act(async () => dom.back());
  assert.equal(page.button("New link: Ada"), undefined);
  assert.equal(waits(), false);
  assert.equal(dom.window.location.hash, "#/tasks");
  // The button of the page leads to the same place, and leaves no step behind.
  await page.press("Accounts");
  await page.press("Back");
  assert.equal(waits(), false);
  assert.equal(dom.window.location.hash, "#/tasks");
  await act(async () => dom.back());
  assert.equal(dom.window.location.hash, "");
  await page.close();
  app.close();
});

test("the keyboard has a place when the user has signed in again from an error", async () => {
  const app = await start();
  const page = await mount();
  await signIn(page, app.ada.login);
  await page.says("seen");
  // As the error of a form in a dialog: its button is gone when the screens are back.
  const box = dom.document.createElement("dialog");
  const error = dom.document.createElement("div");
  error.setAttribute("role", "alert");
  const button = dom.document.createElement("button");
  page.screens()!.appendChild(box);
  box.appendChild(error);
  error.appendChild(button);
  button.focus();
  const at = (one: unknown) => dom.document.activeElement === one;
  const where = () => `at ${(dom.document.activeElement as FakeElement).tagName}`;
  app.end();
  await page.press("Ask");
  await page.says("What you have typed is kept");
  // Without signing in, the button is still there, and has it.
  await page.press("Cancel");
  assert.ok(at(button), where());
  await page.press("Ask");
  await page.write("Password", PASSWORD);
  await page.send();
  await until("the sign-in is still there", () => !page.text().includes("What you have typed"));
  assert.ok(at(box), where());
  error.removeChild(button);
  assert.ok(at(box), where());
  page.screens()!.removeChild(box);
  await page.close();
  app.close();
});

test("the accounts and the sign-in for development say the role by its label", async () => {
  const app = await start({ developmentSignIn: true });
  const roleNames = { admin: { en: "Manager", nb: "Leder" } };
  const page = await mount(["nb"], { roleNames });
  await page.says("Ada (member)");
  await page.says("Cy (Leder)");
  const choice = page.host.querySelector<FakeElement>("select")!;
  await act(async () => typeIn(choice, app.cy.id));
  await page.press("Kontoer");
  await page.says("cy@example.com · Leder");
  // One without a label is its name, as it is in a list.
  await page.says("ada@example.com · member");
  await page.close();
  app.close();
});

test("with the sign-in for development, one chooses who to be", async () => {
  const app = await start({ developmentSignIn: true });
  const page = await mount();
  await page.says("Screens of Ada");
  const select = () => page.host.querySelector<FakeElement>("select")!;
  assert.deepEqual(select().options.map(textOf), [
    "the one who signs in",
    "Ada (member)",
    "Cy (admin)",
  ]);
  await act(async () => typeIn(select(), app.cy.id));
  await page.says("Screens of Cy");
  await page.says("seen");
  await page.press("Accounts");
  await page.says("ada@example.com");
  await page.close();
  // It is remembered, and the real sign-in can be tried.
  const again = await mount();
  await again.says("Screens of Cy");
  await act(async () => typeIn(again.host.querySelector<FakeElement>("select")!, ""));
  await signIn(again, app.ada.login);
  await again.says("Screens of Ada");
  assert.ok(again.button("Sign out"));
  await again.close();
  app.close();
});
