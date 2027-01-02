// Writes the first version of a handler, and of a test of it, from what the command declares.
//
// Both are written once and then belong to the person who makes the app. A draft must compile as
// it is. What cannot be worked out from the document is left as a line in a comment, never guessed.
import { commandInput, entityFields, parseValue } from "vard-format";
import { dates } from "../runtime/dates.ts";
import { own } from "../runtime/util.ts";
import { NOW, neededBySystem, neededFor, type Setting, TODAY } from "./rules.ts";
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
export function declared(command: any): string[] {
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
  /** What the body does, in a few words. */
  does: string[];
  /** Fields the command may write and the body does not, since nothing says where from. */
  unset: string[];
  /** Outputs that nothing says where come from. The rest of the body is there all the same. */
  open: string[];
}

/** Why the body of a handler cannot be worked out from the document. */
interface NotStored {
  why: string;
}

/**
 * The part of a handler that stores the input, or why it cannot be worked out: for example a
 * field that must have a value, and has no input of the same name.
 */
function storesInput(doc: Doc, name: string): Stored | NotStored {
  const command = doc.commands[name];
  const input = commandInput(doc, name) as Record<string, any>;
  const target = command.target;
  const body: string[] = [];
  const rows: Record<string, string> = {};
  const does: string[] = [];
  const unset: string[] = [];
  for (const [entity, w] of Object.entries<any>(command.writes ?? {})) {
    const fields = doc.entities[entity].fields as Record<string, any>;
    const onTarget = target?.entity === entity;
    if (w.update) {
      const from = (w.update as string[]).filter((f) => Object.hasOwn(input, f));
      if (!onTarget) {
        return { why: `it updates ${entity}, which is not the target: nothing says which row` };
      }
      if (from.length !== w.update.length) {
        const missing = (w.update as string[]).filter((f) => !from.includes(f));
        return {
          why: `it updates ${entity}.${missing.join(", ")}, and no input has that name: nothing says what the value is`,
        };
      }
      does.push(`updates the ${entity} with the input`);
      rows[entity] = lower(entity);
      body.push(
        `const ${rows[entity]} = ctx.tx.${entity}.update(ctx.target.id, {`,
        ...from.map((f) => `  ${f}: ctx.input.${f},`),
        "});",
      );
    }
    if (w.create) {
      if (onTarget || rows[entity]) {
        return { why: `it both creates ${entity} and changes one: nothing says which is which` };
      }
      const values: string[] = [];
      for (const f of w.create as string[]) {
        const def = fields[f];
        const given = own(input, f);
        // A list that is left out is empty.
        const must = !def.nullable && def.default === undefined && !def.array;
        // An input that may be missing or null cannot fill a field that must have a value.
        if (given && must && ((given.optional && given.default === undefined) || given.nullable)) {
          return {
            why: `${entity}.${f} must have a value, and the input ${f} may be left out or null`,
          };
        }
        if (given) values.push(`  ${f}: ctx.input.${f},`);
        else if (target && def.references === target.entity) values.push(`  ${f}: ctx.target.id,`);
        else if (must) {
          return {
            why: `${entity}.${f} must have a value, and no input has that name: nothing says what the value is`,
          };
        } else unset.push(`${entity}.${f}`);
      }
      does.push(`creates a ${entity} from the input`);
      rows[entity] = lower(entity);
      body.push(`const ${rows[entity]} = ctx.tx.${entity}.create({`, ...values, "});");
    }
    if (w.delete) {
      if (!onTarget) {
        return { why: `it deletes ${entity}, which is not the target: nothing says which row` };
      }
      if (w.update) {
        return { why: `it both updates and deletes ${entity}: nothing says when it does which` };
      }
      does.push(`deletes the ${entity}`);
      body.push(`ctx.tx.${entity}.delete(ctx.target.id);`);
    }
  }
  if (body.length === 0)
    return { why: "it writes nothing: the document does not say what it does" };
  const output: string[] = [];
  const open: string[] = [];
  // One row is made, and one id is given back that has the name of nothing else: it is of that
  // row, as plan_id of a MenuPlan. Other outputs that nothing is known of change nothing in that.
  const created = Object.keys(command.writes).filter((entity) => command.writes[entity].create);
  const isOf = (field: string, entity: string) =>
    field === `${snake(entity)}_id` || Object.hasOwn(entityFields(doc, entity), field);
  const ids = Object.entries<any>(command.output ?? {})
    .filter(
      ([field, def]) =>
        !def.optional &&
        def.type === "uuid" &&
        !def.array &&
        field.endsWith("_id") &&
        !Object.hasOwn(input, field) &&
        !Object.keys(rows).some((entity) => isOf(field, entity)) &&
        !Object.keys(doc.entities).some((entity) => field === `${snake(entity)}_id`),
    )
    .map(([field]) => field);
  const ofCreated = created.length === 1 && ids.length === 1 ? ids[0] : null;
  for (const [field, def] of Object.entries<any>(command.output ?? {})) {
    const row = Object.entries(rows).find(([entity]) => isOf(field, entity));
    if (field === ofCreated) output.push(`  ${field}: ${rows[created[0]!]}.id,`);
    else if (row) {
      const own =
        Object.hasOwn(entityFields(doc, row[0]), field) && field !== `${snake(row[0])}_id`;
      output.push(`  ${field}: ${row[1]}.${own ? field : "id"},`);
    } else if (Object.hasOwn(input, field)) output.push(`  ${field}: ctx.input.${field},`);
    else if (!def.optional) {
      open.push(field);
      output.push(`  ${key(field)}: ...,`);
    }
  }
  return { body, rows, output, does, unset, open };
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
    const def = own<Field>(entityFields(doc, entity), field);
    if (def) sources.push({ expr: `${row}.${field}`, def });
  }
  if (target) {
    const def = own<Field>(entityFields(doc, target.entity), field);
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
    ...(command.clients.length
      ? ["// Who may run the command, the input and the target are already checked when this runs."]
      : [
          "// No client can call this: the application runs it, with vard.run or vard.schedule in",
          "// src/main.ts. Nobody is asked for access, and ctx.actor.id is null.",
        ]),
  ];
  const outcome = storesInput(doc, name);
  const stored = "why" in outcome ? null : outcome;
  const rows = stored?.rows ?? {};

  // What the command declares and the document does not say how to do, as lines to finish.
  const before: string[] = [];
  // An error with a condition is the service's own: it has stopped the command already.
  const checked = Object.entries<any>(command.errors ?? {}).filter(
    ([, e]) => typeof e === "object",
  );
  if (checked.length) {
    const codes = checked.map(([code]) => code).join(", ");
    lines.push(
      `// So is what ${codes} ${checked.length > 1 ? "are" : "is"} about: the service stops with ${checked.length > 1 ? "them" : "it"} by itself.`,
    );
  }
  for (const [code, error] of Object.entries<any>(command.errors ?? {})) {
    if (typeof error === "object") continue;
    before.push(
      `// if (...) return ctx.fail(${JSON.stringify(code)}, "The text the user reads.");`,
    );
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
  const usesPorts = ((command.uses_ports ?? []) as string[]).length > 0;
  // A port is awaited, so a handler that calls one is async.
  const arrow = (ctx: string) => `${usesPorts ? "async " : ""}(${ctx}) => {`;
  const unfinished = [...before, ...after].some((line) => line.startsWith("//"));
  if (unfinished) {
    lines.push(
      "// The lines in comments are declared by the command, and the document does not say how they",
      "// are done. Finish them, or remove them.",
    );
  }

  if (stored) {
    const tail = [...after];
    const open = stored.open.join(", ");
    if (stored.output.length) {
      const answer = ["return {", ...stored.output, "};"];
      tail.push(...(open ? comment(answer) : answer));
    }
    // What is made is thrown away with the command, so nothing is stored by half a handler.
    if (open) tail.push(`throw new Error("The output ${open} of ${name} is not written yet.");`);
    // A row that nothing after it uses needs no name.
    const used = (row: string) => tail.some((line) => line.includes(`${row}.`));
    const body = stored.body.map((line) => {
      const named = /^const (\w+) = (.*)$/.exec(line);
      return named && !used(named[1]!) ? named[2]! : line;
    });
    if (stored.unset.length) {
      lines.push(
        `// The command may also write ${stored.unset.join(", ")}. Nothing says what the value is, so`,
        "// the draft leaves it out: set it, if the command should.",
      );
    }
    lines.push(
      `// The body below is a draft that ${stored.does.join(", and ")}. Check that it is what you want.`,
      ...(open
        ? [
            `// It is not finished: nothing says where the output ${open} comes from. Write it where the`,
            "// dots are, and remove the line that throws.",
          ]
        : []),
      `export const handler: ${pascal(name)}Handler = ${arrow("ctx")}`,
      ...[...before, ...body, ...tail].map((l) => `  ${l}`),
      "};",
    );
  } else {
    lines.push(
      `// There is no draft of the body: ${(outcome as NotStored).why}.`,
      `export const handler: ${pascal(name)}Handler = ${arrow(unfinished ? "ctx" : "_ctx")}`,
      ...[...before, ...after].map((l) => `  ${l}`),
      `  throw new Error("The handler for ${name} is not written yet.");`,
      "};",
    );
  }
  return `${lines.join("\n")}\n`;
}

// --- The test ------------------------------------------------------------------------------------

const NO_ID = '"00000000-0000-7000-8000-000000000000"';

/**
 * A short text that a pattern takes: the first choice everywhere, and as few repeats as it allows.
 * Returns `null` for a pattern it does not read. The answer is checked by the one who asks.
 */
function textFor(pattern: string): string | null {
  let at = 0;
  const choice = (): string => {
    let first: string | null = null;
    let part = "";
    while (at < pattern.length && pattern[at] !== ")") {
      if (pattern[at] === "|") {
        first ??= part;
        part = "";
        at++;
        continue;
      }
      let atom: string;
      const ch = pattern[at++]!;
      if (ch === "(") {
        atom = choice();
        if (pattern[at++] !== ")") throw new Error("unclosed");
      } else if (ch === "[") {
        const end = pattern.indexOf("]", at + 1);
        if (end < 0) throw new Error("unclosed");
        const inside = pattern.slice(at, end);
        at = end + 1;
        if (inside.startsWith("^")) throw new Error("negated");
        atom = inside.startsWith("\\") ? escaped(inside[1]!) : inside[0]!;
      } else if (ch === "\\") atom = escaped(pattern[at++]!);
      else if (ch === ".") atom = "x";
      else atom = ch;
      // How many times: the fewest, and one where none would do, so that the text is not empty.
      let times = 1;
      const next = pattern[at];
      if (next === "?" || next === "*" || next === "+") at++;
      else if (next === "{") {
        const end = pattern.indexOf("}", at);
        times = Math.max(1, Number.parseInt(pattern.slice(at + 1, end), 10) || 0);
        at = end + 1;
      }
      part += atom.repeat(times);
    }
    return first ?? part;
  };
  const escaped = (ch: string) => {
    if (ch === "d") return "1";
    if (ch === "w") return "a";
    if (ch === "s") return " ";
    if (/[pPDWS]/.test(ch)) throw new Error("class");
    return ch;
  };
  try {
    const text = choice();
    return at === pattern.length ? text : null;
  } catch {
    return null;
  }
}

/** A text for a field: within its lengths and its pattern, when one can be found. */
function sampleText(doc: Doc, def: Field, nth: number): string {
  const limits = def.constraints ?? {};
  const fitsField = (text: string) =>
    parseValue({ ...def, type: def.type, array: false, nullable: false }, text, doc.types).ok;
  const candidates: string[] = [];
  const tail = nth > 1 ? String(nth) : "";
  /** The text with another last letter or digit, for a pattern that leaves no room for more. */
  const others = (text: string) => {
    const out: string[] = [];
    for (let i = text.length - 1; i >= 0 && nth > 1; i--) {
      const next = String.fromCharCode(text.charCodeAt(i) + nth - 1);
      if (/[A-Za-z0-9]/.test(next)) out.push(text.slice(0, i) + next + text.slice(i + 1));
    }
    return out;
  };
  if (limits.pattern !== undefined) {
    const made = textFor(limits.pattern);
    if (made !== null) {
      let text = made;
      // Longer by repeating its last character, which a repeat in the pattern most often takes.
      while (text.length > 0 && text.length < (limits.min_len ?? 0)) text += text.at(-1);
      candidates.push(text + tail, ...others(text), text);
    }
  }
  let text = `text${tail}`;
  while (text.length < (limits.min_len ?? 0)) text += "x";
  if (limits.max_len !== undefined && text.length > limits.max_len) {
    // What makes it another one is at the end, and must not be what is cut off.
    text = ("text".slice(0, Math.max(0, limits.max_len - tail.length)) + tail).slice(
      -Math.max(1, limits.max_len),
    );
  }
  candidates.push(text);
  return candidates.find(fitsField) ?? text;
}

/**
 * A value of the type of a field, within its constraints where that is simple. `nth` makes the
 * value another one, for a field where the same value cannot be stored twice.
 */
export function sample(doc: Doc, def: Field, nth = 1): string {
  const limits = def.constraints ?? {};
  const number = () => {
    let n = limits.min ?? 1;
    if (limits.max !== undefined && n > limits.max) n = limits.max;
    if (nth === 1) return n;
    const [up, down] = [Number(n) + nth - 1, Number(n) - nth + 1];
    if (limits.max === undefined || up <= Number(limits.max)) return up;
    return limits.min === undefined || down >= Number(limits.min) ? down : n;
  };
  const day = dates.addDays(TODAY, nth - 1);
  let value: string;
  switch (def.type) {
    case "string":
      value = JSON.stringify(sampleText(doc, def, nth));
      break;
    case "email":
      value = JSON.stringify(`someone${nth > 1 ? nth : ""}@example.com`);
      break;
    case "uuid":
      value = nth === 1 ? NO_ID : NO_ID.replace(/0{12}/, String(nth).padStart(12, "0"));
      break;
    case "date":
      value = JSON.stringify(day);
      break;
    case "timestamp":
      value = JSON.stringify(NOW.replace(TODAY, day));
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

/** Bytes that an upload takes as a file of the type, as a line of a test. */
export function sampleFile(accept: string[]): { bytes: string; name: string; type: string } {
  const known: Record<string, [string, string]> = {
    "image/png": ["Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])", "a.png"],
    "image/jpeg": ["Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])", "a.jpg"],
    "image/gif": ['new TextEncoder().encode("GIF89a")', "a.gif"],
    "application/pdf": ['new TextEncoder().encode("%PDF-1.4")', "a.pdf"],
  };
  const type = accept.find((t) => known[t]) ?? accept.find((t) => t !== "*/*") ?? "text/plain";
  const [bytes, name] = known[type] ?? ['new TextEncoder().encode("text")', "a.txt"];
  return { bytes, name, type };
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
  // A value that must be unique is another one each time it is made up.
  const made = new Map<string, number>();
  const value = (def: Field, place: string) => {
    const kind = def.type === "email" ? "email" : place;
    const nth = (made.get(kind) ?? 0) + 1;
    made.set(kind, nth);
    // A rule may compare amounts and days, so they are others only where they must be.
    const ordered = ["int", "float", "decimal", "date", "timestamp"].includes(def.type);
    return sample(doc, def, ordered && !def.unique ? 1 : nth);
  };

  // The caller: a stored User, with a role and through a client that the command lets in, and the
  // rows as the rules ask for them.
  const client = (command.clients as string[]).find((c) => doc.clients[c]?.auth !== "none");
  const named = rolesNamed(command.access?.permit).filter((r) => doc.roles.includes(r));
  const roles = [...new Set<string>([...named, ...doc.roles])];
  // A command that lists no client is run by the application itself.
  const bySystem = command.clients.length === 0;
  const allowed = client && roles.length ? neededFor(doc, name, client, roles) : null;
  const needed = bySystem ? neededBySystem(doc, name) : allowed;
  const role = allowed?.role ?? roles[0];
  const settings: Record<string, Setting> = { ...needed?.settings };
  // The input that finds the row has the value of this field of it.
  const findsBy: string = target?.field ?? "id";
  if (findsBy !== "id") settings[`${target.entity}.${findsBy}`] ??= { is: "given" };
  // A User who is the target is the caller too, unless a rule is about the two of them.
  const targetIsOther =
    target?.entity === "User" &&
    Object.entries(settings).some(
      ([field, { is }]) =>
        field.startsWith("User.") &&
        (is === "other" || is === "caller") &&
        !(field === "User.id" && is === "caller"),
    );

  /** What a field must be, when it is not so by itself: empty, or its default. */
  const asked = (setting: Setting | undefined, def: Field) =>
    setting?.is === "left out" || (setting?.is === "value" && setting.value === def.default)
      ? undefined
      : setting;

  const option = (set: string) => {
    if (!options.has(set)) {
      const variable = `${set.replace(/_(\w)/g, (_, ch: string) => ch.toUpperCase())}Option`;
      options.set(set, variable);
      setup.push(`const ${variable} = t.option(${JSON.stringify(set)}, "example");`);
    }
    return `${options.get(set)}`;
  };

  /**
   * Stores a row with the fields it must have, and the rows those point to. With `another`, a
   * second row of an entity that already has one.
   */
  const seed = (entity: string, another?: string): string | null => {
    if (!another && rows.has(entity)) return rows.get(entity)!;
    if (open.has(entity) || !doc.entities[entity]) return null;
    open.add(entity);
    const values: string[] = [];
    // The rules are about the row of the command, and not about the caller or someone else.
    const ruled = entity !== "User" || (another === undefined) !== targetIsOther;
    const isCaller = entity === "User" && !another;
    for (const [field, def] of Object.entries<Field>(doc.entities[entity].fields)) {
      const setting = asked(ruled ? settings[`${entity}.${field}`] : undefined, def);
      // An app that keeps the role of a user on User has the same one there.
      const holdsRole = isCaller && role && doc.types?.[def.type]?.values?.includes(role);
      if (!setting && !holdsRole && (def.nullable || def.default !== undefined || def.array)) {
        continue;
      }
      let given: string | null;
      if (setting?.is === "caller") given = `${seed("User")}.id`;
      else if (setting?.is === "other") given = `${someoneElse()}.id`;
      else if (setting?.is === "value") given = JSON.stringify(setting.value);
      else if (holdsRole) given = JSON.stringify(def.array ? [role] : role);
      else if (def.type === "file") {
        // A file the field accepts: the first type of its list, with bytes that are of that type.
        const file = sampleFile(def.file?.accept ?? []);
        given =
          file.type === "text/plain"
            ? "t.file()"
            : `t.file({ filename: ${JSON.stringify(file.name)}, contentType: ${JSON.stringify(file.type)}, bytes: ${file.bytes} })`;
      } else if (def.references) given = seed(def.references) && `${seed(def.references)}.id`;
      else if (def.choice_set) given = option(def.choice_set);
      else given = value(def, `${entity}.${field}`);
      if (given) values.push(`  ${key(field)}: ${given},`);
    }
    const maker =
      entity === "User"
        ? null
        : settings[`${entity}.created_by_id`]?.is === "other"
          ? someoneElse()
          : seed("User");
    if (maker && Object.hasOwn(entityFields(doc, entity), "created_by_id")) {
      values.push(`  created_by_id: ${maker}.id,`);
    }
    open.delete(entity);
    const row = another ?? lower(entity);
    if (!another) rows.set(entity, row);
    setup.push(
      ...(values.length
        ? [`const ${row} = t.seed(${JSON.stringify(entity)}, {`, ...values, "});"]
        : [`const ${row} = t.seed(${JSON.stringify(entity)}, {});`]),
    );
    return row;
  };

  /** A User who is not the caller. */
  const someoneElse = (): string => {
    if (!rows.has("other User")) {
      seed("User");
      rows.set("other User", "otherUserRow");
      seed("User", "otherUserRow");
    }
    return "otherUserRow";
  };

  const user = client && role ? seed("User") : null;
  const caller = user
    ? `t.as({ id: ${user}.id, role: ${JSON.stringify(role)}, client: ${JSON.stringify(client)} })`
    : "t.as(null)";

  // The entity an input refers to: the field of the same name on a row the command writes says
  // it. The input itself is only an id in the document.
  const refersTo = (field: string): string | null => {
    const written = [...Object.keys(command.writes ?? {}), ...(target ? [target.entity] : [])];
    for (const entity of written) {
      const references = own<Field>(doc.entities[entity]?.fields, field)?.references;
      if (references) return references;
    }
    const byName = pascal(field.slice(0, -"_id".length));
    return doc.entities[byName] ? byName : null;
  };
  const targetRow = target ? (targetIsOther ? someoneElse() : seed(target.entity)) : null;
  // A rule can ask for a row that points to the one of the command, such as a membership.
  for (const entity of needed?.also ?? []) seed(entity);
  const uploads: string[] = [];
  const body: string[] = [];
  for (const [field, def] of Object.entries(input)) {
    let given: string | null = null;
    const wanted = asked(settings[`input.${field}`], def);
    if (target && field === target.by) {
      const nullable = entityFields(doc, target.entity)[findsBy]?.nullable;
      given = targetRow && `${targetRow}.${findsBy}${nullable ? "!" : ""}`;
    } else if (target?.check_version && field === "expected_version") {
      given = targetRow && `${targetRow}.version`;
    } else if (wanted?.is === "value") given = JSON.stringify(wanted.value);
    else if ((def.optional || def.default !== undefined) && !wanted) continue;
    else if (def.choice_set) {
      given = def.array ? `[${option(def.choice_set)}]` : option(def.choice_set);
    } else if (def.type === "file" && !def.array) {
      const file = sampleFile(def.file?.accept ?? []);
      const variable = `${field.replace(/_(\w)/g, (_, ch: string) => ch.toUpperCase())}File`;
      if (bySystem) {
        uploads.push(
          `const ${variable} = await t.app.system((_tx, files) =>`,
          `  files.create({ filename: ${JSON.stringify(file.name)}, content_type: ${JSON.stringify(file.type)}, content: ${file.bytes} }),`,
          ");",
        );
        given = variable;
        body.push(`  ${key(field)}: ${given},`);
        continue;
      }
      uploads.push(
        `const ${variable} = ok(`,
        `  await caller.upload(${JSON.stringify(name)}, ${JSON.stringify(field)}, ${file.bytes}, ${JSON.stringify(file.name)}, ${JSON.stringify(file.type)}),`,
        ");",
      );
      given = `${variable}.file`;
    } else if (def.type === "uuid" && !def.array && field.endsWith("_id")) {
      const entity = refersTo(field);
      const row = entity && seed(entity);
      given = row && `${row}.id`;
    }
    body.push(`  ${key(field)}: ${given ?? value(def, `input.${field}`)},`);
  }

  const emits: string[] = command.emits ?? [];
  const asksForNow = /"request\.(now|today)"/.test(
    JSON.stringify([command, target && doc.entities[target.entity].visibility]),
  );
  const errors = Object.keys(command.errors ?? {});
  const ports: string[] = command.uses_ports ?? [];
  const call = `${bySystem ? "t.app.run" : "caller.command"}(${JSON.stringify(name)}, `;
  // A command that must have an idempotency key is refused without one.
  const idempotent =
    command.idempotency === "required"
      ? `, { ${bySystem ? "key" : "idempotencyKey"}: "first" }`
      : "";
  const lines = [
    ...(emits.length ? ['import assert from "node:assert/strict";'] : []),
    'import { test } from "node:test";',
    `import { createTestApp${bySystem ? "" : ", ok"} } from "../gen/testing.ts";`,
    "",
    `// ${name}${command.description ? `: ${command.description}` : ""}`,
    "//",
    "// This file is yours. vard-app wrote it once, with the handler, and never touches it again.",
    "// It is a draft: the rows, the caller and the input are guesses from the document. A guess can",
    "// break a rule that the document has and the draft does not read: an invariant, or a date that",
    "// must be in the future. While it is marked todo it does not fail the run.",
    ...((bySystem || (client && roles.length)) && (!needed || needed.unread)
      ? [
          "// Who may run the command, who sees its row, or what stops it could not be read in full: the",
          "// command may be refused until the rows are as the rules ask for.",
        ]
      : []),
    "// Make it right, and remove `todo`. Or remove the file, and test the command with others: it is",
    "// not written again.",
    `test(${JSON.stringify(name)}, { todo: "a draft from vard-app" }, async () => {`,
    ...(ports.length
      ? [
          `  // The command calls ${ports.join(", ")}: give createTestApp({ ports: { ... } }) what the test needs.`,
        ]
      : []),
    // The day and the time of the request are those of the values below.
    asksForNow
      ? `  const t = createTestApp({ now: () => ${JSON.stringify(NOW)} });`
      : "  const t = createTestApp();",
    ...setup.map((l) => `  ${l}`),
    ...(bySystem ? [] : [`  const caller = ${caller};`]),
    ...uploads.map((l) => `  ${l}`),
    ...(body.length
      ? bySystem
        ? [`  await ${call}{`, ...body.map((l) => `  ${l}`), `  }${idempotent});`]
        : [
            "  ok(",
            `    await ${call}{`,
            ...body.map((l) => `    ${l}`),
            `    }${idempotent}),`,
            "  );",
          ]
      : [bySystem ? `  await ${call}{}${idempotent});` : `  ok(await ${call}{}${idempotent}));`]),
    ...(emits.length
      ? [
          "  assert.deepEqual(",
          "    t.events().map((event) => event.name),",
          `    ${JSON.stringify(emits)},`,
          "  );",
        ]
      : []),
    bySystem
      ? "  // What t.app.run gives is the output of the command."
      : "  // The output of the command is in `.data` of what ok() gives.",
    "  // Check what the command stored: through a view, as a caller who may see it. Its rows are in",
    '  // `.items`: ok(await caller.view("...")).items',
    ...(errors.length
      ? [
          `  // Every error the command declares deserves a test. Import ${bySystem ? "`assert` from node:assert/strict" : "`failed` from gen/testing.ts"}:`,
          ...errors.map((code) =>
            bySystem
              ? `  //   await assert.rejects(${call}{ ... }${idempotent}), { code: ${JSON.stringify(code)} });`
              : `  //   failed(await ${call}{ ... }${idempotent}), ${JSON.stringify(code)});`,
          ),
        ]
      : []),
    "  t.close();",
    "});",
  ];
  return `${lines.join("\n")}\n`;
}
