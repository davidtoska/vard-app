// A port whose answer must be stored, or that is slow: called after the commit, for an event, and
// the answer is stored by a command that only the application runs.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { StoredEvent } from "../runtime/runtime.ts";
import { depot, start, typesSay } from "./depot.ts";

/** The service, where the command that exports a document may also change one. */
function withUpdate() {
  const doc = structuredClone(depot) as any;
  doc.commands["document.export"].writes.Document.update = ["content"];
  return doc;
}

const until = async (holds: () => unknown) => {
  for (let i = 0; i < 500 && !(await holds()); i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(await holds(), "it did not happen in time");
};

/** The application as the guide says it: an event, the port, and a command with the answer. */
function sender(send: (input: any, files: any) => unknown, db = new DatabaseSync(":memory:")) {
  const s = start({
    db,
    handlers: {
      "document.add": ({ tx, input }) => ({ document_id: tx.Document.create(input).id }),
      "document.send": ({ emit, target }) => emit("DocumentSending", { document_id: target.id }),
      "document.sent": ({ tx, target, input }) => {
        tx.Document.update(target.id, { reference: input.reference });
      },
    },
    ports: { Mail: { ping: () => ({}), send } },
    onEvent: async (event: StoredEvent) => {
      const { document_id } = event.payload;
      const document = await s.app.system((tx) => tx.Document.get(document_id));
      const sent = await s.app.ports.Mail.send({ to: "a@example.com", file: document.content.id });
      const key = `DocumentSending:${event.seq}`;
      await s.app.run("document.sent", { document_id, reference: sent.reference }, { key });
    },
  });
  const document = () => s.app.system((tx) => tx.Document.find()[0]);
  const make = () =>
    s.app.system((tx, files) => {
      const file = { filename: "a.csv", content_type: "text/csv", content: "a;b" };
      return tx.Document.create({ name: "Letter", content: files.create(file) });
    });
  return { ...s, document, make };
}

test("a slow port keeps nobody waiting, and its answer is stored when it comes", async () => {
  let answer = (_reference: string) => {};
  let content = "";
  const s = sender(async (input, files) => {
    content = new TextDecoder().decode(files.read(input.file).content);
    return { reference: await new Promise<string>((done) => (answer = done)) };
  });
  const { id } = await s.make();
  assert.equal((await s.post("/commands/document.send", { document_id: id })).status, 200);
  await until(() => content);
  assert.equal(content, "a;b");
  // The port has not answered, and the service does.
  assert.equal((await s.post("/commands/booking.probe")).status, 200);
  assert.equal((await s.post("/views/document.list")).json.items.length, 1);
  assert.equal((await s.document()).reference, null);
  answer("m-1");
  await until(async () => (await s.document()).reference === "m-1");
  assert.deepEqual(s.logged, []);
});

test("an event that is given again after the answer was stored does not change it", async () => {
  const db = new DatabaseSync(":memory:");
  let calls = 0;
  const send = () => ({ reference: `m-${++calls}` });
  const s = sender(send, db);
  const { id } = await s.make();
  await s.post("/commands/document.send", { document_id: id });
  const waiting = () =>
    db.prepare(`SELECT COUNT(*) AS "n" FROM "_vard_events" WHERE "delivered_at" IS NULL`).get()!.n;
  await until(() => waiting() === 0);
  // The server stopped after the command, and before the event was marked: it is given again.
  db.exec(`UPDATE "_vard_events" SET "delivered_at" = NULL`);
  const again = sender(() => ({ reference: "m-1" }), db);
  again.app.runtime.deliverEvents();
  await until(() => waiting() === 0);
  assert.equal((await again.document()).version, 2);
  assert.equal((await again.document()).reference, "m-1");
  // With the key, an answer that is another one is refused, and not stored over the first.
  await assert.rejects(
    s.app.run("document.sent", { document_id: id, reference: "m-9" }, { key: "DocumentSending:1" }),
    { code: "IdempotencyKeyReused" },
  );
});

test("an event whose port was down is given again by itself, and after a restart", async () => {
  const db = new DatabaseSync(":memory:");
  let calls = 0;
  const s = sender(() => {
    if (++calls === 1) throw new Error("down");
    return { reference: `m-${calls}` };
  }, db);
  const { id } = await s.make();
  await s.post("/commands/document.send", { document_id: id });
  await until(() => s.logged.length);
  assert.deepEqual(s.logged, ["event_delivery_failed: down"]);
  assert.equal((await s.document()).reference, null);
  // No other command runs.
  await until(async () => (await s.document()).reference === "m-2");

  // The server stops while the port is down, and another one starts.
  const dir = mkdtempSync(join(tmpdir(), "vard-app-"));
  const open = () => new DatabaseSync(join(dir, "a.db"));
  const before = sender(() => {
    throw new Error("down");
  }, open());
  const after = { id: (await before.make()).id };
  await before.post("/commands/document.send", { document_id: after.id });
  await until(() => before.logged.length);
  before.db.close();
  const next = sender(() => ({ reference: "m-1" }), open());
  try {
    await until(async () => (await next.document()).reference === "m-1");
  } finally {
    next.db.close();
    rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("a port that was removed from the service and is still given does not stop the server", () => {
  const ports = { Mail: { ping: () => ({}), send: () => ({}) }, Gone: { x: () => ({}) } };
  const { app } = start({ ports });
  assert.deepEqual(Object.keys(app.ports), ["Mail"]);
});

test("the port has the types of a call, also in the app that it is made in", () => {
  const said = typesSay({
    "src/main.ts": `import { createApp, openDatabase } from "../gen/app.ts";
import type { Events } from "../gen/types.ts";
import { authenticate } from "./auth.ts";
import { ports } from "./ports.ts";

const vard = createApp({
  db: openDatabase(":memory:"),
  authenticate,
  ports,
  onEvent: async (event) => {
    if (event.name !== "DocumentSending") return;
    const { document_id } = event.payload as Events["DocumentSending"];
    const key = \`DocumentSending:\${event.seq}\`;
    const document = await vard.system((tx) => tx.Document.get(document_id));
    if (!document?.content) return;
    const { reference } = await vard.ports.Mail.send({ to: "a", file: document.content.id });
    // @ts-expect-error A letter goes to someone.
    await vard.ports.Mail.send({ file: document.content.id });
    await vard.run("document.sent", { document_id, reference }, { key });
  },
});
`,
  });
  assert.equal(said, "");
});

test("a port that the application calls waits for a file until no command is running", async () => {
  // A command that replaces the file of a document, and has not decided whether it will.
  let reached = () => {};
  let decide = (_ends: () => void) => {};
  let made = "";
  const inside = new Promise<void>((done) => (reached = done));
  const decided = new Promise<() => void>((done) => (decide = done));
  const s = start({
    handlers: {
      "document.export": async ({ tx, files }) => {
        made = files.create({ filename: "new.csv", content_type: "text/csv", content: "new" });
        tx.Document.update(tx.Document.find()[0].id, { content: made });
        reached();
        (await decided)();
      },
    },
    ports: {
      Mail: {
        ping: () => ({}),
        send: (input, files) => ({
          reference: new TextDecoder().decode(files.read(input.file).content),
        }),
      },
    },
    doc: withUpdate(),
  });
  const file = await s.app.system((tx, files) => {
    const old = { filename: "old.csv", content_type: "text/csv", content: "old" };
    return tx.Document.create({ name: "Letter", content: files.create(old) }).content.id;
  });
  const running = s.post("/commands/document.export", { name: "x" });
  await inside;
  // The command has written both, and saved neither.
  const send = async (id: string) => s.app.ports.Mail.send({ to: "a@example.com", file: id });
  const answers = Promise.allSettled([send(file), send(made)]);
  // What needs no file does not wait.
  assert.deepEqual(s.app.ports.Mail.ping({}), {});
  await new Promise((r) => setTimeout(r, 20));
  decide(() => {
    throw new Error("it is not to be");
  });
  assert.equal((await running).status, 500);
  const [old, fresh] = await answers;
  assert.deepEqual(old, { status: "fulfilled", value: { reference: "old" } });
  assert.equal(fresh.status, "rejected");
  assert.match(String((fresh as PromiseRejectedResult).reason), /cannot read the file/);
});
