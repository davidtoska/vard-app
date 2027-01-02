// "vard-app production": whether an app is fit to be used by others, as far as a tool can see it.
// What it cannot see is a list for a person, at the end.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TrialResult } from "../runtime/trial.ts";
import { DEPLOY_FILES } from "./deploy.ts";
import { startFiles } from "./generate.ts";
import { appGuide } from "./guide.ts";
import { releaseCheck } from "./migration.ts";
import { APPROVE, approvalOf, REVIEW_FILE } from "./review.ts";
import { peopleClients, ROLE_DRAFT } from "./sign-in.ts";
import { withoutComments } from "./source.ts";
import { guideNotes, NEW_GUIDE } from "./upgrade.ts";

type Doc = Record<string, any>;

export interface Check {
  id: string;
  /** Each is something to change before others use the app. */
  problems: string[];
  /** Something a person should know. */
  notes?: string[];
  /** What was seen, when nothing was wrong. */
  fine: string;
}

const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : null);

function filesIn(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}

/** The scripts that an app starts with today, and this one does not have. */
function scriptsMissing(dir: string): string[] {
  const text = read(join(dir, "package.json"));
  if (text === null) return [];
  const have = JSON.parse(text).scripts ?? {};
  return Object.keys(startManifest().scripts).filter((name) => have[name] === undefined);
}
const startManifest = (): { scripts: Record<string, string> } =>
  JSON.parse(startFiles("app", "0.0.0")["package.json"]!);

/** What tsconfig.json includes. Null when it is not there, says nothing of it, or has comments. */
function included(dir: string): { config: Doc; include: string[] } | null {
  try {
    const config = JSON.parse(read(join(dir, "tsconfig.json")) ?? "null");
    return Array.isArray(config?.include) ? { config, include: config.include } : null;
  } catch {
    return null;
  }
}
const MIGRATIONS = /^(\.\/)?(migrations(\/.*)?|\*\*\/\*.*|\.)$/;
function checksMigrations(dir: string): boolean {
  const found = included(dir);
  if (found) return found.include.some((path) => MIGRATIONS.test(path));
  const text = read(join(dir, "tsconfig.json"));
  // Without "include" it is every file. With comments in it, the word is looked for.
  return text === null || !/"include"/.test(text) || text.includes("migrations");
}

/** What is generated, and what git keeps. */
function files(dir: string): Check {
  const problems: string[] = [];
  const cli = fileURLToPath(
    new URL(import.meta.url.endsWith(".ts") ? "./bin.ts" : "./bin.js", import.meta.url),
  );
  const check = spawnSync(process.execPath, [cli, "check", "."], { cwd: dir, encoding: "utf8" });
  if (check.status !== 0) {
    problems.push(`"npm run gen" must be run first:\n${(check.stderr || check.stdout).trim()}`);
  }
  if (!existsSync(join(dir, "package-lock.json"))) {
    problems.push(
      'There is no package-lock.json, so another version of a package can run than the one that was tried. Run "npm install", and commit it.',
    );
  }
  const notes: string[] = [];
  const git = spawnSync("git", ["ls-files", "-z"], { cwd: dir, encoding: "utf8" });
  if (git.status === 0) {
    const tracked = git.stdout
      .split("\0")
      .filter(
        (path) =>
          (/(^|\/)\.env[^/]*$/.test(path) && !/\.(example|sample|template)$/.test(path)) ||
          /^data\//.test(path) ||
          /\.db([-.][^/]*)?$/.test(path),
      );
    if (tracked.length) {
      problems.push(
        `git keeps ${tracked.slice(0, 5).join(", ")}. Secrets and the rows of an app do not belong there: run "git rm --cached" on them, and see them as read by everyone who has the repository.`,
      );
    }
  } else notes.push("git does not know the folder, so what it keeps was not looked at");
  const missing = Object.keys(DEPLOY_FILES).filter((path) => !existsSync(join(dir, path)));
  if (missing.length) {
    notes.push(`${missing.join(", ")}: not there. "npx vard-app production --files" writes them`);
  }
  const lacks = scriptsMissing(dir);
  if (lacks.length) {
    notes.push(
      `package.json lacks the scripts ${lacks.join(", ")}. "npx vard-app production --files" adds them`,
    );
  }
  if (!checksMigrations(dir)) {
    notes.push(
      'tsconfig.json does not include "migrations", so a mistake in a file that changes stored rows is not seen by "npm run check". Add it under "include"',
    );
  }
  notes.push(...guideNotes(dir).map((note) => note.replace(/\.$/, "")));
  return { id: "files", problems, notes, fine: "what is generated is up to date" };
}

/** Whether src/main.ts leaves the server to gen/server.ts. */
export const usesServer = (main: string): boolean =>
  /\bstartServer\s*\(/.test(withoutComments(main));

function server(dir: string): Check {
  const main = read(join(dir, "src/main.ts"));
  const problems: string[] = [];
  if (main === null) problems.push('There is no src/main.ts. Run "npm run gen".');
  else if (!usesServer(main)) {
    problems.push(
      'src/main.ts starts a server of its own, so it has no request log, limits, safe headers or graceful stop. Replace it as "An app from before" in node_modules/vard-app/docs/production.md says.',
    );
  }
  return { id: "server", problems, fine: "src/main.ts uses startServer" };
}

/** Whether somebody gets the events that the service has. */
function events(dir: string, doc: Doc): Check {
  const names = Object.keys(doc.events ?? {});
  const check: Check = { id: "events", problems: [], fine: "the service has none" };
  if (!names.length) return check;
  const main = withoutComments(read(join(dir, "src/main.ts")) ?? "");
  const about = `The service emits ${names.join(", ")}, and`;
  if (!/\bonEvent\b/.test(main)) {
    const notes = [
      `${about} src/main.ts has no onEvent. They are kept in the database, and all of them are sent when it gets one`,
    ];
    return { ...check, notes, fine: "they are kept, and nobody gets them yet" };
  }
  if (/\bonEvent\s*(?::\s*(?:async\s*)?\([^)]*\)\s*=>|\([^)]*\))\s*\{\s*\}/.test(main)) {
    const notes = [
      `${about} onEvent in src/main.ts does nothing, so each is marked as sent and nobody has got it. Remove onEvent until it is written: then they are kept`,
    ];
    return { ...check, notes, fine: "they are given to onEvent" };
  }
  return { ...check, fine: "src/main.ts gives them to onEvent" };
}

function drafts(dir: string): Check {
  const name = (path: string) => path.slice(dir.length + 1).replaceAll("\\", "/");
  const problems: string[] = [];
  for (const path of [...filesIn(join(dir, "src")), ...filesIn(join(dir, "test"))]) {
    if (!path.endsWith(".ts")) continue;
    const text = readFileSync(path, "utf8");
    if (/^(?!\s*\/\/).*is not written yet/m.test(text)) {
      problems.push(`${name(path)} has something that is not written yet.`);
    }
    if (text.includes('todo: "a draft from vard-app"')) {
      problems.push(`${name(path)} has a test that is a draft, and proves nothing.`);
    }
  }
  return { id: "drafts", problems, fine: "no handler, port or test is a draft" };
}

function signIn(dir: string, doc: Doc): Check {
  const text = read(join(dir, "src/auth.ts")) ?? "";
  const problems: string[] = [];
  const notes: string[] = [];
  if (text.includes(ROLE_DRAFT)) {
    problems.push("src/auth.ts does not say which role a user has, so nobody can sign in.");
  }
  if (text.includes("VARD_DEV_AUTH")) {
    problems.push(
      "src/auth.ts has a sign-in for development of its own. vard-app has one that only works on the machine of the one who develops: see docs/signing-in.md of vard-app, and remove this.",
    );
  }
  if (peopleClients(doc).length && !/\bdefineSignIn\b/.test(text)) {
    notes.push(
      "src/auth.ts does not use defineSignIn. Protection against requests from other sites, limits on attempts and the end of a session are then up to it",
    );
  }
  return { id: "sign-in", problems, notes, fine: "no sign-in for development" };
}

/** Whether a person has approved who may see and do what, as the service is now. */
function approval(dir: string): Check {
  const check = { id: "approval", problems: [] as string[], fine: "" };
  let found: ReturnType<typeof approvalOf>;
  try {
    found = approvalOf(dir);
  } catch (err: any) {
    return { ...check, problems: [err.message] };
  }
  const how = `"npx vard-app approve" shows it, and a person who has read it approves it: ${APPROVE}`;
  if (!found) check.problems.push(`There is no ${REVIEW_FILE}. Run "npm run gen".`);
  else if (found.waiting.length || found.lost) {
    check.problems.push(
      `Changes in who may see and do what, or in stored rows, wait for a person. ${how}`,
    );
  } else if (!found.approved) {
    check.problems.push(`No person has approved the service. ${how}`);
  } else check.fine = `${found.approved.by} approved the service on ${found.approved.at}`;
  return check;
}

function migrations(dir: string, doc: Doc): Check {
  const { code, lines } = releaseCheck(dir, doc);
  return {
    id: "migrations",
    problems: code === 0 ? [] : [lines.join("\n")],
    fine: lines.join(" ").replace(/\.$/, ""),
  };
}

/** What in a page the policy of the server would stop, so that the page would not work. */
export function notAllowed(html: string): string[] {
  const found: string[] = [];
  const page = html.replace(/<!--[\s\S]*?-->/g, "");
  if (/<script\b(?![^>]*\ssrc=)[^>]*>/i.test(page)) found.push("a script in the page itself");
  if (/<style\b/i.test(page)) found.push("a style in the page itself");
  if (/<[^>]+\sstyle=/i.test(page)) found.push("a style attribute");
  if (/<[^>]+\son[a-z]+=/i.test(page)) found.push("a handler in an attribute, such as onclick");
  for (const [, tag, address] of page.matchAll(
    /<(script|link|img|iframe)\b[^>]*\s(?:src|href)=["']?([^"'\s>]+)/gi,
  )) {
    const own = address!.startsWith("/") && !address!.startsWith("//");
    if (!own && !(tag!.toLowerCase() === "img" && address!.startsWith("data:"))) {
      found.push(`${address}, which is not a file of the app`);
    }
  }
  return found;
}

function screens(dir: string): Check {
  const fine = "the screens are built, and load only what is the app's own";
  if (!existsSync(join(dir, "interface.vard-ui.ts"))) {
    return { id: "screens", problems: [], fine: "the app has none" };
  }
  const built = join(dir, "dist/web/index.html");
  const html = read(built);
  if (html === null) {
    return { id: "screens", problems: ['They are not built. Run "npm run build".'], fine };
  }
  const problems = notAllowed(html).map(
    (what) => `dist/web/index.html has ${what}. The server lets no browser use it.`,
  );
  const at = statSync(built).mtimeMs;
  const newer = [...filesIn(join(dir, "web")), ...filesIn(join(dir, "gen/ui"))].some(
    (path) => statSync(path).mtimeMs > at,
  );
  const notes = newer
    ? ['a file of the screens is newer than what is built. Run "npm run build" before you copy it']
    : [];
  return { id: "screens", problems, notes, fine };
}

function uploads(doc: Doc): Check {
  const limit = 50_000_000;
  const problems: string[] = [];
  let most = 0;
  for (const [command, def] of Object.entries<any>(doc.commands ?? {})) {
    for (const [input, { file }] of Object.entries<any>(def.input ?? {})) {
      if (!file) continue;
      most = Math.max(most, file.max_bytes);
      if (file.max_bytes > limit) {
        problems.push(
          `${input} of ${command} takes files of ${Math.round(file.max_bytes / 1e6)} MB. A file is held in memory and stored in the database, so 50 MB is the most.`,
        );
      }
    }
  }
  const fine = most ? `no file is above ${Math.ceil(most / 1e6)} MB` : "the app takes no files";
  return { id: "uploads", problems, fine };
}

/** What the code of the app reads from the environment, and src/config.ts does not have. */
function undeclared(dir: string, names: string[], taken: string[]): string[] {
  const where = new Map<string, string[]>();
  for (const path of filesIn(join(dir, "src"))) {
    if (!/\.tsx?$/.test(path)) continue;
    const code = withoutComments(readFileSync(path, "utf8"));
    const found = [
      ...code.matchAll(/\bprocess\.env(?:\??\.(\w+)|(?:\?\.)?\[\s*["'`](\w+)["'`]\s*\])/g),
    ].map((match) => match[1] ?? match[2]!);
    for (const [, list] of code.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b(?!\s*[.[])/g)) {
      for (const part of list!.split(",")) {
        const name = /^\s*(\w+)/.exec(part)?.[1];
        if (name) found.push(name);
      }
    }
    const short = path.slice(dir.length + 1).replaceAll("\\", "/");
    for (const name of new Set(found)) {
      if (names.includes(name) || taken.includes(name)) continue;
      where.set(name, [...(where.get(name) ?? []), short]);
    }
  }
  return [...where].map(
    ([name, files]) =>
      `${files.join(" and ")} ${files.length === 1 ? "reads" : "read"} process.env.${name}, and src/config.ts does not have it. The server then starts without it, and a secret in it is not kept out of the log. Declare it there, and use config.${name}.`,
  );
}

/**
 * What the app needs from outside. The values are where it runs, and mostly not here, so what is
 * asked of a secret there is said. One that is set here is looked at as the server would.
 */
function config(dir: string): Check {
  const check = { id: "config", problems: [] as string[], notes: [] as string[] };
  const there = existsSync(join(dir, "src/config.ts"));
  const script = `
import { configProblems, TAKEN, variablesOf } from "./gen/runtime/config.ts";
${there ? 'import * as given from "./src/config.ts";' : "const given = {};"}
const env = { ...process.env, NODE_ENV: "production" };
const found = { taken: TAKEN, names: [], secrets: [], problems: [] };
for (const config of Object.values(given)) {
  for (const [name, { kind }] of Object.entries(variablesOf(config) ?? {})) {
    found.names.push(name);
    if (kind === "secret") found.secrets.push(name);
  }
  found.problems.push(...configProblems(config, env).filter((p) => !/^\\w+ is not set: /.test(p)));
}
console.log(JSON.stringify(found));`;
  const run = spawnSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", script],
    { cwd: dir, encoding: "utf8" },
  );
  try {
    const { taken, names, secrets, problems } = JSON.parse(run.stdout.trim().split("\n").at(-1)!);
    if (secrets.length) {
      check.notes.push(
        `${secrets.join(", ")}: a secret must have 16 characters or more where the app runs, or the server does not start`,
      );
    }
    problems.push(...undeclared(dir, names, taken));
    const fine = !there
      ? "no src/config.ts"
      : names.length
        ? `src/config.ts has ${names.join(", ")}`
        : "the app needs nothing";
    return { ...check, problems, fine };
  } catch {
    const said = `${run.stdout ?? ""}${run.stderr ?? ""}`.trim();
    return { ...check, problems: [`src/config.ts could not be read:\n${said}`], fine: "" };
  }
}

function trial(dir: string): Check {
  const run = spawnSync(process.execPath, ["gen/ops.ts", "trial", "--json"], {
    cwd: dir,
    encoding: "utf8",
  });
  const line = run.stdout?.trim().split("\n").at(-1) ?? "";
  try {
    const { did, notes, problems } = JSON.parse(line) as TrialResult;
    return { id: "trial", problems, notes, fine: did.join(", ") };
  } catch {
    const said = `${run.stdout ?? ""}${run.stderr ?? ""}`.trim();
    return { id: "trial", problems: [`It could not be run:\n${said}`], fine: "" };
  }
}

/** A server that runs, from where the one who asks is. Nothing is changed in it. */
export async function checkAddress(given: string, doc: Doc): Promise<Check> {
  const problems: string[] = [];
  const notes: string[] = [];
  const check = { id: "url", problems, notes, fine: `${given} answers as it must` };
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    problems.push(`${given} is not an address, such as https://app.example.com.`);
    return check;
  }
  const ask = (path: string, init: RequestInit = {}) =>
    fetch(new URL(path, url), { redirect: "manual", signal: AbortSignal.timeout(15_000), ...init });
  const isJson = (reply: Response) => /json/.test(reply.headers.get("content-type") ?? "");
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  try {
    if (url.protocol !== "https:") {
      if (local) notes.push("https was not looked at, since the address is of this machine");
      else
        problems.push(
          "The address is not https, so passwords and sessions can be read on the way.",
        );
    } else {
      const plain = new URL("/", url);
      plain.protocol = "http:";
      // The port of https is not one that http answers on.
      plain.port = "";
      try {
        const reply = await fetch(plain, {
          redirect: "manual",
          signal: AbortSignal.timeout(15_000),
        });
        const to = reply.headers.get("location") ?? "";
        if (reply.status < 300 || reply.status > 399 || !to.startsWith("https:")) {
          problems.push(`${plain.href} does not lead to https.`);
        }
      } catch {
        // Nothing answers there, which is safe.
      }
    }
    const ready = await ask("/health/ready");
    const state = isJson(ready) ? ((await ready.json()) as { ok?: unknown }).ok : undefined;
    if (ready.status !== 200 || state !== true) {
      problems.push(
        `/health/ready was answered ${ready.status}${isJson(ready) ? "" : ", and not with JSON"}. It must say that the server is ready.`,
      );
    }
    const page = await ask("/");
    const wanted = ["content-security-policy", "x-content-type-options", "x-frame-options"];
    if (url.protocol === "https:") wanted.push("strict-transport-security");
    const missing = wanted.filter((name) => !page.headers.has(name));
    if (missing.length) problems.push(`The page lacks the headers ${missing.join(", ")}.`);

    // What is only for development.
    for (const path of ["/dev/users", "/auth/development"]) {
      const reply = await ask(path);
      if (reply.status === 200 && isJson(reply)) {
        problems.push(
          `${path} names the users of the app to anyone. The server runs for development.`,
        );
      }
    }
    const closed = Object.entries<any>(doc.views ?? {}).find(
      ([, view]) => !view.clients.some((client: string) => doc.clients[client]?.auth === "none"),
    );
    if (closed) {
      const [name, view] = closed;
      const actor = {
        client: view.clients[0],
        id: "00000000-0000-7000-8000-000000000000",
        role: doc.roles[0],
      };
      const reply = await ask(`/api/views/${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Vard-Dev-Actor": JSON.stringify(actor) },
        body: "{}",
      });
      if (reply.status !== 401) {
        problems.push(`${name} without sign-in was answered ${reply.status}, and must be 401.`);
      }
    }
  } catch (err: any) {
    problems.push(`${url.href} does not answer: ${err?.cause?.message ?? err?.message ?? err}`);
  }
  return check;
}

const BY_HAND = [
  "Backups are on another disk, copied to another place, and one has been put back from there",
  "Someone is told when /health/ready fails, or when the log has an error",
  "The certificate of the address is renewed by itself",
  "It is decided for how long backups keep what somebody has asked to have deleted",
];

/** What git is told in an app. A file that is there gets what it lacks. */
export const KEPT_OUT = [".gitignore", ".gitattributes"];

/**
 * Adds the lines of `wanted` that a file for git lacks, and gives them. They come first, since the
 * last line that fits is the one that holds: what somebody wrote still does. Nothing is done when
 * there is no such file.
 */
export function addLines(path: string, wanted: string): string[] {
  const text = read(path);
  if (text === null) return [];
  // node_modules, /node_modules and node_modules/ keep the same out.
  const plain = (line: string) =>
    line
      .trim()
      .replace(/\s+/g, " ")
      .replace(/^\/|\/$/g, "");
  const have = new Set(text.split(/\r?\n/).map(plain));
  const lacks: string[] = [];
  for (const [i, line] of wanted.split("\n").entries()) {
    if (line === "" || have.has(plain(line))) continue;
    // A line with ! opens what the line before it closes, and does nothing before one further down.
    if (line.startsWith("!") && !lacks.includes(wanted.split("\n")[i - 1]!)) continue;
    lacks.push(line);
  }
  if (lacks.length) {
    const end = text.includes("\r\n") ? "\r\n" : "\n";
    writeFileSync(path, lacks.map((line) => line + end).join("") + text);
  }
  return lacks;
}

const nameOf = (manifest: string | null, dir: string): string =>
  (manifest && JSON.parse(manifest).name) || basename(dir);

/** Writes the files, the scripts and the settings that an app from before lacks, and nothing over another. */
export function writeDeployFiles(dir: string): string[] {
  const done: string[] = [];
  for (const [path, text] of Object.entries(DEPLOY_FILES)) {
    if (existsSync(join(dir, path))) continue;
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    done.push(`new: ${path}`);
  }
  const manifest = join(dir, "package.json");
  const text = read(manifest);
  if (text !== null) {
    const have = JSON.parse(text);
    const want = startManifest().scripts;
    const names = scriptsMissing(dir);
    if (names.length) {
      have.scripts = {
        ...have.scripts,
        ...Object.fromEntries(names.map((name) => [name, want[name]])),
      };
      writeFileSync(manifest, `${JSON.stringify(have, null, 2)}\n`);
      done.push(`changed: package.json, with the scripts ${names.join(", ")}`);
    }
  }
  const found = included(dir);
  if (found && !checksMigrations(dir)) {
    found.config.include = [...found.include, "migrations"];
    writeFileSync(join(dir, "tsconfig.json"), `${JSON.stringify(found.config, null, 2)}\n`);
    done.push('changed: tsconfig.json, with "migrations" in include');
  }
  if (guideNotes(dir).length && !existsSync(join(dir, NEW_GUIDE))) {
    // Whoever has an AGENTS.md has an app: nothing of the small one that a new app starts with.
    writeFileSync(join(dir, NEW_GUIDE), appGuide(nameOf(text, dir), true, true));
    done.push(`new: ${NEW_GUIDE}, to take the place of AGENTS.md when your own is moved into it`);
  }
  const ignore = join(dir, ".gitignore");
  const wanted = startFiles("app", "0.0.0")[".gitignore"]!;
  if (existsSync(ignore)) {
    const lacks = addLines(ignore, wanted);
    if (lacks.length) done.push(`changed: .gitignore, with ${lacks.join(" ")}`);
  } else {
    writeFileSync(ignore, wanted);
    done.push("new: .gitignore");
  }
  return done;
}

/** Runs every check, shows what it found, and gives the exit code. */
export async function production(dir: string, doc: Doc, url?: string): Promise<number> {
  const checks: Check[] = [
    files(dir),
    server(dir),
    events(dir, doc),
    drafts(dir),
    signIn(dir, doc),
    approval(dir),
    migrations(dir, doc),
    screens(dir),
    uploads(doc),
    config(dir),
  ];
  // The trial of a server that is not gen/server.ts would only say that it did not start.
  if (!checks[1]!.problems.length) checks.push(trial(dir));
  if (url !== undefined) checks.push(await checkAddress(url, doc));
  const show = (what: string, id: string, text: string) =>
    console.log(
      `${what.padEnd(5)} ${id.padEnd(11)}${text.replaceAll("\n", `\n${" ".repeat(17)}`)}`,
    );
  let failed = 0;
  for (const { id, problems, notes, fine } of checks) {
    for (const problem of problems) show("FAIL", id, problem);
    failed += problems.length;
    if (!problems.length) show("ok", id, fine);
    for (const note of notes ?? []) show("note", id, `${note}.`);
  }
  console.log("\nA person must see to this:");
  for (const line of BY_HAND) console.log(`  [ ] ${line}`);
  console.log(
    failed
      ? `\nNot ready: ${failed} ${failed === 1 ? "thing" : "things"} to change before others use the app.`
      : "\nNothing that a tool can see is in the way.",
  );
  return failed ? 1 : 0;
}
