#!/usr/bin/env node
// The vard-app command: from a service and its screens to an application.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Generated, generate, handlerPath, InvalidDocument, startFiles } from "./generate.ts";
import { appGuide } from "./guide.ts";
import { InvalidInterface } from "./ui.ts";

const USAGE = `vard-app: from an idea to an application, on Node.js and SQLite with screens in React

  vard-app new [folder]     Starts an app in the folder: the packages it needs, and a guide.
  vard-app gen [folder]     Checks the service and the screens, and writes everything generated.
  vard-app check [folder]   Writes nothing, and fails if a generated file is not up to date.
  vard-app dev [folder]     Runs the server for development: a request says itself who it is from.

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

/** The files that differ from what the generator would write. */
export function outOfDate(out: string, files: Generated): string[] {
  const stale = Object.entries(files.gen)
    .filter(([path, text]) => {
      const file = join(out, path);
      return !existsSync(file) || readFileSync(file, "utf8") !== text;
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

/** The last step: an application from documents that are already built. */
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
  const out = resolve(values.out ?? dirname(input));
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(input, "utf8"));
  } catch (err: any) {
    console.error(`Cannot read ${input}: ${err.message}`);
    return 2;
  }
  let ui: unknown;
  try {
    if (values.ui) ui = JSON.parse(readFileSync(resolve(values.ui), "utf8"));
  } catch (err: any) {
    console.error(`Cannot read ${values.ui}: ${err.message}`);
    return 2;
  }
  let files: Generated;
  try {
    files = generate(doc as Record<string, any>, { scaffold: !values["no-scaffold"], ui });
  } catch (err) {
    if (!(err instanceof InvalidDocument) && !(err instanceof InvalidInterface)) throw err;
    console.error(err.message);
    return 1;
  }
  for (const warning of files.warnings) console.error(`warning: ${warning}`);
  const commands = Object.keys((doc as Record<string, any>).commands);
  for (const path of handlersWithoutCommand(out, commands)) {
    const name = path.slice("src/handlers/".length, -".ts".length).replace("/", ".");
    console.error(
      `warning: ${path} is the handler of ${name}, and the document has no such command. Move what you need from it to the handler of the command, and remove it.`,
    );
  }
  // Screens that were written from an interface are there, and this run did not get one.
  const screensLeft = ui === undefined && existsSync(join(out, "gen/ui/app.tsx"));
  if (screensLeft && values.check) {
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
  if (values.check) {
    const stale = outOfDate(out, files);
    for (const path of stale) console.error(`not up to date: ${path}`);
    if (stale.length) console.error('Run "vard-app gen" again.');
    return stale.length ? 1 : 0;
  }
  const { written, created } = writeApp(out, files);
  console.log(
    `Wrote ${written.length} files in ${join(relative(process.cwd(), out) || ".", "gen")}.`,
  );
  for (const path of created) console.log(`  new: ${path}`);
  return 0;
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

/** Steps 2, 3, 6 and 7 of the workflow for the app in a folder, in that order. */
function flow(args: string[], check: boolean): number {
  if (args.length > 1 || args[0]?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(args[0] ?? ".");
  if (!existsSync(join(dir, "service.vard.ts"))) {
    console.error(
      `There is no service.vard.ts in ${dir}. Write the service there first: the data, the views, the commands and who may do what. "vard-app new" starts an app, with a guide in AGENTS.md.`,
    );
    return 2;
  }
  const only = check ? ["--check"] : [];
  const run = (name: "vard-spec" | "vard-ui-spec", ...step: string[]) =>
    spawnSync(process.execPath, [languageCli(name, dir), ...step, ...only], {
      cwd: dir,
      stdio: "inherit",
    }).status ?? 1;

  // Step 2: the service becomes vard.json.
  let status = run("vard-spec", "build", "service.vard.ts", "--out", "vard.json");
  if (status !== 0) return status;
  // Step 3: the names of the service, for the client of the browser when it is called web.
  const service = JSON.parse(readFileSync(join(dir, "vard.json"), "utf8"));
  const client = service.clients?.web ? ["--client", "web"] : [];
  status = run("vard-ui-spec", "types", "vard.json", ...client, "--out", "service.ts");
  if (status !== 0) return status;
  // Step 6: the screens become vard-ui.json, checked against the service.
  const screens: string[] = [];
  if (existsSync(join(dir, "interface.vard-ui.ts"))) {
    const out = ["--service", "vard.json", "--out", "vard-ui.json"];
    status = run("vard-ui-spec", "build", "interface.vard-ui.ts", ...out);
    if (status !== 0) return status;
    screens.push("--ui", join(dir, "vard-ui.json"));
  }
  // Steps 3 and 7: the application, and the screens in gen/ui.
  return generateApp([join(dir, "vard.json"), ...screens, ...only]);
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

/** Starts an app: the packages it needs and a guide. The service is the first thing to write. */
function newApp(args: string[]): number {
  if (args.length > 1 || args[0]?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(args[0] ?? ".");
  const name = basename(dir)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-");
  if (existsSync(join(dir, "service.vard.ts"))) {
    console.error(`There is already an app in ${dir}. Run "vard-app gen" there.`);
    return 2;
  }
  const files: Record<string, string> = {
    ...startFiles(name, "0.1.0"),
    "AGENTS.md": appGuide(name),
  };
  // A package.json that is there, as after "pnpm init", keeps what it has and gets what it lacks.
  const manifest = join(dir, "package.json");
  if (existsSync(manifest)) {
    writeFileSync(manifest, withStart(readFileSync(manifest, "utf8"), files["package.json"]!));
    console.log("  changed: package.json");
  }
  for (const [path, text] of Object.entries(files)) {
    if (existsSync(join(dir, path))) continue;
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    console.log(`  new: ${path}`);
  }
  console.log(
    `\nInstall the packages, write service.vard.ts as AGENTS.md says, and run "vard-app gen".`,
  );
  return 0;
}

/**
 * The server of the app with the switch for development on, as src/auth.ts describes it. The same
 * on every system: a script cannot set a variable before its command on Windows.
 */
function dev(args: string[]): number {
  const dir = resolve(args[0] ?? ".");
  if (!existsSync(join(dir, "src/main.ts"))) {
    console.error(`There is no src/main.ts in ${dir}. Run "vard-app gen" there first.`);
    return 2;
  }
  const env = { ...process.env, VARD_DEV_AUTH: "1" };
  return (
    spawnSync(process.execPath, ["src/main.ts"], { cwd: dir, env, stdio: "inherit" }).status ?? 1
  );
}

export function main(args: string[]): number {
  const [command, ...rest] = args;
  if (command === "new") return newApp(rest);
  if (command === "gen") return flow(rest, false);
  if (command === "check") return flow(rest, true);
  if (command === "dev") return dev(rest);
  if (command === "generate") return generateApp(rest);
  const help = command === undefined || command === "--help" || command === "-h";
  (help ? console.log : console.error)(USAGE);
  return help ? 0 : 2;
}
