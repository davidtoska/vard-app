// The components for what is not in a document: what opens above the page, the small ones, what is
// said to the user, and the catalogue that shows all of them. How they are shown by React without
// a browser is in ui-dom.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement, Fragment, type ReactElement, type ReactNode, useState } from "react";
import { createServer } from "vite";
import type { UiClient } from "../ui-react/context.tsx";
import { menuKey, type ServiceMeta, withOwnScreens } from "../ui-react/core.ts";
import { placeOf } from "../ui-react/layers.ts";
import { fill, WORDS, wordsFor } from "../ui-react/words.ts";
import type { Entry } from "./catalogue/entries.tsx";
import { type FakeElement, fire, installDom, textOf, typeIn } from "./ui-dom.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const dom = installDom();
let createRoot: typeof import("react-dom/client").createRoot;
let lib: typeof import("../ui-react/components.tsx");
let Provider: typeof import("../ui-react/context.tsx").Provider;
let catalogue: { entries: Entry[]; Alone: any };
let appLib: typeof lib;
let App: typeof import("./fixtures/tasks/gen/ui/app.tsx").App;
let made: typeof import("./catalogue/service.ts");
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
  const load = (file: string) => vite.ssrLoadModule(join(root, file)) as Promise<any>;
  lib = await load("ui-react/components.tsx");
  ({ Provider } = await load("ui-react/context.tsx"));
  catalogue = await load("test/catalogue/entries.tsx");
  ({ App } = await load("test/fixtures/tasks/gen/ui/app.tsx"));
  // An app has its own copy of the components.
  appLib = await load("test/fixtures/tasks/gen/ui/lib/components.tsx");
  made = await load("test/catalogue/service.ts");
});
after(() => stop());

const h = createElement as (
  type: any,
  props?: object | null,
  ...children: ReactNode[]
) => ReactElement;
const css = readFileSync(join(root, "ui-react/ui.css"), "utf8").replaceAll("\r\n", "\n");

const settle = (ms = 0) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
async function mount(node: ReactNode) {
  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const reactRoot = createRoot(host as unknown as Element);
  await act(async () => reactRoot.render(node));
  const close = async () => {
    await act(async () => reactRoot.unmount());
    dom.document.body.removeChild(host);
  };
  return { host, close };
}
/** Components that need no service, as a page without one shows them. */
const base = (...children: ReactNode[]) => mount(h(lib.UiBase, null, ...children));

const meta: ServiceMeta = {
  types: { Status: { values: ["todo", "done"] }, Role: { values: ["a", "b"] } },
  views: {
    "task.list": {
      entity: "Task",
      params: {},
      fields: {
        id: { type: "uuid" },
        title: { type: "string" },
        status: { type: "Status", nullable: true },
        roles: { type: "Role", array: true },
      },
    },
  },
  commands: {
    "task.touch": { input: {} },
    "task.close": { input: { version: { type: "int" } } },
    "task.edit": { input: { title: { type: "string" } } },
  },
};
const ui = {
  name: "Tasks",
  languages: ["en", "nb"],
  start: "home",
  enums: { Status: { todo: "To do", done: "Done" } },
};
const page = (items: object[]) => ({ items, page_info: { has_more: false, next_cursor: null } });
const clientOf = (rows: object[], command: (name: string, input: any) => unknown = () => null) => {
  const sent: string[] = [];
  const client = {
    view: async () => page(rows),
    command: async (name: string, input: any) => {
      sent.push(name);
      return (await command(name, input)) ?? { data: {}, invalidates: [] };
    },
    options: { list: async () => ({ items: [] }) },
    files: {},
  } as unknown as UiClient;
  return { client, sent };
};
const withService = async (node: ReactNode, client: UiClient) => {
  const shown = await mount(h(Provider, { client, meta, ui, screens: {} }, node));
  await settle();
  return shown;
};

const all = (host: FakeElement, selector: string) => host.querySelectorAll(selector);
const one = (host: FakeElement, selector: string) => {
  const found = host.querySelector(selector);
  if (!found) assert.fail(`Nothing matches ${selector} in ${host.outerHTML}`);
  return found;
};
/** What an element is called, the way a screen reader finds it. */
const nameOf = (element: FakeElement) => {
  const by = element.getAttribute("aria-labelledby");
  if (by) {
    const named = by.split(" ").map((id) => textOf(dom.document.getElementById(id)));
    return named.every(Boolean) ? named.join(" ") : "";
  }
  return element.getAttribute("aria-label") ?? textOf(element);
};
const describedBy = (element: FakeElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => textOf(dom.document.getElementById(id)));
const buttonOf = (host: FakeElement, name: string) => {
  const found = all(host, "button").find((button) => nameOf(button) === name);
  if (!found) assert.fail(`No button "${name}" in ${host.outerHTML}`);
  return found;
};
const click = (element: FakeElement) =>
  act(async () => {
    element.focus();
    element.click();
  });
const press = (host: FakeElement, name: string) => click(buttonOf(host, name));
/** A key, where the keyboard is. */
const key = (name: string, init: object = {}) =>
  act(async () => fire(dom.document.activeElement, "keydown", { key: name, ...init }));
const active = () => dom.document.activeElement as FakeElement;
const same = (found: unknown, wanted: unknown) =>
  assert.ok(found === wanted, `Found ${String((found as FakeElement)?.outerHTML ?? found)}`);

// --- Words --------------------------------------------------------------------------------------

test("every word is there in English and in Norwegian, with the same values in it", () => {
  const { en, nb } = WORDS;
  assert.deepEqual(Object.keys(nb).sort(), Object.keys(en).sort());
  const values = (word: string) => [...word.matchAll(/\{\w+\}/g)].map(String).sort();
  for (const name of Object.keys(en) as (keyof typeof en)[]) {
    if (name === "codes") continue;
    assert.ok(en[name].trim() && nb[name].trim(), name);
    assert.deepEqual(values(nb[name]), values(en[name]), name);
  }
  // A component says nothing that is not a word of both.
  for (const file of readdirSync(join(root, "ui-react")).filter((name) => name.endsWith(".tsx"))) {
    const text = readFileSync(join(root, "ui-react", file), "utf8");
    for (const [, word] of text.matchAll(/\bwords\.(?!tsx?\b)(\w+)/g)) {
      assert.ok(Object.hasOwn(en, word!), `${file} says ${word}`);
    }
  }
});

test("an application gives the words of a language, and tsc names one that is missing", async () => {
  const german = Object.fromEntries(
    Object.entries(WORDS.en).map(([name, word]) => [name, name === "codes" ? {} : `de ${word}`]),
  ) as typeof WORDS.en;
  assert.equal(wordsFor("de-AT", { de: german }).cancel, "de Cancel");
  // Another word for one language leaves the others.
  const own = { en: { ...WORDS.en, submit: "Store" } };
  assert.deepEqual([wordsFor("en", own).submit, wordsFor("nb", own).submit], ["Store", "Lagre"]);
  assert.equal(fill("{n} of {total}", { n: 1 }), "1 of {total}");

  const { client } = clientOf([]);
  const german_ui = { ...ui, languages: ["de"] };
  const { host, close } = await mount(
    h(
      Provider,
      { client, meta, ui: german_ui, screens: {}, words: { de: german } },
      h(lib.Form, { command: "task.edit", fields: [{ input: "title" }] }),
      h(lib.Spinner),
    ),
  );
  assert.equal(textOf(one(host, '[type="submit"]')), "de Save");
  assert.equal(textOf(one(host, '[role="status"]')), "de Loading…");
  await close();

  const { cancel: _, ...short } = WORDS.en;
  const found = compile({
    "words.ts": `import type { Words } from "../../ui-react/words.ts";\nexport const de: Words = ${JSON.stringify(short)};\n`,
  });
  assert.match(found, /Property 'cancel' is missing/);
});

/** What tsc says of some files that stand beside the tests. */
function compile(files: Record<string, string>): string {
  const out = mkdtempSync(join(root, "test/.ui-types-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text);
    writeFileSync(
      join(out, "tsconfig.json"),
      JSON.stringify({ extends: "../../tsconfig.json", include: ["./*"] }),
    );
    const tsc = spawnSync(
      process.execPath,
      [join(root, "node_modules/typescript/bin/tsc"), "-p", out],
      { encoding: "utf8" },
    );
    assert.ok(tsc.stdout !== "" || tsc.status === 0, `${tsc.status} ${tsc.stderr}`);
    return tsc.stdout;
  } finally {
    rmSync(out, { recursive: true });
  }
}

const doc = (name: string) =>
  readFileSync(join(root, "docs", name), "utf8").replaceAll("\r\n", "\n");
const examplesOf = (text: string) =>
  [...text.matchAll(/```tsx\n([\s\S]*?)```/g)].map(([, code]) => code!);

test("each example in docs/components.md compiles, and every component has one", () => {
  const examples = examplesOf(doc("components.md"));
  assert.ok(examples.length > 10);
  const files = Object.fromEntries(
    examples.map((code, n) => [
      `example${n}.tsx`,
      code.replaceAll("../gen/ui/lib/components.tsx", "../../ui-react/components.tsx"),
    ]),
  );
  assert.equal(compile(files), "");
  const used = examples.join("\n");
  for (const { of, name } of catalogue.entries) {
    // What the document has is described by vard-ui/1, and is written by the generator.
    if (DOCUMENT.includes(name)) continue;
    for (const component of of) assert.match(used, new RegExp(`\\b${component}\\b`), component);
  }
});

test("the files in docs/own-screens.md compile together, against a generated app", () => {
  const files = Object.fromEntries(
    examplesOf(doc("own-screens.md")).map((code) => [
      code.match(/^\/\/ web\/(\S+)/)![1]!,
      code.replaceAll("../gen/", "../fixtures/tasks/gen/"),
    ]),
  );
  assert.deepEqual(Object.keys(files), ["NewTask.tsx", "screens.ts", "App.tsx"]);
  // An app has this in web/env.d.ts, for the style sheet that app.tsx imports.
  files["env.d.ts"] = 'declare module "*.css";\n';
  assert.equal(compile(files), "");
});

test("the list in docs/components.md has every export once, and says which ones gen writes", () => {
  const text = doc("components.md");
  const lines = [...text.matchAll(/^\| (`.*?) \| (.+?) \|(.*?)\| ?(\w*) ?\|$/gm)];
  const listed = lines.flatMap(([, names, , , by]) =>
    [...names!.matchAll(/`(\w+)`/g)].map(([, name]) => [name!, by!] as const),
  );
  assert.deepEqual(listed.map(([name]) => name).sort(), Object.keys(lib).sort());
  for (const [name, by] of listed) assert.ok(["written", "inside", ""].includes(by), name);

  // What is written is what src/ui.ts can import in a screen or in app.tsx.
  const writer = readFileSync(join(root, "src/ui.ts"), "utf8");
  for (const [name, by] of listed) {
    if (by === "written") assert.match(writer, new RegExp(`\\b${name}\\b`), name);
  }
  const screens = join(root, "test/fixtures/tasks/gen/ui/screens");
  const imported = readdirSync(screens).flatMap((file) =>
    [
      ...readFileSync(join(screens, file), "utf8").matchAll(
        /import \{([^}]*)\} from "\.\.\/lib\/components\.tsx"/g,
      ),
    ].flatMap(([, names]) => names!.split(",").map((name) => name.trim())),
  );
  const written = new Set(listed.filter(([, by]) => by === "written").map(([name]) => name));
  assert.ok(imported.length > 5);
  for (const name of imported) {
    if (name && !name.startsWith("type ")) assert.ok(written.has(name), name);
  }
});
const DOCUMENT = ["app", "list", "detail", "form", "action", "group", "tabs", "text", "link"];
DOCUMENT.push("failure");

// --- The base, and screens of the application's own ----------------------------------------------

test("a component without data needs only the base, and one with data says what it needs", async () => {
  const { host, close } = await base(h(lib.Button, { label: { en: "Save", nb: "Lagre" } }));
  assert.equal(nameOf(one(host, "button")), "Save");
  await close();
  const nb = await mount(
    h(lib.UiBase, { language: "nb" }, h(lib.Button, { label: { en: "Save", nb: "Lagre" } })),
  );
  assert.equal(nameOf(one(nb.host, "button")), "Lagre");
  assert.equal(one(nb.host, ".vui-app").getAttribute("lang"), "nb");
  await nb.close();

  const quiet = mock.method(console, "error", () => {});
  const nowhere = h(lib.Button, { label: "Save" });
  await assert.rejects(mount(nowhere), /inside <UiBase> or <VardUi>/);
  const list = h(lib.List, { view: "task.list", columns: [] });
  await assert.rejects(base(list), /must be inside <VardUi>/);
  quiet.mock.restore();
});

test("an application adds screens of its own, and a name that is taken is an error", async () => {
  const { client } = clientOf([]);
  const screen = (title: string, from = lib) => ({
    component: () => h(from.Screen, { title }, null),
    params: {},
  });
  const props = {
    client,
    meta,
    ui: { ...ui, navigation: [{ screen: "home", label: "Home" }] },
    screens: { home: screen("Home") },
    ownScreens: { report: screen("Report") },
    ownNavigation: [{ screen: "report", label: { en: "Report", nb: "Rapport" } }],
  };
  const { host, close } = await mount(h(lib.VardUi, props));
  const menu = all(one(host, "nav"), "a");
  assert.deepEqual(
    menu.map((a) => [textOf(a), a.getAttribute("href")]),
    [
      ["Home", "#/home"],
      ["Report", "#/report"],
    ],
  );
  await act(async () => dom.go("#/report"));
  assert.equal(textOf(one(host, "h1")), "Report");
  assert.equal(menu[1]!.getAttribute("aria-current"), "page");
  await act(async () => dom.go(""));
  await close();

  // The generated App gives on what it is given, beside the screens of the document.
  const generated = await mount(
    h(App, {
      client,
      language: "nb",
      screens: { report: screen("Report", appLib) },
      navigation: [{ screen: "report", label: { en: "Report", nb: "Rapport" } }],
      words: { nb: { ...WORDS.nb, skip: "Hopp" } },
    }),
  );
  await settle(5);
  const links = all(one(generated.host, "nav"), "a");
  assert.ok(links.length > 1);
  assert.equal(textOf(links.at(-1)!), "Rapport");
  assert.equal(textOf(one(generated.host, ".vui-skip")), "Hopp");
  await act(async () => dom.go("#/report"));
  assert.equal(textOf(one(generated.host, "h1")), "Report");
  await act(async () => dom.go(""));
  await generated.close();

  const given = { home: { params: {} }, task: { params: { task_id: "uuid" } } };
  const more = (own: object, navigation: { screen: string }[] = []) =>
    withOwnScreens({}, given, own as typeof given, navigation);
  assert.throws(() => more({ home: { params: {} } }), /The name "home" is taken/);
  assert.throws(() => more({ "a/b": { params: {} } }), /cannot be the name of a screen/);
  assert.throws(() => more({}, [{ screen: "nowhere" }]), /no screen with that name/);
  assert.throws(() => more({}, [{ screen: "task" }]), /needs params/);
});

// --- What opens above the page -------------------------------------------------------------------

/** A button that opens something, which is open until it asks to be closed. */
function Opens({ show }: { show: (open: boolean, close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return h(
    "div",
    null,
    h(lib.Button, { label: "Open", onClick: () => setOpen(true) }),
    show(open, () => setOpen(false)),
  );
}

test("a dialog has its title as its name, takes the keyboard, keeps it, and gives it back", async () => {
  const { host, close } = await base(
    h(Opens, {
      show: (open: boolean, close: () => void) =>
        h(
          lib.Dialog,
          { open, onClose: close, title: "The task", actions: h(lib.Button, { label: "Last" }) },
          h("h4", null, "x"),
          h("input", { id: "first" }),
          h(lib.Card, { title: "Inside" }, null),
        ),
    }),
  );
  assert.ok(!host.querySelector("dialog"));
  await press(host, "Open");
  const dialog = one(host, "dialog");
  assert.deepEqual(
    [nameOf(dialog), dialog.getAttribute("aria-modal"), dialog.open],
    ["The task", "true", true],
  );
  assert.equal(dialog.getAttribute("class"), "vui-dialog vui-size-normal");
  // The first field, and not the button that closes it.
  same(active(), one(dialog, "input"));
  // A heading in it is one level below its title.
  assert.equal(textOf(one(dialog, "h3")), "Inside");
  // Tab goes round in it.
  buttonOf(dialog, "Last").focus();
  await key("Tab");
  same(active(), buttonOf(dialog, "Close"));
  await key("Tab", { shiftKey: true });
  same(active(), buttonOf(dialog, "Last"));
  // From something that is no stop, such as a list of what is wrong, it goes on from there.
  const middle = one(dialog, "h4");
  middle.setAttribute("tabindex", "-1");
  for (const shiftKey of [false, true]) {
    await act(async () => middle.focus());
    const event = fire(middle, "keydown", { key: "Tab", shiftKey });
    assert.equal(event.defaultPrevented, false);
    same(active(), middle);
  }

  const openButton = buttonOf(host, "Open");
  for (const leave of [
    () => key("Escape"),
    () => press(one(host, "dialog"), "Close"),
    () => act(async () => void fire(one(host, "dialog"), "click")),
    () => act(async () => void fire(one(host, "dialog"), "cancel")),
  ]) {
    if (!host.querySelector("dialog")) await press(host, "Open");
    await leave();
    assert.ok(!host.querySelector("dialog"));
    same(active(), openButton);
  }
  await close();
});

test("a dialog is not closed by a press that began in it, by a field for a file, or by a key of its own", async () => {
  const { host, close } = await base(
    h(Opens, {
      show: (open: boolean, close: () => void) =>
        h(
          lib.Dialog,
          { open, onClose: close, title: "T", closeOnOutside: true },
          h("input", { type: "file" }),
          h("p", { onKeyDown: (event: Event) => event.preventDefault() }, "text"),
        ),
    }),
  );
  await press(host, "Open");
  const dialog = one(host, "dialog");
  // A text is marked from inside the dialog to outside it: the browser says "click" outside.
  await act(async () => {
    fire(one(dialog, "p"), "pointerdown");
    fire(dialog, "click");
  });
  assert.ok(host.querySelector("dialog"));
  // No file was chosen: the field says "cancel", and that goes up through the dialog.
  await act(async () => void fire(one(dialog, "input"), "cancel"));
  assert.ok(host.querySelector("dialog"));
  // What is inside used the key itself.
  await act(async () => void fire(one(dialog, "p"), "keydown", { key: "Escape" }));
  assert.ok(host.querySelector("dialog"));
  // The key belongs to the one who writes the letters.
  await key("Escape", { isComposing: true });
  assert.ok(host.querySelector("dialog"));
  await act(async () => {
    fire(dialog, "pointerdown");
    fire(dialog, "click");
  });
  assert.ok(!host.querySelector("dialog"));
  await close();

  const kept = await base(
    h(lib.Dialog, { open: true, onClose: () => assert.fail(), title: "T", closeOnOutside: false }),
  );
  await act(async () => void fire(one(kept.host, "dialog"), "click"));
  // Without a field the keyboard is at the title, so that it is read from there.
  same(active(), one(kept.host, "h2"));
  await kept.close();
});

test("several layers close one at a time, the one on top first", async () => {
  const closed: string[] = [];
  function Two() {
    const [asks, setAsks] = useState(false);
    const [open, setOpen] = useState(true);
    return h(
      lib.Dialog,
      {
        open,
        onClose: () => {
          closed.push("dialog");
          setOpen(false);
        },
        title: "Outer",
      },
      h(lib.Button, { label: "Delete", onClick: () => setAsks(true) }),
      h(lib.MenuButton, { label: "More", items: [{ label: "Copy", onSelect() {} }] }),
      h(lib.ConfirmDialog, {
        open: asks,
        title: "Delete",
        text: "Sure?",
        onConfirm() {},
        onCancel: () => {
          closed.push("question");
          setAsks(false);
        },
      }),
    );
  }
  const { host, close } = await base(h(Two));
  await press(host, "Delete");
  assert.equal(all(host, "dialog").length, 2);
  // Tab belongs to the question, and not to the dialog below it.
  await key("Tab");
  // A key that is held down closes one.
  await key("Escape");
  await key("Escape", { repeat: true });
  assert.deepEqual(closed, ["question"]);
  same(active(), buttonOf(host, "Delete"));
  // A press outside closes the menu, and the same press does not close the dialog.
  await press(host, "More");
  assert.ok(host.querySelector('[role="menu"]'));
  await act(async () => {
    fire(one(host, "dialog"), "pointerdown");
    fire(one(host, "dialog"), "click");
  });
  assert.ok(!host.querySelector('[role="menu"]'));
  assert.deepEqual(closed, ["question"]);
  await press(host, "More");
  await key("Escape");
  assert.ok(!host.querySelector('[role="menu"]'));
  same(active(), buttonOf(host, "More"));
  await key("Escape");
  assert.deepEqual(closed, ["question", "dialog"]);
  await close();
});

test("a list of choices in a dialog closes before the dialog", async () => {
  const client = made.madeUpClient(0);
  const { host, close } = await mount(
    h(
      Provider,
      { client, meta: made.meta, ui: made.ui, screens: {} },
      h(Opens, {
        show: (open: boolean, close: () => void) =>
          h(
            lib.Dialog,
            { open, onClose: close, title: "T" },
            h(lib.Form, {
              command: "task.create",
              fields: [
                { input: "user_id", options: { view: "user.list", value: "id", label: "name" } },
              ],
            }),
          ),
      }),
    ),
  );
  await press(host, "Open");
  await settle(5);
  const field = one(host, '[role="combobox"]');
  field.focus();
  await key("ArrowDown");
  assert.ok(host.querySelector('[role="listbox"]'));
  await key("Escape");
  assert.ok(!host.querySelector('[role="listbox"]'));
  assert.ok(host.querySelector("dialog"));
  await key("Escape");
  assert.ok(!host.querySelector("dialog"));
  await close();
});

test("a drawer is a dialog at a side, and a question says what its answers do", async () => {
  const answers: string[] = [];
  const { host, close } = await base(
    h(lib.Drawer, { open: true, onClose() {}, title: "Filters", side: "start", size: "small" }),
  );
  assert.equal(
    one(host, "dialog").getAttribute("class"),
    "vui-dialog vui-drawer vui-at-start vui-size-small",
  );
  assert.equal(nameOf(one(host, "dialog")), "Filters");
  await close();

  const question = (busy: boolean) =>
    h(lib.ConfirmDialog, {
      open: true,
      title: "Delete",
      text: "Delete the task?",
      confirmLabel: "Delete it",
      cancelLabel: "Keep it",
      emphasis: "danger",
      busy,
      onConfirm: () => answers.push("yes"),
      onCancel: () => answers.push("no"),
    });
  const asked = await base(question(false));
  const dialog = one(asked.host, "dialog");
  assert.deepEqual(
    [dialog.getAttribute("role"), nameOf(dialog), describedBy(dialog)],
    ["alertdialog", "Delete", ["Delete the task?"]],
  );
  same(active(), buttonOf(dialog, "Keep it"));
  await press(dialog, "Delete it");
  await press(dialog, "Keep it");
  await key("Escape");
  assert.deepEqual(answers, ["yes", "no", "no"]);
  await asked.close();
  const waits = await base(question(true));
  await press(waits.host, "Delete it");
  assert.equal(answers.length, 3);
  assert.equal(buttonOf(waits.host, "Delete it").getAttribute("aria-busy"), "true");
  await waits.close();
});

test("a popover is beside its button, and closes when the user goes on", async () => {
  const { host, close } = await base(
    h(lib.Popover, {
      label: "Share",
      title: "Share the list",
      children: (done: () => void) => h(lib.Button, { label: "Copy", onClick: done }),
    }),
    h(lib.Button, { label: "Other" }),
  );
  const button = buttonOf(host, "Share");
  assert.deepEqual(
    [button.getAttribute("aria-haspopup"), button.getAttribute("aria-expanded")],
    ["dialog", "false"],
  );
  await click(button);
  const panel = one(host, '[role="dialog"]');
  assert.equal(nameOf(panel), "Share the list");
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.equal(button.getAttribute("aria-controls"), panel.id);
  same(active(), buttonOf(panel, "Copy"));
  // What is in it closes it, and the keyboard is back.
  await press(panel, "Copy");
  assert.ok(!host.querySelector('[role="dialog"]'));
  same(active(), button);
  // A press on the button is not one outside: it closes what it opened, and does not open it again.
  await click(button);
  await act(async () => void fire(button, "pointerdown"));
  assert.ok(host.querySelector('[role="dialog"]'));
  await click(button);
  assert.ok(!host.querySelector('[role="dialog"]'));
  // A press outside, and the keyboard that goes on to something else.
  await click(button);
  await act(async () => void fire(buttonOf(host, "Other"), "pointerdown"));
  assert.ok(!host.querySelector('[role="dialog"]'));
  await click(button);
  await act(async () => {
    const other = buttonOf(host, "Other");
    const from = active();
    // As a browser does it: nothing has the keyboard while it is told that it is on its way.
    from.blur();
    fire(from, "focusout", { relatedTarget: other });
    assert.ok(active() === dom.document.body, "The keyboard is fetched back");
    other.focus();
  });
  assert.ok(!host.querySelector('[role="dialog"]'));
  same(active(), buttonOf(host, "Other"));
  await close();
});

test("a tooltip is shown on hover and focus, is closed by Escape, and is never the only one that says it", async () => {
  const { host, close } = await base(
    h(lib.Tooltip, { text: "It is sent to everyone." }, h(lib.Button, { label: "Send" })),
    h(lib.IconButton, { icon: "edit", label: { en: "Edit", nb: "Endre" } }),
  );
  const button = buttonOf(host, "Send");
  const tip = one(host, '[role="tooltip"]');
  const shown = () => !(tip.getAttribute("class") ?? "").includes("vui-hidden");
  // A screen reader has the text whether it is shown or not.
  assert.deepEqual([shown(), describedBy(button)], [false, ["It is sent to everyone."]]);
  button.focus();
  await act(async () => void fire(button, "focusin"));
  assert.equal(shown(), true);
  await key("Escape");
  assert.equal(shown(), false);
  // The pointer rests on it, and may be moved onto the text.
  const around = tip.parentNode as FakeElement;
  const over = (type: string, from: unknown, to: unknown) =>
    act(
      async () => void fire(from as FakeElement, type, { relatedTarget: to, pointerType: "mouse" }),
    );
  await over("pointerover", around, null);
  assert.equal(shown(), false);
  await settle(450);
  assert.equal(shown(), true);
  await over("pointerout", around, tip);
  await settle(200);
  assert.equal(shown(), true);
  await over("pointerout", around, dom.document.body);
  await settle(200);
  assert.equal(shown(), false);

  // The name of a button with an icon is its label, which is not read twice.
  const icon = buttonOf(host, "Edit");
  assert.deepEqual([icon.getAttribute("aria-label"), describedBy(icon)], ["Edit", []]);
  assert.equal(all(host, '[role="tooltip"]')[1]!.getAttribute("aria-hidden"), "true");
  await close();
});

test("the keys of a menu: the arrows go round, Home, End, and the first letter", () => {
  const labels = ["Edit", "Copy", "archive", "Cut"];
  const from = (index: number, name: string) => menuKey(name, index, labels);
  assert.deepEqual([from(3, "ArrowDown"), from(0, "ArrowUp"), from(-1, "ArrowDown")], [0, 3, 0]);
  assert.deepEqual([from(2, "Home"), from(0, "End")], [0, 3]);
  assert.deepEqual([from(0, "c"), from(1, "C"), from(3, "c"), from(0, "a")], [1, 3, 1, 2]);
  assert.deepEqual(
    [from(0, "x"), from(0, "Enter"), from(0, " "), menuKey("a", 0, [])],
    [null, null, null, null],
  );
});

test("a menu is moved in by the keyboard, and an item that cannot be used says why", async () => {
  const done: string[] = [];
  const items = [
    { label: "Edit", icon: "edit", onSelect: () => done.push("edit") },
    { label: "History", to: { screen: "history", params: { id: "1" } } },
    "separator",
    { label: "Archive", disabled: "The month is closed.", onSelect: () => done.push("archive") },
    { label: "Delete", emphasis: "danger", onSelect: () => done.push("delete") },
  ];
  const { host, close } = await base(
    h(lib.MenuButton, { label: "More", iconOnly: true, items }),
    h(lib.Button, { label: "After" }),
  );
  const button = buttonOf(host, "More");
  assert.deepEqual(
    [button.getAttribute("aria-haspopup"), button.getAttribute("aria-expanded")],
    ["menu", "false"],
  );
  button.focus();
  await key("ArrowDown");
  const menu = one(host, '[role="menu"]');
  assert.equal(nameOf(menu), "More");
  const found = all(menu, '[role="menuitem"]');
  assert.deepEqual(found.map(nameOf), ["Edit", "History", "Archive", "Delete"]);
  assert.equal(all(menu, "hr").length, 1);
  assert.equal(found[1]!.getAttribute("href"), "#/history?id=1");
  assert.match(found[3]!.getAttribute("class")!, /vui-danger/);
  same(active(), found[0]);
  await key("ArrowUp");
  same(active(), found[3]);
  await key("h");
  same(active(), found[1]);
  // The keyboard can be at an item that cannot be used: then the reason is read.
  await key("ArrowDown");
  same(active(), found[2]);
  assert.deepEqual(
    [found[2]!.getAttribute("aria-disabled"), describedBy(found[2]!)],
    ["true", ["The month is closed."]],
  );
  await click(found[2]!);
  assert.deepEqual(done, []);
  assert.ok(host.querySelector('[role="menu"]'));
  await key("End");
  await click(active());
  assert.deepEqual(done, ["delete"]);
  assert.ok(!host.querySelector('[role="menu"]'));
  same(active(), button);
  // The arrow up opens it at its end. Tab closes it, and goes on from the button.
  await key("ArrowUp");
  assert.equal(nameOf(active()), "Delete");
  const tab = await key("Tab");
  assert.equal(tab.defaultPrevented, false);
  assert.ok(!host.querySelector('[role="menu"]'));
  same(active(), button);
  await close();
});

test("a layer is on the side with room, and never outside the window", () => {
  const window = { width: 400, height: 600 };
  const size = { width: 200, height: 100 };
  const at = (left: number, top: number, how = {}) =>
    placeOf({ left, right: left + 50, top, bottom: top + 30 }, size, window, how);
  assert.deepEqual(at(10, 10), { left: 10, top: 44, bottom: null, maxHeight: 548 });
  // At the bottom it goes above. At the right edge it is moved in.
  assert.deepEqual(at(340, 560), { left: 192, top: null, bottom: 44, maxHeight: 548 });
  assert.equal(at(300, 10, { align: "end" }).left, 150);
  assert.equal(at(20, 10, { align: "center" }).left, 8);
  assert.equal(at(100, 300, { above: true }).bottom, 304);
  assert.equal(at(100, 20, { above: true }).top, 54);
  // A list is as wide as its field, and takes no more height than it is given.
  assert.deepEqual(at(10, 10, { sameWidth: true, most: 320 }), {
    left: 10,
    top: 44,
    bottom: null,
    maxHeight: 320,
  });
  // A window with no room to speak of still has some of it.
  assert.equal(
    placeOf({ left: 0, right: 9, top: 40, bottom: 60 }, size, { width: 99, height: 100 }).maxHeight,
    96,
  );
});

// --- The small ones ------------------------------------------------------------------------------

test("a button that is busy or that cannot be used keeps the keyboard, and does nothing", async () => {
  let pressed = 0;
  const onClick = () => pressed++;
  let change!: (props: object) => void;
  function Changing() {
    const [props, setProps] = useState<object>({});
    change = setProps;
    return h(lib.Button, { label: "Save", onClick, ...props });
  }
  const { host, close } = await base(h(Changing));
  const button = one(host, "button");
  // A button never sends a form unless it is told to.
  assert.equal(button.getAttribute("type"), "button");
  await click(button);
  assert.equal(pressed, 1);
  for (const [props, busy, why] of [
    [{ busy: true }, "true", []],
    [{ disabled: { en: "The month is closed.", nb: "…" } }, null, ["The month is closed."]],
  ] as const) {
    await act(async () => change(props));
    same(one(host, "button"), button);
    same(active(), button);
    assert.deepEqual(
      [button.disabled, button.getAttribute("aria-disabled"), button.getAttribute("aria-busy")],
      [false, "true", busy],
    );
    assert.deepEqual(describedBy(button), why);
    const event = await act(async () => fire(button, "click"));
    assert.equal(event.defaultPrevented, true);
  }
  assert.equal(pressed, 1);
  await act(async () => change({ disabled: true }));
  assert.equal(button.disabled, true);
  await close();
  // The type asks for the name of a button that has only an icon.
  const wrong = compile({
    "icon.tsx": `import { IconButton } from "../../ui-react/components.tsx";\nexport const one = <IconButton icon="edit" />;\n`,
  });
  assert.match(wrong, /Property 'label' is missing/);
});

test("the small components say what they are to a screen reader", async () => {
  const { host, close } = await base(
    h(lib.ButtonGroup, { label: "Period" }, h(lib.Button, { label: "Day" })),
    h(lib.Progress, { label: "Uploading", value: 150, max: 200 }),
    h(lib.Progress, { label: "Waiting" }),
    h(lib.Progress, { label: "Files", value: 3, max: 10, text: "3 of 10" }),
    h(lib.Progress, { label: "Too much", value: 15, max: 10 }),
    h(lib.Spinner, { label: "Sending…", quiet: true }),
    h(lib.Skeleton, { lines: 2 }),
    h(lib.Badge, { text: "Late", tone: "warning" }),
    h(lib.Divider, { label: "or" }),
    h(lib.Divider),
    h(lib.Card, { title: "Hours" }, h(lib.Card, { title: "Inner" }, "x")),
    h(lib.EmptyState, { title: "Nothing yet", text: "Make one.", icon: "folder" }),
  );
  assert.equal(nameOf(one(host, '[role="group"]')), "Period");
  const bars = all(host, '[role="progressbar"]');
  const says = (bar: FakeElement) => [
    nameOf(bar),
    bar.getAttribute("aria-valuenow"),
    bar.getAttribute("aria-valuemax"),
    bar.getAttribute("aria-valuetext"),
  ];
  assert.deepEqual(bars.map(says), [
    ["Uploading", "150", "200", "75%"],
    // Nobody knows how far it is: there is no number to read.
    ["Waiting", null, null, null],
    ["Files", "3", "10", "3 of 10"],
    ["Too much", "10", "10", "100%"],
  ]);
  assert.deepEqual(all(host, '[role="status"]').map(textOf), ["Sending…", "Loading…"]);
  assert.equal(one(host, ".vui-skeleton").getAttribute("aria-hidden"), "true");
  assert.equal(all(one(host, ".vui-skeleton"), "span").length, 2);
  assert.equal(one(host, ".vui-badge").getAttribute("class"), "vui-badge vui-is-warning");
  assert.equal(all(host, "hr").length, 1);
  assert.deepEqual(all(host, "section").map(nameOf), ["Hours", "Inner"]);
  assert.deepEqual([textOf(one(host, "h2")), textOf(one(host, "h3"))], ["Hours", "Inner"]);
  await close();
});

test("an alert says its tone in words, is read out at once when it is an error, and can be closed", async () => {
  let closed = 0;
  const { host, close } = await base(
    h(lib.Alert, { tone: "warning", title: "Almost full", onClose: () => closed++ }, "Two left."),
    h(lib.Alert, { tone: "error" }, "It was not sent."),
  );
  assert.equal(textOf(one(host, '[role="status"]')), "Warning: Almost fullTwo left.Close");
  assert.equal(textOf(one(host, '[role="alert"]')), "Error: It was not sent.");
  await press(host, "Close");
  assert.equal(closed, 1);
  await close();
});

test("a part of an accordion is a button in a heading, and is made when it is opened", async () => {
  const item = (title: string, more: object = {}) =>
    h(lib.AccordionItem, { title, key: title, ...more }, `${title} text`);
  const parts = (props: object, ...items: ReactNode[]) => base(h(lib.Accordion, props, ...items));
  const states = (host: FakeElement) =>
    all(host, "button").map((button) => button.getAttribute("aria-expanded"));
  const { host, close } = await parts({}, item("One", { open: true }), item("Two"));
  assert.deepEqual(states(host), ["true", "false"]);
  assert.deepEqual(all(host, "h2").map(textOf), ["One", "Two"]);
  const [first, second] = all(host, "section");
  assert.equal(nameOf(second!), "Two");
  assert.equal(buttonOf(host, "Two").getAttribute("aria-controls"), second!.id);
  assert.deepEqual([textOf(second!), second!.hasAttribute("hidden")], ["", true]);
  await press(host, "Two");
  assert.deepEqual([textOf(second!), states(host)], ["Two text", ["true", "true"]]);
  await press(host, "One");
  // It is folded, and what was in it is still there.
  assert.deepEqual([first!.hasAttribute("hidden"), textOf(first!)], [true, "One text"]);
  await close();

  const single = await parts({ single: true }, item("One", { open: true }), item("Two"));
  await press(single.host, "Two");
  assert.deepEqual(states(single.host), ["false", "true"]);
  await press(single.host, "Two");
  assert.deepEqual(states(single.host), ["false", "false"]);
  await single.close();
});

// --- What is said to the user ---------------------------------------------------------------------

test("what is said goes away after a while, and an error stays until it is closed", async () => {
  let notify!: ReturnType<typeof lib.useNotify>;
  function Say() {
    notify = lib.useNotify();
    return null;
  }
  const { host, close } = await base(h(Say));
  const quiet = one(host, ".vui-toasts");
  const errors = one(host, ".vui-failures");
  assert.equal(quiet.getAttribute("aria-live"), "polite");
  let undone = 0;
  mock.timers.enable({ apis: ["setTimeout"] });
  const tick = (ms: number) => act(async () => mock.timers.tick(ms));
  await act(async () => {
    notify({ text: { en: "Copied.", nb: "Kopiert." }, tone: "success" });
    notify({ text: "It was not sent.", tone: "error" });
    notify({
      text: "Archived.",
      action: { label: "Undo", onAction: () => undone++ },
    });
  });
  assert.deepEqual(all(quiet, ".vui-toast").map(textOf), [
    "Success: Copied.",
    "Information: Archived.UndoClose",
  ]);
  assert.equal(textOf(one(errors, '[role="alert"]')), "Error: It was not sent.Close");
  await tick(4900);
  assert.equal(all(quiet, ".vui-toast").length, 2);
  // What has an action stays too: nobody must hurry to press it.
  await tick(60_000);
  assert.deepEqual(all(quiet, ".vui-toast").map(textOf), ["Information: Archived.UndoClose"]);
  assert.equal(all(errors, '[role="alert"]').length, 1);
  await press(quiet, "Undo");
  assert.deepEqual([undone, textOf(quiet)], [1, ""]);
  await press(errors, "Close");
  assert.equal(textOf(errors), "");

  // Three at a time, and an error is not one of them. What said it can take it away.
  let take!: () => void;
  await act(async () => {
    take = notify({ text: "Failed.", tone: "error" });
    for (const n of [1, 2, 3, 4]) notify({ text: `${n}` });
  });
  assert.equal(textOf(quiet), "Information: 2Information: 3Information: 4");
  assert.equal(all(errors, '[role="alert"]').length, 1);
  await act(async () => take());
  assert.equal(textOf(errors), "");
  mock.timers.reset();
  await close();
});

test("what is said while a dialog is open is in the dialog, where it can be pressed", async () => {
  let notify!: ReturnType<typeof lib.useNotify>;
  function Say() {
    notify = lib.useNotify();
    return null;
  }
  const { host, close } = await base(
    h(Say),
    h(Opens, {
      show: (open: boolean, close: () => void) =>
        h(lib.Dialog, { open, onClose: close, title: "T" }, null),
    }),
  );
  await act(async () => void notify({ text: "Before.", tone: "error" }));
  await press(host, "Open");
  const dialog = one(host, "dialog");
  assert.deepEqual(
    all(host, '[role="alert"]').map((one) => one.closest("dialog") === dialog),
    [true],
  );
  await press(one(dialog, '[role="alert"]'), "Close");
  // The button is gone, and the keyboard is still in the dialog.
  same(active(), one(dialog, "h2"));
  await act(async () => void notify({ text: "Inside.", tone: "error" }));
  await key("Escape");
  const [left] = all(host, '[role="alert"]');
  assert.equal(left!.closest("dialog"), null);
  assert.match(textOf(left!), /Inside/);
  await close();
});

test("what was said to one user is never there for the next one", async () => {
  let notify!: ReturnType<typeof lib.useNotify>;
  let change!: (client: UiClient) => void;
  function Say() {
    notify = lib.useNotify();
    return null;
  }
  function Root() {
    const [client, setClient] = useState(clientOf([]).client);
    change = setClient;
    return h(Provider, { client, meta, ui, screens: {} }, h(Say));
  }
  const { host, close } = await mount(h(Root));
  const before = notify;
  await act(async () => void notify({ text: "Ada's.", tone: "error" }));
  await act(async () => change(clientOf([]).client));
  assert.ok(!host.querySelector('[role="alert"]'));
  // What the one before asked for answers late.
  await act(async () => void before({ text: "Ada's too.", tone: "error" }));
  assert.ok(!host.querySelector('[role="alert"]'));
  await act(async () => void notify({ text: "Bo's.", tone: "error" }));
  assert.match(textOf(one(host, '[role="alert"]')), /Bo's/);
  await close();
});

// --- The generated screens ------------------------------------------------------------------------

const actions = (version: number | null) => [
  h(lib.Action, { key: 1, command: "task.touch", label: "Finish" }),
  h(lib.Link, { key: 2, label: "Nowhere", to: { screen: "x", params: { id: null } } }),
  h(lib.Form, {
    key: 3,
    command: "task.edit",
    title: "Rename",
    fields: [{ input: "title", initial: "" }],
  }),
  h(lib.Link, { key: 4, label: "History", to: { screen: "history" } }),
  h(lib.Form, {
    key: 5,
    command: "task.edit",
    title: "Edit",
    fields: [{ input: "title", initial: "" }],
  }),
  h(lib.Action, { key: 6, command: "task.close", label: "Close it", values: { version } }),
  h(lib.Action, {
    key: 7,
    command: "task.touch",
    label: "Delete",
    emphasis: "danger",
    confirm: "Delete it?",
  }),
];
const taskList = (rowActions: (row: object) => ReactNode) =>
  h(lib.List, {
    view: "task.list",
    columns: [{ field: "title" }, { field: "status" }, { field: "roles" }],
    rowActions,
  });
const rows = [
  { id: "1", title: "A secret", status: "todo", roles: ["a", "b"] },
  { id: "2", title: "B", status: "stored later", roles: [] },
];

test("a row has room for two buttons, and the rest of its actions are in a menu named after it", async () => {
  let fails = false;
  const { client, sent } = clientOf(rows.slice(0, 1), (name) => {
    if (fails) throw Object.assign(new Error(`${name} is locked.`), { code: "Locked" });
  });
  const { host, close } = await withService(
    // The generator puts them in a fragment.
    taskList(() => h(Fragment, null, ...actions(null))),
    client,
  );
  const cell = one(host, ".vui-row-actions");
  const named = () =>
    all(cell, "button, a")
      .filter((button) => !button.closest('[role="menu"]') && !button.closest("dialog"))
      .map(nameOf);
  // A way that is not offered takes no room.
  assert.deepEqual(named(), ["Finish: A secret", "Rename: A secret", "More actions: A secret"]);
  const more = buttonOf(cell, "More actions: A secret");
  await click(more);
  const items = () => all(cell, '[role="menuitem"]');
  assert.deepEqual(items().map(nameOf), ["History", "Edit", "Close it", "Delete"]);
  assert.equal(nameOf(one(cell, '[role="menu"]')), "More actions: A secret");
  // An action that cannot be used is there, and says why.
  assert.deepEqual(describedBy(items()[2]!), ["This cannot be done here: a value is missing."]);

  // A form opens in a dialog, and the keyboard is back at the menu when it is closed. What was
  // typed is still there the next time.
  await click(items()[1]!);
  const dialog = one(cell, "dialog");
  assert.equal(nameOf(dialog), "Edit: A secret");
  assert.ok(!cell.querySelector('[role="menu"]'));
  same(active(), one(dialog, "textarea"));
  await act(async () => typeIn(one(dialog, "textarea"), "typed"));
  await key("Escape");
  assert.ok(!cell.querySelector("dialog"));
  same(active(), more);
  await click(more);
  await click(items()[1]!);
  assert.equal(one(cell, "textarea").value, "typed");
  await act(async () => void fire(one(cell, "form"), "submit"));
  assert.deepEqual(sent, ["task.edit"]);
  assert.ok(!cell.querySelector("dialog"));
  same(active(), more);

  // The question of an action, and its error, are in the row, and not in the menu.
  fails = true;
  await click(more);
  await click(items()[3]!);
  // The question says which row it is about, also when the row itself is out of sight.
  assert.equal(nameOf(one(cell, "dialog")), "Delete: A secret");
  await press(one(cell, "dialog"), "Yes");
  assert.deepEqual(sent, ["task.edit", "task.touch"]);
  assert.match(textOf(one(cell, '[role="alert"]')), /task\.touch is locked/);
  same(active(), more);
  await close();
});

test("what takes something away is at the same place in every row of a list", async () => {
  const two = rows.slice(0, 2);
  const act = (label: string, emphasis?: string) =>
    h(lib.Action, { command: "task.touch", label, emphasis });
  const list = (rowActions: (row: any) => ReactNode) =>
    withService(taskList(rowActions), clientOf(two).client);
  const named = (host: FakeElement) =>
    all(host, ".vui-row-actions").map((cell) =>
      all(cell, "button").map((button) => textOf(button) || "menu"),
    );
  // The second row has one action less. Its button for what cannot be undone is not in the open.
  const some = await list((row) =>
    h(
      Fragment,
      null,
      h(lib.Link, { label: "Show", to: { screen: row.id === two[0]!.id ? "home" : null } }),
      act("Edit"),
      act("Delete", "danger"),
    ),
  );
  assert.deepEqual(named(some.host), [
    ["Edit", "menu"],
    ["Edit", "menu"],
  ]);
  await some.close();
  // The same when the screen leaves it out itself.
  const own = await list((row) =>
    h(Fragment, null, row.id === "1" && act("Complete"), act("Edit"), act("Delete", "danger")),
  );
  assert.deepEqual(named(own.host), [
    ["Complete", "Edit", "menu"],
    ["Edit", "menu"],
  ]);
  await own.close();
  // With room for all of them in every row, there is no menu.
  const few = await list(() => h(Fragment, null, act("Edit"), act("Delete", "danger")));
  assert.deepEqual(named(few.host)[1], ["Edit", "Delete"]);
  await few.close();
});

test("with many columns the page is wider, and the name of a row stays beside what is done with it", async () => {
  const columns = (n: number) => Array.from({ length: n }, () => ({ field: "title" }));
  const show = (n: number, more: object = {}) =>
    withService(
      h(lib.List, {
        view: "task.list",
        columns: columns(n),
        rowActions: () => h(lib.Action, { command: "task.touch", label: "Edit" }),
        ...more,
      }),
      clientOf(rows.slice(0, 1)).client,
    );
  const looks = async (n: number, more?: object) => {
    const { host, close } = await show(n, more);
    const found = [
      host.querySelector(".vui-many-columns") !== null,
      host.querySelector("table.vui-stick-column") !== null,
    ];
    // No class of the table is the one of something else that is not a table.
    const classes = (one(host, "table").getAttribute("class") ?? "").split(" ");
    assert.ok(!classes.includes("vui-many"), "a column of fields");
    assert.ok(host.querySelector("td.vui-row-end"));
    await close();
    return found;
  };
  assert.deepEqual(await looks(5), [false, false]);
  assert.deepEqual(await looks(6), [true, true]);
  assert.deepEqual(await looks(6, { layout: "cards" }), [false, true]);
});

/** Gives the frame of a table a width, and its columns too: nothing is laid out in these tests. */
async function laidOut(widths: () => Record<string, number>, run: () => Promise<void>) {
  const proto = Object.getPrototypeOf(dom.document.body);
  const widthOf = (name: string) =>
    function (this: any) {
      const all = widths();
      if (name === "offsetWidth") {
        if (this.matches(".vui-lead")) return all.lead ?? 0;
        return this.matches(".vui-row-end") ? all.end : all.name;
      }
      return all[name] ?? 0;
    };
  const names = ["clientWidth", "scrollWidth", "offsetWidth"];
  for (const name of names)
    Object.defineProperty(proto, name, { configurable: true, get: widthOf(name) });
  proto.scrollLeft = 0;
  try {
    await run();
  } finally {
    for (const name of [...names, "scrollLeft"]) delete proto[name];
  }
}
const wideTable = () =>
  withService(
    h(lib.List, {
      view: "task.list",
      columns: Array.from({ length: 8 }, () => ({ field: "title" })),
      rowActions: () => h(Fragment, null, ...actions(null).slice(0, 3)),
    }),
    clientOf(rows.slice(0, 1)).client,
  );

test("a table that is too wide shows that there is more, and has a scroll bar in sight", async () => {
  const widths = { clientWidth: 700, scrollWidth: 1000, name: 200, end: 50 };
  await laidOut(
    () => widths,
    async () => {
      const { host, close } = await wideTable();
      const frame = one(host, ".vui-scroll") as any;
      assert.equal(frame.getAttribute("data-stays"), "all");
      assert.equal(one(host, ".vui-more-after").style.right, "50px");
      assert.equal(host.querySelector(".vui-more-before"), null);
      const bar = one(host, ".vui-scroll-bar") as any;
      // The bar and the table are at the same place, whichever of them the user moves.
      bar.scrollLeft = 120;
      await act(async () => void fire(bar, "scroll"));
      assert.equal(frame.scrollLeft, 120);
      frame.scrollLeft = 300;
      await act(async () => void fire(frame, "scroll"));
      assert.equal(bar.scrollLeft, 300);
      // At the end there is more only on the other side.
      assert.equal(host.querySelector(".vui-more-after"), null);
      assert.equal(one(host, ".vui-more-before").style.left, "200px");
      await close();
    },
  );
  await laidOut(
    () => ({ clientWidth: 1000, scrollWidth: 1000, name: 200, end: 50 }),
    async () => {
      const { host, close } = await wideTable();
      for (const part of [".vui-more-after", ".vui-more-before", ".vui-scroll-bar"])
        assert.equal(host.querySelector(part), null, part);
      await close();
    },
  );
});

test("what stays in place leaves room to read the other columns", async () => {
  const stays = async (clientWidth: number, name: number, end: number) => {
    let found: string | null = null;
    await laidOut(
      () => ({ clientWidth, scrollWidth: 2000, name, end }),
      async () => {
        const { host, close } = await wideTable();
        found = one(host, ".vui-scroll").getAttribute("data-stays");
        await close();
      },
    );
    return found;
  };
  assert.equal(await stays(704, 224, 240), "all");
  // The two would leave 32 pixels on a tablet, and nothing beside a name of one long word.
  assert.equal(await stays(496, 224, 240), "end");
  assert.equal(await stays(718, 512, 243), "end");
  assert.equal(await stays(400, 224, 240), "none");
});

test("the buttons of the rows are in their menu when the table has no room for them", async () => {
  let clientWidth = 950;
  const buttons = (host: any) =>
    all(one(host, ".vui-row-actions"), "button, a")
      .filter((button) => !button.closest('[role="menu"]'))
      .map(nameOf);
  let host: any = null;
  const widths = () => {
    const few = host !== null && buttons(host).length === 1;
    return {
      clientWidth,
      scrollWidth: Math.max(clientWidth, few ? 940 : 1200),
      name: 200,
      end: 50,
    };
  };
  await laidOut(widths, async () => {
    const shown = await wideTable();
    host = shown.host;
    const frame = one(host, ".vui-scroll");
    const resize = async (width: number) => {
      clientWidth = width;
      await act(async () => void fire(frame, "scroll"));
    };
    assert.deepEqual(buttons(host), ["More actions: A secret"]);
    await resize(950);
    // It fits now, and stays so: the buttons would not have room.
    assert.equal(frame.getAttribute("data-stays"), null);
    assert.deepEqual(buttons(host), ["More actions: A secret"]);
    await resize(1200);
    assert.deepEqual(buttons(host), ["Finish: A secret", "Rename: A secret"]);
    // The button that the user is at stays where it is.
    buttonOf(host, "Finish: A secret").focus();
    await resize(950);
    assert.deepEqual(buttons(host), ["Finish: A secret", "Rename: A secret"]);
    await shown.close();
  });
});

test("a button of the page's own is in the menu of its row as an action is", async () => {
  const done: string[] = [];
  function Own() {
    const [open, setOpen] = useState(false);
    return h(
      Fragment,
      null,
      h(lib.Button, { label: "Move", icon: "edit", onClick: () => setOpen(true) }),
      h(
        lib.Dialog,
        { open, title: "Where to?", onClose: () => setOpen(false) },
        h(lib.Button, { label: "There", onClick: () => done.push("there") }),
      ),
    );
  }
  const say = (label: string, more: object = {}) =>
    h(lib.Button, { key: label, label, onClick: () => done.push(label), ...more });
  const table = (rowActions: () => ReactNode) =>
    withService(
      h(lib.DataTable, { rows: rows.slice(0, 1), columns: [{ field: "title" }], rowActions }),
      clientOf([]).client,
    );
  const seen = (host: any) =>
    all(one(host, ".vui-row-actions"), "button")
      .filter((b) => !b.hasAttribute("hidden") && !b.closest('[role="menu"]'))
      .map(nameOf);

  const { host, close } = await table(() => [
    say("Finish"),
    say("Delete", { emphasis: "danger" }),
    say("Print"),
    h(Own, { key: "own" }),
    h(lib.IconButton, { key: "i", icon: "copy", label: "Copy", disabled: "Nothing to copy." }),
    h(lib.Button, { key: "s", label: "Send", disabled: true, onClick: () => done.push("send") }),
    h(lib.Popover, { key: "p", label: "More about it" }, say("Inside")),
  ]);
  assert.deepEqual(seen(host), ["Finish", "Print", "More about it", "More actions: A secret"]);
  const items = () => all(host, '[role="menuitem"]');
  const choose = async (label: string) => {
    await press(host, "More actions: A secret");
    await click(items().find((item) => nameOf(item) === label)!);
  };
  await press(host, "More actions: A secret");
  assert.deepEqual(items().map(nameOf), ["Delete", "Move", "Copy", "Send"]);
  assert.match(items()[0]!.getAttribute("class")!, /vui-danger/);
  assert.deepEqual(describedBy(items()[2]!), ["Nothing to copy."]);
  assert.equal(items()[3]!.getAttribute("aria-disabled"), "true");
  await key("Escape");
  await choose("Delete");
  assert.deepEqual(done, ["Delete"]);
  // What it opens is as it is anywhere, and gives the keyboard back to the menu.
  await choose("Move");
  await press(one(host, "dialog"), "There");
  assert.deepEqual(done, ["Delete", "there"]);
  await key("Escape");
  same(active(), buttonOf(host, "More actions: A secret"));
  await press(host, "More about it");
  assert.ok(seen(host).includes("Inside"));
  await close();
});

test("the look of a wide table, and of what is beside it", () => {
  const has = (pattern: RegExp) => assert.match(css, pattern);
  // A long word in the name of a row does not take the room of the others.
  has(/min-width: 14rem;\n\s+max-width: 32rem;\n\s+overflow-wrap: anywhere;/);
  // The ring around a row is drawn on what stays in place too.
  has(/tr:focus-visible > :first-child \{\n\s+box-shadow: inset 2px 0 var\(--vui-focus\)/);
  has(/tr:focus-visible > :last-child \{\n\s+box-shadow: inset -2px 0 var\(--vui-focus\)/);
  // A list beside a form has the wide page, and the larger part of it.
  has(/\.vui-main:has\(\.vui-columns \.vui-some-columns\) \{\n\s+max-width: max\(.*--vui-wide/);
  // The width of a filter does not follow its choices.
  has(/\.vui-filters \.vui-field:has\(> select, > \.vui-combobox\) \{\n\s+width: 13rem;/);
  // The question of the bar for many rows looks like every other question.
  assert.doesNotMatch(css, /\.vui-many-bar p\b/);
});

test("a form in a row that fails after its dialog is closed says so in the row", async () => {
  let answer!: (error: unknown) => void;
  const { client } = clientOf(
    rows.slice(0, 1),
    () =>
      new Promise((_, reject) => {
        answer = reject;
      }),
  );
  const form = h(lib.Form, {
    command: "task.edit",
    title: "Edit",
    fields: [{ input: "title", initial: "x" }],
  });
  const { host, close } = await withService(
    taskList(() => form),
    client,
  );
  await press(host, "Edit: A secret");
  await act(async () => typeIn(one(host, "textarea"), "typed"));
  await act(async () => void fire(one(host, "form"), "submit"));
  await key("Escape");
  assert.equal(buttonOf(host, "Edit: A secret").getAttribute("aria-busy"), "true");
  await act(async () => answer(Object.assign(new Error("It is locked."), { code: "Locked" })));
  assert.equal(textOf(one(host, '[role="alert"]')), "It is locked.");
  // Opened again, the form has what was typed, and says what is wrong.
  await press(host, "Edit: A secret");
  const alert = one(host, '[role="alert"]');
  assert.ok(alert.closest("dialog"));
  assert.equal(all(host, '[role="alert"]').length, 1);
  assert.equal(one(host, "textarea").value, "typed");
  await close();
});

test("a value of an enum is a badge, and a style sheet can know which one it is and nothing else", async () => {
  const { client } = clientOf(rows);
  const { host, close } = await withService(
    h(
      "div",
      null,
      taskList(() => null),
      h(lib.Detail, {
        view: "task.list",
        fields: [{ field: "status" }, { field: "title" }, { field: "roles" }],
      }),
    ),
    client,
  );
  const looks = (element: FakeElement) =>
    ["data-field", "data-type", "data-value"].map((name) => element.getAttribute(name));
  const cells = all(one(host, "tbody"), "td").filter((td) => td.hasAttribute("data-field"));
  assert.deepEqual(cells.map(looks), [
    ["title", "string", null],
    ["status", "Status", "todo"],
    ["roles", "Role", "a b"],
    ["title", "string", null],
    // A value the service got later is not one the screens know: it is only shown.
    ["status", "Status", null],
    ["roles", "Role", null],
  ]);
  assert.deepEqual(all(host, "dd").map(looks), [
    ["status", "Status", "todo"],
    ["title", "string", null],
    ["roles", "Role", "a b"],
  ]);
  assert.deepEqual(all(cells[1]!, ".vui-badge").map(textOf), ["To do"]);
  // Several are read with a comma between.
  assert.equal(textOf(cells[2]!), "a, b");
  assert.equal(textOf(cells[4]!), "stored later");
  // What a user wrote is never in an attribute of a cell.
  for (const cell of [...cells, ...all(host, "dd")]) {
    for (const value of cell.attributes.values()) assert.doesNotMatch(value, /secret|later/);
  }
  await close();
});

// --- The look ------------------------------------------------------------------------------------

const choiceSet = readFileSync(join(root, "ui-react/choice-set.tsx"), "utf8");
test("the colours can be read on what is behind them, in light and in dark", () => {
  const colour = (name: string) => {
    const found = new RegExp(`--vui-${name}: light-dark\\((#\\w{6}), (#\\w{6})\\)`).exec(css);
    if (!found) assert.fail(`No colour ${name}`);
    return [found[1]!, found[2]!].map((hex) =>
      [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)),
    );
  };
  const light = (rgb: number[]) => {
    const [r, g, b] = rgb.map((part) =>
      part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (a: number[], b: number[]) => {
    const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
    return (high! + 0.05) / (low! + 0.05);
  };
  const mixed = (of: number[], part: number, into: number[]) =>
    of.map((value, i) => value * part + into[i]! * (1 - part));
  for (const scheme of [0, 1]) {
    const at = (name: string) => colour(name)[scheme]!;
    const surface = at("surface");
    // The backgrounds that ui.css mixes: a warning, a badge without a tone, and a hovered line.
    const warning = mixed(at("warning"), 0.12, surface);
    const badge = mixed(at("text"), 0.09, surface);
    const hover = mixed(at("text"), 0.06, surface);
    const pairs: [string, number[], number[]][] = [
      ["success", at("success"), at("success-bg")],
      ["success on surface", at("success"), surface],
      ["information", at("information"), at("information-bg")],
      ["information on surface", at("information"), surface],
      ["warning", at("warning"), warning],
      ["error", at("danger"), at("error-bg")],
      ["badge", at("text"), badge],
      ["danger in a menu", at("danger"), hover],
      ["reason in a menu", at("muted"), hover],
      ["tooltip", at("surface"), at("text")],
    ];
    for (const bg of ["success-bg", "information-bg", "error-bg"]) {
      pairs.push([`text on ${bg}`, at("text"), at(bg)]);
    }
    pairs.push(["a value of a list", at("text"), hover]);
    pairs.push(["what unfolds the rest", at("primary"), surface]);
    pairs.push(["text on a warning", at("text"), warning]);
    // WCAG 2.1, 1.4.3: four and a half to one.
    for (const [name, text, behind] of pairs) {
      const found = ratio(text, behind);
      assert.ok(found >= 4.5, `${name} is ${found.toFixed(2)} in ${scheme ? "dark" : "light"}`);
    }
    // 1.4.11: what has no text needs three to one. These are the ready colours of an option.
    const ready = [...choiceSet.matchAll(/^ {2}(\w+): "(#\w{6})",$/gm)];
    assert.equal(ready.length, 8);
    for (const [, name, hex] of ready) {
      const dot = [1, 3, 5].map((i) => Number.parseInt(hex!.slice(i, i + 2), 16));
      for (const behind of [surface, at("bg"), badge]) {
        const found = ratio(dot, behind);
        assert.ok(found >= 3, `${name} is ${found.toFixed(2)} in ${scheme ? "dark" : "light"}`);
      }
    }
  }
  assert.match(css, /color-mix\(in srgb, var\(--vui-warning\) 12%, var\(--vui-surface\)\)/);
  assert.match(css, /--vui-badge-bg, color-mix\(in srgb, var\(--vui-text\) 9%, transparent\)/);
  assert.match(css, /--vui-shadow-above: /);
});

test("what stays while a table is scrolled covers what goes under it, and prints in full", () => {
  const rule = (selector: string, from = css) => {
    const start = from.indexOf(`\n${selector} {`);
    assert.ok(start >= 0, selector);
    return from.slice(start, from.indexOf("}", start));
  };
  for (const selector of [".vui-stick-head thead th", ".vui-stick-column tr > :first-child"]) {
    assert.match(rule(selector), /position: sticky/);
    assert.match(rule(selector), /background: [^;]*var\(--vui-surface\)/);
  }
  // On a narrow screen a row is a card, and nothing stays. The totals keep their names there.
  const narrow = css.slice(css.indexOf("  .vui-stick-head {"));
  assert.match(narrow, /^ {2}\.vui-stick-head \{\s+max-height: none/);
  assert.match(css, /\.vui-table tfoot th \{\s+display: block/);
  const paper = css.slice(css.indexOf("@media print"));
  assert.match(paper, /\.vui-scroll \{\s+max-height: none;\s+overflow: visible/);
  assert.match(paper, /\.vui-scroll\[data-stays\] \{\s+clip-path: none/);
  // Nothing stays in place on paper, and no column is wider than what is in it needs.
  assert.match(paper, /:is\(th, td\) \{\s+position: static !important;\s+min-width: 0 !important;/);
  // The head of the actions goes with them.
  assert.match(paper, /\.vui-row-end,[^{}]*\{\s+display: none/);
  // A cell draws its own line: one of the table is hidden by what stays in place.
  assert.match(rule(".vui-table"), /border-collapse: separate;\s+border-spacing: 0;/);
  // The bar is at the edge of a dialog, and not above the room at its foot.
  assert.match(
    rule(".vui-dialog-body .vui-scroll-bar"),
    /bottom: calc\(var\(--vui-space\) \* -1\)/,
  );
});

test("the error of an action in a row is below its buttons, and does not press them together", () => {
  const body = (selector: string) => {
    const start = css.indexOf(`\n${selector} {`);
    assert.ok(start >= 0, selector);
    return css.slice(start, css.indexOf("}", start));
  };
  const failed = ":has(> .vui-error, > .vui-action > .vui-error)";
  const line = body(`.vui-row-actions > .vui-actions${failed}`);
  assert.match(line, /flex-wrap: wrap/);
  assert.match(line, /min-width: 16rem/);
  // An action with a button of its own has its error inside it: then that is taken apart.
  assert.match(
    body(".vui-row-actions > .vui-actions > .vui-action:has(> .vui-error)"),
    /display: contents/,
  );
  const error = body(
    ".vui-row-actions > .vui-actions > .vui-error,\n.vui-row-actions > .vui-actions > .vui-action > .vui-error",
  );
  assert.match(error, /order: 1;[^}]*min-width: 100%/);
  // As a card the row has the width of the screen, and no more.
  const narrow = css.slice(css.indexOf("\n  .vui-table td.vui-row-actions {"));
  assert.ok(narrow.includes(`\n  .vui-row-actions > .vui-actions${failed} {\n    width: auto;`));
  assert.match(
    body(`.vui-table.vui-cards .vui-row-actions > .vui-actions${failed}`),
    /width: auto/,
  );
});

test("what is hidden inside something that scrolls does not make the page wider", () => {
  // A hidden text is absolute: without this it is placed from the page, and is not cut off.
  for (const name of ["scroll", "dialog-body"]) {
    const rule = new RegExp(`\\n\\.vui-${name} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    assert.match(rule, /overflow-[xy]: auto/, name);
    assert.match(rule, /position: relative/, name);
  }
});

test("what opens takes the whole width of a narrow screen, and nothing moves for who asked for that", () => {
  const narrow = css.split("@media (max-width: 640px) {").slice(1).join("\n");
  assert.match(narrow, /\.vui-dialog \{\s+width: 100%;/);
  // Everything that is animated is inside what the rule stops.
  const still = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(still, /\.vui-app \*,[\s\S]*?\.vui-toast \{\s+animation: none !important;/);
  const moving = [...css.matchAll(/([^{}]+)\{[^}]*animation: vui-/g)].map(([, rule]) =>
    rule!.trim().split("\n").at(-1),
  );
  assert.ok(moving.length >= 6);
  // Only what is said to the user is outside .vui-app, and it is named in the rule.
  const outside = moving.filter((rule) => /toast|notice|failure/.test(rule!));
  assert.deepEqual(outside, [".vui-toast"]);
  assert.match(still, /\.vui-bar > \.vui-going \{\s+width: 100%;/);
});

// --- The catalogue -------------------------------------------------------------------------------

test("the catalogue has every component, and every one of them in several states", () => {
  const shown = new Set(catalogue.entries.flatMap((entry) => entry.of));
  const exported = Object.keys(lib).filter(
    (name) => typeof (lib as any)[name] === "function" && /^([A-Z]|use)/.test(name),
  );
  assert.ok(exported.length > 30);
  assert.deepEqual(
    exported.filter((name) => !shown.has(name)),
    [],
  );
  assert.deepEqual(
    [...shown].filter((name) => !exported.includes(name)),
    [],
  );
  const names = catalogue.entries.map((entry) => entry.name);
  assert.equal(new Set(names).size, names.length);
});

test("the catalogue shows the same screen to three callers, and when there is no answer", async () => {
  const states = catalogue.entries.find(({ name }) => name === "rights")!.states;
  const before = made.speed.ms;
  made.speed.ms = 0;
  const seen: Record<string, { text: string; buttons: string[] }> = {};
  // The last that is drawn of each: a machine with much to do needs more time.
  const last: Record<string, string> = {
    "a leader": "Delete: Paint the fence",
    "a worker": "Approve: Paint the fence",
    "nobody is signed in": "Sign in",
    "no answer": "Try again",
  };
  try {
    for (const [state, node] of Object.entries(states)) {
      const around = { client: made.madeUpClient(0), meta: made.meta, ui: made.ui, screens: {} };
      const { host, close } = await mount(h(Provider, { ...around, language: "en" }, node));
      await settle(30);
      for (let n = 0; n < 100; n++) {
        await settle(30);
        const name = last[state];
        if (!name || all(host, "button, a").some((button) => nameOf(button) === name)) break;
      }
      await settle(30);
      seen[state] = {
        text: textOf(host),
        buttons: all(host, "button, a").map((button) => nameOf(button)!),
      };
      await close();
    }
  } finally {
    made.speed.ms = before;
  }
  const { "a leader": leader, "a worker": worker, "nobody is signed in": guest } = seen;
  const has = (who: typeof leader, name: string) => who!.buttons.includes(name);
  assert.ok(has(leader, "Report") && has(leader, "Areas"));
  assert.ok(has(leader, "Delete: Paint the fence") && has(leader, "Approve: Mend the roof"));
  assert.ok(has(worker, "Approve: Paint the fence"), JSON.stringify(worker));
  for (const name of ["Report", "Areas", "Delete: Paint the fence", "Approve: Mend the roof"]) {
    assert.equal(has(worker, name), false, name);
  }
  for (const who of [guest, seen["a slow answer"], seen["no answer"]]) {
    assert.doesNotMatch(who!.text, /Paint the fence|New work|The report/);
    assert.equal(has(who, "Save"), false);
  }
  assert.ok(has(guest, "Sign in"), JSON.stringify(guest));
  assert.ok(has(seen["no answer"], "Try again"));
  assert.match(seen["a slow answer"]!.text, /Loading/);
});

test("everything in the catalogue can be shown, in both languages, without an error", async () => {
  const errors: string[] = [];
  const heard = mock.method(console, "error", (...said: unknown[]) => errors.push(said.join(" ")));
  const client = made.madeUpClient(0);
  for (const language of ["en", "nb"]) {
    for (const { name, states } of catalogue.entries) {
      for (const [state, node] of Object.entries(states)) {
        const { host, close } = await mount(
          h(
            Provider,
            { client, meta: made.meta, ui: made.ui, screens: {}, language },
            h(catalogue.Alone.Provider, { value: true }, node),
          ),
        );
        await settle(2);
        const where = `${name}, ${state}, ${language}`;
        assert.deepEqual(errors, [], where);
        assert.ok(host.elements.length > 3, where);
        // Everything that can be pressed has a name.
        for (const button of all(host, "button, a"))
          assert.ok(nameOf(button), `${where}: ${button.outerHTML}`);
        for (const dialog of all(host, "dialog")) assert.ok(nameOf(dialog), where);
        await close();
      }
    }
  }
  heard.mock.restore();
});

// --- What an app is sent -------------------------------------------------------------------------

test("a component that an app does not use is not in its build", async () => {
  const { build } = await import("vite");
  /** The classes in what is built of an app that uses only these. */
  const builtOf = async (names: string) => {
    const result = (await build({
      configFile: false,
      root,
      logLevel: "silent",
      plugins: [
        {
          name: "the-app",
          resolveId: (id: string) => (id === "the-app.js" ? "\0the-app.js" : null),
          load: (id: string) =>
            id === "\0the-app.js"
              ? `export { ${names} } from ${JSON.stringify(join(root, "ui-react/components.tsx").replaceAll("\\", "/"))};`
              : null,
        },
      ],
      build: {
        write: false,
        minify: false,
        rolldownOptions: {
          input: "the-app.js",
          external: /^react/,
          preserveEntrySignatures: "strict",
        },
      },
    } as any)) as any;
    const text = [result].flat()[0].output[0].code as string;
    return (name: string) => text.includes(`function ${name}(`) || text.includes(`var ${name} =`);
  };
  const generated = "VardUi, Screen, Group, List, Form, Action, Link, Text";
  const has = await builtOf(generated);
  for (const name of generated.split(", ")) assert.ok(has(name), name);
  const others = doc("components.md");
  const unused = [...others.matchAll(/^\| (`.*?) \|.*\| \|$/gm)].flatMap(([, names]) =>
    [...names!.matchAll(/`([A-Z]\w+)`/g)].map(([, name]) => name!),
  );
  assert.ok(unused.length > 30);
  const kept = [...unused, "ChoiceSet", "Detail", "Tabs"].filter(
    (name) => name !== "WORDS" && has(name),
  );
  assert.deepEqual(kept, []);
});
