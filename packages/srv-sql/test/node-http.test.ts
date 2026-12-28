import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { serveNode } from "../src/index.js";

let server: Server;
afterEach(() => {
  server.close();
  vi.restoreAllMocks();
});

const start = async (fetch: (req: Request) => Promise<Response>) => {
  server = serveNode({ fetch }, { port: 0, maxBodyBytes: 1000 });
  await new Promise((resolve) => server.once("listening", resolve));
};
const send = (method: string, headers: Record<string, string> = {}, body?: string) =>
  new Promise<number>((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    const req = request({ port, host: "127.0.0.1", method, path: "/v1/health", headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });

describe("serveNode", () => {
  it("survives hostile requests", async () => {
    await start(async () => new Response("ok"));
    expect(await send("TRACE")).toBe(400);
    expect(await send("GET", { Host: "[" })).toBe(200);
    const big = "x".repeat(2000);
    expect(await send("POST", { "Content-Length": "2000" }, big)).toBe(413);
    expect(await send("POST", { "Transfer-Encoding": "chunked" }, big)).toBe(413);
    expect(await send("POST", {}, "small")).toBe(200);
  });

  it("answers 500 when the app rejects", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await start(async () => {
      throw new Error("boom");
    });
    expect(await send("GET")).toBe(500);
    expect(await send("GET")).toBe(500);
  });
});
