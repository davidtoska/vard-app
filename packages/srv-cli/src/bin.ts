#!/usr/bin/env node
import type { SqlDialect } from "@srv/sql";
import { runBuild, runCheck, runDev, runDiff, runGen, runInit } from "./commands.js";
import { runTestAuth } from "./test-auth.js";

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

function printHelp() {
  console.log(`srv — srv/1 Backend DSL CLI

Usage:
  srv init [dir]
  srv build [--spec spec/service.spec.ts] [--out dist/srv.json]
  srv check [dist/srv.json] [--json]
  srv diff <old.srv.json> <new.srv.json> [--json] [--allow-destructive] [--fail-on-breaking] [--fail-on-security-review]
  srv gen [--spec-json dist/srv.json] [--out gen] [--dialect sqlite|postgres]
  srv test-auth [dist/srv.json] [--snapshot <path>] [--update-snapshot] [--json]
  srv dev [--spec spec/service.spec.ts] [--out dist/srv.json] [--gen gen] [--dialect sqlite|postgres]
`);
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "--help" || cmd === "-h") {
    printHelp();
    process.exit(0);
  }

  if (cmd === "init") {
    const dir = rest[0] ?? ".";
    const res = runInit(dir);
    if (res.message) console.log(res.message);
    process.exit(res.exitCode);
  }

  if (cmd === "build") {
    const specPath = getFlag(rest, "--spec") ?? "spec/service.spec.ts";
    const outPath = getFlag(rest, "--out") ?? "dist/srv.json";
    const { result } = await runBuild(specPath, outPath);
    if (result.message) (result.ok ? console.log : console.error)(result.message);
    process.exit(result.exitCode);
  }

  if (cmd === "check") {
    const positional = rest.filter((a) => !a.startsWith("--"));
    const jsonPath = positional[0] ?? "dist/srv.json";
    const res = runCheck(jsonPath, { json: hasFlag(rest, "--json") });
    if (res.message) (res.ok ? console.log : console.error)(res.message);
    process.exit(res.exitCode);
  }

  if (cmd === "diff") {
    const positional = rest.filter((a) => !a.startsWith("--"));
    const oldPath = positional[0];
    const newPath = positional[1];
    if (!oldPath || !newPath) {
      console.error("Usage: srv diff <old.srv.json> <new.srv.json>");
      process.exit(1);
    }
    const { result } = runDiff(oldPath, newPath, {
      json: hasFlag(rest, "--json"),
      allowDestructive: hasFlag(rest, "--allow-destructive"),
      failOnBreaking: hasFlag(rest, "--fail-on-breaking"),
      failOnSecurityReview: hasFlag(rest, "--fail-on-security-review"),
    });
    if (result.message) (result.ok ? console.log : console.error)(result.message);
    process.exit(result.exitCode);
  }

  if (cmd === "test-auth") {
    const snapFlagIdx = rest.indexOf("--snapshot");
    const skip = new Set<number>();
    if (snapFlagIdx !== -1) {
      skip.add(snapFlagIdx);
      skip.add(snapFlagIdx + 1);
    }
    const positional = rest.filter((a, i) => !a.startsWith("--") && !skip.has(i));
    const jsonPath = positional[0] ?? "dist/srv.json";
    const { result } = await runTestAuth(jsonPath, {
      snapshotPath: getFlag(rest, "--snapshot"),
      updateSnapshot: hasFlag(rest, "--update-snapshot"),
      json: hasFlag(rest, "--json"),
    });
    if (result.message) (result.ok ? console.log : console.error)(result.message);
    process.exit(result.exitCode);
  }

  if (cmd === "gen") {
    const jsonPath = getFlag(rest, "--spec-json") ?? "dist/srv.json";
    const outDir = getFlag(rest, "--out") ?? "gen";
    const dialect = (getFlag(rest, "--dialect") ?? "sqlite") as SqlDialect;
    const res = runGen(jsonPath, outDir, dialect);
    if (res.message) (res.ok ? console.log : console.error)(res.message);
    process.exit(res.exitCode);
  }

  if (cmd === "dev") {
    const specPath = getFlag(rest, "--spec") ?? "spec/service.spec.ts";
    const outPath = getFlag(rest, "--out") ?? "dist/srv.json";
    const genDir = getFlag(rest, "--gen") ?? "gen";
    const dialect = (getFlag(rest, "--dialect") ?? "sqlite") as SqlDialect;
    await runDev({ specPath, outPath, genDir, dialect });
    return;
  }

  console.error(`Unknown command: "${cmd}"`);
  printHelp();
  process.exit(1);
}

void main();
