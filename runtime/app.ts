// The HTTP protocol of vard/1: chapter 4 of the standard.
import type { IncomingMessage, ServerResponse } from "node:http";
import { commandInput, entityFields, entityRelations, parseValue } from "vard-format";
import { callerCanUse } from "./caller.ts";
import { checkKey, during, runCommand, settle, startLife, storedRows } from "./commands.ts";
import {
  type Caller,
  canEverAllow,
  createCtx,
  fieldReadable,
  outSql,
  policySql,
} from "./conditions.ts";
import { isFilename, SIGNATURES, systemFiles, systemPorts } from "./files.ts";
import { TAKEN, TAKEN_FIELD } from "./messages.ts";
import { createRuntime, type Runtime, type RuntimeOptions, storageProblem } from "./runtime.ts";
import { addStartOptions, decodeRow, presentOption, q, toDb } from "./schema.ts";
import { type Job, runAsSystem, type Schedule, schedule } from "./system.ts";
import {
  compareText,
  invalid,
  isObject,
  Problem,
  parseFields,
  parseInput,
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
}

/** Reads at most one byte more than `limit`, to know that there was more. */
export type ReadBody = (limit: number) => Promise<{ body: Uint8Array; truncated: boolean }>;

/** What `ReadBody` throws when the sender went away. Nobody gets the answer, and it is no error here. */
export const bodyStopped = () =>
  new Problem(400, "BadRequest", "The connection was closed before the whole body had come.");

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
   */
  authenticate: (
    request: Request,
    read: ReadStored,
  ) => Credentials | null | Promise<Credentials | null>;
  /** Comes before every address, for example `/api`. */
  prefix?: string;
  /**
   * Adds the test hooks of the conformance tests. They open the whole database, and let any
   * request say who it comes from. Never use this in production.
   */
  conformance?: boolean;
}

export interface App {
  /**
   * Answers one request, without a network. With `readBody` the body is read when it is needed,
   * and not at all for an upload from someone who may not use the command.
   */
  call(request: Request, readBody?: ReadBody): Promise<Response>;
  /** For `http.createServer`. */
  handle(req: IncomingMessage, res: ServerResponse): void;
  /** Maximum accepted request body size in bytes for a route, or `null` if unknown. */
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
  /** The ports, for `onEvent`: with the input only. They are called outside every transaction. */
  ports: Record<string, any>;
  /** Runs such commands at their times. Call it once, when the application starts. */
  schedule(jobs: Job[]): Schedule;
  runtime: Runtime;
}

const JSON_LIMIT = 1_048_576;
const mediaType = (req: Request) =>
  (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();

export function createApp(options: AppOptions): App {
  const rt = createRuntime(options);
  const { doc } = rt;
  const prefix = (options.prefix ?? "").replace(/\/$/, "");
  let fixedNow: string | null = null;

  // --- Callers ----------------------------------------------------------------------------------

  const SYSTEM = { id: null, role: null, kind: "system" };
  const everything = () => ({ read: true, create: true, update: true, delete: true }) as const;

  /** Stored rows for reading, at a time when no command has changes that are not saved. */
  const read: ReadStored = (work) =>
    rt.exclusive(() => {
      const caller = { actor: SYSTEM, client: "system", now: rt.now() };
      const life = startLife("authenticate", false);
      const tx = storedRows(rt, caller, "authenticate", () => ({ read: true }), life);
      return settle(rt, life, () => work(tx));
    });

  function system<T>(work: (tx: any, files: any) => T): Promise<T> {
    return rt.exclusive(async () => {
      const caller = { actor: SYSTEM, client: "system", now: fixedNow ?? rt.now() };
      const life = startLife("The application", true);
      await rt.whenFree(() => rt.db.exec("BEGIN IMMEDIATE"));
      try {
        const result = work(
          storedRows(rt, caller, "The application", everything, life),
          during(rt, life, "files.", systemFiles(rt, caller.now)),
        );
        if (result instanceof Promise) {
          // What it still does fails, and nobody waits for it.
          result.catch(() => {});
          throw new Error("The work of system must not be async: it is one transaction.");
        }
        rt.db.exec("COMMIT");
        return result;
      } catch (err) {
        if (rt.db.isTransaction) rt.db.exec("ROLLBACK");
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
    } else credentials = await options.authenticate(req, read);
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
    // "For every caller that is not anonymous, actor.id is the id of a User row."
    // In the queue, so that it is not read from what a running command has not saved.
    const sql = `SELECT 1 AS "found" FROM "User" WHERE "id" = :id`;
    if (!(await rt.exclusive(() => rt.get(sql, { id: id.value })))) {
      throw unknownCaller(
        "info",
        `The caller ${id.value} is not a row in User. authenticate must return the id of a stored User.`,
      );
    }
    if (!clients.includes(credentials.client)) {
      throw new Problem(403, "ClientNotAllowed", "This client cannot use this.");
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
    return rt.exclusive(() => ok(reading(() => runView(rt, caller, name, body))));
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
    return rt.exclusive(() => ok(reading(() => callerCanUse(rt, caller, clients, body))));
  }

  /** Every question in `work` sees the same stored rows, also when another process is writing. */
  function reading<T>(work: () => T): T {
    rt.db.exec("BEGIN");
    try {
      return work();
    } finally {
      if (rt.db.isTransaction) rt.db.exec("COMMIT");
    }
  }

  async function command(req: Request, name: string): Promise<Response> {
    const def = doc.commands[name];
    const parse = jsonBody(req);
    const caller = await authenticate(req, def.clients);
    const key = req.headers["idempotency-key"];
    checkKey(def, key);
    const input = parseInput(doc, commandInput(doc, name) as any, parse(), caller.now);
    return rt.exclusive(async () => {
      const reply = await runCommand(rt, caller, name, key, input);
      return ok(reply.json, reply.replayed ? { "Idempotent-Replayed": "true" } : {});
    });
  }

  // --- Options ----------------------------------------------------------------------------------

  async function optionsEndpoint(req: Request, setName: string, action?: string) {
    const set = doc.choice_sets[setName];
    const parse = jsonBody(req);
    const caller = await authenticate(req, set.clients);
    const manages = set.managed_by_roles.includes(caller.actor.role);
    const body = parse();
    const work = () => {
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
    return rt.exclusive(() => rt.whenFree(work));
  }

  // --- Files ------------------------------------------------------------------------------------

  async function upload(
    req: Request,
    readBody: () => Promise<void>,
    commandName: string,
    inputName: string,
  ): Promise<Response> {
    const def = doc.commands[commandName];
    const rule = def.input[inputName].file;
    const caller = await authenticate(req, def.clients);
    if (caller.actor.kind === "anonymous") throw new Problem(401, "Unauthorized", "Sign in first.");
    if (!canEverAllow(createCtx(doc, caller), def.access)) {
      throw new Problem(403, "Forbidden", "You cannot do this.");
    }
    // Everything above needs only the headers: a stranger cannot make the server hold a file.
    await readBody();
    const bytes = Buffer.from(req.body ?? []);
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
    return rt.exclusive(() => rt.whenFree(store));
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
    return rt.exclusive((): Response => {
      const c = createCtx(doc, caller);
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
    });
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
              const v = given[name] ?? (fields[name].array ? [] : null);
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

  /** Does a request. An operation with `callerFirst` reads the body itself, with `readBody`. */
  type Run = (req: Request, readBody: () => Promise<void>) => Promise<Response>;

  /** The operation behind an address, and how large a body it accepts. */
  function route(method: string, path: string): { limit: number; run: Run; callerFirst?: boolean } {
    let parts: string[];
    try {
      parts = path.split("/").slice(1).map(decodeURIComponent);
    } catch {
      parts = [];
    }
    const [area, ...rest] = parts as [string, ...string[]];
    const one = rest.length === 1;
    const only = (wanted: string, run: Run, limit = JSON_LIMIT) => {
      if (method !== wanted) throw new Problem(405, "MethodNotAllowed", `Use ${wanted}.`);
      return { limit, run };
    };
    if (options.conformance && area === "_conformance" && one) {
      return { limit: 64 * JSON_LIMIT, run: (req) => conformance(req, rest[0]!) };
    }
    if (area === "caller" && rest.length === 0) return only("POST", whoCalls);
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
        const run: Run = (req, readBody) => upload(req, readBody, rest[0]!, rest[1]!);
        return { ...only("POST", run, input.file.max_bytes), callerFirst: true };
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
    const { status, code, detail, errors } = problem as Problem;
    return {
      status,
      headers: { "Content-Type": "application/problem+json", "Cache-Control": "no-store" },
      json: { type: "about:blank", title: code, status, code, detail, errors },
    };
  }

  function call(req: Request, readBody?: ReadBody): Promise<Response> {
    // Thrown, and not answered: the one who is told is the author of the handler.
    rt.refuseInside();
    return answer(req, readBody);
  }

  async function answer(given: Request, readBody?: ReadBody): Promise<Response> {
    const req = { ...given };
    try {
      const operation = route(req.method, req.path);
      const read = async () => {
        if (readBody) Object.assign(req, await readBody(operation.limit));
      };
      if (!operation.callerFirst) await read();
      return await operation.run(req, read);
    } catch (err) {
      return failure(err, `${req.method} ${req.path}`);
    }
  }

  function handle(req: IncomingMessage, res: ServerResponse): void {
    void (async () => {
      const url = (req.url ?? "/").split("?")[0]!;
      const method = req.method ?? "GET";
      const headers: Record<string, string | undefined> = {};
      for (const [name, value] of Object.entries(req.headers)) {
        headers[name] = Array.isArray(value) ? value.join(", ") : value;
      }
      const readBody: ReadBody = async (limit) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        try {
          for await (const chunk of req) {
            if (truncated) continue;
            size += chunk.length;
            if (size > limit) truncated = true;
            else chunks.push(chunk);
          }
        } catch {
          throw bodyStopped();
        }
        return { body: truncated ? Buffer.alloc(0) : Buffer.concat(chunks), truncated };
      };
      // An address outside the prefix is one that no operation has.
      const inside = !prefix || url.startsWith(`${prefix}/`);
      const path = inside ? url.slice(prefix.length) : "";
      const reply = await answer({ method, path, headers }, readBody);
      // What was not read is thrown away as it comes, and is never held. A connection that is closed
      // while the sender is still sending would take the answer with it.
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
    runtime: rt,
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
