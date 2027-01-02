// Days in a time zone: around midnight, when the clock is changed, and at the end of a month.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dates } from "../runtime/dates.ts";

const OSLO = "Europe/Oslo";

test("today is the day where you are, and not the one in UTC", () => {
  assert.equal(dates.dayOf("2027-03-31T22:30:00.000Z", OSLO), "2027-04-01");
  assert.equal(dates.dayOf("2027-03-31T21:59:59.999Z", OSLO), "2027-03-31");
  assert.equal(dates.dayOf("2027-01-31T23:00:00.000Z", OSLO), "2027-02-01");
  assert.equal(dates.dayOf("2027-01-01T02:00:00Z", "America/New_York"), "2026-12-31");
  assert.equal(dates.dayOf("2027-03-01T00:30:00+01:00", "UTC"), "2027-02-28");
  for (const wrong of ["2027-03-01", "2027-03-01T10:00:00", "soon", undefined]) {
    assert.throws(() => dates.dayOf(wrong as string, OSLO), /is not a time with a zone/);
  }
  for (const zone of ["Oslo", "", undefined]) {
    assert.throws(() => dates.dayOf("2027-03-01T10:00:00Z", zone as string), /is not a time zone/);
  }
});

test("a day begins at its own midnight, also when the clock is changed", () => {
  assert.equal(dates.startOf("2027-03-28", OSLO), "2027-03-27T23:00:00.000Z");
  assert.equal(dates.startOf("2027-03-29", OSLO), "2027-03-28T22:00:00.000Z");
  assert.equal(dates.startOf("2027-10-31", OSLO), "2027-10-30T22:00:00.000Z");
  assert.equal(dates.startOf("2027-11-01", OSLO), "2027-10-31T23:00:00.000Z");
  assert.equal(dates.startOf("2027-03-01", "Asia/Kathmandu"), "2027-02-28T18:15:00.000Z");
  assert.equal(dates.startOf("2027-03-01", "Pacific/Kiritimati"), "2027-02-28T10:00:00.000Z");
  // There, the clock went from 23:59 to 01:00, so that day began at 01:00.
  assert.equal(dates.startOf("2018-11-04", "America/Sao_Paulo"), "2018-11-04T03:00:00.000Z");
  // Every moment of a year is in the day that it is said to be in.
  for (let day = "2027-01-01"; day < "2028-01-01"; day = dates.addDays(day, 1)) {
    const start = dates.startOf(day, OSLO);
    const before = new Date(Date.parse(start) - 1).toISOString();
    assert.equal(dates.dayOf(start, OSLO), day);
    assert.equal(dates.dayOf(before, OSLO), dates.addDays(day, -1));
  }
});

test("a time of day that is skipped or comes twice is one moment all the same", () => {
  assert.equal(dates.at("2027-03-01", "08:30", OSLO), "2027-03-01T07:30:00.000Z");
  assert.equal(dates.at("2027-03-28", "01:59", OSLO), "2027-03-28T00:59:00.000Z");
  assert.equal(dates.at("2027-03-28", "02:30", OSLO), "2027-03-28T01:00:00.000Z");
  assert.equal(dates.at("2027-03-28", "03:30", OSLO), "2027-03-28T01:30:00.000Z");
  assert.equal(dates.at("2027-10-31", "02:30", OSLO), "2027-10-31T00:30:00.000Z");
  assert.equal(dates.at("2027-10-31", "03:00", OSLO), "2027-10-31T02:00:00.000Z");
  assert.equal(dates.at("2027-11-07", "01:30", "America/New_York"), "2027-11-07T05:30:00.000Z");
  for (const time of ["8:30", "24:00", "08:60", ""]) {
    assert.throws(() => dates.at("2027-03-01", time, OSLO), /is not a time of day/);
  }
});

test("days and months are added, and days are counted", () => {
  assert.equal(dates.addDays("2027-02-28", 1), "2027-03-01");
  assert.equal(dates.addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(dates.addDays("2027-01-01", -1), "2026-12-31");
  assert.equal(dates.addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(dates.addMonths("2027-01-31", 2), "2027-03-31");
  assert.equal(dates.addMonths("2028-02-29", 12), "2029-02-28");
  assert.equal(dates.addMonths("2027-01-15", -1), "2026-12-15");
  assert.equal(dates.addMonths("2027-03-31", -13), "2026-02-28");
  assert.equal(dates.daysBetween("2027-03-01", "2027-03-04"), 3);
  assert.equal(dates.daysBetween("2027-03-27", "2027-03-29"), 2);
  assert.equal(dates.daysBetween("2027-03-04", "2027-03-01"), -3);
  for (const wrong of ["2027-02-30", "2027-2-1", "2027-03-01T10:00:00.000Z", "", null]) {
    assert.throws(() => dates.addDays(wrong as string, 1), /is not a day/);
  }
  assert.throws(() => dates.addDays("2027-01-01", 1.5), /not a whole number of days/);
  assert.throws(() => dates.addMonths("2027-01-01", Number.NaN), /not a whole number of months/);
  assert.throws(() => dates.addDays("9999-12-31", 1), /outside the years/);
});
