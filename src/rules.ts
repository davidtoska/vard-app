// What rows a caller needs to be let through a rule: for the first draft of a test.
//
// It reads the rules of a command, and of the row it is about, and answers with a role for the
// caller and values for fields. It is a reader for drafts and nothing else: what it does not
// understand is counted, and never guessed. Who gets through is decided in runtime/.
import { commandInput, entityFields, entityRelations } from "vard-format";
import { dates } from "../runtime/dates.ts";
import { own } from "../runtime/util.ts";

type Doc = Record<string, any>;
type Field = Record<string, any>;

/**
 * What a field must be: the id of the caller, the id of someone else, a fixed value, the row it
 * points to, only a value, or no value at all.
 */
export type Setting =
  | { is: "caller" | "other" | "row" | "given" | "left out" }
  | { is: "value"; value: string | number | boolean };

/** The clock of a draft, for a rule that asks for the day or the time. */
export const NOW = "2026-01-01T12:00:00.000Z";
export const TODAY = NOW.slice(0, 10);

export interface Needed {
  role: string;
  /** By `<Entity>.<field>`, or `input.<name>`. A draft has one row of each entity. */
  settings: Record<string, Setting>;
  /** Entities with a row that must be there, beside those that the row of the command points to. */
  also: string[];
  /** Conditions that could not be read, so that the caller may be refused all the same. */
  unread: number;
}

/** One side of an order: a value that is known, or a field with the value it has at first. */
interface Side {
  at?: { entity: string; name: string; def: Field };
  value: string | number;
}
/** What must come before, or be less than, what. */
interface Order {
  low: Side;
  high: Side;
  strict: boolean;
}
type Answer = Omit<Needed, "role"> & { orders: Order[] };
/** The row that each name in a condition is, by entity. `null` is one the draft cannot make. */
type Scope = Record<string, string | null>;

const LEFT_OUT: Setting = { is: "left out" };
const NOTHING: Answer = { settings: {}, orders: [], also: [], unread: 0 };
const UNREAD: Answer = { ...NOTHING, unread: 1 };
// A rule with many ways through needs only some of them to be looked at.
const ENOUGH = 64;

/** Both at once, or `null` when they want different things of a field. */
function both(a: Answer, b: Answer): Answer | null {
  const settings = { ...a.settings };
  for (const [field, setting] of Object.entries(b.settings)) {
    const there = settings[field];
    if (!there) settings[field] = setting;
    else if (JSON.stringify(there) !== JSON.stringify(setting)) {
      // "given" is any value, so the other one is a value too.
      const other = there.is === "given" ? setting : setting.is === "given" ? there : null;
      if (!other || other.is === "left out") return null;
      settings[field] = other;
    }
  }
  return {
    settings,
    orders: [...a.orders, ...b.orders],
    also: [...new Set([...a.also, ...b.also])],
    unread: a.unread + b.unread,
  };
}

/** An invariant, asked of where each field of the row comes from. */
const from = (rule: unknown, place: (field: string) => string): any =>
  JSON.parse(JSON.stringify(rule), (key, value) => {
    const name = key === "var" ? /^row\.(\w+)$/.exec(value)?.[1] : undefined;
    return name === undefined ? value : `${place(name)}.${name}`;
  });

const all = (lists: Answer[][]): Answer[] =>
  lists.reduce<Answer[]>(
    (so, list) =>
      so
        .flatMap((a) => list.flatMap((b) => both(a, b) ?? []))
        .sort((a, b) => a.unread - b.unread)
        .slice(0, ENOUGH),
    [NOTHING],
  );

/** What comes so many days later, or is so much more. */
function later(value: string | number, by: number): string | number {
  if (typeof value === "number") return value + by;
  return dates.addDays(value.slice(0, 10), by) + value.slice(10);
}

/**
 * Gives the fields that are compared a value each, so that every order holds: the later one is
 * moved until it does, or the earlier one when the later one cannot be. `null` when none fit.
 */
function inOrder({ orders, ...answer }: Answer): Omit<Needed, "role"> | null {
  const settings = { ...answer.settings };
  const values = new Map<string, string | number>();
  const id = (at: NonNullable<Side["at"]>) => `${at.entity}.${at.name}`;
  const fixed = ({ at }: Side) => !at || settings[id(at)]?.is === "value";
  const given = ({ at, value }: Side) => {
    const set = at && settings[id(at)];
    if (set?.is === "value") return set.value as string | number;
    return (at && values.get(id(at))) ?? value;
  };
  const holds = ({ low, high, strict }: Order) =>
    strict ? given(low) < given(high) : given(low) <= given(high);
  // Each round moves a field past at least one other, unless they wait for each other in a ring.
  for (let round = 0; round <= 2 * orders.length; round++) {
    for (const order of orders.filter((one) => !holds(one))) {
      const { low, high, strict } = order;
      if (!fixed(high)) values.set(id(high.at!), later(given(low), strict ? 1 : 0));
      else if (!fixed(low)) values.set(id(low.at!), later(given(high), strict ? -1 : 0));
    }
  }
  if (!orders.every(holds)) return null;
  for (const side of orders.flatMap(({ low, high }) => [low, high])) {
    if (!side.at || fixed(side)) continue;
    const value = given(side);
    const { min, max } = side.at.def.constraints ?? {};
    if (typeof value === "number" && (value < (min ?? value) || value > (max ?? value)))
      return null;
    settings[id(side.at)] = { is: "value", value };
  }
  return { ...answer, settings };
}

/** The first of the ways where every order can hold. */
function first(ways: Answer[]): Omit<Needed, "role"> | null {
  for (const way of ways) {
    const found = inOrder(way);
    if (found) return found;
  }
  return null;
}

class Reader {
  doc: Doc;
  input: Record<string, Field>;
  /** Not there when the application itself runs the command. */
  role: string | undefined;
  kind: string | undefined;
  constructor(doc: Doc, command: string, role?: string, kind?: string) {
    this.doc = doc;
    this.input = commandInput(doc, command) as Record<string, Field>;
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
      if (c.arg.var?.startsWith("actor.")) return yes(!this.kind);
      const at = this.field(c.arg, scope);
      if (!at) return [UNREAD];
      // The one who made a row is filled in by the draft.
      if (at.name === "created_by_id") return want ? [UNREAD] : [NOTHING];
      // An input that must be sent, and may be null, is given a value by the draft.
      const left = at.entity === "input" ? at.def.optional : at.def.nullable;
      if (want) return left && at.def.default === undefined ? [this.set(at, LEFT_OUT)] : [];
      const sure = at.def.default !== undefined || !(at.def.nullable || at.def.optional);
      return [sure ? NOTHING : this.set(at, { is: "given" })];
    }
    if (c.op === "neq") return this.ways({ ...c, op: "eq" }, !want, scope);
    if (c.op === "eq" || c.op === "in") return this.equal(c, want, scope);
    if (["lt", "lte", "gt", "gte"].includes(c.op)) return this.order(c, want, scope);
    return [UNREAD];
  }

  /** Before or after, less or more: for days, times and whole numbers. */
  order(c: any, want: boolean, scope: Scope): Answer[] {
    const [left, right] = [this.side(c.left, scope), this.side(c.right, scope)];
    if (!left || !right || !(left.at || right.at)) return [UNREAD];
    // Not less is the same as more or equal, and so on.
    const less = c.op === "lt" || c.op === "lte";
    const [low, high] = less === want ? [left, right] : [right, left];
    const strict = (c.op === "lt" || c.op === "gt") === want;
    const has = [left, right].flatMap(({ at }) =>
      at && (at.def.nullable || at.def.optional) ? [[this.set(at, { is: "given" })]] : [],
    );
    return all([[{ ...NOTHING, orders: [{ low, high, strict }] }], ...has]);
  }

  /** One side of an order: a value that is known, or a field with the value it has at first. */
  side(side: any, scope: Scope): Side | null {
    if (side.var === "request.now") return { value: NOW };
    if (side.var === "request.today") return { value: dates.addDays(TODAY, side.days ?? 0) };
    if (["string", "number"].includes(typeof side.lit)) return { value: side.lit };
    const at = this.field(side, scope);
    if (!at || at.def.array || typeof at.def.default === "object") return null;
    // When a row was made is set by the app, and not by the draft.
    if (at.entity !== "input" && !this.doc.entities[at.entity]?.fields[at.name]) return null;
    const { min = 1, max = min } = at.def.constraints ?? {};
    const first: Record<string, string | number> = {
      date: TODAY,
      timestamp: NOW,
      int: Math.min(min, max),
    };
    const value = at.def.default ?? first[at.def.type];
    return first[at.def.type] === undefined ? null : { at, value };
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
      if (!this.kind) return [UNREAD];
      return [this.set(at, { is: want ? "caller" : "other" })];
    }
    const { def } = at;
    // A default that is the day or the time of the request is not known here.
    if (values[0] === undefined || def.array || typeof def.default === "object") return [UNREAD];
    if (want) {
      return values.map((value) => this.set(at, { is: "value", value }));
    }
    // Any other value will do. An empty field is neither equal nor different, and refuses.
    if (def.default !== undefined && !values.includes(def.default)) {
      return [this.set(at, { is: "value", value: def.default })];
    }
    const choices =
      def.type === "bool" ? [false, true] : (this.doc.types?.[def.type]?.values ?? []);
    const value = choices.find((one: any) => !values.includes(one));
    if (value !== undefined) return [this.set(at, { is: "value", value })];
    return choices.length ? [] : [this.set(at, { is: "given" })];
  }

  /** A rule about a related row: the way there, and what the row at the end must be. */
  related(c: any, want: boolean, scope: Scope): Answer[] {
    let entity = own(scope, c.root);
    const passed = new Set(Object.values(scope));
    let way: Answer = NOTHING;
    let many = false;
    for (const hop of (c.relation as string).split(".")) {
      const relation = entity ? own<any>(entityRelations(this.doc, entity), hop) : undefined;
      // A draft has one row of each entity, and its User is the caller.
      if (!relation?.target || relation.target === "User" || passed.has(relation.target)) {
        return [UNREAD];
      }
      passed.add(relation.target);
      const [from, to] =
        relation.kind === "many" ? [relation.target, entity] : [entity, relation.target];
      const points: Answer = {
        settings: { [`${from}.${relation.foreign_key}`]: { is: "row" } },
        orders: [],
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
    const entity = own(scope, root!);
    if (!entity || !name) return null;
    const fields = entity === "input" ? this.input : entityFields(this.doc, entity);
    const def = own(fields as Record<string, Field>, name);
    return def ? { entity, name, def } : null;
  }

  set(at: { entity: string; name: string }, setting: Setting): Answer {
    return { ...NOTHING, settings: { [`${at.entity}.${at.name}`]: setting } };
  }

  /**
   * The ways past the errors with a condition, which are all false, for a row that keeps the
   * invariants of its entity, and an input that keeps them in what the command stores. An invariant
   * that is not read is left to the one who writes the test.
   */
  past(command: Doc, scope: Scope): Answer[] {
    const whens = Object.values<any>(command.errors ?? {}).filter((error) => error.when);
    const invariants = (entity: string) =>
      Object.values<any>(this.doc.entities[entity].invariants ?? {});
    const rules = scope.target
      ? invariants(scope.target).map((rule) => from(rule, () => "target"))
      : [];
    for (const [entity, w] of Object.entries<any>(command.writes ?? {})) {
      const sent = (fields: string[], name: string) =>
        fields.includes(name) && own(this.input, name) !== undefined;
      for (const rule of invariants(entity)) {
        // A new row has nothing but what is sent: what is not, is not known here.
        if (w.create) {
          rules.push(from(rule, (name) => (sent(w.create, name) ? "input" : "unknown")));
        }
        // One that is changed keeps the rest.
        if (w.update && scope.target === entity) {
          rules.push(from(rule, (name) => (sent(w.update, name) ? "input" : "target")));
        }
      }
    }
    const kept = rules
      .map((rule) => {
        const ways = this.ways(rule, true, scope);
        // An empty field breaks no invariant, so it is left empty when nothing else fills it.
        const empty = [...JSON.stringify(rule).matchAll(/"((?:target|input)\.\w+)"/g)].some(
          ([, name]) => {
            const at = this.field({ var: name }, scope);
            return at && (at.entity === "input" ? at.def.optional : at.def.nullable);
          },
        );
        return empty ? [NOTHING, ...ways] : ways;
      })
      .filter((ways) => ways.some((way) => way.unread === 0));
    return all([...whens.map((error) => this.ways(error.when, false, scope)), ...kept]);
  }

  /** The ways through a policy: some permit is true, and every forbid is false. */
  through(policy: any, scope: Scope): Answer[] {
    const permits = ((policy?.permit ?? []) as any[]).flatMap((c) => this.ways(c, true, scope));
    const forbids = ((policy?.forbid ?? []) as any[]).map((c) => this.ways(c, false, scope));
    return all([permits, ...forbids]);
  }
}

/**
 * The role, the rows and the input with which a caller through this client may run the command, and
 * see the row it is about, and no error with a condition stops it. `roles` are tried in their
 * order, and the first that needs no guess is used. `null`: no role gets through, as far as can be
 * read.
 */
export function neededFor(doc: Doc, name: string, client: string, roles: string[]): Needed | null {
  const command = doc.commands[name];
  const target = command.target;
  let best: Needed | null = null;
  for (const role of roles) {
    const reader = new Reader(doc, name, role, doc.clients[client].actor_kind);
    const scope = { target: target?.entity ?? null, input: "input" };
    const run = reader.through(command.access, scope);
    const go = reader.past(command, scope);
    const see =
      target && !target.allow_hidden
        ? reader.through(doc.entities[target.entity].visibility.row, { row: target.entity })
        : [NOTHING];
    // Conditions that want different things of a field leave the rules of access as they are read.
    const found = first([...all([run, see, go]), ...all([run, see, [UNREAD]])]);
    if (found && (!best || found.unread < best.unread)) best = { role, ...found };
  }
  return best;
}

/** What a command that the application runs itself needs: nobody is asked for access. */
export function neededBySystem(doc: Doc, name: string): Omit<Needed, "role"> {
  const command = doc.commands[name];
  const scope = { target: command.target?.entity ?? null, input: "input" };
  const { orders: _, ...unread } = UNREAD;
  return first(new Reader(doc, name).past(command, scope)) ?? unread;
}
