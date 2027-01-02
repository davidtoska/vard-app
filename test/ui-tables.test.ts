// Tables with totals, key figures and the fields of a row.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { act } from "react";
import type { Interface } from "../ui-react/context.tsx";
import {
  type Format,
  formatValue,
  groupFields,
  relationMeta,
  rowKey,
  rowLabel,
  type ServiceMeta,
  viewField,
  wordsFor,
} from "../ui-react/core.ts";
import { textOf } from "./ui-dom.ts";
import {
  active,
  alerts,
  all,
  describedBy,
  h,
  later,
  lib,
  nameOf,
  one,
  page,
  press,
  root,
  same,
  serviceOf,
  settle,
  showIn,
} from "./ui-kit.ts";

const uuid = { type: "uuid" };
const text = { type: "string" };
const km = { type: "decimal", scale: 2 };
const count = { type: "int", total: "count" } as const;
const sumKm = { ...km, total: "sum" } as const;
const tripFields = { id: uuid, title: text, team: { ...text, nullable: true }, km };
const meta: ServiceMeta = {
  types: { Season: { values: ["summer", "winter"] } },
  views: {
    "trip.list": {
      entity: "Trip",
      params: { team: { type: "string", optional: true } },
      fields: tripFields,
      sort_by: ["title"],
    },
    // A report: each row is a group.
    "trip.by_team": {
      entity: "Trip",
      params: {},
      fields: {
        team: { ...text, nullable: true },
        season: { type: "Season" },
        km: sumKm,
        trips: count,
      },
    },
    "trip.total": {
      entity: "Trip",
      params: { team: { type: "string", optional: true } },
      fields: { sum_km: sumKm, trips: count },
    },
    "user.list": {
      entity: "User",
      params: {},
      fields: { id: uuid, name: text },
      include: {
        hikes: {
          kind: "many",
          entity: "Hike",
          fields: { count, km: sumKm },
          single: true,
        },
        friends: { kind: "many", entity: "User", fields: { name: text } },
      },
    },
  },
  commands: { "trip.drop": { input: { id: uuid } } },
};
const ui: Interface = {
  name: "Trips",
  languages: ["en", "nb"],
  start: "home",
  enums: {
    Season: { summer: { en: "Summer", nb: "Sommer" }, winter: { en: "Winter", nb: "Vinter" } },
  },
};
const show = showIn(meta, ui);
const hidden = "Not shown to you";
const heads = (host: any) => all(one(host, "thead"), "th").map(textOf);
const lines = (host: any, part: string) =>
  all(one(host, part), "tr").map((row) => all(row, "td, th").map(textOf));

// --- Groups --------------------------------------------------------------------------------------

test("the key of a group is made from all its group fields, also the ones that are `null`", () => {
  const view = meta.views["trip.by_team"]!;
  const groups = groupFields(view);
  assert.deepEqual(groups, ["team", "season"]);
  const keys = [
    { team: "a", season: "summer", km: "1.00" },
    { team: "a", season: "winter", km: "1.00" },
    { team: null, season: "winter", km: "1.00" },
    { team: "null", season: "winter", km: "1.00" },
  ].map((row) => rowKey(row, 0, groups));
  assert.equal(new Set(keys).size, 4);
  // The same group with another sum is the same row.
  assert.equal(rowKey({ team: "a", season: "summer", km: "9.00" }, 5, groups), keys[0]);
  assert.equal(groupFields(meta.views["trip.list"]), null);
  assert.equal(rowKey({ id: "t1" }, 3), "id t1");
  assert.equal(rowKey({}, 3), "at 3");
});

test("a relation that is only totals is read by its path, and is no table of rows", () => {
  const view = meta.views["user.list"];
  assert.deepEqual(viewField(view, "hikes.count")?.field, count);
  assert.equal(relationMeta(view, "hikes"), undefined);
  assert.equal(viewField(view, "friends.name"), undefined);
  assert.ok(relationMeta(view, "friends"));
});

test("a decimal of more than 18 digits keeps every digit", () => {
  const format: Format = { language: "en", words: wordsFor("en"), enumLabel: () => undefined };
  const long = "1234567890123456789012345.67";
  assert.equal(formatValue(long, km, format), "1,234,567,890,123,456,789,012,345.67");
});

test("a group that is `null` has words of its own, and a sum that is left out is not zero", async () => {
  const api = serviceOf({
    view: () =>
      page([
        { team: "North", season: "summer", km: "12345678901234567890.12", trips: 3 },
        { team: null, season: "summer", trips: 0 },
      ]),
  });
  const { host, close } = await show(
    h(lib.DataTable, {
      view: "trip.by_team",
      columns: [{ field: "team" }, { field: "season" }, { field: "km" }, { field: "trips" }],
      rowActions: () => h(lib.Button, { label: "Look" }),
    }),
    api.client,
  );
  assert.deepEqual(
    lines(host, "tbody").map((row) => row.slice(0, 4)),
    [
      ["North", "Summer", "12,345,678,901,234,567,890.12", "3"],
      ["Not set", "Summer", hidden, "0"],
    ],
  );
  await close();
});

test("a path into totals is a column, and one that no row has is left out with its head", async () => {
  const api = serviceOf({
    view: () =>
      page([
        { id: "u1", name: "Ada", hikes: { count: 2 } },
        { id: "u2", name: "Bo", hikes: { count: 0 } },
      ]),
  });
  const columns = [
    { field: "name" },
    { field: "hikes.count", label: "Hikes" },
    { field: "hikes.km" },
  ];
  const { host, close } = await show(h(lib.DataTable, { view: "user.list", columns }), api.client);
  assert.deepEqual(heads(host), ["Name", "Hikes"]);
  assert.deepEqual(lines(host, "tbody"), [
    ["Ada", "2"],
    ["Bo", "0"],
  ]);
  await close();
});

// --- Rows the page has ---------------------------------------------------------------------------

interface Trip {
  id: string;
  title: string;
  km: string | null;
  day: string;
}
const trips: Trip[] = [
  { id: "a", title: "Long", km: "1200.50", day: "2027-01-02" },
  { id: "b", title: "Short", km: null, day: "2027-01-03" },
];
const tripColumns = [
  { field: "title" },
  { field: "km", label: { en: "Distance", nb: "Lengde" }, type: km },
  { field: "day", type: "date" },
  { field: "title", label: "Own", cell: (row: Trip) => h("b", null, `<${row.title}>`) },
];

test("a table over the rows of a page has types, its own cells, and the name of its caption", async () => {
  const { host, close } = await show(
    h(lib.DataTable, { rows: trips, columns: tripColumns, caption: "Trips this week" }),
    serviceOf({}).client,
  );
  const table = one(host, "table");
  assert.equal(nameOf(table), "Trips this week");
  assert.deepEqual(heads(host), ["Title", "Distance", "Day", "Own"]);
  assert.deepEqual(lines(host, "tbody"), [
    ["Long", "1,200.50", "Jan 2, 2027", "<Long>"],
    ["Short", "–No value", "Jan 3, 2027", "<Short>"],
  ]);
  // Numbers stand under each other, and so does the head above them.
  assert.deepEqual(
    all(host, "tr").map((row) => row.childNodes.map((cell: any) => cell.getAttribute("class"))),
    [
      [null, "vui-number", null, null],
      [null, "vui-number", null, null],
      [null, "vui-number", null, null],
    ],
  );
  // On a narrow screen each value has the label of its column with it.
  assert.equal(all(host, "td")[1]!.getAttribute("data-label"), "Distance");
  await close();
});

test("a head that stays is in a frame that the keyboard can reach and scroll", async () => {
  const { host, close } = await show(
    h(lib.DataTable, {
      rows: trips,
      columns: tripColumns,
      caption: "Trips",
      stickyHead: true,
      stickyColumn: true,
    }),
    serviceOf({}).client,
  );
  const frame = one(host, "section");
  assert.equal(frame.getAttribute("tabindex"), "0");
  assert.equal(nameOf(frame), "Trips");
  assert.match(one(host, "table").getAttribute("class")!, /vui-stick-column/);
  await close();
});

test("the page says when its rows are on their way, are none, or could not be read", async () => {
  let tried = 0;
  const table = (more: object) =>
    h(lib.DataTable, { rows: null, columns: tripColumns, onRetry: () => tried++, ...more });
  const shown = async (more: object) => show(table(more), serviceOf({}).client);
  const waiting = await shown({});
  assert.equal(textOf(one(waiting.host, '[role="status"]')), "Loading…");
  assert.equal(one(waiting.host, ".vui-list").getAttribute("aria-busy"), "true");
  await waiting.close();
  const empty = await shown({ rows: [], empty: "No trips yet." });
  assert.equal(textOf(one(empty.host, ".vui-empty")), "No trips yet.");
  await empty.close();
  const failed = await shown({ error: new TypeError("fetch failed") });
  assert.equal(alerts(failed.host).length, 1);
  assert.equal(one(failed.host, ".vui-list").getAttribute("aria-busy"), null);
  await press(failed.host, "Try again");
  assert.equal(tried, 1);
  await failed.close();
  // The rows from before stay under the error.
  const kept = await shown({ rows: trips, error: new TypeError("fetch failed") });
  assert.equal(alerts(kept.host).length, 1);
  assert.equal(lines(kept.host, "tbody").length, 2);
  await kept.close();
});

test("rows with the same key are still a row each", async () => {
  const twice = [trips[0], trips[0]];
  const errors: unknown[] = [];
  const { error } = console;
  console.error = (...said) => errors.push(said);
  const { host, close } = await show(
    h(lib.DataTable, { rows: twice, columns: tripColumns, rowKey: () => "same" }),
    serviceOf({}).client,
  );
  console.error = error;
  assert.equal(lines(host, "tbody").length, 2);
  assert.deepEqual(errors, []);
  await close();
});

// --- Totals --------------------------------------------------------------------------------------

test("totals are the ones that are given, and never the sum of the rows", async () => {
  const totals = {
    values: { km: "99999999999999999999.99", day: undefined },
    followsFilters: true,
  };
  const { host, close } = await show(
    h(lib.DataTable, { rows: trips, columns: tripColumns, totals }),
    serviceOf({}).client,
  );
  // One that is left out says so. A column without a total is empty.
  assert.deepEqual(lines(host, "tfoot"), [["Total", "99,999,999,999,999,999,999.99", hidden, ""]]);
  assert.equal(one(one(host, "tfoot"), "th").getAttribute("scope"), "row");
  assert.equal(host.querySelector(".vui-total-note"), null);
  await close();
  // Without totals there is no foot, however many numbers there are.
  const without = await show(
    h(lib.DataTable, { rows: trips, columns: tripColumns }),
    serviceOf({}).client,
  );
  assert.equal(without.host.querySelector("tfoot"), null);
  await without.close();
});

test("it is said beside the totals when they do not follow the filters", async () => {
  const api = serviceOf({
    view: (name) =>
      name === "trip.total"
        ? page([{ sum_km: "500.00", trips: 40 }])
        : page([{ id: "t1", title: "Long", team: "North", km: "12.00" }], "next"),
  });
  const table = (params: object, totals: object) =>
    h(lib.DataTable, {
      view: "trip.list",
      params,
      columns: [{ field: "title" }, { field: "km" }],
      totals: { view: "trip.total", fields: { km: "sum_km" }, ...totals },
    });
  const other = await show(table({ team: "North" }, {}), api.client);
  // The view has worked it out from all the rows, and not only from the page that is read.
  assert.deepEqual(lines(other.host, "tfoot"), [["Total", "500.00"]]);
  assert.deepEqual(describedBy(one(other.host, "table")), [
    "The totals do not follow the filters: they are of more rows than the ones shown here.",
  ]);
  await other.close();
  const same = await show(table({ team: "North" }, { params: { team: "North" } }), api.client);
  assert.deepEqual(describedBy(one(same.host, "table")), []);
  await same.close();
  const said = await show(table({}, { followsFilters: false }), api.client);
  assert.equal(describedBy(one(said.host, "table")).length, 1);
  await said.close();
});

test("a grouped view gives a line for each group, and totals that fail leave the rows", async () => {
  const api = serviceOf({
    view: (name) =>
      name === "trip.by_team"
        ? page([
            { team: "North", season: "summer", km: "5.00", trips: 1 },
            { team: null, season: "winter", trips: 2 },
          ])
        : page([{ id: "t1", title: "Long", km: "12.00" }]),
  });
  const table = h(lib.DataTable, {
    view: "trip.list",
    columns: [{ field: "title" }, { field: "km" }],
    totals: { view: "trip.by_team" },
  });
  const { host, close } = await show(table, api.client);
  assert.deepEqual(lines(host, "tfoot"), [
    ["North · Summer", "5.00"],
    ["Not set · Winter", hidden],
  ]);
  await close();

  let fails = true;
  const failing = serviceOf({
    view: (name) => {
      if (name === "trip.by_team" && fails) throw new TypeError("fetch failed");
      return page([{ id: "t1", title: "Long", km: "12.00" }]);
    },
  });
  const failed = await show(table, failing.client);
  assert.equal(lines(failed.host, "tbody").length, 1);
  assert.deepEqual(alerts(failed.host), ["Total: The service did not answer.Try again"]);
  fails = false;
  await press(failed.host, "Try again");
  await settle();
  assert.deepEqual(alerts(failed.host), []);
  await failed.close();
  // Totals in a view the caller cannot use are not there, and are not asked for.
  const closed = serviceOf({
    known: { views: ["trip.list"] },
    view: () => page([{ id: "t1", title: "Long", km: "12.00" }]),
  });
  const less = await show(table, closed.client);
  assert.equal(less.host.querySelector("tfoot"), null);
  assert.deepEqual(closed.asked("trip.by_team"), []);
  await less.close();
});

test("a table over a view can be ordered, read on and opened, and waits for its rows", async () => {
  const first = later();
  const api = serviceOf({
    view: (_name, body) =>
      body.cursor ? page([{ id: "t2", title: "B", km: "2.00" }]) : first.promise,
  });
  const { host, close } = await show(
    h(lib.DataTable, {
      view: "trip.list",
      columns: [{ field: "title" }, { field: "km" }],
      open: (row: object) => ({ screen: "trip", params: { id: lib.at(row, "id") } }),
    }),
    api.client,
  );
  assert.equal(textOf(one(host, '[role="status"]')), "Loading…");
  await act(async () => first.resolve(page([{ id: "t1", title: "A", km: "1.00" }], "next")));
  await settle();
  assert.equal(all(host, "a")[0]!.getAttribute("href"), "#/trip?id=t1");
  await press(host, "Show more");
  await settle();
  assert.equal(lines(host, "tbody").length, 2);
  same(active(), all(one(host, "tbody"), "tr")[1]);
  await press(host, "Title↕");
  await settle();
  assert.deepEqual(api.asked("trip.list").at(-1).sort_by, [{ field: "title", dir: "asc" }]);
  await close();
  // A view the caller cannot use is not asked, and there is no table.
  const closed = serviceOf({ known: {} });
  const none = await show(
    h(lib.DataTable, { view: "trip.list", columns: [{ field: "title" }] }),
    closed.client,
  );
  assert.equal(none.host.querySelector("table"), null);
  assert.deepEqual(closed.calls.view, []);
  await none.close();
});

// --- Figures and fields --------------------------------------------------------------------------

test("a key figure is a name and its value, and one that is left out is never zero", async () => {
  const api = serviceOf({
    view: () => page([{ trips: 12500 }]),
    known: { views: ["trip.total"] },
  });
  const { host, close } = await show(
    h(
      lib.StatGroup,
      { label: "This year" },
      h(lib.Stat, { label: "Trips", view: "trip.total", field: "trips", note: "All teams" }),
      h(lib.Stat, { label: "Distance", view: "trip.total", field: "sum_km" }),
      h(lib.Stat, { label: "Cost", value: "1234.50", type: km }),
      h(lib.Stat, { label: "Zero", value: 0, type: "int" }),
      h(lib.Stat, { label: "Gone", value: undefined, type: "int" }),
      // A figure in a view the caller cannot use is not there.
      h(lib.Stat, { label: "Closed", view: "user.list", field: "name" }),
    ),
    api.client,
  );
  const list = one(host, "dl");
  assert.equal(nameOf(list), "This year");
  assert.deepEqual(all(host, "dt").map(textOf), ["Trips", "Distance", "Cost", "Zero", "Gone"]);
  assert.deepEqual(all(host, ".vui-figure").map(textOf), [
    "12,500",
    hidden,
    "1,234.50",
    "0",
    hidden,
  ]);
  await close();
  // A figure that stands alone is still in a list: a name and a value belong in one.
  const alone = await show(h(lib.Stat, { label: "One", value: 1, type: "int" }), api.client);
  assert.equal(all(alone.host, "dl").length, 1);
  await alone.close();
});

test("the fields of a row have their labels, and a field that is left out has none", async () => {
  const { host, close } = await show(
    h(lib.DescriptionList, {
      row: { title: "Long", km: "5", season: null },
      fields: [
        { field: "title" },
        { field: "km", label: "Distance" },
        { field: "season" },
        { field: "secret" },
      ],
      types: { km },
    }),
    serviceOf({}).client,
  );
  assert.deepEqual(all(host, "dt").map(textOf), ["Title", "Distance", "Season"]);
  assert.deepEqual(all(host, "dd").map(textOf), ["Long", "5.00", "–No value"]);
  await close();
});

test("a text has its line breaks in a detail, in a table and in cards", async () => {
  const note = "One line.\n\nAnother one.";
  const shown = [
    h(lib.DescriptionList, { row: { note }, fields: [{ field: "note" }], types: { note: text } }),
    ...["table", "cards"].map((layout) =>
      h(lib.DataTable, { layout, rows: [{ note }], columns: [{ field: "note" }] }),
    ),
  ];
  for (const node of shown) {
    const { host, close } = await show(node, serviceOf({}).client);
    const lines = one(host, '[data-field="note"]').querySelector(".vui-lines");
    assert.equal(lines?.textContent, note);
    await close();
  }
  const css = readFileSync(join(root, "ui-react/ui.css"), "utf8");
  assert.match(css, /\.vui-lines \{[^}]*white-space: pre-line;/);
});

test("a label of several fields passes over what is empty, and what may not be read", () => {
  const format: Format = { language: "nb", words: wordsFor("nb"), enumLabel: () => undefined };
  const view = meta.views["trip.list"];
  const label = ["title", "team", "km"];
  const of = (row: object) => rowLabel(row, label, view, format);
  assert.equal(of({ title: "Tur", team: "Nord", km: "5" }), "Tur · Nord · 5,00");
  assert.equal(of({ title: "Tur", team: null }), "Tur");
  assert.equal(of({}), null);
  assert.equal(rowLabel({ title: "Tur" }, "title", view, format), "Tur");
});
