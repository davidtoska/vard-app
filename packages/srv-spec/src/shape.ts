/** Runtime checks for the authoring surface: a spec may be plain JavaScript, where tsc says nothing. */

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[b.length]!;
}

export function suggest(name: string, candidates: Iterable<string>): string {
  let best: string | undefined;
  let bestDist = Math.max(1, Math.ceil(name.length / 3)) + 1;
  for (const c of candidates) {
    const d = distance(name.toLowerCase(), c.toLowerCase());
    if (d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  return best === undefined ? "" : ` Did you mean "${best}"?`;
}

export interface Shape {
  required: readonly string[];
  optional: readonly string[];
}

/** Throws on a missing required key or an unknown key, naming the definition it belongs to. */
export function assertShape(what: string, value: unknown, shape: Shape): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${what} must be an object.`);
  }
  const obj = value as Record<string, unknown>;
  for (const key of shape.required) {
    if (obj[key] === undefined) throw new Error(`${what} is missing required key "${key}".`);
  }
  const known = [...shape.required, ...shape.optional];
  for (const key of Object.keys(obj)) {
    if (!known.includes(key)) {
      throw new Error(`${what} has unknown key "${key}".${suggest(key, known)}`);
    }
  }
}

/**
 * Returns a deep copy holding only what JSON can hold, so the in-memory spec is exactly the document
 * written to srv.json. JSON.stringify would silently turn NaN into null and drop functions.
 */
export function toJsonValue(value: unknown, path = "$"): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${path}: ${value} cannot be written as JSON.`);
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) return value.map((v, i) => toJsonValue(v, `${path}[${i}]`));
  const proto = typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  if (typeof value === "object" && (proto === Object.prototype || proto === null)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = toJsonValue(v, `${path}.${k}`);
    }
    return out;
  }
  const kind = typeof value === "object" ? value.constructor.name : typeof value;
  throw new Error(`${path}: a value of type ${kind} cannot be written as JSON.`);
}
