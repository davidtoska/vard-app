// The server of an app, as it runs for real: a process, asked over HTTP.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { createApp } from "../runtime/app.ts";
import { createLog, describeError, hideSecret, type LogEntry } from "../runtime/log.ts";
import { openServer } from "../runtime/server.ts";
import { uuidv7 } from "../runtime/util.ts";
import { makeApp, type Running, root, SECRET, shelf, type TestApp } from "./server-app.ts";

let a: TestApp;
before(() => {
  a = makeApp();
  const made = a.ops("create");
  assert.equal(made.code, 0, made.err);
});
after(() => a.close());

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Runs with a server, and ends it also when the test fails. */
async function serving(
  env: Record<string, string | undefined>,
  work: (server: Running) => Promise<void>,
) {
  const server = await a.start({ ...a.production, ...env });
  try {
    await work(server);
  } finally {
    await server.stop();
  }
}
const create = (server: Running, text: string, ms?: number, as = "ada") =>
  server.ask("POST", "/api/commands/note.create", {
    body: { text, ...(ms === undefined ? {} : { ms }) },
    as,
    headers: { "idempotency-key": uuidv7() },
  });
const count = (where = "1") => {
  const db = new DatabaseSync(a.database, { readOnly: true });
  try {
    return (db.prepare(`SELECT COUNT(*) AS n FROM "Note" WHERE ${where}`).get() as { n: number }).n;
  } finally {
    db.close();
  }
};

test("an app with its server, its ports and its own addresses compiles", () => {
  const tsc = spawnSync(
    process.execPath,
    [join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", a.dir],
    { encoding: "utf8" },
  );
  assert.equal(tsc.stdout, "");
});

test("the log has each request by name, and nothing of what was sent", () =>
  serving({}, async (server) => {
    const mail = "bob@example.com";
    const made = await create(server, mail);
    assert.equal(made.status, 200);
    const ids = [made.headers.get("x-request-id")];
    const say = async (...args: Parameters<Running["ask"]>) => {
      const reply = await server.ask(...args);
      ids.push(reply.headers.get("x-request-id"));
      return reply;
    };
    const mine = { "x-request-id": "mine" };
    await say("POST", `/api/views/note.list?x=${mail}`, { body: {}, as: "ada", headers: mine });
    await say("GET", `/api/${mail}`);
    await say("GET", `/${mail}/x`);
    await say("POST", `/hooks/${mail}`, { body: { mail } });
    const upload = await say("POST", "/api/files/note.attach/attachment", {
      body: new TextEncoder().encode("hello"),
      as: "ada",
      headers: {
        "content-type": "text/plain",
        "vard-filename": `${mail}.txt`,
      },
    });
    assert.ok(upload.status < 300, upload.text);
    const attached = await say("POST", "/api/commands/note.attach", {
      body: { note_id: made.json.data.note_id, attachment: upload.json.file },
      as: "ada",
      headers: { "idempotency-key": uuidv7() },
    });
    assert.equal(attached.status, 200, attached.text);
    const file = await say("GET", `/api/files/Note/${made.json.data.note_id}/attachment`, {
      as: "ada",
    });
    assert.equal(file.text, "hello");
    await wait(100);
    const requests = server.entries("request");
    assert.deepEqual(
      requests.map((r) => [r.method, r.route, r.status]),
      [
        ["POST", "command note.create", 200],
        ["POST", "view note.list", 200],
        ["GET", "unknown", 404],
        ["GET", "screens", 404],
        ["POST", "/hooks/:name", 200],
        ["POST", "upload note.attach attachment", upload.status],
        ["POST", "command note.attach", 200],
        ["GET", "download Note.attachment", 200],
      ],
    );
    assert.deepEqual(
      requests.map((r) => r.request),
      ids,
    );
    assert.ok(!ids.includes("mine"));
    assert.deepEqual([requests[0]!.client, requests[0]!.role], ["web", "member"]);
    assert.equal(requests[0]!.level, "info");
    assert.ok(!server.text().includes("bob"), server.text());
    assert.ok(!server.text().includes("127.0.0.1"));
    // Health that is well says nothing, or it would be most of the log.
    await server.ask("GET", "/health/ready");
    await wait(50);
    assert.equal(server.entries("request").length, requests.length);
  }));

test("an address of your own is logged as it was written, whatever asks it", () =>
  serving({}, async (server) => {
    const paths = ["/own/ada", "/own/ada?bad=1", "/own/all/x", "/forgotten", "/own", "/bob"];
    for (const path of paths) await server.ask("GET", path);
    await wait(100);
    assert.deepEqual(
      server.entries("request").map((r) => [r.route, r.status]),
      [
        ["/own/:name", 200],
        ["/own/:name", 500],
        ["/own/all/*", 200],
        ["/forgotten", 200],
        ["screens", 404],
        ["screens", 404],
      ],
    );
    assert.equal((await server.until("internal_error")).operation, "/own/:name");
  }));

test("an error is logged in full without a secret, and answered without anything of it", () =>
  serving({}, async (server) => {
    const reply = await create(server, "broken");
    assert.equal(reply.status, 500);
    assert.deepEqual(
      [reply.json.code, Object.hasOwn(reply.json, "stack")],
      ["InternalError", false],
    );
    assert.doesNotMatch(reply.text, /key|create\.ts/);
    const entry = await server.until("internal_error");
    assert.equal(entry.request, reply.headers.get("x-request-id"));
    assert.equal(entry.error.message, "It failed with the key [MAIL_KEY]");
    assert.match(entry.error.stack, /create\.ts/);
    assert.equal(entry.error.cause.message, "the cause of it");
    assert.ok(!server.text().includes(SECRET));
    const own = await server.ask("GET", "/hooks/broken");
    assert.deepEqual([own.status, own.json.code], [500, "InternalError"]);
    assert.equal((await server.until("internal_error", 2)).error.message, "the hook is broken");
    assert.equal((await server.until("request")).level, "error");
  }));

test("a secret that is a part of another, or runs into it, leaves nothing of either in the log", () => {
  const [short, long] = ["AAAAbbbbCCCCdddd", "AAAAbbbbCCCCddddTAILSECRET"];
  hideSecret("SHORT_KEY", short);
  hideSecret("LONG_KEY", long);
  hideSecret("INNER_KEY", "CCCCdddd");
  hideSecret("NEXT_KEY", "SECRET-and-more");
  const said = (text: string) => describeError(text).message;
  assert.equal(said(`keys ${short}, ${long}.`), "keys [SHORT_KEY], [LONG_KEY].");
  assert.equal(said(`${short}${short}`), "[SHORT_KEY][SHORT_KEY]");
  assert.equal(said(`<${long}-and-more>`), "<[LONG_KEY][NEXT_KEY]>");
  assert.equal(said("nothing here"), "nothing here");
});

test("a secret of several lines, or with a backslash in it, is taken out of an object too", () => {
  const key = `-----BEGIN KEY-----\r\n${"MIIBVgIBADANBgkq".repeat(6)}\n  ${"hkiG9w0BAQEFAASC".repeat(6)}\n-----END KEY-----`;
  const odd = `a\\b'c"d\\\\e\u001bf\\`;
  hideSecret("PEM", key);
  hideSecret("ODD", odd);
  const inner = new Error(`inner ${key}`);
  const given: unknown[] = [
    { key },
    { config: { headers: { auth: odd } } },
    [`Bearer ${key}`, `it's ${odd} "twice" \`${odd}`],
    { body: JSON.stringify({ key, odd }) },
    { inner },
    new Map([[key, { a: { b: odd } }]]),
    { text: `${"x".repeat(9990)}${key}` },
    `${key} and ${odd}`,
  ];
  const lines: string[] = [];
  const { write } = process.stdout;
  process.stdout.write = ((line: string) => lines.push(line) > 0) as typeof write;
  try {
    for (const thrown of given) {
      for (const error of [thrown, new Error("sign failed", { cause: thrown })]) {
        for (const format of ["json", "lines"] as const) {
          createLog(format)({ level: "error", event: "internal_error", error });
        }
      }
    }
  } finally {
    process.stdout.write = write;
  }
  assert.equal(lines.length, given.length * 4);
  for (const line of lines) {
    assert.match(line, /\[(PEM|ODD)\]/);
    assert.doesNotMatch(line, /MIIB|hkiG|BEGIN|END KEY|b\\*'c|d\\+e/);
  }
  // What is around it is still there, and so is a text that only looks a little like it.
  assert.equal(
    describeError({ key, other: "a\\b" }).message,
    "{\n  key: '[PEM]',\n  other: 'a\\\\b'\n}",
  );
});

test("two requests at once keep their own id and role", () =>
  serving({}, async (server) => {
    const [one, two] = await Promise.all([
      create(server, "first", 200, "ada/member"),
      create(server, "broken", 50, "ada/admin"),
    ]);
    await server.until("request", 2);
    const by = (reply: { headers: Headers }) =>
      server.entries("request").find((r) => r.request === reply.headers.get("x-request-id"))!;
    assert.deepEqual([by(one!).role, by(two!).role], ["member", "admin"]);
    assert.equal(server.entries("internal_error")[0]!.request, two!.headers.get("x-request-id"));
  }));

test("an id, a role or a value is in a message in development, and never in production", async () => {
  const say = async (env: Record<string, string | undefined>) => {
    let said = "";
    await serving(env, async (server) => {
      assert.equal((await create(server, "x", undefined, "nobody-i-know")).status, 401);
      assert.equal((await create(server, "x", undefined, "ada/chief-of-all")).status, 401);
      said = server.text();
    });
    return said;
  };
  const real = await say({});
  assert.match(real, /unknown_caller/);
  assert.doesNotMatch(real, /nobody-i-know|chief-of-all/);
  assert.match(real, /a text of 13 characters/);
  const local = { ...a.production, NODE_ENV: undefined, PUBLIC_URL: undefined };
  assert.match(await say(local), /nobody-i-know[\s\S]*chief-of-all/);
});

test("everything that is wrong with the configuration is said at once, and no secret", () => {
  const start = (env: Record<string, string | undefined>, ...args: string[]) =>
    a.run(["src/main.ts", ...args], { ...a.production, ...env });
  const many = start({
    DATABASE: undefined,
    PUBLIC_URL: "http://a.example.com",
    MAIL_KEY: "short-one",
  });
  assert.equal(many.code, 78);
  assert.match(many.err, /^The server did not start\. 3 things in the configuration are wrong:\n/);
  for (const part of [/DATABASE is not set/, /https/, /MAIL_KEY is too short/]) {
    assert.match(many.err, part);
  }
  assert.doesNotMatch(many.err + many.out, /short-one|\n\s+at /);
  const refused = (env: Record<string, string | undefined>, pattern: RegExp) => {
    const { code, err } = start(env);
    assert.equal(code, 78, err);
    assert.match(err, pattern);
  };
  refused(
    { MAIL_KEY: undefined },
    /MAIL_KEY is not set: the key of the mail service\. Set it, or MAIL_KEY_FILE/,
  );
  writeFileSync(a.path("run/key"), `${SECRET}\n`);
  refused({ MAIL_KEY_FILE: a.path("run/key") }, /MAIL_KEY and MAIL_KEY_FILE are both set/);
  assert.equal(start({ MAIL_KEY: undefined, MAIL_KEY_FILE: a.path("run/key") }, "--check").code, 0);
  refused({ BACKUP_DIR: undefined }, /BACKUP_DIR is not set/);
  refused({ BACKUP_DIR: a.path("nowhere") }, /there is no such folder/);
  refused({ PAUSE: "soon" }, /PAUSE is "soon"\. It must be a whole number/);
  refused({ VARD_DEV_AUTH: "1" }, /VARD_DEV_AUTH=1 lets every request say itself who it is from/);
  refused({ PORT: "http" }, /PORT is "http"/);
  refused({ NODE_ENV: undefined, HOST: "0.0.0.0" }, /Only a production server may be reached/);
  refused({ NODE_ENV: "prod" }, /NODE_ENV is "prod"/);
});

test("an app with a server of its own cannot turn off who is calling in production", () => {
  const db = new DatabaseSync(":memory:");
  const doc = shelf();
  const options = { doc, db, handlers: {}, ports: { Outside: { wait: () => ({}) } } } as any;
  const before = { ...process.env };
  try {
    process.env.NODE_ENV = "production";
    assert.throws(() => createApp({ ...options, conformance: true }), /opens the whole database/);
    process.env.VARD_DEV_AUTH = "1";
    assert.throws(
      () => createApp({ ...options, authenticate: () => null }),
      /Remove VARD_DEV_AUTH/,
    );
  } finally {
    process.env = before;
    db.close();
  }
});

test("what a handler was given does nothing when its command has ended, however it ended", async () => {
  const db = new DatabaseSync(":memory:");
  const given: any[] = [];
  let calls = 0;
  const app = createApp({
    doc: shelf(),
    db,
    ports: { Outside: { wait: () => ({ name: `${++calls}` }) } },
    handlers: {
      "note.create": (ctx: any) => {
        given.push(ctx);
        if (ctx.input.text === "no") throw new Error("no");
        ctx.emit("Noted", { note_id: uuidv7() });
        return { note_id: ctx.tx.Note.create({ text: ctx.input.text }).id };
      },
    } as any,
    authenticate: () => ({ client: "web", id: user.id, role: "member" }),
    log: () => {},
  });
  const user = (await app.system((tx) => tx.User!.create!({ name: "a", email: "a@b.no" }))) as any;
  for (const text of ["yes", "no"]) {
    const body = Buffer.from(JSON.stringify({ text }));
    const headers = { "content-type": "application/json", "idempotency-key": uuidv7() };
    const { status } = await app.call({
      method: "POST",
      path: "/commands/note.create",
      headers,
      body,
    });
    assert.equal(status, text === "yes" ? 200 : 500);
  }
  for (const ctx of given) {
    for (const [what, work] of [
      ["tx.Note.find", () => ctx.tx.Note.find({})],
      ["tx.Note.create", () => ctx.tx.Note.create({ text: "x" })],
      ["emit", () => ctx.emit("Noted", { note_id: uuidv7() })],
      ["ports.Outside.wait", () => ctx.ports.Outside.wait({ ms: 1 })],
    ] as const) {
      assert.throws(work, {
        message: new RegExp(`^note\\.create has ended, so ${what} did nothing\\.`),
      });
    }
  }
  assert.equal(calls, 0);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM "Note"`).get()!.n, 1);
  db.close();
});

test("outside production the server answers only its own machine", async () => {
  const local = { ...a.production, NODE_ENV: undefined, PUBLIC_URL: undefined };
  await serving(local, async (server) => {
    const { hostname, port } = new URL(server.url);
    const status = (headers: Record<string, string>) =>
      new Promise<number>((done, failed) => {
        httpRequest({ hostname, port, path: "/health", headers }, (reply) => {
          reply.resume();
          done(reply.statusCode!);
        })
          .on("error", failed)
          .end();
      });
    assert.equal(await status({}), 200);
    assert.equal(await status({ Host: `localhost:${port}` }), 200);
    // Another name that leads here is another site, with its own scripts.
    assert.equal(await status({ Host: "evil.example.com" }), 403);
    assert.equal(await status({ "X-Forwarded-For": "192.0.2.1" }), 403);
    assert.equal(await status({ "X-Forwarded-For": "192.0.2.1, 127.0.0.1" }), 403);
    assert.equal(await status({ Forwarded: "for=192.0.2.1" }), 403);
    // Vite in development is on this machine, and says so.
    assert.equal(await status({ "X-Forwarded-For": "127.0.0.1" }), 200);
  });
});

/** Sends a text as it is, where fetch would resolve the address first, and gives the answer. */
const raw = (server: Running, text: string) =>
  new Promise<string>((done, failed) => {
    const { port, hostname } = new URL(server.url);
    let answer = "";
    const socket = connect(Number(port), hostname, () => socket.write(text));
    socket.on("data", (data) => {
      answer += data.toString();
    });
    socket.on("error", failed);
    socket.on("close", () => done(answer));
  });

test("who is calling is what our own proxies say, and nothing a caller says", async () => {
  const from = async (server: Running, passed?: string) => {
    const headers: Record<string, string> = passed ? { "x-forwarded-for": passed } : {};
    return (await server.ask("POST", "/hooks/x", { body: {}, headers })).json.address;
  };
  await serving({}, async (server) => {
    assert.equal(await from(server, "192.0.2.1"), "127.0.0.1");
    assert.equal(await from(server, "192.0.2.2"), "127.0.0.1");
    assert.equal(server.entries("proxy_not_counted").length, 1);
  });
  await serving({ TRUST_PROXY: "1" }, async (server) => {
    // What watches the server asks it directly, and must not use up the only warning.
    for (const path of ["/health", "/health/live", "/health/ready"]) await server.ask("GET", path);
    assert.equal(server.entries("proxy_not_counted").length, 0);
    assert.equal(await from(server, "192.0.2.1, 192.0.2.9"), "192.0.2.9");
    assert.equal(await from(server, "192.0.2.1:4711"), "192.0.2.1");
    assert.equal(await from(server), undefined);
    assert.equal(server.entries("proxy_not_counted").length, 1);
  });
  await serving({ TRUST_PROXY: "1" }, async (server) => {
    // An address that only begins as health is answered by what it leads to, and is counted there.
    const body = "{}";
    for (const path of [
      "/health/../hooks/x",
      "/health/live/../../hooks/x",
      "/health/./../hooks/x",
      `${server.url}/health/../hooks/x`,
    ]) {
      const answer = await raw(
        server,
        `POST ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Forwarded-For: 192.0.2.9\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`,
      );
      assert.match(answer, /^HTTP\/1\.1 200 [\s\S]*"address":"192\.0\.2\.9"/, path);
    }
    const own = await raw(
      server,
      "GET /health/../own/a HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
    );
    assert.match(own, /^HTTP\/1\.1 200 /);
    await wait(100);
    // It is in the log as every other request, and gives the warning as they do.
    assert.equal(server.entries("request").filter((e) => e.route === "/own/:name").length, 1);
    assert.equal(server.entries("proxy_not_counted").length, 1);
  });
  await serving({ TRUST_PROXY: "2" }, async (server) => {
    assert.equal(await from(server, "6.6.6.6, 192.0.2.1, 192.0.2.9"), "192.0.2.1");
  });
});

test("a database that is missing or empty is not made by a production server", () => {
  const start = (DATABASE: string) => a.run(["src/main.ts"], { ...a.production, DATABASE });
  const missing = a.path("run/missing.db");
  const { code, err } = start(missing);
  assert.equal(code, 78);
  assert.match(err, /There is no database at .*missing\.db\. .*run: node gen\/ops\.ts create/);
  assert.equal(existsSync(missing), false);
  writeFileSync(missing, "");
  assert.equal(start(missing).code, 78);
  assert.equal(readFileSync(missing, "utf8"), "");
  // It needs nothing but to know where.
  const only = { NODE_ENV: "production", DATABASE: missing };
  assert.equal(a.run(["gen/ops.ts", "create"], only).code, 0);
  const again = a.run(["gen/ops.ts", "create"], only);
  assert.equal(again.code, 1);
  assert.match(again.err, /There is already a database at .*Nothing was changed\./);
  const nowhere = { ...only, DATABASE: a.path("nowhere/x.db") };
  assert.match(a.run(["gen/ops.ts", "create"], nowhere).err, /Is its disk mounted\?/);
  assert.match(start(a.path("nowhere/x.db")).err, /There is no database/);
});

test("--check writes nothing, and says when the database is of another version", () => {
  const before = readFileSync(a.database);
  const check = (env = {}) => a.run(["src/main.ts", "--check"], { ...a.production, ...env });
  const fits = check();
  assert.equal(fits.code, 0, fits.err);
  assert.match(fits.out, /fits this version/);
  assert.equal(check({ PORT: "x" }).code, 78);
  const doc = a.read("gen/vard.json");
  const other = JSON.parse(doc);
  other.entities.Note.fields.extra = { type: "string", nullable: true };
  a.write("gen/vard.json", JSON.stringify(other));
  try {
    const waits = check();
    assert.equal(waits.code, 0, waits.err);
    assert.match(waits.out, /is not of this version\..*node gen\/migrate\.ts --status/);
  } finally {
    a.write("gen/vard.json", doc);
  }
  assert.ok(readFileSync(a.database).equals(before));
});

test("a handler that never ends is stopped, and the next one runs", () =>
  serving({ TEST_COMMAND_TIMEOUT: "300" }, async (server) => {
    const before = count();
    const [slow, next] = await Promise.all([
      create(server, "hangs", 60_000),
      create(server, "next"),
    ]);
    assert.deepEqual([slow!.status, slow!.json.code, next!.status], [500, "InternalError", 200]);
    assert.match(
      (await server.until("command_timeout")).error.message,
      /^note\.create did not finish within 300 ms\. It was waiting for the port Outside\.wait\./,
    );
    assert.equal(count(), before + 1);
    assert.equal(count(`"text" = 'hangs'`), 0);
  }));

test("a handler that goes on after its command writes nothing", () =>
  serving({}, async (server) => {
    assert.equal((await create(server, "late", 100)).status, 200);
    // Another command has its transaction open when the first one comes back.
    assert.equal((await create(server, "meanwhile", 250)).status, 200);
    const entry = await server.until("uncaught");
    assert.match(
      entry.error.message,
      /^note\.create has ended, so tx\.Note\.create did nothing\. Await everything that is started/,
    );
    assert.equal(count(`"text" = 'ghost'`), 0);
    // It is said, and does not stop the server for the others.
    assert.equal((await server.ask("GET", "/forgotten")).status, 200);
    await wait(50);
    assert.equal((await server.ask("GET", "/health/ready")).status, 200);
    assert.equal(server.entries("uncaught").length, 2);
  }));

test("an error that nothing catches stops the server in order, with exit code 1", async () => {
  const server = await a.start();
  assert.equal((await create(server, "crash")).status, 200);
  assert.equal(await server.ended, 1);
  assert.equal(server.entries("uncaught")[0]!.error.message, "nobody takes this");
  assert.equal(server.entries("stopped").length, 1);
});

test("a body is limited, and a file is read only from one who may send it", () =>
  serving({}, async (server) => {
    const large = "x".repeat(1_048_577);
    // The answer arrives although the caller is still sending, and the next request goes well.
    for (let i = 0; i < 20; i++) {
      assert.equal((await server.ask("POST", "/hooks/x", { body: large })).status, 413);
    }
    const file = await server.ask("POST", "/api/files/note.attach/attachment", {
      body: new Uint8Array(20_000_000),
      headers: { "content-type": "text/plain", "vard-filename": "a.txt" },
    });
    assert.equal(file.status, 401);
    assert.equal((await server.ask("POST", "/hooks/x", { body: large.slice(1) })).status, 200);
    const view = await server.ask("POST", "/api/views/note.list", {
      body: `{"x":"${large}"}`,
      as: "ada",
      headers: { "content-type": "application/json" },
    });
    assert.equal(view.status, 413);

    const { hostname, port } = new URL(server.url);
    /** Says that a file comes, and sends only its beginning. */
    const begin = (as?: string) => {
      const socket = connect(Number(port), hostname);
      let text = "";
      socket.on("data", (data) => {
        text += data;
      });
      socket.on("error", () => {});
      socket.write(
        `POST /api/files/note.attach/attachment HTTP/1.1\r\nHost: x\r\nContent-Type: text/plain\r\nVard-Filename: a.txt\r\nContent-Length: 1000\r\n${as ? `Authorization: Bearer ${as}\r\n` : ""}\r\nhello`,
      );
      return {
        socket,
        status: async () => {
          for (let i = 0; i < 200 && !text; i++) await wait(20);
          return Number(text.split(" ")[1]);
        },
      };
    };
    // The answer comes before the file, which never does.
    const refused = [begin(), begin("nobody"), begin("ada/admin")];
    assert.deepEqual(await Promise.all(refused.map((one) => one.status())), [401, 401, 403]);
    const held = Array.from({ length: 10 }, () => begin("ada"));
    await wait(300);
    const eleventh = begin("ada");
    assert.equal(await eleventh.status(), 503);
    for (const { socket } of [...refused, ...held, eleventh]) socket.destroy();
    await wait(200);
    // A caller who leaves is no error of the server.
    assert.equal(server.entries("internal_error").length, 0);
    const ok = begin("ada");
    ok.socket.write("x".repeat(995));
    assert.ok((await ok.status()) < 300);
    ok.socket.destroy();
  }));

test("more than 200 requests at once are turned away, and health is still answered", () =>
  serving({}, async (server) => {
    const many = Array.from({ length: 200 }, () => create(server, "busy", 5));
    await wait(600);
    const replies = await Promise.all([
      server.ask("POST", "/hooks/x", { body: {} }),
      server.ask("GET", "/health/ready"),
    ]);
    const all = await Promise.all(many);
    const turned = [replies[0]!, ...all].filter((r) => r.status === 503);
    assert.equal(replies[1]!.status, 200);
    for (const reply of turned) {
      assert.equal(reply.json.code, "Overloaded");
      assert.equal(reply.headers.get("retry-after"), "1");
    }
    assert.ok(all.filter((r) => r.status === 200).length >= 190);
  }));

test("every kind of answer has the headers that protect it", async () => {
  a.write("dist/web/index.html", '<!doctype html><script src="/assets/app-AbCd1234.js"></script>');
  a.write("dist/web/assets/app-AbCd1234.js", "1");
  a.write("dist/web/plain.js", "1");
  await serving({}, async (server) => {
    const get = (path: string) => server.ask("GET", path);
    for (const path of [
      "/",
      "/notes/1",
      "/assets/app-AbCd1234.js",
      "/a.js",
      "/health",
      "/health/x",
      "/api/x",
      "/hooks/broken",
      "/forgotten",
    ]) {
      const { headers } = await get(path);
      for (const [name, value] of [
        ["x-content-type-options", "nosniff"],
        ["referrer-policy", "same-origin"],
        ["x-frame-options", "DENY"],
        ["cross-origin-opener-policy", "same-origin"],
        ["cross-origin-resource-policy", "same-origin"],
        ["strict-transport-security", "max-age=31536000"],
      ] as const) {
        assert.equal(headers.get(name), value, `${name} of ${path}`);
      }
      const policy = headers.get("content-security-policy")!;
      assert.match(
        policy,
        /^\/(api|health)/.test(path) ? /^default-src 'none'/ : /script-src 'self';/,
      );
      assert.doesNotMatch(policy, /unsafe/);
    }
    const cached = async (path: string) => (await get(path)).headers.get("cache-control");
    assert.equal(await cached("/assets/app-AbCd1234.js"), "public, max-age=31536000, immutable");
    assert.equal(await cached("/"), "no-cache");
    assert.equal(await cached("/plain.js"), "no-cache");
    // The address of a screen gets the page. What watches the server must never get one.
    assert.match((await get("/notes/1")).text, /^<!doctype html>/);
    for (const path of ["/health/other", "/dev/users", "/a.js", "/..%2f..%2fpackage.json"]) {
      assert.equal((await get(path)).status, 404, path);
    }
    assert.deepEqual((await get("/health/live")).json, { ok: true });
    assert.deepEqual((await get("/health")).json, { ok: true, service: "shelf" });
  });
  await serving({ PUBLIC_URL: "http://localhost:3000" }, async (server) => {
    const { headers } = await server.ask("GET", "/");
    assert.equal(headers.get("strict-transport-security"), null);
  });
});

test("an address of your own that the server answers itself is refused at the start", () => {
  const main = a.read("src/main.ts");
  a.write("src/main.ts", main.replace('"/forgotten"', '"/api/mine"'));
  try {
    const { code, err } = a.run(["src/main.ts"], a.production);
    assert.equal(code, 78);
    assert.match(err, /has the address \/api\/mine, which is never asked/);
  } finally {
    a.write("src/main.ts", main);
  }
});

test("a stop finishes what runs, lets nobody new in, and waits for the rest", async () => {
  const out = a.path("run/out.txt");
  const server = await a.start({ ...a.production, TEST_OUT: out, PAUSE: "200" });
  // A connection that is kept must not hold the server.
  await server.ask("GET", "/health");
  const before = count();
  const slow = create(server, "slow", 700);
  await wait(200);
  const began = performance.now();
  const stopped = server.stop();
  await wait(200);
  await assert.rejects(server.ask("GET", "/health/ready"));
  const reply = await slow;
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("connection"), "keep-alive");
  assert.equal(await stopped, 0);
  assert.ok(performance.now() - began < 5000);
  const text = readFileSync(out, "utf8");
  assert.match(text, /^background started\n[\s\S]*background stopped\n$/);
  assert.deepEqual(
    server
      .entries()
      .slice(-1)
      .map((e) => e.event),
    ["stopped"],
  );
  // The last connection wrote everything in the one file.
  assert.equal(existsSync(`${a.database}-wal`), false);
  assert.equal(count(), before + 1);
  // What was not sent is sent at the next start, without a command that asks for it.
  const seqs = () =>
    [...readFileSync(out, "utf8").matchAll(/Noted (\d+)/g)].map((m) => Number(m[1]));
  const sent = seqs().length;
  const next = await a.start({ ...a.production, TEST_OUT: out });
  await wait(300);
  await next.stop();
  assert.ok(seqs().length > sent);
  assert.equal(new Set(seqs()).size, seqs().length);
});

test("a signal stops the server in the same way", {
  skip: process.platform === "win32",
}, async () => {
  const server = await a.start();
  server.process.kill("SIGTERM");
  assert.equal(await server.ended, 0);
  assert.equal(server.entries("stopping")[0]!.reason, "SIGTERM");
});

test("a server whose file is moved away is not ready", { skip: process.platform === "win32" }, () =>
  serving({}, async (server) => {
    renameSync(a.database, `${a.database}.away`);
    try {
      assert.equal((await server.ask("GET", "/health/ready")).status, 503);
      assert.equal((await server.ask("GET", "/health/live")).status, 200);
      assert.equal(server.entries("not_ready").length, 1);
    } finally {
      renameSync(`${a.database}.away`, a.database);
    }
    assert.equal((await server.ask("GET", "/health/ready")).status, 200);
  }),
);

// --- With less patience, in this process ----------------------------------------------------------

async function small(
  limits: Record<string, number>,
  work: (given: {
    url: URL;
    log: LogEntry[];
    server: Awaited<ReturnType<typeof openServer>>;
    db: DatabaseSync;
    app: ReturnType<typeof createApp>;
  }) => Promise<void>,
  listener?: (req: IncomingMessage, res: ServerResponse) => void,
) {
  const db = new DatabaseSync(a.path("run/small.db"));
  const log: LogEntry[] = [];
  const app = createApp({
    doc: shelf(),
    db,
    handlers: {},
    ports: { Outside: { wait: () => ({}) } },
    authenticate: () => null,
    log: (entry) => void log.push(entry),
  });
  const server = await openServer({
    app,
    settings: {
      mode: "production",
      database: a.path("run/small.db"),
      publicUrl: "https://shelf.example.com",
      backupDir: null,
      port: 0,
      host: "127.0.0.1",
      proxies: 0,
    },
    log: (entry) => void log.push(entry),
    listener: (req, res) => {
      if (listener) listener(req, res);
      else if (req.url !== "/never") app.handle(req, res);
    },
    ops: null,
    limits,
  });
  try {
    await work({
      url: new URL(server.url.replace("localhost", "127.0.0.1")),
      log,
      server,
      db,
      app,
    });
  } finally {
    await server.stop();
  }
}
/** Sends something, and gives how long it took until the server closed the connection. */
const closedAfter = (url: URL, text: string) =>
  new Promise<number>((done) => {
    const began = performance.now();
    const socket = connect(Number(url.port), url.hostname, () => socket.write(text));
    socket.on("error", () => {});
    socket.resume();
    socket.on("close", () => done(performance.now() - began));
  });

test("a server that another process keeps from storing anything is not ready", () =>
  small({ locked: 100 }, async ({ server, log, app }) => {
    const other = new DatabaseSync(a.path("run/small.db"));
    try {
      other.exec("BEGIN IMMEDIATE");
      // A lock that is in nobody's way is not known.
      assert.equal(server.ready(), true);
      await assert.rejects(app.runtime.transaction("write", () => {}, 0));
      assert.equal(server.ready(), true);
      await wait(120);
      assert.equal(server.ready(), false);
      assert.equal(server.ready(), false);
      const said = log.filter((entry) => entry.event === "not_ready");
      assert.equal(said.length, 1);
      assert.match(String(said[0]!.reason), /^Nothing can be stored: another process has the lock/);
      other.exec("COMMIT");
      assert.equal(server.ready(), true);
    } finally {
      other.close();
    }
  }));

test("a request that arrives too slowly is cut off", () =>
  small({ headers: 300, body: 300 }, async ({ url, log }) => {
    assert.ok((await closedAfter(url, "POST /views/note.list HTTP/1.1\r\nHost: x\r\n")) < 3000);
    const body = "POST /views/note.list HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\n{";
    assert.ok((await closedAfter(url, body)) < 3000);
    await wait(50);
    const entry = log.find((e) => e.event === "request");
    assert.deepEqual([entry?.details?.status, entry?.details?.code], [499, "BodyTimeout"]);
  }));

test("a stop that has waited long enough ends all the same, and says so", () =>
  small({ stop: 300 }, async ({ url, log, server, db }) => {
    const left = closedAfter(url, "GET /never HTTP/1.1\r\nHost: x\r\n\r\n");
    await wait(100);
    assert.equal(server.ready(), true);
    const stopped = server.stop("a test");
    assert.equal(server.ready(), false);
    assert.equal(await stopped, false);
    assert.equal(db.isOpen, false);
    await left;
    assert.ok(log.some((e) => e.event === "stop_forced" && e.details?.requests === 1));
  }));

test("a body that has only begun does not hold a stop, and what runs is finished", () =>
  small(
    { stop: 20_000, stopBody: 300 },
    async ({ url, log, server }) => {
      const begun = closedAfter(url, "POST /x HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{");
      const slow = fetch(new URL("/slow", url));
      await wait(100);
      const began = performance.now();
      const stopped = server.stop("a test");
      assert.equal(await (await slow).text(), "done");
      assert.equal(await stopped, true);
      assert.ok(performance.now() - began < 10_000);
      await begun;
      assert.equal(log.filter((e) => e.event === "stop_forced").length, 0);
      const codes = log.filter((e) => e.event === "request").map((e) => e.details?.code);
      assert.deepEqual(codes, ["BodyTimeout", undefined]);
    },
    (req, res) => {
      if (req.url === "/slow") setTimeout(() => res.end("done"), 1000);
      else req.on("error", () => {}).resume();
    },
  ));

test("a connection without a whole request does not hold a stop, and what runs is finished", () =>
  small(
    { stop: 8000, stopBody: 300 },
    async ({ url, log, server }) => {
      const open = [
        "",
        "GET / HT",
        "GET /quick HTTP/1.1\r\nHost: x\r\n\r\nGET /quick HTTP/1.1\r\nHo",
      ].map((text) => closedAfter(url, text));
      const slow = fetch(new URL("/slow", url));
      await wait(200);
      const began = performance.now();
      const stopped = server.stop("a test");
      assert.equal(await (await slow).text(), "done");
      assert.equal(await stopped, true);
      assert.ok(performance.now() - began < 4000);
      for (const ms of await Promise.all(open)) assert.ok(ms < 1000, `closed after ${ms}`);
      assert.equal(log.filter((e) => e.event === "stop_forced").length, 0);
    },
    (req, res) => {
      if (req.url === "/slow") setTimeout(() => res.end("done"), 1500);
      else res.end("quick");
    },
  ));

let asked = 0;
const LARGE = Buffer.alloc(40_000_000, "x");

test("an answer that nobody takes does not hold a stop, and what is taken slowly is finished", () =>
  small(
    { stop: 15_000, stopAnswer: 1000 },
    async ({ url, log, server }) => {
      const ask = (path: string, count = 1) => {
        const socket = connect(Number(url.port), url.hostname, () =>
          socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\n\r\n`.repeat(count)),
        );
        socket.on("error", () => {});
        return socket;
      };
      // One that wants one answer, and one that has asked for more of them.
      const deaf = [ask("/large").pause(), ask("/large", 11).pause()];
      // One whose answer is made first when the stop has begun.
      const later = ask("/later").pause();
      const reader = ask("/large");
      let size = 0;
      let taken = 0;
      reader.on("data", (data) => {
        size += data.length;
        taken += data.length;
        if (taken < 2_000_000) return;
        taken = 0;
        reader.pause();
        setTimeout(() => reader.resume(), 150);
      });
      const read = new Promise((done) => reader.on("close", done));
      await wait(300);
      const began = performance.now();
      try {
        assert.equal(await server.stop("a test"), true);
      } finally {
        for (const socket of [...deaf, later]) socket.destroy();
      }
      assert.ok(performance.now() - began < 10_000);
      await read;
      assert.ok(size > LARGE.length, `it got ${size}`);
      assert.equal(log.filter((e) => e.event === "stop_forced").length, 0);
      const codes = log.filter((e) => e.event === "request").map((e) => e.details?.code);
      assert.equal(codes.filter((code) => code === "AnswerTimeout").length, 3, codes.join());
      assert.equal(codes.filter((code) => code === undefined).length, 1, codes.join());
    },
    (req, res) => {
      if (req.url === "/later") setTimeout(() => res.end(LARGE), 1000);
      else res.end(LARGE);
    },
  ));

test("the last request that a stop cuts off is logged before the stop is done", () =>
  small(
    { stop: 8000, stopAnswer: 500 },
    async ({ url, log, server }) => {
      const deaf = connect(Number(url.port), url.hostname, () =>
        deaf.write("GET / HTTP/1.1\r\nHost: x\r\n\r\n"),
      ).pause();
      deaf.on("error", () => {});
      await wait(200);
      try {
        assert.equal(await server.stop("a test"), true);
      } finally {
        deaf.destroy();
      }
      // The process ends now, and a line that came later could be lost.
      assert.deepEqual(
        log.map((e) => [e.event, e.details?.code]),
        [
          ["stopping", undefined],
          ["request", "AnswerTimeout"],
          ["stopped", undefined],
        ],
      );
    },
    (_, res) => void res.end(LARGE),
  ));

test("an answer that nobody takes is cut off, and one that is taken slowly is not", () =>
  small(
    { answer: 1000 },
    async ({ url, log }) => {
      const ask = (take: (socket: Socket) => void) =>
        new Promise<number>((done) => {
          let size = 0;
          const socket = connect(Number(url.port), url.hostname, () => {
            socket.write("GET /large HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
            take(socket);
          });
          socket.on("error", () => {});
          socket.on("data", (data) => {
            size += data.length;
          });
          socket.on("close", () => done(size));
        });
      const began = performance.now();
      const logged = async () => {
        for (let i = 0; i < 400 && !log.some((e) => e.event === "request"); i++) await wait(25);
        return log.find((e) => e.event === "request")?.details;
      };
      // It reads nothing, so it does not see that the connection is gone either.
      let deaf: Socket | undefined;
      void ask((socket) => {
        deaf = socket.pause();
      });
      const details = await logged();
      deaf?.destroy();
      assert.deepEqual([details?.status, details?.code], [499, "AnswerTimeout"]);
      assert.ok(performance.now() - began >= 900);
      log.length = 0;
      const start = performance.now();
      const size = await ask((socket) => {
        let taken = 0;
        socket.on("data", (data) => {
          taken += data.length;
          if (taken < 2_000_000) return;
          taken = 0;
          socket.pause();
          setTimeout(() => socket.resume(), 150);
        });
      });
      assert.ok(performance.now() - start > 1500, "it took longer than the limit");
      assert.ok(size > LARGE.length);
      assert.equal((await logged())?.status, 200);
    },
    (_, res) => void res.end(LARGE),
  ));

test("requests on one connection are answered one at a time, and only so many can wait", () => {
  let most = 0;
  let now = 0;
  return small(
    { requests: 1, stop: 300 },
    async ({ url, log }) => {
      const send = (count: number, path: string) => {
        const socket = connect(Number(url.port), url.hostname, () =>
          socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\n\r\n`.repeat(count)),
        );
        let text = "";
        let closed = false;
        socket.on("error", () => {});
        socket.on("data", (data) => {
          text += data;
        });
        socket.on("close", () => {
          closed = true;
        });
        return { socket, text: () => text, closed: () => closed };
      };
      // One runs and ten wait. None is turned away, although the server takes one at a time.
      const fair = send(11, "/quick");
      for (let i = 0; i < 400 && fair.text().split("answer").length < 12; i++) await wait(25);
      assert.equal(fair.text().split("HTTP/1.1 200").length - 1, 11);
      assert.deepEqual(
        [...fair.text().matchAll(/answer (\d+);/g)].map((m) => Number(m[1])),
        Array.from({ length: 11 }, (_, i) => i + 1),
      );
      assert.equal(most, 1);
      assert.equal(fair.closed(), false);
      fair.socket.destroy();
      assert.equal(log.filter((e) => e.event === "overloaded").length, 0);
      const many = send(12, "/never");
      for (let i = 0; i < 400 && !many.closed(); i++) await wait(25);
      assert.equal(many.closed(), true);
      assert.equal(many.text(), "");
    },
    (req, res) => {
      if (req.url === "/never") return;
      now += 1;
      most = Math.max(most, now);
      const answer = `answer ${++asked};`;
      setTimeout(() => {
        now -= 1;
        res.end(answer);
      }, 5);
    },
  );
});

// --- Events ---------------------------------------------------------------------------------------

/** An app in this process that emits as many events as the text of a note says. */
async function emitting(options: Record<string, unknown>) {
  const db = new DatabaseSync(":memory:");
  const log: LogEntry[] = [];
  const app = createApp({
    doc: shelf(),
    db,
    handlers: {
      "note.create": (ctx: any) => {
        for (let i = 0; i < Number(ctx.input.text); i++) ctx.emit("Noted", { note_id: uuidv7() });
        return { note_id: uuidv7() };
      },
    } as any,
    ports: { Outside: { wait: () => ({}) } },
    authenticate: () => ({ client: "web", id: user.id, role: "member" }),
    log: (entry) => void log.push(entry),
    ...options,
  });
  const user = (await app.system((tx) => tx.User!.create!({ name: "a", email: "a@b.no" }))) as any;
  const emit = async (text: string) => {
    const headers = { "content-type": "application/json", "idempotency-key": uuidv7() };
    const body = Buffer.from(JSON.stringify({ text }));
    const reply = await app.call({ method: "POST", path: "/commands/note.create", headers, body });
    assert.equal(reply.status, 200);
  };
  const waiting = () =>
    db
      .prepare(`SELECT "seq" FROM "_vard_events" WHERE "delivered_at" IS NULL ORDER BY "seq"`)
      .all()
      .map((row) => row.seq);
  return { db, log, app, emit, waiting };
}

test("an onEvent that never ends is given up, sent again a few times, and then left alone", async () => {
  const calls: number[] = [];
  const never = new Promise<void>(() => {});
  const { db, log, app, emit, waiting } = await emitting({
    eventTimeout: 40,
    onEvent: ({ seq }: { seq: number }) => {
      calls.push(seq);
      return never;
    },
  });
  await emit("2");
  await app.runtime.deliverEvents();
  assert.deepEqual(calls, [1]);
  assert.match(
    (log[0]!.error as Error).message,
    /^onEvent did not end in 0\.04 seconds for Noted, number 1\. .*those after it wait/,
  );
  for (let i = 0; i < 6; i++) await app.runtime.deliverEvents();
  // Each call that hangs can hold a connection, so there are never more than five.
  assert.deepEqual(calls, [1, 1, 1, 1, 1]);
  assert.match(String(log.at(-1)!.reason), /^5 calls of onEvent have not ended/);
  assert.equal(log.length, 6, "it is not said again each time");
  assert.deepEqual(waiting(), [1, 2]);
  db.close();
});

test("an onEvent that ends after its time is not called again for that event, and the rest follow", async () => {
  const calls: number[] = [];
  let finish = () => {};
  const { db, log, app, emit, waiting } = await emitting({
    eventTimeout: 40,
    onEvent: ({ seq }: { seq: number }) => {
      calls.push(seq);
      if (seq === 1) return new Promise<void>((done) => (finish = done));
    },
  });
  await emit("3");
  await app.runtime.deliverEvents();
  assert.deepEqual([calls, waiting()], [[1], [1, 2, 3]]);
  finish();
  for (let i = 0; i < 100 && waiting().length; i++) await wait(10);
  assert.deepEqual([calls, waiting()], [[1, 2, 3], []]);
  assert.equal(log.length, 1);
  db.close();
});

test("a test of an app has every event of a command when the command has answered", async () => {
  const { createTestApp, ok } = await import(pathToFileURL(a.path("gen/testing.ts")).href);
  const start = (onEvent: (event: { name: string }) => unknown) => {
    const t = createTestApp({
      onEvent,
      handlers: {
        "note.create": (ctx: any) => {
          for (let i = 0; i < 5; i++) ctx.emit("Noted", { note_id: uuidv7() });
          return { note_id: uuidv7() };
        },
      },
    });
    const user = t.seed("User", { name: "Ada", email: "ada@example.com" });
    const as = t.as({ id: user.id, role: "member", client: "web" });
    return { t, create: () => as.command("note.create", { text: "x" }) };
  };
  for (const wrap of [(x: unknown) => x, async (x: unknown) => x]) {
    const sent: string[] = [];
    const { t, create } = start((event) => wrap(sent.push(event.name)));
    ok(await create());
    assert.deepEqual(sent, Array(5).fill("Noted"));
    t.close();
  }
  // One that the test holds back does not hold the command, and is not called again for it.
  let calls = 0;
  let release = () => {};
  const { t, create } = start(() => {
    calls += 1;
    return calls === 1 ? new Promise<void>((done) => (release = done)) : undefined;
  });
  ok(await create());
  ok(await create());
  assert.equal(calls, 1);
  release();
  ok(await create());
  assert.equal(calls, 15);
  t.close();
  // One that throws is asked again by the next command, and not by the waiting.
  let thrown = 0;
  const broken = start(() => {
    thrown += 1;
    throw new Error("no");
  });
  ok(await broken.create());
  assert.equal(thrown, 1);
  broken.t.close();
});

test("the onEvent of an app is tested as it is, with the app of the test as its second argument", async () => {
  const { createTestApp, ok } = await import(pathToFileURL(a.path("gen/testing.ts")).href);
  const seen: unknown[] = [];
  const t = createTestApp({
    onEvent: async (event: { name: string }, vard: any) => {
      seen.push(
        event.name,
        vard.system((tx: any) => tx.User.count()),
      );
      assert.equal(vard, t.app);
    },
    handlers: {
      "note.create": (ctx: any) => {
        ctx.emit("Noted", { note_id: uuidv7() });
        return { note_id: uuidv7() };
      },
    },
  });
  const user = t.seed("User", { name: "Ada", email: "ada@example.com" });
  const ada = t.as({ id: user.id, role: "member", client: "web" });
  ok(await ada.command("note.create", { text: "x" }));
  assert.equal(seen[0], "Noted");
  assert.equal(await seen[1], 1);
  t.close();
});

test("a server of the app's own gives its answer to one who is still sending", async () => {
  a.write(
    "own.ts",
    `import { once } from "node:events";
import { request } from "node:http";
import { serve } from "@hono/node-server";
import { createApp, openDatabase } from "./gen/app.ts";
import { authenticate } from "./src/auth.ts";
import { ports } from "./src/ports.ts";
const app = createApp({ db: openDatabase(), authenticate, ports, log: () => {} });
const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, async ({ port }) => {
  const said: number[] = [];
  for (let i = 0; i < 20; i++) {
    const reply = await fetch("http://127.0.0.1:" + port + "/files/note.attach/attachment", {
      method: "POST",
      body: new Uint8Array(2_900_000),
      headers: { "content-type": "text/plain", "vard-filename": "a.txt" },
    });
    said.push(reply.status);
    await reply.text();
  }
  // One who goes on for ever gets the answer too, and does not keep the connection.
  const ask = { "content-type": "text/plain", "transfer-encoding": "chunked" };
  const endless = request({ port, method: "POST", path: "/files/note.attach/attachment", headers: ask });
  endless.on("error", () => {});
  const more = setInterval(() => endless.write("more"), 50);
  const began = performance.now();
  const [answer] = await once(endless, "response");
  clearInterval(more);
  said.push(answer.statusCode, performance.now() - began < 8000 ? 1 : 0);
  endless.destroy();
  console.log([...new Set(said)].join());
  server.close();
});
`,
  );
  const { out, err } = a.run(["own.ts"]);
  assert.equal(out, "401,1\n", err);
});

test("more requests than the server takes are answered 503, with when to try again", () =>
  small({ requests: 1, stop: 300 }, async ({ url, log }) => {
    void closedAfter(url, "GET /never HTTP/1.1\r\nHost: x\r\n\r\n");
    await wait(100);
    const reply = await fetch(new URL("/views/x", url));
    assert.deepEqual([reply.status, reply.headers.get("retry-after")], [503, "1"]);
    assert.equal(((await reply.json()) as any).code, "Overloaded");
    await fetch(new URL("/views/x", url));
    assert.equal(log.filter((e) => e.event === "overloaded").length, 1);
  }));

test("one who sends half a request, or reads no answer, does not keep others out", () => {
  const held: ServerResponse[] = [];
  return small(
    { requests: 6, held: 2, body: 20_000, answer: 20_000, stop: 300 },
    async ({ url, log }) => {
      const sockets: Socket[] = [];
      const open = (text: string, count: number) => {
        for (let i = 0; i < count; i++) {
          const socket = connect(Number(url.port), url.hostname, () => socket.write(text)).pause();
          socket.on("error", () => {});
          sockets.push(socket);
        }
      };
      // A body of which only the first byte comes.
      const half = (path: string) =>
        `POST ${path} HTTP/1.1\r\nHost: x\r\nContent-Length: 20\r\n\r\n{`;
      const ask = async (path = "/quick") => (await fetch(new URL(path, url))).status;
      const codes = () => log.filter((e) => e.event === "request").map((e) => e.details?.code);
      try {
        // Questions about health hold no place, whatever they wait for.
        open(half("/health"), 20);
        await wait(100);
        assert.equal(await ask(), 200);
        assert.ok(!codes().includes("PlaceTaken"));
        for (const text of [half("/half"), "GET /large HTTP/1.1\r\nHost: x\r\n\r\n"]) {
          log.length = 0;
          open(text, 20);
          await wait(200);
          for (let i = 0; i < 10; i++) assert.equal(await ask(), 200);
          await wait(50);
          assert.ok(codes().includes("PlaceTaken"));
          for (const socket of sockets) socket.destroy();
          await wait(50);
        }
        const said = log.filter((e) => e.event === "overloaded");
        assert.deepEqual(said, [], "it is said once a minute, and was said the first time");
        // What the server works on is never ended for another.
        open("GET /never HTTP/1.1\r\nHost: x\r\n\r\n", 6);
        await wait(100);
        assert.equal(held.length, 6);
        assert.equal(await ask(), 503);
        assert.ok(held.every((res) => !res.destroyed));
      } finally {
        for (const socket of sockets) socket.destroy();
      }
      for (let i = 0; i < 100 && (await ask()) !== 200; i++) await wait(20);
      assert.equal(await ask(), 200, "a place is given back when its connection is gone");
    },
    (req, res) => {
      if (req.url === "/never") held.push(res);
      else if (req.url === "/large") res.end(LARGE);
      else if (req.url === "/quick") res.end("ok");
      else if (req.url === "/health") res.end("{}");
      else req.resume();
    },
  );
});
