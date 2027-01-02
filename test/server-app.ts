// An app with a handler for everything that can go wrong in one, and the process it runs in. For
// the tests of the server, the backups and what is asked before others use an app.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  allow,
  command,
  compile,
  defineService,
  entity,
  event,
  f,
  port,
  view,
  write,
} from "vard-spec";
import { writeApp } from "../src/cli.ts";
import { generate } from "../src/generate.ts";

export const root = fileURLToPath(new URL("..", import.meta.url));

/** The service. `change` makes another version of it. */
export function shelf(change: (parts: any) => void = () => {}): Record<string, any> {
  const Note = entity("Note", {
    fields: {
      text: f.string(),
      attachment: f.file({ accept: ["text/plain"], max_bytes: 3_000_000 }).nullable(),
    },
    visibility: { row: allow.authenticated(), open: ["text", "attachment"] },
  });
  const Noted = event("Noted", { payload: { note_id: f.uuid() } });
  const Outside = port("Outside", {
    methods: { wait: { input: { ms: f.int() }, output: { name: f.string() } } },
  });
  const parts = {
    service: { id: "shelf", name: "Shelf", version: "1.0.0" },
    clients: {
      web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
      open: { label: "Open", auth: "none", actor_kind: "anonymous" },
    },
    roles: ["member", "admin"],
    entities: [Note],
    events: [Noted],
    ports: [Outside],
    views: [
      view("note.list", { from: Note, fields: ["id", "text", "attachment"], sort_by: ["text"] }),
      view("note.open", { from: Note, clients: ["web", "open"], fields: ["id"] }),
    ],
    commands: [
      command("note.create", {
        access: allow.authenticated(),
        input: { text: f.string(), ms: f.int().optional() },
        output: { note_id: f.uuid() },
        emits: [Noted],
        uses_ports: [Outside],
        writes: [write.create(Note, "text")],
      }),
      command("note.attach", {
        access: allow.role("member"),
        input: {
          note_id: f.ref(Note),
          attachment: f.file({ accept: ["text/plain"], max_bytes: 3_000_000 }),
        },
        target: { entity: Note, by: "note_id" },
        writes: [write.update(Note, "attachment")],
      }),
    ],
  };
  change(parts);
  return compile(defineService(parts as any)) as Record<string, any>;
}

const FILES: Record<string, string> = {
  "src/handlers/note/create.ts": `import type { NoteCreateHandler } from "../../../gen/types.ts";

/** What the text says is what goes wrong. */
export const handler: NoteCreateHandler = async (ctx) => {
  const { text, ms } = ctx.input;
  const row = ctx.tx.Note.create({ text });
  if (text === "late") {
    // An await that is missing.
    void (async () => {
      await ctx.ports.Outside.wait({ ms: ms ?? 0 });
      ctx.tx.Note.create({ text: "ghost" });
    })();
  } else if (ms !== undefined) await ctx.ports.Outside.wait({ ms });
  if (text === "broken") {
    throw new Error("It failed with the key " + process.env.MAIL_KEY, { cause: new Error("the cause of it") });
  }
  if (text === "crash") setTimeout(() => { throw new Error("nobody takes this"); }, 50);
  ctx.emit("Noted", { note_id: row.id });
  return { note_id: row.id };
};
`,
  "src/handlers/note/attach.ts": `import type { NoteAttachHandler } from "../../../gen/types.ts";

export const handler: NoteAttachHandler = (ctx) => {
  ctx.tx.Note.update(ctx.target.id, { attachment: ctx.input.attachment });
};
`,
  "src/ports.ts": `import type { Ports } from "../gen/types.ts";

class Outside {
  name = "outside";
  wait({ ms }: { ms: number }): Promise<{ name: string }> {
    return new Promise((done) => setTimeout(() => done({ name: this.name }), ms));
  }
}
export const ports: Ports = { Outside: new Outside() };
`,
  // Who it is comes in a header. Real apps never do this: it is only for these tests.
  "src/auth.ts": `import type { Authenticate } from "../gen/app.ts";

export const authenticate: Authenticate = async (request, read) => {
  const key = request.headers.authorization?.replace("Bearer ", "");
  if (!key) return null;
  const [name, role = "member"] = key.split("/");
  const [user] = await read((tx) => tx.User.find({ name: name! }, { limit: 1 }));
  return { client: "web", id: user?.id ?? name!, role: role as "member" };
};
`,
  "src/config.ts": `import { defineConfig } from "../gen/runtime/config.ts";

export const config = defineConfig({
  MAIL_KEY: { kind: "secret", about: "the key of the mail service" },
  PAUSE: { kind: "int", about: "how long an event takes, in milliseconds", default: 0 },
});
`,
  "src/main.ts": `import { appendFileSync } from "node:fs";
import { clientAddress, log, requestId, startServer } from "../gen/server.ts";
import { authenticate } from "./auth.ts";
import { config } from "./config.ts";
import { ports } from "./ports.ts";

await startServer({
  config,
  authenticate,
  ports,
  handlerTimeoutMs: Number(process.env.TEST_COMMAND_TIMEOUT ?? 30_000),
  setUp: async (vard) => {
    await vard.system((tx) => {
      if (tx.User.count() === 0) tx.User.create({ name: "ada", email: "ada@example.com" });
    });
  },
  routes: (server) => {
    server.post("/hooks/:name", async (c) => {
      log("info", "hook", { length: (await c.req.text()).length });
      return c.json({ request: requestId(), address: clientAddress() });
    });
    server.get("/hooks/broken", () => {
      throw new Error("the hook is broken");
    });
    server.use("/own/*", async (_, next) => next());
    server.get("/own/all/*", (c) => c.text("ok"));
    server.get("/own/:name", (c) => {
      if (c.req.query("bad")) throw new Error("the provider said no");
      return c.text("ok");
    });
    server.get("/forgotten", (c) => {
      void Promise.reject(new Error("forgotten"));
      return c.text("ok");
    });
  },
  background: () => {
    const { TEST_OUT } = process.env;
    const say = (text: string) => {
      if (TEST_OUT) appendFileSync(TEST_OUT, text + "\\n");
    };
    say("background started");
    return () => say("background stopped");
  },
  onEvent: async (event) => {
    await new Promise((done) => setTimeout(done, config.PAUSE));
    if (process.env.TEST_OUT) appendFileSync(process.env.TEST_OUT, event.name + " " + event.seq + "\\n");
  },
});
`,
};

export interface Ran {
  code: number | null;
  out: string;
  err: string;
}

export interface Entry {
  level: string;
  event: string;
  [key: string]: any;
}

export interface Running {
  url: string;
  process: ChildProcess;
  /** What the server wrote, as text and as entries of the log. */
  text: () => string;
  entries: (event?: string) => Entry[];
  /** Asks it to stop, and gives the exit code. */
  stop: () => Promise<number | null>;
  ended: Promise<number | null>;
  /**
   * Waits until the log has the event, or the `nth` of it, and gives that one. An answer can arrive
   * before its line in the log does.
   */
  until: (event: string, nth?: number) => Promise<Entry>;
  ask: (
    method: string,
    path: string,
    options?: { body?: unknown; as?: string; headers?: Record<string, string> },
  ) => Promise<{ status: number; headers: Headers; json: any; text: string }>;
}

export const SECRET = "secret-of-the-mail-service";

/** An app inside the repository, so that it finds its packages. */
export function makeApp(doc = shelf(), files: Record<string, string> = FILES, ui?: unknown) {
  const dir = mkdtempSync(join(root, "test/.new-app-"));
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  writeApp(dir, generate(doc, { scaffold: true, ui }));
  for (const [file, text] of Object.entries(files)) write(file, text);
  for (const folder of ["run", "backups"]) mkdirSync(join(dir, folder));
  const database = join(dir, "run/shelf.db");
  // Nothing of the one who runs the tests gets in.
  const clean: Record<string, string | undefined> = { ...process.env };
  for (const name of [
    ...["NODE_TEST_CONTEXT", "NODE_ENV", "VARD_DEV_AUTH", "DATABASE", "PUBLIC_URL"],
    ...["BACKUP_DIR", "BACKUP_KEEP", "PORT", "HOST", "TRUST_PROXY"],
  ]) {
    delete clean[name];
  }
  const production: Record<string, string> = {
    NODE_ENV: "production",
    DATABASE: database,
    PUBLIC_URL: "https://shelf.example.com",
    BACKUP_DIR: "off",
    HOST: "127.0.0.1",
    PORT: "0",
    MAIL_KEY: SECRET,
  };
  const environment = (env: Record<string, string | undefined>) => {
    const all = { ...clean, ...env };
    for (const [name, value] of Object.entries(all)) if (value === undefined) delete all[name];
    return all as NodeJS.ProcessEnv;
  };
  const run = (args: string[], env: Record<string, string | undefined> = {}): Ran => {
    const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", ...args], {
      cwd: dir,
      encoding: "utf8",
      env: environment(env),
      timeout: 120_000,
    });
    const text = (given: string) => given.replaceAll("\r\n", "\n");
    return { code: done.status, out: text(done.stdout), err: text(done.stderr) };
  };
  const running: ChildProcess[] = [];
  async function start(env: Record<string, string | undefined> = production): Promise<Running> {
    const child = spawn(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", "src/main.ts"],
      { cwd: dir, env: environment(env), stdio: ["ignore", "pipe", "pipe", "ipc"] },
    );
    running.push(child);
    let text = "";
    const hear = (data: Buffer) => {
      text += data.toString();
    };
    child.stdout!.on("data", hear);
    child.stderr!.on("data", hear);
    const ended = new Promise<number | null>((done) => child.on("close", done));
    const entries = (event?: string) =>
      text
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line) as Entry)
        .filter((entry) => event === undefined || entry.event === event);
    const wait = async <T>(find: () => T | undefined, what: string): Promise<T> => {
      for (let i = 0; i < 600; i++) {
        const found = find();
        if (found !== undefined) return found;
        if (child.exitCode !== null && i % 10 === 9) break;
        await new Promise((done) => setTimeout(done, 25));
      }
      throw new Error(`The server did not get to ${what}:\n${text}`);
    };
    const url = await wait(
      () => /is running at (http:\/\/localhost:\d+)/.exec(text)?.[1],
      "its start",
    );
    return {
      url: url.replace("localhost", "127.0.0.1"),
      process: child,
      text: () => text,
      entries,
      ended,
      until: (event, nth = 1) => wait(() => entries(event)[nth - 1], event),
      async stop() {
        if (child.exitCode === null) child.send("stop");
        return ended;
      },
      async ask(method, path, { body, as, headers } = {}) {
        const reply = await fetch(url + path, {
          method,
          headers: {
            ...(typeof body === "string" || body instanceof Uint8Array
              ? {}
              : { "content-type": "application/json" }),
            ...(as ? { authorization: `Bearer ${as}` } : {}),
            ...headers,
          },
          body:
            body === undefined || typeof body === "string" || body instanceof Uint8Array
              ? (body as BodyInit | undefined)
              : JSON.stringify(body),
        });
        const answer = await reply.text();
        const json = /json/.test(reply.headers.get("content-type") ?? "");
        return {
          status: reply.status,
          headers: reply.headers,
          text: answer,
          json: json ? JSON.parse(answer) : null,
        };
      },
    };
  }
  return {
    dir,
    database,
    backups: join(dir, "backups"),
    production,
    environment,
    path: (file: string) => join(dir, file),
    read: (file: string) => readFileSync(join(dir, file), "utf8"),
    there: (file: string) => existsSync(join(dir, file)),
    write,
    run,
    start,
    ops: (...args: string[]) => run(["gen/ops.ts", ...args], production),
    async close() {
      for (const child of running) {
        if (child.exitCode !== null || child.signalCode !== null) continue;
        const ended = new Promise((done) => child.on("close", done));
        child.kill("SIGKILL");
        await ended;
      }
      rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    },
  };
}
export type TestApp = ReturnType<typeof makeApp>;
