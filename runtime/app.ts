// The HTTP protocol of vard/1: chapter 4 of the standard.
import type { IncomingMessage, ServerResponse } from "node:http";
import { commandInput, entityFields, entityRelations, parseValue } from "vard-format";
import { AUTH_LIMIT, type Auth, type OpenSignIn, openSignIn, SignIn } from "./auth.ts";
import { checkKey, runCommand, storedRows } from "./commands.ts";
import {
  type Caller,
  canEverAllow,
  createCtx,
  fieldReadable,
  outSql,
  policySql,
} from "./conditions.ts";
import { createRuntime, type Runtime, type RuntimeOptions, storageProblem } from "./runtime.ts";
import { decodeRow, q, toDb } from "./schema.ts";
import { compareText, invalid, isObject, Problem, parseFields, uuidv7 } from "./util.ts";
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
   * rows, for a session, a key or the role of a user that is kept there.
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
  /** Answers one request, without a network. */
  call(request: Request): Promise<Response>;
  /** For `http.createServer`. */
  handle(req: IncomingMessage, res: ServerResponse): void;
  /** Maximum accepted request body size in bytes for a route, or `null` if unknown. */
  bodyLimit(method: string, path: string): number | null;
  /**
   * Reads and writes stored rows as the application itself: without a caller, without policies
   * and outside a command. For what no command can do, such as making the first user when the
   * service is set up. Everything it writes is stored together, or not at all when it throws.
   * Never give it anything a request has sent without checking it first.
   */
  system<T>(work: (tx: any) => T): Promise<T>;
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

const SIGNATURES: [string, (b: Buffer) => boolean][] = [
  ["image/jpeg", (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))],
  ["image/png", (b) => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))],
  ["image/gif", (b) => /^GIF8[79]a/.test(b.subarray(0, 6).toString("latin1"))],
  [
    "image/webp",
    (b) =>
      b.subarray(0, 4).toString("latin1") === "RIFF" &&
      b.subarray(8, 12).toString("latin1") === "WEBP",
  ],
  ["application/pdf", (b) => b.subarray(0, 5).toString("latin1") === "%PDF-"],
];

const JSON_LIMIT = 1_048_576;
const mediaType = (req: Request) =>
  (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();

export function createApp(options: AppOptions): App {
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
      const tx = storedRows(rt, caller, "authenticate", () => ({ read: true }));
      return rt.transaction("read", () => work(tx));
    });

  const opened: OpenSignIn | null = signIn && openSignIn(rt, signIn, options, read);
  const identify = opened?.authenticate ?? ((req: Request) => ownAuthenticate!(req, read));

  function system<T>(work: (tx: any) => T): Promise<T> {
    return rt.exclusive(async () => {
      const caller = { actor: SYSTEM, client: "system", now: fixedNow ?? rt.now() };
      try {
        return await rt.transaction("write", () => {
          const result = work(storedRows(rt, caller, "The application", everything));
          if (result instanceof Promise) {
            throw new Error("The work of system must not be async: it is one transaction.");
          }
          return result;
        });
      } catch (err) {
        throw storageProblem(err) ?? err;
      }
    });
  }

  /** What authenticate gave names something the service does not have. Only the log says what. */
  function unknownCaller(level: "info" | "error", reason: string): Problem {
    rt.log({ level, event: "unknown_caller", reason });
    return new Problem(401, "Unauthorized", "Unknown caller.");
  }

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
      return { actor: { id: null, role: null, kind: "anonymous" }, client: anonymous, now };
    }
    const client = Object.hasOwn(doc.clients, credentials.client)
      ? doc.clients[credentials.client]
      : undefined;
    const id = parseValue({ type: "uuid" }, credentials.id);
    const said = (value: unknown) => JSON.stringify(value) ?? "nothing";
    if (!client) {
      const names = Object.keys(doc.clients).join(", ");
      throw unknownCaller(
        "error",
        `authenticate returned the client ${said(credentials.client)}. The service has: ${names}.`,
      );
    }
    if (client.auth === "none") {
      throw unknownCaller(
        "error",
        `authenticate returned the client ${said(credentials.client)}, which is for callers who are not signed in. Return null for them.`,
      );
    }
    if (!doc.roles.includes(credentials.role)) {
      throw unknownCaller(
        "error",
        `authenticate returned the role ${said(credentials.role)}. The service has: ${doc.roles.join(", ")}.`,
      );
    }
    if (!id.ok) {
      throw unknownCaller(
        "error",
        `authenticate returned the id ${said(credentials.id)}. It must be the id of a User row.`,
      );
    }
    if (!clients.includes(credentials.client)) {
      throw new Problem(403, "ClientNotAllowed", "This client cannot use this.");
    }
    // "For every caller that is not anonymous, actor.id is the id of a User row."
    const stored = await rt.exclusive(() =>
      rt.transaction("read", () =>
        rt.get(`SELECT 1 AS "found" FROM "User" WHERE "id" = :id`, { id: id.value }),
      ),
    );
    if (!stored) {
      throw unknownCaller(
        "info",
        `The caller ${id.value} is not a row in User. authenticate must return the id of a stored User.`,
      );
    }
    const actor = { id: id.value as string, role: credentials.role, kind: client.actor_kind };
    return { actor, client: credentials.client, now };
  }

  /** Checks the content type now, and reads the body when asked, as the order of checks needs. */
  function jsonBody(req: Request): () => Record<string, any> {
    if (mediaType(req) !== "application/json") {
      throw new Problem(415, "UnsupportedMediaType", "Send application/json.");
    }
    return () => {
      if (req.truncated) throw new Problem(413, "PayloadTooLarge", "The body is too large.");
      try {
        const value = JSON.parse(Buffer.from(req.body ?? []).toString("utf8"));
        if (isObject(value)) return value;
      } catch {}
      throw new Problem(400, "BadRequest", "The body must be a JSON object.");
    };
  }

  // --- Views and commands -----------------------------------------------------------------------

  async function view(req: Request, name: string): Promise<Response> {
    const parse = jsonBody(req);
    const caller = await authenticate(req, doc.views[name].clients);
    const body = parse();
    return rt.exclusive(() => rt.transaction("read", () => ok(runView(rt, caller, name, body))));
  }

  async function command(req: Request, name: string): Promise<Response> {
    const def = doc.commands[name];
    const parse = jsonBody(req);
    const caller = await authenticate(req, def.clients);
    const key = req.headers["idempotency-key"];
    checkKey(def, key);
    const input = parseFields(doc, commandInput(doc, name) as any, parse());
    const reply = await rt.exclusive(() => runCommand(rt, caller, name, key, input));
    void rt.deliverEvents();
    return ok(reply.json, reply.replayed ? { "Idempotent-Replayed": "true" } : {});
  }

  // --- Options ----------------------------------------------------------------------------------

  const showOption = (o: any) => ({
    id: o.id,
    key: o.key,
    label: o.label,
    color: o.color ?? null,
    sort_order: o.sort_order,
    active: Boolean(o.active),
  });

  async function optionsEndpoint(req: Request, setName: string, action?: string) {
    const set = doc.choice_sets[setName];
    const parse = jsonBody(req);
    const caller = await authenticate(req, set.clients);
    const manages = set.managed_by_roles.includes(caller.actor.role);
    const body = parse();
    const answer = () => {
      if (action === undefined) {
        const fields = { include_archived: { type: "bool", default: false } };
        const { include_archived } = parseFields(doc, fields, body);
        if (include_archived && !manages) {
          throw new Problem(403, "Forbidden", "You cannot see archived options.");
        }
        const sql = `SELECT * FROM "_vard_options" WHERE "set_name" = :set${include_archived ? "" : ` AND "active" = 1`}`;
        const items = rt
          .all(sql, { set: setName })
          .map(showOption)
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
        const v = parseFields(doc, { key, label, color, sort_order }, body);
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
          throw new Problem(409, "UniqueConflict", "The key is already in use.");
        }
        return ok({ data: showOption(find(id)) });
      }
      const fields = {
        id: { type: "uuid" },
        label: { ...label, optional: true },
        color,
        sort_order,
        active: { type: "bool", optional: true },
      };
      const { id, ...changes } = parseFields(doc, fields, body);
      if (!find(id)) throw new Problem(404, "NotFound", "There is no such option.");
      for (const [name, value] of Object.entries(changes)) {
        rt.run(`UPDATE "_vard_options" SET ${q(name)} = :value WHERE "id" = :id`, {
          id,
          value: typeof value === "boolean" ? Number(value) : value,
        });
      }
      return ok({ data: showOption(find(id)) });
    };
    return rt.exclusive(() => rt.transaction(action === undefined ? "read" : "write", answer));
  }

  // --- Files ------------------------------------------------------------------------------------

  async function upload(req: Request, commandName: string, inputName: string): Promise<Response> {
    const def = doc.commands[commandName];
    const rule = def.input[inputName].file;
    const caller = await authenticate(req, def.clients);
    if (caller.actor.kind === "anonymous") throw new Problem(401, "Unauthorized", "Sign in first.");
    if (!canEverAllow(createCtx(doc, caller), def.access)) {
      throw new Problem(403, "Forbidden", "You cannot do this.");
    }
    const bytes = Buffer.from(req.body ?? []);
    if (req.truncated || bytes.length > rule.max_bytes) {
      throw new Problem(413, "FileTooLarge", `At most ${rule.max_bytes} bytes.`);
    }
    const declared = mediaType(req);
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
    if (!filename || Array.from(filename).length > 255 || /[/\\\p{Cc}]/u.test(filename)) {
      throw invalid([{ field: "Vard-Filename", message: "Must be a file name." }]);
    }
    const id = uuidv7();
    const store = () => {
      rt.run(
        `INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "owner_id", "command", "input", "created_at") VALUES (:id, :content, :filename, :type, :size, :owner, :command, :input, :now)`,
        {
          id,
          content: bytes,
          filename,
          type: declared,
          size: bytes.length,
          owner: caller.actor.id,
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
    const load = (): Response => {
      const c = createCtx(doc, caller);
      const rows = { row: { alias: "t0", entity } };
      const row = policySql(c, doc.entities[entity].visibility.row, { known: c.base, rows });
      const cell = fieldReadable(c, entity, "t0", field);
      const sql = `SELECT f."content", f."content_type", f."filename" FROM ${q(entity)} AS t0 JOIN "_vard_files" AS f ON f."id" = t0.${q(field)} WHERE t0."id" = ${c.binder.bind(id)} AND ${outSql(row)} AND ${outSql(cell)}`;
      const file = rt.get(sql, c.binder.params);
      if (!file) throw new Problem(404, "NotFound", "There is no such file.");
      return {
        status: 200,
        bytes: file.content,
        headers: {
          "Content-Type": file.content_type,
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
              const v = given[name] ?? null;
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
        rt.db.exec("COMMIT; PRAGMA foreign_keys = ON;");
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

  /** The operation behind an address, and how large a body it accepts. */
  function route(
    method: string,
    path: string,
  ): { limit: number; run: (req: Request) => Promise<Response> } {
    let parts: string[];
    try {
      parts = path.split("/").slice(1).map(decodeURIComponent);
    } catch {
      parts = [];
    }
    const [area, ...rest] = parts as [string, ...string[]];
    const one = rest.length === 1;
    const only = (wanted: string, run: (req: Request) => Promise<Response>, limit = JSON_LIMIT) => {
      if (method !== wanted) throw new Problem(405, "MethodNotAllowed", `Use ${wanted}.`);
      return { limit, run };
    };
    if (options.conformance && area === "_conformance" && one) {
      return { limit: 64 * JSON_LIMIT, run: (req) => conformance(req, rest[0]!) };
    }
    if (area === "views" && one && Object.hasOwn(doc.views, rest[0]!)) {
      return only("POST", (req) => view(req, rest[0]!));
    }
    if (area === "commands" && one && Object.hasOwn(doc.commands, rest[0]!)) {
      return only("POST", (req) => command(req, rest[0]!));
    }
    if (area === "options" && Object.hasOwn(doc.choice_sets ?? {}, rest[0] ?? "")) {
      if (one || (rest.length === 2 && ["create", "update"].includes(rest[1]!))) {
        return only("POST", (req) => optionsEndpoint(req, rest[0]!, rest[1]));
      }
    }
    if (area === "files" && rest.length === 2) {
      const input = Object.hasOwn(doc.commands, rest[0]!)
        ? doc.commands[rest[0]!].input?.[rest[1]!]
        : undefined;
      if (input?.type === "file") {
        return only("POST", (req) => upload(req, rest[0]!, rest[1]!), input.file.max_bytes);
      }
    }
    if (area === "files" && rest.length === 3) {
      const entity = Object.hasOwn(doc.entities, rest[0]!) ? doc.entities[rest[0]!] : undefined;
      if (entity?.fields[rest[2]!]?.type === "file") {
        return only("GET", (req) => download(req, rest[0]!, rest[1]!, rest[2]!));
      }
    }
    throw new Problem(404, "UnknownOperation", "There is nothing at this address.");
  }

  function failure(err: unknown, operation: string): Response {
    let problem = err;
    if (!(problem instanceof Problem)) {
      // The answer must not reveal what happened. The log is for the developer.
      rt.log({ level: "error", event: "internal_error", operation, error: err });
      problem = new Problem(500, "InternalError", "Something went wrong.");
    }
    const { status, code, detail, errors, headers } = problem as Problem;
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

  async function call(req: Request): Promise<Response> {
    try {
      return await route(req.method, req.path).run(req);
    } catch (err) {
      return failure(err, `${req.method} ${req.path}`);
    }
  }

  const answerAuth =
    opened &&
    (async (req: Request): Promise<Response> => {
      try {
        return await opened.answer(req);
      } catch (err) {
        return failure(err, `${req.method} ${req.path}`);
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
      let reply: Response;
      try {
        const auth = answerAuth && url.startsWith("/auth/") ? answerAuth : null;
        if (!auth && prefix && !url.startsWith(`${prefix}/`)) {
          throw new Problem(404, "UnknownOperation", "There is nothing at this address.");
        }
        const path = auth ? url : url.slice(prefix.length);
        const operation = auth ? { limit: AUTH_LIMIT, run: auth } : route(method, path);
        // Read at most one byte more than the operation accepts, to know that there was more.
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        for await (const chunk of req) {
          if (truncated) continue;
          size += chunk.length;
          if (size > operation.limit + 1) truncated = true;
          else chunks.push(chunk);
        }
        truncated ||= size > operation.limit;
        reply = await operation.run({
          method,
          path,
          headers,
          body: Buffer.concat(chunks),
          truncated,
          remote: req.socket.remoteAddress,
        });
      } catch (err) {
        req.resume();
        reply = failure(err, `${method} ${url}`);
      }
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

  return {
    call,
    handle,
    bodyLimit,
    system,
    databaseFits: rt.databaseFits,
    answerAuth,
    auth: opened?.auth ?? null,
    runtime: rt,
  };
}

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const ok = (json: unknown, headers: Record<string, string> = {}): Response => ({
  status: 200,
  headers: { ...JSON_HEADERS, ...headers },
  json,
});

export { Problem };
