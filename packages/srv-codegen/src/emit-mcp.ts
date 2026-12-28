import type { SrvSpec } from "@srv/format";
import { fieldToJsonSchema } from "./util.js";

export function emitMcpManifest(spec: SrvSpec): string {
  const agentClients = new Set(
    Object.entries(spec.clients)
      .filter(([, c]) => c.actor_kind === "agent")
      .map(([cid]) => cid),
  );

  const tools: Array<Record<string, unknown>> = [];

  for (const [vname, vdef] of Object.entries(spec.views).sort(([a], [b]) => a.localeCompare(b))) {
    if (!vdef.clients.some((c) => agentClients.has(c))) continue;
    const paramProps: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [pname, pdef] of Object.entries(vdef.params ?? {})) {
      paramProps[pname] = fieldToJsonSchema(pdef, spec);
      if (!pdef.optional && !pdef.nullable && pdef.default === undefined) required.push(pname);
    }
    tools.push({
      name: vname,
      kind: "view",
      description: `Read data view "${vname}" from entity "${vdef.from}".`,
      endpoint: `/v1/views/${vname}`,
      inputSchema: {
        type: "object",
        properties: {
          params: {
            type: "object",
            properties: paramProps,
            ...(required.length > 0 ? { required } : {}),
          },
          sort_by: {
            type: "array",
            items: {
              type: "object",
              properties: {
                field: { type: "string", enum: vdef.sort_by ?? ["id"] },
                dir: { type: "string", enum: ["asc", "desc"] },
              },
              required: ["field", "dir"],
            },
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: vdef.query_limits?.max_limit ?? 100,
          },
          cursor: { type: "string" },
        },
        ...(required.length > 0 ? { required: ["params"] } : {}),
      },
    });
  }

  for (const [cname, cdef] of Object.entries(spec.commands).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (!cdef.clients.some((c) => agentClients.has(c))) continue;
    const props: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [k, fdef] of Object.entries(cdef.input)) {
      props[k] = fieldToJsonSchema(fdef, spec);
      if (!fdef.optional && !fdef.nullable && fdef.default === undefined) required.push(k);
    }
    tools.push({
      name: cname,
      kind: "command",
      description: `Execute command "${cname}".`,
      endpoint: `/v1/commands/${cname}`,
      idempotency: cdef.idempotency,
      inputSchema: {
        type: "object",
        properties: props,
        ...(required.length > 0 ? { required } : {}),
      },
    });
  }

  const manifest = {
    service: spec.service,
    format: spec.format,
    agent_clients: [...agentClients].sort(),
    tools,
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
