// Keeps the text, the schema, the validator and the tests in step.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { validate as validateService } from "vard-format";
import { currentLock } from "../schema/lock.js";
import * as library from "../src/index.js";
import { applyPatch } from "./json-patch.js";

const { validate } = library;
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8").replaceAll("\r\n", "\n");
const json = (p) => JSON.parse(read(p));
const sorted = (x) => [...new Set(x)].sort();
const firstColumn = (text, pattern) => sorted([...text.matchAll(pattern)].map((m) => m[1]));

const cases = json("conformance/validation/cases.json");
const schema = json("schema/vard-ui-1.schema.json");
const base = json("conformance/validation/base.json");
const service = json("conformance/validation/service.json");

test("every rule is described, implemented and tested", () => {
  const described = firstColumn(read("spec/4-rules.md"), /^\| `([A-Z_]+)` \|/gm);
  const source = read("src/rules.js") + read("src/structure.js") + read("src/index.js");
  const implemented = firstColumn(source, /"([A-Z]+(?:_[A-Z]+)+|SCHEMA)"/g);
  const tested = sorted(cases.map((c) => c.expect?.code).filter(Boolean));
  assert.deepEqual(implemented, described);
  assert.deepEqual(tested, described);
  assert.ok(read("CHANGELOG.md").includes(`a validator with ${described.length} codes`));
});

test("the cases have the form their page describes, and unique names", () => {
  assert.equal(new Set(cases.map((c) => c.name)).size, cases.length);
  for (const c of cases) {
    const extra = Object.keys(c).filter(
      (k) => !["name", "patch", "service", "expect", "more"].includes(k),
    );
    assert.deepEqual(extra, [], c.name);
  }
  assert.ok(read("README.md").includes(`| ${cases.length} cases,`));
  assert.ok(read("CHANGELOG.md").includes(`and ${cases.length} cases for validators`));
});

test("the service of the cases is valid vard/1, and the base uses every component", () => {
  assert.deepEqual(validateService(service), { valid: true, errors: [], warnings: [] });
  const used = Object.values(base.screens).flatMap((s) =>
    Object.values(s.components).map((c) => c.type),
  );
  assert.deepEqual(sorted(used), sorted(library.COMPONENT_TYPES));
});

test("the schema, the validator, the types and the text have the same lists", () => {
  const components = read("spec/2-components.md");
  const types = read("src/index.d.ts");
  for (const icon of library.ICONS) {
    assert.ok(components.includes(`\`${icon}\``), icon);
    assert.ok(types.includes(`| "${icon}"`), icon);
  }
  for (const type of library.COMPONENT_TYPES) {
    assert.ok(components.includes(`\n## ${type}\n`), type);
    assert.ok(types.includes(`type: "${type}"`), type);
  }
  for (const type of library.PARAM_TYPES)
    assert.ok(read("spec/1-format.md").includes(`\`${type}\``), type);
  // Every key of every component is in the table of that component.
  for (const option of schema.$defs.Component.oneOf) {
    const type = option.properties.type.const;
    const section = components.split(`\n## ${type}\n`)[1].split("\n## ")[0];
    for (const key of Object.keys(option.properties).filter((k) => k !== "type")) {
      assert.ok(section.includes(`| \`${key}\` |`), `${type}.${key}`);
    }
  }
  for (const key of Object.keys(schema.properties)) {
    assert.ok(read("spec/1-format.md").includes(`| \`${key}\` |`), key);
  }
});

test("links in the documentation lead somewhere", () => {
  const anchors = (file) =>
    [...read(file).matchAll(/^#+ (.+)$/gm)].map((m) =>
      m[1]
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .replaceAll(" ", "-"),
    );
  const docs = [
    "README.md",
    "CHANGELOG.md",
    "AGENTS.md",
    "conformance/README.md",
    ...["spec", "docs"].flatMap((dir) =>
      readdirSync(new URL(`${dir}/`, root)).map((f) => `${dir}/${f}`),
    ),
  ];
  for (const doc of docs) {
    for (const [, link] of read(doc).matchAll(/\]\(((?!https?:)[^)]+)\)/g)) {
      const [path, anchor] = link.split("#");
      const target = new URL(path || doc.split("/").pop(), new URL(doc, root));
      const text = readFileSync(target, "utf8");
      if (anchor) {
        const name = target.href.slice(root.href.length);
        assert.ok(anchors(name).includes(anchor), `${doc}: ${link}`);
      } else assert.ok(text.length > 0);
    }
  }
});

test("the JSON examples in the text are JSON, and the whole documents are valid", () => {
  const files = [...readdirSync(new URL("spec/", root)).map((f) => `spec/${f}`), "README.md"];
  for (const file of files) {
    for (const [, code] of read(file).matchAll(/```json\n([\s\S]*?)```/g)) {
      const doc = JSON.parse(code.startsWith("{") ? code : `{${code}}`);
      if (doc.format)
        assert.deepEqual(validate(doc, service), { valid: true, errors: [], warnings: [] }, file);
    }
  }
});

test("the introduction builds the document it ends with, and says what the validator says", () => {
  const page = read("docs/introduction.md");
  const blocks = [...page.matchAll(/```json\n([\s\S]*?)```/g)].map((m) =>
    JSON.parse(m[1].startsWith("{") ? m[1] : `{${m[1]}}`),
  );
  const [about, first, second, whole] = blocks;
  assert.deepEqual(validate(whole, service), { valid: true, errors: [], warnings: [] });
  for (const [key, value] of Object.entries(about)) assert.deepEqual(whole[key], value);
  assert.deepEqual(whole.screens, { ...first, ...second });

  const at = "/screens/project/components";
  const without = applyPatch(whole, [{ op: "remove", path: `${at}/new_task/values` }]);
  assert.deepEqual(
    validate(without, service).errors.map((e) => e.code),
    ["MISSING_INPUT"],
  );

  const changed = applyPatch(service, [{ op: "remove", path: "/views/task.list/fields/3" }]);
  const [error] = validate(whole, changed).errors;
  assert.ok(
    page.includes(`\`\`\`\n${error.code} ${error.path}\n${error.message}\n\`\`\``),
    error.message,
  );
});

test("the guide to the package covers all of it, and its examples are right", () => {
  const guide = read("docs/validator.md");
  for (const name of Object.keys(library)) assert.ok(guide.includes(`\`${name}`), name);
  assert.ok(
    guide.includes(`// ${Object.keys(library.viewFields(service, "user.list")).join(", ")}\n`),
  );
  assert.equal(library.readableName("assignee.name"), "Assignee name");
  assert.equal(library.readableName("due_on"), "Due on");
  assert.equal(library.textIn({ en: "Tasks", nb: "Oppgaver" }, "de", ["en", "nb"]), "Tasks");
  assert.equal(library.textIn({ en: "Tasks", nb: "Oppgaver" }, "nb", ["en", "nb"]), "Oppgaver");
  assert.equal(library.textIn("Tasks", "nb", ["en", "nb"]), "Tasks");
  const at = "/screens/project/components/tasks/columns/0/field";
  const [error] = validate(
    applyPatch(base, [{ op: "replace", path: at, value: "tittle" }]),
    service,
  ).errors;
  assert.match(error.message, /Did you mean "title"\?$/);
});

test("a field behind a reference that may be null is itself nullable", () => {
  const fields = library.viewFields(service, "task.get");
  assert.equal(fields["assignee.name"].nullable, true);
  assert.equal(fields["project.name"].nullable, undefined);
  assert.equal(fields.attachment.type, "file");
});

test("the package exports exactly what its types declare", () => {
  const declared = firstColumn(
    read("src/index.d.ts"),
    /^export (?:declare )?(?:const|function) (\w+)/gm,
  );
  assert.deepEqual(sorted(Object.keys(library)), declared);
});

test("the version is in the readme and the changelog", () => {
  const { version } = json("package.json");
  assert.ok(read("README.md").includes(`Status: ${version},`));
  assert.ok(read("CHANGELOG.md").includes(`\n## ${version} (`));
});

test("the lock is up to date: run npm run lock after a deliberate change", () => {
  assert.deepEqual(json("schema/lock.json"), currentLock());
});
