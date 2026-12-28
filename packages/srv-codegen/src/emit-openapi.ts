import type { SrvSpec } from "@srv/format";
import { fieldToJsonSchema } from "./util.js";

export function emitOpenApi(spec: SrvSpec): string {
  const paths: Record<string, unknown> = {
    "/v1/health": {
      get: {
        summary: "Health check",
        responses: {
          "200": { description: "Service is healthy" },
        },
      },
    },
  };

  for (const [vname, vdef] of Object.entries(spec.views).sort(([a], [b]) => a.localeCompare(b))) {
    const paramProps: Record<string, unknown> = {};
    const paramReq: string[] = [];
    for (const [pname, pdef] of Object.entries(vdef.params ?? {})) {
      paramProps[pname] = fieldToJsonSchema(pdef, spec);
      if (!pdef.optional && !pdef.nullable && pdef.default === undefined) paramReq.push(pname);
    }

    paths[`/v1/views/${vname}`] = {
      post: {
        operationId: `view_${vname}`,
        summary: `Query view ${vname} (from ${vdef.from})`,
        "x-srv-clients": vdef.clients,
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  params: {
                    type: "object",
                    properties: paramProps,
                    ...(paramReq.length > 0 ? { required: paramReq } : {}),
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
                  cursor: { type: "string" },
                  limit: {
                    type: "integer",
                    minimum: 1,
                    maximum: vdef.query_limits?.max_limit ?? 100,
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Paginated view response" },
          "401": { description: "Unauthorized (RFC 9457)" },
          "403": { description: "Forbidden / ClientNotAllowed (RFC 9457)" },
          "422": { description: "ValidationError (RFC 9457)" },
        },
      },
    };
  }

  for (const [cname, cdef] of Object.entries(spec.commands).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const inProps: Record<string, unknown> = {};
    const inReq: string[] = [];
    for (const [k, fdef] of Object.entries(cdef.input)) {
      inProps[k] = fieldToJsonSchema(fdef, spec);
      if (!fdef.optional && !fdef.nullable && fdef.default === undefined) inReq.push(k);
    }

    const outProps: Record<string, unknown> = {};
    for (const [k, fdef] of Object.entries(cdef.output)) {
      outProps[k] = fieldToJsonSchema(fdef, spec);
    }

    const responses: Record<string, unknown> = {
      "200": {
        description: "Command executed",
        headers: {
          "X-Srv-Invalidates": {
            description: "JSON array of invalidated view names",
            schema: { type: "string" },
          },
          "Idempotent-Replayed": {
            description: "true when response was replayed from idempotency cache",
            schema: { type: "string" },
          },
        },
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                data: { type: "object", properties: outProps },
                meta: {
                  type: "object",
                  properties: {
                    command: { type: "string", const: cname },
                    invalidates: { type: "array", items: { type: "string" } },
                  },
                },
              },
            },
          },
        },
      },
      "400": { description: "MissingIdempotencyKey / InvalidIdempotencyKey (RFC 9457)" },
      "401": { description: "Unauthorized (RFC 9457)" },
      "403": { description: "Forbidden / ClientNotAllowed (RFC 9457)" },
      "409": { description: "IdempotencyConflict / VersionConflict / domain conflict (RFC 9457)" },
      "422": { description: "ValidationError / IdempotencyKeyReused (RFC 9457)" },
    };

    for (const [errCode, status] of Object.entries(cdef.errors)) {
      const s = String(status);
      if (!(s in responses)) {
        responses[s] = { description: `${errCode} (RFC 9457)` };
      }
    }

    paths[`/v1/commands/${cname}`] = {
      post: {
        operationId: `command_${cname}`,
        summary: `Execute command ${cname}`,
        "x-srv-clients": cdef.clients,
        "x-srv-idempotency": cdef.idempotency,
        parameters:
          cdef.idempotency !== "none"
            ? [
                {
                  name: "Idempotency-Key",
                  in: "header",
                  required: cdef.idempotency === "required",
                  schema: { type: "string" },
                },
              ]
            : [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: inProps,
                ...(inReq.length > 0 ? { required: inReq } : {}),
              },
            },
          },
        },
        responses,
      },
    };
  }

  const doc = {
    openapi: "3.1.0",
    info: {
      title: spec.service.name,
      version: spec.service.version,
      "x-srv-format": spec.format,
      "x-srv-service-id": spec.service.id,
    },
    paths,
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
