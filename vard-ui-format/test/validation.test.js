import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { validate } from "../src/index.js";
import { applyPatch } from "./json-patch.js";

const read = (p) =>
  JSON.parse(readFileSync(new URL(`../conformance/validation/${p}`, import.meta.url), "utf8"));
const base = read("base.json");
const service = read("service.json");

for (const { name, expect, more, patch, service: change } of read("cases.json")) {
  test(expect ? `${expect.code}: ${name}` : `valid: ${name}`, () => {
    const result = validate(applyPatch(base, patch), applyPatch(service, change ?? []));
    const found = [...result.errors, ...result.warnings].map(({ severity, code, path }) => ({
      severity,
      code,
      path,
    }));
    // "more" marks a mistake that rightly breaks other rules too. Otherwise there is one finding.
    if (more)
      assert.ok(
        found.some((f) => isDeepStrictEqual(f, expect)),
        JSON.stringify(found),
      );
    else assert.deepEqual(found, expect ? [expect] : []);
    assert.equal(result.valid, expect?.severity !== "error");
  });
}

test("anything that is not a document gives an error, never an exception", () => {
  for (const doc of [
    null,
    undefined,
    [],
    "x",
    1,
    {},
    { format: null },
    { ...base, screens: { a: null } },
  ]) {
    assert.equal(validate(doc, service).valid, false);
  }
  for (const other of [null, undefined, [], "x", {}, { format: "vard/1" }]) {
    assert.deepEqual(
      validate(base, other).errors.map((e) => e.code),
      ["INVALID_SERVICE"],
    );
  }
});

test("names from Object.prototype are not mistaken for known names", () => {
  const at = "/screens/project/components";
  for (const [path, value] of [
    [`${at}/tasks/view`, "constructor"],
    [`${at}/finish/command`, "toString"],
    [`${at}/tasks/columns/0/field`, "constructor"],
    [`${at}/new_task/fields/0/input`, "constructor"],
    ["/client", "constructor"],
    ["/start", "constructor"],
  ]) {
    const result = validate(applyPatch(base, [{ op: "replace", path, value }]), service);
    assert.equal(result.valid, false, path);
  }
});

test("a name that is close to a known one comes with a suggestion", () => {
  const patched = applyPatch(base, [
    { op: "replace", path: "/screens/project/components/tasks/columns/0/field", value: "tittle" },
  ]);
  assert.match(
    validate(patched, service).errors[0].message,
    /It has: id, version, title.*Did you mean "title"\?/,
  );
});

test("a path through a relation to many rows is told what it is", () => {
  const at = "/screens/overview/components/summary/fields/1/field";
  for (const field of ["tasks", "tasks.title"]) {
    const [error] = validate(
      applyPatch(base, [{ op: "replace", path: at, value: field }]),
      service,
    ).errors;
    assert.equal(error.code, "UNKNOWN_FIELD");
    assert.match(
      error.message,
      /"tasks" is a relation to many rows.* A detail shows them with rows\.$/,
    );
  }
});

test("a filter written as a name and as an object with only that name are the same", () => {
  const at = "/screens/project/components/tasks";
  const codes = (doc, changed = service) => {
    const result = validate(doc, changed);
    return [...result.errors, ...result.warnings].map((d) => d.code);
  };
  for (const [param, patch, change, expected] of [
    ["status", [], [], []],
    ["title", [], [], ["UNKNOWN_PARAM"]],
    ["assignee_id", [], [], ["NO_OPTIONS"]],
    ["project_id", [], [], ["PARAM_TWICE"]],
    ["project_id", [{ op: "remove", path: `${at}/params` }], [], ["MISSING_PARAM"]],
  ]) {
    for (const filter of [param, { param }]) {
      const doc = applyPatch(base, [
        ...patch,
        { op: "replace", path: `${at}/filters`, value: [filter] },
      ]);
      assert.deepEqual(codes(doc, applyPatch(service, change)), expected, JSON.stringify(filter));
    }
  }
});

test("the validator changes neither document", () => {
  const [a, b] = [structuredClone(base), structuredClone(service)];
  validate(a, b);
  assert.deepEqual([a, b], [base, service]);
});
