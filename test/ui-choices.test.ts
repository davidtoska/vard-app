// The manager of a choice set, colours, lists of values, and the words for an error.
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, useState } from "react";
import type { Interface, Option, OptionChange } from "../ui-react/context.tsx";
import {
  commandBody,
  errorText,
  type Format,
  fieldErrorText,
  firstOf,
  isColor,
  orderChanges,
  type ServiceMeta,
  splitPasted,
  suggestKey,
  wordsFor,
} from "../ui-react/core.ts";
import { type FakeElement, fire, textOf } from "./ui-dom.ts";
import {
  active,
  alerts,
  all,
  appOf,
  buttonOf,
  describedBy,
  dom,
  fieldOf,
  h,
  key,
  later,
  lib,
  nameOf,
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
const text = { type: "string" };
const tags = { type: "string", array: true, optional: true };
const meta: ServiceMeta = {
  types: { Size: { values: ["s", "m", "l"] } },
  views: {
    "task.list": {
      entity: "Task",
      params: {},
      fields: {
        id: uuid,
        title: text,
        label_id: { type: "uuid", choice_set: "label", nullable: true },
        label_ids: { type: "uuid", choice_set: "label", array: true },
        tags,
        sizes: { type: "Size", array: true },
      },
      include: { label: { kind: "choice", fields: { label: text, color: text } } },
    },
  },
  commands: {
    "task.save": {
      input: {
        title: text,
        tags: { ...tags, constraints: { max_len: 5, max_items: 3 } },
        points: { type: "int", array: true, optional: true },
        sizes: { type: "Size", array: true, optional: true },
        label_ids: { type: "uuid", choice_set: "label", array: true, optional: true },
      },
    },
  },
};
const ui: Interface = {
  name: "Tasks",
  languages: ["en", "nb"],
  start: "home",
  enums: { Size: { s: "Small", m: "Medium", l: "Large" } },
  errors: { TaskLocked: { en: "Somebody is working on it.", nb: "Noen jobber med den." } },
};
const show = showIn(meta, ui);
const evil = "red;background:url(x)";

// --- What is worked out without React ------------------------------------------------------------

test("only # and six hexadecimal digits are a colour", () => {
  for (const good of ["#1f5fbf", "#FFFFFF"]) assert.equal(isColor(good), true, good);
  for (const bad of [
    evil,
    "red",
    "#fff",
    "#1f5fbf;",
    "#1f5fbf\n",
    " #1f5fbf",
    "#12345g",
    null,
    7,
  ]) {
    assert.equal(isColor(bad), false, String(bad));
  }
});

test("a key is suggested from the label, in the letters the service takes", () => {
  assert.equal(suggestKey("Blåbær og Øl"), "blabaer_og_ol");
  assert.equal(suggestKey("  Café – Zürich! "), "cafe_zurich");
  assert.equal(suggestKey("2027 budget"), "option_2027_budget");
  assert.equal(suggestKey("日本"), "");
  assert.equal(suggestKey("Road", ["road", "road_2"]), "road_3");
  const long = suggestKey("a".repeat(80), ["a".repeat(60)]);
  assert.equal(long.length, 60);
  assert.match(long, /_2$/);
  for (const label of ["<b>x</b>", "_a_", "A--b"]) {
    assert.match(suggestKey(label), /^[a-z][a-z0-9_]*$/, label);
  }
});

test("a new order is as few changes as there is room for", () => {
  const of = (...orders: [string, number][]) =>
    orders.map(([id, sort_order]) => ({ id, key: id, sort_order }));
  const wide = of(["a", 0], ["b", 10], ["c", 20]);
  assert.deepEqual(orderChanges(wide, ["a", "b", "c"]), []);
  assert.deepEqual(orderChanges(wide, ["a", "c", "b"]).length, 1);
  // Whatever the numbers were, the service then has them in the order that was asked for.
  const ids = ["c", "a", "d", "b"];
  for (const options of [
    of(["a", 0], ["b", 0], ["c", 0], ["d", 0]),
    of(["a", 0], ["b", 1], ["c", 2], ["d", 3]),
    of(["a", 5], ["b", 5], ["c", 6], ["d", 100]),
  ]) {
    for (const wanted of [ids, [...ids].reverse(), ["b", "a", "c", "d"]]) {
      const changed = new Map(orderChanges(options, wanted).map((one) => [one.id, one.sort_order]));
      const now = options
        .map((one) => ({ ...one, sort_order: changed.get(one.id) ?? one.sort_order }))
        .sort((a, b) => a.sort_order - b.sort_order || (a.key < b.key ? -1 : 1));
      assert.deepEqual(
        now.map((one) => one.id),
        wanted,
      );
    }
  }
});

// --- The manager ---------------------------------------------------------------------------------

/** A set in memory, in the order a service gives it. */
function setOf(...given: Partial<Option>[]) {
  const stored = given.map((one, index) => ({
    id: `o${index + 1}`,
    key: `k${index + 1}`,
    label: `Option ${index + 1}`,
    active: true,
    color: null,
    sort_order: index,
    ...one,
  }));
  const sent: [string, object][] = [];
  const asked: unknown[] = [];
  const answers = { before: async (_body: object) => {} };
  const options = {
    list: async (_set: string, body?: object) => {
      asked.push(body);
      const items = [...stored].sort((a, b) => a.sort_order - b.sort_order);
      return { items: items.map((one) => ({ ...one })) };
    },
    create: async (_set: string, body: any) => {
      sent.push(["create", body]);
      await answers.before(body);
      const data = {
        id: `o${stored.length + 1}`,
        active: true,
        color: null,
        sort_order: 0,
        ...body,
      };
      stored.push(data);
      return { data };
    },
    update: async (_set: string, body: OptionChange) => {
      sent.push(["update", body]);
      await answers.before(body);
      const data = Object.assign(stored.find((one) => one.id === body.id)!, body);
      return { data };
    },
  };
  return { options, sent, asked, answers };
}
const manager = () => h(lib.ChoiceSet, { set: "label" });
const names = (host: FakeElement) => all(host, "li").map((li) => textOf(one(li, ".vui-option")));

test("all the options are shown in the order of the service, and the archived ones are marked", async () => {
  const set = setOf(
    { label: "Road", color: "#0a66c2" },
    { label: "<b>Water</b>", color: evil, active: false },
    { label: "Bare" },
  );
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  assert.deepEqual(set.asked, [{ include_archived: true }]);
  assert.deepEqual(names(host), ["Road", "<b>Water</b>", "Bare"]);
  assert.deepEqual(
    all(host, "li").map((li) => textOf(li).includes("Archived")),
    [false, true, false],
  );
  assert.equal(host.querySelector("b"), null);
  // Only what is a colour is in a style, and the label is beside the dot.
  const dots = all(host, ".vui-dot");
  assert.equal(dots.length, 1);
  assert.equal(textOf(dots[0]!), "");
  assert.equal(host.outerHTML.includes("url(x)"), false);
  // There is no way to delete one.
  assert.equal(
    pressable(host).some((name) => /delete|remove/i.test(name)),
    false,
  );
  await close();
});

test("a new option shows the key it will have, and says that it is permanent", async () => {
  const set = setOf({ label: "Road", key: "road", sort_order: 4 });
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  await press(host, "New option");
  const keyField = fieldOf(host, "Key");
  await write(fieldOf(host, "Label"), "Road");
  assert.equal(keyField.value, "road_2");
  assert.deepEqual(describedBy(keyField), [
    "The name that other systems know this by. It cannot be changed later.",
  ]);
  // The user may write another one, and the label then leaves it alone.
  await write(keyField, "Main road");
  await write(fieldOf(host, "Label"), "Main road");
  assert.equal(keyField.value, "Main road");
  await submit(host);
  assert.equal(set.sent.length, 0);
  assert.match(describedBy(keyField).join(), /A key starts with a letter from a to z/);
  same(active(), keyField);
  await write(keyField, "road");
  await submit(host);
  assert.match(describedBy(keyField).join(), /already in use/);
  await write(keyField, "main_road");
  await act(async () => fieldOf(host, "Blue").click());
  await submit(host);
  await settle();
  assert.deepEqual(set.sent, [
    ["create", { key: "main_road", label: "Main road", color: "#4881db", sort_order: 5 }],
  ]);
  assert.equal(host.querySelector("dialog"), null);
  assert.deepEqual(names(host), ["Road", "Main road"]);
  same(active(), buttonOf(host, "New option"));
  await close();
});

test("only what was changed is sent, and a stored colour that is none is left alone", async () => {
  const set = setOf({ label: "Road", color: evil });
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  await press(host, "Edit: Road");
  await submit(host);
  assert.deepEqual(set.sent, []);
  await press(host, "Edit: Road");
  await write(fieldOf(host, "Label"), "Street");
  await submit(host);
  await settle();
  assert.deepEqual(set.sent, [["update", { id: "o1", label: "Street" }]]);
  await press(host, "Edit: Street");
  const own = fieldOf(host, "Another colour, such as #1f5fbf");
  assert.equal(own.value, evil);
  await write(own, "blue");
  await submit(host);
  assert.equal(set.sent.length, 1);
  assert.match(alerts(host).join(), /A colour is written as # and six digits/);
  await act(async () => fieldOf(host, "No colour").click());
  await submit(host);
  await settle();
  assert.deepEqual(set.sent[1], ["update", { id: "o1", color: null }]);
  await close();
});

test("an error of the service is at its field, and what was typed is still there", async () => {
  const set = setOf({ label: "Road" });
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  set.answers.before = async () => {
    throw problem("UniqueConflict", "The key is already in use.");
  };
  await press(host, "New option");
  await write(fieldOf(host, "Label"), "Water");
  await submit(host);
  await settle();
  assert.match(describedBy(fieldOf(host, "Key")).join(), /already in use/);
  assert.equal(fieldOf(host, "Label").value, "Water");
  same(active(), fieldOf(host, "Key"));
  set.answers.before = async () => {
    throw problem("ValidationError", "Not valid", {
      errors: [{ field: "label", message: "x", rule: "max_len", limit: 200 }],
    });
  };
  await submit(host);
  await settle();
  assert.match(describedBy(fieldOf(host, "Label")).join(), /At most 200 characters\./);
  await close();
});

test("an option is moved with buttons that say its new place, and keep the keyboard", async () => {
  const set = setOf({ label: "A" }, { label: "B" }, { label: "C" });
  const answer = later();
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  set.answers.before = () => answer.promise;
  assert.equal(buttonOf(host, "Move up: A").getAttribute("aria-disabled"), "true");
  assert.match(describedBy(buttonOf(host, "Move up: A")).join(), /It is the first one\./);
  await press(host, "Move up: C");
  // It is shown, and said, before the service has answered.
  assert.deepEqual(names(host), ["A", "C", "B"]);
  assert.ok(all(host, '[role="status"]').some((one) => textOf(one) === "C is number 2 of 3."));
  same(active(), buttonOf(host, "Move up: C"));
  await press(host, "Move up: C");
  assert.deepEqual(names(host), ["C", "A", "B"]);
  // At the top the button keeps the keyboard, and says why it does nothing.
  same(active(), buttonOf(host, "Move up: C"));
  await act(async () => answer.resolve(null));
  await settle(5);
  assert.deepEqual(names(host), ["C", "A", "B"]);
  assert.deepEqual(
    (await set.options.list("label")).items.map((one) => one.label),
    ["C", "A", "B"],
  );
  assert.ok(set.sent.every(([, body]) => Object.keys(body).join() === "id,sort_order"));
  await close();
});

test("an order that cannot be saved goes back to the one the service has, with the error", async () => {
  const set = setOf({ label: "A" }, { label: "B" });
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  set.answers.before = async () => {
    throw new TypeError("fetch failed");
  };
  await press(host, "Move down: A");
  await settle();
  assert.deepEqual(names(host), ["A", "B"]);
  assert.deepEqual(alerts(host), ["The service did not answer."]);
  await close();
});

test("an option that is archived can be brought back from the notice and from its row", async () => {
  const set = setOf({ label: "Road" });
  const api = serviceOf({ options: set.options, view: () => page([{ id: "t1", title: "T" }]) });
  const { host, close } = await show(
    h("div", null, manager(), h(lib.List, { view: "task.list", columns: [{ field: "title" }] })),
    api.client,
  );
  assert.equal(api.asked("task.list").length, 1);
  await press(host, "Archive: Road");
  await settle();
  assert.deepEqual(set.sent, [["update", { id: "o1", active: false }]]);
  same(active(), buttonOf(host, "Bring back: Road"));
  // Every view on the screen may show an option: they are asked again, and so is the set.
  assert.equal(api.asked("task.list").length, 2);
  assert.equal(set.asked.length, 2);
  assert.match(textOf(one(host, ".vui-toasts")), /Archived: Road/);
  await press(host, "Undo");
  await settle();
  assert.deepEqual(set.sent[1], ["update", { id: "o1", active: true }]);
  assert.match(textOf(one(host, ".vui-toasts")), /Brought back: Road/);
  await press(host, "Archive: Road");
  await settle();
  await press(host, "Bring back: Road");
  await settle();
  assert.equal(set.sent.length, 4);
  assert.match(textOf(one(host, ".vui-toasts")), /Brought back: Road/);
  // The way back in the notice is no longer true.
  assert.equal(pressable(host).includes("Undo"), false);
  await close();
});

test("the manager is not there for who does not manage the set, and waits, is empty or fails", async () => {
  const set = setOf({ label: "Road" });
  const other = serviceOf({ options: set.options, known: { choice_sets: ["another"] } });
  const closed = await show(manager(), other.client);
  assert.equal(closed.host.querySelector("li"), null);
  assert.deepEqual(pressable(closed.host), []);
  assert.deepEqual(set.asked, []);
  // Another user sees nothing of the one before.
  await closed.as(serviceOf({ options: set.options, known: { choice_sets: ["label"] } }).client);
  await settle();
  assert.deepEqual(names(closed.host), ["Road"]);
  await closed.as(other.client);
  assert.equal(textOf(closed.host).includes("Road"), false);
  await closed.close();

  const answer = later();
  const waiting = await show(
    manager(),
    serviceOf({ options: { ...set.options, list: () => answer.promise } }).client,
  );
  assert.ok(all(waiting.host, '[role="status"]').some((one) => textOf(one) === "Loading…"));
  await act(async () => answer.resolve({ items: [] }));
  assert.match(textOf(waiting.host), /There are no options yet\./);
  await waiting.close();

  let fails = true;
  const list = async () => {
    if (fails) throw new TypeError("fetch failed");
    return set.options.list("label");
  };
  const failed = await show(manager(), serviceOf({ options: { ...set.options, list } }).client);
  fails = false;
  await press(failed.host, "Try again");
  await settle();
  assert.deepEqual(names(failed.host), ["Road"]);
  await failed.close();
});

test("an option in a table has its colour when the view has one that is a colour", async () => {
  const set = setOf({ label: "Road", color: "#0a66c2" }, { label: "Water", color: evil });
  const rows = [
    { id: "t1", title: "1", label_id: "o1", label: { label: "Road", color: "#0a66c2" } },
    { id: "t2", title: "2", label_id: "o2", label: { label: "Water", color: evil } },
    { id: "t3", title: "3", label_id: "o9", label_ids: ["o1", "o2", "o9"] },
  ];
  const { host, close } = await show(
    h(lib.List, {
      view: "task.list",
      columns: [{ field: "title" }, { field: "label_id" }, { field: "label_ids" }],
    }),
    serviceOf({ options: set.options, view: () => page(rows) }).client,
  );
  assert.deepEqual(
    all(one(host, "tbody"), "tr").map((row) => all(row, "td").map(textOf)),
    [
      ["1", "Road", "Not shown to you"],
      ["2", "Water", "Not shown to you"],
      ["3", "Not available", "Road, Water, Not available"],
    ],
  );
  assert.equal(all(host, ".vui-dot").length, 2);
  assert.equal(host.outerHTML.includes("url(x)"), false);
  await close();
});

// --- Lists of values -----------------------------------------------------------------------------

const values = (host: FakeElement) => all(host, "li").map(textOf);
const paste = (field: FakeElement, text: string) =>
  act(async () => fire(field, "paste", { clipboardData: { getData: () => text } }));
const save = (fields: object[]) => h(lib.Form, { command: "task.save", fields });

test("what is pasted is split at lines, or at commas that are not in a number", () => {
  assert.deepEqual(splitPasted("a, b;c", "string"), ["a", "b", "c"]);
  assert.deepEqual(splitPasted("a, b\nc\r\n\n", "string"), ["a, b", "c"]);
  assert.deepEqual(splitPasted("1,5; 2,5", "decimal"), ["1,5", "2,5"]);
  assert.deepEqual(splitPasted("one value", "string"), ["one value"]);
});

test("a list of texts is filled in with Enter, in order, and the same value may come twice", async () => {
  const api = serviceOf({});
  const { host, close } = await show(save([{ input: "title" }, { input: "tags" }]), api.client);
  await write(fieldOf(host, "Title"), "T");
  const field = one(one(host, '[role="group"]'), "input");
  await act(async () => field.focus());
  for (const value of ["b", " a ", "b"]) {
    await write(field, value);
    await key("Enter");
  }
  assert.deepEqual(values(host), ["b", "a", "b"]);
  assert.equal(api.calls.command.length, 0);
  // One more than the input takes is stopped where it is written.
  await write(field, "c");
  await key("Enter");
  assert.deepEqual(values(host), ["b", "a", "b"]);
  assert.equal(field.value, "c");
  assert.match(describedBy(field).join(), /3/);
  assert.equal(field.getAttribute("aria-invalid"), "true");
  await write(field, "");
  await submit(host);
  assert.deepEqual(api.calls.command[0]!.input, { title: "T", tags: ["b", "a", "b"] });
  await close();
});

test("a value is removed with the keyboard, which is never lost", async () => {
  const { host, close } = await show(
    save([{ input: "tags", initial: ["a", "b", "c"] }]),
    serviceOf({}).client,
  );
  const field = one(one(host, '[role="group"]'), "input");
  await act(async () => field.focus());
  await key("Backspace");
  same(active(), buttonOf(host, "Remove: c"));
  // A browser says so itself when something gets the keyboard.
  await act(async () => fire(active(), "focusin"));
  // The values are one stop for Tab, and the arrows move between them.
  assert.deepEqual(
    all(host, "li").map((li) => one(li, "button").getAttribute("tabindex")),
    ["-1", "-1", "0"],
  );
  await key("Home");
  same(active(), buttonOf(host, "Remove: a"));
  await key("Delete");
  assert.deepEqual(values(host), ["b", "c"]);
  same(active(), buttonOf(host, "Remove: b"));
  assert.ok(all(host, '[role="status"]').some((one) => textOf(one) === "Removed: a"));
  await key("End");
  await key("ArrowRight");
  same(active(), field);
  await key("Backspace");
  await key("Backspace");
  await key("Backspace");
  assert.deepEqual(values(host), []);
  same(active(), field);
  await close();
});

test("several are pasted at once, and what is wrong is marked and never lost", async () => {
  const api = serviceOf({});
  const { host, close } = await show(save([{ input: "tags" }]), api.client);
  const field = one(one(host, '[role="group"]'), "input");
  await paste(field, "ab, too long, cd");
  assert.deepEqual(values(host), ["ab", "too long", "cd"]);
  assert.deepEqual(
    all(host, "li").map((li) => li.getAttribute("data-wrong") !== null),
    [false, true, false],
  );
  assert.match(describedBy(field).join(), /Value 2: At most 5 characters\./);
  await submit(host);
  assert.equal(api.calls.command.length, 0);
  await press(host, "Remove: too long");
  // What is written and not added is added when the user leaves the field.
  await write(field, "ef");
  await act(async () => fire(field, "focusout"));
  assert.deepEqual(values(host), ["ab", "cd", "ef"]);
  await submit(host);
  assert.deepEqual(api.calls.command[0]!.input, { tags: ["ab", "cd", "ef"] });
  await close();
});

test("numbers in a list are numbers, in the form of the language", async () => {
  const api = serviceOf({});
  const { host, close } = await show(save([{ input: "points" }]), api.client);
  const field = one(one(host, '[role="group"]'), "input");
  await act(async () => field.focus());
  await write(field, "x1");
  await key("Enter");
  assert.deepEqual(values(host), []);
  await write(field, "12");
  await key("Enter");
  await submit(host);
  assert.deepEqual(api.calls.command[0]!.input, { points: [12] });
  await close();
});

test("an emptied list is sent as [], also when it may be null, and an untouched one is left out", () => {
  const inputs = {
    a: { type: "string", array: true, nullable: true, optional: true },
    b: { type: "string", array: true, optional: true },
  };
  const first = { a: firstOf(inputs.a, { initial: ["x"] }), b: firstOf(inputs.b, {}) };
  assert.deepEqual(commandBody(inputs, {}, { a: [], b: [] }, first), {
    body: { a: [] },
    errors: {},
  });
  const many = Array.from({ length: 1001 }, () => "x");
  assert.deepEqual(commandBody(inputs, {}, { b: many }, first).errors, {
    b: { limit: "tooMany", n: 1000 },
  });
});

test("TagInput takes each value once when it is told to", async () => {
  const Hand = () => {
    const [value, setValue] = useState<string[]>(["a"]);
    return h(lib.TagInput, {
      label: "Words",
      help: "Short ones.",
      value,
      onChange: setValue,
      unique: true,
      max: 2,
      maxLength: 3,
      error: ["Something is wrong."],
    });
  };
  const { host, close } = await show(h(Hand), serviceOf({}).client);
  const group = one(host, '[role="group"]');
  assert.equal(nameOf(group), "Words");
  assert.deepEqual(describedBy(group), ["Short ones.", "Something is wrong."]);
  const field = one(group, "input");
  await act(async () => field.focus());
  await write(field, "a");
  await key("Enter");
  assert.deepEqual(values(host), ["a"]);
  assert.ok(all(host, '[role="status"]').some((one) => textOf(one) === "a is there already."));
  await write(field, "long");
  await key("Enter");
  assert.match(describedBy(field).join(), /At most 3 characters\./);
  await close();
});

test("MultiSelect keeps the order the values are chosen in, and stops at its limit", async () => {
  const seen: string[][] = [];
  const Hand = () => {
    const [value, setValue] = useState<string[]>(["l"]);
    return h(lib.MultiSelect, {
      label: "Sizes",
      choices: [
        { value: "s", label: { en: "Small", nb: "Liten" } },
        { value: "m", label: "Medium", color: evil },
        { value: "l", label: "Large", color: "#112233" },
      ],
      value,
      max: 2,
      onChange: (next: string[]) => {
        seen.push(next);
        setValue(next);
      },
    });
  };
  const { host, close } = await show(h(Hand), serviceOf({}).client);
  const field = one(host, '[role="combobox"]');
  assert.equal(nameOf(field), "Sizes");
  await act(async () => field.focus());
  await write(field, "sm");
  // What is searched for is no value yet.
  assert.deepEqual(seen, []);
  assert.deepEqual(all(host, '[role="option"]').map(textOf), ["Small"]);
  await key("Enter");
  assert.deepEqual(seen, [["l", "s"]]);
  assert.deepEqual(values(host), ["Large", "Small"]);
  await write(field, "medium");
  await key("Enter");
  assert.equal(seen.length, 1);
  assert.equal(alerts(host).length, 1);
  assert.equal(host.outerHTML.includes("url(x)"), false);
  await write(field, "");
  await key("Backspace");
  same(active(), buttonOf(host, "Remove: Small"));
  await key("Backspace");
  assert.deepEqual(seen.at(-1), ["l"]);
  await close();
});

test("the values of a list are badges, and the rest are folded after a few", async () => {
  const many = Array.from({ length: 12 }, (_, n) => `tag${n + 1}`);
  const { host, close } = await show(
    h(lib.List, {
      view: "task.list",
      columns: [{ field: "title" }, { field: "tags" }, { field: "sizes" }],
      open: () => ({ screen: "home" }),
    }),
    serviceOf({
      view: () => page([{ id: "t1", title: "T", tags: many, sizes: ["s", "m"] }]),
    }).client,
  );
  const cell = all(host, "td")[1]!;
  assert.equal(all(cell, ".vui-badge").length, 5);
  const more = buttonOf(cell, "Show 7 more");
  assert.equal(more.getAttribute("aria-expanded"), "false");
  await press(cell, "Show 7 more");
  assert.equal(all(cell, ".vui-badge").length, 12);
  same(active(), buttonOf(cell, "Show fewer"));
  assert.equal(textOf(all(host, "td")[2]!), "Small, Medium");
  await close();
  // Inside a link there can be no button.
  const first = await show(
    h(lib.List, {
      view: "task.list",
      columns: [{ field: "tags" }],
      open: () => ({ screen: "home" }),
    }),
    serviceOf({ view: () => page([{ id: "t1", tags: many }]) }).client,
  );
  assert.equal(one(first.host, "td").querySelector("button"), null);
  assert.match(textOf(one(first.host, "td")), /and 7 more$/);
  await first.close();
});

test("a choice is named by up to three fields, without what is empty", async () => {
  const rows = [
    { id: "1", title: "Road", code: "R1", place: null },
    { id: "2", title: "Road", code: "R2", place: "Oslo" },
    { id: "3", title: "Water", code: "" },
  ];
  const options = { view: "task.list", value: "id", label: ["title", "code", "place"] };
  const { host, close } = await show(
    save([{ input: "title", options }]),
    serviceOf({ view: () => page(rows) }).client,
  );
  const names = all(host, "option").map(textOf).filter(Boolean);
  assert.deepEqual(names.slice(-3), ["Road · R1", "Road · R2 · Oslo", "Water"]);
  await close();
});

// --- The words for an error ----------------------------------------------------------------------

test("the words are the ones of the interface, then those for the rule, and then the message", () => {
  const nb: Format = { language: "nb", words: wordsFor("nb"), enumLabel: () => undefined };
  const own = (code: string) => (code === "Taken" ? "Den er tatt." : undefined);
  const error = problem("Taken", "It is taken.");
  assert.equal(errorText(error, nb.words, undefined, own), "Den er tatt.");
  assert.equal(
    errorText(problem("Other", "It is other."), nb.words, undefined, own),
    "It is other.",
  );

  const say = (rule: string | undefined, more: object = {}, field = { type: "string" }) =>
    fieldErrorText({ field: "x", message: "From the service.", rule, ...more }, field, nb);
  assert.equal(say("required"), "Her trengs en verdi.");
  assert.equal(say("min_len", { limit: 2 }), "Minst 2 tegn.");
  assert.match(
    say("max", { limit: "1000.50" }, { type: "decimal", scale: 2 } as never),
    /1.000,50/,
  );
  assert.match(say("max_items", { limit: 3 }), /3/);
  assert.equal(say("unique"), "Dette er allerede i bruk. Velg noe annet.");
  assert.equal(say("reference"), "Dette finnes ikke lenger. Velg noe annet.");
  assert.equal(say("max_len", { limit: 5, item: 2 }), "Verdi 2: Høyst 5 tegn.");
  // A rule this version does not know, and a limit that is missing, leave the message.
  assert.equal(say("new_rule"), "From the service.");
  assert.equal(say("max_len"), "From the service.");
  assert.equal(say(undefined), "From the service.");
});

test("an error of the interface's own, and the fields of a conflict, are said in the form", async () => {
  const answers = [
    problem("TaskLocked", "The task is locked."),
    problem("UniqueConflict", "In use.", {
      errors: [
        { field: "title", message: "In use.", rule: "unique" },
        { field: "secret", message: "And this." },
      ],
    }),
  ];
  const api = serviceOf({
    command: () => {
      throw answers.shift();
    },
  });
  const { host, close } = await show(save([{ input: "title" }]), api.client);
  await write(fieldOf(host, "Title"), "T");
  await submit(host);
  assert.deepEqual(alerts(host), ["Somebody is working on it."]);
  await submit(host);
  const field = fieldOf(host, "Title");
  assert.deepEqual(describedBy(field), ["This is already in use. Choose something else."]);
  assert.deepEqual(alerts(host), ["And this."]);
  same(active(), field);
  await close();
});

// --- Found by an independent check --------------------------------------------------------------

const question = (host: FakeElement) => host.querySelector('[role="alertdialog"]');
const dialogs = (host: FakeElement) =>
  all(host, "dialog")
    .filter((one) => one.getAttribute("role") !== "alertdialog")
    .map(nameOf);
const closeWithKey = async () => {
  await key("Escape");
  await settle();
};

test("the answer to one option never closes the dialog of another, or what is typed there", async () => {
  const set = setOf({ label: "Garden" }, { label: "House" });
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  const first = later();
  set.answers.before = () => first.promise;
  await press(host, "Edit: Garden");
  await write(fieldOf(host, "Label"), "Garden X");
  await submit(host);
  // What is on its way is not lost by leaving: nobody is asked.
  await closeWithKey();
  assert.equal(question(host), null);
  assert.deepEqual(dialogs(host), []);
  await press(host, "Edit: House");
  await write(fieldOf(host, "Label"), "House typed");
  await act(async () => first.resolve(null));
  await settle(5);
  assert.deepEqual(names(host), ["Garden X", "House"]);
  assert.deepEqual(dialogs(host), ["Edit: House"]);
  assert.equal(fieldOf(host, "Label").value, "House typed");
  await submit(host);
  await settle(5);
  assert.deepEqual(names(host), ["Garden X", "House typed"]);
  assert.deepEqual(dialogs(host), []);

  // The same for a new one.
  const added = later();
  set.answers.before = () => added.promise;
  await press(host, "New option");
  await write(fieldOf(host, "Label"), "Shed");
  await submit(host);
  await closeWithKey();
  await press(host, "New option");
  await write(fieldOf(host, "Label"), "Barn");
  await act(async () => added.resolve(null));
  await settle(5);
  assert.deepEqual(dialogs(host), ["New option"]);
  assert.equal(fieldOf(host, "Label").value, "Barn");
  await close();
});

test("what is typed in an option while it is saved stays, and is saved with the next press", async () => {
  const set = setOf({ label: "Garden" });
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  const first = later();
  set.answers.before = () => first.promise;
  await press(host, "Edit: Garden");
  await write(fieldOf(host, "Label"), "Park");
  await submit(host);
  await write(fieldOf(host, "Label"), "Garden");
  await act(async () => first.resolve(null));
  await settle(5);
  assert.deepEqual(names(host), ["Park"]);
  assert.equal(fieldOf(host, "Label").value, "Garden");
  await submit(host);
  await settle(5);
  assert.deepEqual(names(host), ["Garden"]);
  assert.deepEqual(dialogs(host), []);
  await close();
});

test("a change that fails after its dialog is closed is told, and can be tried again", async () => {
  const set = setOf({ label: "Garden" });
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  let answer = later();
  set.answers.before = () => answer.promise;
  await press(host, "Edit: Garden");
  await write(fieldOf(host, "Label"), "Garden X");
  await submit(host);
  await closeWithKey();
  assert.deepEqual(alerts(host).join(), "");
  await act(async () => answer.reject(new TypeError("fetch failed")));
  await settle(5);
  assert.match(textOf(host), /Edit: Garden: The service did not answer\./);
  assert.deepEqual(names(host), ["Garden"]);
  answer = later();
  await press(host, "Try again");
  await act(async () => answer.resolve(null));
  await settle(5);
  assert.deepEqual(names(host), ["Garden X"]);

  // A new option says which one it was.
  answer = later();
  await press(host, "New option");
  await write(fieldOf(host, "Label"), "Shed");
  await submit(host);
  await closeWithKey();
  await act(async () => answer.reject(problem("Forbidden", "No.")));
  await settle(5);
  assert.match(textOf(host), /New option: Shed: /);
  await close();
});

test("the user is asked before what is typed in the dialog of an option is lost", async () => {
  const set = setOf({ label: "Garden" });
  const { host, close } = await show(manager(), serviceOf({ options: set.options }).client);
  for (const opener of ["New option", "Edit: Garden"]) {
    // Nothing is typed: it closes at once.
    await press(host, opener);
    await closeWithKey();
    assert.deepEqual(dialogs(host), []);
    await press(host, opener);
    await write(fieldOf(host, "Label"), "Workshop");
    assert.equal(dom.closing(), true);
    await closeWithKey();
    assert.equal(nameOf(question(host)!), "Leave without saving?");
    await press(host, "Stay");
    assert.equal(fieldOf(host, "Label").value, "Workshop");
    await press(host, "Close");
    await press(host, "Leave");
    assert.deepEqual(dialogs(host), []);
    assert.equal(dom.closing(), false);
  }
  assert.deepEqual(set.sent, []);
  await close();
});

test("a value of a list that is written and not added yet is guarded as any other text", async () => {
  dom.open("#/other");
  const screen = (title: string, node: () => unknown) => ({
    component: () => h(lib.Screen, { title }, node() as never),
    params: {},
  });
  const { host, close } = await appOf(meta, ui)(
    { home: screen("Home", () => save([{ input: "tags" }])), other: screen("Other", () => null) },
    serviceOf({}).client,
  );
  const title = () => textOf(one(host, "h1"));
  await act(async () => dom.go("#/home"));
  const field = () => one(one(host, '[role="group"]'), "input");
  await write(field(), "work");
  assert.equal(dom.closing(), true);
  await act(async () => dom.back());
  assert.equal(title(), "Home");
  assert.equal(nameOf(question(host)!), "Leave without saving?");
  await press(host, "Stay");
  // In a browser the question has taken the keyboard, and the text is added then.
  await write(field(), "  ");
  assert.equal(dom.closing(), false);
  await write(field(), "work");
  await act(async () => dom.back());
  await press(host, "Leave");
  assert.equal(title(), "Other");
  await close();
  dom.open("");
});

test("Escape in a dialog keeps what is written in a list, as leaving the field does", async () => {
  const Page = () => {
    const [open, setOpen] = useState(true);
    const [value, onChange] = useState<string[]>([]);
    return [
      h("p", { key: "p" }, value.join()),
      h(
        lib.Dialog,
        { key: "d", open, onClose: () => setOpen(false), title: "T" },
        h(lib.TagInput, { label: "Tags", value, onChange }),
      ),
    ];
  };
  const { host, close } = await show(h(Page), serviceOf({}).client);
  const field = one(host, "input");
  await act(async () => field.focus());
  await write(field, "work");
  await key("Escape");
  assert.equal(host.querySelector("dialog"), null);
  assert.equal(textOf(one(host, "p")), "work");
  await close();
});
