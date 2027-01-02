// What a caller can use: `POST /caller` in chapter 4 of the standard.
import { commandInput, parseValue } from "vard-format";
import {
  type Caller,
  canEverAllow,
  canEverBeTrue,
  canEverRun,
  commandCan,
  createCtx,
  type Known,
  outSql,
  policySql,
  type Scope,
} from "./conditions.ts";
import type { Runtime } from "./runtime.ts";
import { q, toDb } from "./schema.ts";
import { compareText, type FieldError, invalid, isObject } from "./util.ts";

const MAX_CHECKS = 1000;

interface Check {
  command: string;
  input?: Record<string, unknown>;
}

const isCheck = (c: unknown): c is Check =>
  isObject(c) &&
  typeof c.command === "string" &&
  (c.input === undefined || isObject(c.input)) &&
  Object.keys(c).every((k) => k === "command" || k === "input");

function readChecks(body: Record<string, any>): Check[] {
  const { checks = [], ...rest } = body;
  const errors: FieldError[] = Object.keys(rest).map((field) => ({
    field,
    message: "Is not known.",
    rule: "unknown",
  }));
  if (!Array.isArray(checks)) {
    errors.push({ field: "checks", message: "Must be a list of checks.", rule: "type" });
  } else if (checks.length > MAX_CHECKS) {
    const message = `Must have at most ${MAX_CHECKS} checks.`;
    errors.push({ field: "checks", message, rule: "max_items", limit: MAX_CHECKS });
  } else if (!checks.every(isCheck)) {
    const message = 'Each check must be { "command": "...", "input": { ... } }.';
    errors.push({ field: "checks", message, rule: "type" });
  }
  if (errors.length) throw invalid(errors);
  return checks;
}

/** `clients` has more than one only for an anonymous caller, who comes from any of those. */
export function callerCanUse(
  rt: Runtime,
  caller: Caller,
  clients: string[],
  body: Record<string, any>,
) {
  const { doc } = rt;
  const checks = readChecks(body);
  const listed = (def: any): boolean => clients.some((c) => def.clients.includes(c));
  const c = createCtx(doc, caller);
  const names = (all: Record<string, any> | undefined, may: (def: any) => boolean) =>
    Object.entries(all ?? {})
      .filter(([, def]) => listed(def) && may(def))
      .map(([name]) => name)
      .sort(compareText);
  const views = names(
    doc.views,
    (view) =>
      canEverAllow(c, doc.entities[view.from].visibility.row) &&
      (!view.where || canEverBeTrue(c, view.where)),
  );
  const commands = names(doc.commands, (command) => canEverRun(c, command));
  const choice_sets = names(doc.choice_sets, (set) =>
    set.managed_by_roles.includes(caller.actor.role),
  );
  // What can never be run is `false` whatever is stored. That is also true of every check of it.
  const possible = new Set(commands);
  return {
    actor: { id: caller.actor.id },
    now: caller.now,
    views,
    commands,
    choice_sets,
    checks: checks.map((check) => possible.has(check.command) && canRun(rt, caller, check)),
  };
}

/** Whether the command can still go through, with the input and the target that are known. */
function canRun(rt: Runtime, caller: Caller, check: Check): boolean {
  const { doc } = rt;
  const command = doc.commands[check.command];
  const fields = commandInput(doc, check.command) as Known["fields"];
  const value: Record<string, any> = {};
  for (const [name, given] of Object.entries(check.input ?? {})) {
    const parsed = Object.hasOwn(fields, name)
      ? parseValue(fields[name]!, given, doc.types)
      : undefined;
    if (!parsed?.ok) return false;
    value[name] = parsed.value;
  }
  const unsent = new Set(Object.keys(fields).filter((name) => !Object.hasOwn(value, name)));
  const c = createCtx(doc, caller);
  const scope: Scope = { known: { ...c.base, input: { value, fields, unsent } }, rows: {} };

  const target = command.target;
  if (target && !unsent.has(target.by)) {
    const { entity, by, field = "id", allow_hidden } = target;
    const alias = "target";
    const rows = { [alias]: { alias, entity } };
    const seen = policySql(c, doc.entities[entity].visibility.row, {
      known: c.base,
      rows: { row: { alias, entity } },
    });
    const can = commandCan(c, command, { ...scope, rows });
    const found = rt.get(
      `SELECT ${outSql(can)} AS "can" FROM ${q(entity)} AS ${alias} WHERE ${alias}.${q(field)} = ${c.binder.bind(toDb(fields[by]!, value[by]))} AND ${outSql(seen)}`,
      c.binder.params,
    );
    if (found) return Boolean(found.can);
    // With `allow_hidden`, a row that is missing and one that is hidden get the same answer: the
    // one for a target that nothing is known about.
    if (!allow_hidden) return false;
  }
  const can = commandCan(c, command, scope);
  if (can.k === "const") return can.v === true;
  return Boolean(rt.get(`SELECT ${can.sql} AS "can"`, c.binder.params)?.can);
}
