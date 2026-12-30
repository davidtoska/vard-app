import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadApp } from "vard-format/conformance/runner.js";
import { outOfDate, writeApp } from "../src/cli.ts";
import { generate, handlerPath, InvalidDocument } from "../src/generate.ts";

const staff = loadApp("staff", "app");

test("a document that is not valid is never generated from", () => {
  const broken = structuredClone(staff);
  broken.views["employee.list"].fields.push("no_such_field");
  assert.throws(() => generate(broken), InvalidDocument);
});

test("handlers are in folders by group", () => {
  assert.equal(handlerPath("task.create"), "src/handlers/task/create.ts");
  assert.equal(handlerPath("createTask"), "src/handlers/createTask.ts");
});

test("gen/ is written again, and everything else only once", () => {
  const out = mkdtempSync(join(tmpdir(), "vard-gen-"));
  try {
    const files = generate(staff, { scaffold: true });
    assert.deepEqual(outOfDate(out, files).length > 0, true);
    writeApp(out, files);
    assert.deepEqual(outOfDate(out, files), []);

    const handler = join(out, handlerPath("employee.hire"));
    writeFileSync(handler, "// mine\n");
    writeFileSync(join(out, "gen/types.ts"), "// changed by hand\n");
    writeFileSync(join(out, "gen/old.ts"), "// from an earlier version\n");
    assert.deepEqual(outOfDate(out, files), ["gen/types.ts", "gen/old.ts"]);
    const { created } = writeApp(out, files);
    assert.deepEqual(created, []);
    assert.equal(readFileSync(handler, "utf8"), "// mine\n");
    assert.deepEqual(outOfDate(out, files), []);
  } finally {
    rmSync(out, { recursive: true });
  }
});
