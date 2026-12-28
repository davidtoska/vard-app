import {
  SRV_OPTION_ENTITY,
  SRV_OPTION_FIELDS,
  type SrvSpec,
  type ViewIncludeDef,
} from "@srv/format";
import { byCodeUnit, errorClassName, fieldToTsType, GENERATED_HEADER, pascalCase } from "./util.js";

function emitIncludeShape(
  spec: SrvSpec,
  targetEntityName: string,
  inc: ViewIncludeDef,
  indent: string,
): string {
  const isOpt = targetEntityName === SRV_OPTION_ENTITY;
  const fields = isOpt ? SRV_OPTION_FIELDS : (spec.entities[targetEntityName]?.fields ?? {});
  const fieldPolicies = isOpt ? {} : (spec.entities[targetEntityName]?.visibility.fields ?? {});
  const lines: string[] = ["{"];

  for (const fname of inc.fields) {
    const fdef = fields[fname];
    const base = fdef ? fieldToTsType(fdef, spec) : "unknown";
    const full = fdef?.nullable ? `${base} | null` : base;
    const optMark = Object.hasOwn(fieldPolicies, fname) ? "?" : "";
    lines.push(`${indent}  ${fname}${optMark}: ${full};`);
  }

  if (!isOpt && inc.include) {
    const targetEnt = spec.entities[targetEntityName];
    for (const [subRelName, subInc] of Object.entries(inc.include)) {
      const subRel = targetEnt?.relations?.[subRelName];
      if (!subRel) continue;
      const shape = emitIncludeShape(spec, subRel.target, subInc, `${indent}  `);
      lines.push(
        subRel.kind === "has_many"
          ? `${indent}  ${subRelName}: Array<${shape}>;`
          : `${indent}  ${subRelName}: ${shape} | null;`,
      );
    }
  }
  lines.push(`${indent}}`);
  return lines.join("\n");
}

export function emitTypes(spec: SrvSpec): string {
  const out: string[] = [GENERATED_HEADER];

  // Core shared types
  const roleUnion = spec.auth.roles.map((r) => JSON.stringify(r)).join(" | ");
  const clientUnion = Object.keys(spec.clients)
    .sort()
    .map((c) => JSON.stringify(c))
    .join(" | ");

  const hasAnonClient = Object.values(spec.clients).some((c) => c.actor_kind === "anonymous");
  const actorRoleDecl = hasAnonClient ? `export type ActorRole = Role | "anonymous";\n` : "";
  const actorRoleType = hasAnonClient ? "ActorRole" : "Role";

  out.push(`export type AuthMethod = "session" | "bearer" | "api_key" | "none";
export type ActorKind = "user" | "service" | "agent" | "anonymous";
export type Role = ${roleUnion};
${actorRoleDecl}export type ClientId = ${clientUnion};

export interface Actor {
  id: string | null;
  role: ${actorRoleType};
  kind: ActorKind;
}

export interface AuthResult {
  actor: Actor;
  clientId: ClientId;
  authMethod: AuthMethod;
}

export interface PageInfo {
  has_more: boolean;
  next_cursor: string | null;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  errors?: Array<{ field: string; message: string }>;
  /** Present on 500 responses; the same id is passed to onError. */
  error_id?: string;
}

export interface SrvOptionRow {
  id: string;
  set_key: string;
  key: string;
  label: string;
  color: string | null;
  sort_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export class SrvDomainError extends Error {
  public readonly code: string;
  public readonly httpStatus: number;
  public readonly fieldErrors?: Array<{ field: string; message: string }>;

  constructor(
    code: string,
    httpStatus: number,
    message: string,
    fieldErrors?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.name = "SrvDomainError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.fieldErrors = fieldErrors;
  }
}
`);

  // Enum types
  for (const [tname, tdef] of Object.entries(spec.types ?? {})) {
    const union = tdef.values.map((v) => JSON.stringify(v)).join(" | ");
    out.push(`export type ${tname} = ${union};\n`);
  }

  // Entity row interfaces
  for (const [ename, edef] of Object.entries(spec.entities)) {
    const lines = [`export interface ${ename}Row {`];
    for (const [fname, fdef] of Object.entries(edef.fields)) {
      const ts = fieldToTsType(fdef, spec);
      lines.push(`  ${fname}: ${fdef.nullable ? `${ts} | null` : ts};`);
    }
    lines.push("}\n");
    out.push(lines.join("\n"));
  }

  // View DTOs
  for (const [vname, vdef] of Object.entries(spec.views)) {
    const vp = pascalCase(vname);
    const fromEnt = spec.entities[vdef.from]!;
    const fieldPolicies = fromEnt.visibility.fields ?? {};

    // Params
    const paramLines = [`export interface ${vp}Params {`];
    for (const [pname, pdef] of Object.entries(vdef.params ?? {})) {
      const ts = fieldToTsType(pdef, spec);
      const isOpt = pdef.optional === true || pdef.nullable === true || pdef.default !== undefined;
      const valType = pdef.nullable === true ? `${ts} | null` : ts;
      paramLines.push(`  ${pname}${isOpt ? "?" : ""}: ${valType};`);
    }
    paramLines.push("}\n");
    out.push(paramLines.join("\n"));

    // Sort field union
    const sortUnion =
      vdef.sort_by && vdef.sort_by.length > 0
        ? vdef.sort_by.map((s) => JSON.stringify(s)).join(" | ")
        : '"id"';

    // Request
    out.push(`export interface ${vp}Request {
  params${Object.values(vdef.params ?? {}).some((p) => !p.optional && !p.nullable && p.default === undefined) ? "" : "?"}: ${vp}Params;
  sort_by?: Array<{ field: ${sortUnion}; dir: "asc" | "desc" }>;
  cursor?: string;
  limit?: number;
}
`);

    // Item (field-policy protected fields are OPTIONAL to mirror runtime key omission!)
    const itemLines = [`export interface ${vp}Item {`];
    for (const fname of vdef.fields) {
      const fdef = fromEnt.fields[fname]!;
      const ts = fieldToTsType(fdef, spec);
      const full = fdef.nullable ? `${ts} | null` : ts;
      const optMark = Object.hasOwn(fieldPolicies, fname) ? "?" : "";
      itemLines.push(`  ${fname}${optMark}: ${full};`);
    }
    for (const [relName, incDef] of Object.entries(vdef.include ?? {})) {
      const rel = fromEnt.relations?.[relName];
      if (!rel) continue;
      const shape = emitIncludeShape(spec, rel.target, incDef, "  ");
      itemLines.push(
        rel.kind === "has_many"
          ? `  ${relName}: Array<${shape}>;`
          : `  ${relName}: ${shape} | null;`,
      );
    }
    itemLines.push("}\n");
    out.push(itemLines.join("\n"));

    out.push(`export interface ${vp}Response {
  items: ${vp}Item[];
  page_info: PageInfo;
}
`);
  }

  // Command DTOs & domain errors
  const emittedErrors = new Map<string, number>();
  for (const [cname, cdef] of Object.entries(spec.commands)) {
    const cp = pascalCase(cname);
    const inLines = [`export interface ${cp}Input {`];
    for (const [k, fdef] of Object.entries(cdef.input)) {
      const ts = fieldToTsType(fdef, spec);
      const isOpt = fdef.optional === true || fdef.nullable === true || fdef.default !== undefined;
      const valType = fdef.nullable === true ? `${ts} | null` : ts;
      inLines.push(`  ${k}${isOpt ? "?" : ""}: ${valType};`);
    }
    inLines.push("}\n");
    out.push(inLines.join("\n"));

    const outLines = [`export interface ${cp}Output {`];
    for (const [k, fdef] of Object.entries(cdef.output)) {
      const ts = fieldToTsType(fdef, spec);
      const isOpt = fdef.optional === true || fdef.nullable === true;
      outLines.push(`  ${k}${isOpt ? "?" : ""}: ${isOpt ? `${ts} | null` : ts};`);
    }
    outLines.push("}\n");
    out.push(outLines.join("\n"));

    out.push(`export interface ${cp}Response {
  data: ${cp}Output;
  meta: {
    command: ${JSON.stringify(cname)};
    invalidates: string[];
  };
}
`);

    for (const [errCode, status] of Object.entries(cdef.errors)) {
      if (!emittedErrors.has(errCode)) {
        emittedErrors.set(errCode, status);
      }
    }
  }

  // Typed error classes
  for (const [errCode, status] of [...emittedErrors.entries()].sort((a, b) =>
    byCodeUnit(a[0], b[0]),
  )) {
    const clsName = errorClassName(errCode);
    out.push(`export class ${clsName} extends SrvDomainError {
  constructor(message = ${JSON.stringify(errCode)}) {
    super(${JSON.stringify(errCode)}, ${status}, message);
    this.name = ${JSON.stringify(clsName)};
  }
}
`);
  }

  // Event payload types
  for (const [evName, evDef] of Object.entries(spec.events ?? {})) {
    const lines = [`export interface ${evName}Payload {`];
    for (const [k, fdef] of Object.entries(evDef.payload)) {
      const ts = fieldToTsType(fdef, spec);
      const isOpt = fdef.optional === true || fdef.nullable === true;
      lines.push(`  ${k}${isOpt ? "?" : ""}: ${isOpt ? `${ts} | null` : ts};`);
    }
    lines.push("}\n");
    out.push(lines.join("\n"));
  }

  // Choice set key union
  if (spec.choice_sets && Object.keys(spec.choice_sets).length > 0) {
    const union = Object.keys(spec.choice_sets)
      .sort()
      .map((k) => JSON.stringify(k))
      .join(" | ");
    out.push(`export type ChoiceSetKey = ${union};\n`);
  }

  return out.join("\n");
}
