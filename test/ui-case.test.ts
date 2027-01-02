// What follows a case: its steps, what has happened and been said, trees, a list beside its detail,
// bars, and paper.
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, type ReactNode, useState } from "react";
import type { ServiceMeta } from "../ui-react/core.ts";
import type { TreeItem } from "../ui-react/tree.tsx";
import { fire, textOf } from "./ui-dom.ts";
import {
  active,
  alerts,
  all,
  buttonOf,
  click,
  dom,
  fieldOf,
  h,
  key,
  later,
  lib,
  mount,
  nameOf,
  one,
  page,
  press,
  same,
  serviceOf,
  settle,
  showIn,
  submit,
  write,
} from "./ui-kit.ts";

const base = (...children: ReactNode[]) => mount(h(lib.UiBase, null, ...children));

// --- Steps --------------------------------------------------------------------------------------

test("steps say in words which are done, which is now, and where it stopped", async () => {
  const steps = [{ label: "Received", note: "2 Jan" }, { label: "Decided" }, { label: "Paid" }];
  const { host, close } = await base(
    h(lib.Steps, { label: "The case", steps, current: 1 }),
    h(lib.Steps, { steps, current: 1, failed: true }),
    h(lib.Steps, { steps, current: 3 }),
  );
  const [first, failed, done] = all(host, "ol");
  const said = (list: typeof first) => all(list!, ".vui-step").map(textOf);
  assert.equal(nameOf(first!), "The case");
  assert.deepEqual(said(first), ["Received, done", "2Decided, now", "3Paid, not yet"]);
  assert.match(textOf(one(first!, '[aria-current="step"]')), /Decided/);
  assert.match(said(failed)[1]!, /^Decided, stopped$/);
  assert.equal(all(done!, "[aria-current]").length, 0);
  assert.equal(all(host, "button").length, 0);
  await close();
});

test("a form in parts checks each part, keeps what was filled in, and sends once at the end", async () => {
  let sent = 0;
  const Hand = () => {
    const [name, setName] = useState("");
    const [why, setWhy] = useState("");
    const wrong = (id: string, label: string, value: string) =>
      value ? [] : [{ id, label, text: "Write it." }];
    return h(lib.FormSteps, {
      title: "Application",
      onSubmit: () => sent++,
      submitLabel: "Send it",
      parts: [
        {
          label: "You",
          check: () => wrong("name", "Name", name),
          content: h(lib.TextField, { id: "name", label: "Name", value: name, onChange: setName }),
        },
        {
          label: "Reason",
          // It depends on the part before.
          check: () => (name === "bad" ? [] : wrong("why", "Why", why)),
          content: h(lib.TextField, { id: "why", label: "Why", value: why, onChange: setWhy }),
        },
        { label: "Look over", content: h("p", null, `${name}: ${why}`) },
      ],
    });
  };
  const { host, close } = await base(h(Hand));
  const part = () => textOf(one(host, ".vui-part-head"));
  assert.equal(part(), "YouStep 1 of 3");
  // A part that is not come to yet is not there, and cannot be jumped to.
  assert.equal(all(host, "input").length, 1);
  assert.equal(all(one(host, "ol"), "button").length, 0);

  // The next part is not shown, and the keyboard is at what is wrong.
  await submit(host);
  assert.equal(part(), "YouStep 1 of 3");
  same(active(), one(host, ".vui-summary"));
  assert.deepEqual(all(one(host, ".vui-summary"), "a").map(textOf), ["Name: Write it."]);
  // While it is put right, and wrong again, the keyboard stays in the field.
  const field = fieldOf(host, "Name");
  await act(async () => field.focus());
  await write(field, "Ada");
  assert.equal(all(host, ".vui-summary").length, 0);
  await write(field, "");
  assert.equal(all(host, ".vui-summary").length, 1);
  same(active(), field);
  await write(field, "Ada");

  await submit(host);
  assert.equal(part(), "ReasonStep 2 of 3");
  same(active(), one(host, ".vui-part-head"));
  // To go back checks nothing, and what was filled in is there.
  await press(host, "Previous");
  assert.equal(fieldOf(host, "Name").value, "Ada");
  same(fieldOf(host, "Name"), field);
  await submit(host);
  await write(fieldOf(host, "Why"), "It rains");
  await submit(host);
  assert.equal(part(), "Look overStep 3 of 3");
  assert.equal(sent, 0);

  // Everything is looked at once more before it is sent.
  await press(host, "Reason, done");
  await write(fieldOf(host, "Why"), "");
  await act(async () => void 0);
  assert.equal(part(), "ReasonStep 2 of 3");
  await write(fieldOf(host, "Why"), "It rains");
  await submit(host);
  assert.equal(nameOf(one(host, '[type="submit"]')), "Send it");
  await submit(host);
  assert.equal(sent, 1);
  await close();
});

test("the last part is not sent when a part before it is wrong after all", async () => {
  let sent = 0;
  let right = true;
  const parts = [
    {
      label: "One",
      check: () => (right ? [] : [{ id: "x", text: "Not any more." }]),
      content: "1",
    },
    { label: "Two", content: "2" },
  ];
  const { host, close } = await base(h(lib.FormSteps, { parts, onSubmit: () => sent++ }));
  await submit(host);
  right = false;
  await submit(host);
  assert.equal(sent, 0);
  assert.match(textOf(one(host, ".vui-part-head")), /^One/);
  assert.match(textOf(one(host, ".vui-summary")), /Not any more\./);
  await close();
});

// --- What has happened, and what is said --------------------------------------------------------

test("a timeline says when, who and what, and its tone in words", async () => {
  const events = [
    { key: "2", at: "2027-01-02T09:30:00Z", who: "Ada", what: "Turned down", tone: "error" },
    { key: "1", at: "2026-12-30", what: { en: "Made", nb: "Opprettet" } },
  ];
  const { host, close } = await base(h(lib.Timeline, { label: "History", events }));
  const lines = all(one(host, "ol"), "li");
  assert.match(textOf(lines[0]!), /^Error: Turned downAda, Jan 2, 2027/);
  // Who cannot tell the colours apart sees it too: an icon stands in the circle.
  assert.ok(one(lines[0]!, ".vui-timeline-mark").querySelector("path"));
  assert.equal(one(lines[1]!, ".vui-timeline-mark").querySelector("path"), null);
  // A day is the day it is, in every time zone.
  assert.equal(textOf(lines[1]!), "MadeDec 30, 2026");
  assert.equal(one(lines[0]!, "time").getAttribute("datetime"), "2027-01-02T09:30:00Z");
  await close();
  // One with an icon of its own has both.
  const own = await base(
    h(lib.Timeline, { label: "History", events: [{ ...events[0]!, icon: "user" }] }),
  );
  assert.ok(one(own.host, ".vui-timeline-mark").querySelector("path"));
  assert.ok(one(own.host, ".vui-timeline-tone").querySelector("path"));
  await own.close();
  const none = await base(h(lib.Timeline, { label: "History", events: [] }));
  assert.equal(textOf(none.host), "Nothing has happened yet.");
  await none.close();
  const waits = await base(h(lib.Timeline, { label: "History", events: null }));
  assert.match(textOf(one(waits.host, '[role="status"]')), /Loading/);
  await waits.close();
});

test("a comment is plain text, is sent once, and is kept when it was not sent", async () => {
  const text = "<b>Hello</b> https://example.com\n\nBye";
  const asked: { text: string; answer: ReturnType<typeof later> }[] = [];
  const { host, close } = await base(
    h(lib.CommentList, {
      label: "Comments",
      comments: [{ key: "1", who: "Ada Lovelace", at: "2027-01-02T09:30:00Z", text }],
      onSend: (said: string) => {
        const answer = later();
        asked.push({ text: said, answer });
        return answer.promise;
      },
    }),
  );
  assert.equal(nameOf(one(host, "section")), "Comments");
  assert.equal(textOf(one(one(host, "li"), "p")), text);
  assert.equal(all(one(host, "li"), "a, b").length, 0);
  assert.equal(textOf(one(host, ".vui-avatar")), "AL");
  assert.equal(one(host, ".vui-avatar").getAttribute("aria-hidden"), "true");

  await submit(host);
  assert.equal(asked.length, 0);
  const field = () => fieldOf(host, "Write a comment");
  await write(field(), "  First");
  assert.equal(dom.closing(), true);
  await act(async () => {
    fire(one(host, "form"), "submit");
    fire(one(host, "form"), "submit");
  });
  assert.deepEqual(
    asked.map((one) => one.text),
    ["  First"],
  );
  await act(async () => asked[0]!.answer.reject(new TypeError("fetch failed")));
  assert.deepEqual(alerts(host), ["The service did not answer."]);
  assert.equal(field().value, "  First");
  await submit(host);
  await act(async () => asked[1]!.answer.resolve({}));
  assert.equal(field().value, "");
  assert.deepEqual(alerts(host), []);
  assert.equal(dom.closing(), false);
  await close();

  const read = await base(h(lib.CommentList, { label: "Comments", comments: [] }));
  assert.equal(textOf(read.host), "No comments yet.");
  await read.close();
});

test("an avatar is the letters of a name, and a picture only from an address the app gives", async () => {
  for (const [name, letters] of [
    ["Ada Lovelace", "AL"],
    ["ada", "A"],
    ["Ada King Lovelace", "AL"],
    [" øystein  ås ", "ØÅ"],
    ["e\u0301va", "E\u0301"],
    ["", ""],
  ]) {
    assert.equal(lib.initialsOf(name!), letters, name);
  }
  const { host, close } = await base(
    h(lib.Avatar, { name: "https://example.com/me.png" }),
    h(lib.Avatar, { name: "Bo Ek", picture: "/me.png" }),
  );
  const [named, pictured] = all(host, '[role="img"]');
  // What looks like an address in a name is a name.
  assert.equal(all(named!, "img").length, 0);
  assert.equal(nameOf(pictured!), "Bo Ek");
  const picture = one(pictured!, "img");
  assert.equal(picture.getAttribute("src"), "/me.png");
  assert.equal(picture.getAttribute("referrerpolicy"), "no-referrer");
  await act(async () => void fire(picture, "error", { bubbles: false }));
  assert.equal(textOf(pictured!), "BE");
  await close();
});

// --- A tree -------------------------------------------------------------------------------------

const units: TreeItem[] = [
  {
    key: "n",
    label: "North",
    children: [
      { key: "h", label: "Harbour", children: [{ key: "c", label: "Cranes" }] },
      { key: "q", label: "Quay" },
    ],
  },
  { key: "s", label: "South", children: null },
  { key: "o", label: "Office" },
];

test("the keys of a tree follow the pattern, and do not go round", () => {
  const lines = lib.treeLines(units, new Set(["n"]));
  assert.deepEqual(
    lines.map((line) => [line.item.key, line.level, line.place, line.count, line.open]),
    [
      ["n", 1, 1, 3, true],
      ["h", 2, 1, 2, false],
      ["q", 2, 2, 2, null],
      ["s", 1, 2, 3, false],
      ["o", 1, 3, 3, null],
    ],
  );
  const labels = lines.map((line) => line.item.label as string);
  const move = (name: string, at: number) => lib.treeKey(name, at, lines, labels);
  assert.deepEqual(move("ArrowDown", 4), { to: 4 });
  assert.deepEqual(move("ArrowUp", 0), { to: 0 });
  assert.deepEqual(move("End", 0), { to: 4 });
  assert.deepEqual(move("Home", 3), { to: 0 });
  assert.deepEqual(move("ArrowRight", 0), { to: 1 });
  assert.deepEqual(move("ArrowRight", 1), { open: ["h"] });
  assert.equal(move("ArrowRight", 2), null);
  assert.deepEqual(move("ArrowLeft", 0), { close: "n" });
  assert.deepEqual(move("ArrowLeft", 2), { to: 0 });
  assert.equal(move("ArrowLeft", 4), null);
  assert.deepEqual(move("*", 0), { open: ["s"] });
  assert.deepEqual(move("o", 0), { to: 4 });
  assert.equal(move("x", 0), null);
  assert.equal(move("Tab", 0), null);
});

test("a tree is one stop for Tab, tells what is open, and never loses the keyboard", async () => {
  const opened: string[] = [];
  const Hand = () => {
    const [value, onChange] = useState<string | null>("c");
    const onOpen = (one: string) => opened.push(one);
    return h(lib.TreeView, { label: "Units", items: units, value, onChange, onOpen });
  };
  const { host, close } = await base(h(Hand));
  const tree = one(host, '[role="tree"]');
  assert.equal(nameOf(tree), "Units");
  const lines = () => all(tree, '[role="treeitem"]');
  // What the chosen one is inside is open from the start.
  assert.deepEqual(lines().map(nameOf), ["North", "Harbour", "Cranes", "Quay", "South", "Office"]);
  const stops = () => lines().filter((line) => line.getAttribute("tabindex") === "0");
  assert.deepEqual(stops().map(nameOf), ["Cranes"]);
  assert.equal(one(tree, '[aria-selected="true"]').getAttribute("aria-level"), "3");
  await act(async () => stops()[0]!.focus());
  await key("ArrowLeft");
  assert.equal(nameOf(active()), "Harbour");
  await key("ArrowLeft");
  assert.equal(active().getAttribute("aria-expanded"), "false");
  await key("Enter");
  assert.equal(active().getAttribute("aria-selected"), "true");

  // What is not read yet says that it waits, and the app hears that it is wanted.
  await key("s");
  assert.equal(nameOf(active()), "South");
  await key("ArrowRight");
  assert.deepEqual(opened, ["s"]);
  assert.equal(active().getAttribute("aria-busy"), "true");
  assert.match(nameOf(active()), /Loading/);

  // A press on the mark of what is around the keyboard moves the keyboard out.
  await key("Home");
  await key("ArrowDown");
  assert.equal(nameOf(active()), "Harbour");
  await act(async () => one(lines()[0]!, ".vui-tree-fold").click());
  assert.equal(nameOf(active()), "North");
  assert.deepEqual(stops().map(nameOf), ["North"]);
  await close();
});

// --- A list beside its detail -------------------------------------------------------------------

test("on a narrow screen a list and its detail are two steps, with the keyboard along", async () => {
  let matches = true;
  dom.window.matchMedia = () => ({
    get matches() {
      return matches;
    },
    addEventListener() {},
    removeEventListener() {},
  });
  const Hand = () => {
    const [chosen, setChosen] = useState<string | null>(null);
    return h(lib.SplitView, {
      listLabel: "Cases",
      detailLabel: "The case",
      list: ["A", "B"].map((name) =>
        h(lib.Button, { key: name, label: name, onClick: () => setChosen(name) }),
      ),
      detail: chosen && h("p", null, `Case ${chosen}`),
      onBack: () => setChosen(null),
    });
  };
  try {
    const { host, close } = await base(h(Hand));
    const [list, detail] = all(host, "section");
    const hidden = () => [list!, detail!].map((part) => part.hasAttribute("hidden"));
    assert.deepEqual(hidden(), [false, true]);
    await act(async () => {
      buttonOf(host, "B").focus();
      fire(buttonOf(host, "B"), "focusin");
    });
    await press(host, "B");
    assert.deepEqual(hidden(), [true, false]);
    assert.equal(nameOf(detail!), "The case");
    same(active(), detail);
    await press(host, "Back to the list");
    assert.deepEqual(hidden(), [false, true]);
    same(active(), buttonOf(host, "B"));
    await close();

    // With room for both, nothing is hidden, and the keyboard stays in the list.
    matches = false;
    const wide = await base(h(Hand));
    assert.match(textOf(wide.host), /Choose one in the list to see it here\./);
    await press(wide.host, "A");
    assert.equal(all(wide.host, "[hidden]").length, 0);
    same(active(), buttonOf(wide.host, "A"));
    assert.equal(
      all(wide.host, "button").some((button) => textOf(button) === "Back to the list"),
      false,
    );
    await wide.close();
  } finally {
    delete dom.window.matchMedia;
  }
});

// --- Bars ---------------------------------------------------------------------------------------

test("a bar is as long as its value, from zero, and there is none for what is no number", () => {
  assert.deepEqual(lib.barsOf([10, "5.00", 0, null, undefined, "x", ""]), [
    { start: 0, length: 100 },
    { start: 0, length: 50 },
    { start: 0, length: 0 },
    null,
    null,
    null,
    null,
  ]);
  assert.deepEqual(lib.barsOf(["30", "-10"]), [
    { start: 25, length: 75 },
    { start: 0, length: 25 },
  ]);
  assert.deepEqual(lib.barsOf([-4, -2]), [
    { start: 0, length: 100 },
    { start: 50, length: 50 },
  ]);
  assert.deepEqual(lib.barsOf([0, 0]), [
    { start: 0, length: 0 },
    { start: 0, length: 0 },
  ]);
  assert.deepEqual(lib.barsOf([]), []);
});

const meta: ServiceMeta = {
  types: {},
  views: {
    "hour.by_project": {
      entity: "Hour",
      params: {},
      fields: {
        project: { type: "string", nullable: true },
        cost: { type: "decimal", scale: 2, nullable: true, total: "sum" },
      },
    },
  },
  commands: {},
};
const shown = showIn(meta, { name: "Hours", languages: ["en"], start: "home" });

test("bars over a grouped view are a table with the numbers of the service, whole", async () => {
  const rows = [
    { project: "Roof", cost: "1234567890123456.55" },
    { project: null, cost: null },
    { project: "Fence" },
  ];
  const { client, asked } = serviceOf({
    view: (_, body) => (body.cursor ? page([{ project: "Shed", cost: "1.00" }]) : page(rows, "x")),
  });
  const chart = {
    view: "hour.by_project",
    params: { year: 2027 },
    caption: "Cost by project",
    name: "project",
    value: "cost",
    valueLabel: "Cost in kroner",
  };
  const { host, close } = await shown(h(lib.BarChart, chart), client);
  assert.deepEqual(asked("hour.by_project")[0].params, { year: 2027 });
  const table = one(host, "table");
  assert.equal(nameOf(table), "Cost by project");
  assert.deepEqual(all(table, '[scope="col"]').map(textOf), ["Project", "Cost in kroner"]);
  const line = (index: number) => all(one(table, "tbody"), "tr")[index]!;
  // No digit is lost, and what is missing or hidden is said, and never zero.
  assert.equal(textOf(one(line(0), "td")), "1,234,567,890,123,456.55");
  assert.equal(textOf(one(line(1), '[scope="row"]')), "Not set");
  assert.match(textOf(one(line(1), "td")), /No value/);
  assert.equal(textOf(one(line(2), "td")), "Not shown to you");
  const bars = all(table, ".vui-chart-room");
  assert.deepEqual(
    bars.map((bar) => [bar.getAttribute("aria-hidden"), bar.childNodes.length]),
    [
      ["true", 1],
      ["true", 0],
      ["true", 0],
    ],
  );
  // There are more groups, and it says so.
  assert.match(textOf(host), /Showing 3/);
  await press(host, "Show more");
  await settle();
  assert.equal(all(table, "tbody").length && all(one(host, "tbody"), "tr").length, 4);
  // The button may be gone, so the keyboard goes on at the first of the new bars.
  same(active(), all(one(host, "tbody"), "tr")[3]);
  await close();

  const closed = serviceOf({ known: { views: [] } });
  const none = await shown(h(lib.BarChart, chart), closed.client);
  await settle(5);
  assert.equal(all(none.host, "table").length, 0);
  assert.equal(closed.calls.view.length, 0);
  await none.close();
});

test("what a command is called, and a text of the screen itself, are in the language of the user", async () => {
  const api = serviceOf({});
  function Page() {
    const text = lib.useText();
    const done = lib.useCommand("task.done", { name: { en: "Complete", nb: "Fullfør" } });
    return h(
      "div",
      null,
      h("p", null, text({ en: "Ready?", nb: "Klar?" })),
      h(lib.Button, { label: "OK", onClick: () => void done.send({}) }),
    );
  }
  const { host, close } = await showIn(meta, {
    name: "Hours",
    languages: ["en", "nb"],
    start: "home",
  })(h(Page), api.client, { language: "nb" });
  assert.match(textOf(host), /Klar\?/);
  await press(host, "OK");
  await settle();
  assert.match(textOf(host), /Utført: Fullfør/);
  await close();
});

test("a screen by hand reads and sends with the same care as a generated one", async () => {
  let title = "Paint";
  const { client, calls, asked } = serviceOf({
    view: () => page([{ id: "1", title }]),
    command: () => {
      title = "Painted";
      return { data: {}, invalidates: ["task.list"] };
    },
  });
  const Hand = () => {
    const { rows } = lib.useRows("task.list", { params: { done: false } });
    const done = lib.useCommand("task.done", { name: "Close" });
    return h(
      "div",
      null,
      ...rows.map((row) => h("p", { key: String(row.id) }, String(row.title))),
      h(lib.Button, { label: "Close", busy: done.busy, onClick: () => done.send({ id: "1" }) }),
    );
  };
  const { host, close } = await shown(h(Hand), client);
  assert.equal(textOf(one(host, "p")), "Paint");
  assert.deepEqual(asked("task.list")[0].params, { done: false });
  await act(async () => {
    buttonOf(host, "Close").click();
    buttonOf(host, "Close").click();
  });
  await settle(5);
  assert.equal(calls.command.length, 1);
  // What the command changed is read again, and the user is told.
  assert.equal(textOf(one(host, "p")), "Painted");
  assert.match(textOf(host), /Done: Close/);
  await close();
});

// --- Paper --------------------------------------------------------------------------------------

test("what was asked again keeps the keyboard, also when it fails once more", async () => {
  let answers = 0;
  const { client } = serviceOf({
    view: () => {
      answers++;
      if (answers < 3) throw new TypeError("fetch failed");
      return page([{ project: "Dock", cost: "1.00" }]);
    },
  });
  const chart = { view: "hour.by_project", caption: "Cost", name: "project", value: "cost" };
  const { host, close } = await shown(h(lib.BarChart, chart), client);
  await settle();
  await press(host, "Try again");
  await settle();
  assert.equal(answers, 2);
  same(active(), buttonOf(host, "Try again"));
  await press(host, "Try again");
  await settle();
  assert.equal(alerts(host).length, 0);
  assert.ok(one(host, ".vui-chart").contains(active()), "the keyboard is not lost");
  await close();
});

test("a search written while a command runs is nothing that can be lost", async () => {
  const running = later();
  const { client } = serviceOf({ command: () => running.promise });
  function Page() {
    const [note, setNote] = useState("");
    const [search, setSearch] = useState("");
    const save = lib.useCommand("task.done", { name: "Save" });
    lib.useLeaveGuard(note !== "", save);
    return h(
      "div",
      null,
      h(lib.TextField, { label: "Note", value: note, onChange: setNote }),
      h(lib.SearchField, { label: "Find", value: search, onChange: setSearch }),
      h(lib.Button, { label: "Save", onClick: () => void save.send({ id: "t1" }) }),
    );
  }
  const { host, close } = await shown(h(Page), client);
  await write(fieldOf(host, "Note"), "Sent");
  await press(host, "Save");
  assert.equal(dom.closing(), false, "the note is on its way");
  await write(fieldOf(host, "Find"), "dock");
  assert.equal(dom.closing(), false, "a search is not saved anywhere");
  await write(fieldOf(host, "Note"), "Sent, and more");
  assert.equal(dom.closing(), true);
  await act(async () => running.resolve({ data: {}, invalidates: [] }));
  await close();
});

test("what is made for paper has its title, and a button that prints it", async () => {
  let printed = 0;
  dom.window.print = () => printed++;
  const { host, close } = await base(
    h(
      lib.PrintLayout,
      { title: "Receipt", sender: "Hammer AS", reference: "No. 15", foot: "Paid." },
      h(lib.Card, { title: "Lines" }, "Paint"),
    ),
  );
  const sheet = one(host, "article");
  assert.equal(nameOf(sheet), "Receipt");
  assert.match(textOf(sheet), /No\. 15.*Hammer AS.*Paint.*Paid\./);
  // A title inside it is one level down.
  assert.equal(textOf(one(sheet, "h3")), "Lines");
  assert.equal(all(sheet, "button").length, 0);
  await click(buttonOf(host, "Print"));
  assert.equal(printed, 1);
  await close();
});
