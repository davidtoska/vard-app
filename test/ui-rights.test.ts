// What the caller can use: the components follow the answer of the service, and have no rule of
// their own.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { act } from "react";
import type { Interface, ScreenDef } from "../ui-react/context.tsx";
import {
  type CallerAnswer,
  type Check,
  checkKey,
  dayIn,
  openScreens,
  type ServiceMeta,
  splitChecks,
  type Uses,
} from "../ui-react/core.ts";
import { Rights } from "../ui-react/rights.ts";
import { textOf } from "./ui-dom.ts";
import {
  active,
  alerts,
  all,
  appOf,
  buttonOf,
  dom,
  fieldOf,
  h,
  key,
  later,
  lib,
  NOW,
  one,
  page,
  press,
  pressable,
  problem,
  same,
  serviceOf,
  settle,
  showIn,
  submit,
  write,
} from "./ui-kit.ts";

const uuid = { type: "uuid" };
const title = { type: "string" };
const meta: ServiceMeta = {
  service: { time_zone: "Europe/Oslo" },
  types: {},
  views: {
    "task.list": {
      entity: "Task",
      params: {
        owner_id: { type: "uuid", optional: true },
        team_id: uuid,
      },
      fields: { id: uuid, title, version: { type: "int" } },
    },
    "user.list": { entity: "User", params: {}, fields: { id: uuid, name: title } },
  },
  commands: {
    "task.create": {
      input: {
        title,
        owner_id: { type: "uuid", optional: true, nullable: true },
        team_id: { type: "uuid", optional: true, default: "t0" },
        boss_id: uuid,
      },
    },
    "task.close": { input: { task_id: uuid, expected_version: { type: "int" } } },
    "task.move": { input: { task_id: uuid } },
    "task.drop": { input: { task_id: uuid } },
    "task.rename": { input: { task_id: uuid, title } },
  },
};
const ui: Interface = {
  name: { en: "Tasks", nb: "Oppgaver" },
  languages: ["en", "nb"],
  start: "home",
  navigation: [
    { screen: "home", label: "Home" },
    { screen: "tasks", label: "Tasks" },
    { screen: "admin", label: "Admin" },
  ],
};
const show = showIn(meta, ui);
const app = appOf(meta, ui);
const commands = Object.keys(meta.commands);
const everything = { views: Object.keys(meta.views), commands, choice_sets: ["label"] };
const go = (hash: string) =>
  act(async () => {
    window.location.hash = hash;
  });
afterEach(() => {
  window.location.hash = "";
});

// --- What is worked out without React ------------------------------------------------------------

test("the screens that can be used start from none, and a ring of links is closed", () => {
  const caller = {
    actor: { id: null },
    views: ["a.list"],
    commands: ["b.do"],
    choice_sets: ["label"],
  };
  const screens: Record<string, { uses?: Uses }> = {
    view: { uses: { views: ["x.list", "a.list"] } },
    command: { uses: { views: ["x.list"], commands: ["b.do"] } },
    set: { uses: { choice_sets: ["label"] } },
    closed: { uses: { views: ["x.list"], links: ["view"] } },
    texts: { uses: {} },
    unknown: {},
    // A way through several screens, and two that only lead to each other.
    third: { uses: { links: ["second"] } },
    second: { uses: { links: ["first"] } },
    first: { uses: { links: ["closed", "view"] } },
    one: { uses: { links: ["two"] } },
    two: { uses: { links: ["one", "closed"] } },
  };
  assert.deepEqual([...openScreens(screens, caller)].sort(), [
    "command",
    "first",
    "second",
    "set",
    "texts",
    "third",
    "unknown",
    "view",
  ]);
});

test("the checks are sent once each, with at most 1000 in a request", () => {
  const checks = Array.from({ length: 2001 }, (_, n) => ({ command: "a", input: { n } }));
  assert.deepEqual(
    splitChecks(checks).map((part) => part.length),
    [1000, 1000, 1],
  );
  const twice: Check[] = [
    { command: "a", input: { x: 1, y: 2 } },
    { command: "a", input: { y: 2, x: 1 } },
    { command: "a", input: { x: 1 } },
  ];
  assert.deepEqual(splitChecks(twice, 1).length, 2);
  assert.equal(checkKey(twice[0]!), checkKey(twice[1]!));
  assert.deepEqual(splitChecks([]), []);
});

test("the day is the one in the time zone of the service", () => {
  const late = Date.parse("2026-12-31T23:30:00Z");
  assert.equal(dayIn(late, "Europe/Oslo"), "2027-01-01");
  assert.equal(dayIn(late, "America/New_York"), "2026-12-31");
  assert.equal(dayIn(late, undefined), null);
  assert.equal(dayIn(late, "Nowhere/None"), null);
  assert.equal(dayIn(Number.NaN, "Europe/Oslo"), null);
});

const answerOf = (more: Partial<CallerAnswer> = {}): CallerAnswer => ({
  actor: { id: "u1" },
  now: NOW,
  ...everything,
  checks: [],
  ...more,
});

test("an old answer never wins over a new one, and one that does not fit is a failure", async () => {
  const asked: { checks?: Check[]; answer: ReturnType<typeof later> }[] = [];
  const rights = new Rights((checks) => {
    const answer = later();
    asked.push({ checks, answer });
    return answer.promise;
  });
  const check = { command: "task.move", input: { task_id: "t1" } };
  rights.use([check], "list");
  rights.start();
  assert.equal(rights.check(check), "waiting");
  await null;
  assert.deepEqual(asked[0]!.checks, [check]);
  rights.again();
  await null;
  assert.equal(asked.length, 2);
  asked[1]!.answer.resolve(answerOf({ checks: [false] }));
  await settle();
  assert.equal(rights.check(check), "no");
  asked[0]!.answer.resolve(answerOf({ checks: [true], commands: [] }));
  await settle();
  assert.equal(rights.check(check), "no");
  assert.equal(rights.has("commands", "task.move"), "yes");

  // One answer too few: nobody knows which check it is about.
  rights.again();
  await null;
  asked[2]!.answer.resolve(answerOf({ checks: [] }));
  await settle();
  assert.equal(rights.check(check), "failed");
  assert.ok(rights.failureIn("list"));
  assert.equal(rights.failureIn("another"), null);
  // The lists that were answered before still hold.
  assert.equal(rights.has("views", "task.list"), "yes");
});

test("when one request of several fails, only its own checks do", async () => {
  const rights = new Rights(async (checks = []) => {
    if (checks.length < 1000) throw new TypeError("fetch failed");
    return answerOf({ checks: checks.map(() => true) });
  });
  const checks = Array.from({ length: 1001 }, (_, n) => ({
    command: "task.move",
    input: { task_id: `t${n}` },
  }));
  rights.use(checks, "list");
  rights.start();
  await settle();
  assert.equal(rights.check(checks[0]!), "yes");
  assert.equal(rights.check(checks[1000]!), "failed");
});

// --- The whole interface -------------------------------------------------------------------------

const screenOf = (name: string, uses?: Uses, more: object = {}): ScreenDef => ({
  component: () => h(lib.Screen, { title: name }, h(lib.Text, { text: `This is ${name}.` })),
  params: {},
  uses,
  ...more,
});
const screens = {
  home: screenOf("home", { views: ["home.get"] }),
  tasks: screenOf("tasks", { views: ["task.list"] }),
  admin: screenOf("admin", { choice_sets: ["label"] }),
};
const heading = (host: any) => textOf(host.querySelector("h1"));

test("nothing is shown before the answer, and then only what it opens", async () => {
  const answer = later();
  const api = serviceOf({ caller: () => answer.promise });
  const { host, close } = await app(screens, api.client);
  assert.deepEqual(api.calls.caller, [undefined]);
  assert.equal(heading(host), "");
  assert.deepEqual(all(one(host, "nav"), "a").map(textOf), []);
  assert.equal(textOf(one(host, '[role="status"]')), "Loading…");
  await act(async () => answer.resolve({ views: ["task.list"] }));
  await settle();
  // `start` cannot be used: the first one in the menu that can takes its place, also in the bar.
  assert.equal(heading(host), "tasks");
  assert.deepEqual(all(one(host, "nav"), "a").map(textOf), ["Tasks"]);
  assert.equal(one(host, ".vui-name").getAttribute("href"), "#/tasks");
  assert.equal(textOf(one(host, ".vui-name")), "Tasks");

  // The address of a closed screen says so, and leads on.
  await go("#/admin");
  assert.equal(heading(host), "");
  assert.match(textOf(one(host, "main")), /You cannot use this page\./);
  assert.equal(buttonOf(one(host, "main"), "Go to the start").getAttribute("href"), "#/tasks");
  await close();
});

test("an answer that fails is said with a way to try again, and nothing is open meanwhile", async () => {
  let fails = true;
  const api = serviceOf({
    known: everything,
    caller: () => {
      if (fails) throw new TypeError("fetch failed");
      return {};
    },
  });
  const { host, close } = await app(screens, api.client);
  assert.equal(heading(host), "");
  assert.deepEqual(alerts(host), [
    "What you can do here could not be read. The service did not answer.Try again",
  ]);
  assert.deepEqual(all(one(host, "nav"), "a"), []);
  fails = false;
  await press(host, "Try again");
  await settle();
  assert.equal(heading(host), "tasks");
  await close();
});

test("the title of the window is never that of the screen before", async () => {
  const caller = later();
  const only = { views: ["task.list"] };
  const first = serviceOf({ known: only, view: () => page(rowsOf("1")) });
  const none = serviceOf({ known: { actor: { id: "u2" } }, caller: () => caller.promise });
  const titled = (name: string) => ({
    component: () => h(lib.Screen, { title: name }, "Inside"),
    params: {},
  });
  const open = { ...titled("Who comes"), uses: { views: ["task.list"] } };
  const shut = { ...titled("People"), uses: { commands: ["task.create"] } };
  const { host, close, as } = await app({ home: open, tasks: shut, admin: shut }, first.client);
  assert.equal(document.title, "Who comes · Tasks");
  await go("#/tasks");
  assert.match(textOf(one(host, "main")), /You cannot use this page\./);
  assert.equal(document.title, "You cannot use this page · Tasks");
  await go("#/home");
  assert.equal(document.title, "Who comes · Tasks");
  // Another user signs in. Until it is known what they can use, no screen is named.
  await as(none.client);
  assert.equal(document.title, "Tasks");
  await act(async () => caller.resolve({}));
  await settle();
  assert.match(textOf(one(host, "main")), /There is nothing here that you can use\./);
  assert.equal(document.title, "There is nothing here that you can use · Tasks");
  await close();
});

test("a caller who can use nothing is told so, and can sign in as someone else", async () => {
  const api = serviceOf({ known: { actor: { id: null } } });
  let asked = 0;
  const { host, close } = await app(screens, api.client, { onSignIn: () => asked++ });
  assert.match(textOf(one(host, "main")), /There is nothing here that you can use\./);
  await press(one(host, "main"), "Sign in");
  assert.equal(asked, 1);
  await close();

  // Somebody who is signed in already wants to be another one, and not the same once more.
  const known = serviceOf({ known: { actor: { id: "u1" } } });
  const as: unknown[][] = [];
  const guest = await app(screens, known.client, { onSignIn: (...why: unknown[]) => as.push(why) });
  await press(one(guest.host, "main"), "Sign in");
  assert.deepEqual(as, [[true]]);
  await guest.close();
});

test("another user gets their own answer, and sees nothing of the one before", async () => {
  const rows = later();
  const first = serviceOf({
    known: everything,
    view: () => page([{ id: "t1", title: "Secret" }]),
  });
  const second = serviceOf({ known: { views: ["task.list"] }, view: () => rows.promise });
  const list = h(
    lib.Screen,
    { title: "Tasks" },
    h(lib.List, {
      view: "task.list",
      columns: [{ field: "title" }],
      rowActions: (row: object) =>
        h(lib.Action, {
          command: "task.move",
          label: "Move",
          values: { task_id: lib.at(row, "id") },
        }),
    }),
  );
  const { host, close, as } = await app(
    { home: { component: () => list, params: {}, uses: { views: ["task.list"] } } },
    first.client,
  );
  assert.match(textOf(host), /Secret/);
  assert.ok(pressable(host).includes("Move: Secret"));
  await as(second.client);
  assert.equal(textOf(host).includes("Secret"), false);
  await act(async () => rows.resolve(page([{ id: "t2", title: "Open" }])));
  await settle();
  assert.match(textOf(host), /Open/);
  assert.equal(
    pressable(host).some((name) => name.startsWith("Move")),
    false,
  );
  await close();
});

test("a client without `caller` shows everything, as before", async () => {
  const api = serviceOf({});
  const { host, close } = await app(screens, api.client);
  assert.equal(heading(host), "home");
  assert.deepEqual(all(one(host, "nav"), "a").map(textOf), ["Home", "Tasks", "Admin"]);
  await close();
});

test("the interface is called what its name is in the language of the user", async () => {
  const api = serviceOf({});
  const { host, close } = await app(screens, api.client, { language: "nb" });
  assert.equal(textOf(one(host, ".vui-name")), "Oppgaver");
  assert.equal(document.title, "home · Oppgaver");
  await close();
});

// --- The rows ------------------------------------------------------------------------------------

const rowsOf = (...ids: string[]) => ids.map((id) => ({ id, title: `Task ${id}`, version: 1 }));
const closing = (row: object, more: object = {}) =>
  h(lib.Action, {
    command: "task.close",
    label: "Close",
    values: { task_id: lib.at(row, "id"), expected_version: lib.at(row, "version") },
    ...more,
  });
const listWith = (rowActions: (row: object) => unknown, more: object = {}) =>
  h(lib.List, { view: "task.list", columns: [{ field: "title" }], rowActions, ...more });

test("the checks of the rows go in one request, and each button follows its own answer", async () => {
  const answer = later();
  const api = serviceOf({
    known: everything,
    view: () => page(rowsOf("t1", "t2")),
    caller: (checks) => (checks.length ? answer.promise : {}),
  });
  const { host, close } = await show(
    listWith((row) => closing(row)),
    api.client,
  );
  const asked = api.calls.caller.filter((checks) => checks);
  assert.deepEqual(asked, [
    [
      { command: "task.close", input: { task_id: "t1", expected_version: 1 } },
      { command: "task.close", input: { task_id: "t2", expected_version: 1 } },
    ],
  ]);
  // The rows are there. What can be done with them is not, until the answer is.
  assert.match(textOf(host), /Task t1/);
  assert.deepEqual(pressable(host), []);
  await act(async () => answer.resolve({ checks: [false, true] }));
  await settle();
  assert.deepEqual(pressable(host), ["Close: Task t2"]);
  await close();
});

test("checks that cannot be read are said once above the rows, and not at each of them", async () => {
  let fails = true;
  const api = serviceOf({
    known: everything,
    view: () => page(rowsOf("t1", "t2")),
    caller: (checks) => {
      if (checks.length && fails) throw new TypeError("fetch failed");
      return {};
    },
  });
  const { host, close } = await show(
    listWith((row) => closing(row)),
    api.client,
  );
  assert.equal(alerts(host).length, 1);
  assert.deepEqual(pressable(host), ["Try again"]);
  fails = false;
  await press(host, "Try again");
  await settle();
  assert.deepEqual(pressable(host), ["Close: Task t1", "Close: Task t2"]);
  await close();
});

test("the checks are asked again when the rows are, and after every answer to a command", async () => {
  let moved = false;
  const api = serviceOf({
    known: everything,
    view: () => page(rowsOf("t1")),
    command: (name) => {
      if (name === "task.close") throw problem("TaskLocked", "The task is locked.");
      moved = true;
      return { data: {}, invalidates: ["task.list"] };
    },
    caller: (checks) => ({
      checks: checks.map((check) => !moved || check.command !== "task.move"),
    }),
  });
  const moving = (row: object) =>
    h(lib.Action, {
      command: "task.move",
      label: "Move",
      values: { task_id: lib.at(row, "id") },
    });
  const { host, close } = await show(
    h(
      "main",
      { className: "vui-main", tabIndex: -1 },
      listWith((row) => [moving(row), closing(row)]),
    ),
    api.client,
  );
  const count = () => api.calls.caller.filter((checks) => checks).length;
  const before = count();
  await press(host, "Close: Task t1");
  await settle();
  assert.ok(count() > before, "a command that is refused is an answer too");
  assert.match(alerts(host).join(), /The task is locked\./);

  await press(host, "Move: Task t1");
  await settle();
  // The command cannot be run once more: its button is gone, and the keyboard is at the row.
  assert.deepEqual(pressable(host), ["Close: Task t1"]);
  same(active(), all(one(host, "tbody"), "tr")[0]);
  await close();
});

test("the third action that can be used is in the menu, and one that cannot takes no room", async () => {
  const api = serviceOf({
    known: everything,
    view: () => page(rowsOf("t1")),
    caller: (checks) => ({ checks: checks.map((check) => check.command !== "task.close") }),
  });
  const act = (command: string, label: string) => (row: object) =>
    h(lib.Action, { key: command, command, label, values: { task_id: lib.at(row, "id") } });
  const { host, close } = await show(
    listWith((row) => [
      closing(row, { key: "close" }),
      act("task.move", "Move")(row),
      act("task.drop", "Drop")(row),
      h(lib.Form, {
        key: "rename",
        command: "task.rename",
        title: "Rename",
        fields: [{ input: "title" }],
        values: { task_id: lib.at(row, "id") },
      }),
    ]),
    api.client,
  );
  assert.deepEqual(pressable(host), ["Move: Task t1", "Drop: Task t1", "More actions: Task t1"]);
  await press(host, "More actions: Task t1");
  assert.deepEqual(all(host, '[role="menuitem"]').map(textOf), ["Rename"]);
  await close();
});

test("a value that is missing is never asked about: the button says why it cannot be used", async () => {
  const api = serviceOf({ known: everything, view: () => page([{ id: "t1", title: "One" }]) });
  const { host, close } = await show(
    listWith((row) => closing(row)),
    api.client,
  );
  assert.deepEqual(
    api.calls.caller.filter((checks) => checks),
    [],
  );
  assert.equal(buttonOf(host, "Close: One").disabled, true);
  await close();
});

test("the error of an action is gone when something else has been done with the same thing", async () => {
  // Somebody else has closed t1. After that it can be moved, and no longer closed.
  const rows = [
    { id: "t1", title: "One", version: 1 },
    { id: "t2", title: "Two", version: 1 },
  ];
  const conflict = new Set<string>();
  const start = () => {
    conflict.clear();
    return serviceOf({
      view: () => page(rows),
      caller: (checks) => ({
        ...everything,
        checks: checks.map(
          ({ command, input }) => command !== "task.close" || !conflict.has(String(input?.task_id)),
        ),
      }),
      command: (name, input) => {
        if (name !== "task.close") return undefined;
        conflict.add(input.task_id);
        throw problem("VersionConflict", "Changed.");
      },
    });
  };
  const ways = (row: any) => [closing(row, { key: "close" }), move(row)];
  const move = (row: any) =>
    h(lib.Action, { key: "m", command: "task.move", label: "Move", values: { task_id: row.id } });

  const list = await show(listWith(ways), start().client);
  await press(list.host, "Close: One");
  await settle();
  await press(list.host, "Close: Two");
  await settle();
  assert.ok(!pressable(list.host).includes("Close: One"));
  assert.equal(alerts(list.host).length, 2);
  // What is done with one row says nothing about another.
  await press(list.host, "Move: One");
  await settle();
  const [first, second] = all(list.host, ".vui-row-actions");
  assert.deepEqual(alerts(first!), []);
  assert.equal(alerts(second!).length, 1);
  await list.close();

  const fields = [{ field: "title" }];
  const detail = h(lib.Detail, {
    view: "task.list",
    params: { team_id: "t" },
    fields,
    actions: ways,
  });
  // On a screen of its own, an action is not in a row, and the error is old when it is not offered.
  const component = () => h(lib.Screen, { title: "Task" }, ...ways(rows[0]));
  for (const open of [
    () => show(detail, start().client),
    () => app({ home: { component, params: {} } }, start().client),
  ]) {
    const { host, close } = await open();
    await press(host, "Close");
    await settle();
    assert.equal(alerts(host).length, 1);
    await press(host, "Move");
    await settle();
    assert.deepEqual(alerts(host), []);
    assert.match(textOf(host), /Done: Move/);
    await close();
  }
});

test("Forbidden asks again what the caller can use, and the error stays", async () => {
  let allowed = true;
  const api = serviceOf({
    caller: () => ({ ...everything, commands: allowed ? commands : [] }),
    command: () => {
      allowed = false;
      throw problem("Forbidden", "No.");
    },
  });
  const { host, close } = await show(
    h(lib.Action, { command: "task.drop", label: "Drop" }),
    api.client,
  );
  assert.deepEqual(pressable(host), ["Drop"]);
  await press(host, "Drop");
  await settle();
  assert.deepEqual(pressable(host), []);
  assert.equal(alerts(host).length, 1);
  // A view that is refused asks too, and does not go on asking.
  const closed = serviceOf({
    known: everything,
    view: () => {
      throw problem("Forbidden", "No.");
    },
  });
  const list = await show(
    h(lib.List, { view: "task.list", columns: [{ field: "title" }] }),
    closed.client,
  );
  await settle(5);
  assert.equal(closed.calls.caller.length, 2);
  assert.equal(closed.calls.view.length, 1);
  await list.close();
  await close();
});

// --- Forms ---------------------------------------------------------------------------------------

test("what was typed in a form that closes is still there, and cannot be sent", async () => {
  let allowed = true;
  const api = serviceOf({
    caller: () => ({ ...everything, commands: allowed ? commands : [] }),
    command: () => {
      allowed = false;
      throw problem("Forbidden", "No.");
    },
  });
  const form = h(lib.Form, {
    command: "task.rename",
    title: "Rename",
    fields: [{ input: "title" }],
    values: {},
  });
  const { host, close } = await show(form, api.client);
  await write(fieldOf(host, "Title"), "A new title");
  await submit(host);
  await settle();
  assert.equal(fieldOf(host, "Title").value, "A new title");
  assert.deepEqual(pressable(host), []);
  assert.match(textOf(host), /You can no longer do this\./);
  await submit(host);
  assert.equal(api.calls.command.length, 1);
  await close();

  // One that nobody has used is not there at all.
  const other = await show(form, api.client);
  assert.equal(other.host.querySelector("form"), null);
  await other.close();
});

test("a field or a filter whose rows are closed is hidden when it can be, and never asked for", async () => {
  const api = serviceOf({
    known: { ...everything, views: ["task.list"] },
    view: () => page(rowsOf("t1")),
  });
  const options = { view: "user.list", value: "id", label: "name" };
  const form = h(lib.Form, {
    command: "task.create",
    fields: [
      { input: "title" },
      { input: "owner_id", initial: "u1", options },
      { input: "team_id", initial: lib.at({}, "team_id"), options },
      { input: "boss_id", options },
    ],
  });
  const { host, close } = await show(form, api.client);
  const labels = () => all(host, "label").map(textOf);
  // The one that may be left out is hidden. The one that needs a value says why it has no choices,
  // and so does one whose default would take the place of something nobody can see.
  assert.deepEqual(labels(), ["Title", "Team id", "Boss id"]);
  assert.deepEqual(alerts(host), [
    "You cannot see what there is to choose from.",
    "You cannot see what there is to choose from.",
  ]);
  assert.deepEqual(api.asked("user.list"), []);
  await close();

  // What the hidden one starts with is still sent.
  const less = await show(
    h(lib.Form, {
      command: "task.create",
      fields: [{ input: "title" }, { input: "owner_id", initial: "u1", options }],
      values: { boss_id: "u9" },
    }),
    api.client,
  );
  await write(fieldOf(less.host, "Title"), "T");
  await submit(less.host);
  assert.deepEqual(api.calls.command[0]!.input, { boss_id: "u9", title: "T", owner_id: "u1" });
  await less.close();

  const list = await show(
    h(lib.List, {
      view: "task.list",
      columns: [{ field: "title" }],
      filters: [
        { param: "owner_id", initial: "u1", options },
        { param: "team_id", options },
      ],
    }),
    api.client,
  );
  // A param the view needs has no value: the filter is there, and says so.
  assert.deepEqual(all(list.host, "label").map(textOf), ["Team id"]);
  assert.deepEqual(api.asked("task.list"), []);
  await list.close();
  const filtered = await show(
    h(lib.List, {
      view: "task.list",
      columns: [{ field: "title" }],
      params: { team_id: "x" },
      filters: [{ param: "owner_id", initial: "u1", options }],
    }),
    api.client,
  );
  assert.deepEqual(all(filtered.host, "label"), []);
  assert.deepEqual(api.asked("task.list")[0].params, { team_id: "x", owner_id: "u1" });
  await filtered.close();
});

test("a way that leads to a closed screen is not shown, and `after` stays instead", async () => {
  const api = serviceOf({ known: everything, view: () => page(rowsOf("t1")) });
  const Page = () =>
    h(
      lib.Screen,
      { title: "Tasks" },
      h(lib.Link, { label: "Home", to: { screen: "home" } }),
      h(lib.Link, { label: "Admin", to: { screen: "admin" } }),
      h(lib.List, {
        view: "task.list",
        columns: [{ field: "title" }],
        open: () => ({ screen: "home" }),
      }),
      h(lib.Action, { command: "task.drop", label: "Drop", after: () => ({ screen: "home" }) }),
      h(lib.Action, { command: "task.move", label: "Move", after: () => ({ screen: "admin" }) }),
      h(lib.MenuButton, {
        label: "More",
        items: [
          { label: "To home", to: { screen: "home" } },
          "separator",
          { label: "To admin", to: { screen: "admin" } },
        ],
      }),
    );
  const { host, close } = await app(
    { ...screens, tasks: { component: Page, params: {}, uses: { views: ["task.list"] } } },
    api.client,
  );
  const main = one(host, "main");
  assert.deepEqual(pressable(main), ["Admin", "Drop", "Move", "More"]);
  assert.deepEqual(all(one(main, "tbody"), "td").map(textOf), ["Task t1"]);
  await press(main, "Drop");
  await settle();
  assert.equal(heading(host), "Tasks");
  await press(main, "More");
  assert.deepEqual(all(host, '[role="menuitem"]').map(textOf), ["To admin"]);
  assert.equal(host.querySelector("hr"), null);
  await key("Escape");
  await press(main, "Move");
  await settle();
  assert.equal(heading(host), "admin");
  await close();
});

// --- Groups and tabs -----------------------------------------------------------------------------

test("a group where everything but texts is closed is not shown, and one with only texts is", async () => {
  const api = serviceOf({ known: { ...everything, commands: [] } });
  const { host, close } = await show(
    h(
      lib.Screen,
      { title: "Page" },
      h(
        lib.Group,
        { title: "Work" },
        h(lib.Text, { text: "Press the button." }),
        h(lib.Group, { title: "Inside" }, h(lib.Action, { command: "task.drop", label: "Drop" })),
      ),
      h(lib.Group, { title: "About" }, h(lib.Text, { text: "Only words." })),
      h(lib.Group, { title: "Own", uses: { views: ["secret.list"] } }, h("p", null, "By hand")),
      h(lib.ChoiceSet, { set: "other" }),
    ),
    api.client,
  );
  assert.deepEqual(all(host, "h2").map(textOf), ["About"]);
  assert.equal(textOf(host).includes("Press the button."), false);
  assert.match(textOf(host), /There is nothing here that you can do\./);
  await close();
});

test("a tab with nothing to use is not among the tabs, and the keys pass over it", async () => {
  const api = serviceOf({
    known: { ...everything, commands: ["task.rename", "task.move"] },
    command: () => ({ data: {}, invalidates: [] }),
  });
  const tab = (title: string, command: string) =>
    h(
      lib.Tab,
      { key: title, title },
      h(lib.Form, { command, submit: title, fields: [{ input: "title" }] }),
    );
  const tabs = h(
    lib.Tabs,
    null,
    tab("First", "task.create"),
    tab("Second", "task.rename"),
    tab("Third", "task.drop"),
    tab("Fourth", "task.move"),
  );
  const { host, close } = await show(tabs, api.client);
  const names = () => all(host, '[role="tab"]').map(textOf);
  assert.deepEqual(names(), ["Second", "Fourth"]);
  const chosen = () => textOf(one(host, '[aria-selected="true"]'));
  assert.equal(chosen(), "Second");
  buttonOf(host, "Second").focus();
  await key("ArrowRight");
  assert.equal(chosen(), "Fourth");
  await key("ArrowRight");
  assert.equal(chosen(), "Second");
  await close();
});

test("a tab that closes while the user is in it stays until they leave it", async () => {
  let allowed = ["task.rename", "task.move"];
  const api = serviceOf({
    caller: () => ({ ...everything, commands: allowed }),
    command: () => {
      allowed = ["task.move"];
      throw problem("Forbidden", "No.");
    },
  });
  const tab = (title: string, command: string) =>
    h(
      lib.Tab,
      { key: title, title },
      h(lib.Form, { command, submit: `Send ${title}`, fields: [{ input: "title" }] }),
    );
  const { host, close } = await show(
    h(lib.Tabs, null, tab("One", "task.rename"), tab("Two", "task.move")),
    api.client,
  );
  await write(fieldOf(host, "Title"), "typed");
  await submit(host);
  await settle();
  assert.equal(textOf(one(host, '[aria-selected="true"]')), "One");
  assert.equal(fieldOf(host, "Title").value, "typed");
  await press(host, "Two");
  assert.deepEqual(all(host, '[role="tab"]').map(textOf), ["Two"]);
  await close();
});

/** A service that says no to everything from the first command on, and yes again when it is told. */
function takesAway() {
  const now = { allowed: true };
  const api = serviceOf({
    caller: () => (now.allowed ? everything : { views: ["task.list"] }),
    command: () => {
      now.allowed = false;
      throw problem("Forbidden", "No.");
    },
  });
  return { api, now };
}
const renaming = { command: "task.rename", submit: "Save", fields: [{ input: "title" }] };

test("what was typed in a group of a tab is still there when its command closes", async () => {
  const { api } = takesAway();
  const uses = { commands: ["task.rename"] };
  // As the generator writes a group with the layout "tabs".
  const { host, close } = await show(
    h(
      lib.Tabs,
      null,
      h(
        lib.Tab,
        { key: "a", title: "Order", uses },
        h(
          lib.Group,
          { uses },
          h(lib.Text, { text: "Give it a name." }),
          h(lib.Group, { uses }, h(lib.Form, renaming)),
        ),
      ),
      h(lib.Tab, { key: "b", title: "About" }, h(lib.Text, { text: "Only words." })),
    ),
    api.client,
  );
  await write(fieldOf(host, "Title"), "A long story");
  await submit(host);
  await settle();
  const typed = fieldOf(host, "Title");
  assert.equal(typed.value, "A long story");
  assert.equal(alerts(host).length, 1);
  assert.match(textOf(host), /You can no longer do this\./);
  assert.doesNotMatch(textOf(host), /There is nothing here that you can do\./);
  assert.equal(host.querySelector(".vui-closed"), null, "it is in sight");
  assert.deepEqual(pressable(host), ["Order", "About"]);
  await close();
});

test("a screen that closes stays while it holds what was typed, and only then", async () => {
  const { api } = takesAway();
  const only = (title: string): ScreenDef => ({
    component: () => h(lib.Screen, { title }, h(lib.Form, renaming)),
    params: {},
    uses: { commands: ["task.rename"] },
  });
  const both = { ...screens, home: only("Home"), admin: only("Admin") };
  const { host, close } = await app(both, api.client);
  await write(fieldOf(host, "Title"), "A long story");
  await submit(host);
  await settle();
  assert.equal(heading(host), "Home");
  assert.equal(fieldOf(host, "Title").value, "A long story");
  assert.match(textOf(host), /You can no longer do this\./);
  assert.doesNotMatch(textOf(host), /There is nothing here|You cannot use this page/);
  // It is gone when the user leaves it, which they are asked about first.
  await go("#/admin");
  await press(dom.document.body, "Leave");
  await settle();
  assert.match(textOf(one(host, "main")), /You cannot use this page\./);
  await go("#/home");
  assert.match(textOf(one(host, "main")), /You cannot use this page\./);
  await close();

  // A screen that holds nothing closes at once.
  const other = takesAway();
  const empty = await app(
    {
      ...screens,
      home: {
        component: () =>
          h(
            lib.Screen,
            { title: "Home" },
            h(lib.Form, renaming),
            h(lib.Action, { command: "task.drop", label: "Drop" }),
          ),
        params: {},
        uses: { commands: ["task.rename"] },
      },
    },
    other.api.client,
  );
  await press(empty.host, "Drop");
  await settle();
  assert.match(textOf(one(empty.host, "main")), /You cannot use this page\./);
  await empty.close();
});

// --- For screens by hand -------------------------------------------------------------------------

test("useCan and Can pass on the answer of the service, and say no until it is there", async () => {
  const answer = later();
  const api = serviceOf({
    known: everything,
    caller: (checks) => (checks.length ? answer.promise : {}),
  });
  const seen: unknown[] = [];
  const Hand = () => {
    const can = lib.useCan("task.move", { task_id: "t1" });
    seen.push(can);
    return h(
      "div",
      null,
      h("p", null, can ? "can" : "cannot"),
      h(
        lib.Can,
        { command: "task.drop", input: { task_id: "t1" }, otherwise: "You may not." },
        h("b", null, "Drop it"),
      ),
      h(lib.Can, { command: "task.drop", input: { task_id: undefined } }, h("i", null, "never")),
    );
  };
  const { host, close } = await show(h(Hand), api.client);
  assert.equal(seen.includes(true), false);
  assert.equal(textOf(one(host, "p")), "cannot");
  assert.equal(host.querySelector("b"), null);
  const asked = api.calls.caller.find((checks) => checks)!;
  assert.equal(asked.length, 2);
  await act(async () =>
    answer.resolve({ checks: asked.map((check) => check.command === "task.move") }),
  );
  await settle();
  assert.equal(textOf(one(host, "p")), "can");
  assert.equal(host.querySelector("b"), null);
  assert.match(textOf(host), /You may not\./);
  assert.equal(host.querySelector("i"), null);
  await close();
});

test("a question of a screen that fails is said on the screen, and is not a yes", async () => {
  let fails = true;
  const api = serviceOf({
    known: everything,
    caller: (checks) => {
      if (checks.length && fails) throw new TypeError("fetch failed");
      return {};
    },
  });
  const Hand = () => h("p", null, String(lib.useCan("task.move", { task_id: "t1" })));
  const { host, close } = await app({ home: { component: Hand, params: {} } }, api.client);
  assert.equal(textOf(one(host, "p")), "false");
  fails = false;
  await press(host, "Try again");
  await settle();
  assert.equal(textOf(one(host, "p")), "true");
  await close();
});

test("the caller and the day come from the service, and no role does", async () => {
  const late = "2026-12-31T23:30:00.000Z";
  const api = serviceOf({ known: { ...everything, now: late } });
  let caller: any;
  const Hand = () => {
    caller = lib.useCaller();
    const known = lib.useKnown();
    return h("p", null, `${known("actor.id")} ${known("request.today")}`);
  };
  const { host, close } = await show(h(Hand), api.client);
  // It is the next day in Oslo, whatever the clock of this machine says.
  assert.equal(textOf(one(host, "p")), "u1 2027-01-01");
  assert.deepEqual(Object.keys(caller).sort(), [
    "choice_sets",
    "commands",
    "error",
    "id",
    "retry",
    "state",
    "views",
  ]);
  assert.equal(caller.state, "known");
  await close();

  const without = await show(h(Hand), serviceOf({}).client);
  assert.equal(textOf(one(without.host, "p")), "null null");
  assert.equal(caller.state, "none");
  await without.close();
});

test("no component has a role, and none of them compares one", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const folder = new URL("../ui-react/", import.meta.url);
  for (const file of readdirSync(folder).filter((name) => /\.tsx?$/.test(name))) {
    const text = readFileSync(new URL(file, folder), "utf8");
    assert.doesNotMatch(text, /actor\.role|\broles\b|managed_by/, file);
  }
  assert.ok(dom);
});
