// Writes gen/types.ts: the document as TypeScript types, for handlers, tests and clients.
import {
  CHOICE_FIELDS,
  commandInput,
  entityFields,
  entityRelations,
  RESERVED_ERROR_CODES,
  totalFields,
} from "vard-format";

type Doc = Record<string, any>;
type Field = Record<string, any>;
type Place = "row" | "write" | "input" | "view";

export const pascal = (name: string) =>
  name
    .split(/[._]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

const SCALARS: Record<string, string> = {
  uuid: "string",
  string: "string",
  email: "string",
  date: "string",
  timestamp: "string",
  decimal: "string",
  int: "number",
  float: "number",
  bool: "boolean",
  json: "Json",
};
const FILES: Record<Place, string> = {
  row: "FileInfo",
  write: "string",
  input: "string",
  view: "FileDescription",
};

function tsType(field: Field, place: Place): string {
  let type = field.type === "file" ? FILES[place] : (SCALARS[field.type] ?? field.type);
  if (field.array) type += "[]";
  if (field.nullable) type += " | null";
  return type;
}

const union = (values: string[]) =>
  values.length ? values.map((v) => JSON.stringify(v)).join(" | ") : "never";
const key = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));
const doc_ = (text: string | undefined, indent = "") =>
  text ? `${indent}/** ${text.replaceAll("*/", "* /")} */\n` : "";

function object(lines: string[], indent: string): string {
  if (lines.length === 0) return "{}";
  return `{\n${lines.map((l) => `${indent}  ${l}`).join("\n")}\n${indent}}`;
}

/**
 * Every object has a function called `constructor`, which TypeScript finds where a field of that
 * name is left out, and so does the code that reads it. So it is a part of the type there, or an
 * object without the field would not fit.
 */
const orInherited = (name: string) => (name === "constructor" ? " | Function" : "");

/** The fields of an object as lines. `optional` says which keys may be left out. */
function fieldLines(fields: Record<string, Field>, place: Place, optional: (f: Field) => boolean) {
  return Object.entries(fields).map(([name, field]) => {
    const may = optional(field);
    // What is written to a row is often only some of its fields.
    const inherited = may || place === "write" ? orInherited(name) : "";
    return `${key(name)}${may ? "?" : ""}: ${tsType(field, place)}${inherited};`;
  });
}

/** The type of one row in a view. A field with a policy of its own may be missing. */
function itemType(doc: Doc, entity: string, node: any, indent: string): string {
  const fields = entityFields(doc, entity) as Record<string, Field>;
  const relations = entityRelations(doc, entity) as Record<string, any>;
  const guarded = (field: string) =>
    Object.hasOwn(doc.entities[entity].visibility.fields ?? {}, field);
  const lines = (node.fields as string[]).map(
    (name) =>
      `${key(name)}${guarded(name) ? "?" : ""}: ${tsType(fields[name]!, "view")}${guarded(name) ? orInherited(name) : ""};`,
  );
  // A sum is left out when the field is not shown on every row behind it.
  const totals = totalFields(doc, entity, node) as Record<string, Field>;
  for (const [name, def] of Object.entries(totals)) {
    const { op, field } = node.totals[name];
    const may = op === "sum" && guarded(field);
    const inherited = may ? orInherited(name) : "";
    lines.push(`${key(name)}${may ? "?" : ""}: ${tsType(def, "view")}${inherited};`);
  }
  for (const [name, include] of Object.entries<any>(node.include ?? {})) {
    const relation = relations[name];
    if (relation.kind === "many") {
      // Totals of all the rows together are one object, which is always there.
      const list = include.totals && include.fields.length === 0 ? "" : "[]";
      const type = itemType(doc, relation.target, include, `${indent}  `);
      lines.push(`${key(name)}: ${type}${list};`);
      continue;
    }
    const inner =
      relation.kind === "choice"
        ? object(
            (include.fields as string[]).map(
              (f) => `${f}: ${tsType((CHOICE_FIELDS as Record<string, Field>)[f]!, "view")};`,
            ),
            `${indent}  `,
          )
        : itemType(doc, relation.target, include, `${indent}  `);
    const may = guarded(relation.foreign_key);
    const inherited = may ? orInherited(name) : "";
    lines.push(`${key(name)}${may ? "?" : ""}: ${inner} | null${inherited};`);
  }
  return object(lines, indent);
}

/** Types whose values have an order. Those of an enum are names, and a bool is one of two. */
const ORDERED = ["int", "float", "decimal", "date", "timestamp", "string", "email", "uuid"];

const hasFile = (fields: Record<string, Field> | undefined) =>
  Object.values(fields ?? {}).some((field) => field.type === "file");

/** What a handler can ask of each field in a find, as the type of the field allows. */
function matchLines(fields: Record<string, Field>): string[] {
  return Object.entries(fields).map(([name, field]) => {
    const value = tsType({ ...field, nullable: false, array: false }, "row");
    if (field.array) return `${key(name)}?: HasItem<${value}>${orInherited(name)};`;
    const given = field.type === "file" ? `${value} | string` : value;
    const compares =
      field.type === "file" || field.type === "json"
        ? "HasValue"
        : `${ORDERED.includes(field.type) ? "Compare" : "Among"}<${value}>`;
    return `${key(name)}?: ${given}${field.nullable ? " | null" : ""} | ${compares}${orInherited(name)};`;
  });
}

/** A list that is left out is empty. */
const required = (field: Field) => !field.nullable && field.default === undefined && !field.array;

/** The fields of an entity that can be added up. */
const numbers = (doc: Doc, entity: string) =>
  union(
    Object.entries<Field>(entityFields(doc, entity) as Record<string, Field>)
      .filter(([, f]) => ["int", "float", "decimal"].includes(f.type) && !f.array)
      .map(([name]) => name),
  );

/**
 * The codes of chapter 4 of the standard, and two of this runtime: a body that is too large, and a
 * server whose database was changed by a newer version of the app, so that it must start again.
 */
const STANDARD_ERRORS = [
  ...new Set([...(RESERVED_ERROR_CODES as string[]), "PayloadTooLarge", "DatabaseChanged"]),
];

export interface TypesResult {
  /** Names the file declares twice, which the document must change. */
  taken: string[];
  text: string;
  warnings: string[];
}

export function emitTypes(doc: Doc): TypesResult {
  const warnings: string[] = [];
  const out: string[] = [
    "// Generated by vard-app from vard.json. Do not edit: change the spec and generate again.",
    "",
    "export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };",
    "",
    "/** A stored file, as a handler sees it. To store a file, write its `id`. */",
    "export interface FileInfo {\n  id: string;\n  filename: string;\n  content_type: string;\n  size: number;\n}",
    "/** A file in a view. Its content is fetched from /files/{Entity}/{id}/{field}. */",
    'export type FileDescription = Omit<FileInfo, "id">;',
    `/** A stored file with its content. A text is \`new TextDecoder().decode(file.content)\`. */
export interface FileContent extends FileInfo {
  content: Uint8Array;
}
/** A file to store. A text is stored in UTF-8. */
export interface NewFile {
  /** What it is called when it is downloaded: \`invoice-12.pdf\`. */
  filename: string;
  /** The type without parameters: \`text/csv\`. */
  content_type: string;
  content: Uint8Array | string;
}
export interface ReadsFiles {
  /** The content of a file: what a row has in a file field, or the id of a file in the input. */
  read(file: FileInfo | string): FileContent;
}
export interface MakesFiles {
  /**
   * Stores a file, and gives its id. Write the id to a file field: what the field accepts, and how
   * large it may be, is checked then. It is stored with the changes of the command, or not at all.
   */
  create(file: NewFile): string;
}`,
    "",
    `export type Role = ${union(doc.roles)};`,
    `export type ClientName = ${union(Object.keys(doc.clients))};`,
    "/** The clients a caller signs in through. The others are for callers without credentials. */",
    `export type SignedInClient = ${union(
      Object.entries<any>(doc.clients)
        .filter(([, c]) => c.auth !== "none")
        .map(([name]) => name),
    )};`,
    `export type ActorKind = ${union([...new Set(Object.values<any>(doc.clients).map((c) => c.actor_kind))])};`,
    "/** The application itself, in a command that lists no client. It is no User, and has no role. */",
    'export interface SystemActor {\n  id: null;\n  role: null;\n  kind: "system";\n}',
    "export interface Actor {\n  /** The id of the caller's User row, or null for an anonymous caller. */\n  id: string | null;\n  role: Role | null;\n  kind: ActorKind;\n}",
    "/** The caller of a command that no client without sign-in can reach. */",
    "export interface SignedInActor extends Actor {\n  id: string;\n  role: Role;\n}",
    "",
  ];

  for (const [name, def] of Object.entries<any>(doc.types ?? {})) {
    out.push(`${doc_(def.description)}export type ${name} = ${union(def.values)};`);
  }
  out.push(
    "",
    "// --- Rows -------------------------------------------------------------------",
    "",
  );

  for (const [entity, def] of Object.entries<any>(doc.entities)) {
    const fields = entityFields(doc, entity) as Record<string, Field>;
    out.push(
      `${doc_(def.description)}export interface ${entity}Row ${object(
        fieldLines(fields, "row", () => false),
        "",
      )}`,
      `/** What a handler can write to ${entity}. */`,
      `export interface ${entity}Write ${object(
        fieldLines(def.fields, "write", () => false),
        "",
      )}`,
      `/** What a find, a count or a sum can ask of ${entity}. */`,
      `export interface ${entity}Match ${object(matchLines(fields), "")}`,
      `/** A new ${entity}: the fields it must have, and the ones that get a default or null. */`,
      `export interface ${entity}Values ${object(
        fieldLines(def.fields, "write", (f) => !required(f)),
        "",
      )}`,
    );
  }
  const rowMap = (suffix: string) =>
    object(
      Object.keys(doc.entities).map((e) => `${e}: ${e}${suffix};`),
      "",
    );
  out.push(
    `export interface Rows ${rowMap("Row")}`,
    `export interface Writes ${rowMap("Write")}`,
    `export interface Values ${rowMap("Values")}`,
    "/** The fields that the runtime sets. A test may give them to `t.seed`. */",
    'export type SystemField = "id" | "created_at" | "updated_at" | "version" | "created_by_id";',
    "",
    "// --- Views ------------------------------------------------------------------",
    "",
  );

  const views: string[] = [];
  for (const [name, view] of Object.entries<any>(doc.views)) {
    const type = pascal(name);
    out.push(
      `${doc_(view.description)}export type ${type}Item = ${itemType(doc, view.from, view, "")};`,
      `export interface ${type}Params ${object(
        fieldLines(
          view.params ?? {},
          "input",
          (f) => Boolean(f.optional) || f.default !== undefined,
        ),
        "",
      )}`,
    );
    const needsParams = Object.values<Field>(view.params ?? {}).some(
      (f) => !f.optional && f.default === undefined,
    );
    views.push(
      `${JSON.stringify(name)}: { params: ${type}Params; needs_params: ${needsParams}; item: ${type}Item; sort: ${union(view.sort_by ?? [])}; count: ${Boolean(view.count)} };`,
    );
  }
  out.push(
    `export interface Views ${object(views, "")}`,
    `/** What a client sends to a view. \`params\` must be there when the view has one that is needed. */
export type ViewRequest<V extends keyof Views> = (Views[V]["needs_params"] extends true
  ? { params: Views[V]["params"] }
  : { params?: Views[V]["params"] }) & {
  /** Each field needs its \`dir\`. Only the fields the view offers can be used. */
  sort_by?: { field: Views[V]["sort"]; dir: "asc" | "desc" }[];
  limit?: number;
  cursor?: string;
  /** Asks for \`page_info.total\`: the number of rows on all pages. */
  count?: Views[V]["count"] extends true ? boolean : false;
};
/** The request of a view may be left out only when the view needs no param. */
export type ViewArgs<V extends keyof Views> = Views[V]["needs_params"] extends true
  ? [request: ViewRequest<V>]
  : [request?: ViewRequest<V>];
/** The answer of a view: the rows are in \`items\`. */
export interface ViewPage<V extends keyof Views> {
  items: Views[V]["item"][];
  page_info: { has_more: boolean; next_cursor: string | null; total?: number };
}`,
    "",
    "// --- Events and ports -------------------------------------------------------",
    "",
  );

  const events = Object.entries<any>(doc.events ?? {}).map(
    ([name, event]) =>
      `${name}: ${object(
        fieldLines(event.payload, "input", (f) => Boolean(f.optional)),
        "  ",
      )};`,
  );
  out.push(`export interface Events ${object(events, "")}`);
  const ports = Object.entries<any>(doc.ports ?? {}).map(([name, port]) => {
    const methods = Object.entries<any>(port.methods).map(([method, m]) => {
      const input = object(
        fieldLines(m.input, "input", (f) => Boolean(f.optional)),
        "    ",
      );
      const output = object(
        fieldLines(m.output, "input", (f) => Boolean(f.optional)),
        "    ",
      );
      const files = hasFile(m.input) ? ", files: ReadsFiles" : "";
      return `${method}(input: ${input}${files}): ${output} | Promise<${output}>;`;
    });
    return `${name}: ${object(methods, "  ")};`;
  });
  out.push(
    "/** The outside services that commands call. They are given to startServer in src/main.ts. A file in an input is an id, and `files.read` gives its content. */",
    `export interface Ports ${object(ports, "")}`,
    `/** The ports as they are called: with the input only. */
export type PortCalls = {
  [P in keyof Ports]: {
    [M in keyof Ports[P]]: Ports[P][M] extends (input: infer I, ...files: never[]) => infer O
      ? (input: I) => O
      : never;
  };
};`,
    "",
    "// --- Commands ---------------------------------------------------------------",
    "",
    `/** Is one of some values, or is not. */
export interface Among<T> {
  /** Is one of these. */
  in?: T[];
  /**
   * Is not this value, or not one of these. A row without a value is not any of them either.
   * \`null\`: has a value.
   */
  not?: T | T[] | null;
  /** The older name of \`not\` with one value. */
  ne?: T | null;
}
/**
 * Compares a field with a value, in a find, a count or a sum. Several are true together:
 * \`{ gte: from, lt: to }\` is a range. A row without a value is in no range.
 */
export interface Compare<T> extends Among<T> {
  gt?: T;
  gte?: T;
  lt?: T;
  lte?: T;
}
/** \`{ not: null }\`: has a value, whatever it is. */
export interface HasValue {
  not: null;
}
/** \`{ has: value }\`: the list has this value. */
export interface HasItem<T> {
  has: T;
}
/** A value means "is equal to", and \`null\` "has no value". */
export type Match<R> = { [K in keyof R]?: R[K] | Compare<NonNullable<R[K]>> };
export interface Reads<R, Numbers extends keyof R = never, M = Match<R>> {
  get(id: string): R | null;
  /**
   * The rows that match every given field: all of them, unless \`limit\` is given. They come in
   * the order of \`sort_by\` and then by id, and rows without a value come last. For the highest
   * number: sort descending with limit 1. A date or a time is compared as the time it is,
   * whatever zone it is written in. What overlaps a period starts before its end, and ends after
   * its start: \`find({ starts_at: { lt: end }, ends_at: { gt: start } })\`.
   */
  find(
    match?: M,
    options?: { limit?: number; sort_by?: { field: keyof R & string; dir?: "asc" | "desc" }[] },
  ): R[];
  /** How many rows match. */
  count(match?: M): number;
  /** The total of a number field over the rows that match. Decimals are added exactly. */
  sum<F extends Numbers>(field: F, match?: M): NonNullable<R[F]>;
}
/** The options of a choice set, for reading. */
export interface OptionReads {
  /** The option with this key, also when it is archived. A key never changes, and a label can. */
  byKey(key: string): ChoiceOption | null;
  get(id: string): ChoiceOption | null;
}
interface Creates<R, W, Required extends keyof W, Optional extends keyof W> {
  /** Fields that are left out get their default, otherwise null. */
  create(values: Pick<W, Required> & Partial<Pick<W, Optional>>): R;
}
interface Updates<R, W, Fields extends keyof W> {
  /** A field that is left out, or is \`undefined\`, stays as it is. \`null\` empties it. */
  update(id: string, patch: Partial<Pick<W, Fields>>): R;
}
interface Deletes {
  /** Rows that refer to this one follow their on_delete. */
  delete(id: string): void;
}`,
    "",
  );

  const commands: string[] = [];
  const handlers: string[] = [];
  for (const [name, command] of Object.entries<any>(doc.commands)) {
    const type = pascal(name);
    const input = commandInput(doc, name) as Record<string, Field>;
    const writes: Record<string, any> = command.writes ?? {};
    const errors = Object.keys(command.errors ?? {});
    const emits: string[] = command.emits ?? [];
    const usesPorts: string[] = command.uses_ports ?? [];
    const outputLines = fieldLines(command.output ?? {}, "input", (f) => Boolean(f.optional));

    const tx: string[] = [];
    for (const entity of Object.keys(doc.entities)) {
      const declared = writes[entity];
      const reads =
        declared || (command.reads ?? []).includes(entity) || command.target?.entity === entity;
      if (!reads) continue;
      const parts = [`Reads<${entity}Row, ${numbers(doc, entity)}, ${entity}Match>`];
      if (declared?.create) {
        const fields = doc.entities[entity].fields as Record<string, Field>;
        const listed: string[] = declared.create;
        const must = listed.filter((f) => required(fields[f]!));
        const may = listed.filter((f) => !required(fields[f]!));
        parts.push(`Creates<${entity}Row, ${entity}Write, ${union(must)}, ${union(may)}>`);
      }
      if (declared?.update) {
        parts.push(`Updates<${entity}Row, ${entity}Write, ${union(declared.update)}>`);
      }
      if (declared?.delete) parts.push("Deletes");
      tx.push(`${entity}: ${parts.join(" & ")};`);
    }

    const system = (command.clients as string[]).length === 0;
    const anonymous = (command.clients as string[]).some((c) => doc.clients[c]?.auth === "none");
    const context = [
      system ? "actor: SystemActor;" : anonymous ? "actor: Actor;" : "actor: SignedInActor;",
      system ? 'client: "system";' : "client: ClientName;",
      "/** The time of the request. Use this, and not the clock. */",
      "now: string;",
      ...(doc.service.time_zone
        ? [
            `/** The day of the request in ${doc.service.time_zone}. \`dates.addDays\` gives the day some days later. */`,
            "today: string;",
            `/** The day a moment is on in ${doc.service.time_zone}: what a date is compared with. */`,
            "dayOf(moment: string): string;",
          ]
        : []),
      `input: ${type}Input;`,
      command.target
        ? `/** The ${command.target.entity} that ${command.target.by} points to. Access is already checked. */\n  target: ${command.target.entity}Row;`
        : "target: null;",
      "/** The stored rows, without policies. Only what the command declares is here. */",
      `tx: ${object(tx, "  ")};`,
    ];
    const sets = Object.keys(doc.choice_sets ?? {});
    if (sets.length) {
      context.push(
        "/** The options of each choice set. */",
        `options: ${object(
          sets.map((set) => `${key(set)}: OptionReads;`),
          "  ",
        )};`,
      );
    }
    // ctx.files is there when the command reaches a file, and can do what the command can.
    const readsFile =
      hasFile(command.input) ||
      Object.keys(doc.entities).some(
        (e) => tx.some((line) => line.startsWith(`${e}:`)) && hasFile(doc.entities[e].fields),
      );
    const makesFile = Object.entries<any>(writes).some(([e, w]) =>
      Object.entries<Field>(doc.entities[e].fields).some(
        ([f, def]) => def.type === "file" && (w.create?.includes(f) || w.update?.includes(f)),
      ),
    );
    if (readsFile) {
      context.push(
        "/** The content of the files in the input, and of those on the rows the command may read. */",
        `files: ReadsFiles${makesFile ? " & MakesFiles" : ""};`,
      );
    }
    if (emits.length) {
      context.push(
        "/** Stored with the changes, and delivered after them. */",
        `emit<E extends ${union(emits)}>(event: E, payload: Events[E]): void;`,
      );
    }
    if (errors.length) {
      context.push(
        "/**",
        "   * Stops the command: it throws, and nothing is stored. `detail` is the text the user reads.",
        "   * Write `return ctx.fail(...)`, so that TypeScript knows that the code after it is not reached.",
        "   */",
        `fail(code: ${union(errors)}, detail?: string): never;`,
      );
    }
    if (usesPorts.length) {
      context.push(
        `ports: ${object(
          usesPorts.map((p) => `${p}: PortCalls[${JSON.stringify(p)}];`),
          "  ",
        )};`,
      );
    }

    out.push(
      `${doc_(command.description)}export interface ${type}Input ${object(
        // The runtime sees to it that one that was not sent is `undefined`, whatever its name.
        fieldLines(input, "input", (f) => Boolean(f.optional) && f.default === undefined).map(
          (line) => line.replace(" | Function;", ";"),
        ),
        "",
      )}`,
      `/** What a client sends to ${name}. */`,
      `export interface ${type}Body ${object(
        fieldLines(input, "input", (f) => Boolean(f.optional) || f.default !== undefined),
        "",
      )}`,
      `export interface ${type}Output ${object(outputLines, "")}`,
      `export interface ${type}Context ${object(context, "")}`,
      `export type ${type}Handler = (\n  ctx: ${type}Context,\n) => ${type}Output | Promise<${type}Output>${outputLines.length ? "" : " | void | Promise<void>"};`,
      "",
    );
    commands.push(
      `${JSON.stringify(name)}: { body: ${type}Body; output: ${type}Output; errors: ${union(errors)} };`,
    );
    handlers.push(`${JSON.stringify(name)}: ${type}Handler;`);
  }
  out.push(
    `export interface Commands ${object(commands, "")}`,
    `/** The commands that list no client. No request can run one: the application does, with \`vard.run\` and \`vard.schedule\`. */
export type SystemCommand = ${union(
      Object.entries<any>(doc.commands)
        .filter(([, c]) => c.clients.length === 0)
        .map(([name]) => name),
    )};
/** A command that the application runs by itself, every so many minutes or each day at a time. */
export type Job = {
  [C in SystemCommand]: {
    command: C;
    /** What the job is called in the database and the log. Needed when a command has two jobs. */
    name?: string;
  } & ({} extends Commands[C]["body"]
    ? { input?: Commands[C]["body"] }
    : { input: Commands[C]["body"] });
}[SystemCommand] &
  (
    | {
        /** From 1 to 1440, counted from each midnight in UTC: 15 is at :00, :15, :30 and :45. */
        everyMinutes: number;
        at?: never;
      }
    | {
        /** The time of day, as "06:00", in the time zone. */
        at: string;
        timeZone: string;
        everyMinutes?: never;
      }
  );`,
    `/** The answer of a command: its output is in \`data\`. */
export interface CommandResult<C extends keyof Commands> {
  data: Commands[C]["output"];
  /** The views whose result may have changed. */
  invalidates: (keyof Views)[];
}`,
    `/** One thing that \`POST /caller\` is asked: whether the command could be run with what is known. */
export type CallerCheck = {
  [C in keyof Commands]: { command: C; input?: Partial<Commands[C]["body"]> };
}[keyof Commands];
/**
 * What the caller can use. \`checks\` has an answer for each that was asked, in order. \`true\` is no
 * promise, and a command is checked in full when it is run.
 */
export interface CallerAnswer {
  actor: { id: string | null };
  /** The time of the service. */
  now: string;
  views: (keyof Views)[];
  commands: (keyof Commands)[];
  /** The choice sets whose options the caller can change. */
  choice_sets: ChoiceSetName[];
  checks: boolean[];
}
/** What is wrong with one field of a request. */
export interface FieldProblem {
  field: string;
  message: string;
  /** The rule that was broken, such as \`max_len\`. They are listed in node_modules/vard-format/spec/4-http.md. */
  rule: string;
  /** The limit, when the rule has one. */
  limit?: number | string;
  /** Which value of a list it is, from 1. */
  item?: number;
}`,
    "/** One handler per command. See src/handlers. */",
    `export interface Handlers ${object(handlers, "")}`,
    `export type ChoiceSetName = ${union(Object.keys(doc.choice_sets ?? {}))};`,
    `export interface ChoiceOption {\n  id: string;\n  key: string;\n  label: string;\n  color: string | null;\n  sort_order: number;\n  active: boolean;\n}`,
    `export interface ChoiceOptionCreate {\n  key: string;\n  label: string;\n  color?: string | null;\n  sort_order?: number;\n}`,
    `export interface ChoiceOptionUpdate {\n  id: string;\n  label?: string;\n  color?: string | null;\n  sort_order?: number;\n  active?: boolean;\n}`,
    `export interface UploadedFile {\n  file: string;\n  filename: string;\n  content_type: string;\n  size: number;\n}`,
    `export interface FileInputs ${object(
      Object.entries<any>(doc.commands).flatMap(([name, cmd]) => {
        const inputs = Object.entries<any>(cmd.input ?? {})
          .filter(([, def]) => def.type === "file")
          .map(([field]) => field);
        return inputs.length ? [`${JSON.stringify(name)}: ${union(inputs)};`] : [];
      }),
      "",
    )}`,
    `export interface FileFields ${object(
      Object.entries<any>(doc.entities).flatMap(([name, entity]) => {
        const fields = Object.entries<any>(entity.fields ?? {})
          .filter(([, def]) => def.type === "file")
          .map(([field]) => field);
        return fields.length ? [`${JSON.stringify(name)}: ${union(fields)};`] : [];
      }),
      "",
    )}`,
    "/** The stored rows of every entity, without policies, for reading. */",
    `export interface StoredRows ${object(
      Object.keys(doc.entities).map((e) => `${e}: Reads<${e}Row, ${numbers(doc, e)}, ${e}Match>;`),
      "",
    )}`,
    `/** The stored rows as the application itself uses them, outside a command: see \`system\` in gen/app.ts. */
export type SystemRows = {
  [E in keyof Rows]: StoredRows[E] & {
    /** Fields that are left out get their default, otherwise null. */
    create(values: Values[E]): Rows[E];
    /** A field that is left out, or is \`undefined\`, stays as it is. \`null\` empties it. */
    update(id: string, patch: Partial<Writes[E]>): Rows[E];
    /** Rows that refer to this one follow their on_delete. */
    delete(id: string): void;
  };
};`,
    "/**",
    " * Every code an answer can have when a request is refused: those of the standard, and the errors",
    " * that the commands of this service declare. What each means is in",
    " * node_modules/vard-format/spec/4-http.md.",
    " */",
    `export type ErrorCode =\n  | ${[...STANDARD_ERRORS, ...new Set(Object.values<any>(doc.commands).flatMap((c) => Object.keys(c.errors ?? {})))].map((c) => JSON.stringify(c)).join("\n  | ")};`,
    "export type ViewName = keyof Views;",
    "export type CommandName = keyof Commands;",
    "export type EntityName = keyof Rows;",
    "",
  );
  return { text: out.join("\n"), warnings, taken: namesTaken(doc, out.join("\n")) };
}

/** Types of TypeScript itself that the file uses: an enum of the same name would be used instead. */
const BUILT_IN = ["NonNullable", "Omit", "Partial", "Pick", "Promise"];

/**
 * The names that the file would declare twice, or use for two things. A valid document can give
 * them: an enum called Role beside the roles of the service, or a view and a command that become
 * the same name.
 */
function namesTaken(doc: Doc, text: string): string[] {
  const seen = new Set<string>();
  const taken = new Set(Object.keys(doc.types ?? {}).filter((name) => BUILT_IN.includes(name)));
  for (const [, name] of text.matchAll(/^(?:export )?(?:type|interface) (\w+)/gm)) {
    if (seen.has(name!)) taken.add(name!);
    seen.add(name!);
  }
  return [...taken];
}
