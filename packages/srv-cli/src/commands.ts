import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, type FSWatcher, mkdirSync, statSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeGeneratedFiles } from "@srv/codegen";
import { diffSpecs, type SpecDiff, type SrvSpec } from "@srv/format";
import { desugarService, type ServiceDefinition } from "@srv/spec";
import type { SqlDialect } from "@srv/sql";
import {
  failure,
  loadValidSpec,
  parseSpecJson,
  readSpecJson,
  validateDocument,
} from "./spec-file.js";
import { starterFiles } from "./starter.js";

export interface CliResult {
  ok: boolean;
  exitCode: number;
  message?: string;
}

export function runInit(targetDir: string): CliResult {
  const root = resolve(targetDir);
  if (existsSync(root) && !statSync(root).isDirectory()) {
    return { ok: false, exitCode: 2, message: `Cannot initialize ${root}: not a directory.` };
  }
  const name =
    basename(root)
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[._-]+/, "") || "srv-app";
  for (const [rel, content] of Object.entries(starterFiles(name))) {
    const full = join(root, rel);
    if (existsSync(full)) continue;
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  return {
    ok: true,
    exitCode: 0,
    message: `Initialized srv/1 project in ${root}
Next: pnpm install, then pnpm srv:build, srv:gen, build. Start it with SRV_DEV_AUTH=1 pnpm start.`,
  };
}

export async function runBuild(
  specPath: string,
  outPath: string,
): Promise<{ result: CliResult; spec?: SrvSpec }> {
  const absSpec = resolve(specPath);
  if (!existsSync(absSpec)) {
    return { result: { ok: false, exitCode: 2, message: `Spec file not found: ${absSpec}` } };
  }

  if (absSpec.endsWith(".ts") && !process.features.typescript) {
    return {
      result: {
        ok: false,
        exitCode: 2,
        message: `srv build needs Node >= 22.18 to load a .ts spec (running ${process.version}).`,
      },
    };
  }

  let mod: { default?: ServiceDefinition | SrvSpec };
  try {
    mod = (await import(pathToFileURL(absSpec).href)) as typeof mod;
  } catch (err) {
    return {
      result: {
        ok: false,
        exitCode: 1,
        message: `Could not load spec ${absSpec}: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
  if (!mod.default || typeof mod.default !== "object" || !("service" in mod.default)) {
    return {
      result: {
        ok: false,
        exitCode: 1,
        message: `Spec file must export a default defineService(...) value.`,
      },
    };
  }

  let spec: SrvSpec;
  try {
    spec = desugarService(mod.default);
  } catch (err) {
    return {
      result: {
        ok: false,
        exitCode: 1,
        message: `Build failed: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
  const validation = validateDocument(spec);
  if (!validation.valid) {
    const warnLines = validation.warnings.map((w) => `  WARN  ${w.path} [${w.code}]: ${w.message}`);
    const errLines = validation.errors.map((e) => `  ERROR ${e.path} [${e.code}]: ${e.message}`);
    return {
      result: {
        ok: false,
        exitCode: 1,
        message: `Validation failed with ${validation.errors.length} error(s):\n${[...warnLines, ...errLines].join("\n")}`,
      },
    };
  }

  const absOut = resolve(outPath);
  mkdirSync(dirname(absOut), { recursive: true });
  writeFileSync(absOut, `${JSON.stringify(spec, null, 2)}\n`, "utf8");

  const warnLines = validation.warnings.map((w) => `  WARN  ${w.path} [${w.code}]: ${w.message}`);
  const warnNote =
    validation.warnings.length > 0 ? ` (${validation.warnings.length} warning(s))` : "";
  const msg = `Built ${absOut}${warnNote}`;
  return {
    result: {
      ok: true,
      exitCode: 0,
      message: warnLines.length > 0 ? `${msg}\n${warnLines.join("\n")}` : msg,
    },
    spec,
  };
}

export interface CheckOptions {
  json?: boolean;
}

export function runCheck(specJsonPath: string, opts: CheckOptions = {}): CliResult {
  const file = readSpecJson(specJsonPath);
  if (!file.ok) return failure(file.diagnostic, opts.json);
  const res = validateDocument(file.doc);
  if (opts.json) {
    return {
      ok: res.valid,
      exitCode: res.valid ? 0 : 1,
      message: JSON.stringify(res, null, 2),
    };
  }
  const lines: string[] = [];
  for (const w of res.warnings) {
    lines.push(`  WARN  ${w.path} [${w.code}]: ${w.message}`);
  }
  for (const e of res.errors) {
    lines.push(`  ERROR ${e.path} [${e.code}]: ${e.message}`);
  }
  if (!res.valid) {
    return {
      ok: false,
      exitCode: 1,
      message: `Check failed (${res.errors.length} error(s), ${res.warnings.length} warning(s)):\n${lines.join("\n")}`,
    };
  }
  const summary = `Check passed: 0 errors, ${res.warnings.length} warning(s).`;
  return {
    ok: true,
    exitCode: 0,
    message: lines.length > 0 ? `${summary}\n${lines.join("\n")}` : summary,
  };
}

export interface DiffOptions {
  json?: boolean;
  allowDestructive?: boolean;
  failOnBreaking?: boolean;
  failOnSecurityReview?: boolean;
}

/** Reads the committed version of a srv.json, so the old document does not have to be copied aside. */
function readSpecFromGit(ref: string, specPath: string) {
  const abs = resolve(specPath);
  const label = `${ref}:${basename(abs)}`;
  if (ref.startsWith("-"))
    return parseSpecJson(label, () => {
      throw new Error("invalid git ref");
    });
  return parseSpecJson(label, () =>
    execFileSync("git", ["show", `${ref}:./${basename(abs)}`], {
      cwd: dirname(abs),
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
}

export function runDiff(
  oldSource: string | { gitRef: string },
  newPath: string,
  opts: DiffOptions = {},
): { result: CliResult; diff?: SpecDiff } {
  const oldFile =
    typeof oldSource === "string"
      ? readSpecJson(oldSource)
      : readSpecFromGit(oldSource.gitRef, newPath);
  const oldSpec = loadValidSpec(oldFile, opts.json);
  if (!oldSpec.ok) return { result: oldSpec.result };
  const newSpec = loadValidSpec(readSpecJson(newPath), opts.json);
  if (!newSpec.ok) return { result: newSpec.result };
  const diff = diffSpecs(oldSpec.spec, newSpec.spec);

  const shouldFail =
    (diff.hasDestructiveDbChanges && !opts.allowDestructive) ||
    (diff.hasBreakingContractChanges && Boolean(opts.failOnBreaking)) ||
    (diff.hasSecurityReviewChanges && Boolean(opts.failOnSecurityReview));

  if (opts.json) {
    return {
      result: {
        ok: !shouldFail,
        exitCode: shouldFail ? 1 : 0,
        message: JSON.stringify(diff, null, 2),
      },
      diff,
    };
  }

  const lines: string[] = [];
  lines.push(`Database changes (${diff.dbChanges.length}):`);
  for (const c of diff.dbChanges) {
    const tag = c.destructive ? "DESTRUCTIVE" : "NON-DESTRUCTIVE";
    lines.push(
      `  [${tag}] ${c.kind} ${c.entity}${c.field ? `.${c.field}` : ""}${c.from ? ` (from ${c.from})` : ""}`,
    );
    if (c.note) lines.push(`          ${c.note}`);
  }
  lines.push(`Contract changes (${diff.contractChanges.length}):`);
  for (const c of diff.contractChanges) {
    const tag =
      [c.breaking && "BREAKING", c.securityReviewRequired && "SEC-REVIEW"]
        .filter(Boolean)
        .join(", ") || "COMPAT";
    lines.push(`  [${tag}] ${c.kind} ${c.target}${c.field ? `.${c.field}` : ""}`);
    if (c.note) lines.push(`          ${c.note}`);
  }

  return {
    result: { ok: !shouldFail, exitCode: shouldFail ? 1 : 0, message: lines.join("\n") },
    diff,
  };
}

export function runGen(
  specJsonPath: string,
  outDir: string,
  dialect: SqlDialect = "sqlite",
): CliResult {
  const loaded = loadValidSpec(readSpecJson(specJsonPath));
  if (!loaded.ok) return loaded.result;
  const absOut = resolve(outDir);
  let written: string[];
  try {
    written = writeGeneratedFiles(loaded.spec, absOut, { dialect });
  } catch (err) {
    return { ok: false, exitCode: 1, message: err instanceof Error ? err.message : String(err) };
  }
  return {
    ok: true,
    exitCode: 0,
    message: `Generated ${written.length} file(s) in ${absOut} (dialect: ${dialect})`,
  };
}

export async function runDev(opts: {
  specPath: string;
  outPath: string;
  genDir: string;
  dialect: SqlDialect;
}): Promise<() => void> {
  // Each build runs in its own process: imported spec modules are always read fresh,
  // and a spec that crashes cannot take the watcher down.
  const binPath = fileURLToPath(new URL("./bin.js", import.meta.url));
  const cycle = () => {
    const start = Date.now();
    const child = spawnSync(
      process.execPath,
      [binPath, "build", "--spec", opts.specPath, "--out", opts.outPath],
      { stdio: "inherit" },
    );
    if (child.status !== 0) return;
    const res = runGen(opts.outPath, opts.genDir, opts.dialect);
    (res.ok ? console.log : console.error)(`[srv dev] ${res.message} in ${Date.now() - start}ms`);
  };

  cycle();

  const specDir = dirname(resolve(opts.specPath));
  let timer: NodeJS.Timeout | undefined;
  let watcher: FSWatcher;
  const onEvent = (_event: string, filename: string | null) => {
    if (!filename || (!filename.endsWith(".ts") && !filename.endsWith(".js"))) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      // On Linux a recursive watcher loses a file that an editor replaced by rename, so start a new one.
      watcher.close();
      watcher = watch(specDir, { recursive: true }, onEvent);
      cycle();
    }, 100);
  };
  watcher = watch(specDir, { recursive: true }, onEvent);
  console.log(`[srv dev] Watching ${specDir} for changes...`);
  return () => {
    if (timer) clearTimeout(timer);
    watcher.close();
  };
}
