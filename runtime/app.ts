// The HTTP protocol of vard/1: chapter 4 of the standard.
import type { IncomingMessage, ServerResponse } from "node:http";
import { commandInput, entityFields, entityRelations, parseValue } from "vard-format";
import { AUTH_LIMIT, type Auth, type OpenSignIn, openSignIn, SignIn } from "./auth.ts";
import { callerCanUse } from "./caller.ts";
import {
  CommandTimeout,
  checkKey,
  during,
  runCommand,
  settle,
  startLife,
  storedRows,
} from "./commands.ts";
import {
  type Caller,
  canEverAllow,
  createCtx,
  fieldReadable,
  outSql,
  policySql,
} from "./conditions.ts";
import { isFilename, SIGNATURES, systemFiles, systemPorts } from "./files.ts";
import { requestContext } from "./log.ts";
import { TAKEN, TAKEN_FIELD } from "./messages.ts";
import { createRuntime, type Runtime, type RuntimeOptions, storageProblem } from "./runtime.ts";
import { addStartOptions, decodeRow, presentOption, q, toDb } from "./schema.ts";
import { type Job, runAsSystem, type Schedule, schedule } from "./system.ts";
import {
  compareText,
  invalid,
  isObject,
  own,
  Problem,
  parseFields,
  parseInput,
  shown,
  UNKNOWN_TYPE,
  uuidv7,
} from "./util.ts";
import { runView } from "./views.ts";

export interface Request {
  method: string;
  /** The path after the prefix, without the query. */
  path: string;
  /** Header names in lower case. */
  headers: Record<string, string | undefined>;
  body?: Uint8Array;
  /** True when the body was cut off because it was larger than the operation accepts. */
  truncated?: boolean;
  /**
   * Reads the body, and not more of it than this. Given instead of `body` by a server: a file is
   * then read only when it is known who sends it. An `authenticate` that needs the body of an
   * upload, to check a signature of it, calls this. It can be called more than once.
   */
  read?(limit: number): Promise<{ body: Uint8Array; truncated: boolean }>;
  /**
   * The address of the caller, as the connection has it. Sign-in counts attempts for it. A server
   * that finds the address in `X-Forwarded-For`, because it knows its proxy, gives that one here
   * and takes the header away.
   */
  remote?: string;
}

export interface Response {
  status: number;
  headers: Record<string, string>;
  json?: unknown;
  bytes?: Uint8Array;
}

/** Who a request comes from. `null` means that it has no credentials. */
export interface Credentials {
  client: string;
  /** The id of the caller's `User` row. */
  id: string;
  role: string;
}

/** The stored rows of an entity, without policies, for reading. */
export type StoredReads = Record<
  string,
  Record<"get" | "find" | "count" | "sum", (...args: any[]) => any>
>;

/** Reads stored rows, when no command is running. */
export type ReadStored = <T>(work: (tx: any) => T) => Promise<T>;

export interface AppOptions extends RuntimeOptions {
  /**
   * Finds out who is calling. Return `null` when the request has no credentials, and throw
   * `new Problem(401, "Unauthorized", ...)` when they are not valid. `read` gives the stored
   * rows, for a session, a key or the role of a user that is kept there. The request of an upload
   * has no `body` here: it is read when the caller is known, and may use the command.
   *
   * A `SignIn` does all of it, and answers the addresses under `/auth`: see auth.ts.
   */
  authenticate:
    | ((request: Request, read: ReadStored) => Credentials | null | Promise<Credentials | null>)
    | SignIn;
  /** With a `SignIn`: where people reach the app. Default: http://localhost:3000. */
  publicUrl?: string;
  /**
   * FOR DEVELOPMENT ONLY, with a `SignIn`: a request from this machine says itself who it is from.
   */
  developmentSignIn?: boolean;
  /** Comes before every address, for example `/api`. */
  prefix?: string;
  /** How many files may be held in memory at once, while they arrive. Default: any number. */
  maxUploads?: number;
  /**
   * Adds the test hooks of the conformance tests. They open the whole database, and let any
   * request say who it comes from. Never use this in production.
   */
  conformance?: boolean;
}

type Authenticate = (
  request: Request,
  read: ReadStored,
) => Credentials | null | Promise<Credentials | null>;

export interface App {
  /**
   * Answers one request, without a network. With a `read` in it the body is read when it is needed,
   * and not at all for an upload from someone who may not use the command.
   */
  call(request: Request): Promise<Response>;
  /** For `http.createServer`. */
  handle(req: IncomingMessage, res: ServerResponse): void;
  /** How many bytes of a body an address takes, or `null` when there is no such address. */
  bodyLimit(method: string, path: string): number | null;
  /**
   * Reads and writes stored rows as the application itself: without a caller, without policies
   * and outside a command. For what no command can do, such as making the first user when the
   * service is set up. Everything it writes is stored together, or not at all when it throws.
   * Never give it anything a request has sent without checking it first. `files` reads the content
   * of stored files, and makes new ones.
   */
  system<T>(work: (tx: any, files: any) => T): Promise<T>;
  /**
   * Runs a command as the application itself, and gives its output. Only a command that lists no
   * client can be run so. It throws a `Problem` when the command is refused, with its `code`.
   */
  run(command: string, input?: unknown, options?: { key?: string }): Promise<any>;
  /** The ports, for `onEvent`: with the input only. They are called outside every transaction, with files as they are saved. */
  ports: Record<string, any>;
  /** Runs such commands at their times. Call it once, when the application starts. */
  schedule(jobs: Job[]): Schedule;
  /**
   * False when somebody has changed the tables since the server started. Every request is then
   * answered 503, and only a new start helps: let the health check fail.
   */
  databaseFits(): boolean;
  /**
   * Answers a request under `/auth`, with its whole path. Null without a `SignIn`: then the
   * addresses there are the application's own.
   */
  answerAuth: ((request: Request) => Promise<Response>) | null;
  /** What the application can do with sign-in. Null without a `SignIn`. */
  auth: Auth | null;
  runtime: Runtime;
}

const JSON_LIMIT = 1_048_576;
const mediaType = (req: Request) =>
  (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();

export function createApp(options: AppOptions): App {
  if (process.env.NODE_ENV === "production") {
    if (process.env.VARD_DEV_AUTH === "1") {
      throw new Error(
        "VARD_DEV_AUTH=1 lets every request say itself who it is from, and NODE_ENV is production. Remove VARD_DEV_AUTH.",
      );
    }
    if (options.conformance) {
      throw new Error(
        "conformance: true opens the whole database to every request, and NODE_ENV is production. It is only for the tests of the standard.",
      );
    }
  }
  const rt = createRuntime(options);
  const { doc } = rt;
  const prefix = (options.prefix ?? "").replace(/\/$/, "");
  let fixedNow: string | null = null;
  const signIn = options.authenticate instanceof SignIn ? options.authenticate : null;
  const ownAuthenticate = signIn ? null : (options.authenticate as Authenticate);
  if (signIn && options.conformance) {
    throw new Error(
      "conformance: true lets a request say who it is from, so it cannot be used with defineSignIn.",
    );
  }
  if (signIn && `${prefix}/`.startsWith("/auth/")) {
    throw new Error(`The prefix ${prefix} is where sign-in answers. Give the service another one.`);
  }
  if (!signIn && options.developmentSignIn) {
    throw new Error(
      "developmentSignIn needs a sign-in made by defineSignIn. A function of your own decides itself who is calling.",
    );
  }

  // --- Callers ----------------------------------------------------------------------------------

  const SYSTEM = { id: null, role: null, kind: "system" };
  const everything = () => ({ read: true, create: true, update: true, delete: true }) as const;

  /** Stored rows for reading, at a time when no command has changes that are not saved. */
  const read: ReadStored = (work) =>
    rt.exclusive(() => {
      const caller = { actor: SYSTEM, client: "system", now: rt.now() };
      const life = startLife("authenticate", false);
      const tx = storedRows(rt, caller, "authenticate", () => ({ read: true }), life);
      return rt.transaction("read", () => settle(rt, life, () => work(tx)));
    });

  const opened: OpenSignIn | null = signIn && openSignIn(rt, signIn, options, read);
  const identify = opened?.authenticate ?? ((req: Request) => ownAuthenticate!(req, read));

  function system<T>(work: (tx: any, files: any) => T): Promise<T> {
    return rt.exclusive(async () => {
      const caller = { actor: SYSTEM, client: "system", now: fixedNow ?? rt.now() };
      const life = startLife("The application", true);
      try {
        return await rt.transaction("write", () => {
          const result = work(
            storedRows(rt, caller, "The application", everything, life),
            during(rt, life, "files.", systemFiles(rt, caller.now)),
          );
          if (result instanceof Promise) {
            // What it still does fails, and nobody waits for it.
            result.catch(() => {});
            throw new Error("The work of system must not be async: it is one transaction.");
          }
          return result;
        });
      } catch (err) {
        throw storageProblem(err) ?? err;
      } finally {
        life.ended = true;
      }
    });
  }

  /** What authenticate gave names something the service does not have. Only the log says what. */
  function unknownCaller(level: "info" | "error", reason: string): Problem {
    rt.log({ level, event: "unknown_caller", reason });
    return new Problem(401, "Unauthorized", "Unknown caller.");
  }

  /** Who is calling. `clients` are those that the operation lists. */
  async function authenticate(req: Request, clients: string[]): Promise<Caller> {
    const now = fixedNow ?? rt.now();
    let credentials: Credentials | null;
    if (options.conformance) {
      const header = req.headers["vard-conformance-actor"];
      try {
        credentials = header === undefined ? null : JSON.parse(header);
      } catch {
        throw new Problem(401, "Unauthorized", "Unknown caller.");
      }
    } else credentials = await identify(req);
    // What authenticate gives is checked like everything else from outside.
    if (credentials !== null && !isObject(credentials)) {
      throw unknownCaller("error", "authenticate must return null or { client, id, role }.");
    }
    if (credentials === null) {
      const anonymous = clients.find((c) => doc.clients[c]?.auth === "none");
      if (!anonymous) throw new Problem(401, "Unauthorized", "Sign in first.");
      const context = requestContext();
      if (context) context.client = anonymous;
      return { actor: { id: null, role: null, kind: "anonymous" }, client: anonymous, now };
    }
    const client = own<any>(doc.clients, credentials.client);
    const id = parseValue({ type: "uuid" }, credentials.id);
    if (!client) {
      const names = Object.keys(doc.clients).join(", ");
      throw unknownCaller(
        "error",
        `authenticate returned the client ${shown(credentials.client)}. The service has: ${names}.`,
      );
    }
    if (client.auth === "none") {
      throw unknownCaller(
        "error",
        `authenticate returned the client ${shown(credentials.client)}, which is for callers who are not signed in. Return null for them.`,
      );
    }
    if (!doc.roles.includes(credentials.role)) {
      throw unknownCaller(
        "error",
        `authenticate returned the role ${shown(credentials.role)}. The service has: ${doc.roles.join(", ")}.`,
      );
    }
    if (!id.ok) {
      throw unknownCaller(
        "error",
        `authenticate returned the id ${shown(credentials.id)}. It must be the id of a User row.`,
      );
    }
    // "For every caller that is not anonymous, actor.id is the id of a User row."
    // In the queue, so that it is not read from what a running command has not saved.
    const sql = `SELECT 1 AS "found" FROM "User" WHERE "id" = :id`;
    const find = () => rt.get(sql, { id: id.value });
    if (!(await rt.exclusive(() => rt.transaction("read", find)))) {
      throw unknownCaller(
        "info",
        `The caller, with the id ${shown(id.value)}, is not a row in User. authenticate must return the id of a stored User.`,
      );
    }
    if (!clients.includes(credentials.client)) {
      throw new Problem(403, "ClientNotAllowed", "This client cannot use this.");
    }
    const context = requestContext();
    if (context) Object.assign(context, { client: credentials.client, role: credentials.role });
    const actor = { id: id.value as string, role: credentials.role, kind: client.actor_kind };
    return { actor, client: credentials.client, now };
  }

  /**
   * The caller as they are stored now, inside the transaction of what they asked for. A request
   * can have waited behind another since it was let in, and a change of a role holds from when it
   * is stored. What an `authenticate` of the app itself has said is not asked for again.
   */
  function asStored(req: Request, caller: Caller): Caller {
    if (!opened || caller.actor.kind === "anonymous") return caller;
    const role = opened.roleNow(req);
    if (role === undefined || role === caller.actor.role) return caller;
    const context = requestContext();
    if (context) context.role = role;
    return { ...caller, actor: { ...caller.actor, role } };
  }

  /** Checks the content type now, and reads the body when asked, as the order of checks needs. */
  function jsonBody(req: Request): () => Record<string, any> {
    if (mediaType(req) !== "application/json") {
      throw new Problem(415, "UnsupportedMediaType", "Send application/json.");
    }
    return () => {
      if (req.truncated) throw new Problem(413, "PayloadTooLarge", "The body is too large.");
      try {
        const value = JSON.parse(UTF8.decode(req.body));
        if (isObject(value)) return value;
      } catch {}
      throw new Problem(400, "BadRequest", "The body must be a JSON object in UTF-8.");
    };
  }

  // --- Views and commands -----------------------------------------------------------------------

  async function view(req: Request, name: string): Promise<Response> {
    const parse = jsonBody(req);
    const caller = await authenticate(req, doc.views[name].clients);
    const body = parse();
    const run = () => ok(runView(rt, asStored(req, caller), name, body));
    return rt.exclusive(() => rt.transaction("read", run));
  }

  /** What the caller can use. It is about every operation, so no client is refused. */
  async function whoCalls(req: Request): Promise<Response> {
    const parse = jsonBody(req);
    const all = Object.keys(doc.clients);
    const caller = await authenticate(req, all);
    const anonymous = caller.actor.kind === "anonymous";
    const clients = anonymous
      ? all.filter((name) => doc.clients[name].auth === "none")
      : [caller.client];
    const body = parse();
    // Every check sees the same stored rows, also when another process is writing.
    return rt.exclusive(() =>
      rt.transaction("read", () => ok(callerCanUse(rt, asStored(req, caller), clients, body))),
    );
  }

  async function command(req: Request, name: string): Promise<Response> {
    const def = doc.commands[name];
    const parse = jsonBody(req);
    const caller = await authenticate(req, def.clients);
    const key = req.headers["idempotency-key"];
    checkKey(def, key);
    const input = parseInput(doc, commandInput(doc, name) as any, parse(), caller.now);
    const reply = await rt.exclusive(() =>
      runCommand(rt, caller, name, key, input, () => asStored(req, caller)),
    );
    return ok(reply.json, reply.replayed ? { "Idempotent-Replayed": "true" } : {});
  }

  // --- Options ----------------------------------------------------------------------------------

  async function optionsEndpoint(req: Request, setName: string, action?: string) {
    const set = doc.choice_sets[setName];
    const parse = jsonBody(req);
    const caller = await authenticate(req, set.clients);
    const body = parse();
    const work = () => {
      const manages = set.managed_by_roles.includes(asStored(req, caller).actor.role);
      if (action === undefined) {
        const fields = { include_archived: { type: "bool", default: false } };
        const { include_archived } = parseFields(doc, fields, body, caller.now);
        if (include_archived && !manages) {
          throw new Problem(403, "Forbidden", "You cannot see archived options.");
        }
        const sql = `SELECT * FROM "_vard_options" WHERE "set_name" = :set${include_archived ? "" : ` AND "active" = 1`}`;
        const items = rt
          .all(sql, { set: setName })
          .map(presentOption)
          .sort((a, b) => a.sort_order - b.sort_order || compareText(a.key, b.key));
        return ok({ items });
      }
      if (!manages) throw new Problem(403, "Forbidden", "You cannot change these options.");
      const label = { type: "string", constraints: { min_len: 1, max_len: 200 } };
      const color = { type: "string", nullable: true, optional: true };
      const sort_order = { type: "int", optional: true };
      const find = (id: string) =>
        rt.get(`SELECT * FROM "_vard_options" WHERE "id" = :id AND "set_name" = :set`, {
          id,
          set: setName,
        });
      if (action === "create") {
        const key = { type: "string", constraints: { pattern: "[a-z][a-z0-9_]*", max_len: 60 } };
        const v = parseFields(doc, { key, label, color, sort_order }, body, caller.now);
        const id = uuidv7();
        try {
          rt.run(
            `INSERT INTO "_vard_options" ("id", "set_name", "key", "label", "color", "sort_order") VALUES (:id, :set, :key, :label, :color, :sort_order)`,
            {
              id,
              set: setName,
              key: v.key,
              label: v.label,
              color: v.color ?? null,
              sort_order: v.sort_order ?? 0,
            },
          );
        } catch (err: any) {
          if (err?.errcode !== 2067) throw err;
          throw new Problem(409, "UniqueConflict", TAKEN, [
            { field: "key", message: TAKEN_FIELD, rule: "unique" },
          ]);
        }
        return ok({ data: presentOption(find(id)!) });
      }
      const fields = {
        id: { type: "uuid" },
        label: { ...label, optional: true },
        color,
        sort_order,
        active: { type: "bool", optional: true },
      };
      const { id, ...changes } = parseFields(doc, fields, body, caller.now);
      if (!find(id)) throw new Problem(404, "NotFound", "There is no such option.");
      const names = Object.keys(changes);
      if (names.length) {
        const values = names.map((name) => [
          name,
          name === "active" ? Number(changes[name]) : changes[name],
        ]);
        rt.run(
          `UPDATE "_vard_options" SET ${names.map((name) => `${q(name)} = :${name}`).join(", ")} WHERE "id" = :id`,
          { ...Object.fromEntries(values), id },
        );
      }
      return ok({ data: presentOption(find(id)!) });
    };
    return rt.exclusive(() => rt.transaction(action === undefined ? "read" : "write", work));
  }

  // --- Files ------------------------------------------------------------------------------------

  let uploads = 0;

  async function upload(req: Request, commandName: string, inputName: string): Promise<Response> {
    const def = doc.commands[commandName];
    const rule = def.input[inputName].file;
    const caller = await authenticate(req, def.clients);
    if (caller.actor.kind === "anonymous") throw new Problem(401, "Unauthorized", "Sign in first.");
    const mayEver = (caller: Caller) => {
      if (canEverAllow(createCtx(doc, caller), def.access)) return;
      throw new Problem(403, "Forbidden", "You cannot do this.");
    };
    mayEver(caller);
    // Everything above needs only the headers: a stranger cannot make the server hold a file.
    if (uploads >= (options.maxUploads ?? Number.POSITIVE_INFINITY)) throw overloaded();
    uploads += 1;
    try {
      const whole = req.read ? { ...req, ...(await req.read(rule.max_bytes)) } : req;
      // The file can have been long on its way.
      const still = () => mayEver(asStored(req, caller));
      return await storeUpload(whole, caller, commandName, inputName, rule, still);
    } finally {
      uploads -= 1;
    }
  }

  async function storeUpload(
    req: Request,
    caller: Caller,
    commandName: string,
    inputName: string,
    rule: any,
    still: () => void,
  ): Promise<Response> {
    const body = req.body ?? new Uint8Array();
    const bytes = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    if (req.truncated || bytes.length > rule.max_bytes) {
      throw new Problem(413, "FileTooLarge", `At most ${rule.max_bytes} bytes.`);
    }
    const declared = mediaType(req) || UNKNOWN_TYPE;
    const detected = SIGNATURES.find(([, test]) => test(bytes))?.[0];
    const checked = SIGNATURES.some(([type]) => type === declared) || detected !== undefined;
    const accepted = rule.accept.includes("*/*") || rule.accept.includes(declared);
    if (bytes.length === 0) throw new Problem(422, "InvalidFile", "The file is empty.");
    if (!accepted) throw new Problem(422, "InvalidFile", `Accepts ${rule.accept.join(", ")}.`);
    if (checked && detected !== declared) {
      throw new Problem(422, "InvalidFile", `The content is not ${declared}.`);
    }
    let filename = "";
    try {
      filename = decodeURIComponent(req.headers["vard-filename"] ?? "");
    } catch {}
    if (!isFilename(filename)) {
      const rule = req.headers["vard-filename"] ? "value" : "required";
      throw invalid([{ field: "Vard-Filename", message: "Must be a file name.", rule }]);
    }
    const id = uuidv7();
    const store = () => {
      still();
      rt.run(
        `INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "owner_id", "client", "command", "input", "created_at") VALUES (:id, :content, :filename, :type, :size, :owner, :client, :command, :input, :now)`,
        {
          id,
          content: bytes,
          filename,
          type: declared,
          size: bytes.length,
          owner: caller.actor.id,
          client: caller.client,
          command: commandName,
          input: inputName,
          now: caller.now,
        },
      );
      const json = { file: id, filename, content_type: declared, size: bytes.length };
      return { status: 201, headers: JSON_HEADERS, json };
    };
    return rt.exclusive(() => rt.transaction("write", store));
  }

  /** Whether a view returns the field, also through an include. */
  const shows = (node: any, from: string, entity: string, field: string): boolean =>
    (from === entity && node.fields.includes(field)) ||
    Object.entries<any>(node.include ?? {}).some(([name, include]) => {
      const { target } = entityRelations(doc, from)[name] as any;
      return target !== undefined && shows(include, target, entity, field);
    });

  async function download(req: Request, entity: string, id: string, field: string) {
    const clients = Object.values<any>(doc.views)
      .filter((v) => shows(v, v.from, entity, field))
      .flatMap((v) => v.clients as string[]);
    const caller = await authenticate(req, clients);
    const known = parseValue({ type: "uuid" }, id);
    if (!known.ok) throw new Problem(404, "NotFound", "There is no such file.");
    const load = (): Response => {
      const c = createCtx(doc, asStored(req, caller));
      const rows = { row: { alias: "t0", entity } };
      const row = policySql(c, doc.entities[entity].visibility.row, { known: c.base, rows });
      const cell = fieldReadable(c, entity, "t0", field);
      const sql = `SELECT f."content", f."content_type", f."filename" FROM ${q(entity)} AS t0 JOIN "_vard_files" AS f ON f."id" = t0.${q(field)} WHERE t0."id" = ${c.binder.bind(known.value)} AND ${outSql(row)} AND ${outSql(cell)}`;
      const file = rt.get(sql, c.binder.params);
      if (!file) throw new Problem(404, "NotFound", "There is no such file.");
      return {
        status: 200,
        bytes: file.content,
        headers: {
          "Content-Type": file.content_type || UNKNOWN_TYPE,
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      };
    };
    return rt.exclusive(() => rt.transaction("read", load));
  }

  // --- Test hooks -------------------------------------------------------------------------------

  function conformance(req: Request, action: string): Promise<Response> {
    return rt.exclusive((): Response => {
      const tables = Object.keys(doc.entities);
      if (action === "reset" && req.method === "POST") {
        const seed = JSON.parse(Buffer.from(req.body ?? []).toString("utf8") || "{}");
        fixedNow = seed.now ?? "2026-01-01T00:00:00.000Z";
        // Rows are stored as they are, in any order, so references are not checked meanwhile.
        rt.db.exec("PRAGMA foreign_keys = OFF; BEGIN;");
        for (const t of [
          ...tables,
          "_vard_options",
          "_vard_files",
          "_vard_events",
          "_vard_replies",
        ]) {
          rt.db.exec(`DELETE FROM ${q(t)};`);
        }
        for (const entity of tables) {
          const fields = entityFields(doc, entity) as Record<string, any>;
          const names = Object.keys(fields);
          const sql = `INSERT INTO ${q(entity)} (${names.map(q).join(", ")}) VALUES (${names.map((_, i) => `:v${i}`).join(", ")})`;
          for (const given of seed.rows?.[entity] ?? []) {
            const values = names.map((name) => {
              const v = own<any>(given, name) ?? (fields[name].array ? [] : null);
              if (!isObject(v) || v.content_base64 === undefined) return toDb(fields[name], v);
              const content = Buffer.from(v.content_base64, "base64");
              const id = uuidv7();
              rt.run(
                `INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "attached", "created_at") VALUES (:id, :content, :filename, :type, :size, 1, :now)`,
                {
                  id,
                  content,
                  filename: v.filename,
                  type: v.content_type,
                  size: content.length,
                  now: fixedNow,
                },
              );
              return id;
            });
            rt.run(sql, Object.fromEntries(values.map((v, i) => [`v${i}`, v])));
          }
        }
        for (const o of seed.options ?? []) {
          rt.run(
            `INSERT INTO "_vard_options" ("id", "set_name", "key", "label", "color", "sort_order", "active") VALUES (:id, :set, :key, :label, :color, :sort_order, :active)`,
            {
              id: o.id,
              set: o.set,
              key: o.key,
              label: o.label,
              color: o.color ?? null,
              sort_order: o.sort_order ?? 0,
              active: Number(o.active ?? true),
            },
          );
        }
        addStartOptions(rt.db, doc);
        rt.db.exec("COMMIT; PRAGMA foreign_keys = ON;");
        return { status: 204, headers: {} };
      }
      if (action === "now" && req.method === "POST") {
        fixedNow = JSON.parse(Buffer.from(req.body ?? []).toString("utf8")).now;
        return { status: 204, headers: {} };
      }
      if (action === "state" && req.method === "GET") {
        const rows: Record<string, any[]> = {};
        for (const entity of tables) {
          const fields = entityFields(doc, entity) as Record<string, any>;
          rows[entity] = rt.all(`SELECT * FROM ${q(entity)} ORDER BY "id"`).map((raw) => {
            const row = decodeRow(doc, entity, raw);
            for (const [name, def] of Object.entries(fields)) {
              if (def.type === "file") row[name] = rt.files.describe(row[name]);
            }
            return row;
          });
        }
        const events = rt
          .all(`SELECT "name", "payload" FROM "_vard_events" ORDER BY "seq"`)
          .map((e) => ({ name: e.name, payload: JSON.parse(e.payload) }));
        return ok({ rows, events });
      }
      throw new Problem(404, "UnknownOperation", "There is nothing at this address.");
    });
  }

  // --- Addresses --------------------------------------------------------------------------------

  interface Operation {
    /** What the log calls it. It has no id and no file name in it. */
    name: string;
    limit: number;
    /** It reads the body itself, when it knows who sends it. */
    reads?: true;
    run: (req: Request) => Promise<Response>;
  }

  /** The operation behind an address, and how large a body it accepts. */
  function route(method: string, path: string): Operation {
    let parts: string[];
    try {
      parts = path.split("/").slice(1).map(decodeURIComponent);
    } catch {
      parts = [];
    }
    const [area, ...rest] = parts as [string, ...string[]];
    const one = rest.length === 1;
    const only = (
      wanted: string,
      name: string,
      run: (req: Request) => Promise<Response>,
      more: { limit?: number; reads?: true } = {},
    ): Operation => {
      const context = requestContext();
      if (context) context.route = name;
      if (method !== wanted) throw new Problem(405, "MethodNotAllowed", `Use ${wanted}.`);
      return { name, limit: JSON_LIMIT, run, ...more };
    };
    if (options.conformance && area === "_conformance" && one) {
      const run = (req: Request) => conformance(req, rest[0]!);
      return { name: "conformance", limit: 64 * JSON_LIMIT, run };
    }
    if (area === "caller" && rest.length === 0) return only("POST", "caller", whoCalls);
    if (area === "views" && one && Object.hasOwn(doc.views, rest[0]!)) {
      return only("POST", `view ${rest[0]}`, (req) => view(req, rest[0]!));
    }
    if (area === "commands" && one && Object.hasOwn(doc.commands, rest[0]!)) {
      return only("POST", `command ${rest[0]}`, (req) => command(req, rest[0]!));
    }
    if (area === "options" && Object.hasOwn(doc.choice_sets ?? {}, rest[0] ?? "")) {
      if (one || (rest.length === 2 && ["create", "update"].includes(rest[1]!))) {
        return only("POST", `options ${rest.join(" ")}`, (req) =>
          optionsEndpoint(req, rest[0]!, rest[1]),
        );
      }
    }
    if (area === "files" && rest.length === 2) {
      const input = own<any>(own<any>(doc.commands, rest[0]!)?.input, rest[1]!);
      if (input?.type === "file") {
        const context = requestContext();
        if (context) context.slowBody = true;
        const run = (req: Request) => upload(req, rest[0]!, rest[1]!);
        const limit = input.file.max_bytes;
        return only("POST", `upload ${rest[0]} ${rest[1]}`, run, { limit, reads: true });
      }
    }
    if (area === "files" && rest.length === 3) {
      const entity = own<any>(doc.entities, rest[0]!);
      if (own<any>(entity?.fields, rest[2]!)?.type === "file") {
        return only("GET", `download ${rest[0]}.${rest[2]}`, (req) =>
          download(req, rest[0]!, rest[1]!, rest[2]!),
        );
      }
    }
    throw new Problem(404, "UnknownOperation", "There is nothing at this address.");
  }

  function failure(err: unknown, operation: string): Response {
    let problem = err;
    if (!(problem instanceof Problem)) {
      // The answer must not reveal what happened. The log is for the developer.
      const event = err instanceof CommandTimeout ? "command_timeout" : "internal_error";
      rt.log({ level: "error", event, operation, error: err });
      problem = new Problem(500, "InternalError", "Something went wrong.");
    }
    const { status, code, detail, errors, headers } = problem as Problem;
    const context = requestContext();
    if (context) context.code = code;
    return {
      status,
      headers: {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
        ...headers,
      },
      json: { type: "about:blank", title: code, status, code, detail, errors },
    };
  }

  /** The request with its body, which is read here unless the operation does it itself. */
  async function withBody(req: Request, limit: number): Promise<Request> {
    if (!req.read || req.method === "GET" || req.method === "HEAD") return req;
    return { ...req, ...(await req.read(limit)) };
  }

  function call(req: Request): Promise<Response> {
    // Thrown, and not answered: the one who is told is the author of the handler.
    rt.refuseInside();
    return answer(req);
  }

  async function answer(req: Request): Promise<Response> {
    let name = "unknown";
    try {
      const operation = route(req.method, req.path);
      name = operation.name;
      return await operation.run(operation.reads ? req : await withBody(req, operation.limit));
    } catch (err) {
      return failure(err, name);
    }
  }

  const answerAuth =
    opened &&
    (async (req: Request): Promise<Response> => {
      const part = req.path.slice("/auth/".length);
      const name = `auth ${opened.addresses.includes(part) ? part : "unknown"}`;
      const context = requestContext();
      if (context) context.route = name;
      try {
        return await opened.answer(await withBody(req, AUTH_LIMIT));
      } catch (err) {
        return failure(err, name);
      }
    });

  function handle(req: IncomingMessage, res: ServerResponse): void {
    void (async () => {
      const url = (req.url ?? "/").split("?")[0]!;
      const method = req.method ?? "GET";
      const headers: Record<string, string | undefined> = {};
      for (const [name, value] of Object.entries(req.headers)) {
        headers[name] = Array.isArray(value) ? value.join(", ") : value;
      }
      const auth = answerAuth && url.startsWith("/auth/") ? answerAuth : null;
      const reply =
        !auth && prefix && !url.startsWith(`${prefix}/`)
          ? failure(
              new Problem(404, "UnknownOperation", "There is nothing at this address."),
              "unknown",
            )
          : await (auth ?? answer)({
              method,
              path: auth ? url : url.slice(prefix.length),
              headers,
              // The connection is kept when the reading stops, so that there is one to answer on.
              read: bodyReader(req.iterator({ destroyOnReturn: false })),
              remote: req.socket.remoteAddress,
            });
      req.resume();
      const body =
        reply.bytes ?? (reply.json === undefined ? undefined : JSON.stringify(reply.json));
      res.writeHead(reply.status, reply.headers).end(body);
    })();
  }

  function bodyLimit(method: string, path: string): number | null {
    try {
      return route(method, path).limit;
    } catch {
      return null;
    }
  }

  const now = () => fixedNow ?? rt.now();
  return {
    call,
    handle,
    bodyLimit,
    system,
    run: (name, input, { key } = {}) => runAsSystem(rt, now, name, input, key),
    ports: systemPorts(rt, now),
    schedule: (jobs) => schedule(rt, now, jobs),
    databaseFits: rt.databaseFits,
    answerAuth,
    auth: opened?.auth ?? null,
    runtime: rt,
  };
}

/** For a server that has too much to do. The caller can try again. */
export const overloaded = () =>
  new Problem(
    503,
    "Overloaded",
    "The service has too much to do now. Try again soon.",
    undefined,
    undefined,
    {
      "Retry-After": "1",
    },
  );

/**
 * Reads a body a piece at a time, and keeps at most one byte more than the limit, to know that
 * there was more. A body that did not arrive whole is the caller's mistake, or their network.
 */
export function bodyReader(source: AsyncIterable<Uint8Array> | null): NonNullable<Request["read"]> {
  let done: Promise<{ body: Uint8Array; truncated: boolean }> | undefined;
  const read = async (limit: number) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for await (const chunk of source ?? []) {
        size += chunk.byteLength;
        if (size > limit) return { body: new Uint8Array(), truncated: true };
        chunks.push(chunk);
      }
    } catch {
      throw new Problem(400, "BadRequest", "The body did not arrive whole.");
    }
    return { body: Buffer.concat(chunks), truncated: false };
  };
  return (limit) => {
    done ??= read(limit);
    return done;
  };
}

/** A byte that is not UTF-8 is refused, and a byte order mark is not passed over: it is no JSON. */
const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const ok = (json: unknown, headers: Record<string, string> = {}): Response => ({
  status: 200,
  headers: { ...JSON_HEADERS, ...headers },
  json,
});

export { Problem };
