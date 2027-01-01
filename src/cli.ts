#!/usr/bin/env node
// The vard-gen command: vard.json in, an application out.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { type Generated, generate, handlerPath, InvalidDocument } from "./generate.ts";
import { InvalidInterface } from "./ui.ts";

const USAGE = `vard-gen: a complete application from a vard/1 document

  vard-gen [vard.json] [--ui <vard-ui.json>] [--out <folder>] [--check] [--no-scaffold]

  Writes gen/ (the database, the HTTP server, types, a client and test tools) and, once,
  a draft of every handler in src/handlers. A new handler comes with a first test of it in
  test/. Files outside gen/ are never overwritten.
  Warns about a handler in src/handlers that no command uses.

  --ui <file>      A vard-ui/1 document for the service. Its screens are written to gen/ui.
  --out <folder>   Where the application is. Default: the folder of the document.
  --check          Writes nothing, and fails if gen/ is not up to date.
  --no-scaffold    Only gen/ and the handlers: no package.json, main, auth or tests.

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

function main(): number {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse();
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
    if (stale.length) console.error("Run vard-gen again.");
    return stale.length ? 1 : 0;
  }
  const { written, created } = writeApp(out, files);
  console.log(
    `Wrote ${written.length} files in ${join(relative(process.cwd(), out) || ".", "gen")}.`,
  );
  for (const path of created) console.log(`  new: ${path}`);
  return 0;
}

const parse = () =>
  parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      ui: { type: "string" },
      check: { type: "boolean" },
      "no-scaffold": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
