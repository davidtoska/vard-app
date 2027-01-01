// What follows from a vard/1 document, and that a screen needs to know. These functions expect a
// service document that the validator of vard/1 has accepted.
import { CHOICE_FIELDS, entityFields, entityRelations } from "vard-format";

/** The types a param of a screen can have, besides the enums of the service. */
export const PARAM_TYPES = Object.freeze([
  "uuid",
  "string",
  "int",
  "bool",
  "date",
  "timestamp",
  "email",
]);

function rowFields(service, entity, node, prefix, nullable, out) {
  const fields = entityFields(service, entity);
  const relations = entityRelations(service, entity);
  for (const name of node.fields) {
    out[prefix + name] = nullable ? { ...fields[name], nullable: true } : fields[name];
  }
  for (const [name, inner] of Object.entries(node.include ?? {})) {
    const relation = relations[name];
    // The rows of a relation to many are not fields of the row. See viewRelations.
    if (relation.kind === "many") continue;
    const absent = nullable || fields[relation.foreign_key].nullable === true;
    if (relation.kind === "choice") {
      for (const field of inner.fields) {
        const def = CHOICE_FIELDS[field];
        out[`${prefix}${name}.${field}`] = absent ? { ...def, nullable: true } : def;
      }
    } else rowFields(service, relation.target, inner, `${prefix}${name}.`, absent, out);
  }
  return out;
}

/**
 * The fields of one row of a view, by path: `title`, and `assignee.name` for a row that an
 * include brings along. A field behind a reference that may be `null` is itself nullable.
 */
export function viewFields(service, view) {
  const def = service.views[view];
  return rowFields(service, def.from, def, "", false, {});
}

/**
 * The includes of a view that are relations to many rows of the row itself, by name: the entity
 * of the rows, the include, and the fields of one of the rows by path.
 */
export function relatedRows(service, view) {
  const def = service.views[view];
  const relations = entityRelations(service, def.from);
  const out = {};
  for (const [name, node] of Object.entries(def.include ?? {})) {
    const relation = relations[name];
    if (relation.kind !== "many") continue;
    const fields = rowFields(service, relation.target, node, "", false, {});
    out[name] = { entity: relation.target, node, fields };
  }
  return out;
}

/**
 * For each include of a view that is a relation to many rows of the row itself, by name: the
 * fields of one of its rows, by path, in the form of `viewFields`.
 */
export function viewRelations(service, view) {
  return Object.fromEntries(
    Object.entries(relatedRows(service, view)).map(([name, rows]) => [name, rows.fields]),
  );
}

/**
 * The first part of `path` that is a relation to many rows, such as `comments` of
 * `comments.body`, or null when the path does not go through one. `node` is a view or an
 * include, and `entity` the entity of its rows.
 */
export function relationToMany(service, entity, node, path) {
  const parts = path.split(".");
  for (const [i, name] of parts.entries()) {
    const relations = entityRelations(service, entity);
    if (!Object.hasOwn(node.include ?? {}, name) || !Object.hasOwn(relations, name)) return null;
    const relation = relations[name];
    if (relation.kind === "many") return parts.slice(0, i + 1).join(".");
    if (relation.kind === "choice") return null;
    entity = relation.target;
    node = node.include[name];
  }
  return null;
}

/** The label of a field, input or param that has none: `due_on` gives "Due on". */
export function readableName(name) {
  const words = name.replaceAll(/[._]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The text in one language: that language, then the first of `languages`. */
export function textIn(text, language, languages) {
  if (typeof text === "string") return text;
  return text[language] ?? text[languages[0]];
}
