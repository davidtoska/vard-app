// "node gen/migrate.ts": the command that applies the migrations of an app to a database, tries
// them on a copy, and says what would happen. It is in the app itself, so that it is there where
// the app runs.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { backupDatabase, openToRead, removeDatabase } from "./backup.ts";
import {
  type Migration,
  type Migrations,
  needs,
  readMigrations,
  sameData,
  sameTable,
  undecided,
} from "./changes.ts";
import {
  DatabaseRefused,
  isCurrent,
  type Migrated,
  type MigrateOptions,
  migrateDatabase,
  migratedText,
  oldProblems,
  readRecord,
  shownPath,
} from "./migrate.ts";
import {
  addFunctions,
  refuseInProduction,
  refuseRestoring,
  unknownValues,
  useWal,
} from "./schema.ts";
import { type Doc, lostToNpm } from "./util.ts";

const USAGE = `node gen/migrate.ts: makes a database fit the service, with what migrations/ says

  (nothing)       Applies every migration that waits, and every change that loses nothing, after
                  a backup beside the database. Stop every server that uses it first.
  --status        Changes nothing. Says what a server would do, and which old rows break a limit.
                  Exit code 0 when the server starts with nothing to do.
  --try           Does everything on a copy, and removes the copy. --out <file>: keeps it there.
  --unreleased    Also a migration that is not released: for a database for development.
  --create        Makes the database when there is none.
  --adopt <name>  For a database that no version of vard-app has written a record in: the last
                  migration that is already in it, or "start" when none is.
  --check         Checks the files in migrations/, without a database. "vard-app check" runs it.

  The database is the one that DATABASE names, or data/<service id>.db.

Exit codes: 0 = fine, 1 = refused, 2 = wrong use.
`;

interface Command {
  doc: Doc;
  /** The folder of the app. */
  root: string;
  made_by: string;
  args: string[];
}

/** Loads the migrations that are named. One that cannot be loaded is a problem, and not a crash. */
export async function loadMigrations(
  { root }: Migrations,
  names: string[],
): Promise<{ loaded: Record<string, Migration>; problems: string[] }> {
  const loaded: Record<string, Migration> = {};
  const problems: string[] = [];
  for (const name of names) {
    try {
      const url = pathToFileURL(join(root, "migrations", `${name}.ts`)).href;
      const given = (await import(url)).default;
      const whole = Array.isArray(given?.decides) && typeof given.run === "function";
      if (whole) loaded[name] = given;
      else problems.push(`migrations/${name}.ts must have: export default migration({ ... })`);
    } catch (err: any) {
      problems.push(`migrations/${name}.ts cannot be loaded: ${err?.message ?? err}`);
    }
  }
  return { loaded, problems };
}

/**
 * The code alone: spaces stand where its comments and the insides of its texts were, so that every
 * place is the same in both. What `${...}` in a text holds is code.
 */
function code(source: string): string {
  const out = source.split("");
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (source[i] !== "\n") out[i] = " ";
  };
  // For each text that the code is inside, how many braces are open in its `${...}`.
  const inside: number[] = [];
  /** From just after a `, or after the } that ends a ${...}, to where the code goes on. */
  const text = (from: number): number => {
    let i = from;
    while (i < source.length && source[i] !== "`" && !source.startsWith("${", i)) {
      i += source[i] === "\\" ? 2 : 1;
    }
    blank(from, Math.min(i, source.length));
    if (source[i] !== "$") return i + 1;
    inside.push(0);
    return i + 2;
  };
  for (let i = 0; i < source.length; ) {
    const rest = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//y;
    rest.lastIndex = i;
    const found = rest.exec(source)?.[0];
    const at = source[i]!;
    if (found) {
      if (at === "/") blank(i, i + found.length);
      else blank(i + 1, i + found.length - 1);
      i += found.length;
    } else if (at === "`") i = text(i + 1);
    else if (at === "}" && inside.at(-1) === 0) {
      inside.pop();
      i = text(i + 1);
    } else {
      if (inside.length && at === "{") inside[inside.length - 1]! += 1;
      if (inside.length && at === "}") inside[inside.length - 1]! -= 1;
      i += 1;
    }
  }
  return out.join("");
}

/** What is wrong in migrations/, as far as it can be known without the database in use. */
export async function checkMigrations(
  doc: Doc,
  migrations: Migrations,
): Promise<{ problems: string[]; waiting: string | null }> {
  const { files, released, root } = migrations;
  const problems = [...migrations.problems];
  const numbers = new Map<string, string>();
  for (const { name } of files) {
    const number = /^\d+/.exec(name)![0];
    const other = numbers.get(number);
    if (other)
      problems.push(`${other} and ${name} have the same number. Give the newest the next one.`);
    numbers.set(number, name);
    const source = readFileSync(join(root, "migrations", `${name}.ts`), "utf8");
    const imports = code(source).matchAll(
      /(?<![\w$.])(?:from\s*|import\s*\(?\s*|require\s*\(\s*)(["'`])( *)\1/g,
    );
    for (const found of imports) {
      const end = found.index + found[0].length - 1;
      const from = source.slice(end - found[2]!.length, end);
      if (from === "../gen/migration.ts") continue;
      problems.push(
        `migrations/${name}.ts imports ${from}. It may only import ../gen/migration.ts: other code can change after the migration is applied. Copy what it needs into it.`,
      );
    }
  }
  const open = files.filter((f) => !f.released && !released?.migrations[f.name]);
  const waiting = open[0];
  if (open.length > 1) {
    problems.push(
      `${open.map((f) => f.name).join(" and ")} are not released. Put them together in one: everything that is not released is one change.`,
    );
  }
  if (!released) {
    if (files.length) {
      problems.push(
        'migrations/released.json is missing. Take it back from your repository, or run "npx vard-app release --from <the vard.json in use>".',
      );
    }
    return { problems, waiting: waiting?.name ?? null };
  }
  const last = files.at(-1);
  if (waiting && last !== waiting) {
    problems.push(
      `${waiting.name} comes before ${last!.name}, which is released. Give it the next number.`,
    );
  }
  const clash = sameTable(Object.keys(released.service.entities), Object.keys(doc.entities));
  if (clash.length) return { problems: [...problems, ...clash], waiting: waiting?.name ?? null };
  if (!waiting) {
    const undone = needs(released.service, doc);
    if (undone.length) {
      problems.push(
        [
          `The service has changed since release ${released.release} in a way that rows may not fit:`,
          ...undone.map((need) => `    ${need.id}`),
          "  Write what becomes of them in a migration: npx vard-app migration <name>",
        ].join("\n"),
      );
    }
    return { problems, waiting: null };
  }
  if (problems.length || !waiting.before) return { problems, waiting: waiting.name };
  const path = `migrations/${waiting.name}.ts`;
  if (!sameData(waiting.before, released.service)) {
    problems.push(
      `migrations/${waiting.name}.json is not written from what was last released. Remove the migration and its .json, and make it again: npx vard-app migration <name>`,
    );
    return { problems, waiting: waiting.name };
  }
  const source = readFileSync(join(root, path), "utf8");
  const todos = code(source).match(/\btodo\s*\(/g)?.length ?? 0;
  if (todos) problems.push(`${path} is not finished: it has ${todos} todo(...) left.`);
  const { loaded, problems: unloaded } = await loadMigrations(migrations, [waiting.name]);
  problems.push(...unloaded);
  const written = loaded[waiting.name];
  if (!written) return { problems, waiting: waiting.name };
  const { missing, unknown } = undecided(waiting.before, doc, written.decides);
  if (missing.length) {
    problems.push(
      `${path} does not decide: ${missing.map((need) => need.id).join(", ")}. Add it to "decides", and write what the rows get.`,
    );
  }
  if (unknown.length) {
    problems.push(
      `${path} decides ${unknown.join(", ")}, which is no change of the service. Remove it.`,
    );
  }
  if (problems.length) return { problems, waiting: waiting.name };
  // On an empty database, which finds SQL that is wrong and work that is async.
  const db = new DatabaseSync(":memory:");
  try {
    const earlier = files.filter((f) => f !== waiting);
    migrateDatabase(db, waiting.before, { migrations: { ...migrations, files: earlier } });
    migrateDatabase(db, doc, { migrations, loaded, unreleased: true });
  } catch (err: any) {
    problems.push(
      `${path} does not run on an empty database:\n  ${err.message.replaceAll("\n", "\n  ")}`,
    );
  } finally {
    db.close();
  }
  return { problems, waiting: waiting.name };
}

/** What an earlier run that was stopped has left beside the database. */
function leftBehind(file: string): string[] {
  const start = `${basename(file)}.`;
  return readdirSync(dirname(file))
    .filter(
      (name) => name.startsWith(start) && (name.endsWith(".partial") || /\.try-\d+$/.test(name)),
    )
    .map((name) => shownPath(join(dirname(file), name)));
}

/** Does the work on a copy, beside the database and as closed as it, and gives what came of it. */
function onCopy<T>(file: string, out: string | undefined, work: (db: DatabaseSync) => T): T {
  const copy = out ?? `${file}.try-${process.pid}`;
  backupDatabase(file, copy);
  let keep = false;
  try {
    const db = new DatabaseSync(copy, { timeout: 5000 });
    try {
      useWal(db);
      const result = work(db);
      keep = out !== undefined;
      return result;
    } finally {
      db.close();
    }
  } finally {
    if (!keep) removeDatabase(copy);
  }
}

export async function migrateCommand({ doc, root, made_by, args }: Command): Promise<number> {
  let values: ReturnType<typeof parse>["values"];
  try {
    values = parse(args).values;
  } catch (err: any) {
    console.error(`${err.message}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const modes = [values.status, values.try, values.check].filter(Boolean).length;
  // "npm run db:migrate --status" must not become the migration itself.
  const all = ["status", "try", "out", "unreleased", "create", "adopt", "check"];
  const lost = lostToNpm(all, values);
  if (lost) {
    console.error(
      `npm kept --${lost} for itself, so it did not get here. Nothing was done. Write it without npm: node gen/migrate.ts --${lost}`,
    );
    return 1;
  }
  if (modes > 1 || (values.out !== undefined && !values.try)) {
    console.error(USAGE);
    return 2;
  }
  const migrations = readMigrations(root, made_by);
  if (values.check) {
    const { problems } = await checkMigrations(doc, migrations);
    for (const problem of problems) console.error(problem);
    return problems.length ? 1 : 0;
  }

  const file = resolve(process.env.DATABASE ?? `data/${doc.service.id}.db`);
  const there = existsSync(file) && statSync(file).size > 0;
  if (!there && (!values.create || values.status || values.try)) {
    console.error(
      `There is no database at ${shownPath(file)}. DATABASE names another file.${values.status || values.try ? "" : " To make a new one: --create."}`,
    );
    return 1;
  }
  const { loaded, problems } = await loadMigrations(
    migrations,
    migrations.files.map((f) => f.name),
  );
  const options: MigrateOptions = {
    migrations,
    adopt: values.adopt,
    unreleased: values.unreleased,
  };
  try {
    if (values.status) return status(file, doc, options);
    refuseRestoring(file);
    if (problems.length) throw new DatabaseRefused(problems.join("\n"), problems);
    if (values.try) {
      const out = values.out === undefined ? undefined : resolve(values.out);
      const began = performance.now();
      const done = onCopy(file, out, (db) =>
        migrateDatabase(db, doc, {
          ...options,
          loaded,
          unreleased: true,
          backup: false,
          copyOf: file,
        }),
      );
      const seconds = ((performance.now() - began) / 1000).toFixed(1);
      console.log(said(file, done, `On a copy of ${shownPath(file)}, in ${seconds} seconds:`));
      console.log(
        `${shownPath(file)} was not changed.${out ? ` The copy is ${shownPath(out)}. It has the rows of everyone: remove it when you are done.` : ""}`,
      );
      return 0;
    }
    if (!there) mkdirSync(dirname(file), { recursive: true });
    const db = new DatabaseSync(file, { timeout: 5000 });
    try {
      // One that is not released can still be changed, and the database would be left behind.
      if (values.unreleased) refuseInProduction(db, "--unreleased");
      if (values.adopt && readRecord(db)) {
        throw new DatabaseRefused(
          `${shownPath(file)} has a record of its service, so there is nothing to adopt. Nothing was changed.`,
        );
      }
      console.log(said(file, migrateDatabase(db, doc, { ...options, loaded })));
    } finally {
      db.close();
    }
    return 0;
  } catch (err: any) {
    if (err instanceof DatabaseRefused) console.error(err.message);
    else {
      const said = String(err?.message ?? err);
      // What refuses can have said it already.
      const nothing = /\bNothing was (done|changed)\.$/.test(said);
      console.error(
        `${shownPath(file)}: ${said}${nothing ? "" : `${said.endsWith(".") ? "" : "."} Nothing was changed.`}`,
      );
    }
    return 1;
  }
}

function said(file: string, done: Migrated, heading?: string): string {
  if (done.kind === "same") return `${shownPath(file)} fits the service. There is nothing to do.`;
  const text = migratedText(file, done);
  return heading ? [heading, ...text.split("\n").slice(1)].join("\n") : text;
}

/** Why a server would not start on the database, or null when it would. It changes nothing. */
export function refusalOf(file: string, doc: Doc, migrations: Migrations): string | null {
  const db = openToRead(file);
  try {
    addFunctions(db);
    if (isCurrent(db, doc, migrations) && !unknownValues(db, doc).length) return null;
  } finally {
    db.close();
  }
  try {
    onCopy(file, undefined, (copy) =>
      migrateDatabase(copy, doc, { migrations, backup: false, copyOf: file }),
    );
    return null;
  } catch (err) {
    if (err instanceof DatabaseRefused) return err.message;
    throw err;
  }
}

/** What a server would do with the database, and the old rows that nobody has looked at. */
function status(file: string, doc: Doc, options: MigrateOptions): number {
  const db = openToRead(file);
  let code = 0;
  try {
    const record = readRecord(db);
    console.log(
      record
        ? `${shownPath(file)} is generation ${record.generation}, release ${record.release}, since ${record.applied_at}.`
        : `${shownPath(file)} has no record of its service.`,
    );
    addFunctions(db);
    if (isCurrent(db, doc, options.migrations) && !unknownValues(db, doc).length) {
      console.log("It fits the service. The server starts with nothing to do.");
    } else {
      code = 1;
      try {
        // Only doing it says for sure what would happen, so it is done on a copy.
        const done = onCopy(file, undefined, (copy) =>
          migrateDatabase(copy, doc, { ...options, backup: false, copyOf: file }),
        );
        console.log(
          said(
            file,
            done,
            "The server starts, and first does this, with a backup if a table changes:",
          ),
        );
      } catch (err) {
        if (!(err instanceof DatabaseRefused)) throw err;
        console.log(`The server does not start on it:\n${err.message}`);
      }
    }
    const old = oldProblems(db, doc);
    if (old.length) {
      console.log("Old rows that do not fit the service. They do not stop the server:");
      for (const line of old) console.log(`  ${line}`);
    }
    for (const left of leftBehind(file)) {
      console.log(`Left behind by a run that was stopped, and can be removed: ${left}`);
    }
  } finally {
    db.close();
  }
  return code;
}

const parse = (args: string[]) =>
  parseArgs({
    args,
    options: {
      status: { type: "boolean" },
      try: { type: "boolean" },
      out: { type: "string" },
      unreleased: { type: "boolean" },
      create: { type: "boolean" },
      adopt: { type: "string" },
      check: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
