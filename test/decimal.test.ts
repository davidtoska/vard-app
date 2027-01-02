// Dividing an amount: each answer is worked out without floats, and rounded once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decimal, type Rounding } from "../runtime/decimal.ts";

test("a decimal is divided, and the one who divides says how it is rounded", () => {
  assert.equal(decimal.div("200.00", 3, 2, "half_up"), "66.67");
  assert.equal(decimal.div("200.00", 4, 2, "half_up"), "50.00");
  assert.equal(decimal.div("1", "0.3", 4, "down"), "3.3333");
  assert.equal(decimal.div("1.00", "-8", 2, "half_up"), "-0.13");
  assert.equal(decimal.div("0.00", "5", 2, "up"), "0.00");
  // Below the smallest step there is no minus left.
  assert.equal(decimal.div("-0.01", "3", 2, "half_up"), "0.00");
  assert.equal(decimal.div("123456789012345678.90", "0.01", 0, "down"), "12345678901234567890");
  assert.throws(() => decimal.div("1.00", "0.00", 2, "half_up"), /1\.00 cannot be divided by 0/);
  assert.throws(() => decimal.div("1", 3, -1, "down"), /number of decimals/);
});

test("the four ways to round, on both sides of zero", () => {
  const ways: Rounding[] = ["half_up", "half_even", "down", "up"];
  const each = (value: string) => ways.map((way) => decimal.round(value, 2, way));
  assert.deepEqual(each("2.345"), ["2.35", "2.34", "2.34", "2.35"]);
  assert.deepEqual(each("2.355"), ["2.36", "2.36", "2.35", "2.36"]);
  assert.deepEqual(each("-2.345"), ["-2.35", "-2.34", "-2.34", "-2.35"]);
  assert.deepEqual(each("2.3451"), ["2.35", "2.35", "2.34", "2.35"]);
  assert.deepEqual(each("2.341"), ["2.34", "2.34", "2.34", "2.35"]);
  assert.deepEqual(each("2.3"), ["2.30", "2.30", "2.30", "2.30"]);
  assert.equal(decimal.mul("0.05", "0.5", 2, "down"), "0.02");
  // Without a word a half goes away from zero, as before.
  assert.equal(decimal.round("-2.345", 2), "-2.35");
  for (const value of ["2.345", "2"]) {
    assert.throws(() => decimal.round(value, 2, "nearest" as never), /"nearest" is not a way/);
  }
});

test("VAT and a part of an amount are rounded once", () => {
  assert.equal(decimal.percent("416.42", "25.00", 2, "half_up"), "104.11");
  // 0.004998: with two roundings it becomes 0.01.
  assert.equal(decimal.percent("0.02", "24.99", 2, "half_up"), "0.00");
  assert.equal(decimal.percent("-100", "12.5", 2, "half_up"), "-12.50");
  assert.equal(decimal.part("125.00", 25, 125, 2, "half_up"), "25.00");
  assert.equal(decimal.part("10000.00", 17, 31, 2, "half_up"), "5483.87");
  assert.equal(decimal.part("200.00", 10, 4, 2, "half_up"), "500.00");
  assert.throws(() => decimal.part("1", 1, 0, 2, "down"), /divided by 0/);
});

test("the parts of a split add up to the amount", () => {
  assert.deepEqual(decimal.split("100.00", [1, 1, 1], 2), ["33.34", "33.33", "33.33"]);
  assert.deepEqual(decimal.split("-100.00", [1, 1, 1], 2), ["-33.34", "-33.33", "-33.33"]);
  assert.deepEqual(decimal.split("0.05", ["0.5", "0", "1.25"], 2), ["0.01", "0.00", "0.04"]);
  assert.deepEqual(decimal.split("10", [1, 2], 0), ["3", "7"]);
  for (const weights of [[3, 5, 7, 11], ["33.3", "33.3", "33.4"], [1]]) {
    const parts = decimal.split("999.99", weights, 2);
    assert.equal(decimal.sum(parts), "999.99", parts.join());
  }
  assert.throws(() => decimal.split("1.005", [1], 2), /more than 2 decimals/);
  assert.throws(() => decimal.split("1", [], 2), /weights/);
  assert.throws(() => decimal.split("1", [1, -1], 2), /weights/);
});
