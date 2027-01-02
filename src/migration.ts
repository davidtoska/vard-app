// The files in migrations/ of an app: the draft of a migration with its test, and the record of
// what is released. What a change needs is worked out by runtime/changes.ts, which the app has too.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { entityFields, validate } from "vard-format";
import {
  dataPart,
  fileHash,
  type Migrations,
  type Need,
  needs,
  type Released,
  readMigrations,
  sameData,
  sameTable,
  statesHash,
  undecided,
} from "../runtime/changes.ts";
import { sample, sampleFile } from "./drafts.ts";
import { PACKAGE } from "./self.ts";

type Doc = Record<string, any>;

/** What a command did, or why it did nothing: what to print, and the exit code. */
export interface Outcome {
  code: number;
  lines: string[];
}

const asFile = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
export const migrationsOf = (dir: string): Migrations => readMigrations(dir, PACKAGE.version);
const unreleased = ({ files, released }: Migrations) =>
  files.find((file) => !file.released && !released?.migrations[file.name]);

/** The ids in `decides` of a migration, read from its text: it need not be finished to be read. */
function decidesIn(source: string): string[] {
  const list = /\bdecides\s*:\s*\[([\s\S]*?)\]/.exec(source)?.[1] ?? "";
  const plain = list.replace(/\/\/[^\n]*/g, "");
  return Array.from(plain.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g), (m) => m[1] ?? m[2] ?? m[3]!);
}

/** What a changed service needs before it can be released. Null: nothing is released yet. */
export function waitingFor(dir: string, doc: Doc): string[] | null {
  const migrations = migrationsOf(dir);
  const { released } = migrations;
  if (!released) return null;
  const clash = sameTable(Object.keys(released.service.entities), Object.keys(doc.entities));
  if (clash.length) return clash.map((line) => `data: ${line}`);
  const file = unreleased(migrations);
  if (!file?.before) {
    const wanted = needs(released.service, doc);
    if (!wanted.length) return [];
    return [
      `data: the service has changed since release ${released.release} in a way that rows may not fit. Write what becomes of them: npx vard-app migration <name>`,
      ...wanted.map((need) => `    ${need.id}\n      ${need.ask}`),
    ];
  }
  const source = readFileSync(join(dir, "migrations", `${file.name}.ts`), "utf8");
  const { missing, unknown } = undecided(file.before, doc, decidesIn(source));
  return [
    ...(missing.length
      ? [
          `data: migrations/${file.name}.ts does not decide everything that has changed. Add to it:`,
          ...missing.map((need) => `    ${JSON.stringify(need.id)}\n      ${need.ask}`),
        ]
      : []),
    ...(unknown.length
      ? [
          `data: migrations/${file.name}.ts decides what is no change any more. Remove from it: ${unknown.join(", ")}`,
        ]
      : []),
  ];
}

// --- Release ------------------------------------------------------------------------------------

/** Whether the service and the files are what was released. */
export function releaseCheck(dir: string, doc: Doc): Outcome {
  const migrations = migrationsOf(dir);
  const { released, problems } = migrations;
  if (!released) {
    return { code: 1, lines: ['Nothing is released yet. Run "npx vard-app release", and commit.'] };
  }
  const lines = [...problems];
  const waiting = unreleased(migrations);
  if (waiting) lines.push(`migrations/${waiting.name} is not released.`);
  if (!sameData(released.service, doc)) {
    lines.push(`What the service stores has changed since release ${released.release}.`);
  }
  if (lines.length)
    return { code: 1, lines: [...lines, 'Run "npx vard-app release", and commit.'] };
  return { code: 0, lines: [`The service is release ${released.release}.`] };
}

/** Writes that the service, with the migration that waits, is now what is in use. */
export function release(dir: string, doc: Doc): Outcome {
  const migrations = migrationsOf(dir);
  const { files, released, problems } = migrations;
  if (problems.length) return { code: 1, lines: problems };
  const waiting = unreleased(migrations);
  if (released && !waiting && sameData(released.service, doc)) {
    return {
      code: 0,
      lines: [`What the service stores is as in release ${released.release}. Nothing was written.`],
    };
  }
  const service = dataPart(doc);
  const entries: Released["migrations"] = { ...released?.migrations };
  if (waiting) {
    const states = { before: waiting.before, after: service };
    writeFileSync(join(dir, "migrations", `${waiting.name}.json`), asFile(states));
    const source = readFileSync(join(dir, "migrations", `${waiting.name}.ts`), "utf8");
    entries[waiting.name] = { file: fileHash(source), states: statesHash(states) };
  }
  return writeReleased(dir, { release: migrations.release + 1, service, migrations: entries }, [
    ...(waiting ? [`migrations/${waiting.name} is released, and is never changed again.`] : []),
    ...(files.length || waiting
      ? ["Where it is in use: stop the server, run node gen/migrate.ts, and start the new one."]
      : []),
  ]);
}

/** Writes that an older service is the one in use, before a change that is made already. */
export function releaseFrom(dir: string, path: string): Outcome {
  const migrations = migrationsOf(dir);
  let doc: Doc;
  try {
    doc = JSON.parse(readFileSync(path, "utf8"));
  } catch (err: any) {
    return { code: 2, lines: [`Cannot read ${path}: ${err.message}`] };
  }
  const { valid, errors } = validate(doc);
  if (!valid) {
    const first = errors[0];
    return { code: 1, lines: [`${path} is not valid vard/1: ${first?.path}: ${first?.message}`] };
  }
  if (migrations.files.length) {
    return {
      code: 1,
      lines: [
        `migrations/ already has ${migrations.files.at(-1)!.name}, which starts from what was released before it. Remove what is not released first, or take migrations/released.json back from your repository.`,
      ],
    };
  }
  return writeReleased(
    dir,
    { release: migrations.release + 1, service: dataPart(doc), migrations: {} },
    ["What has changed since then: npm run gen says it."],
  );
}

function writeReleased(dir: string, released: Released, after: string[]): Outcome {
  mkdirSync(join(dir, "migrations"), { recursive: true });
  writeFileSync(join(dir, "migrations", "released.json"), asFile(released));
  return {
    code: 0,
    lines: [
      `Release ${released.release}: what the service stores is written in migrations/released.json.`,
      ...after,
      "Commit migrations/. It is deployed with the app.",
    ],
  };
}

// --- The draft of a migration -------------------------------------------------------------------

/** Drafts a migration with everything that must be decided, and a test of it. */
export function draftMigration(dir: string, doc: Doc, given: string): Outcome {
  const slug = given
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[-\d]+|-+$/g, "");
  if (!slug) return { code: 2, lines: [`"${given}" has no letters to name a file by.`] };
  const migrations = migrationsOf(dir);
  const { released, files, problems } = migrations;
  if (!released) {
    return {
      code: 1,
      lines: [
        "Nothing is released yet, so there is nothing to migrate from. A migration is for a database with rows to keep.",
        '- The service in use is this one: "npx vard-app release" first, and then change it.',
        "- It is changed already: git show <what is in use>:vard.json > old.json, and npx vard-app release --from old.json",
        '- Nobody uses it yet: "npm run db:reset" makes the database for development again.',
      ],
    };
  }
  if (problems.length) return { code: 1, lines: problems };
  const clash = sameTable(Object.keys(released.service.entities), Object.keys(doc.entities));
  if (clash.length) return { code: 1, lines: clash };
  const waiting = unreleased(migrations);
  if (waiting) {
    const lacks = waitingFor(dir, doc) ?? [];
    return {
      code: 1,
      lines: [
        `migrations/${waiting.name}.ts is not released yet, and takes this change too. No other was made.`,
        ...(lacks.length ? lacks : ["It decides everything that has changed."]),
      ],
    };
  }
  const last = Number(/^\d+/.exec(files.at(-1)?.name ?? "0")![0]);
  const name = `${String(last + 1).padStart(4, "0")}-${slug}`;
  const before = released.service;
  const wanted = needs(before, doc);
  const written: Record<string, string> = {
    [`migrations/${name}.ts`]: migrationDraft(doc, wanted),
    [`migrations/${name}.json`]: asFile({ before }),
    [`test/migration.${name}.test.ts`]: testOf(name, before, doc, wanted),
  };
  for (const [path, text] of Object.entries(written)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    if (!existsSync(join(dir, path))) writeFileSync(join(dir, path), text);
  }
  const drops = wanted.filter((need) => need.kind === "drop").map((need) => need.id.slice(5));
  return {
    code: 0,
    lines: [
      ...Object.keys(written).map((path) => `  new: ${path}`),
      ...(drops.length
        ? [
            `Ask a person before you go on: ${drops.join(", ")} and its values are then gone for good.`,
          ]
        : []),
      `Next: write what the rows become in migrations/${name}.ts, finish its test, and run "npm run check".`,
      'Then try it on a copy of the database in use: "npm run db:try". When it is right: "npx vard-app release".',
    ],
  };
}

function migrationDraft(doc: Doc, wanted: Need[]): string {
  const body = wanted.flatMap((need) => {
    const lines = [`    todo(${JSON.stringify(need.ask)});`];
    if (need.example) {
      const def = need.field
        ? (entityFields(doc, need.entity!) as Record<string, any>)[need.field]
        : undefined;
      const values = [
        ...(need.example.includes(":value") && def ? [`value: ${sample(doc, def)}`] : []),
        ...(need.example.includes(":id") ? ["id"] : []),
      ];
      const given = values.length ? `, { ${values.join(", ")} }` : "";
      lines.push(`    // db.run(\`${need.example}\`${given});`);
    }
    return lines;
  });
  const entity = Object.keys(doc.entities).find((e) => e !== "User") ?? "User";
  const nothing = [
    `    todo("What do the rows become?");`,
    `    // db.run(\`UPDATE "${entity}" SET ... WHERE "id" = :id\`, { id });`,
  ];
  return `import { migration, todo } from "../gen/migration.ts";

// From the service as it was released to the one in vard.json.
// The tool changes the tables. Here you only say what the rows become. New fields are already
// there and empty, and what is removed is still there. All of it is stored, or nothing.
// version and updated_at are raised for you when a value that was there before is changed, also
// when it is changed by getting another type.
// How a value is stored, and what db can do: node_modules/vard-app/docs/changing-a-service.md.
export default migration({
  // Each line is a decision. "drop" throws the values away for good: a person approves it.
  decides: [${wanted.length ? `\n${wanted.map((n) => `    ${JSON.stringify(n.id)},`).join("\n")}\n  ` : ""}],
  run(db) {
${(body.length ? body : nothing).join("\n")}
  },
});
`;
}

/** A row of the service before, with the rows it points to, and a look at it afterwards. */
function testOf(name: string, before: Doc, after: Doc, wanted: Need[]): string {
  const setup: string[] = [];
  const rows = new Map<string, string>();
  const open = new Set<string>();
  const variable = (entity: string) => entity[0]!.toLowerCase() + entity.slice(1);
  const seed = (entity: string): string | null => {
    if (rows.has(entity)) return rows.get(entity)!;
    if (open.has(entity) || !before.entities[entity]) return null;
    open.add(entity);
    const values = Object.entries<any>(before.entities[entity].fields).flatMap(([field, def]) => {
      const asked = wanted.some((need) => need.entity === entity && need.field === field);
      // A field that the migration is about has a value, so that the test shows what becomes of it.
      if ((def.nullable && !asked) || (def.default !== undefined && !asked)) return [];
      if (def.type === "file") {
        const { bytes, name: file, type } = sampleFile(def.file?.accept ?? []);
        const given = `{ filename: ${JSON.stringify(file)}, contentType: ${JSON.stringify(type)}, bytes: ${bytes} }`;
        return [`    ${field}: m.file(${given}),`];
      }
      if (def.choice_set) {
        return [`    ${field}: m.option(${JSON.stringify(def.choice_set)}, "example"),`];
      }
      if (def.references) {
        const row = seed(def.references);
        return row ? [`    ${field}: ${row},`] : [];
      }
      return [`    ${field}: ${sample(before, def)},`];
    });
    open.delete(entity);
    const row = variable(entity);
    rows.set(entity, row);
    setup.push(`  const ${row} = m.seed(${JSON.stringify(entity)}, {`, ...values, "  });");
    return row;
  };
  const has = (entity?: string) => entity && before.entities[entity] && after.entities[entity];
  const entity =
    wanted.find((need) => has(need.entity))?.entity ??
    Object.keys(before.entities).find((e) => e !== "User" && has(e)) ??
    "User";
  const row = seed(entity);
  return `import assert from "node:assert/strict";
import { test } from "node:test";
import { migrationTest } from "../gen/testing.ts";
import "../migrations/${name}.ts";

// The database starts as the service was before ${name}. Store rows like those in
// use, the odd ones too: empty fields, old values, two that are the same. This file is yours. It is
// a draft: finish it, and remove \`todo\`. Remove the file when the migration is applied everywhere.
test("${name}", { todo: "a draft from vard-app" }, async () => {
  const m = await migrationTest("${name}");
${setup.join("\n")}
  const t = m.migrate();
  const row = t.db.prepare(\`SELECT * FROM "${entity}" WHERE "id" = ?\`).get(${row});
  // Say what it must be now: assert.equal(row?.title, "...").
  assert.ok(row);
  // What the app shows of it is tested as anywhere else: t.as({ ... }).view("...").
  // Rows that must be refused: store them, and m.fails(/.../) instead of m.migrate().
  t.close();
});
`;
}
