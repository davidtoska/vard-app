// What a change of the service means for the rows that are stored, from the two documents alone:
// which changes need a decision, and the files in migrations/ where the decisions are written.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareDecimals, entityFields } from "vard-format";
import { canonicalJson, type Doc, type FieldDef, onlyOwn } from "./util.ts";

const FIELD_KEYS = [
  "type",
  "array",
  "nullable",
  "unique",
  "default",
  "constraints",
  "scale",
  "file",
  "references",
  "choice_set",
  "on_delete",
];

const isEmpty = (value: unknown) =>
  value !== null && typeof value === "object" && Object.keys(value).length === 0;

/**
 * The part of a document that stored rows depend on. Two services with the same part can use the
 * same database, whatever else is different: texts, views, commands and policies are left out.
 */
export function dataPart(doc: Doc): Doc {
  const types = Object.entries<any>(doc.types ?? {}).map(([name, t]) => [
    name,
    { values: t.values },
  ]);
  const entities = Object.entries<any>(doc.entities).map(([name, def]) => {
    const fields = Object.entries<any>(def.fields ?? {}).map(([field, given]) => {
      const kept = FIELD_KEYS.flatMap((key) => {
        const value = given[key];
        // What is the same as leaving the key out is left out, so that equal is equal.
        if (value === undefined || isEmpty(value)) return [];
        if (["array", "nullable", "unique"].includes(key) && !value) return [];
        if (key === "on_delete" && value === "restrict") return [];
        return [[key, value]];
      });
      return [field, Object.fromEntries(kept)];
    });
    const indexes = (def.indexes ?? []).map((index: any) => ({
      fields: index.fields,
      ...(index.unique ? { unique: true } : {}),
    }));
    return [
      name,
      {
        fields: Object.fromEntries(fields),
        ...(def.track_creator === false ? { track_creator: false } : {}),
        ...(indexes.length ? { indexes } : {}),
        ...(isEmpty(def.invariants ?? {}) ? {} : { invariants: def.invariants }),
      },
    ];
  });
  return {
    service: { id: doc.service.id },
    types: Object.fromEntries(types),
    // The options that a set starts with are rows, and a migration may have to point to one.
    choice_sets: Object.fromEntries(
      Object.entries<any>(doc.choice_sets ?? {}).map(([set, { options = [] }]) => [
        set,
        options.length ? { options } : {},
      ]),
    ),
    entities: Object.fromEntries(entities),
  };
}

/**
 * A start option is compared by its key alone: one that is there is never changed, so another
 * label, color or place is for databases that are made later.
 */
function compared(doc: Doc): string {
  const part = dataPart(doc);
  for (const set of Object.values<any>(part.choice_sets)) {
    if (set.options) set.options = set.options.map((option: any) => option.key).sort();
  }
  return canonicalJson(part);
}

export const sameData = (a: Doc, b: Doc) => compared(a) === compared(b);

// --- What a change needs ------------------------------------------------------------------------

export type NeedKind =
  | "service"
  | "drop"
  | "fill"
  | "convert"
  | "require"
  | "unique"
  | "refer"
  | "values"
  | "fit"
  | "hold";

/** A change that could fail on some rows, or lose what is in them, so somebody must decide. */
export interface Need {
  /** What `decides` of a migration must have: `fill Task.priority`. */
  id: string;
  kind: NeedKind;
  entity?: string;
  field?: string;
  /** What must be decided, in words. */
  ask: string;
  /** SQL that answers it in the simplest way. */
  example?: string;
}

/** The fields of an entity by name, and nothing for a name that is not one of them. */
export const fieldsOf = (doc: Doc, entity: string) =>
  onlyOwn<FieldDef>(doc.entities[entity] ? entityFields(doc, entity) : {});

const enumOf = (doc: Doc, def: FieldDef): string[] | undefined => doc.types?.[def.type]?.values;

/**
 * Another type, and not only another name of an enum or fewer limits on what a text may be. One
 * value and a list of them are stored in two ways.
 */
export function converts(before: Doc, a: FieldDef, after: Doc, b: FieldDef): boolean {
  if (Boolean(a.array) !== Boolean(b.array)) return true;
  const [old, now] = [enumOf(before, a), enumOf(after, b)];
  if (old) return !now && b.type !== "string";
  if (now || a.type !== b.type) return true;
  return a.type === "decimal" && b.scale < a.scale;
}

const below = (type: string, a: any, b: any) =>
  type === "decimal" ? compareDecimals(String(a), String(b)) < 0 : Number(a) < Number(b);

/** Whether the limits of a field became stricter than they were. */
function stricter(a: FieldDef, b: FieldDef): boolean {
  const [old, now] = [a.constraints ?? {}, b.constraints ?? {}];
  const raised = (key: string, type: string) =>
    now[key] !== undefined && (old[key] === undefined || below(type, old[key], now[key]));
  const lowered = (key: string, type: string) =>
    now[key] !== undefined && (old[key] === undefined || below(type, now[key], old[key]));
  if (raised("min", b.type) || lowered("max", b.type)) return true;
  if (raised("min_len", "int") || lowered("max_len", "int")) return true;
  if (now.pattern !== undefined && now.pattern !== old.pattern) return true;
  if (b.type === "file" && a.type === "file") {
    const takes = (type: string) => b.file.accept.includes("*/*") || b.file.accept.includes(type);
    return b.file.max_bytes < a.file.max_bytes || !a.file.accept.every(takes);
  }
  return false;
}

/** The unique rules of an entity: its fields, and its indexes over one or more of them. */
function uniqueRules(entity: any): Map<string, string[]> {
  const rules: string[][] = Object.entries<any>(entity.fields)
    .filter(([, def]) => def.unique)
    .map(([name]) => [name]);
  for (const index of entity.indexes ?? []) if (index.unique) rules.push(index.fields);
  return new Map(rules.map((fields) => [[...fields].sort().join("+"), fields]));
}

const text = (name: string) => `"${name}"`;
const list = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * Every change between two services that a person or an AI must decide something about. What is
 * not here can be made without a question: it loses nothing, and no value is missing.
 */
export function needs(before: Doc, after: Doc): Need[] {
  const out = new Map<string, Need>();
  const add = (need: Need) => void (out.has(need.id) || out.set(need.id, need));
  if (before.service.id !== after.service.id) {
    add({
      id: `service ${before.service.id}`,
      kind: "service",
      ask: `The id of the service was ${before.service.id}, and is ${after.service.id}. Is it the same service, with the same rows?`,
    });
  }
  for (const entity of Object.keys(before.entities)) {
    if (after.entities[entity]) continue;
    add({
      id: `drop ${entity}`,
      kind: "drop",
      entity,
      ask: `${entity} is removed, with all its rows. Are they needed somewhere else? Copy them here.`,
    });
  }
  for (const [entity, now] of Object.entries<any>(after.entities)) {
    const old = before.entities[entity];
    if (!old) continue;
    const was = fieldsOf(before, entity);
    const is = fieldsOf(after, entity);
    for (const field of Object.keys(was)) {
      if (is[field]) continue;
      add({
        id: `drop ${entity}.${field}`,
        kind: "drop",
        entity,
        field,
        ask: `${entity}.${field} is removed. Are its values needed somewhere else? Copy them here.`,
      });
    }
    for (const [field, b] of Object.entries(is)) {
      const a = was[field];
      const at = { entity, field };
      const set = (value: string, where = "") =>
        `UPDATE ${text(entity)} SET ${text(field)} = ${value}${where}`;
      if (!a) {
        // A default is the author's own answer, unless two rows cannot have the same. A list starts
        // empty.
        if (b.nullable || b.array || (b.default !== undefined && !b.unique)) continue;
        add({
          ...at,
          id: `fill ${entity}.${field}`,
          kind: "fill",
          ask: `${entity}.${field} (${b.type}) must have a value in every row. Which one?`,
          example: set(":value"),
        });
        continue;
      }
      const converted = converts(before, a, after, b);
      if (converted) {
        const shape = (def: FieldDef) =>
          `${def.array ? "a list of " : ""}${def.type === "decimal" ? `decimal(${def.scale})` : def.type}`;
        // The simplest answer: a list of the one value, or the first one of the list.
        const old = text(field);
        const value =
          Boolean(a.array) === Boolean(b.array)
            ? old
            : b.array
              ? `CASE WHEN ${old} IS NULL THEN '[]' ELSE json_array(${old}) END`
              : `json_extract(${old}, '$[0]')`;
        add({
          ...at,
          id: `convert ${entity}.${field}`,
          kind: "convert",
          ask: `${entity}.${field} was ${shape(a)}, and is ${shape(b)}. The old values are in "${field}", and the new ones are written to "_new_${field}". What does each become?`,
          example: `UPDATE ${text(entity)} SET "_new_${field}" = ${value}`,
        });
      }
      // A list is never null: a row that had no value has no values.
      if (a.nullable && !b.nullable && !b.array) {
        add({
          ...at,
          id: `require ${entity}.${field}`,
          kind: "require",
          ask: `${entity}.${field} may no longer be empty. Which value do the rows without one get?`,
          example: `UPDATE ${text(entity)} SET "${converted ? "_new_" : ""}${field}" = :value WHERE ${text(field)} IS NULL`,
        });
      }
      if (converted) continue;
      const [values, left] = [enumOf(before, a), enumOf(after, b)];
      const removed = values && left ? values.filter((value) => !left.includes(value)) : [];
      if (removed.length) {
        add({
          ...at,
          id: `values ${entity}.${field}`,
          kind: "values",
          ask: `${b.type} no longer has ${list(removed)}. What do the rows with ${removed.length > 1 ? "one of them" : "it"} in ${entity}.${field} become?`,
          example: b.array
            ? set(
                `(SELECT json_group_array("value") FROM json_each(${text(field)}) WHERE "value" <> '${removed[0]}')`,
              )
            : set(":value", ` WHERE ${text(field)} = '${removed[0]}'`),
        });
      }
      const target = b.references ?? b.choice_set;
      if (target && (a.references !== b.references || a.choice_set !== b.choice_set)) {
        add({
          ...at,
          id: `refer ${entity}.${field}`,
          kind: "refer",
          ask: `${entity}.${field} now refers to ${b.references ? target : `an option of ${target}`}. Which one does each row refer to?`,
          example: set(":value"),
        });
      }
      if (stricter(a, b) || (a.type === "decimal" && b.scale > a.scale)) {
        add({
          ...at,
          id: `fit ${entity}.${field}`,
          kind: "fit",
          ask: `${entity}.${field} has stricter limits than before. What becomes of the rows that do not fit?`,
          example: set(":value", ' WHERE "id" = :id'),
        });
      }
    }
    const had = uniqueRules(old);
    for (const [key, fields] of uniqueRules(now)) {
      // Rows with an empty field are never the same. A new field that must have a value is asked
      // for once, as a value.
      const empty = fields.some((name) => !was[name] && is[name]?.nullable);
      if (had.has(key) || empty || (fields.length === 1 && !was[fields[0]!])) continue;
      add({
        id: `unique ${entity}.${fields.join("+")}`,
        kind: "unique",
        entity,
        field: fields[0],
        ask: `${entity}.${list(fields)} must now be different in every row. What becomes of the rows that have the same?`,
        example: `UPDATE ${text(entity)} SET ${text(fields[0]!)} = :value WHERE "id" = :id`,
      });
    }
    for (const [rule, condition] of Object.entries<any>(now.invariants ?? {})) {
      const earlier = onlyOwn<any>(old.invariants ?? {})[rule];
      if (earlier && canonicalJson(earlier) === canonicalJson(condition)) continue;
      add({
        id: `hold ${entity}.${rule}`,
        kind: "hold",
        entity,
        ask: `The rule ${rule} of ${entity} is ${earlier ? "another one" : "new"}. What becomes of the rows that break it?`,
      });
    }
  }
  return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * Entities that SQLite cannot have beside each other, or after each other in one change: it does
 * not tell upper and lower case apart in the name of a table.
 */
export function sameTable(there: string[], wanted: string[]): string[] {
  const seen = new Map<string, string>();
  const out = new Set<string>();
  for (const name of [...there, ...wanted]) {
    const other = seen.get(name.toLowerCase()) ?? name;
    seen.set(name.toLowerCase(), other);
    if (other === name) continue;
    out.add(
      `${other} and ${name} are the same name to the database, which does not tell upper and lower case apart. Give ${name} a name that differs in more than that. To get just this name, go by way of another: rename ${other} to something else in one release, and to ${name} in the next.`,
    );
  }
  return [...out];
}

/** What a migration lacks in `decides`, and what it has there that is not a change. */
export function undecided(before: Doc, after: Doc, decides: string[]) {
  const wanted = needs(before, after);
  const ids = new Set(wanted.map((need) => need.id));
  // A value that cannot be turned into the new type may be thrown away, when that is said.
  // So may one that neither service has: a server makes a new field that may be empty without a
  // release, and a database can have it although no release ever did.
  const has = (doc: Doc, name: string) => {
    const [entity, field] = name.split(".") as [string, string?];
    if (!doc.entities[entity]) return false;
    return field === undefined || field in fieldsOf(doc, entity);
  };
  const extra = (id: string) => {
    if (!id.startsWith("drop ")) return false;
    const name = id.slice("drop ".length);
    return ids.has(`convert ${name}`) || (!has(before, name) && !has(after, name));
  };
  return {
    missing: wanted.filter((need) => !decides.includes(need.id)),
    unknown: decides.filter((id) => !ids.has(id) && !extra(id)),
  };
}

// --- The files in migrations/ -------------------------------------------------------------------

/** What a migration does its work with. Values are always sent apart from the SQL: `:name`. */
export interface MigrationDb {
  /** Reads rows, as they are stored. It cannot change anything. */
  all(sql: string, params?: Record<string, unknown>): Record<string, any>[];
  /**
   * Runs one INSERT INTO, UPDATE or DELETE FROM on a table of the service, or on `_vard_options`,
   * and gives the number of rows it changed.
   */
  run(sql: string, params?: Record<string, unknown>): number;
  /** The time of the migration, for `created_at` and `updated_at` of a new row. */
  now: string;
  /** An id for a new row. */
  newId(): string;
}

export interface Migration {
  /** One line for each decision. `npx vard-app migration` and `npm run check` name them. */
  decides: string[];
  /** What the rows become. It must not be async: everything is one transaction. */
  run(db: MigrationDb): void;
}

/** Thrown by `todo`, for what is not decided yet. */
export class Undecided extends Error {}

/** A migration, checked by the editor. */
export const migration = (given: Migration): Migration => given;

/** Stands where something must be decided. A migration that reaches one is not applied. */
export function todo(question: string): never {
  throw new Undecided(question);
}

export interface MigrationFile {
  name: string;
  /** sha256 of the file, with the same answer for the line ends of every system. */
  hash: string;
  /** The service before it. Absent when the .json beside it is missing. */
  before?: Doc;
  /** The service after it, which "vard-app release" writes. */
  after?: Doc;
  /** True when migrations/released.json has it as it is. */
  released: boolean;
}

export interface Released {
  release: number;
  service: Doc;
  migrations: Record<string, { file: string; states: string }>;
}

/** What is in the folder migrations/ of an app. */
export interface Migrations {
  /** The folder of the app. */
  root: string;
  /** The version of vard-app that made the app. */
  made_by: string;
  /** From released.json. 0 when nothing is released. */
  release: number;
  released: Released | null;
  files: MigrationFile[];
  /** What is wrong in the folder, such as a file that is not as it was released. */
  problems: string[];
}

export const NO_MIGRATIONS: Migrations = {
  root: "",
  made_by: "",
  release: 0,
  released: null,
  files: [],
  problems: [],
};

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const fileHash = (source: string) => sha256(source.replaceAll("\r\n", "\n"));
export const statesHash = (states: { before?: Doc; after?: Doc }) =>
  sha256(canonicalJson({ before: states.before, after: states.after }));

/** Reads migrations/ of the app in a folder. The migrations themselves are not loaded. */
export function readMigrations(app: URL | string, madeBy: string): Migrations {
  const root = typeof app === "string" ? app : fileURLToPath(app);
  const dir = join(root, "migrations");
  const none = { ...NO_MIGRATIONS, root, made_by: madeBy };
  if (!existsSync(dir)) return none;
  const read = (name: string) => readFileSync(join(dir, name), "utf8");
  const problems: string[] = [];
  const json = (name: string): any => {
    if (!existsSync(join(dir, name))) return undefined;
    try {
      return JSON.parse(read(name));
    } catch {
      problems.push(`migrations/${name} is not JSON. Take it back from your repository.`);
      return undefined;
    }
  };
  const released: Released | null = json("released.json") ?? null;
  const files = readdirSync(dir)
    .filter((file) => /^\d.*\.ts$/.test(file) && !file.endsWith(".d.ts"))
    .sort()
    .map((file): MigrationFile => {
      const name = file.slice(0, -".ts".length);
      const hash = fileHash(read(file));
      const states = json(`${name}.json`);
      if (!states) problems.push(`migrations/${name}.json is missing. It belongs to ${name}.ts.`);
      const entry = released?.migrations[name];
      const same = entry?.file === hash && entry.states === statesHash(states ?? {});
      if (entry && !same) {
        problems.push(
          `migrations/${name} is not as it was released. A migration that is released is never changed: put it back as it was, and write a new one.`,
        );
      }
      return { name, hash, before: states?.before, after: states?.after, released: same };
    });
  for (const name of Object.keys(released?.migrations ?? {})) {
    if (!files.some((file) => file.name === name)) {
      problems.push(`migrations/${name}.ts was released, and is not there. Put it back.`);
    }
  }
  return { ...none, release: released?.release ?? 0, released, files, problems };
}
