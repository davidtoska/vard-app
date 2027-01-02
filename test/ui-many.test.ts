// Work on many rows: choosing them, one command for each, columns, pages, and the rows as a file.
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, type ReactNode, useState } from "react";
import type { Interface } from "../ui-react/context.tsx";
import { type Format, type Row, type ServiceMeta, wordsFor } from "../ui-react/core.ts";
import { csvCell, csvFile, csvValue } from "../ui-react/csv.ts";
import { type FakeElement, textOf } from "./ui-dom.ts";
import {
  active,
  alerts,
  all,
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
  tick,
  write,
} from "./ui-kit.ts";

const meta: ServiceMeta = {
  types: {},
  views: {
    "task.list": {
      entity: "Task",
      params: {},
      fields: {
        id: { type: "uuid" },
        title: { type: "string" },
        hours: { type: "decimal", scale: 1, nullable: true },
        due_on: { type: "date" },
      },
      sort_by: ["title"],
    },
  },
  commands: {
    "task.finish": {
      idempotency: "optional",
      input: { task_id: { type: "uuid" }, note: { type: "string", optional: true } },
    },
  },
};
const ui: Interface = { name: "Many", languages: ["en", "nb"], start: "home", enums: {} };
const show = showIn(meta, ui);

const task = (n: number): Row => ({
  id: `t${n}`,
  title: `Task ${n}`,
  hours: `${n}.5`,
  due_on: "2027-01-15",
});
const tasks = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => task(from + i));
const columns = [{ field: "title" }, { field: "hours" }, { field: "due_on" }];
const finish = {
  command: "task.finish",
  label: "Finish",
  values: (row: Row) => ({ task_id: row.id }),
};
const table = (props: object = {}) =>
  h(lib.DataTable, { view: "task.list", columns, bulk: [finish], ...props });
/** Three rows, and two more after them. */
const inTwo = (_name: string, body: any) =>
  body.page?.cursor || body.cursor || JSON.stringify(body).includes("c1")
    ? page(tasks(4, 5))
    : page(tasks(1, 3), "c1");

const box = fieldOf;
const ticked = (host: FakeElement) =>
  all(one(host, "tbody"), "label").flatMap((label) =>
    label.querySelector("input")?.checked ? [textOf(label)] : [],
  );
const count = (host: FakeElement) => textOf(one(one(host, ".vui-many-head"), '[role="status"]'));
const heads = (host: FakeElement) => all(one(host, "thead"), "th").map(textOf);
const sentTo = (calls: { command: { input: any }[] }) =>
  calls.command.map(({ input }) => input.task_id);

// --- Choosing -----------------------------------------------------------------------------------

test("each row has a box named after it, and the sentence says what is chosen", async () => {
  const api = serviceOf({ view: () => page(tasks(1, 3)) });
  const { host, close } = await show(table(), api.client);
  assert.equal(count(host), "No rows are chosen.");
  const bar = one(host, ".vui-many-bar");
  assert.equal(nameOf(bar), "No rows are chosen.");
  const button = buttonOf(host, "Finish");
  // It is there all the time, and keeps the keyboard, but does nothing yet.
  assert.equal(button.getAttribute("aria-disabled"), "true");
  await press(host, "Finish");
  assert.equal(api.calls.command.length, 0);

  await tick(box(host, "Choose: Task 2"));
  assert.deepEqual(ticked(host), ["Choose: Task 2"]);
  assert.match(count(host), /^1 of the 3 rows shown here are chosen\. Rows that are not shown/);
  const every = box(host, "Choose all the rows that are shown");
  assert.equal((every as any).indeterminate, true);
  await tick(every, true);
  assert.equal(ticked(host).length, 3);
  assert.equal((every as any).indeterminate, false);
  await tick(every, false);
  assert.deepEqual(ticked(host), []);
  await close();
});

test("the choice stays when the user shows more rows, and the new ones are not chosen", async () => {
  const api = serviceOf({ view: inTwo });
  const { host, close } = await show(table(), api.client);
  await tick(box(host, "Choose all the rows that are shown"), true);
  assert.match(count(host), /^3 of the 3 /);
  await press(host, "Show more");
  await settle();
  assert.deepEqual(ticked(host), ["Choose: Task 1", "Choose: Task 2", "Choose: Task 3"]);
  assert.match(count(host), /^3 of the 5 /);
  assert.equal(box(host, "Choose all the rows that are shown").checked, false);
  await tick(box(host, "Choose: Task 5"));
  await press(host, "Finish");
  await settle();
  assert.deepEqual(sentTo(api.calls), ["t1", "t2", "t3", "t5"]);
  await close();
});

test("a row that is no longer shown is not chosen any more", async () => {
  const rows = tasks(1, 3);
  const own = (now: Row[]) => h(lib.DataTable, { rows: now, columns, selectable: true });
  const { host, close, render } = await show(own(rows), serviceOf({}).client);
  const around = (now: Row[]) =>
    h(lib.Provider, { client: serviceOf({}).client, meta, ui, screens: {} }, own(now));
  await tick(box(host, "Choose: Task 1"));
  await tick(box(host, "Choose: Task 2"));
  assert.match(count(host), /^2 of the 3 /);
  await render(around(rows.slice(1)));
  assert.deepEqual(ticked(host), ["Choose: Task 2"]);
  assert.match(count(host), /^1 of the 2 /);
  await close();
});

test("the page can hold the choice itself, in the order of the rows", async () => {
  const said: string[][] = [];
  function Page() {
    const [selected, setSelected] = useState<string[]>(["t3"]);
    return h(lib.DataTable, {
      rows: tasks(1, 3),
      columns,
      selected,
      onSelect: (keys: string[]) => {
        said.push(keys);
        setSelected(keys);
      },
    });
  }
  const { host, close } = await show(h(Page), serviceOf({}).client);
  assert.deepEqual(ticked(host), ["Choose: Task 3"]);
  await tick(box(host, "Choose: Task 1"));
  await press(host, "Choose none");
  assert.deepEqual(said, [["t1", "t3"], []]);
  // The button is gone, and nothing else is beside it: the keyboard is at what it stood in.
  same(active(), one(host, ".vui-many-bar"));
  await close();
});

test("a row that nothing tells from the others cannot be chosen", async () => {
  const rows = [{ title: "A" }, { title: "B" }];
  const plain = [{ field: "title" }];
  const shown = (more: object) =>
    show(
      h(lib.DataTable, { rows, columns: plain, selectable: true, ...more }),
      serviceOf({}).client,
    );
  const without = await shown({});
  assert.deepEqual(all(one(without.host, "tbody"), "input"), []);
  await without.close();
  const named = await shown({ rowKey: (row: any) => row.title });
  await tick(box(named.host, "Choose: B"));
  assert.deepEqual(ticked(named.host), ["Choose: B"]);
  await named.close();
});

// --- One command for each -----------------------------------------------------------------------

test("the command runs once for each row, and the ones that fail stay chosen with their errors", async () => {
  const api = serviceOf({
    view: () => page(tasks(1, 4)),
    command: (_name, { task_id }) => {
      if (task_id === "t2") throw problem("TaskLocked", "The task is locked.");
      if (task_id === "t4") throw problem("Forbidden", "No.");
      return { data: {}, invalidates: ["task.list"] };
    },
  });
  const { host, close } = await show(table(), api.client);
  await tick(box(host, "Choose all the rows that are shown"), true);
  // It is not one transaction, and the user reads that before they press.
  const each = describedBy(buttonOf(host, "Finish"))[1]!;
  assert.equal(each, "Each row is done on its own. When one cannot be done, the others still are.");
  const reads = api.calls.view.length;
  await press(host, "Finish");
  await settle();
  assert.deepEqual(sentTo(api.calls), ["t1", "t2", "t3", "t4"]);
  // A key for each row, and no two the same.
  assert.equal(new Set(api.calls.keys).size, 4);
  assert.ok(api.calls.keys.every((key) => typeof key === "string" && key.length > 10));
  assert.deepEqual(ticked(host), ["Choose: Task 2", "Choose: Task 4"]);
  const said = all(one(host, ".vui-many-bar"), '[role="status"]').map(textOf);
  assert.match(said[1]!, /^Finish: 2 of 4 .*The ones that were not done are still chosen\.$/);
  const failed = all(one(host, ".vui-many-bar"), "li").map(textOf);
  assert.equal(failed.length, 2);
  assert.match(failed[0]!, /^Task 2: The task is locked\.$/);
  assert.match(failed[1]!, /^Task 4: ./);
  // The rows are read again once, and not for each command.
  assert.equal(api.calls.view.length, reads + 1);
  same(active(), buttonOf(host, "Finish"));

  // The ones that failed are tried again, and only them.
  await press(host, "Finish");
  await settle();
  assert.deepEqual(sentTo(api.calls).slice(4), ["t2", "t4"]);
  // The service has answered no: this is a new try, with a new key.
  assert.equal(new Set(api.calls.keys).size, 6);
  await close();
});

test("a row that got no answer is sent again with the same key, so nothing is done twice", async () => {
  let down = true;
  const api = serviceOf({
    view: () => page(tasks(1, 2)),
    command: () => {
      if (down) throw new TypeError("Failed to fetch");
      return undefined;
    },
  });
  const { host, close } = await show(table(), api.client);
  await tick(box(host, "Choose: Task 1"));
  await press(host, "Finish");
  await settle();
  down = false;
  await press(host, "Finish");
  await settle();
  const [first, second] = api.calls.keys;
  assert.equal(first, second);
  assert.deepEqual(ticked(host), []);
  // Done with: the next time is another one.
  await tick(box(host, "Choose: Task 1"));
  await press(host, "Finish");
  await settle();
  assert.notEqual(api.calls.keys[2], first);
  await close();
});

test("the user can stop, and the rows that were not tried are still chosen", async () => {
  const waits = [later(), later(), later()];
  let n = 0;
  const api = serviceOf({ view: () => page(tasks(1, 3)), command: () => waits[n++]!.promise });
  const { host, close } = await show(table(), api.client);
  await tick(box(host, "Choose all the rows that are shown"), true);
  await press(host, "Finish");
  const bar = one(host, '[role="progressbar"]');
  assert.deepEqual(
    [bar.getAttribute("aria-valuenow"), bar.getAttribute("aria-valuemax")],
    ["0", "3"],
  );
  // While it runs, the choice stays as it is, and no second one is started.
  assert.ok(
    all(one(host, "tbody"), "input").every(
      (one) => one.getAttribute("aria-disabled") || one.hasAttribute("disabled"),
    ),
  );
  await press(host, "Finish");
  // To leave now is to leave the rest undone.
  assert.equal(dom.closing(), true);
  await act(async () => waits[0]!.resolve({ data: {}, invalidates: [] }));
  await settle();
  assert.equal(one(host, '[role="progressbar"]').getAttribute("aria-valuenow"), "1");
  await press(host, "Stop");
  await act(async () => waits[1]!.resolve({ data: {}, invalidates: [] }));
  await settle();
  assert.deepEqual(sentTo(api.calls), ["t1", "t2"]);
  assert.deepEqual(ticked(host), ["Choose: Task 3"]);
  assert.match(textOf(one(host, ".vui-many-bar")), /Finish: 2 of 3 .*1 /);
  assert.equal(dom.closing(), false);
  await close();
});

test("nothing more is sent when nobody is signed in any more", async () => {
  const api = serviceOf({
    view: () => page(tasks(1, 3)),
    command: () => {
      throw problem("Unauthorized", "Sign in.");
    },
  });
  const { host, close } = await show(table(), api.client);
  await tick(box(host, "Choose all the rows that are shown"), true);
  await press(host, "Finish");
  await settle();
  assert.deepEqual(sentTo(api.calls), ["t1"]);
  await close();
});

test("the question is asked once for all the rows", async () => {
  const api = serviceOf({ view: () => page(tasks(1, 3)) });
  const { host, close } = await show(
    table({ bulk: [{ ...finish, confirm: "Finish these tasks?" }] }),
    api.client,
  );
  await tick(box(host, "Choose: Task 1"));
  await tick(box(host, "Choose: Task 3"));
  const opener = buttonOf(host, "Finish");
  await press(host, "Finish");
  const question = one(host, '[role="alertdialog"]');
  assert.match(textOf(question), /Finish these tasks\? 2 of the 3 rows/);
  assert.equal(api.calls.command.length, 0);
  await press(question, "Cancel");
  same(active(), opener);
  await press(host, "Finish");
  await press(one(host, '[role="alertdialog"]'), "Finish");
  await settle();
  assert.deepEqual(sentTo(api.calls), ["t1", "t3"]);
  await close();
});

test("what the caller cannot do is not offered, and the service still answers for each row", async () => {
  const none = serviceOf({ view: () => page(tasks(1, 2)), known: { views: ["task.list"] } });
  const without = await show(table(), none.client);
  await settle();
  assert.equal(pressable(without.host).includes("Finish"), false);
  await without.close();
  const some = serviceOf({
    view: () => page(tasks(1, 2)),
    known: { views: ["task.list"], commands: ["task.finish"] },
  });
  const withIt = await show(table(), some.client);
  await settle();
  assert.ok(pressable(withIt.host).includes("Finish"));
  await withIt.close();
});

test("a row whose input cannot be sent is not sent, and says why", async () => {
  const api = serviceOf({
    view: () => page([task(1), { ...task(2), id: "t2", hours: undefined }]),
  });
  const { host, close } = await show(
    table({
      bulk: [{ ...finish, values: (row: Row) => ({ task_id: row.id, note: row.hours }) }],
    }),
    api.client,
  );
  await tick(box(host, "Choose all the rows that are shown"), true);
  await press(host, "Finish");
  await settle();
  // A value that is hidden from the user is never sent as if it was empty.
  assert.deepEqual(sentTo(api.calls), ["t1"]);
  assert.deepEqual(ticked(host), ["Choose: Task 2"]);
  assert.match(textOf(all(one(host, ".vui-many-bar"), "li")[0]!), /^Task 2: ./);
  await close();
});

// --- How the rows are shown ---------------------------------------------------------------------

test("a row is folded out with a button that says whether it is open", async () => {
  const { host, close } = await show(
    h(lib.DataTable, { rows: tasks(1, 2), columns, details: (row: Row) => `About ${row.title}` }),
    serviceOf({}).client,
  );
  const fold = buttonOf(host, "More about: Task 2");
  assert.equal(fold.getAttribute("aria-expanded"), "false");
  assert.equal(textOf(host).includes("About Task 2"), false);
  await press(host, "More about: Task 2");
  assert.equal(fold.getAttribute("aria-expanded"), "true");
  same(active(), fold);
  const shown = dom.document.getElementById(fold.getAttribute("aria-controls")!)!;
  assert.match(textOf(shown), /About Task 2/);
  assert.equal(textOf(host).includes("About Task 1"), false);
  await press(host, "More about: Task 2");
  assert.equal(textOf(host).includes("About Task 2"), false);
  await close();
});

test("the user hides and moves columns, and the last one stays", async () => {
  const { host, close } = await show(
    h(lib.DataTable, { rows: tasks(1, 2), columns, adjustable: true }),
    serviceOf({}).client,
  );
  assert.deepEqual(heads(host), ["Title", "Hours", "Due on"]);
  await press(host, "Columns");
  await press(host, "Move down: Title");
  assert.deepEqual(heads(host), ["Hours", "Title", "Due on"]);
  assert.equal(nameOf(active()), "Move down: Title");
  assert.match(textOf(host), /Title.*2.*3/);
  await press(host, "Move down: Title");
  assert.deepEqual(heads(host), ["Hours", "Due on", "Title"]);
  // At the end, the button keeps the keyboard and moves nothing.
  await press(host, "Move down: Title");
  assert.deepEqual(heads(host), ["Hours", "Due on", "Title"]);
  await tick(fieldOf(host, "Hours"), false);
  await tick(fieldOf(host, "Title"), false);
  assert.deepEqual(heads(host), ["Due on"]);
  const last = fieldOf(host, "Due on");
  assert.equal(last.getAttribute("aria-disabled"), "true");
  await tick(last, false);
  assert.deepEqual(heads(host), ["Due on"]);
  await tick(fieldOf(host, "Compact"), true);
  assert.ok(host.querySelector(".vui-compact") ?? host.querySelector('[data-density="compact"]'));
  await press(host, "As it was at first");
  assert.deepEqual(heads(host), ["Title", "Hours", "Due on"]);
  await close();
});

test("a column that the app adds later is where the app has it", () => {
  const names = (order: string[]) => lib.inOrder(columns, { order }).map(({ name }) => name);
  assert.deepEqual(names([]), ["title", "hours", "due_on"]);
  assert.deepEqual(names(["due_on", "title"]), ["due_on", "title", "hours"]);
  assert.deepEqual(names(["due_on", "gone", "hours"]), ["title", "due_on", "hours"]);
  // Two columns of one field are two columns.
  assert.deepEqual(
    lib.inOrder([{ field: "a" }, { field: "a" }], { order: ["a 2", "a"] }).map(({ name }) => name),
    ["a 2", "a"],
  );
});

test("the page puts its own rows in order, from the heads", async () => {
  function Page() {
    const [sort, setSort] = useState<any>(null);
    const rows = tasks(1, 3);
    return h(lib.DataTable, {
      rows: sort?.dir === "desc" ? rows.reverse() : rows,
      columns,
      sort: sort ? [sort] : [],
      sortable: ["title"],
      onSort: (field: string) => setSort(lib.nextSort(sort, field)),
    });
  }
  const { host, close } = await show(h(Page) as ReactNode, serviceOf({}).client);
  const head = () => all(one(host, "thead"), "th")[0]!;
  const first = () => textOf(all(one(host, "tbody"), "tr")[0]!);
  const button = all(head(), "button")[0]!;
  assert.equal(all(one(host, "thead"), "button").length, 1);
  await act(async () => button.click());
  assert.equal(head().getAttribute("aria-sort"), "ascending");
  await act(async () => button.click());
  assert.equal(head().getAttribute("aria-sort"), "descending");
  assert.match(first(), /^Task 3/);
  await close();
});

// --- Pages --------------------------------------------------------------------------------------

test("the pages around the one that is shown", () => {
  assert.deepEqual(lib.pagesAround(1, 1), [1]);
  assert.deepEqual(lib.pagesAround(3, 7), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(lib.pagesAround(1, 20), [1, 2, 3, 4, 5, null, 20]);
  assert.deepEqual(lib.pagesAround(10, 20), [1, null, 9, 10, 11, null, 20]);
  assert.deepEqual(lib.pagesAround(18, 20), [1, null, 16, 17, 18, 19, 20]);
  for (let at = 1; at <= 20; at++) assert.equal(lib.pagesAround(at, 20).length, 7);
});

test("the pages are a part of the screen with a name, and say which one is shown", async () => {
  const went: number[] = [];
  const sizes: number[] = [];
  const pages = (now: number, total: number) =>
    h(lib.Pagination, {
      page: now,
      onPage: (to: number) => went.push(to),
      total,
      pageSize: 20,
      sizes: [20, 50],
      onPageSize: (size: number) => sizes.push(size),
    });
  const first = await show(pages(1, 95), serviceOf({}).client);
  assert.equal(nameOf(one(first.host, "nav")), "Pages");
  assert.equal(textOf(one(first.host, '[role="status"]')), "1–20 of 95");
  assert.equal(textOf(one(first.host, '[aria-current="page"]')), "1");
  assert.deepEqual(pressable(one(first.host, "nav")), [
    "Previous",
    ...[1, 2, 3, 4, 5].map((n) => `Page ${n}`),
    "Next",
  ]);
  await press(first.host, "Previous");
  await press(first.host, "Page 1");
  assert.deepEqual(went, []);
  await press(first.host, "Next");
  await press(first.host, "Page 5");
  assert.deepEqual(went, [2, 5]);
  await write(fieldOf(first.host, "Rows on a page"), "50");
  assert.deepEqual(sizes, [50]);
  await first.close();
  // A page that is not there any more is the last one, and no rows are one page.
  const last = await show(pages(9, 95), serviceOf({}).client);
  assert.equal(textOf(one(last.host, '[role="status"]')), "81–95 of 95");
  await last.close();
  const none = await show(pages(1, 0), serviceOf({}).client);
  assert.equal(textOf(one(none.host, '[role="status"]')), "0–0 of 0");
  await none.close();
});

// --- As a file ----------------------------------------------------------------------------------

const as = (language: string) => ({ ui, language, words: wordsFor(language) }) as unknown as Format;

test("a cell that starts as a formula is text, and a number is a number", () => {
  for (const start of ["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1", " =1", "\uff1d1"]) {
    assert.match(csvCell(start), /^"?'/, JSON.stringify(start));
  }
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell("Ada"), "Ada");
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
  assert.equal(csvCell("two\nlines"), '"two\nlines"');
  // A number below zero is no formula, and has every digit.
  const km = { type: "decimal", scale: 2 };
  assert.equal(csvValue("-1234567890123456789.50", km, as("en")), "-1234567890123456789.50");
  assert.equal(csvValue("-12.50", km, as("nb")), '"-12,50"');
  // A text in a number's place is a text.
  assert.equal(csvValue("-1+cmd", km, as("en")), `"'-1+cmd"`);
  assert.equal(csvValue("-1", { type: "string" }, as("en")), `"'-1"`);
  assert.equal(csvValue(null, km, as("en")), "");
  assert.equal(csvValue(undefined, km, as("en")), "Not shown to you");
  assert.equal(csvValue("2027-01-15", { type: "date" }, as("nb")), "2027-01-15");
});

test("the sign between the cells follows the decimal sign", () => {
  const lines = [
    ["a", "b"],
    ["1", "2"],
  ];
  assert.equal(csvFile(lines, "en"), "\ufeffa,b\r\n1,2\r\n");
  assert.equal(csvFile(lines, "nb"), "\ufeffa;b\r\n1;2\r\n");
});

test("the file has the rows and the columns that are shown, and says when there are more", async () => {
  const saved: { text: string; name: string }[] = [];
  const url = globalThis.URL as any;
  const { createObjectURL, revokeObjectURL } = url;
  let blob: Blob | null = null;
  url.createObjectURL = (given: Blob) => {
    blob = given;
    return "blob:1";
  };
  url.revokeObjectURL = () => {};
  const original = dom.document.createElement.bind(dom.document);
  dom.document.createElement = ((tag: string) => {
    const made = original(tag);
    if (tag === "a") made.click = () => saved.push({ text: "", name: (made as any).download });
    return made;
  }) as typeof dom.document.createElement;
  try {
    const api = serviceOf({
      view: (name, body) => {
        const answer = inTwo(name, body) as any;
        answer.items[0] = { ...answer.items[0], title: "=1+1", hours: null };
        return answer;
      },
    });
    const { host, close } = await show(
      table({ csv: "tasks", bulk: undefined, adjustable: true }),
      api.client,
      { language: "nb" },
    );
    const button = buttonOf(host, "Last ned som CSV");
    assert.match(describedBy(button)[0]!, /bare de 3 radene som vises her, og det finnes flere/);
    await press(host, "Last ned som CSV");
    assert.equal(saved[0]?.name, "tasks.csv");
    const bytes = new Uint8Array(await blob!.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.deepEqual((await blob!.text()).replace("\ufeff", "").split("\r\n"), [
      "Title;Hours;Due on",
      `"'=1+1";;2027-01-15`,
      'Task 2;"2,5";2027-01-15',
      'Task 3;"3,5";2027-01-15',
      "",
    ]);
    // Nothing was read for it: it is the rows that are here.
    assert.equal(api.calls.view.length, 1);
    await press(host, "Vis flere");
    await settle();
    assert.match(describedBy(buttonOf(host, "Last ned som CSV"))[0]!, /de 5 radene som vises her/);
    await close();
  } finally {
    Object.assign(url, { createObjectURL, revokeObjectURL });
    dom.document.createElement = original as typeof dom.document.createElement;
  }
});

test("a generated list has no boxes, no choice of columns and no file", async () => {
  const api = serviceOf({ view: () => page(tasks(1, 3)) });
  const { host, close } = await show(h(lib.List, { view: "task.list", columns }), api.client);
  assert.deepEqual(all(host, "input"), []);
  assert.equal(host.querySelector(".vui-many-bar"), null);
  assert.equal(host.querySelector(".vui-table-tools"), null);
  await key("x");
  assert.deepEqual(alerts(host), []);
  await close();
});
