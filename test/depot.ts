// A service for the tests of what a handler, a port and the application itself can do: bookings to
// compare, documents with files, a port, and commands that only the system runs.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  allow,
  command,
  compile,
  defineService,
  entity,
  enumType,
  event,
  f,
  port,
  view,
  write,
} from "vard-spec";
import { type AppOptions, createApp } from "../runtime/app.ts";
import { writeApp } from "../src/cli.ts";
import { generate, handlerPath } from "../src/generate.ts";

const Status = enumType("BookingStatus", ["held", "booked", "gone"]);
const Booking = entity("Booking", {
  fields: {
    room: f.string(),
    starts_at: f.timestamp(),
    ends_at: f.timestamp().nullable(),
    day: f.date().nullable(),
    price: f.decimal(2).nullable(),
    seats: f.int().default(1),
    status: f.enum(Status).default("booked"),
    paid: f.bool().default(false),
    extra: f.json().nullable(),
  },
  visibility: { row: allow.authenticated(), open: ["room"] },
});
const PDF = { accept: ["application/pdf", "text/csv"], max_bytes: 1000 };
const Document = entity("Document", {
  fields: {
    name: f.string(),
    content: f.file(PDF).nullable(),
    reference: f.string().nullable(),
  },
  visibility: { row: allow.authenticated(), open: ["name", "content", "reference"] },
});
const Secret = entity("Secret", {
  fields: { content: f.file(PDF) },
  visibility: { row: allow.authenticated(), open: [] },
});
const Sending = event("DocumentSending", { payload: { document_id: f.uuid() } });
const Mail = port("Mail", {
  methods: {
    send: { input: { to: f.string(), file: f.file(PDF) }, output: { reference: f.string() } },
    ping: { input: {}, output: {} },
  },
});

const all = allow.authenticated();
export const depot = compile(
  defineService({
    service: { id: "depot", name: "Depot", version: "1.0.0" },
    clients: { web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } },
    roles: ["member"],
    types: [Status],
    entities: [Booking, Document, Secret],
    events: [Sending],
    ports: [Mail],
    views: [view("document.list", { from: Document, fields: ["id", "name", "content"] })],
    commands: [
      command("booking.probe", { access: all, reads: [Booking] }),
      command("document.add", {
        access: all,
        input: { name: f.string(), content: f.file(PDF) },
        output: { document_id: f.uuid() },
        writes: [write.create(Document, "name", "content")],
      }),
      command("document.export", {
        access: all,
        input: { name: f.string() },
        output: { document_id: f.uuid() },
        reads: [Booking],
        writes: [write.create(Document, "name", "content")],
      }),
      command("document.send", {
        access: all,
        input: { document_id: f.ref(Document) },
        target: { entity: Document, by: "document_id" },
        emits: [Sending],
      }),
      command("document.mail", {
        access: all,
        input: { document_id: f.ref(Document) },
        target: { entity: Document, by: "document_id" },
        writes: [write.update(Document, "reference")],
        uses_ports: [Mail],
      }),
      // No client can call these: the application runs them itself.
      command("document.sent", {
        access: all,
        clients: [],
        input: { document_id: f.ref(Document), reference: f.string() },
        target: { entity: Document, by: "document_id" },
        writes: [write.update(Document, "reference")],
      }),
      command("booking.expire", {
        access: all,
        clients: [],
        input: { room: f.string().default("any") },
        output: { gone: f.int() },
        writes: [write.create(Booking, "room", "starts_at"), write.update(Booking, "status")],
      }),
    ],
  }),
);

export const A = "00000000-0000-7000-8000-00000000000a";
const nothing = () => {};
const noPorts = { Mail: { send: () => ({ reference: "r" }), ping: () => ({}) } };

/** The application on a database, with handlers that do nothing where the test gives none. */
export function start(options: Partial<AppOptions> = {}) {
  const logged: string[] = [];
  const handlers = Object.fromEntries(Object.keys(depot.commands).map((name) => [name, nothing]));
  const app = createApp({
    doc: depot,
    db: new DatabaseSync(":memory:"),
    authenticate: () => ({ client: "web", id: A, role: "member" }),
    ports: noPorts,
    ...options,
    log: (entry) => {
      logged.push(`${entry.event}: ${(entry.error as Error | undefined)?.message ?? entry.reason}`);
      options.log?.(entry);
    },
    handlers: { ...handlers, ...options.handlers },
  });
  app.runtime.run(
    `INSERT OR IGNORE INTO "User" ("id", "created_at", "updated_at", "version", "name", "email")
     VALUES (:id, '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 1, 'Anna', 'anna@example.com')`,
    { id: A },
  );
  const post = async (path: string, body: unknown = {}, headers: Record<string, string> = {}) => {
    const bytes = body instanceof Uint8Array ? body : Buffer.from(JSON.stringify(body));
    const type = { "content-type": "application/json", ...headers };
    const reply = await app.call({ method: "POST", path, headers: type, body: bytes });
    return { status: reply.status, json: reply.json as any };
  };
  return { app, post, logged, db: app.runtime.db };
}

/**
 * Generates the service as an app with these files, and gives what the types say of it: nothing
 * when everything fits.
 */
export function typesSay(files: Record<string, string>): string {
  const root = fileURLToPath(new URL("..", import.meta.url));
  // Inside the repository, so that the app finds the packages it imports.
  const out = mkdtempSync(join(root, "test/.new-app-"));
  try {
    writeApp(out, generate(depot, { scaffold: true }));
    for (const [path, text] of Object.entries(files)) {
      const at = join(out, path in depot.commands ? handlerPath(path) : path);
      mkdirSync(join(at, ".."), { recursive: true });
      writeFileSync(at, text);
    }
    const tsc = join(root, "node_modules/typescript/bin/tsc");
    const run = spawnSync(process.execPath, [tsc, "--noEmit", "-p", out], { encoding: "utf8" });
    return run.stdout;
  } finally {
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
}
