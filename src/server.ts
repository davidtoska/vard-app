// The server of an app: gen/server.ts, which is the same in every app but for the names in it,
// gen/ops.ts, and the first src/main.ts and src/config.ts.
type Doc = Record<string, any>;

interface ServerParts {
  /** Lines: what to run to make the first administrator. Null when nobody signs in. */
  firstAdministrator: string[] | null;
  /** The client and the role of a request in development, when nobody signs in. */
  developer: { client: string; role: string };
}

/** gen/server.ts. The comments in it are what the one who writes src/main.ts reads. */
export function serverFile(header: string, parts: ServerParts): string {
  const nobody = [
    "Nobody can sign in yet. Make the first administrator:",
    ...(parts.firstAdministrator ?? []),
  ].join("\n");
  // An app that had another sign-in before: a new User would be a second one of the same person.
  const people = [
    "Nobody can sign in yet, and there are users already. Give the one who is to manage the others an account, and not a new User:",
    "  npm run user list",
    "  npm run user invite you@example.com id=<User id>",
  ].join("\n");
  return `${header}import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { matchedRoutes } from "hono/route";
import { type App, createApp, doc, migrations, type Options, openDatabase } from "./app.ts";
import { SignIn } from "./runtime/auth.ts";
import { openToRead } from "./runtime/backup.ts";
import {
  ConfigError,
  configProblems,
  refusal,
  type ServerSettings,
  serverSettings,
} from "./runtime/config.ts";
import { createLog, type Detail, flushLog, type LogEntry, requestContext } from "./runtime/log.ts";
import { DatabaseRefused, isCurrent } from "./runtime/migrate.ts";
import type { StoredEvent } from "./runtime/runtime.ts";
import { addFunctions, productionSince, Restoring, refuseRestoring } from "./runtime/schema.ts";
import { endWithProcess, openServer } from "./runtime/server.ts";
import type { TrialStarted } from "./runtime/trial.ts";
import { Problem, uuidv7 } from "./runtime/util.ts";

/** What src/main.ts gives to \`startServer\`. Most apps need only the first few. */
export interface ServeOptions
  extends Omit<
    Options,
    | "db"
    | "prefix"
    | "log"
    | "conformance"
    | "publicUrl"
    | "developmentSignIn"
    | "maxUploads"
    | "onEvent"
  > {
  /**
   * Left out, the events are kept, and all of them are sent when it is there. It gets each event
   * after the command that emitted it, one at a time and in order. Throw to get it
   * again later: the ones after it wait. It can come twice. \`vard\` is the app: its ports, and
   * \`run\` for a command that stores what came of it. A stop waits for it.
   */
  onEvent?: (event: StoredEvent, vard: App) => void | Promise<void>;
  /** The variables of the app, from src/config.ts. */
  config?: object;
  /** Runs at each start, before the first request. It must be safe to run again. */
  setUp?: (vard: App) => void | Promise<void>;
  /** Runs at each start of "npm run dev", and never anywhere else: rows to try the app with. */
  developmentData?: (vard: App) => void | Promise<void>;
  /**
   * Addresses of your own, outside /api, /auth and /health: \`server.post("/hooks/paid", ...)\`. A
   * body can be 1 MiB. Nothing here knows who is calling: find it out before you answer, as
   * "Addresses of your own" in docs/production.md of vard-app says. What a command can do, a
   * command should do.
   */
  routes?: (server: Hono, vard: App) => void;
  /**
   * Starts work that goes on beside the requests, and gives how to stop it: the stop waits. For
   * commands at their times: \`(vard) => vard.schedule([{ command: "...", at: "06:00", timeZone: "..." }]).stop\`.
   */
  background?: (vard: App) => () => void | Promise<void>;
}

export interface RunningServer {
  /** Where it answers, from this machine. */
  url: string;
  app: App;
  /** Finishes the requests that run, and closes the database. The process goes on. */
  stop(reason?: string): Promise<void>;
}

// A command has 30 seconds too: see handlerTimeoutMs.
const EVENT_TIMEOUT = 30_000;
const UPLOADS = 10;
const OWN_LIMIT = 1_048_576;
const SERVICE: string = doc.service.id;

let write: ((entry: LogEntry) => void) | undefined;
const entryLog = (entry: LogEntry) => {
  write ??= createLog(process.env.NODE_ENV === "production" ? "json" : "lines");
  write(entry);
};

/**
 * Writes one line in the log, with the id of the request it happens in. \`event\` is a short name
 * in lower case. Never give it a name, an address, a text that somebody wrote or a secret: an id
 * of a row is enough to find the rest.
 */
export function log(
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, Detail> = {},
): void {
  entryLog({ level, event, request: requestContext()?.id, details: fields });
}

/** The id of the request that this runs for, as the caller has it in X-Request-Id. */
export const requestId = (): string | undefined => requestContext()?.id;

/** Who is calling, for a limit of your own: an IP address. Undefined when it is not known. */
export const clientAddress = (): string | undefined => requestContext()?.address ?? undefined;

/** An error that the one who starts the server can do something about. It is said, without more. */
const isKnown = (err: unknown): err is Error =>
  err instanceof ConfigError || err instanceof DatabaseRefused || err instanceof Restoring;

/**
 * Starts the server: the service under /api, signing in under /auth, and the screens. What it
 * reads from the environment, and what it does when it is told to stop, is in docs/production.md
 * of vard-app. \`node src/main.ts --check\` only looks at the configuration and the database.
 */
export async function startServer(options: ServeOptions): Promise<RunningServer> {
  try {
    return await start(options);
  } catch (err) {
    if ((err as { code?: string })?.code === "EADDRINUSE") {
      const { port } = err as { port?: number };
      console.error(\`Port \${port} is in use by another program. Stop it, or set PORT to another one.\`);
      process.exit(1);
    }
    // Starting it again would not help, so the code is another than that of a crash.
    if (isKnown(err)) console.error(err.message);
    else entryLog({ level: "error", event: "uncaught", reason: "The server did not start.", error: err });
    await flushLog();
    return process.exit(isKnown(err) ? 78 : 1);
  }
}

/** Whether there is a database: SQLite takes an empty file for a new one. */
function hasTables(file: string): boolean {
  if (!existsSync(file) || statSync(file).size === 0) return false;
  const db = openToRead(file);
  try {
    return db.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get() !== undefined;
  } finally {
    db.close();
  }
}

function checkDatabaseFile({ mode, database }: ServerSettings): void {
  refuseRestoring(database);
  if (mode !== "production" || hasTables(database)) return;
  throw new ConfigError(
    \`There is no database at \${database}. If there should be one, the disk is not mounted or the path is wrong: do not go on. The first time, run: node gen/ops.ts create\`,
  );
}

/** "--check": everything a start looks at, and nothing is written. */
function check(settings: ServerSettings): void {
  const { database, mode, publicUrl, backupDir } = settings;
  console.log(\`The configuration is right: \${mode}, at \${publicUrl}, with backups \${backupDir ? \`in \${backupDir}\` : "off"}.\`);
  if (!hasTables(database)) {
    console.log(\`There is no database at \${database}. It is made when the server starts.\`);
    return;
  }
  const db = openToRead(database);
  try {
    addFunctions(db);
    if (isCurrent(db, doc, migrations)) console.log(\`\${database} fits this version.\`);
    else {
      console.log(
        \`\${database} is not of this version. Before this version starts, run: node gen/migrate.ts --status. It says whether the server makes the change by itself, or node gen/migrate.ts must.\`,
      );
    }
  } finally {
    db.close();
  }
}

/** Whether the app lets in a request that only says who it is from. Only asked in a trial. */
async function isFooled({ authenticate }: ServeOptions, app: App): Promise<boolean> {
  if (authenticate instanceof SignIn) return false;
  const read = app.system as unknown as Parameters<typeof authenticate>[1];
  const users = await app.system((tx) => tx.User.find({}, { limit: 1 }));
  const id = users[0]?.id ?? uuidv7();
  const clients = Object.entries<{ auth: string }>(doc.clients).filter(([, c]) => c.auth !== "none");
  for (const [client] of clients) {
    for (const role of doc.roles) {
      const headers = { "vard-dev-actor": JSON.stringify({ client, id, role }) };
      try {
        if (await authenticate({ method: "POST", path: "/views/trial", headers }, read)) return true;
      } catch {
        // Refused, which is right.
      }
    }
  }
  return false;
}

async function start(options: ServeOptions): Promise<RunningServer> {
  const trial = process.argv.includes("--trial");
  if (trial && !process.send) {
    console.error("--trial is only for: node gen/ops.ts trial");
    process.exit(2);
  }
  const { settings, problems } = serverSettings(SERVICE);
  const wrong = refusal([...problems, ...configProblems(options.config)]);
  if (wrong) throw wrong;
  const { mode, database } = settings;
  checkDatabaseFile(settings);
  if (process.argv.includes("--check")) {
    check(settings);
    process.exit(0);
  }
  write = createLog(mode === "production" ? "json" : "lines");

  const { config: _, setUp, developmentData, routes, background, onEvent, ...rest } = options;
  const db = openDatabase(database);
  const since = mode === "development" ? productionSince(db) : null;
  if (since !== null) {
    db.close();
    throw new ConfigError(
      \`\${database} has been used in production since \${since.slice(0, 10)}, and in development a request says itself who it is from. Remove DATABASE, or set it to another file. For a copy to develop with: node gen/ops.ts restore <backup>\`,
    );
  }
  const app: App = createApp({
    eventTimeout: EVENT_TIMEOUT,
    ...rest,
    // In a trial nothing may reach anybody outside.
    onEvent: onEvent && !trial ? (event) => onEvent(event, app) : undefined,
    db,
    prefix: "/api",
    log: entryLog,
    publicUrl: settings.publicUrl,
    developmentSignIn: mode === "development" && options.authenticate instanceof SignIn,
    maxUploads: UPLOADS,
  });
  await setUp?.(app);
  if (mode === "development") await developmentData?.(app);

  let isReady = () => false;
  const hono = addresses(app, () => isReady(), routes);
  const answer = getRequestListener((request, env) => hono.fetch(request, env));
  const server = await openServer({
    app,
    settings,
    log: entryLog,
    listener: (req, res, caller) => {
      // Who is calling is found already, with what is known about the proxies in front.
      callers.set(req, caller);
      return answer(req, res);
    },
    background: background && !trial ? () => background(app) : undefined,
    ops: trial ? null : fileURLToPath(new URL("./ops.ts", import.meta.url)),
    // The one who develops starts it again all the time.
    limits: mode === "production" ? {} : { stop: 2000, stopBody: 500, stopAnswer: 1000 },
  });
  isReady = server.ready;
  endWithProcess(server, entryLog);

  const running = {
    url: server.url,
    app,
    stop: async (reason?: string) => void (await server.stop(reason)),
  };
  if (trial) {
    const fooled = await isFooled(options, app);
    const signsIn = options.authenticate instanceof SignIn;
    process.send?.({ trial: "started", url: server.url, fooled, signsIn } satisfies TrialStarted);
    return running;
  }
  entryLog({
    level: "info",
    event: "started",
    reason: \`\${doc.service.name} is running at \${server.url}\`,
    details: { version: doc.service.version, port: server.port },
  });
  const events = Object.keys(doc.events ?? {});
  if (events.length && !onEvent) {
    entryLog({
      level: "warn",
      event: "events_kept",
      reason: \`Nobody gets the events \${events.join(", ")}: src/main.ts has no onEvent. They are kept in the database, and all of them are sent, in order, when it has one.\`,
    });
  }
  if (mode === "development") await sayWhoToBe(options, app);
  else if (app.auth && !app.auth.hasAccounts()) {
    const [someone] = await app.system((tx) => tx.User.find({}, { limit: 1 }));
    entryLog({ level: "warn", event: "no_accounts", reason: someone ? PEOPLE : NOBODY });
  }
  if (mode !== "production" && !existsSync(join(WEB, "index.html"))) {
    console.log(
      'The screens are not built, so only /api answers here. "npm run dev" shows them on http://localhost:5173, and "npm run build" builds them for this server.',
    );
  }
  return running;
}

const NOBODY = ${JSON.stringify(nobody)};
const PEOPLE = ${JSON.stringify(people)};

/** How to make a request in development. */
async function sayWhoToBe({ authenticate }: ServeOptions, app: App): Promise<void> {
  const [first] = await app.system((tx) => tx.User.find({}, { limit: 1 }));
  const signsIn = authenticate instanceof SignIn;
  if (signsIn) {
    console.log(
      "Sign-in for development is on: choose who to be at the top of the page, without a password.",
    );
  }
  if (!first) return;
  const actor = signsIn ? { id: first.id } : { client: ${JSON.stringify(parts.developer.client)}, id: first.id, role: ${JSON.stringify(parts.developer.role)} };
  console.log("A request without the screens says who it is from in a header:");
  console.log(\`  Vard-Dev-Actor: \${JSON.stringify(actor)}\`);
}

// --- Which address leads where --------------------------------------------------------------------

const callers = new WeakMap<object, string | null>();
const WEB = fileURLToPath(new URL("../dist/web", import.meta.url));
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function problem(err: Problem): Response {
  const { status, code, detail, errors, headers } = err;
  const context = requestContext();
  if (context) context.code = code;
  return new Response(
    JSON.stringify({ type: "about:blank", title: code, status, code, detail, errors }),
    {
      status,
      headers: {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
        ...headers,
      },
    },
  );
}
const nothingHere = () => problem(new Problem(404, "NotFound", "There is nothing at this address."));
const named = (name: string) => {
  const context = requestContext();
  if (context) context.route = name;
};

/**
 * The address of your own that answers, as it is written in \`routes\`. The screens answer every
 * address, so the last one that fits is seldom the right one.
 */
function ownAddress(c: Context): string | undefined {
  const paths = matchedRoutes(c)
    .map(({ path }) => path)
    .filter((path) => path !== "*" && path !== "/*");
  return paths.find((path) => !path.endsWith("*")) ?? paths.at(-1);
}

function addresses(app: App, ready: () => boolean, routes: ServeOptions["routes"]): Hono {
  const server = new Hono();

  // For what watches the server. "live" says that it answers, and a new start helps when it does
  // not. "ready" says that it can be used now.
  const health = (ok: boolean, more = {}) =>
    Response.json({ ok, ...more }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  server.use("/health/*", (_, next) => {
    named("health");
    return next();
  });
  server.get("/health/live", () => health(true));
  server.get("/health/ready", () => health(ready()));
  server.get("/health", () => health(ready(), { service: SERVICE }));
  server.all("/health/*", nothingHere);

  // Everything under /api is answered by the service, an address it does not have too. The screens
  // are of the same origin, so no other origin is let in.
  const service = (c: { req: { raw: Request }; env: unknown }) => {
    const { incoming } = c.env as { incoming: object };
    return app.fetch(c.req.raw, { incoming, caller: callers.get(incoming) ?? null });
  };
  server.all("/api", service);
  server.all("/api/*", service);
  if (app.auth) server.all("/auth/*", service);
  // Where older apps had their development sign-in. Who looks for it must not get a page.
  server.all("/dev/*", nothingHere);

  server.use("*", async (c, next) => {
    await next();
    const context = requestContext();
    if (context) context.route ??= ownAddress(c);
  });
  if (routes) {
    const before = server.routes.length;
    server.use(
      "*",
      bodyLimit({
        maxSize: OWN_LIMIT,
        onError: () => problem(new Problem(413, "PayloadTooLarge", "The body is too large.")),
      }),
    );
    routes(server, app);
    const taken = server.routes
      .slice(before)
      .find(({ path }) => (app.auth ? /^\\/(api|auth|health|dev)(\\/|$)/ : /^\\/(api|health|dev)(\\/|$)/).test(path));
    if (taken) {
      throw new ConfigError(
        \`routes in src/main.ts has the address \${taken.path}, which is never asked: the server answers everything there itself. Give it another beginning.\`,
      );
    }
  }

  server.get("*", async (c) => {
    named("screens");
    let path: string;
    try {
      path = decodeURIComponent(new URL(c.req.url).pathname);
    } catch {
      return nothingHere();
    }
    const target = resolve(WEB, path === "/" ? "index.html" : path.slice(1));
    const isFile = target.startsWith(WEB + sep) && existsSync(target) && statSync(target).isFile();
    // The address of a screen gets the page, which shows the screen. A file that is not there is
    // not there.
    const index = join(WEB, "index.html");
    const file = isFile ? target : extname(path) === "" && existsSync(index) ? index : null;
    if (file === null) return nothingHere();
    // Vite gives a file in assets a new name when what is in it changes.
    const forEver = /^\\/assets\\/.*-[\\w-]{8}\\.\\w+$/.test(path) && isFile;
    return new Response(Uint8Array.from(await readFile(file)), {
      headers: {
        "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
        "Cache-Control": forEver ? "public, max-age=31536000, immutable" : "no-cache",
      },
    });
  });
  server.notFound(nothingHere);
  server.onError((err, c) => {
    if (err instanceof Problem) return problem(err);
    if (err instanceof HTTPException) return err.getResponse();
    named(requestContext()?.route ?? ownAddress(c) ?? "unknown");
    entryLog({
      level: "error",
      event: "internal_error",
      request: requestContext()?.id,
      operation: requestContext()?.route,
      error: err,
    });
    return problem(new Problem(500, "InternalError", "Something went wrong."));
  });
  return server;
}
`;
}

/** gen/ops.ts. `health` loads nothing, since it is run again and again beside the server. */
export const opsFile = (
  header: string,
  madeBy: string,
): string => `${header}// The database of the app where it runs, and its backups: node gen/ops.ts --help
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args[0] === "health" && args.length === 1) {
  const given = process.env.HOST;
  const host = !given || given === "0.0.0.0" || given === "::" ? "127.0.0.1" : given;
  const at = \`http://\${host.includes(":") ? \`[\${host}]\` : host}:\${process.env.PORT || 3000}\`;
  try {
    const signal = AbortSignal.timeout(4000);
    const { status } = await fetch(\`\${at}/health/live\`, { signal });
    console.log(status === 200 ? "The server lives." : \`The server answered \${status}.\`);
    process.exitCode = status === 200 ? 0 : 1;
  } catch {
    console.error(\`The server does not answer at \${at}.\`);
    process.exitCode = 1;
  }
} else {
  // node:sqlite says that it is experimental, which is nothing to the one who runs this.
  const warn = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: never[]) => {
    if (!String(warning).includes("SQLite")) warn.call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  const { opsCommand } = await import("./runtime/ops-cli.ts");
  const doc = JSON.parse(readFileSync(new URL("./vard.json", import.meta.url), "utf8"));
  const root = fileURLToPath(new URL("../", import.meta.url));
  process.exitCode = await opsCommand({ doc, root, made_by: ${madeBy}, args });
}
`;

/** The first src/config.ts: nothing, and how to add something. */
export const CONFIG_DRAFT = `import { defineConfig } from "../gen/runtime/config.ts";

// What the app needs from outside, such as the key of a mail service. This file is yours: vard-app
// wrote it once. The server does not start when one of them is missing or wrong, and says which.
// Use it as config.MAIL_KEY, in src/ports.ts for example. Never read process.env for it: a secret
// is taken out of the log only when it is declared here.
//
// kind: "text", "secret", "url", "int" or "bool". A variable can have a \`default\`, or be
// \`optional: true\`. MAIL_KEY_FILE can name a file that holds the value instead. A secret must have
// 16 characters or more where others use the app, or the server does not start.
export const config = defineConfig({
  // MAIL_KEY: { kind: "secret", about: "the key of the mail service" },
});
`;

/** The first src/main.ts. `users` is the body of a function that makes users to try with. */
export function mainDraft(doc: Doc, users: string): string {
  const hasPorts = Object.keys(doc.ports ?? {}).length > 0;
  return `import { startServer } from "../gen/server.ts";
import { authenticate } from "./auth.ts";
import { config } from "./config.ts";
${hasPorts ? 'import { ports } from "./ports.ts";\n' : ""}
// What the server of this app is given. This file is yours: vard-app wrote it once. The server
// itself is in gen/server.ts, and its type says what else it takes: addresses of your own, work
// at each start, and work beside the requests, such as commands at their times.
//
// PORT, HOST, DATABASE, PUBLIC_URL, BACKUP_DIR, BACKUP_KEEP and TRUST_PROXY are read by the server.
// How to run it for others: node_modules/vard-app/docs/production.md.
await startServer({
  config,
  authenticate,${hasPorts ? "\n  ports," : ""}
  // Only with "npm run dev", and never where others use the app.
  developmentData: async (vard) => {
${users}
  },
  // Events are stored with the changes, and are kept as long as there is no onEvent here. Write it
  // when somebody is to get them, and not before: it is given every event that is kept, and one it
  // does nothing with is done. They come one at a time and in order. Throw to get an event again:
  // the ones after it wait. It can come twice, so let that do no harm. One may take 30 seconds:
  // give what you call a limit, as in fetch(url, { signal: AbortSignal.timeout(10_000) }). Do not
  // log the payload: it can have personal data in it. See "Ports" in AGENTS.md.
  // onEvent: async (event, vard) => { ... },
});
`;
}
