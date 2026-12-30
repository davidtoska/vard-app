#!/usr/bin/env node
// The vard-gen command: vard.json in, an application out.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { type Generated, generate, InvalidDocument } from "./generate.ts";

const USAGE = `vard-gen: a complete application from a vard/1 document

  vard-gen [vard.json] [--out <folder>] [--check] [--no-scaffold]

  Writes gen/ (the database, the HTTP server, types, a client and test tools) and, once,
  a draft of every handler in src/handlers. Files outside gen/ are never overwritten.

  --out <folder>   Where the application is. Default: the folder of the document.
  --check          Writes nothing, and fails if gen/ is not up to date.
  --no-scaffold    Only gen/ and the handlers: no package.json, main, auth or first test.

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
    .filter((f) => !Object.hasOwn(files.gen, f));
  const missing = Object.keys(files.once).filter((path) => !existsSync(join(out, path)));
  return [...stale, ...extra, ...missing];
}

export function writeApp(out: string, files: Generated): { written: string[]; created: string[] } {
  const put = (path: string, text: string) => {
    const file = join(out, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  for (const file of listFiles(join(out, "gen"))) {
    if (!Object.hasOwn(files.gen, `gen/${file}`)) rmSync(join(out, "gen", file));
  }
  for (const [path, text] of Object.entries(files.gen)) put(path, text);
  const created: string[] = [];
  for (const [path, text] of Object.entries(files.once)) {
    if (existsSync(join(out, path))) continue;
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
  let files: Generated;
  try {
    files = generate(doc as Record<string, any>, { scaffold: !values["no-scaffold"] });
  } catch (err) {
    if (!(err instanceof InvalidDocument)) throw err;
    console.error(err.message);
    return 1;
  }
  for (const warning of files.warnings) console.error(`warning: ${warning}`);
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
      check: { type: "boolean" },
      "no-scaffold": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
