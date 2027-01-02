// What an app gets for signing in: src/auth.ts and gen/auth.ts for its service, what gen warns
// about, "npm run user", and apps that were made before there was any of it.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validate } from "vard-format";
import {
  allow,
  command,
  compile,
  defineService,
  entity,
  enumType,
  f,
  port,
  view,
  write,
} from "vard-spec";
import { signInNotes, viteNotes, writeApp } from "../src/cli.ts";
import { generate } from "../src/generate.ts";
import { webScaffold } from "../src/react.ts";
import { highestRole, ROLE_DRAFT, roleSource, roleWarnings } from "../src/sign-in.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const tsc = (dir: string) =>
  spawnSync(
    process.execPath,
    [join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", dir],
    { encoding: "utf8" },
  );

interface Parts {
  roles?: string[];
  values?: string[] | null;
  access?: any;
  clients?: Record<string, any>;
  /** False: nothing of the app is left to write before it starts. */
  ports?: boolean;
}
const WEB = { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } as const;

/** A service where a command writes the role of a user, when the user has one. */
function service(parts: Parts = {}) {
  const { roles = ["member", "admin"], values = roles, access, clients, ports = true } = parts;
  const UserRole = enumType("UserRole", values ?? ["x"]);
  const User: any = entity("User", {
    fields: {
      name: f.string().length(2, 40),
      email: f.email(),
      level: f.int().min(1),
      remote: f.bool(),
      phone: f.string().nullable(),
      ...(values ? { role: f.enum(UserRole) } : {}),
    },
    visibility: { row: allow.authenticated(), open: ["version", "name", "phone"] },
  });
  const Mail = port("Mail", { methods: { send: { input: {}, output: {} } } });
  const doc = compile(
    defineService({
      service: { id: "desk", name: "Front desk", version: "1.0.0" },
      clients: clients ?? { web: WEB },
      roles,
      types: [UserRole],
      entities: [User],
      ports: ports ? [Mail] : [],
      views: [view("user.list", { from: User, fields: ["id", "name"] })],
      commands: [
        command("user.update", {
          access: access ?? allow.role(roles.at(-1)!),
          input: { user_id: f.ref(User), ...(values ? { role: f.enum(UserRole) } : {}) },
          target: { entity: User, by: "user_id" },
          uses_ports: ports ? [Mail] : [],
          writes: [write.update(User, values ? "role" : "name")],
        }),
      ],
    } as any),
  );
  return doc as Record<string, any>;
}

/** An app inside the repository, so that it finds its packages. */
function app(doc: Record<string, any>) {
  const dir = mkdtempSync(join(root, "test/.new-app-"));
  writeApp(dir, generate(doc, { scaffold: true }));
  const env = {
    ...process.env,
    NODE_TEST_CONTEXT: undefined,
    DATABASE: undefined,
    PUBLIC_URL: undefined,
    NODE_ENV: undefined,
  };
  const run = (args: string[], more: Record<string, string> = {}) => {
    const done = spawnSync(process.execPath, args, {
      cwd: dir,
      encoding: "utf8",
      env: { ...env, ...more },
    });
    const clean = (text: string) => text.replaceAll("\r\n", "\n");
    return { code: done.status, out: clean(done.stdout), err: clean(done.stderr) };
  };
  return {
    dir,
    env,
    run,
    user: (...args: string[]) => run(["gen/user.ts", ...args]),
    read: (file: string) => readFileSync(join(dir, file), "utf8"),
    write: (file: string, text: string) => writeFileSync(join(dir, file), text),
    close: () => rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 }),
  };
}

// --- The role -------------------------------------------------------------------------------------

test("the role is found where the service stores it, and is otherwise asked for", () => {
  assert.deepEqual(validate(service()).errors, []);
  assert.deepEqual(roleSource(service()), { from: "field" });
  assert.deepEqual(roleSource(service({ values: ["member"] })), { from: "field" });
  // A value that is no role would be a user who cannot get in.
  assert.equal(roleSource(service({ values: ["member", "boss"] })), null);
  assert.equal(roleSource(service({ values: null })), null);
  assert.deepEqual(roleSource(service({ roles: ["member"], values: null })), {
    from: "only",
    role: "member",
  });
});

test("gen warns about a command that lets more roles than one write a role", () => {
  const said = (access: any) => roleWarnings(service({ access }));
  assert.deepEqual(said(allow.role("admin")), []);
  assert.deepEqual(roleWarnings(service({ values: null, access: allow.authenticated() })), []);
  const warning =
    "member and admin may run user.update, which writes User.role. Someone who may run it can perhaps give a user, or themselves, another role. Limit who may run it, or take role out of what it writes.";
  assert.deepEqual(said(allow.authenticated()), [warning]);
  // "Your own row" is the one where a user gives themselves another role.
  assert.deepEqual(said(allow.any(allow.self(), allow.role("admin"))), [warning]);
  const { warnings, own } = generate(service({ access: allow.self() }), { scaffold: false });
  assert.ok(warnings.includes(warning));
  assert.ok(own.includes(warning));
  const open = { auth: "none", actor_kind: "anonymous", label: "Open" };
  const doc = service({ access: allow.public(), clients: { web: WEB, open } });
  doc.commands["user.update"].clients = ["web", "open"];
  assert.match(
    roleWarnings(doc).join(),
    /^callers who are not signed in, member and admin may run user\.update/,
  );
});

test("the first administrator gets the role that makes the others, and it is never guessed", () => {
  const roles = ["employee", "owner"];
  const printed = (parts: Parts): string => {
    const { gen } = generate(service(parts), { scaffold: true });
    const text = /^const NOBODY = (".*");$/m.exec(gen["gen/server.ts"]!)![1]!;
    return JSON.parse(text).split("Make the first administrator:")[1];
  };
  assert.match(printed({}), / role=admin/);
  // Only one of them may write a role.
  assert.match(printed({ roles }), / role=owner$/);
  assert.doesNotMatch(printed({ roles }), /The role is one of/);
  // Both perhaps may, so a person chooses.
  const access = allow.authenticated();
  assert.equal(highestRole(service({ roles, access })), null);
  const open = printed({ roles, access });
  assert.match(open, / role=\.\.\.$/m);
  assert.match(
    open,
    /The role is one of employee, owner: choose the one that may make the others\./,
  );
  assert.match(printed({ roles: ["employee"] }), / role=employee$/);
});

test("an app that does not say which role a user has does not compile, and its draft lets nobody in", () => {
  const a = app(service({ values: null }));
  try {
    const draft = a.read("src/auth.ts");
    assert.ok(draft.includes(ROLE_DRAFT));
    assert.equal(tsc(a.dir).stdout, "");
    assert.match(signInNotes(a.dir).join(), /^Nobody can sign in: src\/auth\.ts does not say/);
    a.write("src/auth.ts", draft.replace(`  ${ROLE_DRAFT}\n`, ""));
    assert.match(tsc(a.dir).stdout, /src\/auth\.ts\(\d+,\d+\): error .*\n?.*'role' is missing/);
    // Once it is said, there is nothing more to hear about it.
    a.write(
      "src/auth.ts",
      draft.replace(ROLE_DRAFT, 'role: (user) => (user.name ? "admin" : null),'),
    );
    assert.equal(tsc(a.dir).stdout, "");
    assert.deepEqual(signInNotes(a.dir), []);
  } finally {
    a.close();
  }
});

test("only a client for people can be the one that people sign in through", () => {
  const helper = { label: "Helper", auth: "api_key", actor_kind: "agent" };
  const a = app(service({ clients: { helper, web: WEB } }));
  try {
    const draft = a.read("src/auth.ts");
    assert.match(draft, /client: "web"/);
    assert.match(draft, /managers: \["admin"\]/);
    assert.match(draft, /helper: not a person/);
    assert.equal(tsc(a.dir).stdout, "");
    a.write("src/auth.ts", draft.replace('client: "web"', 'client: "helper"'));
    assert.match(tsc(a.dir).stdout, /src\/auth\.ts.*"helper"/);
  } finally {
    a.close();
  }
  // With nobody to sign in, it is a function that reads what the caller sends.
  const robots = app(service({ clients: { helper: { ...helper } } }));
  try {
    assert.match(robots.read("src/auth.ts"), /export const authenticate: Authenticate = /);
    assert.equal(existsSync(join(robots.dir, "test/sign-in.test.ts")), false);
    assert.equal(tsc(robots.dir).stdout, "");
  } finally {
    robots.close();
  }
});

// --- An app from before -----------------------------------------------------------------------------

/** The files that vard-app 0.1.2 wrote once, and that an app then has. */
const OLD_AUTH = `import type { Authenticate } from "../gen/app.ts";
export const NAME: Authenticate = (request) => {
  if (process.env.VARD_DEV_AUTH === "1") {
    const actor = request.headers["vard-dev-actor"];
    if (actor) return JSON.parse(actor);
  }
  return null;
};
`;

test("an app from before goes on as it was: its own sign-in, its rows, and no new file to write", () => {
  const doc = JSON.parse(readFileSync(join(root, "test/fixtures/tasks/vard.json"), "utf8"));
  const a = app(doc);
  try {
    for (const name of ["authenticate", "whoIsCalling"]) {
      a.write("src/auth.ts", OLD_AUTH.replace("NAME", name));
      rmSync(join(a.dir, "test/sign-in.test.ts"), { force: true });
      // Neither gen nor check asks for the test of a sign-in that the app does not have.
      const { created } = writeApp(a.dir, generate(doc, { scaffold: true }));
      assert.deepEqual(created, []);
      const main = a.read("src/main.ts");
      a.write(
        "src/main.ts",
        main.replace(/import \{ \w+( as authenticate)? \} from "\.\/auth\.ts"/, () =>
          name === "authenticate"
            ? 'import { authenticate } from "./auth.ts"'
            : 'import { whoIsCalling as authenticate } from "./auth.ts"',
        ),
      );
      assert.equal(tsc(a.dir).stdout, "");
    }
    mkdirSync(join(a.dir, "data"), { recursive: true });
    copyFileSync(join(root, "test/fixtures/databases/v0.1.2.db"), join(a.dir, "data/tasks.db"));
    a.write(
      "ask.ts",
      `import { createApp, openDatabase } from "./gen/app.ts";
import { whoIsCalling } from "./src/auth.ts";
const app = createApp({ db: openDatabase("data/tasks.db"), authenticate: whoIsCalling, prefix: "/api" });
const [user] = await app.system((tx) => tx.User.find({}, { limit: 1 }));
const ask = async (path: string, headers: Record<string, string> = {}) =>
  (await app.fetch(new Request("http://desk.example.com" + path, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}",
  }))).status;
const actor = { "Vard-Dev-Actor": JSON.stringify({ client: "web", id: user!.id, role: "member" }) };
console.log(await ask("/api/views/project.list", actor), await ask("/api/views/project.list"), await ask("/auth/me"));
`,
    );
    const run = a.run(["--disable-warning=ExperimentalWarning", "ask.ts"], { VARD_DEV_AUTH: "1" });
    assert.match(run.out, /\n200 401 404\n$/, run.err);
    // Without src/auth.ts there is still nothing in gen/ that needs it.
    rmSync(join(a.dir, "src/auth.ts"));
    rmSync(join(a.dir, "src/main.ts"));
    rmSync(join(a.dir, "ask.ts"));
    for (const file of readdirSync(join(a.dir, "test"))) rmSync(join(a.dir, "test", file));
    assert.equal(tsc(a.dir).stdout, "");
  } finally {
    a.close();
  }
});

test("gen says what a vite.config.ts from before lacks, and nothing about a new one", () => {
  const dir = mkdtempSync(join(root, "test/.new-app-"));
  try {
    assert.deepEqual(viteNotes(dir), []);
    mkdirSync(join(dir, "gen/ui/lib"), { recursive: true });
    writeFileSync(join(dir, "gen/ui/lib/ui.css"), "");
    writeFileSync(join(dir, "vite.config.ts"), webScaffold(service())["vite.config.ts"]!);
    assert.deepEqual(viteNotes(dir), []);
    writeFileSync(
      join(dir, "vite.config.ts"),
      'export default { server: { proxy: { "/api": "http://127.0.0.1:3000" } }, build: {} };',
    );
    assert.equal(viteNotes(dir).length, 1);
    // The screens have their colours in any build. The app's own, with a look of its own, do not.
    mkdirSync(join(dir, "web"));
    writeFileSync(
      join(dir, "web/styles.css"),
      ":root { --vui-scheme: light; --vui-primary: light-dark(#112233, #aabbcc); }",
    );
    const [open, colours] = viteNotes(dir);
    assert.match(open!, /Never open Vite to the network as it is/);
    assert.match(colours!, /Add this to "build" in vite\.config\.ts: cssTarget/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a fresh app compiles, passes its tests and starts with users to try with, whatever a User must have", () => {
  /** The users that the first start in development has made. */
  const users = (doc: Record<string, any>) => {
    const a = app(doc);
    try {
      assert.equal(tsc(a.dir).stdout, "");
      const tests = a.run(["--no-warnings", "--test", "test/sign-in.test.ts"]);
      assert.equal(tests.code, 0, tests.out);
      assert.match(tests.out, /pass 2\n/);
      a.write(
        "once.ts",
        'await import("./src/main.ts");\nprocess.emit("message", "stop", null);\n',
      );
      const started = a.run(["--no-warnings", "once.ts"], { VARD_DEV_AUTH: "1", PORT: "0" });
      assert.equal(started.code, 0, started.out + started.err);
      const db = new DatabaseSync(join(a.dir, "data/desk.db"), { readOnly: true });
      try {
        const rows = db.prepare(`SELECT * FROM "User" ORDER BY "id"`).all() as any[];
        return { rows, main: a.read("src/main.ts") };
      } finally {
        db.close();
      }
    } finally {
      a.close();
    }
  };
  const make = (fields: Record<string, any>, more: Parts = {}, indexes: object[] = []) => {
    const doc = service({ ...more, ports: false });
    Object.assign(doc.entities.User.fields, fields);
    if (indexes.length) doc.entities.User.indexes = indexes;
    return doc;
  };
  // A role that only an API key has is not one that a user can get.
  const key = { label: "Key", auth: "api_key", actor_kind: "service" };
  const some = make(
    {},
    {
      roles: ["integration", "member", "admin"],
      values: ["admin", "member"],
      clients: { web: WEB, machine: key },
    },
  );
  assert.deepEqual(
    users(some).rows.map((row) => row.role),
    ["member", "admin"],
  );

  const unique = (type: string, constraints?: object) => ({
    type,
    unique: true,
    ...(constraints ? { constraints } : {}),
  });
  const many = make(
    {
      number: unique("int"),
      low: unique("int", { max: 1 }),
      share: { ...unique("decimal", { min: "0.50", max: "9.00" }), scale: 2 },
      code: unique("string", { pattern: "[A-Z]{3}" }),
      short: unique("string", { max_len: 4 }),
      day: unique("date"),
      time: unique("timestamp"),
      key: unique("uuid"),
      counted: { ...unique("int"), default: 5 },
    },
    { roles: ["member", "lead", "admin"] },
  );
  const made = users(many);
  assert.deepEqual(
    made.rows.map((row) => row.role),
    ["member", "lead", "admin"],
  );
  assert.doesNotMatch(made.main, /could not be made up/);

  // Two is all that a bool can give, and this makes up one: the rest is for the author.
  for (const tight of [
    make({ first: { type: "bool", unique: true } }),
    make({ shift: unique("int", { min: 1, max: 1 }) }),
    make({ first: { type: "bool", default: true } }, {}, [{ fields: ["first"], unique: true }]),
  ]) {
    const { rows, main } = users(tight);
    assert.deepEqual(
      rows.map((row) => row.role),
      ["member"],
    );
    assert.match(main, /And one for admin\. A value that must be unique could not be made up/);
  }
});

// --- npm run user ------------------------------------------------------------------------------------

test("npm run user makes the first administrator, and says what is wrong", async () => {
  const a = app(service());
  const good = [
    "add",
    "Ada@example.com",
    "role=admin",
    "name=Ada Strand",
    "level=3",
    "remote=true",
  ];
  const refused = (args: string[], said: RegExp, code = 1) => {
    const { code: was, out, err } = a.user(...args);
    assert.equal(was, code, out + err);
    assert.match(err, said);
    assert.equal(out, "");
  };
  try {
    refused(
      good,
      /^There is no database at data\/desk\.db\. Start the server once to make it, or set DATABASE to the file it uses\.\n$/,
    );
    assert.equal(existsSync(join(a.dir, "data")), false);
    const start = `import { createApp, openDatabase } from "./gen/app.ts";
import { authenticate } from "./src/auth.ts";
const ports = { Mail: { send: () => ({}) } };
export const app = createApp({ db: openDatabase("data/desk.db"), authenticate, ports, log: () => {} });
`;
    a.write("start.ts", start);
    assert.equal(a.run(["--no-warnings", "start.ts"]).err, "");

    refused(
      ["add", "ada@example.com"],
      /^User needs a value for name and level and remote and role\. Add: name=\.\.\. level=\.\.\. remote=\.\.\. role=\.\.\.\n$/,
    );
    refused([...good, "level=0"], /^level: /);
    refused([...good, "level=three"], /^level must be written as JSON/);
    refused([...good, "role=boss"], /^role: Must be one of: member, admin\./);
    refused([...good, "name=A"], /^name: /);
    refused([...good, "age=3"], /^User has no field age\. It has: name, email/);
    refused([...good, "--role=admin"], /^There are no options here: write role=admin without/, 2);
    refused([...good, "Strand"], /^Strand must be a field of User and its value/, 2);
    refused(["remove", "ada"], /^There is no command remove\./, 2);
    refused(["link"], /^That is not how link is written\./, 2);
    refused(["link", "ada"], /^Nobody signs in as ada\. See "npm run user list"\./);
    assert.match(a.user("list").out, /There are no users\.\n$/, "what was refused left nothing");

    // Through npm, as it is written in the guide.
    const quoted = good.map((arg) => (arg.includes(" ") ? `"${arg}"` : arg)).join(" ");
    const npm = spawnSync(`npm run user ${quoted}`, {
      cwd: a.dir,
      encoding: "utf8",
      env: a.env as NodeJS.ProcessEnv,
      shell: true,
    });
    assert.equal(npm.status, 0, npm.stderr);
    assert.match(
      npm.stdout,
      /Database: data\/desk\.db\s+Added ada@example\.com: Ada Strand, role admin, id [\w-]{36}/,
    );
    const token = /\n {2}http:\/\/localhost:3000\/#\/vard-auth\/([\w-]{43})\s/.exec(
      npm.stdout,
    )?.[1];
    assert.ok(token);
    assert.match(npm.stdout, /PUBLIC_URL is not set, so the link is for this machine/);
    refused(good, /^Another user signs in with this name\.\n$/);

    // The link works in the server, and what the command does holds while the server runs.
    a.write(
      "try.ts",
      `import { spawn, spawnSync } from "node:child_process";
import { app } from "./start.ts";
const host = { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" };
const env = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
const post = (path: string, body: object, cookie = "") =>
  app.fetch(new Request("http://localhost:3000" + path, { method: "POST", headers: { ...host, cookie }, body: JSON.stringify(body) }), env);
const user = (...args: string[]) => spawnSync(process.execPath, ["gen/user.ts", ...args], { encoding: "utf8" });
const said: unknown[] = [];
const chosen = await post("/auth/set-password", { token: process.argv[2], password: "a long password" });
const cookie = chosen.headers.get("set-cookie")!.split(";")[0]!;
said.push(chosen.status, (await post("/views/user.list", {}, cookie)).status);
said.push(user("sign-out", "ada@example.com").status, (await post("/views/user.list", {}, cookie)).status);
const sign = () => post("/auth/sign-in", { login: "ada@example.com", password: "a long password" });
said.push((await sign()).status);
said.push(user("close", "ada@example.com").status, (await sign()).status);
console.log(said.join(" "));
`,
    );
    const tried = a.run(["--no-warnings", "try.ts", token]);
    assert.equal(tried.out, "200 200 0 401 200 0 401\n", tried.err);
    assert.match(a.user("list").out, /\nada@example\.com {2}closed {2}Ada Strand, role admin, id /);

    // Another link, for an app that others use.
    const linked = a.run(["gen/user.ts", "link", "ADA@example.com"], {
      PUBLIC_URL: "https://desk.example.com",
      NODE_ENV: "production",
    });
    assert.match(linked.out, /\n {2}https:\/\/desk\.example\.com\/#\/vard-auth\/[\w-]{43}\n/);
    assert.doesNotMatch(linked.out, /PUBLIC_URL/);
    const unset = a.run(["gen/user.ts", "list"], { NODE_ENV: "production" });
    assert.match(unset.err, /^PUBLIC_URL is not set, and NODE_ENV is production/);

    const none = a.run(["gen/user.ts", "list"], {
      PUBLIC_URL: "https://desk.example.com",
      NODE_ENV: "production",
      DATABASE: join(a.dir, "data/none.db"),
    });
    assert.match(none.err, /^There is no database at .*none\.db\. .*node gen\/ops\.ts create/);
    assert.doesNotMatch(none.err, /Start the server/);

    // A User that is there, without an account.
    a.write(
      "seed.ts",
      `import { app } from "./start.ts";
const bo = await app.system((tx) => tx.User.create({ name: "Bo", email: "bo@example.com", level: 1, remote: false, role: "member" }));
console.log(bo.id);
`,
    );
    const id = a.run(["--no-warnings", "seed.ts"]).out.trim();
    assert.match(a.user("list").out, /\n- {2}no account {2}Bo, role member, id /);
    refused(["invite", "bo"], /^Say which User it is: id=<User id>\./, 2);
    refused(["invite", "bo", "id=x"], /^There is no User with the id x\./);
    assert.match(a.user("invite", "bo", `id=${id}`).out, /Invited bo: Bo, role member/);

    // A new version of the app, and a database that its server has not seen: nothing is changed.
    const more = service();
    more.entities.User.fields.phone2 = { type: "string", nullable: true };
    writeApp(a.dir, generate(more, { scaffold: true }));
    refused(
      ["list"],
      /are not those of this version of the app\. Start the server of this version first/,
    );
  } finally {
    a.close();
  }
});

test("an app that has users already is told to give them accounts, and not to make them again", async () => {
  const doc = service({ ports: false });
  doc.entities.User.fields.email.unique = true;
  const a = app(doc);
  const starts = async () => {
    const child = spawn(process.execPath, ["--no-warnings", "src/main.ts"], {
      cwd: a.dir,
      env: { ...a.env, PORT: "0" } as NodeJS.ProcessEnv,
    });
    const ended = new Promise((done) => child.on("close", done));
    try {
      return await new Promise<string>((done, failed) => {
        let text = "";
        const hear = (data: Buffer) => {
          text += data;
          if (/Nobody can sign in yet.*\n[\s\S]*npm run user/.test(text)) done(text);
        };
        child.stdout.on("data", hear);
        child.stderr.on("data", hear);
        void ended.then(() => failed(new Error(text)));
      });
    } finally {
      child.kill();
      await ended;
    }
  };
  try {
    const none = await starts();
    assert.match(none, /npm run user add you@example\.com/);
    a.write(
      "seed.ts",
      `import { createApp, openDatabase } from "./gen/app.ts";
import { authenticate } from "./src/auth.ts";
const app = createApp({ db: openDatabase("data/desk.db"), authenticate, log: () => {} });
const bo = await app.system((tx) => tx.User.create({ name: "Bo", email: "bo@example.com", level: 1, remote: false, role: "admin" }));
console.log(bo.id);
`,
    );
    const seeded = a.run(["--no-warnings", "seed.ts"]);
    const id = seeded.out.trim();
    assert.match(id, /^[\w-]{36}$/, seeded.err);
    const some = await starts();
    assert.match(some, /npm run user list/);
    assert.match(some, /npm run user invite you@example\.com id=/);
    assert.doesNotMatch(some, /npm run user add/);

    const add = ["add", "bo@example.com", "role=admin", "name=Bo", "level=1", "remote=false"];
    const twice = a.user(...add);
    assert.equal(twice.code, 1);
    assert.equal(
      twice.err,
      `There is a User with this email already, without an account. To give them one: npm run user invite bo@example.com id=${id}\n`,
    );
    // The link is for the port that the server has.
    const invited = a.run(
      ["--no-warnings", "gen/user.ts", "invite", "bo@example.com", `id=${id}`],
      {
        PORT: "3350",
      },
    );
    assert.match(invited.out, /\n {2}http:\/\/localhost:3350\/#\/vard-auth\//);
    assert.match(a.user(...add).err, /who signs in as bo@example\.com\. .*npm run user link bo@/);
  } finally {
    a.close();
  }
});

test("when a service has no role to store, npm run user says who decides it", () => {
  const a = app(service({ values: null }));
  try {
    a.write(
      "start.ts",
      `import { openDatabase, createApp } from "./gen/app.ts";
createApp({ db: openDatabase("data/desk.db"), authenticate: () => null, ports: { Mail: { send: () => ({}) } } });
`,
    );
    assert.equal(a.run(["--no-warnings", "start.ts"]).code, 0);
    const { code, err } = a.user("add", "ada", "name=Ada", "role=admin");
    assert.equal(code, 1);
    assert.match(err, /^User has no field role\. .* role in src\/auth\.ts/);
  } finally {
    a.close();
  }
});
