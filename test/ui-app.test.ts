// A generated app as a whole: the screens of test/fixtures/board, behind its sign-in, over a
// document that is only nodes (see ui-dom.ts), and answered by its own server. What is tested here
// is what only holds when the service, the generator, the server and the components agree.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, type TestContext, test } from "node:test";
import { act } from "react";
import { createServer } from "vite";
import { defineSignIn } from "./fixtures/board/gen/auth.ts";
import { createClient } from "./fixtures/board/gen/client.ts";
import { createTestApp } from "./fixtures/board/gen/testing.ts";
import { type FakeElement, fire, textOf } from "./ui-dom.ts";
import {
  active,
  all,
  buttonOf,
  click,
  describedBy,
  dom,
  fieldOf,
  h,
  mount,
  nameOf,
  one,
  press,
  pressable,
  root,
  settle,
  write,
} from "./ui-kit.ts";

const PASSWORD = "a password for a test";
/** In the time zone of the service, it is the second of January already. */
const NOW = "2027-01-01T11:00:00.000Z";

let App: any;
let SignIn: any;
let stop = async () => {};
before(async () => {
  const vite = await createServer({
    configFile: false,
    root: join(root, "test/fixtures/board"),
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  stop = () => vite.close();
  ({ App } = await vite.ssrLoadModule("/gen/ui/app.tsx"));
  ({ SignIn } = await vite.ssrLoadModule("/gen/ui/sign-in.tsx"));
});
after(() => stop());

/** The app with two users and two sites, and a browser whose requests it answers. */
async function start(ctx: TestContext) {
  const roles = new Map<string, "member" | "admin" | null>([
    ["Ada", "member"],
    ["Cy", "admin"],
  ]);
  const t = createTestApp({
    prefix: "/api",
    log: () => {},
    now: () => NOW,
    authenticate: defineSignIn({
      client: "web",
      managers: ["admin"],
      role: (user) => roles.get(user.name) ?? null,
    }),
  });
  const person = async (name: string, town: string | null) => {
    const email = `${name.toLowerCase()}@example.com`;
    const { id } = t.seed("User", { name, email, town });
    await t.account(id, email, PASSWORD);
    return { id, email };
  };
  const ada = await person("Ada", "Bergen");
  const cy = await person("Cy", null);
  const bug = t.option("label", "bug", "Bug");
  const north = t.seed("Site", { name: "North" }).id;
  t.seed("Site", { name: "South" });
  const job = (title: string, more: object = {}) =>
    t.seed("Job", { site_id: north, title, ...more }).id;
  const jobs = {
    dig: job("Dig", { assignee_id: ada.id, due_on: "2027-01-02", cost: "10.50", tools: ["spade"] }),
    paint: job("Paint", { assignee_id: cy.id, due_on: "2027-01-01", cost: "4.25", label_id: bug }),
    sweep: job("Sweep", { assignee_id: ada.id, due_on: "2027-01-03", status: "done" }),
  };
  const cookies = new Map<string, string>();
  const asked: { path: string; body: any }[] = [];
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (async (path: string, init: RequestInit = {}) => {
    const sent = init.body == null ? undefined : String(init.body);
    asked.push({ path: path.replace("/api/", ""), body: sent ? JSON.parse(sent) : undefined });
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const reply = await t.request({
      method: init.method ?? "GET",
      path,
      headers: {
        host: "localhost:5173",
        origin: "http://localhost:5173",
        ...(cookie ? { cookie } : {}),
        ...Object.fromEntries(new Headers(init.headers)),
      },
      body: sent === undefined ? undefined : Buffer.from(sent),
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
  const bodies = (path: string) => asked.filter((a) => a.path === path).map((a) => a.body);
  const shown: { close(): Promise<void> }[] = [];
  ctx.after(async () => {
    for (const page of shown) await page.close();
    globalThis.fetch = fetchBefore;
    dom.window.location.hash = "";
    t.close();
  });

  /** Opens the app at an address, as web/App.tsx of an app does. */
  const open = async (hash = "", props: object = {}) => {
    dom.window.location.hash = hash && `#${hash}`;
    const page = await mount(
      h(SignIn, {
        client: (headers: any) => createClient({ url: "/api", headers }),
        children: (me: any) =>
          h(App, { key: me.key, client: me.client, onSignIn: me.ask, ...props }),
      }),
    );
    shown.push(page);
    const { host } = page;
    const until = async <T>(what: string, find: () => T | undefined | null | false): Promise<T> => {
      for (let i = 0; i < 300; i++) {
        const found = find();
        if (found) return found;
        await settle(10);
      }
      return assert.fail(`${what}, and the page says: ${textOf(dom.document.body)}`);
    };
    const says = (text: string) =>
      until(`It does not say "${text}"`, () => textOf(dom.document.body).includes(text));
    const gone = (text: string) =>
      until(`It still says "${text}"`, () => !textOf(dom.document.body).includes(text));
    const signIn = async (who: { email: string }) => {
      await says("Forgotten your password?");
      await write(fieldOf(host, "User name"), who.email);
      await write(fieldOf(host, "Password"), PASSWORD);
      await send("Sign in");
    };
    /** Sends the form with this button. */
    const send = async (label: string) => {
      const button = buttonOf(host, label);
      await act(async () => void fire(button.closest("form")!, "submit"));
      await settle();
    };
    const links = () => all(host, "a").filter((a) => a.closest("nav") !== null);
    const menu = () => links().map(textOf);
    const go = async (label: string) => {
      const link = await until(`No "${label}" in the menu`, () =>
        links().find((a) => textOf(a) === label),
      );
      dom.window.location.hash = link.getAttribute("href")!;
      await settle();
    };
    /** The rows of the table with this name, each as its texts. */
    const rows = (index = 0) =>
      all(all(host, "tbody")[index] ?? host, "tr").map((row) => all(row, "td, th").map(textOf));
    const titled = (text: string) =>
      until(`No title "${text}"`, () => all(host, "h1").some((one) => textOf(one) === text));
    return { host, until, says, gone, signIn, send, menu, go, rows, titled };
  };
  return { t, roles, ada, cy, north, jobs, cookies, asked, bodies, open };
}

test("after the sign-in, the menu is what the server says that the user can use", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open();
  await page.says("Forgotten your password?");
  assert.deepEqual(app.bodies("caller"), [], "nobody is signed in, so nothing is asked");
  await page.signIn(app.ada);
  await page.titled("Sites");
  assert.deepEqual(page.menu(), ["Sites", "Mine", "By person", "Summary", "Machines"]);
  await page.says("North");
  assert.ok(!textOf(page.host).includes("New site"), "only an admin adds a site");
  // An address that the user cannot use says so, and nothing of it is asked for.
  dom.window.location.hash = "#/costly";
  await settle(20);
  assert.deepEqual(app.bodies("views/job.costly"), []);
  assert.ok(!all(page.host, "h1").some((one) => textOf(one) === "Costs"));
});

test("somebody else who signs in gets their own menu, and the header is the same", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open();
  await page.signIn(app.cy);
  await page.titled("Sites");
  assert.deepEqual(page.menu(), [
    "Sites",
    "Mine",
    "By person",
    "Summary",
    "Costs",
    "Labels",
    "Machines",
  ]);
  await page.says("New site");
  // Who is signed in is in the header of the screens, and there is no line above them.
  assert.equal(all(page.host, ".vui-who").length, 0);
  await press(page.host, "Account: Cy");
  const items = all(page.host, '[role="menuitem"]').map(textOf);
  assert.deepEqual(items, ["Accounts", "Change password", "Sign out"]);
  await click(all(page.host, '[role="menuitem"]')[2]!);
  await page.says("Forgotten your password?");
  assert.equal(page.menu().length, 0);
  await page.signIn(app.ada);
  await page.titled("Sites");
  assert.ok(!page.menu().includes("Labels"));
});

test("a role that is taken away is seen at the first no of the server", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open();
  await page.signIn(app.cy);
  await page.says("New site");
  await write(fieldOf(page.host, "Name"), "West");
  app.roles.set("Cy", "member");
  await page.send("Add the site");
  await page.says("You can no longer do this.");
  await page.until("the menu is the old one", () => !page.menu().includes("Costs"));
  assert.deepEqual(page.menu(), ["Sites", "Mine", "By person", "Summary", "Machines"]);
  assert.equal(app.t.db.prepare(`SELECT count(*) AS n FROM "Site"`).get()!.n, 2);
});

test("the way to the accounts follows the role, and so does the page of them", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open();
  await page.signIn(app.cy);
  await page.says("New site");
  const ways = async (name: string) => {
    await press(page.host, `Account: ${name}`);
    const found = all(page.host, '[role="menuitem"]').map(textOf);
    await press(page.host, `Account: ${name}`);
    return found;
  };
  assert.ok((await ways("Cy")).includes("Accounts"));
  await write(fieldOf(page.host, "Name"), "West");
  app.roles.set("Cy", "member");
  await page.send("Add the site");
  await page.says("You can no longer do this.");
  await settle(20);
  assert.deepEqual(await ways("Cy"), ["Change password", "Sign out"]);

  // The role is given back while the page is open: the next answer about the user brings it back.
  app.roles.set("Cy", "admin");
  dom.window.location.hash = `#/site?site_id=${app.north}`;
  await page.says("Stay");
  await press(dom.document.body, "Leave");
  await page.says("Paint");
  await page.until("the menu is the old one", () => page.menu().includes("Costs"));
  await settle(20);
  assert.ok((await ways("Cy")).includes("Accounts"));

  // The page of the accounts hears the no of the server itself.
  await press(page.host, "Account: Cy");
  await click(all(page.host, '[role="menuitem"]')[0]!);
  await page.says("ada@example.com");
  app.roles.set("Cy", "member");
  await write(fieldOf(page.host, "Search"), "ada");
  await page.says("You cannot");
  await settle(20);
  await press(page.host, "Back");
  assert.deepEqual(await ways("Cy"), ["Change password", "Sign out"]);
});

test("buttons of a row follow the row, for a member and for an admin", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open(`/site?site_id=${app.north}`);
  await page.signIn(app.ada);
  await page.says("Paint");
  const buttons = () => pressable(page.host).filter((name) => /^(Finish|Delete)/.test(name));
  // Ada does Dig and Sweep, and Sweep is done. Paint is not hers.
  await page.until("there is a button too many", () => buttons().length === 1);
  assert.match(buttons()[0]!, /Dig/);
  // What a job costs is only told to the one who does it.
  const text = page.rows().map((row) => row.join("|"));
  assert.match(text.find((row) => row.includes("Dig"))!, /10\.50/);
  assert.doesNotMatch(text.find((row) => row.includes("Paint"))!, /4\.25/);
  await press(page.host, buttons()[0]!);
  await page.until("the job can still be finished", () => buttons().length === 0);
  assert.equal(
    app.t.db.prepare(`SELECT "status" FROM "Job" WHERE "id" = ?`).get(app.jobs.dig)!.status,
    "done",
  );
});

test("an error of the service is said in the words of the interface", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open(`/site?site_id=${app.north}`);
  await page.signIn(app.ada);
  const finish = await page.until("there is no button", () =>
    all(page.host, "button").find((b) => nameOf(b).startsWith("Finish")),
  );
  // Another user did it meanwhile.
  app.t.db.prepare(`UPDATE "Job" SET "status" = 'done' WHERE "id" = ?`).run(app.jobs.dig);
  await click(finish);
  await page.says("It has this status already.");
});

test("totals are in a list, in a table of related rows and in a detail", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open("/summary");
  await page.signIn(app.cy);
  await page.says("All of it");
  await page.until("no totals", () => page.rows().length === 2);
  assert.deepEqual(page.rows(), [
    // In the order the values of the enum have in the service.
    ["Open", "2", "14.75"],
    ["Done", "1", "0.00"],
  ]);
  const detail = one(page.host, "dl");
  assert.match(textOf(detail), /Jobs3.*14\.75/);

  await page.go("Sites");
  await page.says("All sites");
  await page.until("no number of jobs", () => page.rows()[0]?.[1] === "3");
  assert.equal(page.rows()[1]![1], "0");

  dom.window.location.hash = `#/site?site_id=${app.north}`;
  await page.says("Jobs here");
  await press(page.host, "About");
  await page.says("About the site");
  await page.says("Jobs by status");
  await page.until("no related rows", () =>
    page.rows(1).some((row) => row.join() === "Open,2,14.75"),
  );
});

test("a sum of what the user may not read is not shown, and is not zero", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open("/summary");
  await page.signIn(app.ada);
  await page.until("no totals", () => page.rows().length === 2);
  const open = page.rows().find((row) => row[0] === "Open")!;
  assert.equal(open[1], "2");
  assert.doesNotMatch(open[2]!, /\d/);
});

test("a filter says its help, and the texts of a stored list are shown", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open(`/site?site_id=${app.north}`);
  await page.signIn(app.ada);
  await page.says("spade");
  assert.deepEqual(describedBy(fieldOf(page.host, "Show")), ["Leave it empty to see all."]);
});

test("a list waits for what the user must choose, and a label has up to three fields", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open("/by_person");
  await page.signIn(app.ada);
  await page.titled("By person");
  await page.says("Choose Person to see the list.");
  assert.deepEqual(app.bodies("views/job.due"), []);
  const field = fieldOf(page.host, "Person");
  await page.until("no choices", () => all(field, "option").length > 1);
  const options = all(field, "option").map(textOf);
  assert.ok(options.includes("Ada · ada@example.com · Bergen"), options.join("; "));
  assert.ok(options.includes("Cy · cy@example.com"), options.join("; "));
  await write(field, app.cy.id);
  await page.says("Paint");
  assert.deepEqual(app.bodies("views/job.due").at(-1).params, { assignee_id: app.cy.id });
});

test("who is signed in and the day of the service come from the server", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open("/mine");
  await page.signIn(app.ada);
  await page.says("Dig");
  // Sweep is due the day after. In UTC it is still the first of January.
  assert.deepEqual(
    page.rows().map((row) => row[0]),
    ["Dig"],
  );
  assert.deepEqual(app.bodies("views/job.due").at(-1).params, {
    assignee_id: app.ada.id,
    due_by: "2027-01-02",
  });

  dom.window.location.hash = `#/site?site_id=${app.north}`;
  await page.says("New job");
  await write(fieldOf(page.host, "Title"), "Measure");
  await page.send("Add the job");
  await page.says("Measure");
  const sent = app.bodies("commands/job.create").at(-1);
  assert.equal(sent.due_on, "2027-01-09", "seven days after the day of the service");
  assert.equal(sent.assignee_id, app.ada.id);
});

test("an admin makes, changes, orders and archives the options of a choice set", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open("/labels");
  await page.signIn(app.cy);
  await page.titled("Labels");
  await page.says("Idea");
  const stored = () =>
    app.t.db
      .prepare(
        `SELECT "key", "label", "color", "active" FROM "_vard_options" ORDER BY "sort_order", "key"`,
      )
      .all()
      .map((row) => ({ ...row }));
  const dialog = () => one(page.host, "dialog");
  const closed = () =>
    page.until("the dialog is open", () => page.host.querySelector("dialog") === null);
  const order = () => stored().map((row) => row.label);

  await press(page.host, "New option");
  await write(fieldOf(dialog(), "Label"), "Big question");
  // The key is suggested from the label.
  assert.equal(fieldOf(dialog(), "Key").value, "big_question");
  await page.send("Add");
  await closed();
  assert.deepEqual(stored().at(-1), {
    key: "big_question",
    label: "Big question",
    color: null,
    active: 1,
  });

  // A label can be changed, and the key it is known by cannot. The colour is one of its own here.
  await press(page.host, "Edit: Big question");
  await write(fieldOf(dialog(), "Label"), "Question");
  await write(one(dialog(), ".vui-own-color").querySelector<FakeElement>("input")!, "#123abc");
  await page.send("Save");
  await closed();
  await page.until("it is not renamed", () => order().includes("Question"));
  assert.deepEqual(stored().at(-1), {
    key: "big_question",
    label: "Question",
    color: "#123abc",
    active: 1,
  });

  await press(page.host, "Move up: Question");
  await page.until("it is not moved", () => order()[1] === "Question");
  assert.deepEqual(order(), ["Bug", "Question", "Idea"]);

  await press(page.host, "Archive: Bug");
  await page.until("it is not archived", () => stored()[0]!.active === 0);
  await page.until("no way back", () => pressable(page.host).includes("Bring back: Bug"));
  // The archived one is not offered any more, and is still shown where it is used.
  dom.window.location.hash = `#/site?site_id=${app.north}`;
  await page.says("New job");
  const label = fieldOf(page.host, "Label");
  await page.until("no choices", () => textOf(label).includes("Question"));
  assert.ok(!textOf(label).includes("Bug"));
  await page.until("the label is gone", () =>
    page.rows().some((row) => row.join().includes("Paint") && row.join().includes("Bug")),
  );
  dom.window.location.hash = "#/labels";
  await page.titled("Labels");
  await page.until("no way back", () => pressable(page.host).includes("Bring back: Bug"));
  await press(page.host, "Bring back: Bug");
  await page.until("it is still archived", () => stored()[0]!.active === 1);
});

test("a key that somebody else has taken is said at the key", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open("/labels");
  await page.signIn(app.cy);
  await page.says("Idea");
  await press(page.host, "New option");
  // Another admin is faster.
  app.t.option("label", "question", "Question");
  await write(fieldOf(page.host, "Label"), "Question");
  await page.send("Add");
  const key = fieldOf(page.host, "Key");
  await page.until("it is not said", () => key.getAttribute("aria-invalid") === "true");
  assert.ok(
    describedBy(key).some((text) => /taken|in use/i.test(text)),
    describedBy(key).join(),
  );
});

test("a name that is taken is said at its field", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open();
  await page.signIn(app.cy);
  await page.says("New site");
  const name = fieldOf(page.host, "Name");
  await write(name, "North");
  await page.send("Add the site");
  await page.until("it is not said", () => name.getAttribute("aria-invalid") === "true");
  assert.ok(
    describedBy(name).some((text) => /taken|in use/i.test(text)),
    describedBy(name).join(),
  );
});

test("fields, views, commands and values can have the names that every object has", async (ctx) => {
  const app = await start(ctx);
  app.t.seed("Machine", { name: "Press", constructor: "Acme", part: "constructor" });
  app.t.seed("Machine", { name: "Lathe", part: "valueOf" });
  const page = await app.open("/constructor");
  await page.signIn(app.ada);
  await page.titled("Machines");
  await page.says("Acme");
  const rows = page.rows().map((row) => row.join("|"));
  assert.ok(rows.includes("Press|Acme|The maker"), rows.join("; "));
  assert.ok(rows.some((row) => row.startsWith("Lathe|") && row.endsWith("|The worth")));
  assert.ok(!textOf(page.host).includes("native code"));

  await write(fieldOf(page.host, "Made by"), "Nobody");
  await page.until("the filter does nothing", () => !textOf(page.host).includes("Press"));
  await write(fieldOf(page.host, "Made by"), "");
  await page.says("Press");

  await write(fieldOf(page.host, "New machine"), "Saw");
  await page.send("Add the machine");
  // What is missing is said at the field, and nothing that was not written is sent.
  assert.deepEqual(app.bodies("commands/toString"), []);
  await write(fieldOf(page.host, "Its part"), "valueOf");
  await write(fieldOf(page.host, "Its maker"), "Bolt");
  await page.send("Add the machine");
  await page.says("Saw");
  assert.deepEqual(app.bodies("commands/toString"), [
    { name: "Saw", constructor: "Bolt", part: "valueOf" },
  ]);
});

test("the name of the interface is in the language of the user, also before the sign-in", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open();
  await page.says("Forgotten your password?");
  assert.equal(dom.document.title, "Board");
  await write(one(page.host, "select"), "nb");
  await page.titled("Tavle");
  assert.equal(dom.document.title, "Tavle");
  await write(fieldOf(page.host, "Brukernavn"), app.ada.email);
  await write(fieldOf(page.host, "Passord"), PASSWORD);
  await page.send("Logg inn");
  await page.titled("Steder");
  assert.equal(textOf(one(page.host, ".vui-name")), "Tavle");
  assert.equal(dom.document.title, "Steder · Tavle");
  assert.ok(page.menu().includes("Etter person"));
});

test("a session that ends while the user writes takes nothing from them", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open(`/site?site_id=${app.north}`);
  await page.signIn(app.ada);
  await page.says("Paint");
  const title = fieldOf(page.host, "Title");
  await write(title, "Half a title");
  app.t.db.exec(`DELETE FROM "_vard_auth_sessions"`);
  await page.send("Add the job");
  await page.says("You must sign in.");
  await press(page.host, "Sign in");
  await page.says("What you have typed is kept");
  const before = app.bodies("caller").length;
  await write(fieldOf(page.host, "Password"), PASSWORD);
  await page.send("Sign in");
  await page.gone("What you have typed is kept");
  assert.ok(fieldOf(page.host, "Title") === title, "it is the same field");
  assert.equal(title.value, "Half a title");
  assert.ok(textOf(page.host).includes("Paint"));
  await page.until(
    "the rights are not asked for again",
    () => app.bodies("caller").length > before,
  );
  await page.send("Add the job");
  await page.until("it is not added", () =>
    app.t.db.prepare(`SELECT 1 AS n FROM "Job" WHERE "title" = 'Half a title'`).get(),
  );
});

test("a password is changed from the header, over the screens", async (ctx) => {
  const app = await start(ctx);
  const page = await app.open(`/site?site_id=${app.north}`);
  await page.signIn(app.ada);
  await page.says("Paint");
  await write(fieldOf(page.host, "Title"), "Still here");
  await press(page.host, "Account: Ada");
  await click(all(page.host, '[role="menuitem"]').find((i) => textOf(i) === "Change password")!);
  const dialog = one(page.host, "dialog");
  assert.ok(textOf(dialog).includes("Change password"));
  assert.ok(dialog.contains(active()));
  await write(fieldOf(dialog, "Your password now"), PASSWORD);
  await write(fieldOf(dialog, "New password"), "another password for a test");
  await page.send("Save");
  await page.says("Your password is changed.");
  await page.until("the dialog is open", () => page.host.querySelector("dialog") === null);
  assert.equal(fieldOf(page.host, "Title").value, "Still here");
});

test("who the page is for, without a session, is nobody to the server", async (ctx) => {
  const app = await start(ctx);
  const reply = await app.t.request({
    method: "POST",
    path: "/api/caller",
    headers: { "content-type": "application/json", "vard-user": app.cy.id },
    body: Buffer.from("{}"),
  });
  assert.equal(reply.status, 401);
});
