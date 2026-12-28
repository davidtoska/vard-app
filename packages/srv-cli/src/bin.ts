#!/usr/bin/env node
import { readFileSync } from "node:fs";
import type { SqlDialect } from "@srv/sql";
import { type ParsedCommand, parseCommand } from "./args.js";
import {
  type CliResult,
  runBuild,
  runCheck,
  runDev,
  runDiff,
  runGen,
  runInit,
} from "./commands.js";
import { runTestAuth } from "./test-auth.js";

function printHelp() {
  console.log(`srv — srv/1 Backend DSL CLI

Usage:
  srv init [dir]
  srv build [--spec spec/service.spec.ts] [--out dist/srv.json]
  srv check [dist/srv.json] [--json]
  srv diff <old.srv.json> <new.srv.json> [--json] [--allow-destructive] [--fail-on-breaking] [--fail-on-security-review]
  srv diff --base-git <ref> [dist/srv.json] [same flags]
  srv gen [--spec-json dist/srv.json] [--out gen] [--dialect sqlite|postgres]
  srv test-auth [dist/srv.json] [--snapshot <path>] [--update-snapshot] [--json]
  srv dev [--spec spec/service.spec.ts] [--out dist/srv.json] [--gen gen] [--dialect sqlite|postgres]
  srv --version

Exit codes: 0 = ok, 1 = a check failed, 2 = wrong usage, unreadable file or internal error.
`);
}

/**
 * Sets process.exitCode instead of calling process.exit(): exiting right after a write
 * drops everything beyond the 64 KiB pipe buffer when stdout is a pipe.
 */
function finish(result: CliResult, json = false): void {
  if (result.message) (result.ok || json ? console.log : console.error)(result.message);
  process.exitCode = result.exitCode;
}

async function run(cmd: string, args: ParsedCommand): Promise<void> {
  const [first, second] = args.positionals;
  const json = args.flag("json");
  const specPath = args.text("spec") ?? "spec/service.spec.ts";
  const dialect = (args.text("dialect") ?? "sqlite") as SqlDialect;

  switch (cmd) {
    case "init":
      return finish(runInit(first ?? "."));
    case "build":
      return finish((await runBuild(specPath, args.text("out") ?? "dist/srv.json")).result);
    case "check":
      return finish(runCheck(first ?? "dist/srv.json", { json }), json);
    case "diff": {
      const gitRef = args.text("base-git");
      if (gitRef ? second !== undefined : !first || !second) {
        throw new Error(
          "srv diff needs <old.srv.json> <new.srv.json>, or --base-git <ref> [new.srv.json]",
        );
      }
      const { result } = runDiff(
        gitRef ? { gitRef } : first!,
        gitRef ? (first ?? "dist/srv.json") : second!,
        {
          json,
          allowDestructive: args.flag("allow-destructive"),
          failOnBreaking: args.flag("fail-on-breaking"),
          failOnSecurityReview: args.flag("fail-on-security-review"),
        },
      );
      return finish(result, json);
    }
    case "gen":
      return finish(
        runGen(
          args.text("spec-json") ?? first ?? "dist/srv.json",
          args.text("out") ?? "gen",
          dialect,
        ),
      );
    case "test-auth": {
      const { result } = await runTestAuth(first ?? "dist/srv.json", {
        snapshotPath: args.text("snapshot"),
        updateSnapshot: args.flag("update-snapshot"),
        json,
      });
      return finish(result, json);
    }
    case "dev":
      await runDev({
        specPath,
        outPath: args.text("out") ?? "dist/srv.json",
        genDir: args.text("gen") ?? "gen",
        dialect,
      });
  }
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "--help" || cmd === "-h") return printHelp();
  if (cmd === "--version") {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    console.log((pkg as { version: string }).version);
    return;
  }

  let args: ParsedCommand;
  try {
    args = parseCommand(cmd, rest);
    if (args.flag("help")) return printHelp();
  } catch (err) {
    console.error(
      `srv: ${err instanceof Error ? err.message : String(err)}\nRun srv --help for usage.`,
    );
    process.exitCode = 2;
    return;
  }
  await run(cmd, args);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  if (process.argv.includes("--json")) {
    const error = { severity: "error", code: "INTERNAL_ERROR", path: "$", message };
    console.log(JSON.stringify({ valid: false, errors: [error], warnings: [] }, null, 2));
  } else {
    console.error(`srv: ${message}`);
  }
  process.exitCode = 2;
});
