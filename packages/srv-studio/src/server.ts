import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { readText } from "./files.js";
import { Preview } from "./preview.js";
import { Project, Refused } from "./project.js";
import type { ActionId, PreviewCall } from "./types.js";
import { watchApp } from "./watch.js";

export interface StudioOptions {
  appDir: string;
  /** Default 4100. Use 0 for any free port. */
  port?: number;
  /** Git ref the diff compares with. Default "HEAD". */
  base?: string;
}

export interface Studio {
  url: string;
  /** Sent by the page with an approval. Agents that only use the API never see it. */
  token: string;
  server: Server;
  close(): Promise<void>;
}

const MAX_BODY = 8 * 1024 * 1024;
const ACTIONS: ActionId[] = ["build", "gen", "test"];
// The same relative paths work from src/ and from dist/.
const asset = (rel: string) => fileURLToPath(new URL(`../${rel}`, import.meta.url));

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, ...SECURITY_HEADERS });
  res.end(body);
}

const sendJson = (res: ServerResponse, status: number, value: unknown): void =>
  send(res, status, "application/json", JSON.stringify(value));

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "PayloadTooLarge", "The request is too large.");
    chunks.push(chunk);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    body = null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(422, "InvalidBody", "The body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

/** Other websites can reach a local port. They get neither answers nor side effects. */
function rejectForeign(req: IncomingMessage): void {
  const host = req.headers.host ?? "";
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
    throw new HttpError(403, "HostNotAllowed", "Studio only answers on localhost.");
  }
  if (req.method === "GET") return;
  const { origin } = req.headers;
  if (origin !== undefined && origin !== `http://${host}`) {
    throw new HttpError(403, "OriginNotAllowed", "Requests from other sites are not allowed.");
  }
  if (!/^application\/json\b/.test(req.headers["content-type"] ?? "")) {
    throw new HttpError(415, "UnsupportedMediaType", "Content-Type must be application/json.");
  }
}

function previewCall(body: Record<string, unknown>): PreviewCall {
  const { kind, name, client = null, user_id = null, body: input = {} } = body;
  if (
    (kind !== "view" && kind !== "command") ||
    typeof name !== "string" ||
    (client !== null && typeof client !== "string") ||
    (user_id !== null && typeof user_id !== "string") ||
    typeof input !== "object" ||
    input === null
  ) {
    throw new HttpError(422, "InvalidBody", "Expected kind, name, client, user_id and body.");
  }
  return { kind, name, client, user_id, body: input as Record<string, unknown> };
}

/** Starts Studio for one app on 127.0.0.1. */
export async function createStudio(opts: StudioOptions): Promise<Studio> {
  const project = new Project(opts.appDir, opts.base);
  const preview = new Preview(project);
  const token = randomUUID();
  const listeners = new Set<ServerResponse>();
  let lastSent = "";

  const event = (name: string, data: string) => `event: ${name}\ndata: ${data}\n\n`;
  const broadcast = (name: string, value: unknown) => {
    for (const res of listeners) res.write(event(name, JSON.stringify(value)));
  };
  const publish = async () => {
    if (listeners.size === 0) return;
    broadcast("activity", { running: "status" });
    try {
      const status = JSON.stringify(await project.status());
      if (status !== lastSent) for (const res of listeners) res.write(event("status", status));
      lastSent = status;
    } catch (err) {
      console.error("[srv-studio]", err);
    }
    broadcast("activity", { running: null });
  };
  const stopWatching = watchApp(project.dir, () => {
    broadcast("files", {});
    void publish();
  });
  const heartbeat = setInterval(() => {
    for (const res of listeners) res.write(": alive\n\n");
  }, 25_000);
  heartbeat.unref();

  const openEvents = async (req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", ...SECURITY_HEADERS });
    res.write("retry: 1000\n\n");
    listeners.add(res);
    req.on("close", () => listeners.delete(res));
    res.write(event("status", JSON.stringify(await project.status())));
  };

  const get = async (path: string, req: IncomingMessage, res: ServerResponse) => {
    switch (path) {
      case "/":
        return send(
          res,
          200,
          "text/html",
          readText(asset("public/index.html"))!.replace("__STUDIO_TOKEN__", token),
        );
      case "/style.css":
        return send(res, 200, "text/css", readText(asset("public/style.css"))!);
      case "/api/status":
        return sendJson(res, 200, await project.status());
      case "/api/events":
        return openEvents(req, res);
      case "/api/spec":
        return sendJson(res, 200, await project.spec());
      case "/api/diff":
        return sendJson(res, 200, await project.diff());
      case "/api/matrix":
        return sendJson(res, 200, await project.matrix());
      case "/api/preview":
        return sendJson(res, 200, await preview.meta());
    }
    const script = /^\/web\/([a-z-]+\.js)$/.exec(path);
    const source = script ? readText(asset(`dist/web/${script[1]}`)) : null;
    if (source !== null) return send(res, 200, "text/javascript", source);
    throw new HttpError(404, "NotFound", `Nothing at ${path}.`);
  };

  const post = async (path: string, req: IncomingMessage, res: ServerResponse) => {
    const body = await readJson(req);
    const action = ACTIONS.find((a) => path === `/api/actions/${a}`);
    if (action) {
      broadcast("activity", { running: action });
      const result = await project.action(action);
      void publish();
      return sendJson(res, 200, { ...result, status: await project.status() });
    }
    switch (path) {
      case "/api/approve": {
        if (req.headers["x-studio-token"] !== token) {
          throw new HttpError(
            403,
            "HumanApprovalRequired",
            "Only a person can approve, with the button in Studio.",
          );
        }
        const result = await project.approve(String(body.review_id));
        void publish();
        return sendJson(res, result.ok ? 200 : 409, { ...result, status: await project.status() });
      }
      case "/api/draft":
        return sendJson(res, 200, await project.draft(body.spec));
      case "/api/preview/call":
        return sendJson(res, 200, await preview.call(previewCall(body)));
      case "/api/preview/reset":
        preview.stop();
        return sendJson(res, 200, { ok: true });
    }
    throw new HttpError(404, "NotFound", `Nothing at ${path}.`);
  };

  const server = createServer(async (req, res) => {
    try {
      rejectForeign(req);
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      if (req.method === "GET") await get(path, req, res);
      else if (req.method === "POST") await post(path, req, res);
      else throw new HttpError(405, "MethodNotAllowed", "Use GET or POST.");
    } catch (err) {
      if (res.headersSent) return void res.end();
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof HttpError) {
        return sendJson(res, err.status, { code: err.code, message });
      }
      if (err instanceof Refused) return sendJson(res, 409, { code: "Refused", message });
      console.error("[srv-studio]", err);
      sendJson(res, 500, { code: "InternalError", message });
    }
  });

  const close = async () => {
    stopWatching();
    clearInterval(heartbeat);
    preview.stop();
    for (const res of listeners) res.end();
    if (server.listening) {
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    }
    project.close();
  };

  server.listen(opts.port ?? 4100, "127.0.0.1");
  try {
    await once(server, "listening");
  } catch (err) {
    await close();
    throw err;
  }
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, token, server, close };
}
