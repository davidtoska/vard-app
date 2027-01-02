import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadApp } from "vard-format/conformance/runner.js";
import {
  handlerNotes,
  handlersWithoutCommand,
  main,
  outOfDate,
  testsWithoutCommand,
  withStart,
  withTag,
  writeApp,
} from "../src/cli.ts";
import { sample } from "../src/drafts.ts";
import {
  generate,
  handlerPath,
  InvalidDocument,
  NamesTaken,
  startFiles,
  testPath,
} from "../src/generate.ts";
import { clientMeta } from "../src/meta.ts";
import { createTestApp, ok } from "./fixtures/tasks/gen/testing.ts";

const staff = loadApp("staff", "app");
const root = fileURLToPath(new URL("..", import.meta.url));
const taskhub = JSON.parse(readFileSync(join(root, "test/fixtures/taskhub/vard.json"), "utf8"));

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
  const out = mkdtempSync(join(tmpdir(), "vard-app-"));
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

test("generated app includes Hono server, browser-safe meta and React runtime", () => {
  const files = generate(staff, { scaffold: true });
  assert.match(files.gen["gen/app.ts"]!, /from "hono"/);
  assert.equal(files.gen["gen/meta.ts"]!.includes("node:"), false);
  assert.equal(files.gen["gen/client.ts"]!.includes("node:"), false);
  assert.equal(files.gen["gen/react.tsx"]!.includes("node:"), false);
  assert.match(files.gen["gen/react.tsx"]!, /export function VardProvider/);
  assert.match(files.gen["gen/react.tsx"]!, /export function useVardView/);
  assert.match(files.gen["gen/react.tsx"]!, /export function useVardCommand/);
  assert.match(files.gen["gen/react.tsx"]!, /export function useVardOptions/);
  assert.match(files.gen["gen/react.tsx"]!, /export function useVardUpload/);
  // web/ belongs to the step that writes the screens: see test/ui.test.ts.
  const web = Object.keys(files.once).filter((f) => f.startsWith("web/") || f === "vite.config.ts");
  assert.deepEqual(web, []);
});

test("gen/meta.ts of an app with screens has only what their client is listed for", () => {
  const doc = structuredClone(staff) as any;
  const client = Object.keys(doc.clients)[0]!;
  const other = "somebody_else";
  doc.clients[other] = { ...doc.clients[client], default_exposed: false };
  const [view, command] = [Object.keys(doc.views)[0]!, Object.keys(doc.commands)[0]!];
  doc.views[view].clients = [other];
  doc.commands[command].clients = [other];
  const meta = clientMeta(doc, client) as any;
  assert.equal(Object.hasOwn(meta.views, view), false);
  assert.equal(Object.hasOwn(meta.commands, command), false);
  assert.ok(Object.hasOwn(clientMeta(doc, other).views as object, view));
  assert.ok(Object.hasOwn(clientMeta(doc).views as object, view), "without a client, all of it");
});

test("gen/meta.ts has no enum that nothing the client is listed for is of", () => {
  const doc = structuredClone(staff) as any;
  const client = Object.keys(doc.clients)[0]!;
  const [view, command] = [Object.keys(doc.views)[0]!, Object.keys(doc.commands)[0]!];
  const { from } = doc.views[view];
  doc.types ??= {};
  for (const name of ["Hidden", "OfAnother", "Shown", "Asked", "Answered"]) {
    doc.types[name] = { kind: "enum", values: [`${name}_value`] };
  }
  for (const name of ["Hidden", "OfAnother", "Shown"]) {
    doc.entities[from].fields[name.toLowerCase()] = { type: name };
  }
  doc.views.another = { ...doc.views[view], fields: ["ofanother"], clients: ["somebody_else"] };
  doc.views[view].fields.push("shown");
  doc.commands[command].input = { asked: { type: "Asked" } };
  doc.commands[command].output = { answered: { type: "Answered" } };
  const meta = clientMeta(doc, client) as any;
  const kept = Object.keys(meta.types);
  for (const name of ["Shown", "Asked", "Answered"]) assert.ok(kept.includes(name), name);
  const text = JSON.stringify(meta);
  for (const name of ["Hidden", "OfAnother"]) assert.ok(!text.includes(name), name);
});

test("gen/meta.ts holds names and types, and no rule", () => {
  const casework = loadApp("casework", "app");
  // It has errors with a condition, totals, and a service with a time zone.
  const planner = loadApp("planner", "app");
  for (const doc of [staff, casework, planner]) {
    const text = generate(doc).gen["gen/meta.ts"]!;
    const meta = JSON.parse(text.slice(text.indexOf("= {") + 2, text.lastIndexOf(";")));
    const keys = new Set<string>();
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value !== null && typeof value === "object") {
        for (const [key, inner] of Object.entries(value)) {
          keys.add(key);
          walk(inner);
        }
      }
    };
    walk(meta);
    for (const key of [
      "entities",
      "visibility",
      "access",
      "permit",
      "forbid",
      "where",
      "when",
      "invariants",
      "writes",
      "reads",
      "emits",
      "uses_ports",
      "events",
      "ports",
      "managed_by_roles",
      "extensions",
      "op",
      "roles",
      "clients",
      "auth",
    ]) {
      assert.equal(keys.has(key), false, `gen/meta.ts must not hold ${key}`);
    }
    assert.deepEqual(Object.keys(meta.views), Object.keys(doc.views));
    assert.deepEqual(Object.keys(meta.commands), Object.keys(doc.commands));

    // A field that no view returns is not named anywhere, unless a client sends or gets it.
    const shown = new Set<string>();
    const collect = (node: any) => {
      for (const name of Object.keys(node.fields)) shown.add(name);
      for (const inner of Object.values<any>(node.include ?? {})) collect(inner);
    };
    for (const view of Object.values<any>(meta.views)) {
      collect(view);
      // A client may sort on a field that the view does not return.
      for (const name of [...Object.keys(view.params), ...view.sort_by]) shown.add(name);
    }
    for (const command of Object.values<any>(meta.commands)) {
      for (const name of [...Object.keys(command.input), ...Object.keys(command.output)]) {
        shown.add(name);
      }
    }
    const hidden = Object.values<any>(doc.entities)
      .flatMap((entity) => Object.keys(entity.fields))
      .filter((name) => !shown.has(name));
    const named = new Set<string>();
    const names = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(names);
      else if (value !== null && typeof value === "object") {
        for (const [key, inner] of Object.entries(value)) {
          named.add(key);
          names(inner);
        }
      }
    };
    names(meta.views);
    names(meta.commands);
    for (const name of hidden) assert.equal(named.has(name), false, `${name} is in gen/meta.ts`);
  }
});

test("a handler that no longer fits its command is told, and one that does is not", () => {
  const out = mkdtempSync(join(tmpdir(), "vard-app-"));
  try {
    writeApp(out, generate(taskhub, { scaffold: true }));
    // A finished handler uses what its command declares: nothing to say.
    const path = join(out, "src/handlers/task/create.ts");
    const written = readFileSync(path, "utf8").replace(/^ {2}\/\/ (.*ctx\.fail.*)$/gm, "  $1");
    writeFileSync(path, written);
    const quietNow = handlerNotes(out, taskhub).filter((n) => n.includes("task.create"));
    const changed = structuredClone(taskhub);
    changed.commands["task.create"].errors = {
      ...changed.commands["task.create"].errors,
      StockLocked: 409,
    };
    assert.deepEqual(quietNow, []);
    const notes = handlerNotes(out, changed).filter((n) => n.includes("task.create"));
    assert.equal(notes.length, 2, notes.join("\n"));
    assert.match(notes[0]!, /create\.ts: the list at its top is of task\.create as it was\./);
    assert.match(notes[0]!, /fails with .*StockLocked/);
    assert.match(notes[1]!, /task\.create declares the error StockLocked, and .* never uses it\./);

    assert.deepEqual(testsWithoutCommand(out, Object.keys(taskhub.commands)), []);
    const fewer = Object.keys(taskhub.commands).filter((c) => c !== "task.create");
    assert.deepEqual(testsWithoutCommand(out, fewer), ["test/task.create.test.ts"]);
  } finally {
    rmSync(out, { recursive: true });
  }
});

test("what a handler raises through a file it imports is used, and what no file names is not", () => {
  const out = mkdtempSync(join(tmpdir(), "vard-app-"));
  try {
    writeApp(out, generate(taskhub, { scaffold: true }));
    const write = (path: string, text: string) => {
      mkdirSync(join(out, path, ".."), { recursive: true });
      writeFileSync(join(out, path), text);
    };
    const notes = () => handlerNotes(out, taskhub).filter((n) => n.startsWith("task.create "));
    // The error is raised two files away, and the event in the second of them. The files import
    // each other, which must not go on for ever.
    write(
      "src/handlers/task/create.ts",
      `import type { TaskCreateHandler } from "../../../gen/types.ts";
import {
  addTask,
} from "../../lib/tasks.ts";
export const handler: TaskCreateHandler = (ctx) => addTask(ctx);
`,
    );
    write(
      "src/lib/tasks.ts",
      `export * from './people.ts';
export const addTask = (ctx: any) => ctx.emit("TaskCreated", {});
`,
    );
    write(
      "src/lib/people.ts",
      `import "./tasks.ts";
export const assignee = (ctx: any) => ctx.fail("AssigneeNotFound", "There is no such person.");
`,
    );
    assert.deepEqual(notes(), []);

    // A comment raises nothing, and neither does a type, or the types in gen/ that name them all.
    write("src/lib/people.ts", `// ctx.fail("AssigneeNotFound")\nexport const nobody = 1;\n`);
    assert.equal(notes().length, 1);
    assert.match(notes()[0]!, /declares the error AssigneeNotFound, and .* never uses it/);
    write("src/lib/codes.ts", `export type Code = "AssigneeNotFound";\n`);
    write(
      "src/lib/people.ts",
      `import type { Code } from "./codes.ts";\nimport { handlers } from "../../gen/types.ts";\n`,
    );
    assert.equal(notes().length, 1);

    // Nor does a comment of several lines, or one after code. An address in a text is no comment.
    const people = (comment: string) =>
      write("src/lib/people.ts", `${comment}\nexport const nobody = 1;\n`);
    for (const comment of [
      '/**\n * Is never given here:\n   ctx.fail("AssigneeNotFound", "x")\n */',
      'const a = 1; // ctx.fail("AssigneeNotFound")',
      'const a = /["/*]/; /* "AssigneeNotFound" */',
    ]) {
      people(comment);
      assert.equal(notes().length, 1, comment);
    }
    for (const code of [
      'const a = "https://x.example/*"; ctx.fail("AssigneeNotFound", "x");',
      "const a = `//`; ctx.fail('AssigneeNotFound', 'x');",
      'const a = /[/"]\\/\\//; ctx.fail("AssigneeNotFound", "x");',
    ]) {
      people(code);
      assert.deepEqual(notes(), [], code);
    }
  } finally {
    rmSync(out, { recursive: true });
  }
});

test("a service that gets its first port says what src/main.ts must be given, until it is", async () => {
  const out = mkdtempSync(join(tmpdir(), "vard-app-"));
  const { log, error } = console;
  let said = "";
  const gen = async (doc: object) => {
    writeFileSync(join(out, "vard.json"), JSON.stringify(doc));
    said = "";
    console.log = console.error = (line: string) => {
      said += `${line}\n`;
    };
    try {
      assert.equal(await main(["generate", join(out, "vard.json")]), 0);
    } finally {
      Object.assign(console, { log, error });
    }
    return said;
  };
  try {
    assert.doesNotMatch(await gen(taskhub), /src\/main\.ts does not/);
    const withPort = structuredClone(taskhub);
    withPort.ports = { Mail: { methods: { send: { input: {}, output: {} } } } };
    withPort.commands["task.create"].uses_ports = ["Mail"];
    const first = await gen(withPort);
    assert.match(first, /new: src\/ports\.ts/);
    assert.match(
      first,
      /the service has the port Mail, and src\/main\.ts does not give the app any/,
    );
    const [, line] = /top: (import .*?;)/.exec(first)!;
    assert.match(await gen(withPort), /src\/main\.ts does not/);

    // What it says to do is what the first version of the file has when there is a port.
    const path = join(out, "src/main.ts");
    const own = readFileSync(path, "utf8").replace('prefix: "/api",', 'prefix: "/api",\n  ports,');
    writeFileSync(path, `${line}\n${own}`);
    assert.doesNotMatch(await gen(withPort), /src\/main\.ts does not/);
    assert.ok(generate(withPort, { scaffold: true }).once["src/main.ts"]!.includes(line!));
  } finally {
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("what git wrote with the line endings of Windows is up to date, and a new app tells git not to", () => {
  const files = generate(taskhub, { scaffold: true });
  const dir = mkdtempSync(join(tmpdir(), "vard-crlf-"));
  try {
    writeApp(dir, files);
    assert.deepEqual(outOfDate(dir, files), []);
    for (const path of Object.keys(files.gen)) {
      const text = readFileSync(join(dir, path), "utf8");
      writeFileSync(join(dir, path), text.replaceAll("\n", "\r\n"));
    }
    assert.deepEqual(outOfDate(dir, files), []);
    const git = (...args: string[]) => {
      const done = spawnSync("git", ["-c", "core.autocrlf=true", ...args], { cwd: dir });
      assert.equal(done.status, 0, String(done.stderr));
    };
    git("init", "-q");
    git("add", ".");
    rmSync(join(dir, "gen/app.ts"));
    git("checkout", "gen/app.ts");
    assert.equal(readFileSync(join(dir, "gen/app.ts"), "utf8"), files.gen["gen/app.ts"]);
    // A change is still seen.
    writeFileSync(join(dir, "gen/app.ts"), `${files.gen["gen/app.ts"]}// mine\r\n`);
    assert.deepEqual(outOfDate(dir, files), ["gen/app.ts"]);
  } finally {
    rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("a handler that no command uses is found, and other files are left alone", () => {
  const out = mkdtempSync(join(tmpdir(), "vard-app-"));
  try {
    const files = generate(staff);
    writeApp(out, files);
    const commands = Object.keys(staff.commands);
    assert.deepEqual(handlersWithoutCommand(out, commands), []);

    // employee.hire got a new name: the file of the old one is still there.
    const renamed = commands.map((c) => (c === "employee.hire" ? "employee.employ" : c));
    writeFileSync(join(out, "src/handlers/employee/shared.test.ts"), "// not a handler\n");
    mkdirSync(join(out, "src/handlers/employee/lib"));
    writeFileSync(join(out, "src/handlers/employee/lib/dates.ts"), "// not a handler\n");
    assert.deepEqual(handlersWithoutCommand(out, renamed), ["src/handlers/employee/hire.ts"]);
  } finally {
    rmSync(out, { recursive: true });
  }
});

test("the test app says why a request ended as an InternalError", async () => {
  const t = createTestApp({
    handlers: {
      "task.create": () => {
        throw new Error("The hedge is too high.");
      },
    },
  });
  const user = t.seed("User", { name: "Anna", email: "anna@example.com" });
  const project = t.seed("Project", { name: "Garden", private: false, created_by_id: user.id });
  const reply = await t
    .as({ id: user.id, role: "member", client: "web" })
    .command("task.create", { project_id: project.id, title: "Cut the hedge" });
  assert.equal(reply.ok, false);
  // The answer is as closed as it is to any caller. Only the test gets the cause.
  assert.deepEqual([reply.status, !reply.ok && reply.detail], [500, "Something went wrong."]);
  assert.throws(
    () => ok(reply),
    /500 InternalError: Something went wrong\.\nThe log says: Error: The hedge is too high\./,
  );
  t.close();
});

test("a handler draft emits what it has the values for, and leaves the rest as lines to finish", () => {
  const files = generate(taskhub);
  // Every field of TaskCreated is the new row or the input: the line is written.
  const create = files.once[handlerPath("task.create")]!;
  assert.match(create, /\n {2}ctx\.emit\("TaskCreated", \{\n {4}task_id: taskRow\.id,\n/);
  assert.match(
    create,
    /\n {2}\/\/ if \(\.\.\.\) return ctx\.fail\("AssigneeNotFound", "The text the user reads\."\);\n/,
  );
  assert.match(create, /\n {2}return \{\n {4}task_id: taskRow\.id,\n/);
  // Nothing says who archived the task, so the event is not emitted by a guess.
  const archive = files.once[handlerPath("task.archive")]!;
  assert.match(
    archive,
    /\n {2}\/\/ ctx\.emit\("TaskArchived", \{\n {2}\/\/ {3}task_id: ctx\.input\.task_id,\n/,
  );
  assert.match(archive, /\n {2}\/\/ {3}archived_by_id: \.\.\.,\n/);
  assert.equal(/\n {2}ctx\.emit/.test(archive), false);
  assert.match(archive, /is not written yet/);
});

test("a made-up value fits the pattern and the lengths of its field, and is another one each time", () => {
  const text = (constraints: object, nth = 1) =>
    JSON.parse(sample({}, { type: "string", constraints }, nth));
  assert.equal(text({ pattern: "[A-Z0-9-]+", min_len: 2, max_len: 20 }), "AA");
  assert.equal(text({ pattern: "[A-Z]{2}-[0-9]{3}" }), "AA-000");
  assert.equal(text({ pattern: "(draft|done)_[0-9]+" }), "draft_0");
  assert.equal(text({ min_len: 6 }), "textxx");
  assert.equal(text({}, 2), "text2");
  // A pattern that is not read gives the plain text; the test it lands in is marked todo.
  assert.equal(text({ pattern: "[^a-z]+" }), "text");
  assert.equal(sample({}, { type: "email" }, 2), '"someone2@example.com"');
});

test("a valid service whose names become one name in the generated types is refused, and says which", () => {
  const doc = structuredClone(taskhub);
  doc.types ??= {};
  doc.types.Role = { values: ["a", "b"] };
  assert.throws(
    () => generate(doc),
    (err: Error) => {
      assert.ok(err instanceof NamesTaken);
      assert.match(err.message, /Role: gen\/types\.ts would have two types of this name\./);
      assert.match(
        err.message,
        /Give the enum Role another name in the service, such as "UserRole"/,
      );
      return true;
    },
  );
});

test("every name that is taken in the generated types is refused, and not only Role", () => {
  // A type that is not exported, one of TypeScript itself, one of every app, one of an entity.
  for (const name of ["Creates", "Promise", "Actor", "TaskRow"]) {
    const doc = structuredClone(taskhub);
    doc.types[name] = { values: ["a"] };
    assert.throws(
      () => generate(doc),
      (err: Error) =>
        err instanceof NamesTaken &&
        err.message.includes(
          `Give the enum ${name} another name in the service, such as "Taskhub${name}"`,
        ),
      name,
    );
  }
});

test("a first test is written with a new handler, and is not missed later", () => {
  const out = mkdtempSync(join(tmpdir(), "vard-app-"));
  try {
    // Only an app with tests of its own gets them.
    assert.deepEqual(generate(staff).alongside, {});

    const files = generate(staff, { scaffold: true });
    const old = join(out, handlerPath("employee.hire"));
    mkdirSync(join(out, "src/handlers/employee"), { recursive: true });
    writeFileSync(old, "// written before\n");
    const { created } = writeApp(out, files);
    assert.equal(created.includes(testPath("employee.hire")), false);
    const others = Object.keys(staff.commands).filter((c) => c !== "employee.hire");
    for (const command of others) assert.equal(created.includes(testPath(command)), true);

    // The test belongs to the one who makes the app: it can be removed, and does not come back.
    rmSync(join(out, testPath(others[0]!)));
    assert.deepEqual(outOfDate(out, files), []);
    assert.deepEqual(writeApp(out, files).created, []);
    assert.equal(existsSync(join(out, testPath(others[0]!))), false);
  } finally {
    rmSync(out, { recursive: true });
  }
});

test("the drafts of a new app compile, and its first tests do not fail the run", () => {
  // Inside the repository, so that the app finds the packages it imports.
  const out = mkdtempSync(join(root, "test/.new-app-"));
  try {
    writeApp(out, generate(taskhub, { scaffold: true }));
    const tsc = spawnSync(
      process.execPath,
      [join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", out],
      { encoding: "utf8" },
    );
    assert.equal(tsc.status, 0, tsc.stdout);

    const tests = readdirSync(join(out, "test")).map((file) => join(out, "test", file));
    const run = spawnSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", "--test", "--test-reporter=tap", ...tests],
      // Without this, the run reports to the test that started it, and says nothing here.
      { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
    );
    assert.equal(run.status, 0, run.stdout);
    // Two are of signing in: nothing in this service says which role a user has.
    const todo = Object.keys(taskhub.commands).length + 2;
    assert.match(run.stdout, new RegExp(`^# todo ${todo}$`, "m"));
    // A command that only stores its input is done: the draft of its test passes as it is.
    assert.match(run.stdout, /^ok \d+ - task\.create # TODO/m);
  } finally {
    rmSync(out, { recursive: true });
  }
});

test("vard-app new starts an app, and gen takes it from a service to screens in the order of the steps", async () => {
  // Inside the repository, so that the app finds the packages it imports.
  const out = mkdtempSync(join(root, "test/.new-app-"));
  const fixture = (file: string) => readFileSync(join(root, "test/fixtures/tasks", file), "utf8");
  const quiet = async (run: () => number | Promise<number>) => {
    const { log, error } = console;
    console.log = console.error = () => {};
    try {
      return await run();
    } finally {
      Object.assign(console, { log, error });
    }
  };
  try {
    assert.equal(await quiet(() => main(["new", out, "--empty"])), 0);
    for (const file of [
      "package.json",
      "tsconfig.json",
      "AGENTS.md",
      ".gitignore",
      ".gitattributes",
    ]) {
      assert.ok(existsSync(join(out, file)), file);
    }
    assert.equal(existsSync(join(out, "service.vard.ts")), false);
    // Nothing is generated before there is a service, and the answer says what to write.
    assert.equal(await quiet(() => main(["gen", out])), 2);

    // Steps 1 to 3: the service, and then the server around it. Nothing of the browser yet.
    writeFileSync(join(out, "service.vard.ts"), fixture("service.vard.ts"));
    assert.equal(await quiet(() => main(["gen", out])), 0);
    assert.ok(existsSync(join(out, "gen/app.ts")));
    assert.ok(existsSync(join(out, "service.ts")));
    assert.equal(existsSync(join(out, "web")), false);
    assert.equal(await quiet(() => main(["check", out])), 0);

    // Steps 5 to 7: the screens, and web/ with them.
    writeFileSync(join(out, "interface.vard-ui.ts"), fixture("interface.vard-ui.ts"));
    assert.equal(await quiet(() => main(["check", out])), 1);
    assert.equal(await quiet(() => main(["gen", out])), 0);
    assert.match(readFileSync(join(out, "web/App.tsx"), "utf8"), /gen\/ui\/app\.tsx/);
    assert.equal(await quiet(() => main(["check", out])), 0);

    // A later round from step 1: the view loses a field that a screen shows. The screens do not
    // build, and the service is generated all the same, so that step 4 can go on.
    const service = fixture("service.vard.ts");
    const fields = 'fields: ["id", "version", "title", "status", "due_on", "cost"]';
    assert.ok(service.includes(fields));
    writeFileSync(
      join(out, "service.vard.ts"),
      service.replace(fields, 'fields: ["id", "version", "status", "due_on", "cost"]'),
    );
    const screensBefore = readFileSync(join(out, "vard-ui.json"), "utf8");
    assert.equal(await quiet(() => main(["gen", out])), 1);
    assert.equal(
      readFileSync(join(out, "gen/vard.json"), "utf8"),
      readFileSync(join(out, "vard.json"), "utf8"),
    );
    assert.doesNotMatch(
      readFileSync(join(out, "gen/types.ts"), "utf8"),
      /TaskListItem = \{[^}]*title/,
    );
    assert.equal(readFileSync(join(out, "vard-ui.json"), "utf8"), screensBefore);
    assert.ok(existsSync(join(out, "gen/ui/app.tsx")));
    assert.equal(await quiet(() => main(["check", out])), 1);
    writeFileSync(join(out, "service.vard.ts"), service);
    assert.equal(await quiet(() => main(["gen", out])), 0);
    assert.equal(await quiet(() => main(["check", out])), 0);

    // The start files are never written again.
    assert.equal(await quiet(() => main(["new", out])), 2);
  } finally {
    // On Windows a file that was just written can still be held for a moment.
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("the server goes on when a handler forgets an await", async () => {
  // Inside the repository, so that the app finds the packages it imports.
  const out = mkdtempSync(join(root, "test/.new-app-"));
  const { log, error } = console;
  console.log = console.error = () => {};
  try {
    assert.equal(await main(["new", out]), 0);
    assert.equal(await main(["gen", out]), 0);
  } finally {
    Object.assign(console, { log, error });
  }
  writeFileSync(
    join(out, handlerPath("note.create")),
    `export const handler = (ctx) => {
      const later = async () => {
        await new Promise((done) => setTimeout(done, 20));
        ctx.tx.Note.create({ title: "late" });
      };
      later();
      return { note_id: ctx.tx.Note.create({ title: ctx.input.title }).id };
    };`,
  );
  const server = spawn(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", join(out, "src/main.ts")],
    { cwd: out, env: { ...process.env, PORT: "0", HOST: "127.0.0.1", VARD_DEV_AUTH: "1" } },
  );
  const ended = new Promise((done) => server.once("close", done));
  let said = "";
  for (const stream of [server.stdout, server.stderr]) {
    stream.on("data", (data) => {
      said += data;
    });
  }
  /** Waits until the server has said it, and fails when it has ended or takes too long. */
  const hears = async (text: RegExp) => {
    for (const end = Date.now() + 20_000; !text.test(said); ) {
      if (server.exitCode !== null || Date.now() > end) assert.fail(`${text} is not in:\n${said}`);
      await new Promise((done) => setTimeout(done, 20));
    }
    return text.exec(said)!;
  };
  try {
    const [, port] = await hears(/running at http:\/\/localhost:(\d+)/);
    const at = `http://127.0.0.1:${port}`;
    const { users } = (await (await fetch(`${at}/auth/development`)).json()) as any;
    const actor = JSON.stringify({ id: users[0].id });
    const headers = { "content-type": "application/json", "vard-dev-actor": actor };
    const create = await fetch(`${at}/api/commands/note.create`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "first" }),
    });
    assert.equal(create.status, 200, await create.text());
    await hears(/uncaught[\s\S]*Error: note\.create has ended/);
    const list = await fetch(`${at}/api/views/note.list`, { method: "POST", headers, body: "{}" });
    const { items } = (await list.json()) as any;
    assert.deepEqual(
      items.map((note: any) => note.title),
      ["first"],
    );
  } finally {
    server.kill();
    await ended;
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("vard-app new starts a small app that is whole: generated, typed and tested, with nothing left to do", async () => {
  // Inside the repository, so that the app finds the packages it imports.
  const out = mkdtempSync(join(root, "test/.new-app-My Shop "));
  const { log, error } = console;
  console.log = console.error = () => {};
  try {
    assert.equal(await main(["new", out]), 0);
    const service = readFileSync(join(out, "service.vard.ts"), "utf8");
    // The service has the name of its folder, as an id and as a name people read.
    assert.match(
      service,
      /service: \{ id: "new_app_my_shop_\w+", name: "New app My Shop \w+", version: "0\.1\.0" \}/,
    );
    assert.equal(await main(["gen", out]), 0);
    assert.equal(await main(["check", out]), 0);

    const tsc = spawnSync(
      process.execPath,
      [join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", out],
      { encoding: "utf8" },
    );
    assert.equal(tsc.status, 0, tsc.stdout);
    const tests = readdirSync(join(out, "test")).map((file) => join(out, "test", file));
    const run = spawnSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", "--test", "--test-reporter=tap", ...tests],
      { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
    );
    assert.equal(run.status, 0, run.stdout);
    // The handlers came with the app, so no draft of a test was written, and none is todo.
    assert.match(run.stdout, /^# todo 0$/m);
    assert.match(run.stdout, /^# fail 0$/m);
    assert.deepEqual(readdirSync(join(out, "test")).sort(), [
      "app.test.ts",
      "note.test.ts",
      "sign-in.test.ts",
      "user.test.ts",
    ]);

    // Every command of an app is a script, and each names something that is there.
    const scripts = JSON.parse(readFileSync(join(out, "package.json"), "utf8")).scripts;
    assert.deepEqual(Object.keys(scripts), [
      "gen",
      "check",
      "approve",
      "test",
      "test:watch",
      "typecheck",
      "dev",
      "dev:api",
      "dev:web",
      "build",
      "start",
      "db:reset",
      "user",
      "production",
      "db:create",
      "backup",
      "restore",
      "release",
      "migration",
      "db:migrate",
      "db:try",
    ]);
    const guide = readFileSync(join(out, "AGENTS.md"), "utf8");
    for (const name of Object.keys(scripts)) {
      const said = name === "test" || name === "start" ? `npm ${name}` : `npm run ${name}`;
      assert.ok(guide.includes(`\`${said}\``), `AGENTS.md does not say ${said}`);
    }
    for (const said of guide.matchAll(/`npm run ([\w:]+)`/g)) {
      assert.ok(said[1]! in scripts, `AGENTS.md says npm run ${said[1]}, which is no script`);
    }

    // init makes the same app in an empty folder, and never writes into one that has files.
    assert.equal(await main(["init", out, "--no-install"]), 2);
    const empty = join(out, "test", ".init");
    assert.equal(await main(["init", empty, "--no-install"]), 0);
    assert.equal(
      readFileSync(join(empty, "test/note.test.ts"), "utf8"),
      readFileSync(join(out, "test/note.test.ts"), "utf8"),
    );
    assert.ok(JSON.parse(readFileSync(join(empty, "package.json"), "utf8")).scripts.dev);
    rmSync(empty, { recursive: true });

    // The database for development is removed by its command, and only that file.
    mkdirSync(join(out, "data"));
    const id = JSON.parse(readFileSync(join(out, "vard.json"), "utf8")).service.id;
    writeFileSync(join(out, "data", `${id}.db`), "");
    writeFileSync(join(out, "data", "other.db"), "");
    // A backup is left: the file can have been the database in use.
    const backup = `${id}.db.before-2-20270102T100000Z.db`;
    writeFileSync(join(out, "data", backup), "");
    assert.equal(await main(["reset", out]), 0);
    assert.deepEqual(readdirSync(join(out, "data")).sort(), [backup, "other.db"].sort());
    assert.equal(await main(["reset", out]), 0);
  } finally {
    Object.assign(console, { log, error });
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("a package.json that is there keeps what it has, and gets what an app needs", () => {
  const init = JSON.stringify({
    name: "my-app",
    version: "3.0.0",
    type: "commonjs",
    scripts: { test: 'echo "Error: no test specified" && exit 1', start: "node server.js" },
    devDependencies: { "vard-app": "github:davidtoska/vard-app", typescript: "^6.0.0" },
  });
  const after = JSON.parse(withStart(init, startFiles("other", "0.1.0")["package.json"]!));
  assert.deepEqual([after.name, after.version, after.type], ["my-app", "3.0.0", "module"]);
  assert.equal(after.scripts.gen, "vard-app gen");
  assert.equal(after.scripts.start, "node server.js");
  assert.match(after.scripts.test, /^node --disable-warning=ExperimentalWarning --test/);
  assert.equal(after.devDependencies["vard-app"], "github:davidtoska/vard-app");
  assert.equal(after.devDependencies.typescript, "^6.0.0");
  assert.ok(after.devDependencies["vard-spec"]);
  assert.ok(after.dependencies.hono);
});

test("an app started in a folder with a package.json stays on the version that made it", () => {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const pinned = `github:davidtoska/vard-app#v${version}`;
  const after = (given: string, key = "devDependencies") =>
    JSON.parse(withTag(JSON.stringify({ [key]: { "vard-app": given } })))[key]["vard-app"];
  assert.equal(after("github:davidtoska/vard-app"), pinned);
  assert.equal(after("github:davidtoska/vard-app", "dependencies"), pinned);
  assert.equal(after("git+ssh://git@github.com/davidtoska/vard-app.git"), pinned);
  // What somebody has chosen is theirs.
  for (const own of ["github:davidtoska/vard-app#main", "file:../vard-app", "github:me/vard-app"]) {
    assert.equal(after(own), own);
  }
});

test("the name of a service is a text in the page, whatever is in it", () => {
  const name = "R&D </title><script>alert(1)</script> &amp;";
  const ui = JSON.parse(readFileSync(join(root, "test/fixtures/tasks/vard-ui.json"), "utf8"));
  const tasks = JSON.parse(readFileSync(join(root, "test/fixtures/tasks/vard.json"), "utf8"));
  tasks.service.name = name;
  const page = generate(tasks, { ui, scaffold: true }).once["web/index.html"]!;
  assert.match(
    page,
    /<title>R&amp;D &lt;\/title&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp;amp;<\/title>/,
  );
  // An empty PORT is no port, and the server then listens on 3000.
  const vite = generate(tasks, { ui, scaffold: true }).once["vite.config.ts"]!;
  assert.match(vite, /\$\{process\.env\.PORT \|\| 3000\}/);
});

test("vard-app new gives git the lines it lacks, before what is there", async () => {
  const out = mkdtempSync(join(tmpdir(), "vard-app-"));
  const { log, error } = console;
  let said = "";
  try {
    writeFileSync(join(out, ".gitignore"), "/node_modules\r\n!keep.db\r\n.env*");
    writeFileSync(join(out, ".gitattributes"), "*   text=auto  eol=lf\n*.db binary\n");
    console.log = console.error = (line = "") => {
      said += `${line}\n`;
    };
    assert.equal(await main(["new", out]), 0);
    Object.assign(console, { log, error });
    assert.match(said, /changed: \.gitignore, with \/data\/, \/dist\/, /);
    assert.doesNotMatch(said, /changed: \.gitattributes/);
    assert.equal(
      readFileSync(join(out, ".gitignore"), "utf8"),
      "/data/\r\n/dist/\r\n*.db\r\n*.db-*\r\n*.db.*\r\n/node_modules\r\n!keep.db\r\n.env*",
    );
    spawnSync("git", ["init", "-q"], { cwd: out });
    const ignored = (path: string) =>
      spawnSync("git", ["check-ignore", "-q", path], { cwd: out }).status === 0;
    assert.deepEqual(
      ["data/a.db", "dist/web/index.html", "a.db-wal", ".env", "keep.db"].map(ignored),
      [true, true, true, true, false],
    );
    // A group of commands can be called data, and its handlers are kept.
    assert.equal(ignored("src/handlers/data/import.ts"), false);
    assert.equal(ignored("src/handlers/dist/make.ts"), false);
  } finally {
    Object.assign(console, { log, error });
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("service.ts is of the client that people sign in through, whatever it is called", async () => {
  const out = mkdtempSync(join(root, "test/.new-app-"));
  const { log, error } = console;
  const service = (
    clients: string,
  ) => `import { allow, command, defineService, f } from "vard-spec";
export default defineService({
  service: { id: "kiosks", name: "Kiosks", version: "0.1.0" },
  clients: { ${clients} },
  roles: ["member"],
  entities: [],
  views: [],
  commands: [
    command("desk.open", { clients: ["desk"], access: allow.authenticated(), input: { a: f.int() } }),
    command("robot.run", { clients: ["robot"], access: allow.authenticated(), input: { b: f.int() } }),
  ],
});
`;
  const person = (name: string) =>
    `${name}: { label: "x", auth: "session", actor_kind: "user", default_exposed: true }`;
  const robot =
    'robot: { label: "x", auth: "api_key", actor_kind: "service", default_exposed: false }';
  const names = async (clients: string) => {
    writeFileSync(join(out, "service.vard.ts"), service(clients));
    assert.equal(await main(["gen", out]), 0);
    return readFileSync(join(out, "service.ts"), "utf8");
  };
  console.log = console.error = () => {};
  try {
    assert.equal(await main(["new", out, "--empty"]), 0);
    const one = await names(`${person("desk")}, ${robot}`);
    assert.match(one, /desk\.open/);
    assert.doesNotMatch(one, /robot\.run/);
    // With two of them nothing says yet which one the screens are.
    assert.match(await names(`${person("desk")}, ${person("phone")}, ${robot}`), /robot\.run/);
  } finally {
    Object.assign(console, { log, error });
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("the smallest app in docs/workflow.md is whole, and an empty app is told of that one", async () => {
  const out = mkdtempSync(join(root, "test/.new-app-"));
  const { log, error } = console;
  const page = readFileSync(join(root, "docs/workflow.md"), "utf8");
  const shown = (file: string) => {
    const from = page.indexOf("```ts\n", page.indexOf(`, \`${file}\``));
    return page.slice(from + 6, page.indexOf("```\n", from + 6));
  };
  const write = (path: string, text: string) => {
    mkdirSync(join(out, path, ".."), { recursive: true });
    writeFileSync(join(out, path), text);
  };
  const quiet = async (...args: string[]) => {
    console.log = console.error = () => {};
    try {
      return await main([...args, out]);
    } finally {
      Object.assign(console, { log, error });
    }
  };
  const compiles = () => {
    const tsc = join(root, "node_modules/typescript/bin/tsc");
    const done = spawnSync(process.execPath, [tsc, "--noEmit", "-p", out], { encoding: "utf8" });
    assert.equal(done.status, 0, done.stdout);
  };
  try {
    assert.equal(await quiet("new", "--empty"), 0);
    const guide = readFileSync(join(out, "AGENTS.md"), "utf8");
    assert.match(guide, /"The two languages" in `node_modules\/vard-app\/docs\/workflow\.md`/);
    assert.doesNotMatch(guide, /\bnotes? that\b|\bthe notes\b|note\.|handlers\/note/);

    write("service.vard.ts", shown("service.vard.ts"));
    assert.equal(await quiet("gen"), 0);
    write("test/task.test.ts", shown("test/task.test.ts"));
    write("interface.vard-ui.ts", shown("interface.vard-ui.ts"));
    assert.equal(await quiet("gen"), 0);
    assert.equal(await quiet("check"), 0);
    compiles();
    // What the guide says shows how a test is written does so in an app without the notes.
    assert.match(
      readFileSync(join(out, "test/app.test.ts"), "utf8"),
      /^\/\/ .*const t = createTestApp\(\);$/m,
    );
    const files = readdirSync(join(out, "test")).map((file) => join(out, "test", file));
    const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files], {
      encoding: "utf8",
      env: { ...process.env, NODE_TEST_CONTEXT: undefined },
    });
    assert.equal(run.status, 0, run.stdout);
    // The handlers are drafts that are whole.
    assert.match(readFileSync(join(out, "src/handlers/task/create.ts"), "utf8"), /return \{/);

    // In several files, as the guide says, and a function that two commands can share.
    const before = readFileSync(join(out, "vard.json"), "utf8");
    const screens = readFileSync(join(out, "vard-ui.json"), "utf8");
    const service = shown("service.vard.ts");
    const list = (name: string) =>
      new RegExp(`\\n  ${name}: (\\[[\\s\\S]*?\\n?(?:  )?\\]),\\n(?=  \\w|\\}\\))`).exec(
        service,
      )![1]!;
    const entity = /const Task = [\s\S]*?\n\}\);\n/.exec(service)![0];
    write(
      "service/tasks.ts",
      `import { allow, command, entity, f, view, write } from "vard-spec";\n${entity}
export const entities = [Task];\nexport const views = ${list("views")};\nexport const commands = ${list("commands")};\n`,
    );
    let whole = service
      .replace(entity, "")
      .replace(
        /import .*;/,
        'import { defineService } from "vard-spec";\nimport * as tasks from "./service/tasks.ts";',
      );
    for (const name of ["views", "commands"])
      whole = whole.replace(list(name), `[...tasks.${name}]`);
    write("service.vard.ts", whole.replace("[Task]", "[...tasks.entities]"));
    const ui = shown("interface.vard-ui.ts");
    const [, screen] = /screens: (\[[\s\S]*\n {2}\]),\n\}\)/.exec(ui)!;
    const head = ui.slice(0, ui.indexOf("export default"));
    write(
      "interface/tasks.ts",
      `${head.replace("./service.ts", "../service.ts")}export const tasks = ${screen};\n`,
    );
    write(
      "interface.vard-ui.ts",
      `import { interfaceFor } from "vard-ui-spec";\nimport { tasks } from "./interface/tasks.ts";\nimport { type Service, service } from "./service.ts";\nconst ui = interfaceFor<Service>(service);\n${ui.slice(ui.indexOf("export default")).replace(screen!, "[...tasks]")}`,
    );
    write(
      "src/lib/tasks.ts",
      `import type { Reads, TaskCreateContext, TaskRow } from "../../gen/types.ts";
export const open = (tx: { Task: Reads<TaskRow> }) => tx.Task.count({ done: false });
export const add = (tx: TaskCreateContext["tx"], title: string) => tx.Task.create({ title });
export const both = (ctx: TaskCreateContext) => [open(ctx.tx), add(ctx.tx, "x")];
`,
    );
    assert.equal(await quiet("gen"), 0);
    compiles();
    assert.equal(readFileSync(join(out, "vard.json"), "utf8"), before);
    assert.equal(readFileSync(join(out, "vard-ui.json"), "utf8"), screens);
  } finally {
    Object.assign(console, { log, error });
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});
