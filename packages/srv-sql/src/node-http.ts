import { createServer, type Server, type ServerResponse } from "node:http";

export interface NodeServerOptions {
  port: number;
  /** Interface to listen on. Default "127.0.0.1"; use "0.0.0.0" in a container. */
  host?: string;
  /** Larger request bodies get 413. Default 1 MiB. */
  maxBodyBytes?: number;
}

function problem(res: ServerResponse, status: number, code: string): void {
  res.writeHead(status, {
    "Content-Type": "application/problem+json",
    // The rest of the request body may be unread, so the connection cannot be reused.
    Connection: "close",
  });
  res.end(
    JSON.stringify({ type: `https://srv-dsl.dev/problems/${code}`, title: code, status, code }),
  );
}

/** Serves a generated router (or anything with `fetch`) over node:http. */
export function serveNode(
  app: { fetch(req: Request): Promise<Response> },
  opts: NodeServerOptions,
): Server {
  const max = opts.maxBodyBytes ?? 1_048_576;
  const server = createServer(async (req, res) => {
    try {
      if (Number(req.headers["content-length"] ?? 0) > max) {
        return problem(res, 413, "PayloadTooLarge");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > max) return problem(res, 413, "PayloadTooLarge");
        chunks.push(chunk);
      }
      const method = req.method ?? "GET";
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      }
      let webReq: Request;
      try {
        // The Host header is client input; the router only looks at path and query.
        webReq = new Request(`http://localhost${req.url ?? "/"}`, {
          method,
          headers,
          body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks),
        });
      } catch {
        return problem(res, 400, "BadRequest"); // TRACE and other methods Request rejects
      }
      const webRes = await app.fetch(webReq);
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers));
      res.end(Buffer.from(await webRes.arrayBuffer()));
    } catch (err) {
      if (req.destroyed && !req.complete) return; // the client hung up
      console.error(err);
      if (res.headersSent) res.destroy();
      else problem(res, 500, "InternalError");
    }
  });
  return server.listen(opts.port, opts.host ?? "127.0.0.1");
}
