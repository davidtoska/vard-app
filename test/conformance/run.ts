// Runs the HTTP tests of vard-format against the runtime, served via Hono on SQLite.
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { runSuite } from "vard-format/conformance/runner.js";
import * as casework from "./casework/gen/app.ts";
import * as planner from "./planner/gen/app.ts";
import * as staff from "./staff/gen/app.ts";

// The apps are generated from the documents of the standard. Their handlers are in src/handlers.
const APPS = { staff, casework, planner };

export async function runConformance(only?: string) {
  const results = [];
  for (const [name, generated] of Object.entries(APPS)) {
    const app = generated.createApp({
      db: generated.openDatabase(),
      authenticate: () => null,
      conformance: true,
      log: () => {},
    });
    const server = await new Promise<ReturnType<typeof serve>>((done) => {
      const s = serve({ fetch: app.hono.fetch, hostname: "127.0.0.1", port: 0 }, () => done(s));
    });
    const { port } = server.address() as AddressInfo;
    results.push(...(await runSuite({ app: name, url: `http://127.0.0.1:${port}`, only })));
    server.close();
    if ("closeAllConnections" in server) server.closeAllConnections();
  }
  return results;
}

if (process.argv[1]?.endsWith("run.ts")) {
  const results = await runConformance(process.argv[2]);
  const failed = results.filter((r) => r.problem);
  for (const r of failed) console.log(`FAIL ${r.app}: ${r.id}\n     ${r.problem}`);
  console.log(`${results.length - failed.length} of ${results.length} tests passed.`);
  process.exit(failed.length ? 1 : 0);
}
