// "node gen/ops.ts trial": the app itself, started as it runs for real, on an empty database in a
// temporary folder. It sees what no reading of the code can: that the app starts without what is
// only there for development, lets nobody in, can be backed up and put back, and stops.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { makeBackup } from "./backup.ts";
import { readMigrations } from "./changes.ts";
import { placeholders, variablesOf } from "./config.ts";
import { createDatabase } from "./migrate.ts";
import { readBackup, restoreBackup } from "./restore.ts";
import type { Doc } from "./util.ts";

interface Command {
  doc: Doc;
  root: string;
  made_by: string;
}

export interface TrialResult {
  /** What the app did as it must. */
  did: string[];
  /** What a person should know. */
  notes: string[];
  problems: string[];
}

/** What src/main.ts of a trial tells the one who started it. */
export interface TrialStarted {
  trial: "started";
  url: string;
  /** The app let in a request that only said itself who it was from. */
  fooled: boolean;
  signsIn: boolean;
}

const PUBLIC_URL = "https://app.example.com";

/** Only what the system needs, so that no real key is there, whoever asks for it. */
function cleanEnvironment(home: string): Record<string, string> {
  const keep = [
    "PATH",
    "Path",
    "SystemRoot",
    "SYSTEMROOT",
    "windir",
    "ComSpec",
    "PATHEXT",
    "LANG",
    "TZ",
  ];
  const env: Record<string, string> = {};
  for (const name of keep) if (process.env[name]) env[name] = process.env[name]!;
  for (const name of ["HOME", "USERPROFILE", "TMPDIR", "TEMP", "TMP"]) env[name] = home;
  return env;
}

interface Child {
  started: TrialStarted;
  /** Asks it to stop, and gives the exit code. */
  stop(): Promise<number | null>;
  process: ChildProcess;
}

function start(root: string, env: Record<string, string>, output: string[]): Promise<Child> {
  const args = ["--disable-warning=ExperimentalWarning", "src/main.ts", "--trial"];
  const child = spawn(process.execPath, args, {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const hear = (data: Buffer) => output.push(data.toString());
  child.stdout!.on("data", hear);
  child.stderr!.on("data", hear);
  const ended = new Promise<number | null>((done) => child.on("close", (code) => done(code)));
  return new Promise((done, failed) => {
    const late = setTimeout(() => {
      child.kill("SIGKILL");
      failed(new Error("The app did not start in 60 seconds."));
    }, 60_000);
    void ended.then((code) => {
      clearTimeout(late);
      failed(new Error(`The app did not start (exit code ${code}):\n${output.join("").trim()}`));
    });
    child.on("message", (message: TrialStarted) => {
      if (message?.trial !== "started") return;
      clearTimeout(late);
      done({
        started: message,
        process: child,
        stop() {
          // There are no signals on Windows: kill would end it at once there.
          if (process.platform === "win32") child.send("stop");
          else child.kill("SIGTERM");
          const limit = setTimeout(() => child.kill("SIGKILL"), 30_000);
          return ended.finally(() => clearTimeout(limit));
        },
      });
    });
  });
}

const HEADERS = [
  "content-security-policy",
  "x-content-type-options",
  "referrer-policy",
  "x-frame-options",
  "strict-transport-security",
  "x-request-id",
];

/** Runs the app, and tells what it did and did not do. */
export async function runTrial({ doc, root, made_by }: Command): Promise<TrialResult> {
  const result: TrialResult = { did: [], notes: [], problems: [] };
  const { did, notes, problems } = result;
  const id: string = doc.service.id;
  const folder = mkdtempSync(join(tmpdir(), "vard-trial-"));
  const database = join(folder, `${id}.db`);
  const backups = join(folder, "backups");
  const output: string[] = [];
  const children: ChildProcess[] = [];
  try {
    mkdirSync(backups);
    const migrations = readMigrations(root, made_by);
    createDatabase(database, doc, migrations);
    // What src/config.ts declares gets a value that fits and means nothing.
    const config = join(root, "src/config.ts");
    const exported = existsSync(config) ? await import(pathToFileURL(config).href) : {};
    const env = {
      ...cleanEnvironment(folder),
      ...Object.assign({}, ...Object.values(exported).filter(variablesOf).map(placeholders)),
      NODE_ENV: "production",
      DATABASE: database,
      PUBLIC_URL,
      BACKUP_DIR: backups,
      HOST: "127.0.0.1",
      PORT: "0",
    };
    const child = await start(root, env, output);
    children.push(child.process);
    did.push("started");
    const { url, fooled, signsIn } = child.started;
    const ask = async (method: string, path: string, body?: string, more = {}) => {
      const headers = {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...more,
      };
      const reply = await fetch(url + path, { method, headers, body });
      const text = await reply.text();
      const type = reply.headers.get("content-type") ?? "";
      return { status: reply.status, headers: reply.headers, text, json: /json/.test(type) };
    };

    for (const path of ["/health/live", "/health/ready"]) {
      const { status, headers } = await ask("GET", path);
      if (status !== 200) problems.push(`GET ${path} was answered ${status}, and must be 200.`);
      const missing = HEADERS.filter((name) => !headers.has(name));
      if (missing.length) problems.push(`GET ${path} lacks the headers ${missing.join(", ")}.`);
    }
    for (const path of ["/dev/users", "/health/other"]) {
      const { status } = await ask("GET", path);
      if (status !== 404) problems.push(`GET ${path} was answered ${status}, and must be 404.`);
    }

    // Without sign-in. What is open to everybody is named, and not called: a command could reach
    // something real through a port.
    const openTo = (def: any) =>
      (def.clients ?? []).some((client: string) => doc.clients[client]?.auth === "none");
    const everybody: string[] = [];
    let refused = 0;
    for (const [area, all] of [
      ["views", doc.views],
      ["commands", doc.commands],
      ["options", doc.choice_sets],
    ] as const) {
      for (const [name, def] of Object.entries<any>(all ?? {})) {
        if (openTo(def)) {
          everybody.push(name);
          continue;
        }
        const { status } = await ask("POST", `/api/${area}/${name}`, "{}");
        if (status === 401) refused += 1;
        else problems.push(`${name} without sign-in was answered ${status}, and must be 401.`);
      }
    }
    did.push(`refused ${refused} operations without sign-in`);
    if (everybody.length) {
      notes.push(`open without sign-in: ${everybody.join(", ")}. A person must have approved this`);
    }
    if (fooled) {
      problems.push(
        "src/auth.ts lets in a request that only says itself who it is from, in Vard-Dev-Actor. Anyone can be any user.",
      );
    }
    if (signsIn) {
      const large = JSON.stringify({ login: "x".repeat(1_048_577), password: "x" });
      const { status } = await ask("POST", "/auth/sign-in", large, { Origin: PUBLIC_URL });
      if (status !== 413)
        problems.push(`A body that is too large was answered ${status}, and must be 413.`);
    }

    // A backup while it runs, put back where there is nothing, and a server on that.
    const { file } = makeBackup(database, backups, { services: [id], keep: 1 });
    const other = join(folder, "restored.db");
    const backup = readBackup(file, doc, migrations);
    restoreBackup({ backup, database: other, current: null, skipEvents: true, production: true });
    const again = await start(root, { ...env, DATABASE: other }, output);
    children.push(again.process);
    const { status } = await fetch(`${again.started.url}/health/ready`);
    if (status === 200) did.push("backup restored");
    else problems.push(`The app was not ready on a database that was put back: ${status}.`);
    await again.stop();

    const began = performance.now();
    const code = await child.stop();
    const seconds = ((performance.now() - began) / 1000).toFixed(1);
    if (code === 0) did.push(`stopped in ${seconds} s`);
    else
      problems.push(
        `The app ended with the code ${code} when it was asked to stop, and must end with 0.`,
      );
    if (problems.length)
      problems.push(`What the app wrote:\n${output.join("").trim().slice(-4000)}`);
  } catch (err: any) {
    problems.push(err?.message ?? String(err));
  } finally {
    for (const child of children) if (child.exitCode === null) child.kill("SIGKILL");
    // Windows can hold a file for a moment after its process has ended.
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  return result;
}

export async function trialCommand(given: Command, json: boolean): Promise<number> {
  const result = await runTrial(given);
  const { did, notes, problems } = result;
  if (json) console.log(JSON.stringify(result));
  else {
    for (const problem of problems) console.error(`FAIL  ${problem}`);
    for (const note of notes) console.log(`note  ${note}`);
    if (!problems.length) console.log(`ok    ${did.join(", ")}`);
  }
  return problems.length ? 1 : 0;
}
