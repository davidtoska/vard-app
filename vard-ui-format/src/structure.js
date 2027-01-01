// Checks a document against the JSON Schema. Supports exactly the keywords the schema uses, so
// the validator needs nothing but vard-format, and can say what to write instead.
import schema from "../schema/vard-ui-1.schema.json" with { type: "json" };

const DEFS = schema.$defs;
const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

export const FORMAT = "vard-ui/1";
export const ICONS = Object.freeze([...DEFS.Icon.enum]);
export const COMPONENT_TYPES = Object.freeze(
  DEFS.Component.oneOf.map((option) => option.properties.type.const),
);

/** Adds one key to a JSON Pointer (RFC 6901). */
export const pointer = (path, key) =>
  `${path}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** ` Did you mean "..."?` when one of the options is close to `name`, otherwise "". */
export function didYouMean(name, options) {
  let best = null;
  let bestDistance = Math.max(1, Math.floor(name.length / 3)) + 1;
  for (const option of options) {
    const d = distance(name.toLowerCase(), option.toLowerCase());
    if (d < bestDistance) {
      best = option;
      bestDistance = d;
    }
  }
  return best ? ` Did you mean "${best}"?` : "";
}

const VALUE_KEYS = Object.fromEntries(DEFS.Value.oneOf.map((option) => [option.required[0], true]));

const NAMES = {
  Name: "snake_case with at most 60 characters, such as task_list",
  Path: "a field, or a relation, a dot and a field, such as assignee.name",
  Language: "a language tag such as en or nb-NO",
};

function check(node, value, path, out) {
  const report = (message) => out.push({ code: "SCHEMA", path, message });
  if (node.$ref) {
    const name = node.$ref.slice("#/$defs/".length);
    if (
      NAMES[name] &&
      typeof value === "string" &&
      !new RegExp(DEFS[name].pattern, "u").test(value)
    ) {
      return report(`"${value}" is not a valid name here. Use ${NAMES[name]}.`);
    }
    if (name === "Value" && typeOf(value) === "object") {
      const sources = Object.keys(VALUE_KEYS);
      if (Object.keys(value).filter((key) => sources.includes(key)).length !== 1) {
        return report(`A value comes from exactly one of: ${sources.join(", ")}.`);
      }
    }
    return check(DEFS[name], value, path, out);
  }
  if (node.oneOf) {
    // A component says what it is with "type", so the errors are about that kind only.
    const kinds = node.oneOf.filter((option) => option.properties?.type?.const !== undefined);
    if (kinds.length === node.oneOf.length) {
      if (typeOf(value) !== "object") return report(`Must be object, not ${typeOf(value)}.`);
      const match = kinds.find((option) => option.properties.type.const === value.type);
      if (match) return check(match, value, path, out);
      const types = kinds.map((option) => option.properties.type.const);
      const hint = typeof value.type === "string" ? didYouMean(value.type, types) : "";
      return report(`"type" must be one of: ${types.join(", ")}.${hint}`);
    }
    // Otherwise the closest alternative is reported: the one with the fewest errors.
    // Of alternatives with different types, only those with the type of the value are tried, and
    // a value of none of the types is told which ones there are.
    const kindOf = (option) =>
      option.$ref ? DEFS[option.$ref.slice("#/$defs/".length)].type : option.type;
    const same = node.oneOf.filter((option) => kindOf(option) === typeOf(value));
    const wanted = node.oneOf.map(kindOf);
    if (same.length === 0 && wanted.every(Boolean)) {
      return report(`Must be ${[...new Set(wanted)].join(" or ")}, not ${typeOf(value)}.`);
    }
    const results = (same.length ? same : node.oneOf).map((option) => {
      const errors = [];
      check(option, value, path, errors);
      return errors;
    });
    if (results.some((errors) => errors.length === 0)) return;
    out.push(...results.reduce((best, errors) => (errors.length < best.length ? errors : best)));
    return;
  }
  if (node.const !== undefined && value !== node.const) {
    return report(`Must be ${JSON.stringify(node.const)}.`);
  }
  if (node.enum && !node.enum.includes(value)) {
    const hint = typeof value === "string" ? didYouMean(value, node.enum) : "";
    return report(`Must be one of: ${node.enum.join(", ")}.${hint}`);
  }
  if (node.type && typeOf(value) !== node.type) {
    return report(`Must be ${node.type}, not ${typeOf(value)}.`);
  }
  if (typeof value === "string") {
    if (node.minLength !== undefined && value.length < node.minLength) report("Must not be empty.");
    if (node.maxLength !== undefined && [...value].length > node.maxLength) {
      report(`Must have at most ${node.maxLength} characters.`);
    }
  } else if (Array.isArray(value)) {
    if (node.minItems && value.length < node.minItems) report("Must not be empty.");
    if (node.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) {
      report("Must not contain the same value twice.");
    }
    if (node.items)
      for (const [i, v] of value.entries()) check(node.items, v, pointer(path, i), out);
  } else if (typeOf(value) === "object") {
    const props = node.properties ?? {};
    const keys = Object.keys(value);
    if (node.minProperties && keys.length < node.minProperties) report("Must not be empty.");
    for (const key of node.required ?? []) {
      if (!Object.hasOwn(value, key)) report(`"${key}" is missing.`);
    }
    for (const key of keys) {
      const at = pointer(path, key);
      if (Object.hasOwn(props, key)) check(props[key], value[key], at, out);
      else if (node.additionalProperties === false) {
        out.push({
          code: "UNKNOWN_KEY",
          path: at,
          message: `"${key}" is not part of the format here. Use: ${Object.keys(props).join(", ")}.${didYouMean(key, Object.keys(props))}`,
        });
      } else {
        if (node.propertyNames) check(node.propertyNames, key, at, out);
        if (node.additionalProperties) check(node.additionalProperties, value[key], at, out);
      }
    }
  }
}

/** The mistakes in the structure of a document. An empty list means the rules can run. */
export function checkStructure(doc) {
  if (typeOf(doc) !== "object") {
    return [{ code: "SCHEMA", path: "", message: "The document must be a JSON object." }];
  }
  if (doc.format !== undefined && doc.format !== FORMAT) {
    return [
      {
        code: "UNSUPPORTED_FORMAT",
        path: "/format",
        message: `Expected "${FORMAT}", got ${JSON.stringify(doc.format)}.`,
      },
    ];
  }
  const out = [];
  check(schema, doc, "", out);
  return out;
}
