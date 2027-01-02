#!/usr/bin/env node
// The vard-app command: from a service and its screens to an application.
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { lostToNpm } from "../runtime/util.ts";
import { DEPLOY_FILES } from "./deploy.ts";
import { declared } from "./drafts.ts";
import {
  type Generated,
  generate,
  handlerPath,
  InvalidDocument,
  NamesTaken,
  startFiles,
  testPath,
} from "./generate.ts";
import { appGuide } from "./guide.ts";
import {
  draftMigration,
  migrationsOf,
  type Outcome,
  release,
  releaseCheck,
  releaseFrom,
  waitingFor,
} from "./migration.ts";
import { addLines, KEPT_OUT, production, usesServer, writeDeployFiles } from "./production.ts";
import { CSS_TARGET } from "./react.ts";
import {
  APPROVE,
  aboutReview,
  approvalOf,
  approvedBy,
  type Change,
  DECIDED,
  type Diff,
  firstVersion,
  IN_USE,
  isKept,
  KEPT,
  KEPT_FILE,
  keepReview,
  newReview,
  notCompared,
  REVIEW_FILE,
  ReviewUnreadable,
  reviewOf,
  waitingText,
  wholeService,
  withRules,
  withService,
} from "./review.ts";
import { PACKAGE } from "./self.ts";
import { peopleClients, ROLE_DRAFT } from "./sign-in.ts";
import { withoutComments } from "./source.ts";
import { templateFiles } from "./template.ts";
import { InvalidInterface } from "./ui.ts";
import { guideNotes, librariesDiffer, upgradeNotes } from "./upgrade.ts";

const USAGE = `vard-app: from an idea to an application, on Node.js and SQLite with screens in React

  vard-app init [folder]    Makes a start app in an empty folder, ready to run: the files of
                            "new", then "npm install" and "gen". --no-install: only the files.
  vard-app new [folder]     Starts an app in the folder: a small app that runs, to change into
                            yours, with a guide in AGENTS.md. --empty: without the small app.
  vard-app gen [folder]     Checks the service and the screens, and writes everything generated.
  vard-app check [folder]   Writes nothing, and fails if a generated file is not up to date.
  vard-app approve [folder] Shows what nobody has approved yet: who may see or do more than
                            before. --by "<name>": a person, who approves it.
  vard-app dev [folder]     Runs the app for development: the server, where a request says itself
                            who it is from, and the screens. --api: only the server.
  vard-app reset [folder]   Removes the database for development, data/<service id>.db. It is
                            made again, empty, when the server starts.

  vard-app production [folder]
                            Whether the app is fit for others to use: looks at the code, and
                            starts the app in production mode on an empty database.
                            --url <address>: also looks at a server that runs there.
                            --files: writes the Dockerfile, the CI and the scripts it lacks,
                            and the guide of this version beside an older AGENTS.md.

  In an app these are scripts of package.json: npm run gen, check, approve, dev, db:reset
  and production.

  For a service that is in use, in the folder of the app:

  vard-app release          Says that the service as it is now is the one in use, in
                            migrations/released.json. --from <vard.json>: an older one is.
                            --check: fails unless the service is what was released.
  vard-app migration <name> Drafts what the rows that are stored become after a change that could
                            lose something or needs a value. Applied with node gen/migrate.ts.

  You write service.vard.ts, the handlers in src/handlers, interface.vard-ui.ts and
  web/styles.css. gen writes the rest: vard.json, service.ts, vard-ui.json and gen/, and once
  a draft of every handler with a first test, and the start files. Files outside gen/ are
  never overwritten. The folder is the one you are in, when none is given.

  vard-app generate [vard.json] [--ui <vard-ui.json>] [--out <folder>] [--check] [--no-scaffold]
      Only the last step of gen: an application from documents that are already built.
      --ui <file>      A vard-ui/1 document for the service. Its screens are written to gen/ui.
      --out <folder>   Where the application is. Default: the folder of the document.
      --check          Writes nothing, and fails if gen/ is not up to date.
      --no-scaffold    Only gen/ and the handlers: no start files and no tests.

Exit codes: 0 = fine, 1 = a check failed, 2 = wrong use or a file that cannot be read.
`;

function listFiles(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory()
      ? listFiles(path, base)
      : [relative(base, path).replaceAll("\\", "/")];
  });
}

/** Without an interface, the screens in gen/ui are not the generator's to remove or to judge. */
const keptScreens = (files: Generated, path: string) =>
  path.startsWith("gen/ui/") && !Object.keys(files.gen).some((p) => p.startsWith("gen/ui/"));

/** The files that differ from what the generator would write. Git may have changed line endings. */
export function outOfDate(out: string, files: Generated): string[] {
  const stale = Object.entries(files.gen)
    .filter(([path, text]) => {
      const file = join(out, path);
      return !existsSync(file) || readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== text;
    })
    .map(([path]) => path);
  const extra = listFiles(join(out, "gen"))
    .map((f) => `gen/${f}`)
    .filter((f) => !Object.hasOwn(files.gen, f) && !keptScreens(files, f));
  const missing = Object.keys(files.once).filter((path) => !existsSync(join(out, path)));
  return [...stale, ...extra, ...missing];
}

/**
 * Handler files that no command uses, for example after a command got a new name. They are never
 * removed, since they are not the generator's. Other files in src/handlers are left alone.
 */
export function handlersWithoutCommand(out: string, commands: string[]): string[] {
  const used = new Set(commands.map(handlerPath));
  return listFiles(join(out, "src/handlers"))
    .filter((f) => /^(\w+\/)?\w+\.ts$/.test(f))
    .map((f) => `src/handlers/${f}`)
    .filter((f) => !used.has(f));
}

export function writeApp(out: string, files: Generated): { written: string[]; created: string[] } {
  const put = (path: string, text: string) => {
    const file = join(out, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  for (const file of listFiles(join(out, "gen"))) {
    const path = `gen/${file}`;
    if (!Object.hasOwn(files.gen, path) && !keptScreens(files, path)) rmSync(join(out, path));
  }
  for (const [path, text] of Object.entries(files.gen)) put(path, text);
  const created: string[] = [];
  for (const [path, text] of Object.entries(files.once)) {
    if (existsSync(join(out, path))) continue;
    put(path, text);
    created.push(path);
  }
  // A first test is written with its handler, and never for a handler that was already there.
  for (const [path, { of, text }] of Object.entries(files.alongside)) {
    if (!created.includes(of) || existsSync(join(out, path))) continue;
    put(path, text);
    created.push(path);
  }
  return { written: Object.keys(files.gen), created };
}

/**
 * The code that a handler runs: its own, and that of the files of the app it imports, such as
 * those in src/lib, without the comments. Nothing in gen/ is the app's own, and
 * a type that is imported runs nothing.
 */
function codeOf(file: string, gen: string, seen = new Set<string>()): string {
  if (seen.has(file) || file.startsWith(gen + sep) || !existsSync(file)) return "";
  if (!statSync(file).isFile()) return "";
  seen.add(file);
  const code = withoutComments(readFileSync(file, "utf8"));
  const imported = code.matchAll(
    /\b(?:(?:import|export)\s+(?!type\b)(?:[\w*{][^;"']*?\bfrom\s*)?|import\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g,
  );
  return [
    code,
    ...[...imported].map(([, path]) => codeOf(resolve(dirname(file), path!), gen, seen)),
  ].join("\n");
}

/**
 * Where a handler no longer fits its command: the list at its top, and errors, events and ports
 * that the command declares and neither the handler nor what it imports names. The file is not the generator's, so it
 * is only told.
 */
export function handlerNotes(out: string, doc: Record<string, any>): string[] {
  const notes: string[] = [];
  for (const [name, command] of Object.entries<any>(doc.commands)) {
    const path = handlerPath(name);
    if (!existsSync(join(out, path))) continue;
    const lines = readFileSync(join(out, path), "utf8").split(/\r?\n/);
    const now = declared(command);
    const listed = lines.flatMap((line) => {
      const found = /^\/\/ {3}((?:reads|creates|updates|deletes|emits|fails with|calls) .*)$/.exec(
        line,
      );
      return found ? [found[1]!.trimEnd()] : [];
    });
    if (listed.length && listed.join("\n") !== now.join("\n")) {
      notes.push(
        `${path}: the list at its top is of ${name} as it was. The command now ${now.join("; ") || "declares nothing"}. Check the handler, and change the list.`,
      );
    }
    const code = codeOf(join(out, path), join(out, "gen"));
    const unused = (kind: string, names: string[]) => {
      for (const item of names) {
        if (!code.includes(item)) {
          notes.push(`${name} declares the ${kind} ${item}, and ${path} never uses it.`);
        }
      }
    };
    // The service itself stops with an error that has a condition, before the handler is run.
    const own = Object.entries<any>(command.errors ?? {}).filter(([, e]) => typeof e === "number");
    unused(
      "error",
      own.map(([code]) => code),
    );
    unused("event", command.emits ?? []);
    unused("port", command.uses_ports ?? []);
  }
  return notes;
}

/**
 * Where the build of the screens would change what web/styles.css says: an app from before
 * vite.config.ts named its browsers, with pairs of colours and a look that is light or dark always.
 */
export function lookNotes(out: string): string[] {
  const [config, styles] = ["vite.config.ts", "web/styles.css"].map((path) =>
    existsSync(join(out, path)) ? readFileSync(join(out, path), "utf8") : "",
  );
  const code = styles!.replace(/\/\*[\s\S]*?\*\//g, "");
  if (!config || /\bcssTarget\b/.test(config)) return [];
  if (!code.includes("light-dark(") || !/(--vui-scheme|color-scheme)\s*:/.test(code)) return [];
  return [
    `vite.config.ts builds for browsers without light-dark(), so the pairs of colours in web/styles.css follow the system of the user in the built screens, and not the scheme it sets. Add this to "build" in vite.config.ts: cssTarget: ${CSS_TARGET},`,
  ];
}

/**
 * What src/main.ts must be given when a service has got its first port. It was written before the
 * port was there, and is not the generator's to change.
 */
export function portNotes(out: string, doc: Record<string, any>): string[] {
  const main = join(out, "src/main.ts");
  const ports = Object.keys(doc.ports ?? {});
  if (ports.length === 0 || !existsSync(main)) return [];
  const code = withoutComments(readFileSync(main, "utf8"));
  if (/\bports\b/.test(code)) return [];
  return [
    `the service has ${ports.length === 1 ? `the port ${ports[0]}` : `the ports ${ports.join(", ")}`}, and src/main.ts does not give the app any. Add this line at its top: import { ports } from "./ports.ts"; and give "ports," to startServer({ ... }) there. What each method does is written in src/ports.ts.`,
  ];
}

/** What src/auth.ts lacks, as long as it has the draft of who has which role. */
export function signInNotes(out: string): string[] {
  const path = join(out, "src/auth.ts");
  if (!existsSync(path) || !readFileSync(path, "utf8").includes(ROLE_DRAFT)) return [];
  return [
    "Nobody can sign in: src/auth.ts does not say which role a user has. Add role to User in service.vard.ts, an enum with the roles of the service, and remove role from src/auth.ts. Or write it there.",
  ];
}

/** What a vite.config.ts that an older vard-app wrote lacks. It belongs to the app: it is told. */
export function viteNotes(out: string): string[] {
  const path = join(out, "vite.config.ts");
  if (!existsSync(path)) return [];
  const text = readFileSync(path, "utf8");
  const notes: string[] = [];
  if (/\bproxy\b/.test(text) && !/\bxfwd: true\b/.test(text)) {
    notes.push(
      'vite.config.ts hides from the server where a request comes from. Never open Vite to the network as it is: anyone there could be any user. See "Moving an app from before" in node_modules/vard-app/docs/signing-in.md.',
    );
  }
  return [...notes, ...lookNotes(out)];
}

/** A server of its own in src/main.ts, as an older vard-app wrote it. It belongs to the app. */
export function serverNotes(out: string): string[] {
  const path = join(out, "src/main.ts");
  if (!existsSync(path) || usesServer(readFileSync(path, "utf8"))) return [];
  return [
    'src/main.ts starts a server of its own, without a request log, limits, safe headers or graceful stop. See "An app from before" in node_modules/vard-app/docs/production.md.',
  ];
}

/** Test files that are named after a command the document does not have. */
export function testsWithoutCommand(out: string, commands: string[]): string[] {
  const used = new Set(commands.map(testPath));
  return listFiles(join(out, "test"))
    .filter((f) => /^\w+\.\w+\.test\.ts$/.test(f))
    .map((f) => `test/${f}`)
    .filter((f) => !used.has(f));
}

interface Run {
  /** The vard.json to generate from. */
  input: string;
  /** The vard-ui.json of the screens, when there is one. */
  ui?: string;
  out: string;
  check: boolean;
  scaffold: boolean;
  /** The two languages have already printed the warnings of their validators. */
  afterLanguages?: boolean;
  /** The screens are written by a later run, so gen/ui is left without a word. */
  beforeScreens?: boolean;
}

/** The last step: an application from documents that are already built. */
function generateFrom(run: Run): number {
  const { input, out } = run;
  let doc: Record<string, any>;
  try {
    doc = JSON.parse(readFileSync(input, "utf8"));
  } catch (err: any) {
    console.error(`Cannot read ${input}: ${err.message}`);
    return 2;
  }
  let ui: unknown;
  try {
    if (run.ui) ui = JSON.parse(readFileSync(run.ui, "utf8"));
  } catch (err: any) {
    console.error(`Cannot read ${run.ui}: ${err.message}`);
    return 2;
  }
  let files: Generated;
  try {
    files = generate(doc, { scaffold: run.scaffold, ui });
  } catch (err) {
    const known =
      err instanceof InvalidDocument ||
      err instanceof InvalidInterface ||
      err instanceof NamesTaken;
    if (!known) throw err;
    console.error(err.message);
    return 1;
  }
  // The app in a folder has a review. Who generates from the document alone does not take it away.
  if (run.afterLanguages || existsSync(join(out, KEPT_FILE))) files.gen[KEPT_FILE] = KEPT;
  // A warning is said once: after the languages, only those that are the generator's own.
  const warnings = run.afterLanguages ? files.own : files.warnings;
  if (!run.beforeScreens) for (const warning of warnings) console.error(`warning: ${warning}`);
  const commands = Object.keys(doc.commands);
  if (!run.beforeScreens) {
    for (const path of handlersWithoutCommand(out, commands)) {
      const name = path.slice("src/handlers/".length, -".ts".length).replace("/", ".");
      console.error(
        `warning: ${path} is the handler of ${name}, and the document has no such command. If the command has a new name, move what you need to the handler of that name. Then remove the file.`,
      );
    }
    for (const path of testsWithoutCommand(out, commands)) {
      const name = path.slice("test/".length, -".test.ts".length);
      console.error(
        `warning: ${path} is named after ${name}, and the document has no such command. Move what you need from it, and remove or rename the file.`,
      );
    }
    for (const note of handlerNotes(out, doc)) console.error(`warning: ${note}`);
    for (const note of [
      ...portNotes(out, doc),
      ...signInNotes(out),
      ...viteNotes(out),
      ...serverNotes(out),
      ...guideNotes(out),
    ]) {
      console.error(`warning: ${note}`);
    }
  }
  // Screens that were written from an interface are there, and this run did not get one.
  const screensLeft =
    ui === undefined && !run.beforeScreens && existsSync(join(out, "gen/ui/app.tsx"));
  if (screensLeft && run.check) {
    console.error(
      "gen/ui has the screens of an interface, and none was given. Add --ui <vard-ui.json> to check them.",
    );
    return 1;
  }
  if (screensLeft) {
    console.error(
      "warning: gen/ui was left as it is. Add --ui <vard-ui.json> to write the screens again.",
    );
  }
  if (run.check) {
    const stale = outOfDate(out, files);
    for (const path of stale) console.error(`not up to date: ${path}`);
    if (stale.length) console.error('Run "vard-app gen" again.');
    return stale.length ? 1 : 0;
  }
  const { written, created } = writeApp(out, files);
  if (!run.beforeScreens) {
    console.log(
      `Wrote ${written.length} files in ${join(relative(process.cwd(), out) || ".", "gen")}.`,
    );
  }
  for (const path of created) console.log(`  new: ${path}`);
  return 0;
}

function generateApp(args: string[]): number {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(args);
  } catch (err: any) {
    console.error(`${err.message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (positionals.length > 1) {
    console.error(USAGE);
    return 2;
  }
  const input = resolve(positionals[0] ?? "vard.json");
  return generateFrom({
    input,
    ui: values.ui ? resolve(values.ui) : undefined,
    out: resolve(values.out ?? dirname(input)),
    check: Boolean(values.check),
    scaffold: !values["no-scaffold"],
  });
}

const parse = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: {
      out: { type: "string" },
      ui: { type: "string" },
      check: { type: "boolean" },
      "no-scaffold": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });

/** The command of one of the two languages, from the packages of the app when it has them. */
function languageCli(name: "vard-spec" | "vard-ui-spec", dir: string): string {
  let entry: string;
  try {
    entry = createRequire(join(dir, "package.json")).resolve(name);
  } catch {
    entry = fileURLToPath(import.meta.resolve(name));
  }
  return join(dirname(entry), "cli.js");
}

/** The package of one of the two languages, from the packages of the app when it has them. */
function languageEntry(name: "vard-spec" | "vard-ui-spec", dir: string): string {
  try {
    return createRequire(join(dir, "package.json")).resolve(name);
  } catch {
    return fileURLToPath(import.meta.resolve(name));
  }
}

const readJson = (path: string): Record<string, any> | null => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

/** The function that compares two services, from the packages of the app when it has them. */
async function languageDiff(dir: string): Promise<Diff> {
  const language = await import(pathToFileURL(languageEntry("vard-spec", dir)).href);
  return language.diff;
}

/**
 * What waits for a person, and how it is approved. What becomes of stored rows is written in a
 * migration as soon as a service is released, and then it is the migration that says what is left
 * to decide: what is released says what rows there can be, whatever was generated since.
 */
function sayWaiting(dir: string, waiting: Change[], service: Record<string, any>, check: boolean) {
  const undecided = waitingFor(dir, service);
  const some = (level: string) => waiting.filter((change) => change.level === level);
  const lines = waitingText(some("review"));
  const data = some("data");
  if (undecided === null) {
    lines.push(...waitingText(data));
    if (data.length) lines.push(`  ${IN_USE}`);
  } else if (undecided.length === 0) lines.push(...waitingText(data, DECIDED));
  // A check says it in the end, when it looks at the migrations.
  else if (!check) lines.push(...undecided);
  if (waiting.length) {
    lines.push(
      `  What waits for a person is said each time, and is kept in ${REVIEW_FILE}, until a person has approved it: ${APPROVE}`,
    );
  }
  if (lines.length) console.error(lines.join("\n"));
}

/** The database the server of the app uses for development, when the server will not start on it. */
async function reportDatabase(dir: string, doc: Record<string, any>) {
  const file = resolve(dir, process.env.DATABASE ?? `data/${doc.service?.id}.db`);
  if (!existsSync(file)) return;
  // node:sqlite says that it is experimental, which is nothing to the one who runs gen.
  const emit = process.emitWarning;
  process.emitWarning = () => {};
  try {
    const { refusalOf } = await import("../runtime/migrate-cli.ts");
    const refused = refusalOf(file, doc, migrationsOf(dir));
    if (refused)
      console.error(`warning: the server will not start:\n  ${refused.replaceAll("\n", "\n  ")}`);
  } catch {
    // It cannot be read now, for example because it is no database. The server says why.
  } finally {
    process.emitWarning = emit;
  }
}

/**
 * Writes vard.json from service.vard.ts, or nothing at all: also when the service is valid, and
 * the generator refuses it, as for an enum with a name that is taken.
 */
function buildService(dir: string, document: string): number {
  const aside = mkdtempSync(join(tmpdir(), "vard-app-"));
  try {
    const built = join(aside, "vard.json");
    const { status, stdout } = spawnSync(
      process.execPath,
      [languageCli("vard-spec", dir), "build", "service.vard.ts", "--out", built],
      { cwd: dir, stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" },
    );
    // What the service itself prints is shown. Where the file is for now is not.
    process.stdout.write(stdout.replace(/^Wrote .*vard\.json\r?\n/m, ""));
    if (status !== 0) {
      console.error(
        'Nothing was generated. When the message does not say enough, "npx tsc --noEmit" names every place in service.vard.ts that does not fit the language.',
      );
      return status ?? 1;
    }
    const text = readFileSync(built, "utf8");
    try {
      generate(JSON.parse(text));
    } catch (err) {
      if (!(err instanceof InvalidDocument || err instanceof NamesTaken)) throw err;
      console.error(`${err.message}\nNothing was written.`);
      return 1;
    }
    writeFileSync(document, text);
    console.log("Wrote vard.json");
    return 0;
  } finally {
    rmSync(aside, { recursive: true, force: true });
  }
}

/**
 * Writes vard-ui.json from the screens. When they are wrong, the language says that nothing was
 * written. It knows of no more than its own file, and the service is written by then.
 */
function buildScreens(dir: string, args: string[]): number {
  const { status, stderr } = spawnSync(
    process.execPath,
    [languageCli("vard-ui-spec", dir), "build", "interface.vard-ui.ts", ...args],
    { cwd: dir, stdio: ["inherit", "inherit", "pipe"], encoding: "utf8" },
  );
  process.stderr.write(
    stderr.replace(/Nothing was written\.(\s*)$/, "Nothing was written of the screens.$1"),
  );
  return status ?? 1;
}

/** Steps 2, 3, 6 and 7 of the workflow for the app in a folder, in that order. */
async function flow(args: string[], check: boolean): Promise<number> {
  if (args.length > 1 || args[0]?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(args[0] ?? ".");
  if (!existsSync(join(dir, "service.vard.ts"))) {
    console.error(
      `There is no service.vard.ts in ${dir}. Write the service there first: the data, the views, the commands and who may do what. "vard-app new" starts an app that has one, with a guide in AGENTS.md.`,
    );
    return 2;
  }
  const differ = librariesDiffer(dir);
  if (differ !== null) {
    console.error(differ);
    return 1;
  }
  const only = check ? ["--check"] : [];
  const run = (name: "vard-spec" | "vard-ui-spec", ...step: string[]) =>
    spawnSync(process.execPath, [languageCli(name, dir), ...step, ...only], {
      cwd: dir,
      stdio: "inherit",
    }).status ?? 1;
  const document = join(dir, "vard.json");
  // Only an older version leaves gen/ without the file that says who approved it.
  const older = !existsSync(join(dir, REVIEW_FILE)) && existsSync(join(dir, "gen/vard.json"));
  let review: ReturnType<typeof reviewOf>;
  try {
    // The service as it was last generated. vard.json can be of a run that failed.
    review = reviewOf(dir, readJson(join(dir, "gen/vard.json")) ?? readJson(document));
  } catch (err) {
    if (!(err instanceof ReviewUnreadable)) throw err;
    console.error(err.message);
    return 2;
  }

  // Step 2: the service becomes vard.json. It is written when it can be generated from.
  let status = check
    ? run("vard-spec", "build", "service.vard.ts", "--out", "vard.json")
    : buildService(dir, document);
  if (status !== 0) return status;
  const service = readJson(document) ?? {};
  // What nobody has approved is kept before anything else can fail.
  review = withService(review, await languageDiff(dir), service);
  const kept = isKept(dir, review);
  const about = aboutReview(dir, review);
  if (about) console.error(about);
  if (older && !review.lost) for (const note of upgradeNotes(service)) console.error(note);
  if (!check) keepReview(dir, review);
  sayWaiting(dir, review.waiting, service, check);
  if (check && !kept) {
    console.error(`not up to date: ${REVIEW_FILE}\nRun "vard-app gen" again.`);
    return 1;
  }
  // Step 3: the names of the service, for the client that the screens are. No interface is there
  // yet to say which one it is: it is web, or the only one that people sign in through.
  const people = service.clients ? peopleClients(service) : [];
  const shown = service.clients?.web ? "web" : people.length === 1 ? people[0]! : null;
  const client = shown === null ? [] : ["--client", shown];
  status = run("vard-ui-spec", "types", "vard.json", ...client, "--out", "service.ts");
  if (status !== 0) return status;
  const hasScreens = existsSync(join(dir, "interface.vard-ui.ts"));
  const common = { input: document, out: dir, check, scaffold: true, afterLanguages: true };
  // Step 3: the application. It is written before the screens are built, so that handlers and
  // tests always have the service as it is now, also when the screens do not fit it yet.
  if (!check && hasScreens) {
    status = generateFrom({ ...common, beforeScreens: true });
    if (status !== 0) return status;
  }
  // Step 6: the screens become vard-ui.json, checked against the service.
  if (hasScreens) {
    const out = ["--service", "vard.json", "--out", "vard-ui.json"];
    status = buildScreens(dir, [...out, ...only]);
    if (status !== 0) {
      if (!check) {
        console.error(
          [
            "",
            "The service was generated, and the screens were not:",
            "  vard.json, service.ts and gen/ are of the service as it is now. Handlers and tests can be written and run against it.",
            "  vard-ui.json and gen/ui are of the screens as they were, until interface.vard-ui.ts fits the service again.",
            '  "npx tsc --noEmit" names the places in interface.vard-ui.ts that use a name service.ts does not have. What is wrong in another way, such as a command that the client of the interface may not run, is only in the lines above.',
          ].join("\n"),
        );
        await reportDatabase(dir, service);
      }
      return status;
    }
  }
  // Steps 3 and 7: the application, and the screens in gen/ui.
  status = generateFrom({ ...common, ui: hasScreens ? join(dir, "vard-ui.json") : undefined });
  if (status === 0) await reportDatabase(dir, service);
  if (status === 0 && check && existsSync(join(dir, "migrations"))) status = checkMigrations(dir);
  return status;
}

/**
 * A person approves what waits. The tool cannot see who runs it, so it asks for the name: an AI
 * shows the list, and runs this only when a person has said yes.
 */
async function approve(args: string[]): Promise<number> {
  let by: string | undefined;
  let rest: string[];
  try {
    const parsed = parseArgs({
      args,
      allowPositionals: true,
      options: { by: { type: "string" } },
    });
    by = parsed.values.by?.trim();
    rest = parsed.positionals;
  } catch (err: any) {
    console.error(`${err.message}\n\n${USAGE}`);
    return 2;
  }
  if (lostOption(["by"], { by }, "approve")) return 1;
  if (rest.length > 1 || by === "") {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(rest[0] ?? ".");
  const service = readJson(join(dir, "vard.json"));
  if (!service?.commands || !existsSync(join(dir, REVIEW_FILE))) {
    console.error(
      `There is no ${REVIEW_FILE} with a vard.json in ${dir}. Run "vard-app gen" there first.`,
    );
    return 2;
  }
  // Never approve another service than the one that is written.
  const upToDate = spawnSync(
    process.execPath,
    [languageCli("vard-spec", dir), "build", "service.vard.ts", "--out", "vard.json", "--check"],
    { cwd: dir, stdio: "ignore" },
  );
  if (upToDate.status !== 0) {
    console.error(
      'service.vard.ts has changed since vard.json was written. Run "vard-app gen" first, and read what it says.',
    );
    return 1;
  }
  const diff = await languageDiff(dir);
  let review: ReturnType<typeof reviewOf>;
  try {
    review = withService(reviewOf(dir, null), diff, service);
  } catch (err) {
    if (!(err instanceof ReviewUnreadable)) throw err;
    console.error(err.message);
    return 2;
  }
  const { waiting } = review;
  if (review.approved && waiting.length === 0) {
    console.log("Nothing waits for approval.");
    return 0;
  }
  const list = waitingText(withRules(diff, review, service));
  // The name is stored for the whole service. When nobody has approved it, all of it is shown, and
  // also when nothing can say what has changed in it.
  if (review.approved && notCompared(waiting)) {
    list.push(
      "",
      "What has changed cannot be told, so this is all of the service as it is now.",
      "",
      ...wholeService(diff, service),
    );
  }
  if (!review.approved) {
    if (list.length) list.push("");
    list.push(
      ...(review.service === null
        ? [
            "The first version of the service. Everything in it is new:",
            ...firstVersion(diff, service),
          ]
        : ["No person has approved this service by name yet, so this is all of it."]),
      "",
      ...wholeService(diff, service),
    );
  }
  const about = aboutReview(dir, review);
  console.log([...(about ? [about] : []), ...list].join("\n"));
  if (by === undefined) {
    console.log(`\nNothing was approved. When a person has read this and says yes: ${APPROVE}`);
    return 1;
  }
  keepReview(dir, approvedBy(service, by));
  console.log(`\nApproved by ${by}. ${REVIEW_FILE} says so: keep it with the code.`);
  return 0;
}

/** The files in migrations/, checked by the app itself: it is the app that applies them. */
function checkMigrations(dir: string): number {
  return (
    spawnSync(process.execPath, [join(dir, "gen/migrate.ts"), "--check"], {
      cwd: dir,
      stdio: "inherit",
    }).status ?? 1
  );
}

/** Shows what a command says, and gives its exit code. */
function say({ code, lines }: Outcome): number {
  for (const line of lines) (code === 0 ? console.log : console.error)(line);
  return code;
}

/** The service of the app in this folder, when what is generated from it is up to date. */
function currentService(dir: string): Record<string, any> | null {
  const args = ["build", "service.vard.ts", "--out", "vard.json", "--check"];
  const built =
    existsSync(join(dir, "service.vard.ts")) &&
    spawnSync(process.execPath, [languageCli("vard-spec", dir), ...args], { cwd: dir }).status ===
      0;
  const doc = readJson(join(dir, "vard.json"));
  const made = readJson(join(dir, "gen/vard.json"));
  const same = doc && made && JSON.stringify(doc) === JSON.stringify(made);
  if (built && same && existsSync(join(dir, "gen/migrate.ts"))) return doc;
  console.error(`What is generated in ${dir} is not up to date. Run "npm run gen" first.`);
  return null;
}

/** Says so when npm kept an option for itself. */
function lostOption(options: string[], given: Record<string, unknown>, command: string): boolean {
  const lost = lostToNpm(options, given);
  if (!lost) return false;
  console.error(
    `npm kept --${lost} for itself, so it did not get here. Nothing was done. Write it without "npm run": npx vard-app ${command} --${lost}`,
  );
  return true;
}

function releaseApp(args: string[]): number {
  let values: { from?: string; check?: boolean };
  try {
    const options = { from: { type: "string" }, check: { type: "boolean" } } as const;
    values = parseArgs({ args, options }).values;
  } catch {
    console.error(USAGE);
    return 2;
  }
  // "npm run release --check" must not become the release itself.
  if (lostOption(["from", "check"], values, "release")) return 1;
  if (values.from !== undefined && values.check) {
    console.error(USAGE);
    return 2;
  }
  const dir = process.cwd();
  if (values.from !== undefined) return say(releaseFrom(dir, resolve(values.from)));
  const doc = currentService(dir);
  if (!doc) return 1;
  if (values.check) return say(releaseCheck(dir, doc));
  const status = checkMigrations(dir) || say(release(dir, doc));
  if (status !== 0) return status;
  // It is written all the same: what is in use is in use. "vard-app production" refuses it.
  try {
    const approval = approvalOf(dir);
    if (!approval?.approved || approval.waiting.length) {
      // Not "npm run approve": an older app does not have that script.
      console.log("A person has not approved all of it yet: npx vard-app approve");
    }
  } catch (err) {
    if (!(err instanceof ReviewUnreadable)) throw err;
    console.error(err.message);
  }
  return 0;
}

function migrationOf(args: string[]): number {
  if (args.length !== 1 || args[0]!.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const doc = currentService(process.cwd());
  return doc ? say(draftMigration(process.cwd(), doc, args[0]!)) : 1;
}

/** What a package.json lacks of the scripts, the packages and the settings an app starts with. */
export function withStart(existing: string, start: string): string {
  const have = JSON.parse(existing);
  const want = JSON.parse(start);
  // An app is written as modules. "npm init" says commonjs, and the service would not load.
  have.type = want.type;
  have.engines ??= want.engines;
  for (const key of ["scripts", "dependencies", "devDependencies"]) {
    const placeholder = (value: unknown) =>
      typeof value === "string" && /^echo .*exit 1$/.test(value);
    const kept = Object.entries(have[key] ?? {}).filter(([, value]) => !placeholder(value));
    have[key] = { ...want[key], ...Object.fromEntries(kept) };
  }
  return `${JSON.stringify(have, null, 2)}\n`;
}

/**
 * "npm install github:davidtoska/vard-app" writes the package without a version, and the next
 * install would take whatever is there then. The app stays on the one that made it.
 */
export function withTag(manifest: string): string {
  const have = JSON.parse(manifest);
  const plain =
    /^(github:|git\+(ssh|https):\/\/(git@)?github\.com\/)?davidtoska\/vard-app(\.git)?$/;
  for (const key of ["dependencies", "devDependencies"]) {
    if (!plain.test(have[key]?.["vard-app"] ?? "")) continue;
    have[key]["vard-app"] = `github:davidtoska/vard-app#v${PACKAGE.version}`;
  }
  return `${JSON.stringify(have, null, 2)}\n`;
}

/** Starts an app: the packages it needs, a guide, and a small app that runs to change from. */
function newApp(args: string[]): number {
  const empty = args.includes("--empty");
  const rest = args.filter((arg) => arg !== "--empty");
  if (rest.length > 1 || rest[0]?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(rest[0] ?? ".");
  const name = basename(dir)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-");
  if (existsSync(join(dir, "service.vard.ts"))) {
    console.error(`There is already an app in ${dir}. Run "vard-app gen" there.`);
    return 2;
  }
  const files: Record<string, string> = {
    ...startFiles(name, "0.1.0"),
    ...DEPLOY_FILES,
    "AGENTS.md": appGuide(name, empty),
    [REVIEW_FILE]: newReview(),
    ...(empty ? {} : templateFiles(basename(dir))),
  };
  // A package.json that is there, as after "npm init", keeps what it has and gets what it lacks.
  const manifest = join(dir, "package.json");
  if (existsSync(manifest)) {
    const text = withStart(readFileSync(manifest, "utf8"), files["package.json"]!);
    writeFileSync(manifest, withTag(text));
    console.log("  changed: package.json");
  }
  // So does what git is told. Without these lines the database for development is committed.
  for (const path of KEPT_OUT) {
    const added = addLines(join(dir, path), files[path]!);
    if (added.length) console.log(`  changed: ${path}, with ${added.join(", ")}`);
  }
  for (const [path, text] of Object.entries(files)) {
    if (existsSync(join(dir, path))) continue;
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    console.log(`  new: ${path}`);
  }
  console.log(
    empty
      ? `\nNext: "npm install", write service.vard.ts as AGENTS.md says, and "npm run gen".`
      : `\nNext: "npm install", "npm run gen", "npm run check" and "npm run dev". Then change the small app into yours, as AGENTS.md says.`,
  );
  return 0;
}

/** A start app in an empty folder, from nothing to something that runs. */
async function init(args: string[]): Promise<number> {
  const install = !args.includes("--no-install");
  const rest = args.filter((arg) => arg !== "--no-install");
  if (rest.length > 1 || rest[0]?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(rest[0] ?? ".");
  // Nothing of anyone's is written over: the folder is new, or has at most a repository in it.
  const there = existsSync(dir) ? readdirSync(dir).filter((name) => name !== ".git") : [];
  if (there.length) {
    console.error(
      `${dir} is not empty: it has ${there.slice(0, 3).join(", ")}${there.length > 3 ? " and more" : ""}. "vard-app init" makes an app in an empty folder. In a folder with a package.json, "vard-app new" adds what an app needs.`,
    );
    return 2;
  }
  mkdirSync(dir, { recursive: true });
  let status = newApp([dir]);
  if (status !== 0 || !install) return status;
  console.log("\nnpm install: the first time takes a minute or two.");
  // npm is a script on Windows, which only a shell runs.
  status = spawnSync("npm install", { cwd: dir, stdio: "inherit", shell: true }).status ?? 1;
  if (status !== 0) {
    console.error('"npm install" failed. Run it again in the folder, and then "npm run gen".');
    return status;
  }
  status = spawnSync("npm run gen", { cwd: dir, stdio: "inherit", shell: true }).status ?? 1;
  if (status !== 0) return status;
  const go = relative(process.cwd(), dir);
  console.log(
    `\nThe app is ready.${go ? ` In ${go}:` : ""} "npm run dev" runs it, and "npm run check" checks it. AGENTS.md is its guide.`,
  );
  return 0;
}

/**
 * The app for development: the server with the sign-in for development on, where a
 * request from this machine says itself who it is from, and the screens with Vite when the app has screens. The same on every system: a
 * script cannot set a variable before its command on Windows.
 */
function dev(args: string[]): number | Promise<number> {
  const onlyApi = args.includes("--api");
  const rest = args.filter((arg) => arg !== "--api");
  if (rest.length > 1 || rest[0]?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(rest[0] ?? ".");
  if (!existsSync(join(dir, "src/main.ts"))) {
    console.error(`There is no src/main.ts in ${dir}. Run "vard-app gen" there first.`);
    return 2;
  }
  const env = { ...process.env, VARD_DEV_AUTH: "1" };
  // node:sqlite says that it is experimental each time, which is nothing to the one who develops.
  const server = ["--disable-warning=ExperimentalWarning", "src/main.ts"];
  const vite = join(dir, "node_modules/vite/bin/vite.js");
  if (onlyApi || !existsSync(join(dir, "vite.config.ts")) || !existsSync(vite)) {
    return spawnSync(process.execPath, server, { cwd: dir, env, stdio: "inherit" }).status ?? 1;
  }
  // Both, and as one: when either stops, the other is stopped, and that is how this ends.
  const children = [
    spawn(process.execPath, server, { cwd: dir, env, stdio: "inherit" }),
    spawn(process.execPath, [vite], { cwd: dir, stdio: "inherit" }),
  ];
  return new Promise((done) => {
    let ended = false;
    const end = (status: number) => {
      if (ended) return;
      ended = true;
      for (const child of children) child.kill();
      done(status);
    };
    for (const child of children) {
      child.on("exit", (code) => end(code ?? 1));
      child.on("error", () => end(1));
    }
    process.on("SIGINT", () => end(0));
    process.on("SIGTERM", () => end(0));
  });
}

/** Why a database must not be removed by a command, or null. */
async function keepsDatabase(file: string): Promise<string | null> {
  const name = `data/${basename(file)}`;
  const byHand = `To remove it anyway, take a backup, and delete the file by hand.`;
  if (process.env.NODE_ENV === "production") {
    return 'NODE_ENV is production, and "db:reset" is only for development.';
  }
  if (!existsSync(file) || statSync(file).size === 0) return null;
  // node:sqlite says that it is experimental, which is nothing to the one who runs this.
  const emit = process.emitWarning;
  process.emitWarning = () => {};
  try {
    const { openToRead } = await import("../runtime/backup.ts");
    const { productionSince } = await import("../runtime/schema.ts");
    const db = openToRead(file);
    try {
      const since = productionSince(db);
      if (since === null) return null;
      return `${name} has been used in production since ${since.slice(0, 10)}. "db:reset" never removes such a database. ${byHand}`;
    } finally {
      db.close();
    }
  } catch (err: any) {
    return `${name} cannot be read as a database (${err.message}), so it is not known what it is. ${byHand}`;
  } finally {
    process.emitWarning = emit;
  }
}

/** Whether the app is ready for others to use. */
async function productionOf(args: string[]): Promise<number> {
  let values: { files?: boolean; url?: string };
  let positionals: string[];
  try {
    const options = { files: { type: "boolean" }, url: { type: "string" } } as const;
    ({ values, positionals } = parseArgs({ args, options, allowPositionals: true }));
  } catch {
    console.error(USAGE);
    return 2;
  }
  if (lostOption(["files", "url"], values, "production")) return 1;
  if (positionals.length > 1 || (values.files && values.url !== undefined)) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(positionals[0] ?? ".");
  const doc = readJson(join(dir, "gen/vard.json"));
  if (!doc || !existsSync(join(dir, "gen/ops.ts"))) {
    console.error(
      `What is generated in ${dir} is not of this version. Run "npm run gen" there first.`,
    );
    return 2;
  }
  if (!values.files) return production(dir, doc, values.url);
  const done = writeDeployFiles(dir);
  for (const line of done) console.log(`  ${line}`);
  if (!done.length) console.log("The app has all of them. Nothing was written.");
  return 0;
}

/** Removes the database for development, and only that one: never one that DATABASE names. */
async function reset(args: string[]): Promise<number> {
  if (args.length > 1 || args[0]?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(args[0] ?? ".");
  const id = readJson(join(dir, "vard.json"))?.service?.id;
  if (typeof id !== "string") {
    console.error(
      `There is no vard.json with a service in ${dir}. Run "vard-app gen" there first.`,
    );
    return 2;
  }
  const file = join(dir, "data", `${id}.db`);
  const why = await keepsDatabase(file);
  if (why !== null) {
    console.error(`${why} Nothing was removed.`);
    return 1;
  }
  const found = [file, `${file}-wal`, `${file}-shm`].filter((path) => existsSync(path));
  try {
    for (const path of found) rmSync(path);
  } catch {
    console.error(`data/${id}.db is in use. Stop the server, and run this again.`);
    return 1;
  }
  console.log(
    found.length
      ? `Removed data/${id}.db. It is made again, empty, when the server starts.`
      : `There is no data/${id}.db to remove.`,
  );
  // The file can also have been the database in use, and these are then the only way back.
  const backups = existsSync(join(dir, "data"))
    ? readdirSync(join(dir, "data")).filter((name) => name.startsWith(`${id}.db.before-`))
    : [];
  if (backups.length) {
    console.log("Backups of it were left. They have the rows that were in it:");
    for (const name of backups) console.log(`  data/${name}`);
  }
  return 0;
}

export async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  if (command === "init") return init(rest);
  if (command === "new") return newApp(rest);
  if (command === "gen") return flow(rest, false);
  if (command === "check") return flow(rest, true);
  if (command === "approve") return approve(rest);
  if (command === "dev") return dev(rest);
  if (command === "reset") return reset(rest);
  if (command === "production") return productionOf(rest);
  if (command === "release") return releaseApp(rest);
  if (command === "migration") return migrationOf(rest);
  if (command === "generate") return generateApp(rest);
  const help = command === undefined || command === "--help" || command === "-h";
  (help ? console.log : console.error)(USAGE);
  return help ? 0 : 2;
}
