// The checks Studio runs as separate processes and threads.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { Worker } from "node:worker_threads";
import type { CliResult } from "@srv/cli";
import { readText } from "./files.js";
import type { TestRun } from "./types.js";

export interface ProcessResult {
  code: number;
  output: string;
  stdout: string;
}

export function run(
  file: string,
  args: string[],
  cwd: string,
  timeout = 300_000,
): Promise<ProcessResult> {
  // A test runner behaves differently when it thinks it runs inside another one.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^(VITEST|NODE_ENV$|NODE_OPTIONS$)/.test(k)),
  );
  return new Promise((done) => {
    const opts = { cwd, env, timeout, maxBuffer: 64 * 1024 * 1024 };
    execFile(file, args, opts, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      const failure = err && typeof err.code !== "number" ? `${err.message}\n` : "";
      done({ code, stdout, output: `${failure}${stdout}${stderr}` });
    });
  });
}

/** Worker files are .ts when the sources run directly (tests) and .js after a build. */
export function workerUrl(name: string): URL {
  const ext = import.meta.url.endsWith(".ts") ? "ts" : "js";
  return new URL(`./workers/${name}.${ext}`, import.meta.url);
}

export function buildSpec(specPath: string, outPath: string, timeout = 30_000): Promise<CliResult> {
  return new Promise((done) => {
    const worker = new Worker(workerUrl("build"), {
      workerData: { specPath, outPath },
      execArgv: [],
      stdout: true,
      stderr: true,
    });
    const finish = (result: CliResult) => {
      clearTimeout(timer);
      done(result);
      void worker.terminate();
    };
    const fail = (message: string) => finish({ ok: false, exitCode: 1, message });
    const timer = setTimeout(
      () => fail(`The spec did not finish loading in ${timeout / 1000} seconds.`),
      timeout,
    );
    worker.once("message", finish);
    worker.once("error", (err) => fail(err instanceof Error ? err.message : String(err)));
    worker.once("exit", () => fail("The spec stopped the process before the build finished."));
  });
}

export async function readFromGit(ref: string, dir: string, rel: string): Promise<string | null> {
  const { code, stdout } = await run("git", ["show", `${ref}:./${rel}`], dir, 30_000);
  return code === 0 ? stdout : null;
}

/** A package as the app itself would find it, e.g. hoisted to the workspace root. */
function packageDir(appDir: string, name: string): string | null {
  try {
    const require = createRequire(join(appDir, "package.json"));
    return dirname(require.resolve(`${name}/package.json`));
  } catch {
    return null;
  }
}

export async function typecheck(appDir: string): Promise<{ ok: boolean; errors: string[] }> {
  const dir = packageDir(appDir, "typescript");
  if (!dir) return { ok: false, errors: ["typescript is not installed for this app."] };
  const args = [join(dir, "bin/tsc"), "-p", "tsconfig.json", "--noEmit", "--pretty", "false"];
  const { code, output } = await run(process.execPath, args, appDir);
  return { ok: code === 0, errors: code === 0 ? [] : output.trim().split("\n").slice(0, 50) };
}

/** The nearest folder at or above the app with a vitest config: the root the tests are written for. */
function vitestRoot(appDir: string): string {
  for (let dir = appDir; ; dir = dirname(dir)) {
    if (["ts", "mts", "js", "mjs"].some((ext) => existsSync(join(dir, `vitest.config.${ext}`)))) {
      return dir;
    }
    if (existsSync(join(dir, ".git")) || dirname(dir) === dir) return appDir;
  }
}

interface VitestReport {
  numPassedTests: number;
  numFailedTests: number;
  testResults: Array<{
    name: string;
    message?: string;
    status: string;
    assertionResults: Array<{ fullName: string; status: string; failureMessages?: string[] }>;
  }>;
}

export async function runTests(appDir: string): Promise<TestRun> {
  const started = Date.now();
  const finish = (part: Partial<TestRun> & Pick<TestRun, "ok" | "command">): TestRun => ({
    passed: null,
    failed: null,
    failures: [],
    output_tail: "",
    ...part,
    duration_ms: Date.now() - started,
    finished_at: new Date().toISOString(),
  });
  const pkg = JSON.parse(readText(join(appDir, "package.json")) ?? "{}") as {
    scripts?: Record<string, string>;
  };
  if (pkg.scripts?.test) {
    const { code, output } = await run("npm", ["test"], appDir);
    return finish({ ok: code === 0, command: "npm test", output_tail: output.slice(-4000) });
  }

  const vitest = packageDir(appDir, "vitest");
  if (!vitest || !existsSync(join(appDir, "test"))) {
    const output_tail = "No tests found: add a test script to package.json, or a test/ folder.";
    return finish({ ok: false, command: "npm test", output_tail });
  }
  const root = vitestRoot(appDir);
  const filter = `${relative(root, join(appDir, "test")).replaceAll("\\", "/")}/`;
  const tmp = mkdtempSync(join(tmpdir(), "srv-studio-test-"));
  try {
    const report = join(tmp, "report.json");
    const { code, output } = await run(
      process.execPath,
      [join(vitest, "vitest.mjs"), "run", filter, "--reporter=json", `--outputFile=${report}`],
      root,
    );
    const json = JSON.parse(readText(report) ?? "null") as VitestReport | null;
    const failures = (json?.testResults ?? []).flatMap((file) => {
      const failed = file.assertionResults.filter((t) => t.status === "failed");
      if (failed.length === 0 && file.status === "failed") {
        return [{ name: relative(root, file.name), message: file.message ?? "" }];
      }
      return failed.map((t) => ({ name: t.fullName, message: t.failureMessages?.[0] ?? "" }));
    });
    return finish({
      ok: code === 0,
      command: `vitest run ${filter}`,
      passed: json?.numPassedTests ?? null,
      failed: json?.numFailedTests ?? null,
      failures: failures.slice(0, 20),
      output_tail: code === 0 ? "" : output.slice(-4000),
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
