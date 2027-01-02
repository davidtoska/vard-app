// The server around an app: what every answer has, how much is taken on at once, and how it all
// ends. Which address leads where is in gen/server.ts.
import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { type App, overloaded, Problem } from "./app.ts";
import { addressIn, isLoopback, isLoopbackHost, place } from "./auth.ts";
import { automaticBackups } from "./backup.ts";
import type { ServerSettings } from "./config.ts";
import { flushLog, inRequest, type LogEntry, type RequestContext } from "./log.ts";
import { uuidv7 } from "./util.ts";

/** How much the server takes. A test gives less. */
export interface Limits {
  /** Requests at once. */
  requests: number;
  /**
   * Of those, from one address, that wait for the caller and not for the server. Above it the
   * oldest of them gives its place to a new request, when every place is taken.
   */
  held: number;
  /** For the first lines of a request to arrive, in milliseconds. */
  headers: number;
  /** For a body that is not a file to arrive, in milliseconds. */
  body: number;
  /** Without one byte of an answer that the caller has taken, in milliseconds. */
  answer: number;
  /** That another process has kept this one from writing, before the server is not ready. */
  locked: number;
  /** Requests that wait on one connection, for the answer to the one before them. */
  waiting: number;
  /** For the requests that run when the server is told to stop, in milliseconds. */
  stop: number;
  /** Of that, for a body that is not a file and has not arrived yet. */
  stopBody: number;
  /** Of that, without one byte of an answer that the caller has taken. */
  stopAnswer: number;
}
export const LIMITS: Limits = {
  requests: 200,
  held: 10,
  headers: 10_000,
  body: 30_000,
  answer: 30_000,
  locked: 5000,
  waiting: 10,
  stop: 25_000,
  stopBody: 5000,
  stopAnswer: 10_000,
};

/** The screens are files of the app itself, and take nothing from anywhere else. */
export const SCREEN_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
/** An answer that is no page can do nothing at all. */
export const DATA_POLICY = "default-src 'none'; frame-ancestors 'none'";

/** What every answer has, whoever made it. */
function securityHeaders(path: string, https: boolean): Record<string, string> {
  return {
    "Content-Security-Policy": /^\/(api|auth|health)(\/|$)/.test(path)
      ? DATA_POLICY
      : SCREEN_POLICY,
    "X-Content-Type-Options": "nosniff",
    // Not no-referrer: a browser then hides from sign-in that a request is from the app itself.
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    ...(https ? { "Strict-Transport-Security": "max-age=31536000" } : {}),
  };
}

export interface ServerOptions {
  app: Pick<App, "databaseFits" | "runtime">;
  settings: ServerSettings;
  log: (entry: LogEntry) => void;
  /** Answers a request. `caller` is who it is from, or null when that is not known. */
  listener: (req: IncomingMessage, res: ServerResponse, caller: string | null) => unknown;
  /** Starts work of the app itself, and gives how to stop it. */
  background?: () => () => void | Promise<void>;
  /** gen/ops.ts, which makes the backup of every day. Null: none is made. */
  ops: string | null;
  limits?: Partial<Limits>;
}

export interface OpenServer {
  url: string;
  port: number;
  /** False while the server starts or stops, and when its database is not what it opened. */
  ready(): boolean;
  /** Finishes what runs, and closes the database. Gives true when everything was finished. */
  stop(reason?: string): Promise<boolean>;
}

const identity = (file: string): string | null => {
  try {
    const { dev, ino } = statSync(file, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
};

/**
 * An answer can be given before the whole body has come, as to a file from one who may not send
 * it. The answer is sent at once, and says that the connection ends with it, since what is left
 * of the body would be taken for a request. What still comes is thrown away for a moment: closed
 * at once, the system would take back the answer that the caller has not read yet.
 */
function lingerOver(req: IncomingMessage, res: ServerResponse): void {
  const { writeHead, end } = res;
  res.writeHead = function (this: ServerResponse, ...args: unknown[]) {
    if (!req.complete) res.setHeader("Connection", "close");
    return writeHead.apply(this, args as Parameters<typeof writeHead>);
  } as typeof res.writeHead;
  res.end = ((chunk?: unknown, ...more: unknown[]) => {
    const finish = () => end.apply(res, [] as never);
    if (req.complete || req.destroyed) return end.apply(res, [chunk, ...more] as never);
    if (chunk !== undefined && chunk !== null && typeof chunk !== "function") res.write(chunk);
    else res.flushHeaders();
    let left = 64_000_000;
    const done = () => {
      clearTimeout(timer);
      clearTimeout(quiet);
      finish();
    };
    const timer = setTimeout(done, 5000);
    // A caller who has read the answer sends no more, and may not close the connection.
    const quiet = setTimeout(done, 300);
    req.on("data", (data: Buffer) => {
      quiet.refresh();
      left -= data.length;
      if (left < 0) req.destroy();
    });
    for (const event of ["end", "close", "error"]) req.once(event, done);
    req.resume();
    return res;
  }) as typeof res.end;
}

const PIECE = 32_768;

/**
 * Gives a large answer to the system a piece at a time. A large one given at once can look as if
 * nothing of it is taken until all of it is, and a caller with a slow line would be cut off.
 */
function endInPieces(res: ServerResponse): void {
  const { end } = res;
  res.end = ((chunk?: unknown, ...more: unknown[]) => {
    const size =
      typeof chunk === "string" || chunk instanceof Uint8Array ? Buffer.byteLength(chunk) : 0;
    if (size <= PIECE) return end.apply(res, [chunk, ...more] as never);
    const bytes =
      typeof chunk === "string"
        ? Buffer.from(chunk, typeof more[0] === "string" ? (more[0] as BufferEncoding) : "utf8")
        : Buffer.from((chunk as Uint8Array).buffer, (chunk as Uint8Array).byteOffset, size);
    if (!res.headersSent && !res.hasHeader("Transfer-Encoding")) {
      res.setHeader("Content-Length", bytes.length);
    }
    const after = more.filter((one) => typeof one === "function");
    let at = 0;
    const next = (error?: Error | null) => {
      if (error || res.destroyed) return;
      if (at >= bytes.length) return void end.apply(res, after as never);
      at += PIECE;
      res.write(bytes.subarray(at - PIECE, at), next);
    };
    next();
    return res;
  }) as typeof res.end;
}

/**
 * The addresses that only say how the server is, as they are written. Anything else, also one that
 * begins like them, can lead to another place when its dots are resolved: /health/../auth/sign-in.
 */
const HEALTH = new Set(["/health", "/health/live", "/health/ready"]);

/** A request that has one of the places. */
interface Taken {
  /** Who it is from, as far as the limits tell callers apart. */
  from: string;
  /** Whether it is the caller who decides how long it takes: half a body, or an answer not taken. */
  held: () => boolean;
  /** Ends it, so that another gets the place. */
  cut: () => void;
}

/** What is known about a connection. */
interface Connection {
  /** Requests whose first lines have come, and that are not answered yet. */
  requests: number;
  /** Requests that came before the one ahead of them was answered. */
  waiting: { res: ServerResponse; begin: () => void }[];
  /** How much of its answers the system has taken, and when that was last seen to change. */
  taken: number;
  at: number;
  /** It was closed because nothing was taken. */
  stalled: boolean;
}

export async function openServer(options: ServerOptions): Promise<OpenServer> {
  const { app, settings, log, listener } = options;
  const limits = { ...LIMITS, ...options.limits };
  const https = settings.publicUrl.startsWith("https:");
  const opened = identity(settings.database);
  const said = new Set<string>();
  /** Said once, or anyone could fill the log with it. */
  const once = (entry: LogEntry) => {
    if (said.has(entry.event)) return;
    said.add(entry.event);
    log(entry);
  };
  let stopping: Promise<boolean> | null = null;
  /** Requests that are not answered yet, also those that were turned away. A stop waits for them. */
  let running = 0;
  /** Those that the limit is for, the oldest first. */
  const places = new Set<Taken>();
  let overloadedAt = 0;
  const connections = new Map<Socket, Connection>();
  /** What ends each request that still waits for its body, when that is not a file. */
  const arriving = new Set<() => void>();
  let why: string | null = null;

  // --- Ready --------------------------------------------------------------------------------------

  /** Why the server cannot be used now, or null. */
  function notReady(): string | null {
    if (stopping) return "The server is stopping.";
    // What is asked of the database can be answered from memory long after its file is gone.
    if (identity(settings.database) !== opened) {
      return "The database file was moved, removed or replaced while the server was running. Start the server again.";
    }
    try {
      if (!app.databaseFits()) return "The tables were changed. Start the server again.";
      if (app.runtime.lockedFor() >= limits.locked) {
        return "Nothing can be stored: another process has the lock of the database, and does not let it go. Find out what has the file open, and stop it.";
      }
      return null;
    } catch (err: any) {
      return `The database does not answer: ${err?.message ?? err}`;
    }
  }
  function ready(): boolean {
    const now = notReady();
    if (now !== null && now !== why && !stopping) {
      log({ level: "error", event: "not_ready", reason: now });
    }
    why = now;
    return now === null;
  }

  // --- Requests ----------------------------------------------------------------------------------

  /** Who the request is from. Null when a proxy should have said it, and did not. */
  function callerOf(req: IncomingMessage): string | null {
    const passed = req.headers["x-forwarded-for"];
    const list = (Array.isArray(passed) ? passed.join() : (passed ?? "")).split(",");
    if (settings.proxies === 0) {
      if (passed !== undefined && settings.mode === "production") {
        once({
          level: "warn",
          event: "proxy_not_counted",
          reason:
            "Requests come through a proxy, and TRUST_PROXY is 0, so everybody has the address of the proxy and attempts to sign in cannot be told apart. Set TRUST_PROXY to the number of proxies in front, when nothing can reach the server around them.",
        });
      }
      return req.socket.remoteAddress ?? null;
    }
    // The last ones are written by our own proxies. What is before them, anyone can have written.
    const address = addressIn(list.at(-settings.proxies) ?? "");
    if (address === null) {
      once({
        level: "warn",
        event: "proxy_not_counted",
        reason: `TRUST_PROXY is ${settings.proxies}, and a request came without so many addresses in X-Forwarded-For. Let each proxy add one, and let nothing reach the server around them.`,
      });
    }
    return address;
  }

  /**
   * Whether there is a place for one more. A caller who sends half a body, or reads nothing of an
   * answer, holds a place at no cost, and could hold all of them. So when none is left, the address
   * that holds the most gives back its oldest. A request that the server works on is never ended.
   */
  function hasPlace(): boolean {
    if (places.size < limits.requests) return true;
    const holding = new Map<string, Taken[]>();
    for (const one of places) {
      if (!one.held()) continue;
      const same = holding.get(one.from);
      if (same) same.push(one);
      else holding.set(one.from, [one]);
    }
    let most: Taken[] = [];
    for (const same of holding.values()) if (same.length > most.length) most = same;
    const full = `More than ${limits.requests} requests at once.`;
    if (most.length <= limits.held) {
      sayOverloaded(`${full} Those above it are answered 503.`);
      return false;
    }
    const [oldest] = most as [Taken];
    sayOverloaded(
      `${full} ${most.length} of them are from one address, and wait for it to send or to read. The oldest of those are ended, so that others get their places.`,
      oldest.from,
    );
    places.delete(oldest);
    oldest.cut();
    return true;
  }

  /** The address is that of the one who does it, as in the lines about signing in. */
  function sayOverloaded(reason: string, address?: string): void {
    if (Date.now() - overloadedAt <= 60_000) return;
    overloadedAt = Date.now();
    log({
      level: "warn",
      event: "overloaded",
      reason: `${reason} Said at most once a minute.`,
      ...(address === undefined ? {} : { address }),
    });
  }

  function refuse(res: ServerResponse, context: RequestContext, problem: Problem): void {
    const { status, code, detail, headers } = problem;
    context.code = code;
    res.writeHead(status, {
      "Content-Type": "application/problem+json",
      "Cache-Control": "no-store",
      ...headers,
    });
    res.end(JSON.stringify({ type: "about:blank", title: code, status, code, detail }));
  }

  /** Outside production: whether the request was made on this machine, and for it. */
  function fromHere(req: IncomingMessage): boolean {
    const passed = req.headers["x-forwarded-for"];
    return (
      isLoopbackHost(req.headers.host) &&
      req.headers.forwarded === undefined &&
      (passed === undefined ||
        String(passed)
          .split(",")
          .every((one) => isLoopback(one)))
    );
  }

  function onConnection(socket: Socket): void {
    const at = performance.now();
    connections.set(socket, { requests: 0, waiting: [], taken: 0, at, stalled: false });
    socket.once("close", () => connections.delete(socket));
  }

  /** Closes each connection that has an answer to take, and takes nothing of it. */
  function closeStalled(): void {
    const now = performance.now();
    // One who reads nothing must not hold a stop to its end.
    const patience = stopping ? Math.min(limits.answer, limits.stopAnswer) : limits.answer;
    for (const [socket, connection] of connections) {
      const left = socket.writableLength;
      const taken = socket.bytesWritten - left;
      if (left === 0 || taken !== connection.taken) {
        connection.taken = taken;
        connection.at = now;
      } else if (now - connection.at >= patience) {
        connection.stalled = true;
        socket.destroy();
      }
    }
  }

  /**
   * Requests can be sent one after the other on a connection without waiting for an answer. Each
   * is begun when the one before it is answered, so that one connection takes one place only.
   */
  function onRequest(req: IncomingMessage, res: ServerResponse): void {
    const connection = connections.get(req.socket);
    if (!connection) return void req.socket.destroy();
    connection.requests += 1;
    res.once("close", () => {
      connection.requests -= 1;
    });
    const begin = () => {
      answer(req, res, connection);
      // After what `answer` does then, so that the one that is done no longer counts as running.
      res.once("close", () => {
        // The next answer has the connection now, if there is to be one.
        if (connection.waiting[0]?.res.socket) connection.waiting.shift()!.begin();
      });
    };
    // Node gives the connection to an answer when those before it are done.
    if (res.socket) begin();
    else if (connection.waiting.length < limits.waiting) connection.waiting.push({ res, begin });
    else req.socket.destroy();
  }

  function answer(req: IncomingMessage, res: ServerResponse, connection: Connection): void {
    const began = performance.now();
    const path = (req.url ?? "/").split("?")[0]!;
    const health = HEALTH.has(path);
    const context: RequestContext = { id: uuidv7() };
    for (const [name, value] of Object.entries(securityHeaders(path, https))) {
      res.setHeader(name, value);
    }
    res.setHeader("X-Request-Id", context.id);
    if (stopping) res.setHeader("Connection", "close");
    running += 1;
    const hasBody =
      req.headers["transfer-encoding"] !== undefined || Number(req.headers["content-length"]) > 0;
    let slow = false;
    let cut = false;
    let taken: Taken | undefined;
    const tooLate = () => {
      if (req.complete || context.slowBody) return;
      slow = true;
      req.destroy();
    };
    const patience = stopping ? Math.min(limits.body, limits.stopBody) : limits.body;
    const late = hasBody ? setTimeout(tooLate, patience) : undefined;
    if (hasBody) arriving.add(tooLate);
    if (hasBody) lingerOver(req, res);
    endInPieces(res);
    res.on("close", () => {
      running -= 1;
      if (taken) places.delete(taken);
      clearTimeout(late);
      arriving.delete(tooLate);
      const whole = res.writableFinished && !slow && !cut;
      const status = whole ? res.statusCode : 499;
      if (health && status === 200) return;
      log({
        level: whole && status >= 500 ? "error" : "info",
        event: "request",
        request: context.id,
        details: {
          method: req.method ?? "",
          route: context.route ?? "unknown",
          status,
          ...(!whole
            ? {
                code: cut
                  ? "PlaceTaken"
                  : slow
                    ? "BodyTimeout"
                    : connection.stalled
                      ? "AnswerTimeout"
                      : "ClientLeft",
              }
            : context.code
              ? { code: context.code }
              : {}),
          ...(context.client ? { client: context.client } : {}),
          ...(context.role ? { role: context.role } : {}),
          ms: Math.round(performance.now() - began),
        },
      });
    });
    inRequest(context, () => {
      if (settings.mode !== "production" && !fromHere(req)) {
        const detail =
          "This server answers only the machine it runs on. NODE_ENV=production lets others reach it.";
        return refuse(res, context, new Problem(403, "OnlyThisMachine", detail));
      }
      // What watches the server asks it directly, and that says nothing of the proxy in front.
      context.address = health ? null : callerOf(req);
      // Whether the server lives must be answered also when it has too much to do.
      if (!health) {
        if (!hasPlace()) return refuse(res, context, overloaded());
        taken = {
          from: (context.address && place(context.address)) ?? "unknown",
          held: () =>
            req.socket.writableLength > 0 ||
            // Files have a limit of their own. A body that nobody has asked for yet stops by itself.
            (hasBody &&
              !req.complete &&
              !context.slowBody &&
              req.readableLength < req.readableHighWaterMark),
          cut: () => {
            cut = true;
            req.socket.destroy();
          },
        };
        places.add(taken);
      }
      return listener(req, res, context.address);
    });
  }

  const server: Server = createServer(
    {
      connectionsCheckingInterval: limits.headers / 2,
      headersTimeout: limits.headers,
      requestTimeout: 300_000,
      // Longer than most proxies keep a connection, so that it is the proxy that closes it.
      keepAliveTimeout: 65_000,
    },
    onRequest,
  );
  server.on("connection", onConnection);
  const look = Math.min(limits.answer, limits.stopAnswer) / 10;
  const stalls = setInterval(closeStalled, Math.max(10, look));
  await new Promise<void>((done, failed) => {
    server.once("error", (error) => {
      clearInterval(stalls);
      failed(error);
    });
    server.listen(settings.port, settings.host, () => {
      server.removeAllListeners("error");
      done();
    });
  });
  const { port } = server.address() as AddressInfo;

  // --- What runs beside the requests --------------------------------------------------------------

  const { runtime } = app;
  const timers: NodeJS.Timeout[] = [];
  const every = (ms: number, work: () => void) => timers.push(setInterval(work, ms));
  const stopBackground = options.background?.();

  let backup: ReturnType<typeof spawn> | null = null;
  const { backupDir } = settings;
  const { ops } = options;
  function backupWhenOld(): void {
    if (!backupDir || !ops || backup || stopping) return;
    try {
      const now = Date.now();
      // One with a time that has not come was made while the clock was wrong. It says nothing of
      // today, and would otherwise stop the backups until that day.
      const fromToday = automaticBackups(backupDir, runtime.doc.service.id).some(
        ({ time }) => time <= now && now - time < 24 * 3_600_000,
      );
      if (fromToday) return;
    } catch (error) {
      log({ level: "error", event: "backup_failed", error });
      return;
    }
    const args = ["--disable-warning=ExperimentalWarning", ops, "backup", "--to", backupDir];
    const child = spawn(process.execPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, DATABASE: settings.database },
    });
    backup = child;
    let text = "";
    const hear = (data: Buffer) => {
      text = (text + data.toString()).slice(-4000);
    };
    child.stdout.on("data", hear);
    child.stderr.on("data", hear);
    child.on("error", hear as never);
    child.on("close", (code) => {
      backup = null;
      if (stopping) return;
      const reason = text.trim();
      if (code === 0) log({ level: "info", event: "backup_made", reason });
      else
        log({
          level: "error",
          event: "backup_failed",
          reason: `${reason} It is tried again in an hour.`,
        });
    });
  }
  if (backupDir && ops) {
    timers.push(setTimeout(backupWhenOld, 5000));
    every(3_600_000, backupWhenOld);
  }

  // --- The end ------------------------------------------------------------------------------------

  async function finish(reason: string): Promise<boolean> {
    log({ level: "info", event: "stopping", reason });
    for (const timer of timers) clearTimeout(timer);
    backup?.kill();
    const closed = new Promise<void>((done) => server.close(() => done()));
    // A connection that waits for its next request would keep the server open for a minute.
    server.closeIdleConnections();
    // Node does not count one that has sent nothing yet, or half of its first lines, as idle.
    const idle = setInterval(() => {
      server.closeIdleConnections();
      for (const [socket, { requests }] of connections) if (requests === 0) socket.destroy();
    }, 100);
    // One who sends the beginning of a body and no more must not hold the stop to its end.
    const bodies = setTimeout(() => {
      for (const tooLate of arriving) tooLate();
    }, limits.stopBody);
    let inBackground = false;
    const work = (async () => {
      await closed;
      // A request that was cut off is logged a moment after its connection is closed.
      for (let i = 0; running > 0 && i < 10; i++) await new Promise((done) => setImmediate(done));
      inBackground = true;
      await stopBackground?.();
      inBackground = false;
      await runtime.endWork();
      await runtime.exclusive(() => {});
      return true;
    })();
    // No event and no job is begun from now on, also while requests are finished. What is left of
    // them is stored, and is done when the server starts again.
    void runtime.endWork();
    let limit: NodeJS.Timeout | undefined;
    const late = new Promise<false>((done) => {
      limit = setTimeout(() => done(false), limits.stop);
    });
    let whole = false;
    try {
      whole = await Promise.race([work, late]);
    } catch (error) {
      log({ level: "error", event: "internal_error", operation: "stop", error });
    }
    clearTimeout(limit);
    clearTimeout(bodies);
    clearInterval(idle);
    if (!whole) {
      const sending = runtime.sending();
      const what = [
        ...(running ? [`${running} ${running === 1 ? "request" : "requests"}`] : []),
        ...(sending === null
          ? []
          : [`onEvent for the event ${sending}, which is sent again at the next start`]),
        ...(inBackground ? ["the work in background"] : []),
      ];
      const left = `Not ended after ${limits.stop / 1000} seconds: ${what.join(", and ") || "a command that a job or a request had begun"}. What a command had not finished is not stored.`;
      log({ level: "error", event: "stop_forced", reason: left, details: { requests: running } });
      server.closeAllConnections();
      work.catch(() => {});
    }
    clearInterval(stalls);
    // The last connection that closes writes the whole database in its one file.
    if (runtime.db.isOpen) runtime.db.close();
    log({ level: "info", event: "stopped" });
    return whole;
  }

  return {
    url: `http://${settings.host === "0.0.0.0" || settings.host === "127.0.0.1" ? "localhost" : settings.host.includes(":") ? `[${settings.host}]` : settings.host}:${port}`,
    port,
    ready,
    stop(reason = "It was asked to.") {
      stopping ??= finish(reason);
      return stopping;
    },
  };
}

/** Ends the process when the system asks, and when the code has failed in a way nobody took. */
export function endWithProcess(server: OpenServer, log: (entry: LogEntry) => void): void {
  let asked = false;
  const end = async (reason: string, code: number) => {
    if (asked) process.exit(1);
    asked = true;
    const whole = await server.stop(reason);
    await flushLog();
    process.exit(whole ? code : 1);
  };
  process.on("SIGTERM", () => void end("SIGTERM", 0));
  process.on("SIGINT", () => void end("SIGINT", 0));
  // How Windows asks, where there are no signals, and the trial.
  process.on("message", (message) => {
    if (message === "stop") void end("Asked by the one who started it.", 0);
  });
  process.on("uncaughtException", (error) => {
    log({ level: "error", event: "uncaught", reason: "The server stops.", error });
    if (!asked) void end("An error that nothing caught.", 1);
  });
  // One await that is missing in a handler must not let the user who runs it stop the server.
  process.on("unhandledRejection", (error) => {
    log({ level: "error", event: "uncaught", reason: "The server goes on.", error });
  });
}
