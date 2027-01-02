// Dates: what a day is, how it is written and read, the calendar, and the fields that have them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, type ReactNode, useState } from "react";
import type { Interface } from "../ui-react/context.tsx";
import { fromState, type ServiceMeta, toState } from "../ui-react/core.ts";
import {
  addDays,
  addMonths,
  dayForm,
  dayKey,
  firstWeekday,
  isDay,
  readDay,
  sayDay,
  weekOf,
  weeksOf,
  writeDay,
} from "../ui-react/dates.ts";
import { WORDS } from "../ui-react/words.ts";
import { type FakeElement, textOf } from "./ui-dom.ts";
import {
  active,
  alerts,
  all,
  buttonOf,
  click,
  clockOf,
  describedBy,
  fieldOf,
  h,
  key,
  leave,
  lib,
  NOW,
  nameOf,
  one,
  press,
  same,
  serviceOf,
  settle,
  showIn,
  write,
  writeMoment,
} from "./ui-kit.ts";

// The clocks are moved in Oslo on 28 March and 31 October 2027.
process.env.TZ = "Europe/Oslo";

const meta: ServiceMeta = {
  service: { name: "dates", time_zone: "Europe/Oslo" },
  types: {},
  views: {},
  commands: {
    "task.plan": {
      input: {
        due_on: { type: "date", nullable: true, optional: true },
        starts_at: { type: "timestamp", nullable: true, optional: true },
      },
    },
  },
};
const ui: Interface = { name: "Dates", languages: ["en", "nb"], start: "home", enums: {} };
const show = showIn(meta, ui);
const TODAY = "2027-01-15";

/** A field as a page has it: it holds the value, and remembers all it was told. */
function held<T>(Component: any, first: T, props: object = {}) {
  const said: unknown[] = [];
  let set: (value: unknown) => void = () => {};
  function Page() {
    const [value, setValue] = useState<unknown>(first);
    set = setValue;
    return h(Component, {
      label: "Due",
      today: TODAY,
      ...props,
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
  };
}
const shown = (node: ReactNode, language = "en") => show(node, serviceOf({}).client, { language });
const day = (host: FakeElement, iso: string) => one(host, `[data-day="${iso}"]`);
const chosen = (host: FakeElement) =>
  all(host, '[aria-selected="true"]').map((cell) => textOf(cell));

test("leap years, and the ends of months", () => {
  for (const [text, is] of [
    ["2028-02-29", true],
    ["2027-02-29", false],
    ["2000-02-29", true],
    ["2100-02-29", false],
    ["2027-04-31", false],
    ["2027-13-01", false],
    ["2027-1-1", false],
  ] as const) {
    assert.equal(isDay(text), is, text);
  }
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2027-02-28", 1), "2027-03-01");
  assert.equal(addDays("2027-12-31", 1), "2028-01-01");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  // A year on from a day that only some years have.
  assert.equal(addMonths("2028-02-29", 12), "2029-02-28");
  assert.equal(addMonths("2028-02-29", -12), "2027-02-28");
  assert.equal(readDay("29.02.2028", "nb"), "2028-02-29");
  assert.equal(readDay("29.02.2027", "nb"), null);
  assert.deepEqual(weeksOf("2028-02-10", 1).at(-1), [
    "2028-02-28",
    "2028-02-29",
    ...Array(5).fill(null),
  ]);
});

test("every day of a year follows the one before, also where the clocks are moved", () => {
  let at = "2027-01-01";
  const seen = new Set<string>();
  for (let n = 0; n < 365; n++) {
    seen.add(at);
    at = addDays(at, 1);
  }
  assert.equal(at, "2028-01-01");
  assert.equal(seen.size, 365);
  assert.equal(addDays("2027-03-28", 1), "2027-03-29");
  assert.equal(addDays("2027-10-31", -1), "2027-10-30");
  // Each month has all its days once.
  for (const month of ["2027-03-28", "2027-10-31"]) {
    const days = weeksOf(month, 1)
      .flat()
      .filter((one) => one !== null);
    assert.deepEqual(days, [...new Set(days)]);
    assert.equal(days.length, 31);
  }
});

test("weeks have the numbers of ISO 8601, and start where the language starts them", () => {
  for (const [iso, week] of [
    ["2027-01-01", 53],
    ["2027-01-04", 1],
    ["2026-12-31", 53],
    ["2024-12-30", 1],
    ["2028-12-31", 52],
  ] as const) {
    assert.equal(weekOf(iso), week, iso);
  }
  assert.equal(firstWeekday("nb"), 1);
  assert.equal(firstWeekday("en"), 7);
  assert.deepEqual(weeksOf("2027-01-10", 7)[0], [
    ...Array(5).fill(null),
    "2027-01-01",
    "2027-01-02",
  ]);
});

test("a date is written and read in the language of the screen, and nothing is guessed", () => {
  assert.equal(writeDay("2027-01-05", "nb"), "05.01.2027");
  assert.equal(writeDay("2027-01-05", "en"), "01/05/2027");
  assert.equal(dayForm("nb", WORDS.nb), "dd.mm.åååå");
  assert.equal(dayForm("en", WORDS.en), "mm/dd/yyyy");
  assert.equal(readDay("5.1.2027", "nb"), "2027-01-05");
  assert.equal(readDay(" 1/5/2027 ", "en"), "2027-01-05");
  // The same digits are another day in the other language.
  assert.equal(readDay("05/01/2027", "nb"), "2027-01-05");
  assert.equal(readDay("05/01/2027", "en"), "2027-05-01");
  // The form of the service is read in every language.
  assert.equal(readDay("2027-01-05", "en"), "2027-01-05");
  for (const half of ["5.1", "5.1.27", "5.1.202", "x", "32.1.2027", "5.13.2027", "5.1.2027 x"]) {
    assert.equal(readDay(half, "nb"), null, half);
  }
  assert.match(sayDay("2027-01-05", "nb"), /tirsdag 5\. januar 2027/);
});

test("the keys of a calendar", () => {
  const to = (name: string, shift = false, from = "2027-01-15", first = 1) =>
    dayKey(name, shift, from, first);
  assert.equal(to("ArrowRight"), "2027-01-16");
  assert.equal(to("ArrowLeft"), "2027-01-14");
  assert.equal(to("ArrowDown"), "2027-01-22");
  assert.equal(to("ArrowUp"), "2027-01-08");
  assert.equal(to("Home"), "2027-01-11");
  assert.equal(to("End"), "2027-01-17");
  // A week that starts on a Sunday.
  assert.equal(to("Home", false, "2027-01-15", 7), "2027-01-10");
  assert.equal(to("End", false, "2027-01-15", 7), "2027-01-16");
  assert.equal(to("PageDown", false, "2027-01-31"), "2027-02-28");
  assert.equal(to("PageUp", false, "2027-03-31"), "2027-02-28");
  assert.equal(to("PageDown", true, "2028-02-29"), "2029-02-28");
  assert.equal(to("PageUp", true), "2026-01-15");
  assert.equal(to("a"), null);
});

test("a calendar is a grid with one stop, and says what each day is", async () => {
  const { node, said } = held(lib.Calendar, "2027-01-20", {
    min: "2027-01-11",
    max: "2027-02-12",
    closed: (iso: string) => iso === "2027-01-21",
  });
  const { host, close } = await shown(node);
  const grid = one(host, '[role="grid"]');
  assert.equal(nameOf(grid), "January 2027");
  assert.equal(nameOf(one(host, '[role="group"]')), "Due");
  assert.deepEqual(
    all(host, '[data-day][tabindex="0"]').map((one) => one.getAttribute("data-day")),
    ["2027-01-20"],
  );
  assert.deepEqual(chosen(host), ["20"]);
  assert.equal(nameOf(day(host, "2027-01-20")), "Wednesday, January 20, 2027, chosen");
  assert.equal(nameOf(day(host, TODAY)), "Friday, January 15, 2027, today");
  assert.equal(day(host, TODAY).getAttribute("aria-current"), "date");
  const shut = day(host, "2027-01-21");
  assert.equal(nameOf(shut), "Thursday, January 21, 2027, cannot be chosen");
  assert.equal(shut.getAttribute("aria-disabled"), "true");
  // A group that is closed is not drawn, and a day that is closed is.
  assert.equal(shut.getAttribute("class"), "vui-day vui-closed-day");

  await act(async () => day(host, "2027-01-20").focus());
  await key("ArrowRight");
  // The keyboard can be at a day that is closed, and read why it is not chosen.
  same(active(), day(host, "2027-01-21"));
  await click(active());
  assert.deepEqual(said, []);
  await key("PageDown");
  // There is no day to choose after the last one.
  same(active(), day(host, "2027-02-12"));
  assert.equal(nameOf(grid), "February 2027");
  await key("ArrowDown");
  same(active(), day(host, "2027-02-12"));
  await key("PageUp");
  await key("PageUp");
  same(active(), day(host, "2027-01-11"));
  assert.equal(buttonOf(host, "The month before").getAttribute("aria-disabled"), "true");
  await click(active());
  assert.deepEqual(said, ["2027-01-11"]);
  await press(host, "Today");
  assert.deepEqual(said, ["2027-01-11", TODAY]);
  await close();
});

test("a calendar that is disabled or read only changes nothing, and can still be read", async () => {
  for (const props of [{ disabled: true }, { readOnly: true }]) {
    const { node, said } = held(lib.Calendar, "2027-01-20", props);
    const { host, close } = await shown(node);
    await click(day(host, "2027-01-21"));
    assert.deepEqual(said, []);
    assert.deepEqual(chosen(host), ["20"]);
    assert.equal(one(host, '[role="grid"]').getAttribute("aria-readonly"), "true");
    // There is nothing to choose with it.
    assert.equal(
      all(host, "button").some((one) => textOf(one) === "Today"),
      false,
    );
    await close();
  }
});

test("weeks have numbers where they are in use, or when the page asks for them", async () => {
  const numbers = (host: FakeElement) => all(one(host, "tbody"), "th").map(textOf);
  for (const [language, props, wanted] of [
    ["nb", {}, ["53Uke 53", "1Uke 1", "2Uke 2", "3Uke 3", "4Uke 4"]],
    ["en", {}, []],
    // A week from Sunday to Saturday has the number of its Thursday.
    ["en", { weekNumbers: true }, [53, 1, 2, 3, 4, 5].map((n) => `${n}Week ${n}`)],
    ["nb", { weekNumbers: false }, []],
  ] as const) {
    const { node } = held(lib.Calendar, "2027-01-20", props);
    const { host, close } = await shown(node, language);
    assert.deepEqual(numbers(host), wanted, language);
    await close();
  }
});

test("today is the day at the service, and is not marked when nobody has said it", async () => {
  const calendar = () => h(lib.Calendar, { label: "Due", value: "2027-01-05", onChange() {} });
  const marked = (host: FakeElement) =>
    all(host, '[aria-current="date"]').map((one) => one.getAttribute("data-day"));
  const unknown = await shown(calendar());
  assert.deepEqual(marked(unknown.host), []);
  assert.equal(
    all(unknown.host, "button").some((one) => textOf(one) === "Today"),
    false,
  );
  await unknown.close();
  // At the service it is past midnight already.
  const api = serviceOf({ known: { now: "2027-01-02T23:30:00Z" } });
  const known = await show(calendar(), api.client);
  await settle();
  assert.deepEqual(marked(known.host), ["2027-01-03"]);
  await known.close();
  assert.equal(NOW.slice(0, 10), "2027-01-02");
});

test("a date is written in its field, and half of one is an error and never an empty field", async () => {
  const { node, said, give } = held(lib.DateField, "2027-01-20", { help: "On paper" });
  const { host, close } = await shown(node, "nb");
  const field = fieldOf(host, "Due");
  assert.deepEqual(
    [field.type, field.value, field.getAttribute("placeholder")],
    ["text", "20.01.2027", "dd.mm.åååå"],
  );
  await write(field, "5.2");
  assert.deepEqual(said, [undefined]);
  // The user is still writing: nothing is wrong yet.
  assert.deepEqual(describedBy(field), ["On paper"]);
  await leave(field);
  assert.deepEqual(describedBy(field), ["On paper", "Skriv hele datoen, for eksempel 31.01.2027."]);
  assert.equal(field.getAttribute("aria-invalid"), "true");
  assert.equal(field.value, "5.2");
  await write(field, "5.2.2027");
  assert.deepEqual(said, [undefined, "2027-02-05"]);
  assert.deepEqual(describedBy(field), ["On paper"]);
  // It is written out when the user is done.
  await leave(field);
  assert.equal(field.value, "05.02.2027");
  await press(host, "Tøm Due");
  assert.deepEqual(said.at(-1), null);
  same(active(), field);
  await give("2027-03-01");
  assert.equal(field.value, "01.03.2027");
  await close();
});

test("the calendar of a field opens at its day, and gives the keyboard back", async () => {
  const { node, said } = held(lib.DateField, "2027-01-20");
  const { host, close } = await shown(node);
  const field = fieldOf(host, "Due");
  await act(async () => field.focus());
  await key("ArrowDown");
  const dialog = one(host, '[role="dialog"]');
  assert.equal(nameOf(dialog), "Choose a date");
  same(active(), day(host, "2027-01-20"));
  await key("Escape");
  assert.equal(host.querySelector('[role="dialog"]'), null);
  same(active(), field);
  assert.deepEqual(said, []);

  const opener = buttonOf(host, "Choose a date, Wednesday, January 20, 2027 Due");
  assert.equal(opener.getAttribute("aria-expanded"), "false");
  await click(opener);
  assert.equal(opener.getAttribute("aria-expanded"), "true");
  await key("End");
  await click(active());
  assert.deepEqual(said, ["2027-01-23"]);
  assert.equal(field.value, "01/23/2027");
  same(active(), opener);
  await close();
});

test("a day outside the limits, or that is closed, is an error that says which", async () => {
  const { node, said } = held(lib.DateField, null, {
    min: "2027-01-11",
    max: "2027-02-12",
    closed: (iso: string) => iso === "2027-01-21",
  });
  const { host, close } = await shown(node);
  const field = fieldOf(host, "Due");
  for (const [text, error] of [
    ["1/10/2027", "Not before Jan 11, 2027."],
    ["2/13/2027", "Not after Feb 12, 2027."],
    ["1/21/2027", "This day cannot be chosen."],
  ] as const) {
    await write(field, text);
    await leave(field);
    assert.deepEqual(describedBy(field), [error]);
    assert.equal(said.at(-1), undefined);
  }
  await close();
});

test("a date that is read only has no calendar and no button to empty it", async () => {
  const { node } = held(lib.DateField, "2027-01-20", { readOnly: true });
  const { host, close } = await shown(node);
  assert.equal(fieldOf(host, "Due").getAttribute("readonly"), "");
  assert.deepEqual(all(host, "button"), []);
  await act(async () => fieldOf(host, "Due").focus());
  await key("ArrowDown");
  assert.equal(host.querySelector('[role="dialog"]'), null);
  await close();
});

test("the first and the last day are chosen one after the other, and change together", async () => {
  const first = { from: "2027-01-11", to: "2027-01-14" };
  const { node, said } = held(lib.DateRangeField, first, { label: "Period" });
  const { host, close } = await shown(node);
  const group = one(host, '[role="group"]');
  assert.equal(nameOf(group), "Period");
  assert.deepEqual(
    [fieldOf(host, "From").value, fieldOf(host, "To").value],
    ["01/11/2027", "01/14/2027"],
  );
  const opener = all(host, "button")[0]!;
  await click(opener);
  assert.deepEqual(chosen(host), ["11", "12", "13", "14"]);
  assert.equal(textOf(one(host, ".vui-range-step")), "Choose the first day.");
  await click(day(host, "2027-01-20"));
  assert.equal(textOf(one(host, ".vui-range-step")), "Choose the last day.");
  assert.deepEqual(said, []);
  // Escape in the middle changes nothing.
  await key("Escape");
  assert.deepEqual(said, []);
  await click(opener);
  await click(day(host, "2027-01-20"));
  // The day that is chosen last may be the first one.
  await click(day(host, "2027-01-18"));
  assert.deepEqual(said, [{ from: "2027-01-18", to: "2027-01-20" }]);
  assert.equal(host.querySelector('[role="dialog"]'), null);

  const last = fieldOf(host, "To");
  await write(last, "1/2/2027");
  // A range that is turned is none to send, and the page is not given it as one.
  assert.deepEqual(said.at(-1), { from: "2027-01-18", to: undefined });
  assert.ok("to" in said.at(-1)! && last.value === "1/2/2027");
  assert.deepEqual(alerts(host), ["The last day is before the first one."]);
  assert.equal(last.getAttribute("aria-invalid"), "true");
  assert.equal(fieldOf(host, "From").getAttribute("aria-invalid"), null);
  await write(last, "1/3/2027");
  assert.equal(last.value, "1/3/2027");
  assert.deepEqual(alerts(host), ["The last day is before the first one."]);
  // The first day is moved instead: the last one is still there, and is right by now.
  await write(fieldOf(host, "From"), "1/2/2027");
  assert.deepEqual(said.at(-1), { from: "2027-01-02", to: "2027-01-03" });
  assert.deepEqual(alerts(host), []);
  await write(fieldOf(host, "From"), "1/18/2027");
  assert.deepEqual(said.at(-1), { from: "2027-01-18", to: undefined });
  assert.equal(last.value, "1/3/2027");
  await write(last, "1/2");
  await leave(last);
  assert.deepEqual(alerts(host), ["Write the whole date, such as 01/31/2027."]);
  assert.deepEqual(said.at(-1), { from: "2027-01-18", to: undefined });
  await close();
});

test("a time nobody changed goes back exactly as it was, and so does one that is put back", async () => {
  const moment = "2026-03-01T10:00:59.123456+01:00";
  {
    const { node, said } = held(lib.DateTimeField, moment);
    const { host, close } = await shown(node);
    // The date is written as in every other field for one, whatever the browser has.
    const field = fieldOf(host, "Due");
    assert.deepEqual([field.type, field.value], ["text", "03/01/2026"]);
    const clock = clockOf(host, "Due");
    assert.deepEqual([clock.type, clock.value], ["time", "10:00:59.123"]);
    assert.equal(toState(moment, { type: "timestamp" }), "2026-03-01T10:00:59.123");
    await writeMoment(host, "Due", "03/02/2026 10:00");
    assert.equal(said.at(-1), "2026-03-02T09:00:00.000Z");
    await writeMoment(host, "Due", "03/01/2026 10:00:59.123");
    assert.equal(said.at(-1), moment);
    await press(host, "Clear Due");
    assert.equal(said.at(-1), null);
    assert.deepEqual([field.value, clock.value], ["", ""]);
    await close();
  }
  for (const [Component, first, shownAs, other, gives] of [
    [lib.TimeField, "08:30:00", "08:30", "09:15", "09:15"],
    [lib.TimeField, "08:30:15", "08:30:15", "09:15", "09:15"],
  ] as const) {
    const { node, said } = held(Component, first);
    const { host, close } = await shown(node);
    const field = fieldOf(host, "Due");
    assert.equal(field.value, shownAs);
    await write(field, other);
    await write(field, shownAs as string);
    assert.deepEqual(said, [gives, first]);
    await press(host, "Clear Due");
    assert.equal(said.at(-1), null);
    await close();
  }
});

test("half a time is an error, and never an empty one", async () => {
  const { node, said } = held(lib.TimeField, null);
  const { host, close } = await shown(node);
  const field = fieldOf(host, "Due") as FakeElement & { validity?: object };
  field.validity = { badInput: true };
  // The browser tells nobody of a field that is filled in halfway from empty.
  await leave(field);
  assert.deepEqual(said, [undefined]);
  assert.deepEqual(alerts(host), ["This is not a valid value."]);
  await close();
});

test("a date without its time is no moment, and says what is missing when the user leaves it", async () => {
  const { node, said } = held(lib.DateTimeField, null);
  const { host, close } = await shown(node, "nb");
  const day = fieldOf(host, "Due");
  assert.equal(day.getAttribute("placeholder"), "dd.mm.åååå");
  await write(day, "01.02.2027");
  assert.deepEqual(said, [undefined]);
  assert.deepEqual(alerts(host), []);
  await leave(day);
  assert.deepEqual(alerts(host), ["Fyll ut klokkeslettet også."]);
  await write(clockOf(host, "Due"), "08:30");
  assert.deepEqual(alerts(host), []);
  // The first of February, as the field for a date beside it would have it.
  assert.equal(said.at(-1), "2027-02-01T07:30:00.000Z");
  await write(day, "");
  await leave(day);
  assert.deepEqual(alerts(host), ["Skriv hele datoen, for eksempel 31.01.2027."]);
  await close();
});

test("the hour that the clocks skip does not exist, and the one they repeat does", async () => {
  const field = { type: "timestamp" };
  assert.deepEqual(fromState("2027-03-28T02:30", field), { error: "noSuchTime" });
  assert.deepEqual(fromState("2027-03-28T01:59", field), { value: "2027-03-28T00:59:00.000Z" });
  assert.deepEqual(fromState("2027-03-28T03:00", field), { value: "2027-03-28T01:00:00.000Z" });
  assert.ok("value" in fromState("2027-10-31T02:30", field));
  // Both of the hours that are called the same are shown, and go back as they were.
  for (const iso of ["2027-10-31T00:30:00Z", "2027-10-31T01:30:00Z"]) {
    assert.equal(toState(iso, field), "2027-10-31T02:30");
    const { node, said } = held(lib.DateTimeField, iso);
    const { host, close } = await shown(node);
    await writeMoment(host, "Due", "10/31/2027 05:00");
    await writeMoment(host, "Due", "10/31/2027 02:30");
    assert.equal(said.at(-1), iso);
    await close();
  }
  const { node } = held(lib.DateTimeField, null);
  const { host, close } = await shown(node);
  await writeMoment(host, "Due", "03/28/2027 02:30");
  await leave(fieldOf(host, "Due"));
  assert.deepEqual(alerts(host), [
    "The clocks are moved forward then, and this time does not exist.",
  ]);
  await close();
});
