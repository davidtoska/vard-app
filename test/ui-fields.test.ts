// The fields for a form written by hand, files, what is around the fields, and the question before
// what is typed is lost.
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, type ReactNode, useState } from "react";
import type { Interface, ScreenDef } from "../ui-react/context.tsx";
import { fileKinds, fileRefused, type ServiceMeta, wordsFor } from "../ui-react/core.ts";
import { createTestApp } from "./fixtures/tasks/gen/testing.ts";
import { type FakeElement, fire, textOf } from "./ui-dom.ts";
import {
  active,
  alerts,
  all,
  appOf,
  buttonOf,
  click,
  describedBy,
  dom,
  exampleOf,
  fieldOf,
  h,
  key,
  later,
  leave,
  lib,
  nameOf,
  one,
  press,
  problem,
  same,
  serviceOf,
  settle,
  showIn,
  submit,
  tick,
  write,
} from "./ui-kit.ts";

const meta: ServiceMeta = {
  types: {},
  views: {
    "task.list": {
      entity: "Task",
      params: {
        status: { type: "string", array: true, optional: true },
        from: { type: "date", optional: true },
        owner: { type: "uuid", optional: true },
        done: { type: "bool", optional: true },
        year: { type: "int" },
      },
      fields: { id: { type: "uuid" }, title: { type: "string" } },
    },
    "user.list": {
      entity: "User",
      params: {},
      fields: { id: { type: "uuid" }, name: { type: "string" } },
    },
  },
  commands: {
    "task.create": {
      input: {
        title: { type: "string", constraints: { min_len: 2 } },
        hours: { type: "int" },
        note: { type: "string", nullable: true, optional: true },
      },
    },
    "task.attach": {
      input: {
        plan: { type: "file", file: { accept: ["application/pdf"], max_bytes: 1000 } },
      },
    },
  },
};
const ui: Interface = {
  name: "Fields",
  languages: ["en", "nb"],
  start: "home",
  enums: {},
  navigation: [
    { screen: "home", label: "Home" },
    { screen: "other", label: "Other" },
  ],
};
const show = showIn(meta, ui);
const showApp = appOf(meta, ui);
const shown = (node: ReactNode, language = "en") => show(node, serviceOf({}).client, { language });

/** A field as a page has it: it holds the value, and remembers all it was told. */
function held(Component: any, first: unknown, props: object = {}) {
  const said: unknown[] = [];
  let set: (value: unknown) => void = () => {};
  let more: (props: object) => void = () => {};
  function Page() {
    const [value, setValue] = useState<unknown>(first);
    const [extra, setExtra] = useState<object>({});
    set = setValue;
    more = setExtra;
    return h(Component, {
      label: "Field",
      ...props,
      ...extra,
      value,
      onChange: (next: unknown) => {
        said.push(next);
        setValue(next);
      },
    });
  }
  return {
    node: h(Page) as ReactNode,
    said,
    give: (value: unknown) => act(async () => set(value)),
    change: (props: object) => act(async () => more(props)),
  };
}
const colours = [
  { value: "red", label: { en: "Red", nb: "Rød" } },
  { value: "green", label: { en: "Green", nb: "Grønn" }, help: "As grass" },
  { value: "blue", label: { en: "Blue", nb: "Blå" }, disabled: true },
];
const labels = (host: FakeElement) => all(host, '[role="option"]').map(textOf);

// --- What every field has -----------------------------------------------------------------------

test("every field has a name, its help and its errors, and says that it is needed", async () => {
  const single: [any, unknown, object][] = [
    [lib.TextField, "a", {}],
    [lib.TextArea, "a", {}],
    [lib.NumberField, 1, {}],
    [lib.DecimalField, "1.00", { scale: 2 }],
    [lib.Select, "red", { choices: colours }],
    [lib.Combobox, "red", { choices: colours }],
    [lib.DateField, "2027-01-15", {}],
    [lib.TimeField, "08:30", {}],
    [lib.DateTimeField, "2027-01-15T09:30:00Z", {}],
    [lib.Checkbox, true, {}],
  ];
  for (const [Component, value, props] of single) {
    const { node, change } = held(Component, value, {
      ...props,
      help: "Help",
      error: ["Wrong", { en: "Very wrong", nb: "Helt feil" }],
      required: true,
    });
    const { host, close } = await shown(node);
    const field = fieldOf(host, "Field");
    const where = Component.name;
    assert.deepEqual(describedBy(field), ["Help", "WrongVery wrong"], where);
    assert.equal(field.getAttribute("aria-invalid"), "true", where);
    assert.equal(field.getAttribute("aria-required"), "true", where);
    await change({ error: null, help: undefined, disabled: true });
    assert.deepEqual(describedBy(field), [], where);
    assert.equal(field.getAttribute("aria-invalid"), null, where);
    assert.equal(field.hasAttribute("disabled"), true, where);
    await close();
  }
  for (const [Component, value] of [
    [lib.CheckboxGroup, ["red"]],
    [lib.RadioGroup, "red"],
    [lib.SegmentedControl, "red"],
  ] as const) {
    const { node } = held(Component, value, { choices: colours, help: "Help", error: "Wrong" });
    const { host, close } = await shown(node, "nb");
    const group = one(
      host,
      Component === lib.CheckboxGroup ? '[role="group"]' : '[role="radiogroup"]',
    );
    assert.equal(nameOf(group), "Field");
    assert.deepEqual(describedBy(group), ["Help", "Wrong"]);
    assert.equal(textOf(all(group, "label")[0]!), "Rød");
    await close();
  }
});

test("a field that is read only shows its value, and is not changed", async () => {
  for (const [Component, value, props, text] of [
    [lib.TextField, "Ada", {}, "Ada"],
    [lib.DecimalField, "1250.50", { scale: 2 }, "1250.50"],
    [lib.Select, "red", { choices: colours }, "Red"],
    [lib.Select, null, { choices: colours }, "–"],
    [lib.Combobox, "green", { choices: colours }, "Green"],
  ] as const) {
    const { node, said } = held(Component, value, { ...props, readOnly: true });
    const { host, close } = await shown(node);
    const field = fieldOf(host, "Field");
    assert.deepEqual(
      [field.localName, field.value, field.hasAttribute("readonly")],
      ["input", text, true],
    );
    await act(async () => field.focus());
    await key("ArrowDown");
    assert.equal(host.querySelector('[role="listbox"]')?.getAttribute("hidden") ?? null, null);
    assert.deepEqual(labels(host), []);
    assert.deepEqual(said, []);
    await close();
  }
  for (const [Component, value, props] of [
    [lib.Checkbox, true, {}],
    [lib.Switch, true, {}],
    [lib.CheckboxGroup, ["red"], { choices: colours }],
    [lib.RadioGroup, "red", { choices: colours }],
  ] as const) {
    const { node, said } = held(Component, value, { ...props, readOnly: true });
    const { host, close } = await shown(node);
    for (const box of all(host, "input")) await tick(box);
    assert.deepEqual(said, [], Component.name);
    await close();
  }
});

// --- Text ---------------------------------------------------------------------------------------

test("a text says how much of its limit is used when the user is near it", async () => {
  const { node, said } = held(lib.TextField, "1234567", { maxLength: 10 });
  const { host, close } = await shown(node);
  const field = fieldOf(host, "Field");
  assert.deepEqual(describedBy(field), []);
  await write(field, "12345678");
  assert.deepEqual(said, ["12345678"]);
  assert.match(describedBy(field)[0]!, /8.*10/);
  await close();
});

test("a search is told when the user is still, and at once with Enter or when it is emptied", async () => {
  const asked: string[] = [];
  const { node, said } = held(lib.SearchField, "", {
    onSearch: (text: string) => asked.push(text),
  });
  const { host, close } = await shown(node);
  const field = fieldOf(host, "Field");
  assert.equal(field.type, "search");
  await write(field, "a");
  await write(field, "ad");
  assert.deepEqual([said, asked], [["a", "ad"], []]);
  await settle(350);
  assert.deepEqual(asked, ["ad"]);
  await write(field, "ada");
  await act(async () => field.focus());
  await key("Enter");
  assert.deepEqual(asked, ["ad", "ada"]);
  // Enter has said it: the wait after it has nothing more to say.
  await settle(350);
  assert.deepEqual(asked, ["ad", "ada"]);
  await key("Escape");
  assert.deepEqual([said.at(-1), asked.at(-1)], ["", ""]);
  await write(field, "x");
  await press(host, "Empty the search");
  assert.equal(said.at(-1), "");
  same(active(), field);
  await close();
});

// --- Numbers ------------------------------------------------------------------------------------

test("a number is read with the decimal sign of the language, and one that can be two is an error", async () => {
  for (const [language, good, shownAs, bad] of [
    // The sign of the other language stands between thousands in this one.
    ["nb", "1250,5", "1250,5", "1.250"],
    ["en", "1250.5", "1250.5", "1,250"],
  ] as const) {
    const { node, said } = held(lib.DecimalField, "12.00", { scale: 2 });
    const { host, close } = await shown(node, language);
    const field = fieldOf(host, "Field");
    assert.equal(field.value, language === "nb" ? "12,00" : "12.00");
    await write(field, good);
    assert.deepEqual(said, ["1250.50"]);
    assert.equal(field.value, shownAs);
    await write(field, bad);
    assert.equal(said.at(-1), undefined);
    assert.deepEqual(alerts(host), []);
    await leave(field);
    assert.equal(alerts(host).length, 1);
    assert.equal(field.value, bad);
    await write(field, "");
    assert.equal(said.at(-1), null);
    assert.deepEqual(alerts(host), []);
    await close();
  }
});

test("an amount is text all the way: no digit is lost", async () => {
  const great = "1234567890123456789012.50";
  const { node, said } = held(lib.DecimalField, great, { scale: 2 });
  const { host, close } = await shown(node);
  const field = fieldOf(host, "Field");
  assert.equal(field.value, great);
  await write(field, "9234567890123456789012.51");
  assert.deepEqual(said, ["9234567890123456789012.51"]);
  await close();
});

test("a number outside its limits, or half a number, is undefined and says why", async () => {
  const { node, said, give } = held(lib.NumberField, 5, { min: 1, max: 40 });
  const { host, close } = await shown(node);
  const field = fieldOf(host, "Field");
  await write(field, "400");
  await write(field, "-");
  assert.deepEqual(said, [undefined]);
  await write(field, "400");
  await leave(field);
  assert.equal(alerts(host).length, 1);
  assert.match(alerts(host)[0]!, /40/);
  // The page puts another value in the place of what was written.
  await give(7);
  assert.equal(field.value, "7");
  assert.deepEqual(alerts(host), []);
  await write(field, "8");
  assert.equal(said.at(-1), 8);
  await close();

  const decimals = held(lib.NumberField, null, { whole: false });
  const second = await shown(decimals.node, "nb");
  await write(fieldOf(second.host, "Field"), "7,5");
  assert.deepEqual(decimals.said, [7.5]);
  await second.close();
});

// --- Choices ------------------------------------------------------------------------------------

test("a select and a radio group give the value, and a needed one cannot be emptied", async () => {
  const select = held(lib.Select, "red", { choices: colours });
  const first = await shown(select.node);
  await write(fieldOf(first.host, "Field"), "green");
  await write(fieldOf(first.host, "Field"), "");
  assert.deepEqual(select.said, ["green", null]);
  await select.change({ required: true });
  await first.close();
  const needed = held(lib.Select, "red", { choices: colours, required: true });
  const second = await shown(needed.node);
  assert.deepEqual(all(second.host, "option").map(textOf), ["Red", "Green", "Blue"]);
  await second.close();

  const radio = held(lib.RadioGroup, null, { choices: colours });
  const third = await shown(radio.node);
  const [red, green, blue] = all(third.host, "input");
  assert.equal(new Set([red, green, blue].map((one) => one!.getAttribute("name"))).size, 1);
  assert.equal(blue!.hasAttribute("disabled"), true);
  assert.deepEqual(describedBy(green!), ["As grass"]);
  await tick(green!);
  assert.deepEqual(radio.said, ["green"]);
  await third.close();
});

test("the chosen ones of a group are in the order of the choices", async () => {
  const { node, said } = held(lib.CheckboxGroup, ["green"], { choices: colours });
  const { host, close } = await shown(node);
  await tick(fieldOf(host, "Red"));
  assert.deepEqual(said, [["red", "green"]]);
  await tick(all(host, "input")[1]!);
  assert.deepEqual(said.at(-1), ["red"]);
  await close();
});

test("a switch is a switch, and says whether it is on", async () => {
  const { node, said } = held(lib.Switch, false);
  const { host, close } = await shown(node);
  const field = one(host, '[role="switch"]');
  assert.equal(field.getAttribute("aria-checked"), "false");
  await tick(field);
  assert.deepEqual(said, [true]);
  assert.equal(field.getAttribute("aria-checked"), "true");
  await close();
});

test("among a thousand choices the user finds one with the keyboard, and not all are in the page", async () => {
  const choices = Array.from({ length: 1000 }, (_, n) => ({
    value: `p${n + 1}`,
    label: `Place ${n + 1}`,
  }));
  const { node, said } = held(lib.Combobox, null, { choices });
  const { host, close } = await shown(node);
  const field = fieldOf(host, "Field");
  assert.equal(field.getAttribute("role"), "combobox");
  await act(async () => field.focus());
  await key("ArrowDown");
  assert.ok(labels(host).length > 10 && labels(host).length < 200, String(labels(host).length));
  await write(field, "999");
  assert.deepEqual(labels(host), ["Place 999"]);
  await key("Enter");
  assert.deepEqual(said, ["p999"]);
  assert.equal(field.value, "Place 999");
  // What is searched for and not chosen is no value: the choice before it is there again.
  await write(field, "nowhere");
  await leave(field);
  assert.equal(field.value, "Place 999");
  assert.deepEqual(said, ["p999"]);
  await close();
});

// --- Files --------------------------------------------------------------------------------------

const file = (name: string, type: string, size: number) => ({ name, type, size });
const choose = (input: FakeElement, files: object[]) =>
  act(async () => {
    input.files = files;
    fire(input, "change");
  });

test("the type and the size of a file are checked before it is sent", () => {
  const pdf = ["application/pdf", "image/*", ".csv"];
  // They are said as people say them, and one that has no such name as it is.
  const words = wordsFor("nb");
  assert.equal(fileKinds(pdf, words), "PDF, bilder, CSV");
  const more = ["image/png", "text/plain", "application/vnd.ms-excel", "application/x-own-thing"];
  assert.equal(fileKinds(more, words), "PNG, tekst, Excel, application/x-own-thing");
  assert.equal(fileRefused(file("a.pdf", "application/pdf", 10), pdf, 10), null);
  assert.equal(fileRefused(file("a.pdf", "application/pdf", 11), pdf, 10), "size");
  assert.equal(fileRefused(file("a.png", "image/png", 1), pdf, 10), null);
  assert.equal(fileRefused(file("A.CSV", "application/vnd.ms-excel", 1), pdf, 10), null);
  assert.equal(fileRefused(file("a.exe", "application/x-msdownload", 1), pdf, 10), "kind");
  // The browser does not know what it is: the service decides.
  assert.equal(fileRefused(file("a.xyz", "", 1), pdf, 10), null);
  assert.equal(fileRefused(file("a.exe", "application/x-msdownload", 1), [], undefined), null);
});

/** A field for files as a page has it. */
function filesOf(props: object) {
  const busy: boolean[] = [];
  const now: { files: readonly any[] } = { files: [] };
  function Page() {
    const [files, setFiles] = useState<readonly any[]>([]);
    now.files = files;
    return h(lib.FileField, {
      label: "Files",
      value: files,
      onChange: setFiles,
      onBusy: (is: boolean) => busy.push(is),
      max: 3,
      accept: ["application/pdf"],
      maxBytes: 1000,
      ...props,
    });
  }
  return { node: h(Page) as ReactNode, busy, now };
}
const lines = (host: FakeElement) =>
  all(host, "li").map(
    (line) => `${line.getAttribute("data-state")}: ${textOf(one(line, ".vui-file-name"))}`,
  );

test("files are sent one at a time, and each says how it goes", async () => {
  const waits = [later(), later(), later()];
  const sent: string[] = [];
  const { node, busy, now } = filesOf({
    send: (given: { name: string }) => {
      sent.push(given.name);
      return waits[sent.length - 1]!.promise;
    },
  });
  const { host, close } = await shown(node);
  const input = fieldOf(host, "Files");
  assert.equal((input as any).multiple, true);
  await choose(input, [
    file("a.pdf", "application/pdf", 10),
    file("b.exe", "application/x-msdownload", 10),
    file("c.pdf", "application/pdf", 20),
  ]);
  assert.deepEqual(sent, ["a.pdf"]);
  assert.deepEqual(lines(host), [
    "sending: a.pdf10 byte · Sending…",
    "failed: b.exe10 byteNot sent: This kind of file cannot be used here. It can be: PDF",
    "waiting: c.pdf20 byte · Waiting",
  ]);
  // No per cent is made up: nobody knows how far it has come.
  assert.equal(host.querySelector('[role="progressbar"]'), null);
  assert.deepEqual(busy, [true]);
  await act(async () => waits[0]!.resolve({ file: "f1", filename: "a.pdf" }));
  await settle();
  assert.deepEqual(now.files, [{ file: "f1", filename: "a.pdf", size: 10 }]);
  assert.deepEqual(sent, ["a.pdf", "c.pdf"]);
  await act(async () => waits[1]!.reject(new TypeError("fetch failed")));
  await settle();
  assert.match(lines(host)[2]!, /^failed: c\.pdf.*Not sent/);
  // A file that cannot be used is not one to send again.
  assert.deepEqual(all(host, "button").map(nameOf), [
    "Remove: a.pdf",
    "Remove: b.exe",
    "Try again: c.pdf",
    "Remove: c.pdf",
  ]);
  await press(host, "Try again: c.pdf");
  assert.deepEqual(sent, ["a.pdf", "c.pdf", "c.pdf"]);
  await act(async () => waits[2]!.resolve({ file: "f3", filename: "c.pdf" }));
  await settle();
  assert.deepEqual(busy, [true]);
  await press(host, "Remove: b.exe");
  same(active(), buttonOf(host, "Remove: c.pdf"));
  assert.deepEqual(busy, [true, false]);
  await press(host, "Remove: a.pdf");
  assert.deepEqual(
    now.files.map((one) => one.file),
    ["f3"],
  );
  await press(host, "Remove: c.pdf");
  same(active(), input);
  await close();
});

test("a file that is taken away while it is sent is not there when the answer comes", async () => {
  const slow = later();
  const { node, now } = filesOf({ send: () => slow.promise });
  const { host, close } = await shown(node);
  await choose(fieldOf(host, "Files"), [file("a.pdf", "application/pdf", 10)]);
  await press(host, "Remove: a.pdf");
  await act(async () => slow.resolve({ file: "f1", filename: "a.pdf" }));
  await settle();
  assert.deepEqual(now.files, []);
  await close();
});

test("files can be dropped, and more than there is room for is said", async () => {
  const { node, now } = filesOf({
    send: async (one: { name: string }) => ({ file: one.name, filename: one.name }),
  });
  const { host, close } = await shown(node);
  const place = one(host, ".vui-drop");
  const files = ["a", "b", "c", "d"].map((name) => file(`${name}.pdf`, "application/pdf", 1));
  let prevented = false;
  await act(async () => void fire(place, "dragover", {}));
  assert.match(place.getAttribute("class")!, /vui-over/);
  await act(async () => {
    const event = fire(place, "drop", { dataTransfer: { files } }) as any;
    prevented = event?.defaultPrevented ?? true;
  });
  assert.ok(prevented);
  await settle();
  await settle();
  await settle();
  assert.deepEqual(
    now.files.map((one) => one.file),
    ["a.pdf", "b.pdf", "c.pdf"],
  );
  assert.deepEqual(alerts(host), ["At most 3 files."]);
  await close();
});

test("a field for the file of a command takes its rules from the service", async () => {
  const uploads: unknown[] = [];
  const api = serviceOf({
    files: {
      upload: async (command, input, given) => {
        uploads.push([command, input, given.name]);
        return { file: "f1", filename: given.name };
      },
    },
  });
  const { node, now } = filesOf({
    send: { command: "task.attach", input: "plan" },
    accept: undefined,
    maxBytes: undefined,
    max: 1,
  });
  const { host, close } = await show(node, api.client);
  const input = fieldOf(host, "Files");
  assert.equal(input.getAttribute("accept"), "application/pdf");
  // What is seen is a button of ours, in the language of the screen, and not the one of the browser.
  const face = one(input.parentElement as FakeElement, ".vui-button");
  assert.deepEqual([textOf(face), face.getAttribute("aria-hidden")], ["Choose a file", "true"]);
  assert.match(describedBy(input)[0]!, /^PDF · At most [^·]*[^h]$/);
  await choose(input, [file("big.pdf", "application/pdf", 1001)]);
  assert.match(alerts(host)[0]!, /Not sent/);
  assert.deepEqual(uploads, []);
  await press(host, "Remove: big.pdf");
  await choose(input, [file("a.pdf", "application/pdf", 1)]);
  await settle();
  assert.deepEqual(uploads, [["task.attach", "plan", "a.pdf"]]);
  assert.equal(now.files.length, 1);
  await close();
});

/** The links to the fields that are wrong. */
const listed = (host: FakeElement) => all(host, ".vui-summary").flatMap((box) => all(box, "a"));

// --- Around the fields --------------------------------------------------------------------------

test("a group of fields is a fieldset with a legend, and a form is sent without loading the page", async () => {
  let sent = 0;
  const { host, close } = await shown(
    h(
      lib.FormLayout,
      { title: "Agreement", onSubmit: () => sent++ },
      h(lib.FieldGroup, { title: "Where", help: "In words" }, "fields"),
    ),
  );
  const form = one(host, "form");
  assert.equal(nameOf(form), "Agreement");
  assert.equal(form.hasAttribute("novalidate"), true);
  const group = one(host, "fieldset");
  assert.equal(textOf(one(group, "legend")), "Where");
  assert.deepEqual(describedBy(group), ["In words"]);
  await submit(host);
  assert.equal(sent, 1);
  await close();
});

test("the errors of a form are listed with a way to each field, and have the keyboard at each try", async () => {
  function Page() {
    const [attempt, setAttempt] = useState(0);
    const [name, setName] = useState("");
    const errors = [
      ...(name ? [] : [{ id: "name", label: "Name", text: "Write one." }]),
      { id: "kind", label: "Kind", text: "Choose one." },
    ];
    return h(
      lib.FormLayout,
      { onSubmit: () => setAttempt((n) => n + 1) },
      h(lib.ErrorSummary, { errors: attempt ? errors : [], attempt }),
      h(lib.TextField, { id: "name", label: "Name", value: name, onChange: setName }),
      h(lib.RadioGroup, {
        id: "kind",
        label: "Kind",
        choices: colours,
        value: "green",
        onChange() {},
      }),
    );
  }
  const { host, close } = await shown(h(Page));
  assert.equal(host.querySelector(".vui-summary"), null);
  await submit(host);
  const box = one(host, ".vui-summary");
  assert.equal(nameOf(box), "These fields must be corrected");
  same(active(), box);
  assert.deepEqual(all(box, "a").map(textOf), ["Name: Write one.", "Kind: Choose one."]);
  const before = (globalThis as any).window.location.hash;
  await click(all(box, "a")[0]!);
  same(active(), fieldOf(host, "Name"));
  assert.equal((globalThis as any).window.location.hash, before);
  // In a group, the keyboard is at the one that is chosen.
  await click(all(box, "a")[1]!);
  same(active(), all(host, "input")[2]);
  await write(fieldOf(host, "Name"), "Ada");
  assert.deepEqual(listed(host).map(textOf), ["Kind: Choose one."]);
  await submit(host);
  same(active(), one(host, ".vui-summary"));
  await close();
});

test("the error below a field comes into sight with the field that gets the keyboard", async () => {
  const proto = Object.getPrototypeOf(dom.document.createElement("p")) as any;
  const seen: string[] = [];
  proto.scrollIntoView = function (this: FakeElement, { block }: { block: string }) {
    seen.push(`${this.localName} ${block} ${textOf(this)}`);
  };
  try {
    const fields = [{ input: "hours" }];
    const api = serviceOf({});
    const { host, close } = await show(h(lib.Form, { command: "task.create", fields }), api.client);
    await submit(host);
    same(active(), fieldOf(host, "Hours"));
    assert.deepEqual(seen, ["span nearest A value is needed.", "input nearest "]);
    await close();
  } finally {
    delete proto.scrollIntoView;
  }
});

test("a generated form with several errors lists them, and one with a single error does not", async () => {
  const fields = [{ input: "title" }, { input: "hours" }, { input: "note" }];
  const api = serviceOf({});
  const { host, close } = await show(h(lib.Form, { command: "task.create", fields }), api.client);
  await submit(host);
  assert.deepEqual(listed(host).map(textOf), [
    "Title: A value is needed.",
    "Hours: A value is needed.",
  ]);
  // The keyboard is at the first of them, as it is with one.
  same(active(), fieldOf(host, "Title"));
  await click(listed(host)[1]!);
  same(active(), fieldOf(host, "Hours"));
  await write(fieldOf(host, "Hours"), "3");
  // The list stays until the last one is corrected, and does not jump while the user writes.
  assert.deepEqual(listed(host).map(textOf), ["Title: A value is needed."]);
  await write(fieldOf(host, "Title"), "Paint");
  assert.equal(host.querySelector(".vui-summary"), null);
  await write(fieldOf(host, "Title"), "");
  await submit(host);
  assert.equal(host.querySelector(".vui-summary"), null);
  assert.equal(api.calls.command.length, 0);
  await close();
});

// --- Before it is lost --------------------------------------------------------------------------

const question = (host: FakeElement) => host.querySelector('[role="alertdialog"]');
const title = (host: FakeElement) => textOf(one(host, "h1"));
const screen = (name: string, node: () => ReactNode): ScreenDef => ({
  component: () => h(lib.Screen, { title: name }, node()),
  params: {},
});
const createTask = () =>
  h(lib.Form, { command: "task.create", fields: [{ input: "title" }, { input: "hours" }] });

test("a form that is left with typed values asks first, and what is typed stays when they stay", async () => {
  dom.open("#/home");
  const { host, close } = await showApp(
    { home: screen("Home", createTask), other: screen("Other", () => null) },
    serviceOf({}).client,
  );
  // Nothing is typed: nobody is asked.
  await act(async () => dom.go("#/other"));
  assert.equal(title(host), "Other");
  await act(async () => dom.go("#/home"));
  assert.equal(dom.closing(), false);

  await write(fieldOf(host, "Title"), "Paint");
  assert.equal(dom.closing(), true);
  await act(async () => dom.go("#/other"));
  assert.equal(title(host), "Home");
  assert.equal(dom.window.location.hash, "#/home");
  assert.equal(nameOf(question(host)!), "Leave without saving?");
  await press(host, "Stay");
  assert.equal(question(host), null);
  assert.equal(fieldOf(host, "Title").value, "Paint");
  assert.equal(title(host), "Home");

  await act(async () => dom.go("#/other"));
  await press(host, "Leave");
  assert.equal(title(host), "Other");
  assert.equal(dom.window.location.hash, "#/other");
  assert.equal(question(host), null);
  assert.equal(dom.closing(), false);
  await close();
  dom.open("");
});

test("the question comes with the button of the browser too, and the steps are as they were", async () => {
  dom.open("#/other");
  const { host, close } = await showApp(
    { home: screen("Home", createTask), other: screen("Other", () => null) },
    serviceOf({}).client,
  );
  await act(async () => dom.go("#/home"));
  await write(fieldOf(host, "Title"), "Paint");
  await act(async () => dom.back());
  assert.ok(question(host));
  assert.equal(dom.window.location.hash, "#/home");
  await press(host, "Stay");
  await act(async () => dom.back());
  await press(host, "Leave");
  assert.equal(title(host), "Other");
  assert.equal(dom.window.location.hash, "#/other");
  await close();
  dom.open("");
});

test("nobody is asked after a form is saved, or when what was typed is taken away again", async () => {
  dom.open("#/home");
  const api = serviceOf({
    command: (_name, { title }) => {
      if (title === "Taken") throw problem("TaskLocked", "Locked.");
      return undefined;
    },
  });
  const form = () =>
    h(lib.Form, {
      command: "task.create",
      fields: [{ input: "title" }, { input: "hours", initial: 1 }],
      after: () => ({ screen: "other" }),
    });
  const { host, close } = await showApp(
    { home: screen("Home", form), other: screen("Other", () => null) },
    api.client,
  );
  await write(fieldOf(host, "Title"), "Paint");
  await write(fieldOf(host, "Title"), "");
  assert.equal(dom.closing(), false);
  await write(fieldOf(host, "Title"), "Taken");
  await submit(host);
  await settle();
  // It failed: what is typed is still only here.
  assert.equal(dom.closing(), true);
  await write(fieldOf(host, "Title"), "Paint");
  await submit(host);
  await settle();
  // The way after the command is not stopped by what it has saved.
  assert.equal(question(host), null);
  assert.equal(title(host), "Other");
  await close();
  dom.open("");
});

test("a page of the app's own asks before its values are lost, also when a dialog is closed", async () => {
  dom.open("#/home");
  let left = 0;
  const api = serviceOf({});
  function Page() {
    const [text, setText] = useState("");
    const leaveIt = lib.useLeaveGuard(text !== "", null, "The note is not saved.");
    return h(
      "div",
      null,
      h(lib.TextField, { label: "Note", value: text, onChange: setText }),
      h(lib.Button, { label: "Close it", onClick: () => leaveIt(() => left++) }),
    );
  }
  const { host, close } = await showApp(
    { home: screen("Home", () => h(Page)), other: screen("Other", () => null) },
    api.client,
  );
  await press(host, "Close it");
  assert.equal(left, 1);
  await write(fieldOf(host, "Note"), "x");
  await press(host, "Close it");
  assert.equal(left, 1);
  assert.match(textOf(question(host)!), /The note is not saved\./);
  await press(host, "Leave");
  assert.equal(left, 2);
  await close();
  dom.open("");
});

test("nobody is asked about what a command of the page has saved, and what is typed later is kept", async () => {
  let answer = later();
  const api = serviceOf({ command: () => answer.promise });
  for (const way of ["other", "back"] as const) {
    dom.open("#/other");
    function Page() {
      const [text, setText] = useState("");
      const draft = lib.useCommand("task.touch", { name: "Draft" });
      const create = lib.useCommand(
        "task.create",
        { name: "New task" },
        way === "back" ? "back" : () => ({ screen: "other" }),
      );
      const [other, setOther] = useState("");
      lib.useLeaveGuard(text !== "", [draft, create]);
      // What this one guards is sent by nobody.
      lib.useLeaveGuard(other !== "", null, "The note is not saved.");
      return h(
        lib.FormLayout,
        { onSubmit: () => void create.send({ title: text }) },
        h(lib.TextField, { label: "Title", value: text, onChange: setText }),
        h(lib.TextField, { label: "Note", value: other, onChange: setOther }),
        h(lib.Button, { label: "Once more", onClick: () => void create.retry() }),
      );
    }
    const { host, close } = await showApp(
      { home: screen("Home", () => h(Page)), other: screen("Other", () => null) },
      api.client,
    );
    const finish = async (act: () => void) => {
      act();
      answer = later();
      await settle(5);
    };
    await act(async () => dom.go("#/home"));
    await write(fieldOf(host, "Title"), "twice");
    assert.equal(dom.closing(), true);
    await submit(host);
    // On its way it is not lost, and how it went is said wherever the user is.
    assert.equal(dom.closing(), false);
    const failed = answer;
    await finish(() => failed.reject(problem("TaskLocked", "Locked.")));
    // It failed: what is typed is only here.
    assert.equal(dom.closing(), true);
    // The same is sent once more, and not what was typed since.
    await write(fieldOf(host, "Title"), "twice, and more");
    await press(host, "Once more");
    assert.equal(dom.closing(), true);
    await write(fieldOf(host, "Title"), "twice");
    assert.equal(dom.closing(), false);
    // What is typed while it runs was not sent.
    await write(fieldOf(host, "Title"), "twice, later");
    const first = answer;
    await finish(() => first.resolve({ data: {}, invalidates: [] }));
    assert.equal(nameOf(question(host)!), "Leave without saving?");
    await press(host, "Stay");
    assert.equal(title(host), "Home");

    // Something else on the screen is still asked about.
    await write(fieldOf(host, "Note"), "x");
    await submit(host);
    const second = answer;
    await finish(() => second.resolve({ data: {}, invalidates: [] }));
    assert.match(textOf(question(host)!), /The note is not saved\./);
    await press(host, "Stay");
    await write(fieldOf(host, "Note"), "");

    await submit(host);
    const last = answer;
    await finish(() => last.resolve({ data: {}, invalidates: [] }));
    assert.equal(question(host), null);
    assert.equal(title(host), "Other");
    await close();
  }
  dom.open("");
});

test("what is typed after a command that leaves the user where they are is guarded as new", async () => {
  dom.open("#/home");
  function Page() {
    const [text, setText] = useState("");
    const create = lib.useCommand("task.create", { name: "New task" });
    lib.useLeaveGuard(text !== "", create);
    return h(
      lib.FormLayout,
      { onSubmit: async () => void ((await create.send({ title: text })) && setText("")) },
      h(lib.TextField, { label: "Title", value: text, onChange: setText }),
    );
  }
  const { host, close } = await showApp(
    { home: screen("Home", () => h(Page)) },
    serviceOf({}).client,
  );
  for (let round = 0; round < 2; round++) {
    await write(fieldOf(host, "Title"), "The same");
    assert.equal(dom.closing(), true);
    await submit(host);
    await settle(5);
    assert.equal(fieldOf(host, "Title").value, "");
    assert.equal(dom.closing(), false);
  }
  await close();
  dom.open("");
});

// --- Filters ------------------------------------------------------------------------------------

test("the filters that are set can be taken away one by one, or all at once", async () => {
  const api = serviceOf({
    view: (name) => ({
      items: name === "user.list" ? [{ id: "u1", name: "Ada" }] : [{ id: "t1", title: "Paint" }],
      page_info: { has_more: false, next_cursor: null },
    }),
  });
  const { host, close } = await show(
    h(lib.List, {
      view: "task.list",
      filters: [
        { param: "year", initial: 2027 },
        { param: "from", label: "Due from", initial: "2027-01-15" },
        {
          param: "owner",
          options: { view: "user.list", value: "id", label: "name" },
          initial: "u1",
        },
        "done",
      ],
      columns: [{ field: "title" }],
    }),
    api.client,
  );
  await settle(300);
  const set = () => all(host, ".vui-tag").map((tag) => textOf(one(tag, "span")));
  // The year is needed by the view, so it is not one to take away.
  assert.deepEqual(set(), ["Due from: Jan 15, 2027", "Owner: Ada"]);
  await write(fieldOf(host, "Done"), "true");
  await settle(300);
  assert.deepEqual(set(), ["Due from: Jan 15, 2027", "Owner: Ada", "Done: Yes"]);
  await press(host, "Remove: Due from: Jan 15, 2027");
  await settle(300);
  // The keyboard goes on to the next one.
  assert.equal(nameOf(active()), "Remove: Owner: Ada");
  assert.equal(fieldOf(host, "Due from").value, "");
  assert.deepEqual(api.asked("task.list").at(-1).params, { year: 2027, owner: "u1", done: true });
  await press(host, "Clear all");
  await settle(300);
  assert.deepEqual(set(), []);
  assert.deepEqual(api.asked("task.list").at(-1).params, { year: 2027 });
  await close();
});

test("on a narrow screen the filters are in a drawer, and what is set is still in sight", async () => {
  const window = (globalThis as any).window;
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  try {
    let removed = 0;
    const bar = (wrong: boolean) =>
      h(
        lib.FilterBar,
        { set: [{ key: "a", label: "Name", value: "Ada", onRemove: () => removed++ }], wrong },
        h(lib.TextField, { label: "Name", value: "Ada", onChange() {} }),
      );
    const { host, close, render } = await shown(bar(false));
    assert.equal(all(host, "label").length, 0);
    assert.equal(textOf(one(host, ".vui-tag")), "Name: Ada");
    const opener = buttonOf(host, "Filters (1)");
    await click(opener);
    assert.equal(nameOf(one(host, "dialog")), "Filters");
    same(active(), fieldOf(host, "Name"));
    await press(host, "Show the list");
    assert.equal(host.querySelector("dialog"), null);
    same(active(), opener);
    await press(host, "Remove: Name: Ada");
    assert.equal(removed, 1);
    await render(
      h(lib.Provider, { client: serviceOf({}).client, meta, ui, screens: {} }, bar(true)),
    );
    assert.match(alerts(host)[0]!, /One of the filters/);
    await close();
  } finally {
    delete window.matchMedia;
  }
});

// --- On the clipboard ---------------------------------------------------------------------------

test("a text is copied, and is shown to be copied by hand when the browser says no", async () => {
  const copied: string[] = [];
  const { navigator } = globalThis as any;
  let allowed = true;
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        if (!allowed) throw new Error("NotAllowedError");
        copied.push(text);
      },
    },
  });
  const { host, close } = await shown(h(lib.CopyButton, { text: () => "1234" }));
  await press(host, "Copy");
  assert.deepEqual(copied, ["1234"]);
  assert.equal(textOf(one(host, '[role="status"]')), "Copied");
  allowed = false;
  await press(host, "Copy");
  assert.match(alerts(host)[0]!, /could not be copied/);
  const field = one(host, "input");
  assert.equal(field.value, "1234");
  same(active(), field);
  await close();
  delete navigator.clipboard;
});

// --- The example in docs/own-screens.md ---------------------------------------------------------

test("the screen in docs/own-screens.md works against a real service, and sends no half a date", async () => {
  const { NewTask } = await exampleOf("own-screens.md", "export function NewTask");
  const t = createTestApp();
  const user = t.seed("User", { name: "Anna", email: "anna@example.com" });
  const project = t.seed("Project", { name: "Garden", private: false, created_by_id: user.id });
  const caller = t.as({ id: user.id, role: "member", client: "web" });
  // As gen/client.ts has it: what is refused is thrown.
  const answer = async (reply: Promise<any>) => {
    const got = await reply;
    if (!got.ok) throw Object.assign(new Error(got.detail), got);
    return got;
  };
  let down = true;
  const api = serviceOf({
    view: (name, body) => {
      if (down) throw new TypeError("fetch failed");
      return answer(caller.view(name as never, body));
    },
    command: (name, input) =>
      answer(caller.command(name as never, JSON.parse(JSON.stringify(input)) as never)),
  });
  dom.open("#/new");
  const { host, close } = await showApp(
    {
      new: { component: NewTask, params: {} },
      home: screen("Home", () => null),
      projects: screen("Projects", () => null),
    },
    api.client,
  );
  await settle(20);
  assert.equal(dom.closing(), false);
  // A list that could not be read says so, and does not look empty.
  assert.match(alerts(host).join(), /^The service did not answer\./);
  down = false;
  await press(host, "Try again");
  await settle(20);
  assert.deepEqual(alerts(host), []);
  const field = fieldOf(host, "Project");
  await act(async () => field.focus());
  await key("ArrowDown");
  assert.deepEqual(all(host, '[role="option"]').map(textOf), ["Garden"]);
  await act(async () => all(host, '[role="option"]')[0]!.click());
  await submit(host);
  await write(fieldOf(host, "Title"), "Half date");
  // What is typed is not lost without a question.
  await act(async () => dom.go("#/home"));
  assert.equal(nameOf(question(host)!), "Leave without saving?");
  await press(host, "Stay");
  await write(fieldOf(host, "Due"), "01/31");
  await submit(host);
  await settle(20);
  assert.equal(api.calls.command.length, 0);
  assert.match(textOf(one(host, ".vui-summary")), /Due: /);
  await click(one(one(host, ".vui-summary"), "a"));
  same(active(), fieldOf(host, "Due"));
  await write(fieldOf(host, "Due"), "01/31/2027");
  await submit(host);
  await settle(20);
  assert.deepEqual(api.calls.command[0]!.input, {
    project_id: project.id,
    title: "Half date",
    due_on: "2027-01-31",
  });
  const rows = await answer(
    caller.view("task.list", { params: { project_id: project.id } } as never),
  );
  assert.equal(rows.items[0].due_on, "2027-01-31");
  // It is saved: the command leads on, and nobody is asked.
  assert.equal(question(host), null);
  assert.equal(title(host), "Projects");
  await close();
  dom.open("");
  t.close();
});
