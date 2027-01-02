// Writes gen/meta.ts: what a client needs to know about the service, and nothing else.
//
// The file is bundled into the browser, so it is read by anyone. It therefore holds names and
// types, and never a rule: no visibility, access, invariants, writes, reads, events or ports, no
// `where` of a view and no `when` of an error. It has no field that a view does not return, and no
// enum that nothing in the file is of. It does not say who may use what either: no roles, and no
// clients. An app with an interface has only what the client of that interface is listed for. What
// the one who is signed in may do, the service answers at POST /caller. An interface is built on
// this.
import {
  CHOICE_FIELDS,
  commandInput,
  entityFields,
  entityRelations,
  totalFields,
} from "vard-format";

import { errorStatus } from "../runtime/util.ts";

type Doc = Record<string, any>;

/** The keys of a field that say what a value looks like. Everything else is left out. */
const FIELD_KEYS = [
  "type",
  "nullable",
  "optional",
  "array",
  "default",
  "scale",
  "constraints",
  "choice_set",
  "references",
  "file",
  "description",
] as const;

function field(def: Record<string, any>, extra: Record<string, unknown> = {}) {
  const out: Record<string, unknown> = {};
  for (const key of FIELD_KEYS) if (def[key] !== undefined) out[key] = def[key];
  return { ...out, ...extra };
}

const fields = (defs: Record<string, any> = {}) =>
  Object.fromEntries(Object.entries(defs).map(([name, def]) => [name, field(def)]));

/** The fields and includes that a view, or an include in it, returns. */
function shape(doc: Doc, entity: string, node: any): Record<string, unknown> {
  const defs = entityFields(doc, entity) as Record<string, any>;
  const relations = entityRelations(doc, entity) as Record<string, any>;
  // A field with a rule of its own may be missing from a row. The rule itself stays on the server.
  const guarded = (name: string) =>
    Object.hasOwn(doc.entities[entity].visibility.fields ?? {}, name) ? { guarded: true } : {};
  const totals = Object.entries<any>(totalFields(doc, entity, node)).map(([name, def]) => {
    const { op, field: summed } = node.totals[name];
    return [name, field(def, { total: op, ...(op === "sum" ? guarded(summed) : {}) })];
  });
  const out: Record<string, unknown> = {
    fields: Object.fromEntries([
      ...(node.fields as string[]).map((name) => [name, field(defs[name], guarded(name))]),
      ...totals,
    ]),
  };
  // All rows together are one item, and in an include one object and not a list.
  if (node.totals && node.fields.length === 0) out.single = true;
  const include: Record<string, unknown> = {};
  for (const [name, inner] of Object.entries<any>(node.include ?? {})) {
    const relation = relations[name];
    if (relation.kind === "choice") {
      include[name] = {
        kind: "choice",
        choice_set: relation.choice_set,
        fields: Object.fromEntries(
          (inner.fields as string[]).map((f) => [
            f,
            field((CHOICE_FIELDS as Record<string, any>)[f]),
          ]),
        ),
      };
    } else {
      const included = shape(doc, relation.target, inner);
      include[name] = {
        kind: relation.kind,
        entity: relation.target,
        ...included,
        // With as many rows as this, there may be more that the view did not bring along.
        ...(relation.kind === "many" && !included.single ? { limit: inner.limit ?? 50 } : {}),
      };
    }
  }
  if (Object.keys(include).length) out.include = include;
  return out;
}

const defined = (object: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));

/** The client edition of a document: with a `client`, only what that one is listed for. */
export function clientMeta(doc: Doc, client?: string): Record<string, unknown> {
  const meta = everything(doc, client);
  // An enum can say what is kept secret, also when the field that has it is not here: that there is
  // a mark for suspected fraud. So only those that something above names are written.
  const used = typesIn([meta.views, meta.commands]);
  const types = Object.entries(meta.types as Doc).filter(([name]) => used.has(name));
  return { ...meta, types: Object.fromEntries(types) };
}

/** The type of every field there is in what is written. */
function typesIn(value: unknown, found = new Set<string>()): Set<string> {
  if (!value || typeof value !== "object") return found;
  for (const [key, inner] of Object.entries(value)) {
    if (key === "type" && typeof inner === "string") found.add(inner);
    else typesIn(inner, found);
  }
  return found;
}

function everything(doc: Doc, client?: string): Record<string, unknown> {
  const listed = (all: Record<string, any> = {}) =>
    Object.entries<any>(all).filter(
      ([, def]) => client === undefined || (def.clients ?? []).includes(client),
    );
  const views: Record<string, unknown> = {};
  for (const [name, view] of listed(doc.views)) {
    views[name] = defined({
      description: view.description,
      entity: view.from,
      params: fields(view.params),
      ...shape(doc, view.from, view),
      sort_by: view.sort_by ?? [],
      count: Boolean(view.count),
      default_limit: view.default_limit,
      max_limit: view.max_limit,
    });
  }
  const commands: Record<string, unknown> = {};
  for (const [name, command] of listed(doc.commands)) {
    commands[name] = defined({
      description: command.description,
      input: fields(commandInput(doc, name) as Record<string, any>),
      output: fields(command.output),
      // Only the status. When an error applies is a rule, and may read what the user may not.
      errors: Object.fromEntries(
        Object.entries<any>(command.errors ?? {}).map(([code, e]) => [code, errorStatus(e)]),
      ),
      idempotency: command.idempotency,
      target: command.target
        ? defined({
            entity: command.target.entity,
            by: command.target.by,
            check_version: command.target.check_version,
          })
        : undefined,
    });
  }
  return defined({
    format: doc.format,
    service: doc.service,
    types: Object.fromEntries(
      Object.entries<any>(doc.types ?? {}).map(([name, t]) => [
        name,
        defined({ values: t.values, description: t.description }),
      ]),
    ),
    choice_sets: Object.fromEntries(
      listed(doc.choice_sets).map(([name, set]) => [
        name,
        defined({ description: set.description }),
      ]),
    ),
    views,
    commands,
  });
}

export function metaFile(doc: Doc, header: string, client?: string): string {
  const meta = JSON.stringify(clientMeta(doc, client), null, 2);
  // TypeScript takes what is called `constructor` or `toString` for the function that every object
  // has by that name, and then the type of what is in it is lost. So those names are written out for
  // a service that has one.
  const special = Object.getOwnPropertyNames(Object.prototype).some((name) =>
    meta.includes(`"${name}":`),
  );
  const named = (type: string) => `${special ? "Named<" : "Record<string, "}${type}>`;
  const types = special
    ? `/** By name. Every object has functions such as \`constructor\`, and something here is called as one of them. */
type Named<T> = Record<string, T> & { [K in keyof Object]?: T | Function };

`
    : "";
  return `${header}${types}/** What a value looks like. \`guarded\`: the field may be missing from a row. */
export interface MetaField {
  type: string;
  nullable?: boolean;
  optional?: boolean;
  array?: boolean;
  default?: unknown;
  scale?: number;
  constraints?: {
    min_len?: number;
    max_len?: number;
    min?: number | string;
    max?: number | string;
    max_items?: number;
    pattern?: string;
  };
  choice_set?: string;
  references?: string;
  file?: { accept: string[]; max_bytes: number };
  description?: string;
  guarded?: boolean;
  /** The field is a total of the rows behind it, and not a field of the entity. */
  total?: "count" | "sum";
}

export interface MetaInclude {
  kind: "one" | "many" | "choice";
  entity?: string;
  choice_set?: string;
  fields: ${named("MetaField")};
  include?: ${named("MetaInclude")};
  /** The totals of all its rows together: one object, which is always there, and not a list. */
  single?: boolean;
  /** The most rows a relation to many brings along. With as many as this, there may be more. */
  limit?: number;
}

export interface MetaView {
  description?: string;
  /** The entity of the rows. Files are fetched from /files/{entity}/{id}/{field}. */
  entity: string;
  params: ${named("MetaField")};
  fields: ${named("MetaField")};
  include?: ${named("MetaInclude")};
  /** The view gives the totals of all its rows together: always one item. */
  single?: boolean;
  sort_by: string[];
  count: boolean;
  default_limit?: number;
  max_limit?: number;
}

export interface MetaCommand {
  description?: string;
  input: ${named("MetaField")};
  output: ${named("MetaField")};
  /** The command's own error codes, and their HTTP status. */
  errors: Record<string, number>;
  idempotency?: string;
  target?: { entity: string; by: string; check_version?: boolean };
}

export interface ServiceMeta {
  format: string;
  service: {
    id: string;
    name: string;
    version: string;
    description?: string;
    time_zone?: string;
  };
  types: ${named("{ values: string[]; description?: string }")};
  choice_sets: ${named("{ description?: string }")};
  views: ${named("MetaView")};
  commands: ${named("MetaCommand")};
}

/**
 * The client edition of vard.json: names and types of views and commands. It is safe to send to a
 * browser. It does not say who may read or change what: ask the service, with \`client.caller()\`. It
 * has no field that no view returns.
 */
export const serviceMeta: ServiceMeta = ${meta};
`;
}
