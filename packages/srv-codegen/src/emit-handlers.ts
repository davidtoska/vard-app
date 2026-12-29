import type { CommandDef, SrvSpec } from "@srv/format";
import { docComment, fieldToTsType, GENERATED_HEADER, pascalCase } from "./util.js";

function portInterfaceName(name: string): string {
  return name.endsWith("Port") ? name : `${name}Port`;
}

function handlerDoc(cdef: CommandDef): string {
  const text = cdef.description?.split(/\r\n|\r|\n/) ?? [];
  const notes = cdef.handler_notes ?? [];
  const gap = text.length > 0 && notes.length > 0 ? [""] : [];
  return docComment([...text, ...gap, ...notes]);
}

export function emitHandlers(spec: SrvSpec): string {
  const typeImports = new Set<string>(["Actor"]);
  for (const ename of Object.keys(spec.entities)) typeImports.add(`${ename}Row`);
  for (const cname of Object.keys(spec.commands)) {
    const cp = pascalCase(cname);
    typeImports.add(`${cp}Input`);
    typeImports.add(`${cp}Output`);
  }
  for (const evName of Object.keys(spec.events ?? {})) typeImports.add(`${evName}Payload`);
  for (const portDef of Object.values(spec.ports ?? {})) {
    for (const mdef of Object.values(portDef.methods)) {
      for (const f of [...Object.values(mdef.input), ...Object.values(mdef.output)]) {
        if (spec.types && Object.hasOwn(spec.types, f.type)) {
          typeImports.add(f.type);
        }
      }
    }
  }

  const out: string[] = [
    GENERATED_HEADER,
    `import type { ${[...typeImports].sort().join(", ")} } from "./types.js";\n`,
    `export interface FindManyOptions<Row> {
  orderBy?: Array<{ field: keyof Row & string; dir: "asc" | "desc" }>;
  limit?: number;
}

export interface ReadRepo<Row> {
  findByIdForUpdate(id: string): Promise<Row | null>;
  findById(id: string): Promise<Row | null>;
  findOne(where: Partial<Row>): Promise<Row | null>;
  findMany(where?: Partial<Row>, opts?: FindManyOptions<Row>): Promise<Row[]>;
  count(where?: Partial<Row>): Promise<number>;
  exists(where: Partial<Row>): Promise<boolean>;
}

export interface ReadWriteRepo<Row> extends ReadRepo<Row> {
  insert(data: Partial<Row>): Promise<Row>;
  update(id: string, patch: Partial<Row>, opts?: { expectedVersion?: number }): Promise<Row>;
  delete(id: string): Promise<void>;
}
`,
  ];

  // Port interfaces
  for (const [portName, portDef] of Object.entries(spec.ports ?? {})) {
    const lines = [`export interface ${portInterfaceName(portName)} {`];
    for (const [mname, mdef] of Object.entries(portDef.methods)) {
      const inFields = Object.entries(mdef.input)
        .map(([k, f]) => {
          const base = fieldToTsType(f, spec);
          const isOpt = f.optional === true || f.nullable === true;
          return `${k}${isOpt ? "?" : ""}: ${isOpt ? `${base} | null` : base}`;
        })
        .join("; ");
      const outFields = Object.entries(mdef.output)
        .map(([k, f]) => {
          const base = fieldToTsType(f, spec);
          const isOpt = f.optional === true || f.nullable === true;
          return `${k}${isOpt ? "?" : ""}: ${isOpt ? `${base} | null` : base}`;
        })
        .join("; ");
      lines.push(`  ${mname}(input: { ${inFields} }): Promise<{ ${outFields} }>;`);
    }
    lines.push("}\n");
    out.push(lines.join("\n"));
  }

  // Command contexts & handler types (strictly capability-sandboxed!)
  const handlerEntries: string[] = [];
  for (const [cname, cdef] of Object.entries(spec.commands)) {
    const cp = pascalCase(cname);
    const clientUnion = cdef.clients.map((c) => JSON.stringify(c)).join(" | ") || "never";
    const lines = [`export interface ${cp}Context {`];
    lines.push("  actor: Actor;");
    lines.push(`  client: ${clientUnion};`);

    if (cdef.target) {
      lines.push("  target: {");
      lines.push(`    ${cdef.target.name}: ${cdef.target.entity}Row;`);
      lines.push("  };");
    }

    const writeSet = new Set(cdef.writes);
    const txEntities = new Set([...cdef.reads, ...cdef.writes]);
    if (txEntities.size > 0) {
      lines.push("  tx: {");
      for (const ename of [...txEntities].sort()) {
        const repoType = writeSet.has(ename)
          ? `ReadWriteRepo<${ename}Row>`
          : `ReadRepo<${ename}Row>`;
        lines.push(`    ${ename}: ${repoType};`);
      }
      lines.push("  };");
    } else {
      lines.push("  tx: Record<string, never>;");
    }

    if (cdef.emits.length > 0) {
      lines.push("  emit: {");
      for (const evName of [...cdef.emits].sort()) {
        lines.push(`    ${evName}(payload: ${evName}Payload): Promise<void>;`);
      }
      lines.push("  };");
    } else {
      lines.push("  emit: Record<string, never>;");
    }

    if (cdef.uses_ports && cdef.uses_ports.length > 0) {
      lines.push("  ports: {");
      for (const pName of [...cdef.uses_ports].sort()) {
        lines.push(`    ${pName}: ${portInterfaceName(pName)};`);
      }
      lines.push("  };");
    }

    lines.push("}\n");
    out.push(lines.join("\n"));

    out.push(`${handlerDoc(cdef)}export type ${cp}Handler = (
  input: ${cp}Input,
  ctx: ${cp}Context,
) => Promise<${cp}Output>;
`);
    handlerEntries.push(`  ${cname}: ${cp}Handler;`);
  }

  out.push(`export interface CommandHandlers {\n${handlerEntries.join("\n")}\n}\n`);

  if (spec.ports && Object.keys(spec.ports).length > 0) {
    const portEntries = Object.keys(spec.ports)
      .sort()
      .map((p) => `  ${p}: ${portInterfaceName(p)};`);
    out.push(`export interface ServicePorts {\n${portEntries.join("\n")}\n}\n`);
  }

  return out.join("\n");
}
