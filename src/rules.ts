// What rows a caller needs to be let through a rule: for the first draft of a test.
//
// It reads the rules of a command, and of the row it is about, and answers with a role for the
// caller and values for fields. It is a reader for drafts and nothing else: what it does not
// understand is counted, and never guessed. Who gets through is decided in runtime/.
import { entityFields, entityRelations } from "vard-format";

type Doc = Record<string, any>;
type Field = Record<string, any>;

/**
 * What a field must be: the id of the caller, the id of someone else, a fixed value, the row it
 * points to, or only a value.
 */
export type Setting =
  { is: "caller" | "other" | "row" | "given" } | { is: "value"; value: string | number | boolean };

export interface Needed {
  role: string;
  /** By `<Entity>.<field>`. A draft has one row of each entity. */
  settings: Record<string, Setting>;
  /** Entities with a row that must be there, beside those that the row of the command points to. */
  also: string[];
  /** Conditions that could not be read, so that the caller may be refused all the same. */
  unread: number;
}

type Answer = Omit<Needed, "role">;
/** The row that each name in a condition is, by entity. `null` is one the draft cannot make. */
type Scope = Record<string, string | null>;

const NOTHING: Answer = { settings: {}, also: [], unread: 0 };
const UNREAD: Answer = { ...NOTHING, unread: 1 };
// A rule with many ways through needs only some of them to be looked at.
const ENOUGH = 64;

/** Both at once, or `null` when they want different things of a field. */
function both(a: Answer, b: Answer): Answer | null {
  const settings = { ...a.settings };
  for (const [field, setting] of Object.entries(b.settings)) {
    const there = settings[field];
    // "given" is any value, so the other one is a value too.
    if (!there || there.is === "given") settings[field] = setting;
    else if (setting.is !== "given" && JSON.stringify(there) !== JSON.stringify(setting)) {
      return null;
    }
  }
  return {
    settings,
    also: [...new Set([...a.also, ...b.also])],
    unread: a.unread + b.unread,
  };
}

const all = (lists: Answer[][]): Answer[] =>
  lists.reduce<Answer[]>(
    (so, list) =>
      so
        .flatMap((a) => list.flatMap((b) => both(a, b) ?? []))
        .sort((a, b) => a.unread - b.unread)
        .slice(0, ENOUGH),
    [NOTHING],
  );

class Reader {
  doc: Doc;
  role: string;
  kind: string;
  constructor(doc: Doc, role: string, kind: string) {
    this.doc = doc;
    this.role = role;
    this.kind = kind;
  }

  /** The ways that the condition is `want`. No way at all: it cannot be for this caller. */
  ways(c: any, want: boolean, scope: Scope): Answer[] {
    const yes = (holds: boolean) => (holds === want ? [NOTHING] : []);
    if (typeof c.lit === "boolean") return yes(c.lit);
    if (c.op === "not") return this.ways(c.arg, !want, scope);
    if (c.op === "and" || c.op === "or") {
      const parts = (c.args as any[]).map((arg) => this.ways(arg, want, scope));
      return (c.op === "and") === want ? all(parts) : parts.flat();
    }
    if (c.op === "exists") return this.related(c, want, scope);
    if (c.op === "is_null") {
      if (c.arg.var?.startsWith("actor.")) return yes(false);
      const at = this.field(c.arg, scope);
      if (!at) return [UNREAD];
      const empty = Boolean(at.def.nullable) && at.def.default === undefined;
      // The one who made a row is filled in by the draft.
      if (at.name === "created_by_id") return want ? [UNREAD] : [NOTHING];
      if (empty !== want) return want ? [] : [this.set(at, { is: "given" })];
      return [NOTHING];
    }
    if (c.op === "neq") return this.ways({ ...c, op: "eq" }, !want, scope);
    if (c.op === "eq" || c.op === "in") return this.equal(c, want, scope);
    return [UNREAD];
  }

  equal(c: any, want: boolean, scope: Scope): Answer[] {
    // A variable can be on either side of "is equal to".
    const [left, right] =
      c.op === "eq" && (c.left.lit !== undefined || c.left.var?.startsWith("actor."))
        ? [c.right, c.left]
        : [c.left, c.right];
    const known = (side: any) =>
      side.var === "actor.role" ? this.role : side.var === "actor.kind" ? this.kind : side.lit;
    const values = [known(right)].flat();
    if (known(left) !== undefined && values[0] !== undefined) {
      return values.includes(known(left)) === want ? [NOTHING] : [];
    }
    const at = this.field(left, scope);
    if (!at) return [UNREAD];
    if (right.var === "actor.id" && c.op === "eq") {
      return [this.set(at, { is: want ? "caller" : "other" })];
    }
    const { def } = at;
    // A default that is the day or the time of the request is not known here.
    if (values[0] === undefined || def.array || typeof def.default === "object") return [UNREAD];
    if (want) {
      return values.map((value) =>
        def.default === value && !def.nullable ? NOTHING : this.set(at, { is: "value", value }),
      );
    }
    // Any other value will do. An empty field is neither equal nor different, and refuses.
    if (def.default !== undefined && !values.includes(def.default)) return [NOTHING];
    const choices =
      def.type === "bool" ? [false, true] : (this.doc.types?.[def.type]?.values ?? []);
    const value = choices.find((one: any) => !values.includes(one));
    if (value !== undefined) return [this.set(at, { is: "value", value })];
    return choices.length ? [] : [this.set(at, { is: "given" })];
  }

  /** A rule about a related row: the way there, and what the row at the end must be. */
  related(c: any, want: boolean, scope: Scope): Answer[] {
    let entity = scope[c.root];
    const passed = new Set(Object.values(scope));
    let way: Answer = NOTHING;
    let many = false;
    for (const hop of (c.relation as string).split(".")) {
      const relation = entity ? (entityRelations(this.doc, entity) as Doc)[hop] : undefined;
      // A draft has one row of each entity, and its User is the caller.
      if (!relation?.target || relation.target === "User" || passed.has(relation.target)) {
        return [UNREAD];
      }
      passed.add(relation.target);
      const [from, to] =
        relation.kind === "many" ? [relation.target, entity] : [entity, relation.target];
      const points: Answer = {
        settings: { [`${from}.${relation.foreign_key}`]: { is: "row" } },
        also: relation.kind === "many" ? [from] : [],
        unread: 0,
      };
      if (!to) return [UNREAD];
      many ||= relation.kind === "many";
      way = both(way, points) ?? way;
      entity = relation.target as string;
    }
    // Nothing is stored that the draft does not store, so a row among many is not there.
    if (!want && many) return [NOTHING];
    const inside = this.ways(c.where, want, { ...scope, [c.alias]: entity! });
    return all([[way], inside]);
  }

  field(side: any, scope: Scope) {
    const [root, name] = String(side?.var ?? "").split(".");
    const entity = scope[root!];
    if (!entity || !name) return null;
    const def = (entityFields(this.doc, entity) as Record<string, Field>)[name];
    return def ? { entity, name, def } : null;
  }

  set(at: { entity: string; name: string }, setting: Setting): Answer {
    return { ...NOTHING, settings: { [`${at.entity}.${at.name}`]: setting } };
  }

  /** The ways through a policy: some permit is true, and every forbid is false. */
  through(policy: any, scope: Scope): Answer[] {
    const permits = ((policy?.permit ?? []) as any[]).flatMap((c) => this.ways(c, true, scope));
    const forbids = ((policy?.forbid ?? []) as any[]).map((c) => this.ways(c, false, scope));
    return all([permits, ...forbids]);
  }
}

/**
 * The role and the rows with which a caller through this client may run the command, and see the
 * row it is about. `roles` are tried in their order, and the first that needs no guess is used.
 * `null`: no role gets through, as far as can be read.
 */
export function neededFor(doc: Doc, name: string, client: string, roles: string[]): Needed | null {
  const command = doc.commands[name];
  const target = command.target;
  let best: Needed | null = null;
  for (const role of roles) {
    const reader = new Reader(doc, role, doc.clients[client].actor_kind);
    const run = reader.through(command.access, { target: target?.entity ?? null });
    const see =
      target && !target.allow_hidden
        ? reader.through(doc.entities[target.entity].visibility.row, { row: target.entity })
        : [NOTHING];
    const [found] = all([run, see]);
    if (found && (!best || found.unread < best.unread)) best = { role, ...found };
  }
  return best;
}
