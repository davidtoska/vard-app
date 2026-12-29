// Sample rows for apps without a seedDemoData(): enough to see access rules at work.
import { type EntityDef, type FieldDef, SRV_OPTION_ENTITY, type SrvSpec } from "@srv/format";
import { type DbAdapter, generateUuidV7, quoteIdent } from "@srv/sql";

const ROWS_PER_ENTITY = 4;
const COLORS = ["#2563eb", "#16a34a", "#dc2626"];

function parentsFirst(spec: SrvSpec): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (name: string) => {
    if (seen.has(name) || !spec.entities[name]) return;
    seen.add(name);
    const fields = Object.values(spec.entities[name].fields);
    for (const f of [...fields.filter((x) => !x.nullable), ...fields.filter((x) => x.nullable)]) {
      if (f.references) visit(f.references.entity);
    }
    out.push(name);
  };
  for (const name of ["User", ...Object.keys(spec.entities)]) visit(name);
  return out;
}

function sampleText(entity: string, name: string, def: FieldDef, n: number): string {
  const { min_len = 0, max_len = 200, pattern } = def.constraints ?? {};
  const word = /name|title|label/.test(name) ? entity : name.replaceAll("_", " ");
  const candidates = [`${word} ${n}`, `${entity.toLowerCase()}-${n}`, `${entity}-${n}`]
    .concat([`${entity.slice(0, 3).toUpperCase()}-${100 + n}`, `${100000000 + n}`, `ABC${n}`])
    .map((s) => s.padEnd(min_len, "x").slice(0, max_len));
  return candidates.find((s) => !pattern || new RegExp(pattern).test(s)) ?? candidates[0]!;
}

function sampleValue(
  spec: SrvSpec,
  entity: string,
  name: string,
  def: FieldDef,
  n: number,
  ids: Map<string, string[]>,
): unknown {
  if (def.primary) return generateUuidV7();
  if (def.generated === "now") return new Date(Date.UTC(2026, 0, 1 + n)).toISOString();
  if (def.optimistic_lock) return 1;
  if (def.references) {
    const key = def.choice_set ?? def.references.entity;
    const refs = ids.get(def.choice_set ? `${SRV_OPTION_ENTITY}:${key}` : key) ?? [];
    return refs[n % refs.length] ?? null;
  }
  const values = spec.types?.[def.type]?.values;
  if (values) return values[n % values.length];
  if (def.default !== undefined && def.type !== "bool") return def.default;
  const { min = 0, max = Number.MAX_SAFE_INTEGER } = def.constraints ?? {};
  switch (def.type) {
    case "bool":
      return n % 2;
    case "int":
      return Math.min(max, min + (n + 1) * 10);
    case "float":
      return Math.min(max, min + (n + 1) * 1.5);
    case "timestamp":
      // Later fields get later times, so start/end rules hold.
      return new Date(
        Date.UTC(2026, 0, 1 + n) + Object.keys(spec.entities[entity]!.fields).indexOf(name) * 36e5,
      ).toISOString();
    case "uuid":
      return generateUuidV7();
    case "email":
      return `${name}-${n}@example.test`;
    case "json":
      return "{}";
    default:
      return sampleText(entity, name, def, n + 1);
  }
}

async function insert(db: DbAdapter, table: string, row: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(row);
  await db.execute(
    `INSERT INTO ${quoteIdent(table)} (${cols.map(quoteIdent).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    Object.values(row),
  );
}

export async function seedSampleData(db: DbAdapter, spec: SrvSpec): Promise<void> {
  const ids = new Map<string, string[]>();
  const now = new Date().toISOString();

  for (const set of Object.keys(spec.choice_sets ?? {})) {
    const optionIds: string[] = [];
    for (const [i, color] of COLORS.entries()) {
      const id = generateUuidV7();
      await insert(db, "_srv_options", {
        id,
        set_key: set,
        key: `option_${i + 1}`,
        label: `${set.replaceAll("_", " ")} ${i + 1}`,
        color,
        sort_order: i,
        active: 1,
        created_at: now,
        updated_at: now,
      });
      optionIds.push(id);
    }
    ids.set(`${SRV_OPTION_ENTITY}:${set}`, optionIds);
  }

  // Two users with the default role, so "my own" and "someone else's" differ.
  const roles = [spec.auth.default_role, ...spec.auth.roles];
  for (const name of parentsFirst(spec)) {
    const ent: EntityDef = spec.entities[name]!;
    const rowIds: string[] = [];
    ids.set(name, rowIds);
    for (let n = 0; n < (name === "User" ? roles.length : ROWS_PER_ENTITY); n++) {
      // An invariant such as "from and to differ" can reject a row. Then the columns get
      // values further apart, and the last try leaves out everything optional.
      for (let shift = 0; shift < 4; shift++) {
        const row: Record<string, unknown> = {};
        for (const [i, [f, def]] of Object.entries(ent.fields).entries()) {
          row[f] =
            shift === 3 && def.nullable
              ? null
              : sampleValue(spec, name, f, def, def.primary ? n : n + shift * i, ids);
        }
        if (name === "User") {
          const role = roles[n]!;
          const nth = roles.slice(0, n + 1).filter((r) => r === role).length;
          Object.assign(row, { role, name: `${role} ${nth}`, email: `${role}${nth}@example.test` });
        }
        try {
          await insert(db, ent.table, row);
          rowIds.push(String(row.id));
          break;
        } catch {
          // Try the next shift. Fewer sample rows is fine.
        }
      }
    }
  }
}
