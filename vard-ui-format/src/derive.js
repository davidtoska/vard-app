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
    // A relation to many rows is a list of its own, and not a field of the row.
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
