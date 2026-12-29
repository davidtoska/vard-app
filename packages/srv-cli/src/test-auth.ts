import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  type EntityDef,
  type ExprIR,
  type FieldDef,
  type PolicyBlock,
  SRV_OPTION_ENTITY,
  type SrvSpec,
} from "@srv/format";
import {
  compilePolicy,
  createSqliteAdapter,
  type DbAdapter,
  evaluatePolicyInMemory,
  executeViewQuery,
  generateDDL,
  ParamCollector,
  policyHasExists,
  quoteIdent,
  type RuntimeActor,
} from "@srv/sql";
import type { CliResult } from "./commands.js";
import { loadValidSpec, readSpecJson } from "./spec-file.js";

export interface TestAuthOptions {
  snapshotPath?: string;
  updateSnapshot?: boolean;
  json?: boolean;
}

export type ViewMatrixEntry =
  | "DENIED:ClientNotAllowed"
  | "DENIED:Forbidden"
  | {
      allowed: true;
      rows: number;
      visible_fields: string[];
      omitted_fields: string[];
    };

export type CommandMatrixEntry =
  | "DENIED:ClientNotAllowed"
  | "DENIED:Forbidden"
  | "ALLOWED:own_target"
  | "ALLOWED:any_target"
  | "ALLOWED";

export interface AuthTestInvariant {
  kind:
    | "client-isolation"
    | "unauthenticated-deny"
    | "side-channel-oracle"
    | "null-vs-omission"
    | "bola-cross-owner";
  target: string;
  ok: boolean;
  detail: string;
}

export interface AuthMatrixSnapshot {
  format: "srv/1-auth-matrix";
  service: string;
  matrix: Record<
    string,
    {
      views: Record<string, ViewMatrixEntry>;
      commands: Record<string, CommandMatrixEntry>;
    }
  >;
}

export interface AuthTestReport {
  valid: boolean;
  invariants: AuthTestInvariant[];
  matrix: AuthMatrixSnapshot;
  snapshotStatus?: "updated" | "matched" | "missing" | "mismatch";
  snapshotDiffs?: string[];
}

const SECRET_INT = 999900;
const NORMAL_INT = 50000;
const SECRET_FLOAT = 9999.5;
const NORMAL_FLOAT = 42.5;

function topoSortEntities(spec: SrvSpec): string[] {
  const names = Object.keys(spec.entities).sort();
  const ordered = names.includes("User")
    ? ["User", ...names.filter((n) => n !== "User")]
    : [...names];

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const result: string[] = [];

  const visit = (name: string) => {
    if (visited.has(name) || visiting.has(name)) return;
    visiting.add(name);
    const ent = spec.entities[name];
    if (ent) {
      const fields = Object.values(ent.fields);
      // Visit non-nullable FKs first, then nullable FKs
      for (const nullablePass of [false, true]) {
        for (const f of fields) {
          if (Boolean(f.nullable) !== nullablePass) continue;
          const ref = f.references?.entity;
          if (ref && ref !== SRV_OPTION_ENTITY && ref !== name && ref in spec.entities) {
            visit(ref);
          }
        }
      }
    }
    visiting.delete(name);
    visited.add(name);
    result.push(name);
  };

  for (const n of ordered) visit(n);
  return result;
}

function collectForbidEnumValues(policy: PolicyBlock, entity: EntityDef): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const visit = (node: ExprIR) => {
    if ("lit" in node || "var" in node) return;
    if (node.op === "and" || node.op === "or") {
      for (const a of node.args) visit(a);
      return;
    }
    if (node.op === "not" || node.op === "is_null") {
      visit(node.arg);
      return;
    }
    if (node.op === "eq" || node.op === "neq") {
      if (
        "var" in node.left &&
        node.left.var.startsWith("row.") &&
        "lit" in node.right &&
        typeof node.right.lit === "string"
      ) {
        const fname = node.left.var.slice(4);
        if (fname in entity.fields) {
          if (!out.has(fname)) out.set(fname, new Set());
          out.get(fname)!.add(node.right.lit);
        }
      }
      return;
    }
    if (
      node.op === "in" &&
      "var" in node.left &&
      node.left.var.startsWith("row.") &&
      "lit" in node.right &&
      Array.isArray(node.right.lit)
    ) {
      const fname = node.left.var.slice(4);
      if (fname in entity.fields) {
        for (const v of node.right.lit) {
          if (typeof v === "string") {
            if (!out.has(fname)) out.set(fname, new Set());
            out.get(fname)!.add(v);
          }
        }
      }
    }
  };
  for (const f of policy.forbid) visit(f);
  return out;
}

function collectDistinctFieldPairs(policy: EntityDef["invariants"]): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  const visit = (node: ExprIR) => {
    if ("lit" in node || "var" in node) return;
    if (node.op === "and" || node.op === "or") {
      for (const a of node.args) visit(a);
      return;
    }
    if (node.op === "neq" && "var" in node.left && "var" in node.right) {
      if (node.left.var.startsWith("row.") && node.right.var.startsWith("row.")) {
        pairs.push([node.left.var.slice(4), node.right.var.slice(4)]);
      }
    }
  };
  for (const inv of Object.values(policy ?? {})) visit(inv);
  return pairs;
}

function synthFieldValue(
  fname: string,
  fdef: FieldDef,
  spec: SrvSpec,
  opts: {
    rowKey: string;
    ownerUserId: string;
    mode: "normal" | "secret" | "null";
    seededIds: Map<string, string[]>;
    seededOptions: Map<string, { active: string; archived: string }>;
    entityName?: string;
    rowIndex?: number;
    priorSelfIds?: string[];
    overrideValue?: unknown;
  },
): unknown {
  if (opts.overrideValue !== undefined) return opts.overrideValue;
  if (fdef.primary) return opts.rowKey;
  if (fdef.generated === "now") return "2026-01-01T00:00:00.000Z";
  if (fdef.type === "int" && fdef.optimistic_lock) return 1;
  if (fname === "created_by_id" && fdef.system) return opts.ownerUserId;

  if (fdef.choice_set) {
    if (opts.mode === "null" && fdef.nullable) return null;
    const cs = opts.seededOptions.get(fdef.choice_set);
    if (cs) return cs.active;
  }

  if (fdef.references) {
    if (opts.mode === "null" && fdef.nullable) return null;
    // Self-referencing FK: seed null on first row, first row ID on subsequent rows
    if (opts.entityName && fdef.references.entity === opts.entityName) {
      if (fdef.nullable) {
        return opts.priorSelfIds && opts.priorSelfIds.length > 0 ? opts.priorSelfIds[0]! : null;
      }
      return opts.priorSelfIds && opts.priorSelfIds.length > 0
        ? opts.priorSelfIds[0]!
        : opts.rowKey;
    }
    if (fdef.references.entity === "User") return opts.ownerUserId;
    if (fdef.references.entity === SRV_OPTION_ENTITY) return null;
    const refs = opts.seededIds.get(fdef.references.entity);
    if (refs && refs.length > 0) {
      const idx = opts.rowIndex !== undefined ? opts.rowIndex % refs.length : 0;
      return refs[idx]!;
    }
    return fdef.nullable ? null : opts.rowKey;
  }

  if (opts.mode === "null" && fdef.nullable) {
    return null;
  }

  const enumDef = spec.types?.[fdef.type];
  if (enumDef) {
    if (
      fdef.default !== undefined &&
      typeof fdef.default === "string" &&
      enumDef.values.includes(fdef.default)
    ) {
      return fdef.default;
    }
    return enumDef.values[0]!;
  }

  switch (fdef.type) {
    case "uuid":
      return `00000000-0000-7000-8000-${String(Math.abs(hashStr(opts.rowKey + fname)) % 1000000000000).padStart(12, "0")}`;
    case "email":
      return `${fname}-${opts.rowKey}@test.local`.toLowerCase().replace(/[^a-z0-9@._-]/g, "");
    case "string": {
      const base = opts.mode === "secret" ? `secret-${opts.rowKey}` : `${fname}-${opts.rowKey}`;
      const minLen = fdef.constraints?.min_len ?? 0;
      const maxLen = fdef.constraints?.max_len ?? 80;
      const slugSafe = base.toLowerCase().replace(/[^a-z0-9-]/g, "-");
      const padded = slugSafe.length < minLen ? slugSafe.padEnd(minLen, "a") : slugSafe;
      return padded.slice(0, maxLen);
    }
    case "int": {
      const minVal = fdef.constraints?.min ?? 0;
      const maxVal = fdef.constraints?.max ?? Number.MAX_SAFE_INTEGER;
      const isHigh = /(max_|total_|gross_|subtotal_|on_hand|capacity|limit)/i.test(fname);
      const isLow = /(min_|discount_|net_|reserved_|tax_)/i.test(fname);
      const raw = isHigh
        ? opts.mode === "secret"
          ? SECRET_INT
          : 100000
        : isLow
          ? opts.mode === "secret"
            ? 20000
            : 10000
          : opts.mode === "secret"
            ? SECRET_INT
            : NORMAL_INT;
      return Math.min(Math.max(raw, minVal), maxVal);
    }
    case "float": {
      const minVal = fdef.constraints?.min ?? 0;
      const maxVal = fdef.constraints?.max ?? Number.MAX_SAFE_INTEGER;
      const isHigh = /(max_|total_|gross_|subtotal_|on_hand|capacity|limit)/i.test(fname);
      const isLow = /(min_|discount_|net_|reserved_|tax_)/i.test(fname);
      const raw = isHigh
        ? opts.mode === "secret"
          ? SECRET_FLOAT
          : 1000.5
        : isLow
          ? opts.mode === "secret"
            ? 20.5
            : 10.5
          : opts.mode === "secret"
            ? SECRET_FLOAT
            : NORMAL_FLOAT;
      return Math.min(Math.max(raw, minVal), maxVal);
    }
    case "bool":
      if (fdef.default !== undefined) return Boolean(fdef.default);
      return opts.mode === "secret";
    case "timestamp":
      return /(end|expir|due|clos|resolv|until)/i.test(fname)
        ? "2026-06-01T00:00:00.000Z"
        : "2026-01-01T00:00:00.000Z";
    case "json":
      return opts.mode === "secret" ? { secret: opts.rowKey } : { ok: true };
    default:
      return fdef.default ?? "test";
  }
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return h;
}

async function insertEntityRow(
  db: DbAdapter,
  entityName: string,
  entity: EntityDef,
  row: Record<string, unknown>,
): Promise<void> {
  const cols = Object.keys(entity.fields).filter((k) => k in row);
  const collector = new ParamCollector(db.dialect);
  const colSql = cols.map(quoteIdent).join(", ");
  const valSql = cols
    .map((k) => {
      const fdef = entity.fields[k]!;
      const v = row[k];
      if (fdef.type === "json" && v !== null && typeof v !== "string") {
        return collector.add(JSON.stringify(v));
      }
      return collector.add(v);
    })
    .join(", ");
  await db.execute(
    `INSERT INTO ${quoteIdent(entity.table)} (${colSql}) VALUES (${valSql})`,
    collector.values,
  );
  void entityName;
}

function policyPermitsAnonymous(policy: PolicyBlock): boolean {
  if (policy.permit.length === 0) return false;
  return evaluatePolicyInMemory(policy, {
    actor: { id: null, role: "anonymous", kind: "anonymous" },
    param: {},
    now: AUTH_TEST_NOW,
  });
}

function policyHasOwnerCheck(policy: PolicyBlock): boolean {
  const has = (node: ExprIR, inExists: boolean): boolean => {
    if ("lit" in node || "var" in node) return false;
    switch (node.op) {
      case "and":
      case "or":
        return node.args.some((a) => has(a, inExists));
      case "not":
      case "is_null":
        return has(node.arg, inExists);
      case "exists":
        return has(node.where, true);
      default: {
        const lVar = "var" in node.left ? node.left.var : "";
        const rVar = "var" in node.right ? node.right.var : "";
        const directMatch =
          (lVar.startsWith("target.") && rVar === "actor.id") ||
          (rVar.startsWith("target.") && lVar === "actor.id") ||
          (lVar.startsWith("loaded.") && rVar === "actor.id") ||
          (rVar.startsWith("loaded.") && lVar === "actor.id");
        if (directMatch) return true;
        if (inExists) {
          const isActorRef = (v: string) => v === "actor.id";
          const isEntityCol = (v: string) =>
            v.includes(".") &&
            !v.startsWith("actor.") &&
            !v.startsWith("input.") &&
            !v.startsWith("param.");
          return (isEntityCol(lVar) && isActorRef(rVar)) || (isEntityCol(rVar) && isActorRef(lVar));
        }
        return false;
      }
    }
  };
  return policy.permit.some((p) => has(p, false));
}

function policyHasBlanketRolePermit(policy: PolicyBlock, role: string): boolean {
  return policy.permit.some((p) => {
    if ("lit" in p) return p.lit === true;
    if ("var" in p) return false;
    if (p.op === "eq" && "var" in p.left && p.left.var === "actor.role" && "lit" in p.right) {
      return p.right.lit === role;
    }
    if (
      p.op === "in" &&
      "var" in p.left &&
      p.left.var === "actor.role" &&
      "lit" in p.right &&
      Array.isArray(p.right.lit)
    ) {
      return p.right.lit.includes(role);
    }
    return false;
  });
}

/** Fixed, so the matrix does not change with the calendar: seeded rows began before it and end after it. */
const AUTH_TEST_NOW = "2026-03-01T00:00:00.000Z";

async function evalCommandAccess(
  db: DbAdapter,
  spec: SrvSpec,
  cmdName: string,
  actor: RuntimeActor,
  targetRow: Record<string, unknown> | undefined,
): Promise<boolean> {
  const cmd = spec.commands[cmdName]!;
  if (policyHasExists(cmd.access) && cmd.target && targetRow) {
    const targetEntity = spec.entities[cmd.target.entity]!;
    const pCol = new ParamCollector(db.dialect);
    const targetIdPh = pCol.add(targetRow.id);
    const policySql = compilePolicy(cmd.access, {
      spec,
      baseEntity: targetEntity,
      baseAlias: "_tgt",
      actor,
      input: {},
      now: AUTH_TEST_NOW,
      target: { name: cmd.target.name, entity: targetEntity, row: targetRow, alias: "_tgt" },
      collector: pCol,
      hopCounter: { value: 0 },
    });
    const rows = await db.query(
      `SELECT 1 AS ok FROM ${quoteIdent(targetEntity.table)} "_tgt" WHERE "_tgt"."id" = ${targetIdPh} AND ${policySql} LIMIT 1`,
      pCol.values,
    );
    return rows.length > 0;
  }
  return evaluatePolicyInMemory(cmd.access, {
    actor,
    input: {},
    now: AUTH_TEST_NOW,
    target: cmd.target && targetRow ? { name: cmd.target.name, row: targetRow } : undefined,
  });
}

function diffSnapshots(expected: AuthMatrixSnapshot, actual: AuthMatrixSnapshot): string[] {
  const diffs: string[] = [];
  const allActors = new Set([...Object.keys(expected.matrix), ...Object.keys(actual.matrix)]);
  for (const actorKey of [...allActors].sort()) {
    const expActor = expected.matrix[actorKey];
    const actActor = actual.matrix[actorKey];
    if (!expActor) {
      diffs.push(`ADDED   matrix.${actorKey}`);
      continue;
    }
    if (!actActor) {
      diffs.push(`REMOVED matrix.${actorKey}`);
      continue;
    }
    const allViews = new Set([...Object.keys(expActor.views), ...Object.keys(actActor.views)]);
    for (const v of [...allViews].sort()) {
      const ev = JSON.stringify(expActor.views[v]);
      const av = JSON.stringify(actActor.views[v]);
      if (ev !== av) {
        diffs.push(`CHANGED matrix.${actorKey}.views.${v}: ${ev ?? "(none)"} -> ${av ?? "(none)"}`);
      }
    }
    const allCmds = new Set([...Object.keys(expActor.commands), ...Object.keys(actActor.commands)]);
    for (const c of [...allCmds].sort()) {
      const ec = JSON.stringify(expActor.commands[c]);
      const ac = JSON.stringify(actActor.commands[c]);
      if (ec !== ac) {
        diffs.push(
          `CHANGED matrix.${actorKey}.commands.${c}: ${ec ?? "(none)"} -> ${ac ?? "(none)"}`,
        );
      }
    }
  }
  return diffs;
}

export async function runTestAuth(
  specJsonPath: string,
  opts: TestAuthOptions = {},
): Promise<{ result: CliResult; report?: AuthTestReport }> {
  const loaded = loadValidSpec(readSpecJson(specJsonPath), opts.json);
  if (!loaded.ok) return { result: loaded.result };
  const spec = loaded.spec;

  const db = createSqliteAdapter(":memory:");
  const invariants: AuthTestInvariant[] = [];
  const matrix: AuthMatrixSnapshot["matrix"] = {};

  try {
    await db.exec!(generateDDL(spec, "sqlite"));

    const now = "2026-01-01T00:00:00.000Z";
    const defaultRole = spec.auth.default_role;
    const seededOptions = new Map<string, { active: string; archived: string }>();
    const seededIds = new Map<string, string[]>();
    const seededRows = new Map<string, Map<string, Record<string, unknown>>>();

    // 1. Seed choice sets (1 active + 1 archived)
    for (const setKey of Object.keys(spec.choice_sets ?? {}).sort()) {
      const activeId = `_opt_${setKey}_active`;
      const archivedId = `_opt_${setKey}_archived`;
      await db.execute(
        `INSERT INTO "_srv_options" (id, set_key, key, label, color, sort_order, active, created_at, updated_at) VALUES (?, ?, 'active_opt', 'Active', '#2563eb', 1, 1, ?, ?)`,
        [activeId, setKey, now, now],
      );
      await db.execute(
        `INSERT INTO "_srv_options" (id, set_key, key, label, color, sort_order, active, created_at, updated_at) VALUES (?, ?, 'archived_opt', 'Archived', '#64748b', 2, 0, ?, ?)`,
        [archivedId, setKey, now, now],
      );
      seededOptions.set(setKey, { active: activeId, archived: archivedId });
    }

    // 2. Seed Users (two default_role users for BOLA + one per other role + optional agent)
    const userAId = "_test_user_a";
    const userBId = "_test_user_b";
    const roleUsers = new Map<string, string>();
    roleUsers.set(defaultRole, userAId);

    if ("User" in spec.entities) {
      const userEnt = spec.entities.User!;
      const userList: Array<{ id: string; email: string; name: string; role: string }> = [
        { id: userAId, email: "user-a@test.local", name: "User A", role: defaultRole },
        { id: userBId, email: "user-b@test.local", name: "User B", role: defaultRole },
      ];
      for (const r of spec.auth.roles) {
        if (r === defaultRole) continue;
        const uid = `_test_role_${r}`;
        roleUsers.set(r, uid);
        userList.push({ id: uid, email: `${r}@test.local`, name: `Role ${r}`, role: r });
      }
      if (Object.values(spec.clients).some((c) => c.actor_kind === "agent")) {
        userList.push({
          id: "_test_agent",
          email: "agent@test.local",
          name: "Agent",
          role: defaultRole,
        });
      }
      const userRowMap = new Map<string, Record<string, unknown>>();
      for (const u of userList) {
        const row: Record<string, unknown> = {};
        for (const [fname, fdef] of Object.entries(userEnt.fields)) {
          row[fname] = synthFieldValue(fname, fdef, spec, {
            rowKey: u.id,
            ownerUserId: u.id,
            mode: "normal",
            seededIds,
            seededOptions,
            overrideValue:
              fname === "id"
                ? u.id
                : fname === "email"
                  ? u.email
                  : fname === "name"
                    ? u.name
                    : fname === "role"
                      ? u.role
                      : undefined,
          });
        }
        await insertEntityRow(db, "User", userEnt, row);
        userRowMap.set(u.id, row);
      }
      seededIds.set(
        "User",
        userList.map((u) => u.id),
      );
      seededRows.set("User", userRowMap);
    }

    // 3. Seed non-User entities in topological FK order
    for (const ename of topoSortEntities(spec)) {
      if (ename === "User") continue;
      const ent = spec.entities[ename]!;
      const rowMap = new Map<string, Record<string, unknown>>();
      const ids: string[] = [];

      const specsToSeed: Array<{
        key: string;
        owner: string;
        mode: "normal" | "secret" | "null";
        overrides?: Record<string, unknown>;
      }> = [
        { key: `${ent.table}_a`, owner: userAId, mode: "normal" },
        { key: `${ent.table}_b`, owner: userBId, mode: "secret" },
        { key: `${ent.table}_a_null`, owner: userAId, mode: "null" },
      ];

      // Add extra rows for enum values referenced in forbid policies
      const forbidEnums = collectForbidEnumValues(ent.visibility.row, ent);
      for (const [fname, vals] of forbidEnums) {
        for (const val of vals) {
          specsToSeed.push({
            key: `${ent.table}_forbid_${fname}_${val}`,
            owner: userBId,
            mode: "secret",
            overrides: { [fname]: val },
          });
        }
      }

      // Detect unique constraints involving FKs or composite unique indexes
      const uniqueGroups: string[][] = [];
      for (const [fname, fdef] of Object.entries(ent.fields)) {
        if (fdef.unique && !fdef.primary && fdef.references) {
          uniqueGroups.push([fname]);
        }
      }
      for (const idx of ent.indexes ?? []) {
        if (idx.unique && idx.fields.length > 0) {
          uniqueGroups.push([...idx.fields]);
        }
      }
      const distinctPairs = collectDistinctFieldPairs(ent.invariants);
      const hasComplexUnique = uniqueGroups.length > 0;
      const seenUnique = uniqueGroups.map(() => new Set<string>());
      const priorSelfIds: string[] = [];

      for (let rowIdx = 0; rowIdx < specsToSeed.length; rowIdx++) {
        const s = specsToSeed[rowIdx]!;
        const row: Record<string, unknown> = {};
        for (const [fname, fdef] of Object.entries(ent.fields)) {
          row[fname] = synthFieldValue(fname, fdef, spec, {
            rowKey: s.key,
            ownerUserId: s.owner,
            mode: s.mode,
            seededIds,
            seededOptions,
            entityName: ename,
            rowIndex: hasComplexUnique ? rowIdx : undefined,
            priorSelfIds,
            overrideValue: s.overrides?.[fname],
          });
        }
        // Satisfy row-level neq invariants between two FK fields targeting the same entity
        for (const [fa, fb] of distinctPairs) {
          if (row[fa] !== undefined && row[fa] === row[fb]) {
            const fbDef = ent.fields[fb];
            if (fbDef?.references) {
              const refs = seededIds.get(fbDef.references.entity);
              const alt = refs?.find((id) => id !== row[fa]);
              if (alt) row[fb] = alt;
            }
          }
        }
        // Check uniqueness constraints before inserting to avoid UNIQUE crashes
        let duplicate = false;
        for (let g = 0; g < uniqueGroups.length; g++) {
          const tupleKey = JSON.stringify(uniqueGroups[g]!.map((f) => row[f] ?? null));
          if (seenUnique[g]!.has(tupleKey)) {
            duplicate = true;
            break;
          }
        }
        if (duplicate) continue;
        await insertEntityRow(db, ename, ent, row);
        for (let g = 0; g < uniqueGroups.length; g++) {
          const tupleKey = JSON.stringify(uniqueGroups[g]!.map((f) => row[f] ?? null));
          seenUnique[g]!.add(tupleKey);
        }
        priorSelfIds.push(s.key);
        ids.push(s.key);
        rowMap.set(s.key, row);
      }

      seededIds.set(ename, ids);
      seededRows.set(ename, rowMap);
    }

    // Build deterministic view params covering ALL required params (where + row_scope)
    const buildViewParams = (viewName: string): Record<string, unknown> => {
      const vdef = spec.views[viewName]!;
      const fromEnt = spec.entities[vdef.from]!;
      const out: Record<string, unknown> = {};
      for (const w of vdef.where ?? []) {
        if (w.optional) continue;
        const pdef = vdef.params?.[w.param];
        const fdef = fromEnt.fields[w.field];
        let val: unknown;
        if (fdef?.references) {
          const refIds = seededIds.get(fdef.references.entity);
          if (refIds?.[0]) {
            val = refIds[0];
          }
        }
        if (val === undefined && pdef) {
          val = synthFieldValue(w.param, pdef, spec, {
            rowKey: `param_${viewName}_${w.param}`,
            ownerUserId: userAId,
            mode: "normal",
            seededIds,
            seededOptions,
          });
        }
        if (val !== undefined) {
          out[w.param] = pdef?.array ? [val] : val;
        }
      }
      // Populate any remaining required params not referenced by view.where (e.g. row_scope)
      for (const [pname, pdef] of Object.entries(vdef.params ?? {})) {
        if (pname in out) continue;
        if (pdef.optional || pdef.nullable) continue;
        const val = synthFieldValue(pname, pdef, spec, {
          rowKey: `param_${viewName}_${pname}`,
          ownerUserId: userAId,
          mode: "normal",
          seededIds,
          seededOptions,
        });
        out[pname] = pdef.array ? [val] : val;
      }
      return out;
    };

    // 4. Layer A: Unauthenticated deny checks
    for (const [vname, vdef] of Object.entries(spec.views).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    )) {
      if (policyPermitsAnonymous(vdef.access)) continue;
      const hasAnonClient = Object.values(spec.clients).some((c) => c.auth === "none");
      if (hasAnonClient) {
        const allowed = evaluatePolicyInMemory(vdef.access, {
          actor: { id: null, role: "anonymous", kind: "anonymous" },
          param: buildViewParams(vname),
          now: AUTH_TEST_NOW,
        });
        invariants.push({
          kind: "unauthenticated-deny",
          target: `view.${vname}`,
          ok: !allowed,
          detail: allowed ? "Anonymous actor unexpectedly permitted." : "Anonymous actor denied.",
        });
      } else {
        invariants.push({
          kind: "unauthenticated-deny",
          target: `view.${vname}`,
          ok: true,
          detail: "Denied (no anonymous client configured; requires auth).",
        });
      }
    }

    // 5. Build auth matrix & run client-isolation, side-channel oracle, and null-vs-omission checks
    const clientIds = Object.keys(spec.clients).sort();
    const roles = [...spec.auth.roles].sort();

    for (const clientId of clientIds) {
      const clientDef = spec.clients[clientId]!;
      const actorRoles =
        clientDef.actor_kind === "anonymous"
          ? ["anonymous"]
          : clientDef.actor_kind === "agent"
            ? [defaultRole]
            : roles;

      for (const role of actorRoles) {
        const actorId =
          clientDef.actor_kind === "anonymous"
            ? null
            : clientDef.actor_kind === "agent"
              ? "_test_agent"
              : (roleUsers.get(role) ?? userAId);
        const actor: RuntimeActor = {
          id: actorId,
          role,
          kind: clientDef.actor_kind,
        };
        const matrixKey = `${clientId}:${role}`;
        matrix[matrixKey] = { views: {}, commands: {} };

        // Views
        for (const [vname, vdef] of Object.entries(spec.views).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        )) {
          const isClientAllowed = vdef.clients.includes(clientId);
          if (!isClientAllowed) {
            matrix[matrixKey]!.views[vname] = "DENIED:ClientNotAllowed";
            invariants.push({
              kind: "client-isolation",
              target: `${matrixKey}.views.${vname}`,
              ok: true,
              detail: `Blocked by client allowlist (${clientId} not in [${vdef.clients.join(", ")}]).`,
            });
            continue;
          }

          const viewParams = buildViewParams(vname);
          const accessAllowed = policyHasExists(vdef.access)
            ? true
            : evaluatePolicyInMemory(vdef.access, { actor, param: viewParams, now: AUTH_TEST_NOW });
          if (!accessAllowed) {
            matrix[matrixKey]!.views[vname] = "DENIED:Forbidden";
            continue;
          }

          const res = await executeViewQuery(
            db,
            spec,
            vname,
            { params: viewParams, limit: 100, now: AUTH_TEST_NOW },
            actor,
          );

          const fromEnt = spec.entities[vdef.from]!;
          const protectedFields = Object.keys(fromEnt.visibility.fields ?? {}).filter((f) =>
            vdef.fields.includes(f),
          );
          const visibleFields = new Set<string>();
          const omittedFields = new Set<string>();
          for (const item of res.items) {
            for (const f of vdef.fields) {
              if (f in item) visibleFields.add(f);
              else omittedFields.add(f);
            }
          }

          matrix[matrixKey]!.views[vname] = {
            allowed: true,
            rows: res.items.length,
            visible_fields: [...visibleFields].sort(),
            omitted_fields: [...omittedFields].sort(),
          };

          // Side-channel oracle & null-vs-omission on protected fields
          const entRows = seededRows.get(vdef.from);
          const secretRowId = `${fromEnt.table}_b`;
          const secretRow = entRows?.get(secretRowId);
          const nullRowId = `${fromEnt.table}_a_null`;

          for (const pField of protectedFields) {
            const fdef = fromEnt.fields[pField]!;
            const visibleSecretItem = res.items.find((r) => r.id === secretRowId);
            const fieldIsHiddenOnSecretRow =
              visibleSecretItem !== undefined && !(pField in visibleSecretItem);

            if (fieldIsHiddenOnSecretRow && secretRow) {
              const probeVal = secretRow[pField];
              if (probeVal !== null && probeVal !== undefined && fdef.type !== "json") {
                const probeRes = await executeViewQuery(
                  db,
                  spec,
                  vname,
                  {
                    params: viewParams,
                    extra_where: [{ field: pField, op: "eq", value: probeVal }],
                    limit: 100,
                    now: AUTH_TEST_NOW,
                  },
                  actor,
                );
                const leaked = probeRes.items.some((r) => r.id === secretRowId);
                invariants.push({
                  kind: "side-channel-oracle",
                  target: `${matrixKey}.views.${vname}.${pField}`,
                  ok: !leaked,
                  detail: leaked
                    ? `SIDE-CHANNEL LEAK: filtering ${pField} leaked row "${secretRowId}".`
                    : `No leak probing redacted field "${pField}" on "${secretRowId}".`,
                });
              }
            }

            // Null preservation check on row_a_null when visible and field is nullable
            const nullItem = res.items.find((r) => r.id === nullRowId);
            if (nullItem && fdef.nullable && pField in nullItem) {
              const ok = nullItem[pField] === null;
              invariants.push({
                kind: "null-vs-omission",
                target: `${matrixKey}.views.${vname}.${pField}`,
                ok,
                detail: ok
                  ? `Real NULL preserved on "${nullRowId}.${pField}".`
                  : `Expected null on "${nullRowId}.${pField}", got ${JSON.stringify(nullItem[pField])}.`,
              });
            }
          }
        }

        // Commands
        for (const [cname, cdef] of Object.entries(spec.commands).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        )) {
          if (!cdef.clients.includes(clientId)) {
            matrix[matrixKey]!.commands[cname] = "DENIED:ClientNotAllowed";
            invariants.push({
              kind: "client-isolation",
              target: `${matrixKey}.commands.${cname}`,
              ok: true,
              detail: `Blocked by client allowlist (${clientId} not in [${cdef.clients.join(", ")}]).`,
            });
            continue;
          }

          if (!cdef.target) {
            const allowed = await evalCommandAccess(db, spec, cname, actor, undefined);
            matrix[matrixKey]!.commands[cname] = allowed ? "ALLOWED" : "DENIED:Forbidden";
            continue;
          }

          const targetEnt = spec.entities[cdef.target.entity]!;
          const targetMap = seededRows.get(cdef.target.entity);
          const ownRow =
            cdef.target.entity === "User"
              ? actorId
                ? targetMap?.get(actorId)
                : undefined
              : targetMap?.get(`${targetEnt.table}_a`);
          const otherRow =
            cdef.target.entity === "User"
              ? targetMap?.get(actorId === userAId ? userBId : userAId)
              : targetMap?.get(`${targetEnt.table}_b`);

          const allowOwn = await evalCommandAccess(db, spec, cname, actor, ownRow);
          const allowOther = await evalCommandAccess(db, spec, cname, actor, otherRow);

          if (!allowOwn && !allowOther) {
            matrix[matrixKey]!.commands[cname] = "DENIED:Forbidden";
          } else if (allowOwn && allowOther) {
            matrix[matrixKey]!.commands[cname] = "ALLOWED:any_target";
          } else {
            matrix[matrixKey]!.commands[cname] = "ALLOWED:own_target";
          }

          // BOLA cross-owner check for default_role userB against userA's row
          if (
            role === defaultRole &&
            actorId === userAId &&
            policyHasOwnerCheck(cdef.access) &&
            !policyHasBlanketRolePermit(cdef.access, defaultRole)
          ) {
            const userBActor: RuntimeActor = {
              id: userBId,
              role: defaultRole,
              kind: clientDef.actor_kind,
            };
            const userBAllowedOnA = await evalCommandAccess(db, spec, cname, userBActor, ownRow);
            invariants.push({
              kind: "bola-cross-owner",
              target: `${matrixKey}.commands.${cname}`,
              ok: !userBAllowedOnA,
              detail: userBAllowedOnA
                ? `BOLA: userB (${defaultRole}) was allowed to run owner-scoped "${cname}" on userA's row.`
                : `userB (${defaultRole}) properly denied on userA's row.`,
            });
          }
        }
      }
    }

    const snapshot: AuthMatrixSnapshot = {
      format: "srv/1-auth-matrix",
      service: spec.service.id,
      matrix,
    };

    const failedInvariants = invariants.filter((i) => !i.ok);
    const report: AuthTestReport = {
      valid: failedInvariants.length === 0,
      invariants,
      matrix: snapshot,
    };

    let snapshotOk = true;
    if (opts.snapshotPath) {
      const absSnap = resolve(opts.snapshotPath);
      const rendered = `${JSON.stringify(snapshot, null, 2)}\n`;
      if (opts.updateSnapshot) {
        mkdirSync(dirname(absSnap), { recursive: true });
        writeFileSync(absSnap, rendered, "utf8");
        report.snapshotStatus = "updated";
      } else if (!existsSync(absSnap)) {
        report.snapshotStatus = "missing";
        snapshotOk = false;
      } else {
        const expected = JSON.parse(readFileSync(absSnap, "utf8")) as AuthMatrixSnapshot;
        const diffs = diffSnapshots(expected, snapshot);
        if (diffs.length > 0) {
          report.snapshotStatus = "mismatch";
          report.snapshotDiffs = diffs;
          snapshotOk = false;
        } else {
          report.snapshotStatus = "matched";
        }
      }
    }

    const ok = failedInvariants.length === 0 && snapshotOk;
    report.valid = ok;

    if (opts.json) {
      return {
        result: {
          ok,
          exitCode: ok ? 0 : 1,
          message: JSON.stringify(report, null, 2),
        },
        report,
      };
    }

    const lines: string[] = [];
    lines.push(
      `srv test-auth: ${invariants.length} invariant check(s), ${failedInvariants.length} failure(s).`,
    );
    for (const f of failedInvariants) {
      lines.push(`  FAIL [${f.kind}] ${f.target}: ${f.detail}`);
    }
    if (report.snapshotStatus === "updated") {
      lines.push(`Snapshot updated: ${resolve(opts.snapshotPath!)}`);
    } else if (report.snapshotStatus === "matched") {
      lines.push(`Snapshot matched: ${resolve(opts.snapshotPath!)}`);
    } else if (report.snapshotStatus === "missing") {
      lines.push(
        `Snapshot missing: ${resolve(opts.snapshotPath!)} (run with --update-snapshot after human review)`,
      );
    } else if (report.snapshotStatus === "mismatch") {
      lines.push(`Snapshot mismatch (requires human approval before --update-snapshot):`);
      for (const d of report.snapshotDiffs ?? []) {
        lines.push(`  ${d}`);
      }
    }

    return {
      result: {
        ok,
        exitCode: ok ? 0 : 1,
        message: lines.join("\n"),
      },
      report,
    };
  } finally {
    await db.close();
  }
}
