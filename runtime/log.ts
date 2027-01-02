// What the server writes about itself: one entry for each request, and for each thing that went
// wrong. docs/production.md of vard-app says what is in an entry, and what never is.
import { AsyncLocalStorage } from "node:async_hooks";
import { inspect } from "node:util";

export type Detail = string | number | boolean | null;

export interface LogEntry {
  level: "info" | "warn" | "error";
  /**
   * `internal_error`, `command_timeout`, `not_found`, `event_delivery_failed`,
   * `scheduled_run_failed`, `late_use` when a handler uses its `ctx` after the command has ended,
   * and `unknown_caller` when what `authenticate` gave names no client, role or user of the
   * service. `invariant_broken` and `row_refused` are information: a row broke a rule, and
   * `reason` names the invariant or the fields. The caller is only told of the inputs they sent.
   *
   * `database_migrated` when the server changed the tables as it started, and
   * `database_changed` when somebody else changed them under a server that is running: it must be
   * started again.
   *
   * From sign-in, with `user_id` and `address`: `signed_in`, `sign_in_failed`, `sign_in_limited`,
   * `signed_out`, `password_changed`, `link_made`, `link_used`, `account_closed` and `no_role`.
   * `unknown_address`, `wrong_public_url` and `key_as_user` are mistakes in how the app is set up. An entry
   * never has a password, a session or a link.
   *
   * From `startServer`: `request`, `started`, `stopping`, `stopped`, `stop_forced`, `not_ready`,
   * `overloaded`, `proxy_not_counted`, `no_accounts`, `events_kept`, `backup_made`, `backup_failed`, `uncaught`.
   */
  event: string;
  /** The name of what was asked for, such as `command note.create`. Never an address. */
  operation?: string;
  /** Why, for the developer. Never sent to the caller. */
  reason?: string;
  error?: unknown;
  /** The user that the entry is about. */
  user_id?: string;
  /** The manager who did it, when it is about another user. */
  by?: string;
  /** The address of the caller, when it is known. */
  address?: string | null;
  /** The id of the request it happened in, as the answer has it in `X-Request-Id`. */
  request?: string;
  /** Anything else, one value each. */
  details?: Record<string, Detail>;
}

// --- The request that is being answered ---------------------------------------------------------

export interface RequestContext {
  id: string;
  /** What was asked for, by name: `view note.list`. */
  route?: string;
  client?: string;
  role?: string;
  /** The code of an answer that is an error. */
  code?: string;
  /** Who calls, for limits. It is not in the entry of a request. */
  address?: string | null;
  /** The body may take long to arrive: it is a file. */
  slowBody?: boolean;
}

const current = new AsyncLocalStorage<RequestContext>();

/** The request that this code runs for, when there is one. */
export const requestContext = (): RequestContext | undefined => current.getStore();
export const inRequest = <T>(context: RequestContext, work: () => T): T =>
  current.run(context, work);
/** For work that a request only happened to start. */
export const outsideRequest = <T>(work: () => T): T => current.exit(work);

// --- Secrets ------------------------------------------------------------------------------------

interface Secret {
  value: string;
  name: string;
  /** The same value as `inspect` and JSON write it, when that is another text. */
  written: RegExp | null;
}
const secrets = new Map<string, Secret>();

/**
 * A secret of several lines, or with a quote or a backslash in it, is another text once an object
 * has been written out: with \\n for a line break, one line for each part, and a backslash before
 * what needs one. An error inside an object has its lines moved to the right.
 */
function writtenAs(value: string): RegExp | null {
  if (!/[\\'"`\p{Cc}]/u.test(value)) return null;
  const quote = "['\"`]";
  const named: Record<string, string> = {
    "\n": "n",
    "\r": "r",
    "\t": "t",
    "\b": "b",
    "\f": "f",
    "\v": "v",
  };
  const parts = value.match(/\\+|[\s\S]/g)!.map((part) => {
    if (part.startsWith("\\")) return `\\\\{${part.length},}`;
    if (/['"`]/.test(part)) return `\\\\*${part}`;
    if (!/\p{Cc}/u.test(part)) return part.replace(/[$()*+.?[\]^{|}/-]/g, "\\$&");
    const code = part.charCodeAt(0).toString(16).padStart(2, "0");
    const forms = [
      `\\x${code}`,
      `\\\\+(?:x${code.toUpperCase()}|u00${code}${named[part] ? `|${named[part]}` : ""})`,
    ];
    if (part !== "\n") return `(?:${forms.join("|")})`;
    return `(?:\\n[ \\t]*|${forms[1]}(?:${quote} \\+\\n\\s*${quote})?)`;
  });
  return new RegExp(parts.join(""), "g");
}

/** From now on the log has `[NAME]` where it would have had this value. */
export function hideSecret(name: string, value: string): void {
  // Something very short would be found everywhere, and is no secret.
  if (value.length >= 6 && secrets.get(value)?.name !== name) {
    secrets.set(value, { value, name, written: writtenAs(value) });
  }
}

function clean(text: string): string {
  const found: { from: number; to: number; name: string }[] = [];
  for (const { value, name, written } of secrets.values()) {
    if (written) {
      written.lastIndex = 0;
      for (let hit = written.exec(text); hit; hit = written.exec(text)) {
        found.push({ from: hit.index, to: hit.index + hit[0].length, name });
        written.lastIndex = hit.index + 1;
      }
      continue;
    }
    for (let from = text.indexOf(value); from >= 0; from = text.indexOf(value, from + 1)) {
      found.push({ from, to: from + value.length, name });
    }
  }
  // All are found before any is taken out: one secret can be a part of another, or begin in it,
  // and what is left of that one would then not be known again.
  found.sort((a, b) => a.from - b.from || b.to - a.to);
  let out = "";
  let end = 0;
  for (const { from, to, name } of found) {
    if (to <= end) continue;
    out += `${text.slice(end, Math.max(from, end))}[${name}]`;
    end = to;
  }
  return out + text.slice(end);
}

// --- Entries ------------------------------------------------------------------------------------

const MOST = 20_000;

/** Anything as text. It is cut after the secrets are taken out, so that none is left in half. */
const written = (value: unknown) => inspect(value, { depth: 3, maxStringLength: null });

/** An error with everything it knows: its name, message, stack and causes, five deep. */
export function describeError(error: unknown, depth = 5): Record<string, unknown> {
  const text = (value: unknown) => clean(String(value)).slice(0, MOST);
  if (!(error instanceof Error)) {
    return { message: text(typeof error === "string" ? error : written(error)) };
  }
  const { code, errcode } = error as { code?: unknown; errcode?: unknown };
  const errors = (error as { errors?: unknown }).errors;
  return {
    name: text(error.name),
    message: text(error.message),
    stack: text(error.stack ?? ""),
    ...(typeof code === "string" || typeof code === "number" ? { code: clean(`${code}`) } : {}),
    ...(typeof errcode === "number" ? { errcode } : {}),
    ...(depth > 1 && error.cause !== undefined
      ? { cause: describeError(error.cause, depth - 1) }
      : {}),
    ...(depth > 1 && error instanceof AggregateError && Array.isArray(errors)
      ? { errors: errors.slice(0, 10).map((one) => describeError(one, depth - 1)) }
      : {}),
  };
}

/** One line of JSON. What a program reads. */
function asJson(entry: LogEntry, now: Date): string {
  const { level, event, request, error, details, ...rest } = entry;
  const values = Object.entries({ ...details, ...rest }).flatMap(([name, value]) =>
    value === undefined ? [] : [[name, typeof value === "string" ? clean(value) : value]],
  );
  const own = {
    time: now.toISOString(),
    level,
    event,
    ...(request === undefined ? {} : { request }),
  };
  // `own` twice: first in the line, and never what a detail of the same name says.
  return JSON.stringify({
    ...own,
    ...Object.fromEntries(values),
    ...own,
    ...(error === undefined ? {} : { error: describeError(error) }),
  });
}

/** A line for a person. */
function asLine(entry: LogEntry, now: Date): string {
  const time = now.toTimeString().slice(0, 8);
  const { event, details = {}, reason, operation, error, user_id, address, request } = entry;
  if (event === "request") {
    const { method, route, status, code, client, role, ms } = details;
    const who = client ? ` (${[client, role].filter(Boolean).join(", ")})` : "";
    return `${time} ${method} ${route} ${status}${code ? ` ${code}` : ""} ${ms} ms${who}`;
  }
  const level = entry.level === "info" ? "" : `${entry.level}: `;
  const more = Object.entries({ ...details, operation, user_id, address, request })
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([name, value]) => `${name} ${value}`);
  const head = `${time} ${level}${event}${more.length ? ` (${more.join(", ")})` : ""}`;
  const lines = [reason === undefined ? head : `${head}: ${reason}`];
  for (let e = error as Error | undefined; e !== undefined && lines.length < 6; ) {
    lines.push(
      `${lines.length > 1 ? "Caused by: " : ""}${e instanceof Error ? (e.stack ?? e.message) : written(e)}`,
    );
    e = e instanceof Error ? (e.cause as Error | undefined) : undefined;
  }
  return clean(lines.join("\n"));
}

/** Writes entries to stdout: as JSON for a program, or as lines for a person. */
export function createLog(format: "json" | "lines"): (entry: LogEntry) => void {
  // When nobody reads the output any more, an error about that must not become another entry.
  if (!process.stdout.listeners("error").includes(nothing)) process.stdout.on("error", nothing);
  return (entry) => {
    const now = new Date();
    process.stdout.write(`${format === "json" ? asJson(entry, now) : asLine(entry, now)}\n`);
  };
}
const nothing = () => {};

/** Waits until what is written has left the process, and not for ever. */
export function flushLog(): Promise<void> {
  return new Promise((done) => {
    const late = setTimeout(done, 1000);
    process.stdout.write("", () => {
      clearTimeout(late);
      done();
    });
  });
}
