#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createStudio } from "./server.js";

const HELP = `srv-studio — local workspace for an srv/1 app

Usage:
  srv-studio [--app <dir>] [--port 4100] [--base HEAD]

  --app   App folder with spec/service.spec.ts. Default: the current folder.
  --port  Port on 127.0.0.1. Default 4100.
  --base  Git ref to compare the spec with. Default HEAD.
`;

try {
  const { values } = parseArgs({
    options: {
      app: { type: "string", default: "." },
      port: { type: "string", default: "4100" },
      base: { type: "string", default: "HEAD" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(HELP);
  } else {
    const port = Number(values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error(`Invalid port "${values.port}".`);
    }
    const studio = await createStudio({ appDir: values.app, port, base: values.base });
    console.log(`srv studio for ${values.app}: ${studio.url}`);
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => void studio.close().then(() => process.exit(0)));
    }
  }
} catch (err) {
  console.error(`srv-studio: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 2;
}
