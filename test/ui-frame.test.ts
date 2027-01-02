// The frame of an application: the menu, who is signed in, the head of a page, and the lines that
// are gone to by their name.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { act, useState } from "react";
import type { Interface, ScreenDef } from "../ui-react/context.tsx";
import { type NavEntry, navItems, type ServiceMeta, withOwnScreens } from "../ui-react/core.ts";
import { fire, textOf } from "./ui-dom.ts";
import {
  active,
  all,
  appOf,
  buttonOf,
  click,
  dom,
  exampleOf,
  h,
  key,
  lib,
  mount,
  nameOf,
  one,
  press,
  root,
  same,
  serviceOf,
  settle,
  write,
} from "./ui-kit.ts";

const meta: ServiceMeta = { types: {}, views: {}, commands: {} };
const names = ["a", "b", "c", "d", "e", "f", "g"];
const line = (screen: string) => ({ screen, label: screen.toUpperCase() });
const uiOf = (menu: string[]): Interface => ({
  name: "Casework",
  languages: ["en", "nb"],
  start: "a",
  navigation: menu.map(line),
});
const screens: Record<string, ScreenDef> = Object.fromEntries(
  names.map((name) => [
    name,
    {
      component: () => h(lib.Screen, { title: `Screen ${name}` }, h("input", { id: "typed" })),
      params: {},
      uses: { views: [`${name}.list`] },
    },
  ]),
);
const open = (menu: string[], more: object = {}, answers = {}) =>
  appOf(meta, uiOf(menu))(screens, serviceOf(answers).client, more);
const away = async (close: () => Promise<void>) => {
  await close();
  await act(async () => dom.go(""));
  dom.window.localStorage.clear();
};

/** The window is narrow as long as `run` takes. What is given makes it wide, or narrow again. */
async function narrowly(run: (narrow: (is: boolean) => Promise<void>) => Promise<void>) {
  let matches = true;
  const listeners = new Set<() => void>();
  dom.window.matchMedia = () => ({
    get matches() {
      return matches;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  });
  try {
    await run((is) =>
      act(async () => {
        matches = is;
        for (const listener of [...listeners]) listener();
      }),
    );
  } finally {
    delete dom.window.matchMedia;
  }
}

test("the menu is at the top with six lines and at the side with more, and the app can decide", async () => {
  const where = (host: Parameters<typeof one>[0]) =>
    all(host, "nav").map((nav) => nav.getAttribute("class"));
  const few = await open(names.slice(0, 6));
  assert.deepEqual(where(few.host), ["vui-nav"]);
  await away(few.close);
  const many = await open(names);
  assert.deepEqual(where(many.host), ["vui-side-nav"]);
  assert.equal(nameOf(one(many.host, "nav")), "Menu");
  await away(many.close);
  const top = await open(names, { menu: "top" });
  assert.deepEqual(where(top.host), ["vui-nav"]);
  await away(top.close);
  const side = await open(["a", "b"], { menu: "side" });
  assert.deepEqual(where(side.host), ["vui-side-nav"]);
  await away(side.close);

  // It is counted over all the lines: where the menu is does not say what someone may not see.
  const known = { views: ["a.list", "b.list"] };
  const closed = await open(names, {}, { known });
  await settle(5);
  assert.deepEqual(where(closed.host), ["vui-side-nav"]);
  assert.deepEqual(all(one(closed.host, "nav"), "a").map(nameOf), ["A", "B"]);
  await away(closed.close);
});

test("on a narrow screen the menu opens in a drawer, closes when it is used, and nothing typed is lost", async () => {
  await narrowly(async (narrow) => {
    const { host, close } = await open(names, { help: h("p", null, "Help"), account: "Ada" });
    assert.equal(all(host, "nav").length, 0);
    assert.doesNotMatch(textOf(one(host, "header")), /Help/);
    assert.match(textOf(one(host, "header")), /Ada/);
    const button = buttonOf(host, "Menu");
    assert.equal(button.getAttribute("aria-expanded"), "false");
    await click(button);
    const drawer = one(host, "dialog");
    assert.equal(nameOf(drawer), "Menu");
    assert.match(textOf(drawer), /Help/);
    assert.equal(one(drawer, '[aria-current="page"]').getAttribute("href"), "#/a");
    await key("Escape");
    assert.equal(all(host, "dialog").length, 0);
    same(active(), button);

    await click(button);
    const way = buttonOf(one(host, "dialog"), "C");
    await click(way);
    await act(async () => dom.go(way.getAttribute("href")!));
    assert.equal(all(host, "dialog").length, 0);
    assert.equal(textOf(one(host, "h1")), "Screen c");
    // The new screen is read from its top, and not from the button of the menu.
    same(active(), one(host, "main"));

    // The same screen stays when the window is made wider: what is typed in it is still there.
    const typed = one(host, "input");
    await narrow(false);
    assert.equal(all(host, "nav").length, 1);
    same(one(host, "input"), typed);
    await narrow(true);
    same(one(host, "input"), typed);
    await away(close);
  });
});

const grouped: NavEntry[] = [
  { title: { en: "Reports", nb: "Rapporter" }, items: [line("b"), line("c")] },
  { title: "Administration", folded: true, items: [line("d")] },
];

test("lines of the menu in groups are folded by their title, and a group shows where the user is", async () => {
  const own = { ownNavigation: grouped, menu: "side" };
  const { host, close } = await open(["a"], own);
  const nav = one(host, "nav");
  const title = buttonOf(nav, "Reports");
  const folded = buttonOf(nav, "Administration");
  const inside = (button: typeof title) =>
    dom.document.getElementById(button.getAttribute("aria-controls")!)!;
  assert.equal(title.getAttribute("aria-expanded"), "true");
  assert.equal(inside(title).hasAttribute("hidden"), false);
  assert.equal(folded.getAttribute("aria-expanded"), "false");
  assert.equal(inside(folded).hasAttribute("hidden"), true);
  await click(title);
  assert.equal(inside(title).hasAttribute("hidden"), true);
  // The screen that is shown is never in something folded.
  await act(async () => dom.go("#/d"));
  assert.equal(folded.getAttribute("aria-expanded"), "true");
  assert.equal(nameOf(one(nav, '[aria-current="page"]')), "D");
  await away(close);

  // At the top a group is a button with a menu.
  const top = await open(["a"], { ownNavigation: grouped });
  const button = buttonOf(one(top.host, "nav"), "Reports");
  assert.equal(button.getAttribute("aria-haspopup"), "menu");
  await act(async () => button.focus());
  await key("ArrowDown");
  assert.deepEqual(all(top.host, '[role="menuitem"]').map(textOf), ["B", "C"]);
  assert.equal(textOf(active()), "B");
  await key("Escape");
  same(active(), button);
  await act(async () => dom.go("#/c"));
  assert.equal(button.getAttribute("aria-current"), "true");
  await click(button);
  assert.equal(textOf(one(one(top.host, '[role="menu"]'), '[aria-current="page"]')), "C");
  await away(top.close);
});

test("a group follows what the caller can use, and is gone when nothing in it is open", async () => {
  const known = { views: ["a.list", "c.list"] };
  const own = { ownNavigation: grouped, menu: "side" };
  const { host, close } = await open(["a"], own, { known });
  await settle(5);
  const nav = one(host, "nav");
  assert.deepEqual(all(nav, "a").map(nameOf), ["A", "C"]);
  assert.deepEqual(all(nav, "button").map(nameOf), ["Reports"]);
  await away(close);
});

test("every screen in a group is checked, and counts as a line of the menu", () => {
  const given = { a: { params: {} } };
  const own = { b: { params: {} } };
  const group = (screen: string) => [{ title: "More", items: [{ screen }] }];
  const { ui, menu } = withOwnScreens(
    { navigation: [{ screen: "a" }] } as { navigation?: { screen: string }[] },
    given,
    own,
    group("b"),
  );
  assert.deepEqual(ui.navigation, [{ screen: "a" }, { screen: "b" }]);
  assert.deepEqual(menu, [{ screen: "a" }, ...group("b")]);
  assert.equal(navItems(menu).length, 2);
  assert.throws(() => withOwnScreens({}, given, own, group("c")), /no screen with that name/);
});

test("the app's own places are in the frame, before the screen and outside it", async () => {
  const { host, close } = await open(["a", "b"], {
    notice: h("p", null, "Closed on Sunday."),
    help: h("a", { href: "#/b" }, "Help"),
    account: h("b", null, "Ada"),
  });
  const header = textOf(one(host, "header"));
  assert.match(header, /Help.*Ada/);
  assert.equal(textOf(one(host, ".vui-shell-notice")), "Closed on Sunday.");
  assert.doesNotMatch(textOf(one(host, "main")), /Sunday|Help|Ada/);
  // The way past the menu is still the first stop.
  assert.equal(nameOf(all(host, "button, a")[0]!), "Skip to the content");
  await away(close);
});

test("the generated App takes the places, and gives each of them on", () => {
  const app = readFileSync(join(root, "test/fixtures/tasks/gen/ui/app.tsx"), "utf8");
  for (const name of ["account", "help", "notice", "menu", "palette", "theme"]) {
    assert.match(app, new RegExp(`\\n  ${name}\\?: `), name);
  }
  assert.match(app, /\{\.\.\.places\}/);
});

// --- Goes to a screen by its name ---------------------------------------------------------------

const ctrlK = { ctrlKey: true, metaKey: false, altKey: false, shiftKey: false };

test("Ctrl+K opens what can be gone to, and the keyboard finds, chooses and comes back", async () => {
  const did: string[] = [];
  const known = { views: ["a.list", "b.list", "c.list"] };
  const palette = [{ label: { en: "New case", nb: "Ny sak" }, onSelect: () => did.push("new") }];
  const { host, close } = await open(names, { palette }, { known });
  await settle(5);
  const opener = buttonOf(host, "Go to (Ctrl+K)");
  assert.equal(opener.getAttribute("aria-keyshortcuts"), "Control+K");
  await act(async () => one(host, "input").focus());
  await key("k", ctrlK);
  const dialog = one(host, "dialog");
  assert.equal(nameOf(dialog), "Go to");
  const field = one(dialog, '[role="combobox"]');
  same(active(), field);
  const lines = () => all(dialog, '[role="option"]').map(textOf);
  // Only what this caller can use, and then what the app adds.
  assert.deepEqual(lines(), ["A", "B", "C", "New case"]);
  const at = () =>
    textOf(dom.document.getElementById(field.getAttribute("aria-activedescendant")!)!);
  assert.equal(at(), "A");
  await key("ArrowUp");
  assert.equal(at(), "New case");
  await key("ArrowDown");
  await key("ArrowDown");
  assert.equal(at(), "B");
  await key("Enter");
  assert.equal(all(host, "dialog").length, 0);
  assert.equal(textOf(one(host, "h1")), "Screen b");
  same(active(), one(host, "main"));

  await click(opener);
  await write(one(host, '[role="combobox"]'), "new");
  assert.deepEqual(all(host, '[role="option"]').map(textOf), ["New case"]);
  await key("Enter");
  assert.deepEqual(did, ["new"]);
  same(active(), opener);

  // Nothing matches: it is said, and Enter does nothing.
  await key("k", ctrlK);
  await write(one(host, '[role="combobox"]'), "zzz");
  assert.ok(all(host, '[role="status"]').some((status) => textOf(status) === "Nothing matches."));
  assert.equal(one(host, '[role="combobox"]').getAttribute("aria-activedescendant"), null);
  await key("Enter");
  assert.equal(all(host, "dialog").length, 1);
  // The same keys close it.
  await key("k", ctrlK);
  assert.equal(all(host, "dialog").length, 0);
  await away(close);
});

test("a new screen opens at its top, and one the user comes back to is where they left it", async () => {
  const moved: unknown[][] = [];
  const before = dom.window.scrollTo;
  dom.window.scrollTo = (...to: unknown[]) => moved.push(to);
  dom.open("#/a");
  const page = (place: string) =>
    h(lib.UiBase, null, h(lib.AppShell, { title: "App", home: { screen: "a" }, place }, place));
  const { render, close } = await mount(page("a"));
  const go = async (place: string) => {
    dom.go(`#/${place}`);
    await render(page(place));
  };
  assert.deepEqual(moved, [], "the browser says where the first one is");
  await go("b");
  assert.deepEqual(moved, [[0, 0]]);
  await go("c");
  assert.equal(moved.length, 2);
  dom.back();
  await render(page("b"));
  assert.equal(moved.length, 2);
  // By a link to a screen they have been at, they come anew.
  await go("a");
  assert.equal(moved.length, 3);
  await close();
  dom.window.scrollTo = before;
  dom.open("");
});

test("the keys are left alone with other keys held, over a dialog, and when it is turned off", async () => {
  const shown = await open(names);
  for (const held of [
    { ...ctrlK, shiftKey: true },
    { ...ctrlK, ctrlKey: false, metaKey: true },
  ]) {
    const event = fire(active(), "keydown", { key: "k", ...held });
    assert.equal(event.defaultPrevented, false);
  }
  assert.equal(all(shown.host, "dialog").length, 0);
  await away(shown.close);

  const off = await open(names, { palette: false });
  assert.equal(all(one(off.host, "header"), "button").length, 0);
  assert.equal(fire(active(), "keydown", { key: "k", ...ctrlK }).defaultPrevented, false);
  await away(off.close);

  // A question is answered first.
  const ask = { label: "Ask", onSelect() {} };
  const asked = await mount(
    h(
      lib.UiBase,
      null,
      h(lib.ConfirmDialog, {
        open: true,
        title: "Delete",
        text: "All?",
        onConfirm() {},
        onCancel() {},
      }),
      h(lib.CommandPalette, {
        open: false,
        onOpen: () => assert.fail("It opened over a question."),
        onClose() {},
        entries: [ask],
      }),
    ),
  );
  assert.equal(fire(active(), "keydown", { key: "k", ...ctrlK }).defaultPrevented, false);
  await asked.close();
});

test("on a Mac it is Cmd+K, and Ctrl+K stays with the field", async () => {
  const before = dom.window.navigator;
  dom.window.navigator = { ...before, platform: "MacIntel" };
  try {
    const { host, close } = await open(names);
    assert.ok(buttonOf(host, "Go to (⌘K)"));
    assert.equal(fire(active(), "keydown", { key: "k", ...ctrlK }).defaultPrevented, false);
    await key("k", { ...ctrlK, ctrlKey: false, metaKey: true });
    assert.equal(all(host, "dialog").length, 1);
    await away(close);
  } finally {
    dom.window.navigator = before;
  }
});

// --- Who is signed in ---------------------------------------------------------------------------

test("the account says who is signed in, and its menu signs them out", async () => {
  const did: string[] = [];
  const { host, close } = await mount(
    h(
      lib.UiBase,
      null,
      h(lib.AccountMenu, {
        name: "Ada Lovelace",
        note: "ada@example.com",
        items: [{ label: "Profile", onSelect: () => did.push("profile") }],
        onSignOut: () => did.push("out"),
      }),
    ),
  );
  const button = one(host, "button");
  assert.equal(nameOf(button), "Account: Ada Lovelace");
  await click(button);
  assert.deepEqual(all(host, '[role="menuitem"]').map(textOf), ["Profile", "Sign out"]);
  await key("End");
  await click(active());
  assert.deepEqual(did, ["out"]);
  same(active(), button);
  await close();

  const nobody = await mount(
    h(lib.UiBase, null, h(lib.AccountMenu, { onSignIn: () => did.push("in") })),
  );
  await press(nobody.host, "Sign in");
  assert.deepEqual(did, ["out", "in"]);
  await nobody.close();
  const quiet = await mount(h(lib.UiBase, null, h(lib.AccountMenu, { name: "Ada" })));
  assert.equal(all(quiet.host, "button").length, 0);
  assert.match(textOf(quiet.host), /Ada/);
  await quiet.close();
});

test("the app keeps light or dark, and the whole page follows what it gives", async () => {
  const set: Record<string, string> = {};
  const html = dom.document.documentElement;
  const before = html.style;
  html.style = {
    setProperty: (name: string, value: string) => {
      set[name] = value;
    },
    removeProperty: (name: string) => {
      delete set[name];
    },
  };
  const chosen: string[] = [];
  const Hand = () => {
    const [theme, setTheme] = useState("system");
    const onChange = (to: string) => {
      chosen.push(to);
      setTheme(to);
    };
    return h(lib.UiBase, { theme }, h(lib.ThemeSwitch, { value: theme, onChange }));
  };
  try {
    const { host, close } = await mount(h(Hand));
    assert.equal(set["--vui-scheme"], "light dark");
    const group = one(host, '[role="radiogroup"]');
    assert.equal(nameOf(group), "Light or dark");
    const radios = all(group, "input");
    await click(radios[1]!);
    assert.deepEqual(chosen, ["dark"]);
    assert.equal(set["--vui-scheme"], "dark");
    // It is the app that keeps it: nothing is stored here.
    assert.equal(dom.window.localStorage.kept.size, 0);
    await close();
    assert.deepEqual(set, {});
    // Of one inside another, the inner one says, and the outer one again when it is gone.
    const inner = (theme?: string) =>
      h(lib.UiBase, { theme: "light" }, theme ? h(lib.UiBase, { theme }, "Hello") : "Hello");
    const both = await mount(inner("dark"));
    assert.equal(set["--vui-scheme"], "dark");
    await both.render(inner());
    assert.equal(set["--vui-scheme"], "light");
    await both.close();
    assert.deepEqual(set, {});
    // Without a theme the style sheet decides.
    const plain = await mount(h(lib.UiBase, null, "Hello"));
    assert.deepEqual(set, {});
    await plain.close();
  } finally {
    html.style = before;
  }
});

// --- The head of a page -------------------------------------------------------------------------

test("a page has one title, and a screen can have a lead, actions and the way to it", async () => {
  const head = {
    title: { en: "Invoice 15", nb: "Faktura 15" },
    lead: "Sent in January.",
    actions: h(lib.Button, { label: "Send again" }),
    breadcrumbs: [
      { label: "Customers", to: { screen: "a" } },
      { label: "Hammer AS", to: { screen: "a", params: { id: undefined } } },
      { label: "Invoice 15", to: { screen: "b" } },
    ],
  };
  const own = { page: { component: () => h(lib.Screen, head, "Inside"), params: {} } };
  const { host, close } = await open(["a"], { ownScreens: own });
  await act(async () => dom.go("#/page"));
  assert.deepEqual(all(host, "h1").map(textOf), ["Invoice 15"]);
  assert.equal(dom.document.title, "Invoice 15 · Casework");
  const way = all(host, "nav").find((nav) => nameOf(nav) === "Where you are")!;
  // A way that lacks a value is not a link, and neither is the page itself.
  assert.deepEqual(
    all(way, "a").map((a) => [textOf(a), a.getAttribute("href")]),
    [["Customers", "#/a"]],
  );
  assert.equal(textOf(one(way, '[aria-current="page"]')), "Invoice 15");
  assert.match(textOf(one(host, "main")), /Sent in January\./);
  assert.ok(buttonOf(one(host, "main"), "Send again"));
  // A generated screen says nothing of where it is: the document has no order among screens.
  await act(async () => dom.go("#/a"));
  assert.deepEqual(all(host, "nav").map(nameOf), ["Menu"]);
  assert.equal(all(host, ".vui-page-head").length, 0);
  await away(close);
});

test("on paper the page is light, and what is made for paper is all there is", () => {
  const css = readFileSync(join(root, "ui-react/ui.css"), "utf8").replaceAll("\r\n", "\n");
  const paper = css.slice(css.indexOf("@media print"));
  // `theme` is a style of its own on the page, and would win without this.
  assert.match(paper, /:root \{\s+--vui-scheme: light !important;/);
  assert.match(paper, /\.vui-header,\s+\.vui-side-nav,/);
  assert.match(paper, /\.vui-main:has\(\.vui-paper\) > :not\([^{]*\{\s+display: none;/);
});

// --- Found by an independent check --------------------------------------------------------------

test("help stands beside the choice of language, in the header and in the drawer", async () => {
  const help = h(lib.ThemeSwitch, { value: "system", onChange() {} });
  const wide = await open(["a", "b"], { help });
  const header = one(wide.host, "header");
  assert.equal(nameOf(one(header, ".vui-language")), "Language");
  assert.ok(header.querySelector('[role="radiogroup"]'));
  await away(wide.close);
  await narrowly(async () => {
    const { host, close } = await open(["a", "b"], { help });
    assert.equal(one(host, "header").querySelector(".vui-language"), null);
    await press(host, "Menu");
    const drawer = one(host, "dialog");
    assert.ok(drawer.querySelector(".vui-language"));
    assert.ok(drawer.querySelector('[role="radiogroup"]'));
    await away(close);
  });
});

test("the menu in the drawer is read from its title, and not from the fields below it", async () => {
  await narrowly(async () => {
    for (const help of [undefined, h(lib.ThemeSwitch, { value: "system", onChange() {} })]) {
      const { host, close } = await open(["a", "b"], { help });
      await press(host, "Menu");
      const drawer = one(host, "dialog");
      same(active(), one(drawer, "h2"));
      // What Tab comes to after it: the way out, and then every line of the menu.
      const stops = all(drawer, "button, a, select").map(nameOf);
      assert.deepEqual(stops.slice(0, 3), ["Close", "A", "B"]);
      await key("Escape");
      same(active(), buttonOf(host, "Menu"));
      await away(close);
    }
  });
  // Any other dialog still starts at its first field.
  const dialog = await mount(
    h(
      lib.UiBase,
      null,
      h(lib.Dialog, { open: true, onClose() {}, title: "T" }, h("input", { id: "first" })),
    ),
  );
  assert.equal(active().id, "first");
  await dialog.close();
});

test("everything in the palette of the AppShell example can be reached with Ctrl+K", async () => {
  const { Page } = await exampleOf("components.md", "<AppShell");
  const { host, close } = await mount(h(Page));
  await key("k", ctrlK);
  assert.equal(all(host, "dialog").length, 1);
  const lines = all(host, '[role="option"]').map(textOf);
  for (const name of ["Cases", "Hours", "New case"]) {
    assert.ok(
      lines.some((line) => line.includes(name)),
      name,
    );
  }
  await away(close);
});
