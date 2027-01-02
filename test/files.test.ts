// The content of a file, where a handler, a port and the application need it, and a file that a
// command makes. None of them reaches further than the command does.
import assert from "node:assert/strict";
import { test } from "node:test";
import { A, start, typesSay } from "./depot.ts";

const PDF = Buffer.from("%PDF-1.7 a letter");
const text = (file: any) => new TextDecoder().decode(file.content);

/** Uploads a file as the caller, and gives its id. */
async function upload(s: ReturnType<typeof start>, bytes = PDF, type = "application/pdf") {
  const headers = { "content-type": type, "vard-filename": "letter.pdf" };
  const reply = await s.post("/files/document.add/content", bytes, headers);
  assert.equal(reply.status, 201, JSON.stringify(reply.json));
  return reply.json.file as string;
}

test("a handler reads the file in its input and on its rows, and a port the ones it is given", async () => {
  const seen: Record<string, unknown> = {};
  const s = start({
    handlers: {
      "document.add": ({ tx, input, files }) => {
        const file = files.read(input.content);
        seen.input = [file.filename, file.content_type, file.size, text(file)];
        return { document_id: tx.Document.create(input).id };
      },
      "document.mail": async ({ tx, target, files, ports }) => {
        seen.row = text(files.read(target.content));
        const sent = await ports.Mail.send({ to: "a@example.com", file: target.content.id });
        tx.Document.update(target.id, { reference: sent.reference });
      },
    },
    ports: {
      Mail: {
        ping: () => ({}),
        async send(input, files) {
          const file = files.read(input.file);
          seen.port = [input.to, file.filename, text(file)];
          assert.throws(() => files.read(A), /Mail\.send cannot read the file/);
          return { reference: "m-1" };
        },
      },
    },
  });
  const content = await upload(s);
  const added = await s.post("/commands/document.add", { name: "Letter", content });
  assert.equal(added.status, 200, s.logged.join("\n"));
  const mailed = await s.post("/commands/document.mail", added.json.data);
  assert.equal(mailed.status, 200, s.logged.join("\n"));
  assert.deepEqual(seen, {
    input: ["letter.pdf", "application/pdf", PDF.length, PDF.toString()],
    row: PDF.toString(),
    port: ["a@example.com", "letter.pdf", PDF.toString()],
  });
  const [row] = await s.app.system((tx) => tx.Document.find());
  assert.equal(row.reference, "m-1");
});

test("a handler cannot read a file out of its reach, and not through a port either", async () => {
  let id = "";
  let through = (ctx: any): unknown => ctx.files.read(id);
  const s = start({ handlers: { "document.mail": (ctx) => through(ctx) } });
  const document = await s.app.system((tx, files) => {
    const file = { filename: "secret.csv", content_type: "text/csv", content: "a;b" };
    const secret = tx.Secret.create({ content: files.create(file) });
    id = secret.content.id;
    return tx.Document.create({ name: "No file" });
  });
  const mail = () => s.post("/commands/document.mail", { document_id: document.id });
  assert.equal((await mail()).status, 500);
  assert.match(s.logged.at(-1)!, /document\.mail cannot read the file/);
  // The port reads what its input names, and that is still what the handler may read.
  s.app.runtime.ports.Mail!.send = (input, files) => files.read(input.file);
  through = (ctx) => ctx.ports.Mail.send({ to: "x", file: id });
  assert.equal((await mail()).status, 500);
  assert.match(s.logged.at(-1)!, /document\.mail cannot read the file/);
  through = (ctx) => ctx.files.read(null);
  assert.equal((await mail()).status, 500);
  // The application itself reads every file, as it reads every row.
  assert.equal(await s.app.system((_tx, files) => text(files.read(id))), "a;b");
});

test("a command makes a file, which is stored with its changes and downloaded as any other", async () => {
  let fail = false;
  let made: any = { filename: "bookings.csv", content_type: "text/csv", content: "room\nblå\n" };
  const s = start({
    handlers: {
      "document.export": ({ tx, input, files }) => {
        const content = files.create(made);
        assert.equal(text(files.read(content)), made.content.toString());
        const row = tx.Document.create({ name: input.name, content });
        if (fail) throw new Error("stopped after the file");
        return { document_id: row.id };
      },
      "document.mail": ({ files }) => files.create(made),
    },
  });
  const count = () => s.db.prepare(`SELECT COUNT(*) AS "n" FROM "_vard_files"`).get()!.n;
  const done = await s.post("/commands/document.export", { name: "March" });
  assert.equal(done.status, 200, s.logged.join("\n"));
  const path = `/files/Document/${done.json.data.document_id}/content`;
  const got = await s.app.call({ method: "GET", path, headers: {} });
  assert.equal(got.status, 200);
  assert.equal(Buffer.from(got.bytes!).toString("utf8"), "room\nblå\n");
  assert.equal(got.headers["Content-Type"], "text/csv");
  assert.match(got.headers["Content-Disposition"]!, /bookings\.csv/);

  // Nothing is left of a file when its command fails.
  fail = true;
  assert.equal((await s.post("/commands/document.export", { name: "April" })).status, 500);
  assert.equal(count(), 1);
  fail = false;

  // What an upload is checked for, a handler is told of too, in the log.
  for (const [wrong, said] of [
    [{ filename: "a/b.csv" }, /"a\/b\.csv" was not made: its name must have/],
    [{ content_type: "text/csv; charset=utf-8" }, /Write it as "text\/csv"/],
    [{ content: "" }, /it is empty/],
    [{ content: 5 }, /must be a text or a Uint8Array/],
    [
      { content_type: "application/pdf" },
      /its content is something else, and not application\/pdf/,
    ],
    [{ content: PDF }, /its content is application\/pdf, and not text\/csv/],
  ] as const) {
    const good = made;
    made = { ...made, ...wrong };
    assert.equal((await s.post("/commands/document.export", { name: "x" })).status, 500);
    assert.match(s.logged.at(-1)!, said);
    made = good;
  }
  // The field says what it takes, as for an upload.
  made = { ...made, content: "x".repeat(1001) };
  const large = await s.post("/commands/document.export", { name: "x" });
  assert.deepEqual([large.status, large.json.code], [422, "ConstraintViolation"]);
  assert.equal(count(), 1);

  // A command that stores no file makes none.
  const body = { document_id: done.json.data.document_id };
  assert.equal((await s.post("/commands/document.mail", body)).status, 500);
  assert.match(s.logged.at(-1)!, /document\.mail writes no file field/);
});

test("the types give a handler the files it can reach, and a port the ones of its input", () => {
  const said = typesSay({
    "document.export": `import type { DocumentExportHandler } from "../../../gen/types.ts";
export const handler: DocumentExportHandler = ({ tx, input, files }) => {
  const content = files.create({ filename: "a.csv", content_type: "text/csv", content: "a" });
  return { document_id: tx.Document.create({ name: input.name, content }).id };
};
`,
    "document.mail": `import type { DocumentMailHandler } from "../../../gen/types.ts";
export const handler: DocumentMailHandler = async ({ tx, target, files, ports }) => {
  // @ts-expect-error The row can be without a file.
  files.read(target.content);
  // @ts-expect-error The command writes no file field.
  files.create({ filename: "a.csv", content_type: "text/csv", content: "a" });
  if (!target.content) return;
  const size: number = files.read(target.content).content.length;
  const { reference } = await ports.Mail.send({ to: String(size), file: target.content.id });
  await ports.Mail.ping({});
  tx.Document.update(target.id, { reference });
};
`,
    "booking.probe": `import type { BookingProbeHandler } from "../../../gen/types.ts";
export const handler: BookingProbeHandler = (ctx) => {
  // @ts-expect-error The command reaches no file.
  ctx.files;
};
`,
    "src/ports.ts": `import type { Ports } from "../gen/types.ts";
export const ports: Ports = {
  Mail: {
    async send(input, files) {
      const { filename, content } = files.read(input.file);
      return { reference: filename + content.length };
    },
    ping: () => ({}),
  },
};
`,
  });
  assert.equal(said, "");
});
