// What the tests of the components share: React over the document of ui-dom.ts, ways to find and
// to press, and a made-up service that answers what a test says.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createServer } from "vite";
import type { Interface, Option, ScreenDef, UiClient } from "../ui-react/context.tsx";
import type { CallerAnswer, Check, ServiceMeta } from "../ui-react/core.ts";
import { type FakeElement, fire, installDom, textOf, typeIn } from "./ui-dom.ts";

export const root = fileURLToPath(new URL("..", import.meta.url));
export const dom = installDom();

type Lib = typeof import("../ui-react/components.tsx");
type Context = typeof import("../ui-react/context.tsx");
/** The components, when the tests run. */
export const lib = {} as Lib &
  Pick<Context, "Provider"> &
  // Not for an app, but what they work out is tested on its own.
  Pick<typeof import("../ui-react/data-table.tsx"), "inOrder"> &
  Pick<typeof import("../ui-react/pagination.tsx"), "pagesAround"> &
  Pick<typeof import("../ui-react/avatar.tsx"), "initialsOf"> &
  Pick<typeof import("../ui-react/chart.tsx"), "barsOf"> &
  Pick<typeof import("../ui-react/tree.tsx"), "treeKey" | "treeLines">;
let createRoot: typeof import("react-dom/client").createRoot;
let stop = async () => {};
let load: (file: string) => Promise<any>;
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
  load = (file) => vite.ssrLoadModule(file);
  const { Provider } = (await vite.ssrLoadModule("/context.tsx")) as Context;
  const { inOrder } = await vite.ssrLoadModule("/data-table.tsx");
  const { pagesAround } = await vite.ssrLoadModule("/pagination.tsx");
  const { initialsOf } = await vite.ssrLoadModule("/avatar.tsx");
  const { barsOf } = await vite.ssrLoadModule("/chart.tsx");
  const { treeKey, treeLines } = await vite.ssrLoadModule("/tree.tsx");
  const own = { initialsOf, barsOf, treeKey, treeLines };
  const inside = { Provider, inOrder, pagesAround, ...own };
  Object.assign(lib, await vite.ssrLoadModule("/components.tsx"), inside);
});
after(() => stop());

/** Runs the example in docs/ that has this text in it, over the same components as the tests. */
export async function exampleOf(doc: string, has: string): Promise<any> {
  const text = readFileSync(join(root, "docs", doc), "utf8").replaceAll("\r\n", "\n");
  const found = [...text.matchAll(/```tsx\n([\s\S]*?)```/g)].filter(([, code]) =>
    code!.includes(has),
  );
  assert.equal(found.length, 1, `One example in ${doc} has ${has}`);
  const out = mkdtempSync(join(root, "test/.ui-example-"));
  try {
    const file = join(out, "example.tsx");
    const components = "../../ui-react/components.tsx";
    writeFileSync(file, found[0]![1]!.replaceAll("../gen/ui/lib/components.tsx", components));
    return await load(file);
  } finally {
    rmSync(out, { recursive: true });
  }
}

export const h = createElement as (
  type: any,
  props?: object | null,
  ...children: ReactNode[]
) => ReactElement;

/** Lets React, and the requests that were answered, finish. */
export const settle = (ms = 0) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

export async function mount(node: ReactNode) {
  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const reactRoot = createRoot(host as unknown as Element);
  const render = async (node: ReactNode) => {
    await act(async () => reactRoot.render(node));
    await settle();
  };
  await render(node);
  const close = async () => {
    await act(async () => reactRoot.unmount());
    dom.document.body.removeChild(host);
  };
  return { host, close, render };
}

// --- Finding and pressing -----------------------------------------------------------------------

export const all = (host: FakeElement, selector: string) => host.querySelectorAll(selector);
export const one = (host: FakeElement, selector: string) => {
  const found = host.querySelector(selector);
  if (!found) assert.fail(`Nothing matches ${selector} in ${host.outerHTML}`);
  return found;
};
/** What an element is called, the way a screen reader finds it. */
export const nameOf = (element: FakeElement) => {
  const by = element.getAttribute("aria-labelledby");
  if (by) {
    return by
      .split(" ")
      .map((id) => textOf(dom.document.getElementById(id)))
      .join(" ");
  }
  return element.getAttribute("aria-label") ?? textOf(element);
};
/** The names of the buttons and the links, in their order. */
export const pressable = (host: FakeElement) => all(host, "button, a").map(nameOf);
export const buttonOf = (host: FakeElement, name: string) => {
  const found = all(host, "button, a").find((button) => nameOf(button) === name);
  if (!found) assert.fail(`No button "${name}" in ${host.outerHTML}`);
  return found;
};
export const click = (element: FakeElement) =>
  act(async () => {
    element.focus();
    element.click();
  });
export const press = (host: FakeElement, name: string) => click(buttonOf(host, name));
export const write = (field: FakeElement, value: string) => act(async () => typeIn(field, value));
/** Ticks a box, or takes the tick away, as a press on it does. */
export const tick = (box: FakeElement, on = !box.checked) =>
  act(async () => {
    box.focus();
    box.checked = on;
    box.click();
  });
/** The keyboard leaves a field. */
export const leave = (field: FakeElement) => act(async () => void fire(field, "focusout", {}));
export const submit = (host: FakeElement) =>
  act(async () => void fire(one(host, "form"), "submit"));
/** A key, where the keyboard is. */
export const key = (name: string, init: object = {}) =>
  act(async () => fire(dom.document.activeElement, "keydown", { key: name, ...init }));
export const active = () => dom.document.activeElement as FakeElement;
export const same = (found: unknown, wanted: unknown) =>
  assert.ok(found === wanted, `Found ${String((found as FakeElement)?.outerHTML ?? found)}`);
export const fieldOf = (host: FakeElement, label: string) => {
  const found = all(host, "label").find((one) => textOf(one) === label);
  if (!found) assert.fail(`No label "${label}" in ${host.outerHTML}`);
  const id = found.getAttribute("for");
  const field = id ? dom.document.getElementById(id) : found.querySelector("input");
  if (!field) assert.fail(`The label "${label}" is not tied to a field`);
  return field;
};
/** The time of a field for a date with a time. The label is the one of its date. */
export const clockOf = (host: FakeElement, label: string) => {
  const found = dom.document.getElementById(`${fieldOf(host, label).id}-time`);
  return found ?? assert.fail(`No time at "${label}"`);
};
/** Writes a date with a time, such as "03/02/2026 10:00", as a user does: one after the other. */
export async function writeMoment(host: FakeElement, label: string, text: string) {
  const [day = "", time = ""] = text.split(" ");
  await write(fieldOf(host, label), day);
  await write(clockOf(host, label), time);
}
export const describedBy = (element: FakeElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => textOf(dom.document.getElementById(id)));
export const alerts = (host: FakeElement) => all(host, '[role="alert"]').map(textOf);

// --- A service ----------------------------------------------------------------------------------

export const page = (items: object[], next: string | null = null) => ({
  items,
  page_info: { has_more: next !== null, next_cursor: next },
});

/** A promise that the test settles when it wants to. */
export function later<T = any>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}

export const problem = (code: string, message: string, more: object = {}) =>
  Object.assign(new Error(message), { code, ...more });

export interface Answers {
  view?(name: string, body: any): unknown;
  command?(name: string, input: any): unknown;
  /** The parts of the answer that are not as `known` has them, or the answer to each check. */
  caller?(checks: Check[]): Partial<CallerAnswer> | Promise<Partial<CallerAnswer>>;
  /** Without it, the client has no `caller`. */
  known?: Partial<CallerAnswer>;
  options?: Partial<UiClient["options"]>;
  files?: Partial<UiClient["files"]>;
}

export const NOW = "2027-01-02T09:00:00.000Z";

/** A service that answers what the test says, and remembers what it was asked. */
export function serviceOf(answers: Answers) {
  const calls = {
    view: [] as { name: string; body: any }[],
    command: [] as { name: string; input: any }[],
    /** The idempotency key of each command. */
    keys: [] as (string | undefined)[],
    caller: [] as (Check[] | undefined)[],
  };
  const client = {
    view: async (name: string, body: any) => {
      calls.view.push({ name, body });
      return (await answers.view?.(name, body)) ?? page([]);
    },
    command: async (name: string, input: any, request?: { idempotencyKey?: string }) => {
      calls.command.push({ name, input });
      calls.keys.push(request?.idempotencyKey);
      return (await answers.command?.(name, input)) ?? { data: {}, invalidates: [] };
    },
    options: { list: async () => ({ items: [] as Option[] }), ...answers.options },
    files: answers.files ?? {},
  } as unknown as UiClient;
  if (answers.known || answers.caller) {
    client.caller = async (checks) => {
      calls.caller.push(checks);
      const more = await answers.caller?.(checks ?? []);
      return {
        actor: { id: "u1" },
        now: NOW,
        views: [],
        commands: [],
        choice_sets: [],
        checks: (checks ?? []).map(() => true),
        ...answers.known,
        ...more,
      };
    };
  }
  const asked = (view: string) => calls.view.filter((c) => c.name === view).map((c) => c.body);
  return { client, calls, asked };
}

/** Shows components as a screen of an interface would. */
export const showIn =
  (meta: ServiceMeta, ui: Interface) =>
  async (node: ReactNode, client: UiClient, more: object = {}) => {
    const around = (client: UiClient, more: object) =>
      h(lib.Provider, { client, meta, ui, screens: {}, ...more }, node);
    const shown = await mount(around(client, more));
    const as = (next: UiClient) => shown.render(around(next, more));
    return { ...shown, as };
  };

/** Shows a whole interface, with its menu and its addresses. */
export const appOf =
  (meta: ServiceMeta, ui: Interface) =>
  async (screens: Record<string, ScreenDef>, client: UiClient, more: object = {}) => {
    const around = (client: UiClient) => h(lib.VardUi, { client, meta, ui, screens, ...more });
    const shown = await mount(around(client));
    return { ...shown, as: (next: UiClient) => shown.render(around(next)) };
  };
