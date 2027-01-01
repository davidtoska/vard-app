// Writes the first version of a handler, and of a test of it, from what the command declares.
//
// Both are written once and then belong to the person who makes the app. A draft must compile as
// it is. What cannot be worked out from the document is left as a line in a comment, never guessed.
import { commandInput, entityFields } from "vard-format";
import { pascal } from "./types.ts";

type Doc = Record<string, any>;
type Field = Record<string, any>;

/** `task.create` is written in src/handlers/task/create.ts. */
export const handlerPath = (command: string) => `src/handlers/${command.replace(".", "/")}.ts`;
/** The first test of `task.create` is written in test/task.create.test.ts. */
export const testPath = (command: string) => `test/${command}.test.ts`;

const lower = (name: string) => `${name.charAt(0).toLowerCase()}${name.slice(1)}Row`;
const snake = (name: string) =>
  name.replace(/[A-Z]/g, (ch, i) => (i ? "_" : "") + ch.toLowerCase());
const key = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

/** What the command declares, as a comment for the one who writes the handler. */
function declared(command: any): string[] {
  const lines: string[] = [];
  const reads = (command.reads ?? []).filter((e: string) => !command.writes?.[e]);
  if (reads.length) lines.push(`reads ${reads.join(", ")}`);
  for (const [entity, w] of Object.entries<any>(command.writes ?? {})) {
    if (w.create) lines.push(`creates ${entity} (${w.create.join(", ")})`);
    if (w.update) lines.push(`updates ${entity} (${w.update.join(", ")})`);
    if (w.delete) lines.push(`deletes ${entity}`);
  }
  if (command.emits?.length) lines.push(`emits ${command.emits.join(", ")}`);
  const errors = Object.keys(command.errors ?? {});
  if (errors.length) lines.push(`fails with ${errors.join(", ")}`);
  if (command.uses_ports?.length) lines.push(`calls ${command.uses_ports.join(", ")}`);
  return lines;
}

// --- The handler ---------------------------------------------------------------------------------

interface Stored {
  body: string[];
  /** The name of the row that the body made or changed, for each entity. */
  rows: Record<string, string>;
  output: string[];
}

/**
 * The part of a handler that stores the input. Returns `null` when that cannot be worked out, for
 * example when a field has no input of the same name.
 */
function storesInput(doc: Doc, name: string): Stored | null {
  const command = doc.commands[name];
  const input = commandInput(doc, name) as Record<string, any>;
  const target = command.target;
  const body: string[] = [];
  const rows: Record<string, string> = {};
  for (const [entity, w] of Object.entries<any>(command.writes ?? {})) {
    const fields = doc.entities[entity].fields as Record<string, any>;
    const onTarget = target?.entity === entity;
    if (w.update) {
      const from = (w.update as string[]).filter((f) => Object.hasOwn(input, f));
      if (!onTarget || from.length !== w.update.length) return null;
      rows[entity] = lower(entity);
      body.push(
        `const ${rows[entity]} = ctx.tx.${entity}.update(ctx.target.id, {`,
        ...from.map((f) => `  ${f}: ctx.input.${f},`),
        "});",
      );
    }
    if (w.create) {
      if (onTarget || rows[entity]) return null;
      const values: string[] = [];
      for (const f of w.create as string[]) {
        const def = fields[f];
        const given = input[f];
        const must = !def.nullable && def.default === undefined;
        // An input that may be missing or null cannot fill a field that must have a value.
        if (given && must && ((given.optional && given.default === undefined) || given.nullable)) {
          return null;
        }
        if (given) values.push(`  ${f}: ctx.input.${f},`);
        else if (target && def.references === target.entity) values.push(`  ${f}: ctx.target.id,`);
        else if (!def.nullable && def.default === undefined) return null;
      }
      rows[entity] = lower(entity);
      body.push(`const ${rows[entity]} = ctx.tx.${entity}.create({`, ...values, "});");
    }
    if (w.delete) {
      if (!onTarget || w.update) return null;
      body.push(`ctx.tx.${entity}.delete(ctx.target.id);`);
    }
  }
  if (body.length === 0) return null;
  const output: string[] = [];
  for (const [field, def] of Object.entries<any>(command.output ?? {})) {
    const row = Object.entries(rows).find(
      ([entity]) =>
        field === `${snake(entity)}_id` || Object.hasOwn(entityFields(doc, entity), field),
    );
    if (row) {
      const own =
        Object.hasOwn(entityFields(doc, row[0]), field) && field !== `${snake(row[0])}_id`;
      output.push(`  ${field}: ${row[1]}.${own ? field : "id"},`);
    } else if (Object.hasOwn(input, field)) output.push(`  ${field}: ctx.input.${field},`);
    else if (!def.optional) return null;
  }
  return { body, rows, output };
}

interface Source {
  expr: string;
  def: Field;
  /** The value may be missing. */
  optional?: boolean;
}

/** A value can be given where `wanted` is expected without a cast. */
const fits = (source: Source, wanted: Field) =>
  wanted.type !== "file" &&
  source.def.type === wanted.type &&
  Boolean(source.def.array) === Boolean(wanted.array) &&
  (!source.def.nullable || Boolean(wanted.nullable)) &&
  (!source.optional || Boolean(wanted.optional));

/** Where the handler has a value for a field of a payload: a row, the input or the target. */
function valueFor(
  doc: Doc,
  name: string,
  rows: Record<string, string>,
  field: string,
  wanted: Field,
) {
  const command = doc.commands[name];
  const input = commandInput(doc, name) as Record<string, Field>;
  const target = command.target;
  const id: Field = { type: "uuid" };
  const sources: Source[] = [];
  for (const [entity, row] of Object.entries(rows)) {
    if (field === `${snake(entity)}_id`) sources.push({ expr: `${row}.id`, def: id });
  }
  if (Object.hasOwn(input, field)) {
    const def = input[field]!;
    const optional = Boolean(def.optional) && def.default === undefined;
    sources.push({ expr: `ctx.input.${field}`, def, optional });
  }
  if (target && field === `${snake(target.entity)}_id`) {
    sources.push({ expr: "ctx.target.id", def: id });
  }
  for (const [entity, row] of Object.entries(rows)) {
    const def = (entityFields(doc, entity) as Record<string, Field>)[field];
    if (def) sources.push({ expr: `${row}.${field}`, def });
  }
  if (target) {
    const def = (entityFields(doc, target.entity) as Record<string, Field>)[field];
    if (def) sources.push({ expr: `ctx.target.${field}`, def });
  }
  return sources.find((source) => fits(source, wanted))?.expr ?? null;
}

/** `ctx.emit` for one event. It is `complete` when every field it must have has a value. */
function emitLines(doc: Doc, name: string, rows: Record<string, string>, event: string) {
  const payload = (doc.events?.[event]?.payload ?? {}) as Record<string, Field>;
  const values: string[] = [];
  let complete = true;
  for (const [field, def] of Object.entries(payload)) {
    const value = valueFor(doc, name, rows, field, def);
    if (value) values.push(`  ${key(field)}: ${value},`);
    else if (!def.optional) {
      complete = false;
      values.push(`  ${key(field)}: ...,`);
    }
  }
  const lines = values.length
    ? [`ctx.emit(${JSON.stringify(event)}, {`, ...values, "});"]
    : [`ctx.emit(${JSON.stringify(event)}, {});`];
  return { lines, complete };
}

const comment = (lines: string[]) => lines.map((line) => `// ${line}`);

export function handlerDraft(doc: Doc, name: string): string {
  const command = doc.commands[name];
  const depth = handlerPath(name).split("/").length - 1;
  const lines = [
    `import type { ${pascal(name)}Handler } from "${"../".repeat(depth)}gen/types.ts";`,
    "",
    `// ${name}${command.description ? `: ${command.description}` : ""}`,
    ...declared(command).map((l) => `//   ${l}`),
    "//",
    "// This file is yours. vard-app wrote it once and never touches it again.",
    "// Who may run the command, the input and the target are already checked when this runs.",
  ];
  const stored = storesInput(doc, name);
  const rows = stored?.rows ?? {};

  // What the command declares and the document does not say how to do, as lines to finish.
  const before: string[] = [];
  for (const code of Object.keys(command.errors ?? {})) {
    before.push(`// if (...) ctx.fail(${JSON.stringify(code)}, "...");`);
  }
  for (const port of (command.uses_ports ?? []) as string[]) {
    for (const [method, def] of Object.entries<any>(doc.ports?.[port]?.methods ?? {})) {
      const input = Object.keys(def.input ?? {}).map((f) => `${key(f)}: ...`);
      before.push(
        `// await ctx.ports.${port}.${method}({${input.length ? ` ${input.join(", ")} ` : ""}});`,
      );
    }
  }
  const after: string[] = [];
  for (const event of (command.emits ?? []) as string[]) {
    const emit = emitLines(doc, name, rows, event);
    after.push(...(stored && emit.complete ? emit.lines : comment(emit.lines)));
  }
  const unfinished = [...before, ...after].some((line) => line.startsWith("//"));
  if (unfinished) {
    lines.push(
      "// The lines in comments are declared by the command, and the document does not say how they",
      "// are done. Finish them, or remove them.",
    );
  }

  if (stored) {
    const tail = [...after];
    if (stored.output.length) tail.push("return {", ...stored.output, "};");
    // A row that nothing after it uses needs no name.
    const used = (row: string) => tail.some((line) => line.includes(`${row}.`));
    const body = stored.body.map((line) => {
      const named = /^const (\w+) = (.*)$/.exec(line);
      return named && !used(named[1]!) ? named[2]! : line;
    });
    lines.push(
      "// The body below is a draft that stores the input. Check that it is what you want.",
      `export const handler: ${pascal(name)}Handler = (ctx) => {`,
      ...[...before, ...body, ...tail].map((l) => `  ${l}`),
      "};",
    );
  } else {
    lines.push(
      `export const handler: ${pascal(name)}Handler = (_ctx) => {`,
      ...[...before, ...after].map((l) => `  ${l}`),
      `  throw new Error("The handler for ${name} is not written yet.");`,
      "};",
    );
  }
  return `${lines.join("\n")}\n`;
}

// --- The test ------------------------------------------------------------------------------------

const NO_ID = '"00000000-0000-7000-8000-000000000000"';

/** A value of the type of a field, within its constraints where that is simple. */
export function sample(doc: Doc, def: Field): string {
  const limits = def.constraints ?? {};
  const number = () => {
    let n = limits.min ?? 1;
    if (limits.max !== undefined && n > limits.max) n = limits.max;
    return n;
  };
  let value: string;
  switch (def.type) {
    case "string": {
      let text = "text";
      while (text.length < (limits.min_len ?? 0)) text += "x";
      if (limits.max_len !== undefined) text = text.slice(0, limits.max_len);
      value = JSON.stringify(text);
      break;
    }
    case "email":
      value = '"someone@example.com"';
      break;
    case "uuid":
      value = NO_ID;
      break;
    case "date":
      value = '"2026-01-01"';
      break;
    case "timestamp":
      value = '"2026-01-01T12:00:00.000Z"';
      break;
    case "decimal":
      value = JSON.stringify(String(number()));
      break;
    case "int":
    case "float":
      value = String(number());
      break;
    case "bool":
      value = "true";
      break;
    case "json":
      value = "{}";
      break;
    case "file":
      value = '"the id of an uploaded file"';
      break;
    default:
      value = JSON.stringify(doc.types?.[def.type]?.values?.[0] ?? "");
  }
  return def.array ? `[${value}]` : value;
}

/** The roles that a condition lets through by name, in the order they are written. */
function rolesNamed(condition: unknown, found: string[] = []): string[] {
  if (Array.isArray(condition)) for (const inner of condition) rolesNamed(inner, found);
  else if (condition !== null && typeof condition === "object") {
    const c = condition as Record<string, any>;
    if ((c.op === "eq" || c.op === "in") && c.left?.var === "actor.role" && c.right) {
      found.push(...[c.right.lit].flat().filter((role) => typeof role === "string"));
    }
    for (const inner of Object.values(c)) rolesNamed(inner, found);
  }
  return found;
}

/**
 * A first test of a command: the rows it needs, a caller and the input, as far as the document
 * says. It is marked todo, since a guess may be wrong, and a draft must not fail the run.
 */
export function testDraft(doc: Doc, name: string): string {
  const command = doc.commands[name];
  const input = commandInput(doc, name) as Record<string, Field>;
  const target = command.target;
  const setup: string[] = [];
  const rows = new Map<string, string>();
  const open = new Set<string>();
  const options = new Map<string, string>();

  const option = (set: string) => {
    if (!options.has(set)) {
      const variable = `${set.replace(/_(\w)/g, (_, ch: string) => ch.toUpperCase())}Option`;
      options.set(set, variable);
      setup.push(`const ${variable} = t.option(${JSON.stringify(set)}, "example");`);
    }
    return `${options.get(set)}`;
  };

  /** Stores a row with the fields it must have, and the rows those point to. */
  const seed = (entity: string): string | null => {
    if (rows.has(entity)) return rows.get(entity)!;
    if (open.has(entity) || !doc.entities[entity]) return null;
    open.add(entity);
    const values: string[] = [];
    for (const [field, def] of Object.entries<Field>(doc.entities[entity].fields)) {
      if (def.nullable || def.default !== undefined || def.type === "file") continue;
      let value: string | null;
      if (def.references) value = seed(def.references) && `${seed(def.references)}.id`;
      else if (def.choice_set) value = option(def.choice_set);
      else value = sample(doc, def);
      if (value) values.push(`  ${key(field)}: ${value},`);
    }
    const user = entity === "User" ? null : seed("User");
    if (user && Object.hasOwn(entityFields(doc, entity), "created_by_id")) {
      values.push(`  created_by_id: ${user}.id,`);
    }
    open.delete(entity);
    const row = lower(entity);
    rows.set(entity, row);
    setup.push(
      ...(values.length
        ? [`const ${row} = t.seed(${JSON.stringify(entity)}, {`, ...values, "});"]
        : [`const ${row} = t.seed(${JSON.stringify(entity)}, {});`]),
    );
    return row;
  };

  // The caller: a stored User, with a role that the command names, through a client of its own.
  const client = (command.clients as string[]).find((c) => doc.clients[c]?.auth !== "none");
  const named = rolesNamed(command.access?.permit).find((role) => doc.roles.includes(role));
  const role = named ?? doc.roles[0];
  const user = client && role ? seed("User") : null;
  const caller = user
    ? `t.as({ id: ${user}.id, role: ${JSON.stringify(role)}, client: ${JSON.stringify(client)} })`
    : "t.as(null)";

  const body: string[] = [];
  for (const [field, def] of Object.entries(input)) {
    const targetRow = target ? seed(target.entity) : null;
    let value: string | null = null;
    if (target && field === target.by) value = targetRow && `${targetRow}.id`;
    else if (target?.check_version && field === "expected_version") {
      value = targetRow && `${targetRow}.version`;
    } else if (def.optional || def.default !== undefined) continue;
    else if (def.choice_set) value = option(def.choice_set);
    else if (def.type === "uuid" && !def.array && field.endsWith("_id")) {
      const row = seed(pascal(field.slice(0, -"_id".length)));
      value = row && `${row}.id`;
    }
    body.push(`  ${key(field)}: ${value ?? sample(doc, def)},`);
  }

  const emits: string[] = command.emits ?? [];
  const errors = Object.keys(command.errors ?? {});
  const ports: string[] = command.uses_ports ?? [];
  const call = `caller.command(${JSON.stringify(name)}, `;
  // A command that must have an idempotency key is refused without one.
  const idempotent = command.idempotency === "required" ? ', { idempotencyKey: "first" }' : "";
  const lines = [
    ...(emits.length ? ['import assert from "node:assert/strict";'] : []),
    'import { test } from "node:test";',
    'import { createTestApp, ok } from "../gen/testing.ts";',
    "",
    `// ${name}${command.description ? `: ${command.description}` : ""}`,
    "//",
    "// This file is yours. vard-app wrote it once, with the handler, and never touches it again.",
    "// It is a draft: the rows, the caller and the input are guesses from the document. While it is",
    "// marked todo it does not fail the run. Make it right, and remove `todo`.",
    `test(${JSON.stringify(name)}, { todo: "a draft from vard-app" }, async () => {`,
    ...(ports.length
      ? [
          `  // The command calls ${ports.join(", ")}: give createTestApp({ ports: { ... } }) what the test needs.`,
        ]
      : []),
    "  const t = createTestApp();",
    ...setup.map((l) => `  ${l}`),
    `  const caller = ${caller};`,
    ...(body.length
      ? [
          "  ok(",
          `    await ${call}{`,
          ...body.map((l) => `    ${l}`),
          `    }${idempotent}),`,
          "  );",
        ]
      : [`  ok(await ${call}{}${idempotent}));`]),
    ...(emits.length
      ? [
          "  assert.deepEqual(",
          "    t.events().map((event) => event.name),",
          `    ${JSON.stringify(emits)},`,
          "  );",
        ]
      : []),
    "  // Check what the command stored: through a view, as a caller who may see it.",
    ...(errors.length
      ? [
          "  // Every error the command declares deserves a test. Import `failed` from gen/testing.ts:",
          ...errors.map(
            (code) => `  //   failed(await ${call}{ ... }${idempotent}), ${JSON.stringify(code)});`,
          ),
        ]
      : []),
    "  t.close();",
    "});",
  ];
  return `${lines.join("\n")}\n`;
}
