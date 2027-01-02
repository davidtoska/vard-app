// What is asked of an app before others use it: the trial, "vard-app production", the commands
// that refuse, and an app that was made before there was any of it.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { serverNotes, writeApp } from "../src/cli.ts";
import { generate } from "../src/generate.ts";
import { checkAddress, notAllowed, usesServer } from "../src/production.ts";
import { guideNotes } from "../src/upgrade.ts";
import { makeApp, type Ran, root, SECRET, shelf, type TestApp } from "./server-app.ts";

const clean: NodeJS.ProcessEnv = { ...process.env };
for (const name of ["NODE_TEST_CONTEXT", "NODE_ENV", "VARD_DEV_AUTH", "DATABASE"])
  delete clean[name];

/** Runs Node in a folder. */
function node(dir: string, args: string[], env: Record<string, string> = {}): Ran {
  const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", ...args], {
    cwd: dir,
    encoding: "utf8",
    env: { ...clean, ...env },
  });
  const text = (given: string) => given.replaceAll("\r\n", "\n");
  return { code: done.status, out: text(done.stdout), err: text(done.stderr) };
}
const vard = (dir: string, ...args: string[]) => node(dir, [join(root, "src/bin.ts"), ...args]);
const tsc = (dir: string) =>
  node(dir, [join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", "."]).out;
const remove = (dir: string) => rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 100 });

// --- The trial --------------------------------------------------------------------------------------

let a: TestApp;
before(() => {
  a = makeApp();
});
after(() => a.close());

test("the trial starts the app with nothing real in it, and sees that it does what it must", () => {
  const main = a.read("src/main.ts");
  // What a real key would do here must not be found out.
  a.write(
    "src/main.ts",
    main.replace(
      "await startServer({",
      'if (process.env.REAL_KEY || config.MAIL_KEY === process.env.NEVER || config.MAIL_KEY.includes("mail-service")) throw new Error("a real key is here");\nawait startServer({',
    ),
  );
  try {
    const { code, out, err } = a.run(["gen/ops.ts", "trial"], { REAL_KEY: "x", MAIL_KEY: SECRET });
    assert.equal(code, 0, out + err);
    assert.match(
      out,
      /^note {2}open without sign-in: note\.open\. A person must have approved this\nok {4}started, refused 3 operations without sign-in, backup restored, stopped in \d+\.\d s\n$/,
    );
  } finally {
    a.write("src/main.ts", main);
  }
  // It is a way around the configuration, so only the trial itself may ask for it.
  assert.equal(a.run(["src/main.ts", "--trial"], a.production).code, 2);
});

test("the trial finds an app that believes what a request says about itself", () => {
  const auth = a.read("src/auth.ts");
  a.write(
    "src/auth.ts",
    auth.replace(
      "  const key =",
      '  const said = request.headers["vard-dev-actor"];\n  if (said) return JSON.parse(said);\n  const key =',
    ),
  );
  try {
    const { code, err } = a.run(["gen/ops.ts", "trial"]);
    assert.equal(code, 1);
    assert.match(
      err,
      /FAIL {2}src\/auth\.ts lets in a request that only says itself who it is from/,
    );
  } finally {
    a.write("src/auth.ts", auth);
  }
});

test("the trial says why an app does not start", () => {
  const main = a.read("src/main.ts");
  a.write(
    "src/main.ts",
    main.replace(
      "setUp: async (vard) => {",
      'setUp: async (vard) => {\n    throw new Error("the set up failed");',
    ),
  );
  try {
    const { code, err } = a.run(["gen/ops.ts", "trial"]);
    assert.equal(code, 1);
    assert.match(err, /The app did not start \(exit code 1\)[\s\S]*the set up failed/);
  } finally {
    a.write("src/main.ts", main);
  }
});

// --- vard-app production --------------------------------------------------------------------------

test("a start app that is built and released is ready, and every part that is not is named", () => {
  const dir = mkdtempSync(join(root, "test/.new-app-"));
  const edit = (file: string, from: string | RegExp, to: string) => {
    const was = readFileSync(join(dir, file), "utf8");
    assert.notEqual(was.replace(from, to), was, `${from} is not in ${file}`);
    writeFileSync(join(dir, file), was.replace(from, to));
  };
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  try {
    assert.equal(vard(dir, "new", ".").code, 0);
    assert.equal(vard(dir, "gen").code, 0);
    for (const file of ["Dockerfile", ".dockerignore", ".github/workflows/ci.yml"]) {
      assert.ok(existsSync(join(dir, file)), file);
    }
    writeFileSync(join(dir, "package-lock.json"), "{}");
    const early = vard(dir, "production");
    assert.equal(early.code, 1);
    assert.match(early.out, /FAIL {2}migrations Nothing is released yet/);
    assert.match(early.out, /FAIL {2}approval {3}No person has approved the service\./);
    assert.match(early.out, /FAIL {2}screens {4}They are not built\. Run "npm run build"\./);
    assert.match(early.out, /ok {4}trial/);

    const built = node(dir, [join(root, "node_modules/vite/bin/vite.js"), "build"]);
    assert.equal(built.code, 0, built.err);
    assert.deepEqual(notAllowed(readFileSync(join(dir, "dist/web/index.html"), "utf8")), []);
    assert.equal(vard(dir, "approve", "--by", "Kari Nordmann").code, 0);
    assert.equal(vard(dir, "release").code, 0);
    const ready = vard(dir, "production");
    assert.equal(ready.code, 0, ready.out + ready.err);
    assert.doesNotMatch(ready.out, /FAIL/);
    // What a caller did not send of a body does not hold the stop.
    assert.match(ready.out, /stopped in [01]\.\d s/);
    assert.match(
      ready.out,
      /ok {4}approval {3}Kari Nordmann approved the service on \d{4}-\d\d-\d\d/,
    );
    assert.match(ready.out, /A person must see to this:\n {2}\[ \] /);

    // What is asked of a secret is said before the server is started with one that is too short.
    assert.match(ready.out, /ok {4}config {5}the app needs nothing/);
    const none = readFileSync(join(dir, "src/config.ts"), "utf8");
    edit("src/config.ts", "// MAIL_KEY:", "MAIL_KEY:");
    const asked = vard(dir, "production");
    assert.equal(asked.code, 0, asked.out);
    assert.match(asked.out, /note {2}config {5}MAIL_KEY: a secret must have 16 characters or more/);
    const short = node(dir, [join(root, "src/bin.ts"), "production"], {
      MAIL_KEY: "sekret-123456",
    });
    assert.equal(short.code, 1);
    assert.match(short.out, /FAIL {2}config {5}MAIL_KEY is too short to be a secret/);
    assert.doesNotMatch(short.out, /sekret/);
    writeFileSync(join(dir, "src/config.ts"), none);

    // What the code reads past src/config.ts would be missed, and a secret in it logged.
    writeFileSync(
      join(dir, "src/notices.ts"),
      "// process.env.OLD\nconst { NOTICE_TOKEN: token = '' } = process.env;\nexport const to = [process.env.NOTICE_URL, process.env.NODE_ENV, token];\n",
    );
    const past = vard(dir, "production");
    assert.equal(past.code, 1);
    assert.match(
      past.out,
      /FAIL {2}config {5}src\/notices\.ts reads process\.env\.NOTICE_URL, and src\/config\.ts does not have it/,
    );
    assert.match(past.out, /src\/notices\.ts reads process\.env\.NOTICE_TOKEN/);
    assert.match(past.out, /Not ready: 2 things/);
    rmSync(join(dir, "src/notices.ts"));

    // And then everything at once.
    assert.equal(git("init", "-q").status, 0);
    writeFileSync(join(dir, ".env"), "KEY=x");
    git("add", "-f", ".env");
    edit("gen/app.ts", "export", "export ");
    edit(
      "src/handlers/note/create.ts",
      "export const",
      'const why = "This is not written yet";\nvoid why;\nexport const',
    );
    writeFileSync(
      join(dir, "test/x.test.ts"),
      'test("x", { todo: "a draft from vard-app" }, () => {});',
    );
    edit("src/auth.ts", "export const", "void process.env.VARD_DEV_AUTH;\nexport const");
    edit("dist/web/index.html", "</head>", "<script>1</script></head>");
    const not = vard(dir, "production");
    assert.equal(not.code, 1);
    for (const pattern of [
      /FAIL {2}files {6}"npm run gen" must be run first:\n\s+not up to date: gen\/app\.ts/,
      /FAIL {2}files {6}git keeps \.env\./,
      /FAIL {2}drafts {5}src\/handlers\/note\/create\.ts has something that is not written yet/,
      /FAIL {2}drafts {5}test\/x\.test\.ts has a test that is a draft/,
      /FAIL {2}sign-in {4}src\/auth\.ts has a sign-in for development of its own/,
      /FAIL {2}screens {4}dist\/web\/index\.html has a script in the page itself/,
      /Not ready: 6 things to change/,
    ]) {
      assert.match(not.out, pattern);
    }
  } finally {
    remove(dir);
  }
});

test("what a page may not have is found", () => {
  assert.deepEqual(
    notAllowed('<link href="/a.css"><script type="module" src="/a.js"></script>'),
    [],
  );
  const wrong = (html: string, pattern: RegExp) => assert.match(notAllowed(html).join(), pattern);
  wrong("<script>1</script>", /a script in the page/);
  wrong("<style>a{}</style>", /a style in the page/);
  wrong('<b style="color:red">', /a style attribute/);
  wrong('<b onclick="x()">', /onclick/);
  wrong('<script src="https://cdn.example.com/a.js"></script>', /cdn\.example\.com/);
  wrong('<link href="//cdn.example.com/a.css">', /cdn\.example\.com/);
});

test("a server that runs is looked at from outside", async () => {
  const doc = shelf();
  const server = await a.start({
    ...a.production,
    PUBLIC_URL: "http://localhost:1",
    DATABASE: made(),
  });
  const good = await checkAddress(server.url, doc);
  assert.deepEqual(good.problems, []);
  await server.stop();
  // One that answers everything with a page, as an older app does, and names its users.
  const old = createServer((req, res) => {
    const users = req.url === "/dev/users";
    res.setHeader("Content-Type", users ? "application/json" : "text/html");
    res.end(users ? "[]" : "<!doctype html>");
  });
  await new Promise<void>((done) => old.listen(0, "127.0.0.1", done));
  const { port } = old.address() as AddressInfo;
  const { problems } = await checkAddress(`http://127.0.0.1:${port}`, doc);
  old.close();
  old.closeAllConnections();
  const all = problems.join("\n");
  for (const pattern of [
    /\/health\/ready was answered 200, and not with JSON/,
    /The page lacks the headers content-security-policy/,
    /\/dev\/users names the users/,
    /note\.list without sign-in was answered 200, and must be 401/,
  ]) {
    assert.match(all, pattern);
  }
  assert.match((await checkAddress("http://192.0.2.1.invalid", doc)).problems.join(), /not https/);
});
function made(): string {
  const file = a.path("run/outside.db");
  assert.equal(a.run(["gen/ops.ts", "create"], { ...a.production, DATABASE: file }).code, 0);
  return file;
}

// --- What refuses -----------------------------------------------------------------------------------

test("db:reset never removes a database that has been used in production, or that it cannot read", () => {
  const file = a.path("data/shelf.db");
  const reset = (env = {}) => node(a.dir, [join(root, "src/bin.ts"), "reset"], env);
  const make = (env: Record<string, string> = {}) => {
    mkdirSync(a.path("data"), { recursive: true });
    assert.equal(a.run(["gen/ops.ts", "create"], { ...env, DATABASE: file }).code, 0);
  };
  cpSync(a.path("gen/vard.json"), a.path("vard.json"));
  make();
  const refused = reset({ NODE_ENV: "production" });
  assert.equal(refused.code, 1);
  assert.match(refused.err, /NODE_ENV is production.*Nothing was removed/);
  assert.equal(reset().code, 0);
  assert.equal(existsSync(file), false);

  make();
  const db = new DatabaseSync(file);
  db.exec(`INSERT INTO "_vard_meta" VALUES ('production_since', '2027-01-02T03:04:05.006Z')`);
  db.close();
  const kept = reset();
  assert.equal(kept.code, 1);
  assert.match(kept.err, /has been used in production since 2027-01-02\. "db:reset" never removes/);
  // Nor does a server start on it where a request says itself who it is from.
  const dev = a.run(["src/main.ts"], { VARD_DEV_AUTH: "1", MAIL_KEY: SECRET });
  assert.equal(dev.code, 78);
  assert.match(dev.err, /has been used in production since 2027-01-02, and in development/);
  // And a migration that can still be changed is not applied to it.
  const draft = a.run(["gen/migrate.ts", "--unreleased"], { DATABASE: file });
  assert.equal(draft.code, 1);
  assert.match(draft.out + draft.err, /--unreleased is only for development/);
  assert.ok(existsSync(file));

  writeFileSync(file, "x".repeat(5000));
  assert.match(reset().err, /cannot be read as a database/);
  assert.ok(existsSync(file));
  rmSync(a.path("data"), { recursive: true });
});

test("a server marks the database it uses in production, and only that", async () => {
  const marked = (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return db.prepare(`SELECT COUNT(*) AS n FROM "_vard_meta"`).get()!.n === 1;
    } finally {
      db.close();
    }
  };
  const file = a.path("run/marked.db");
  const local = { DATABASE: file, MAIL_KEY: SECRET, PORT: "0" };
  await (await a.start(local)).stop();
  assert.equal(marked(file), false);
  await (await a.start({ ...a.production, DATABASE: file })).stop();
  assert.equal(marked(file), true);
});

// --- An app from before ------------------------------------------------------------------------------

test("an app with the server of vard-app 0.1.2 goes on, is told, and is moved in two commands", async () => {
  const dir = mkdtempSync(join(root, "test/.new-app-"));
  const old = (name: string) =>
    readFileSync(join(root, `test/fixtures/v0.1.2/${name}.ts.txt`), "utf8");
  const doc = JSON.parse(readFileSync(join(root, "test/fixtures/tasks/vard.json"), "utf8"));
  const files = generate(doc, { scaffold: true });
  const has = { main: old("main"), auth: old("auth") };
  try {
    mkdirSync(join(dir, "src"));
    for (const [name, text] of Object.entries(has))
      writeFileSync(join(dir, `src/${name}.ts`), text);
    const scripts = { start: "node src/main.ts", backup: "my own" };
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "tasks", type: "module", scripts }),
    );
    writeFileSync(join(dir, ".gitignore"), "node_modules/\r\n*.db");
    const types = { compilerOptions: { strict: true }, include: ["src", "test"] };
    const guide = "# tasks\n\nAn application made with vard-app. Our own rule.\n";
    const first = writeApp(dir, files);
    // What is new is not put beside a server that does not use it.
    assert.ok(!first.created.includes("src/config.ts"));
    for (const [name, text] of Object.entries(has)) {
      assert.equal(readFileSync(join(dir, `src/${name}.ts`), "utf8"), text);
    }
    assert.equal(tsc(dir), "");
    assert.equal(await answers(dir), '{"ok":true,"service":"tasks"}');
    assert.match(serverNotes(dir).join(), /^src\/main\.ts starts a server of its own/);
    assert.match(vard(dir, "production").out, /FAIL {2}server {5}src\/main\.ts starts a server/);

    // Two of its own files are removed or written by hand, and the rest comes.
    rmSync(join(dir, "src/main.ts"));
    const { created } = writeApp(dir, files);
    assert.deepEqual(
      created.filter((path) => path.startsWith("src/")),
      ["src/main.ts", "src/config.ts"],
    );
    assert.equal(tsc(dir), "");
    assert.deepEqual(serverNotes(dir), []);
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(types));
    writeFileSync(join(dir, "AGENTS.md"), guide);
    const told = vard(dir, "production").out;
    assert.match(told, /note {2}files {6}package\.json lacks the scripts gen, check, approve, /);
    assert.match(told, /tsconfig\.json does not include "migrations"/);
    assert.match(told, /AGENTS\.md is the guide of another vard-app/);
    const wrote = vard(dir, "production", "--files");
    assert.equal(wrote.code, 0, wrote.err);
    const { scripts: added } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    for (const name of ["approve", "release", "migration", "db:try", "db:migrate", "user"]) {
      assert.ok(added[name], name);
    }
    const { include } = JSON.parse(readFileSync(join(dir, "tsconfig.json"), "utf8"));
    assert.deepEqual(include, ["src", "test", "migrations"]);
    // The guide is the app's own, so the new one is beside it.
    assert.equal(readFileSync(join(dir, "AGENTS.md"), "utf8"), guide);
    const renewed = readFileSync(join(dir, "AGENTS.new.md"), "utf8");
    assert.match(renewed, /^# tasks\n/);
    assert.match(renewed, /npm run approve/);
    assert.doesNotMatch(renewed, /small one that runs|Starting from nothing/);
    writeFileSync(join(dir, "AGENTS.md"), renewed);
    rmSync(join(dir, "AGENTS.new.md"));
    assert.deepEqual(guideNotes(dir), []);
    assert.match(
      wrote.out,
      /new: Dockerfile[\s\S]*with the scripts [^\n]*production, db:create, restore/,
    );
    assert.equal(
      JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).scripts.backup,
      "my own",
    );
    assert.match(
      readFileSync(join(dir, ".gitignore"), "utf8"),
      /^\/data\/\r\n\/dist\/\r\n\.env\*\r\n!\.env\.example\r\n\*\.db-\*\r\n\*\.db\.\*\r\nnode_modules\/\r\n\*\.db$/,
    );
    assert.match(vard(dir, "production", "--files").out, /Nothing was written/);
    assert.ok(readdirSync(dir).includes(".dockerignore"));
  } finally {
    remove(dir);
  }
});

/** Starts src/main.ts as it is, on a port that is free, and gives what /health answers. */
async function answers(dir: string): Promise<string> {
  const args = ["--disable-warning=ExperimentalWarning", "src/main.ts"];
  const child = spawn(process.execPath, args, { cwd: dir, env: { ...clean, PORT: "0" } });
  const ended = new Promise((done) => child.on("close", done));
  try {
    const url = await new Promise<string>((done, failed) => {
      let text = "";
      const hear = (data: Buffer) => {
        text += data;
        const found = /http:\/\/localhost:(\d+)/.exec(text);
        if (found) done(`http://127.0.0.1:${found[1]}`);
      };
      child.stdout.on("data", hear);
      child.stderr.on("data", hear);
      void ended.then(() => failed(new Error(text)));
    });
    return await (await fetch(`${url}/health`)).text();
  } finally {
    child.kill();
    await ended;
  }
}

test("events that nobody gets are said, by the server and by vard-app production", async () => {
  const main = a.read("src/main.ts");
  const from = main.indexOf("  onEvent: async (event) => {");
  assert.ok(from > 0);
  const end = main.indexOf("\n  },\n", from) + 6;
  const put = (onEvent: string) =>
    a.write("src/main.ts", main.slice(0, from) + onEvent + main.slice(end));
  try {
    assert.match(vard(a.dir, "production").out, /ok +events +src\/main\.ts gives them to onEvent/);
    put("  // onEvent: async (event, vard) => { ... },\n");
    assert.match(
      vard(a.dir, "production").out,
      /note +events +The service emits Noted[^\n]*has no onEvent\. They are kept/,
    );
    const trial = a.run(["gen/ops.ts", "trial"]);
    assert.equal(trial.code, 0, trial.err);
    assert.equal(a.run(["gen/ops.ts", "create"], a.production).code, 0);
    const server = await a.start();
    const kept = await server.until("events_kept");
    await server.stop();
    assert.equal(kept.level, "warn");
    assert.match(kept.reason, /^Nobody gets the events Noted\b.*has no onEvent/);
    put("  onEvent: async (_event, _vard) => {},\n");
    assert.match(
      vard(a.dir, "production").out,
      /note +events +.*onEvent in src\/main\.ts does nothing/,
    );
  } finally {
    a.write("src/main.ts", main);
  }
  // A new app has no onEvent, and shows in a comment how it is written.
  const made = generate(shelf(), { scaffold: true }).once["src/main.ts"]!;
  assert.match(made, /^ {2}\/\/ onEvent: async \(event, vard\) => \{ \.\.\. \},$/m);
  assert.doesNotMatch(made, /^ {2}onEvent/m);
});

test("a comment about startServer is not a server that uses it", () => {
  assert.equal(usesServer("// startServer({})\nserve({})"), false);
  assert.equal(usesServer("await startServer({})"), true);
});
