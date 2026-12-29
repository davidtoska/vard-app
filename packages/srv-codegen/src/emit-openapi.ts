import {
  SRV_OPTION_ENTITY,
  SRV_OPTION_FIELDS,
  type SrvSpec,
  type ViewIncludeDef,
} from "@srv/format";
import { byCodeUnit, fieldToJsonSchema } from "./util.js";

function problemResponseRef(description: string) {
  return {
    description,
    content: {
      "application/problem+json": {
        schema: { $ref: "#/components/schemas/ProblemDetails" },
      },
    },
  };
}

function buildIncludeJsonSchema(
  spec: SrvSpec,
  targetEntityName: string,
  incDef: ViewIncludeDef,
): Record<string, unknown> {
  const isOpt = targetEntityName === SRV_OPTION_ENTITY;
  const fields = isOpt ? SRV_OPTION_FIELDS : (spec.entities[targetEntityName]?.fields ?? {});
  const fieldPolicies = isOpt ? {} : (spec.entities[targetEntityName]?.visibility.fields ?? {});

  const props: Record<string, unknown> = {};
  const required: string[] = [];

  for (const fname of incDef.fields) {
    const fdef = fields[fname];
    if (!fdef) continue;
    props[fname] = fieldToJsonSchema(fdef, spec);
    if (!Object.hasOwn(fieldPolicies, fname)) {
      required.push(fname);
    }
  }

  if (!isOpt && incDef.include) {
    const targetEnt = spec.entities[targetEntityName];
    for (const [subRelName, subInc] of Object.entries(incDef.include)) {
      const subRel = targetEnt?.relations?.[subRelName];
      if (!subRel) continue;
      const subSchema = buildIncludeJsonSchema(spec, subRel.target, subInc);
      props[subRelName] =
        subRel.kind === "has_many"
          ? { type: "array", items: subSchema }
          : { anyOf: [subSchema, { type: "null" }] };
      required.push(subRelName);
    }
  }

  return {
    type: "object",
    additionalProperties: false,
    properties: props,
    ...(required.length > 0 ? { required } : {}),
  };
}

function buildSecuritySchemes(spec: SrvSpec): Record<string, unknown> {
  const schemes: Record<string, unknown> = {};
  const auths = new Set(Object.values(spec.clients).map((c) => c.auth));
  if (auths.has("session")) {
    schemes.sessionAuth = {
      type: "apiKey",
      in: "header",
      name: "x-session-token",
    };
  }
  if (auths.has("bearer")) {
    schemes.bearerAuth = {
      type: "http",
      scheme: "bearer",
    };
  }
  if (auths.has("api_key")) {
    schemes.apiKeyAuth = {
      type: "apiKey",
      in: "header",
      name: "x-api-key",
    };
  }
  return schemes;
}

const SECURITY_SCHEME_NAMES: Record<string, string> = {
  session: "sessionAuth",
  bearer: "bearerAuth",
  api_key: "apiKeyAuth",
};

/** One alternative per auth method of the allowed clients; {} means no credentials are needed. */
function buildSecurity(spec: SrvSpec, clients: string[]): Array<Record<string, string[]>> {
  const auths = new Set(clients.map((cid) => spec.clients[cid]?.auth ?? "none"));
  return [...auths].sort(byCodeUnit).map((auth) => {
    const scheme = SECURITY_SCHEME_NAMES[auth];
    return scheme ? { [scheme]: [] } : {};
  });
}

export function emitOpenApi(spec: SrvSpec): string {
  const paths: Record<string, unknown> = {
    "/v1/health": {
      get: {
        summary: "Health check",
        responses: {
          "200": {
            description: "Service is healthy",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    status: { type: "string", const: "ok" },
                    service: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        name: { type: "string" },
                        version: { type: "string" },
                      },
                      required: ["id", "name", "version"],
                    },
                  },
                  required: ["status", "service"],
                },
              },
            },
          },
        },
      },
    },
  };

  for (const [vname, vdef] of Object.entries(spec.views).sort(([a], [b]) => byCodeUnit(a, b))) {
    const fromEnt = spec.entities[vdef.from]!;
    const fieldPolicies = fromEnt.visibility.fields ?? {};
    const paramProps: Record<string, unknown> = {};
    const paramReq: string[] = [];
    for (const [pname, pdef] of Object.entries(vdef.params ?? {})) {
      paramProps[pname] = fieldToJsonSchema(pdef, spec);
      if (!pdef.optional && !pdef.nullable && pdef.default === undefined) paramReq.push(pname);
    }

    const itemProps: Record<string, unknown> = {};
    const itemReq: string[] = [];
    for (const fname of vdef.fields) {
      const fdef = fromEnt.fields[fname];
      if (!fdef) continue;
      itemProps[fname] = fieldToJsonSchema(fdef, spec);
      if (!Object.hasOwn(fieldPolicies, fname)) {
        itemReq.push(fname);
      }
    }
    for (const [relName, incDef] of Object.entries(vdef.include ?? {})) {
      const rel = fromEnt.relations?.[relName];
      if (!rel) continue;
      const incSchema = buildIncludeJsonSchema(spec, rel.target, incDef);
      itemProps[relName] =
        rel.kind === "has_many"
          ? { type: "array", items: incSchema }
          : { anyOf: [incSchema, { type: "null" }] };
      itemReq.push(relName);
    }

    const hasRequiredParams = paramReq.length > 0;
    const maxLimit = (vdef.query_limits ?? fromEnt.query_limits)?.max_limit ?? 100;

    paths[`/v1/views/${vname}`] = {
      post: {
        operationId: `view_${vname}`,
        summary: `Query view ${vname} (from ${vdef.from})`,
        ...(vdef.description ? { description: vdef.description } : {}),
        "x-srv-clients": vdef.clients,
        security: buildSecurity(spec, vdef.clients),
        requestBody: {
          required: hasRequiredParams,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  params: {
                    type: "object",
                    additionalProperties: false,
                    properties: paramProps,
                    ...(hasRequiredParams ? { required: paramReq } : {}),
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
                    maximum: maxLimit,
                  },
                },
                ...(hasRequiredParams ? { required: ["params"] } : {}),
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Paginated view response",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    items: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: itemProps,
                        ...(itemReq.length > 0 ? { required: itemReq } : {}),
                      },
                    },
                    page_info: {
                      type: "object",
                      properties: {
                        has_more: { type: "boolean" },
                        next_cursor: { type: ["string", "null"] },
                      },
                      required: ["has_more", "next_cursor"],
                    },
                  },
                  required: ["items", "page_info"],
                },
              },
            },
          },
          "401": problemResponseRef("Unauthorized (RFC 9457)"),
          "403": problemResponseRef("Forbidden / ClientNotAllowed (RFC 9457)"),
          "422": problemResponseRef("ValidationError (RFC 9457)"),
        },
      },
    };
  }

  for (const [cname, cdef] of Object.entries(spec.commands).sort(([a], [b]) => byCodeUnit(a, b))) {
    const inProps: Record<string, unknown> = {};
    const inReq: string[] = [];
    for (const [k, fdef] of Object.entries(cdef.input)) {
      inProps[k] = fieldToJsonSchema(fdef, spec);
      if (!fdef.optional && !fdef.nullable && fdef.default === undefined) inReq.push(k);
    }

    const outProps: Record<string, unknown> = {};
    const outReq: string[] = [];
    for (const [k, fdef] of Object.entries(cdef.output)) {
      outProps[k] = fieldToJsonSchema(fdef, spec);
      if (!fdef.optional && !fdef.nullable) outReq.push(k);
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
                data: {
                  type: "object",
                  properties: outProps,
                  ...(outReq.length > 0 ? { required: outReq } : {}),
                },
                meta: {
                  type: "object",
                  properties: {
                    command: { type: "string", const: cname },
                    invalidates: { type: "array", items: { type: "string" } },
                  },
                  required: ["command", "invalidates"],
                },
              },
              required: ["data", "meta"],
            },
          },
        },
      },
      "400": problemResponseRef("MissingIdempotencyKey / InvalidIdempotencyKey (RFC 9457)"),
      "401": problemResponseRef("Unauthorized (RFC 9457)"),
      "403": problemResponseRef("Forbidden / ClientNotAllowed (RFC 9457)"),
      "409": problemResponseRef(
        "IdempotencyConflict / VersionConflict / UniqueConflict / domain conflict (RFC 9457)",
      ),
      "422": problemResponseRef(
        "ValidationError / IdempotencyKeyReused / InvariantViolation / ForeignKeyViolation (RFC 9457)",
      ),
    };

    for (const [errCode, status] of Object.entries(cdef.errors)) {
      const s = String(status);
      if (!Object.hasOwn(responses, s)) {
        responses[s] = problemResponseRef(`${errCode} (RFC 9457)`);
      }
    }

    paths[`/v1/commands/${cname}`] = {
      post: {
        operationId: `command_${cname}`,
        summary: `Execute command ${cname}`,
        ...(cdef.description ? { description: cdef.description } : {}),
        "x-srv-clients": cdef.clients,
        security: buildSecurity(spec, cdef.clients),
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
                additionalProperties: false,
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

  // Built-in dynamic choice_sets (_srv_options) endpoints when choice_sets exist
  if (spec.choice_sets && Object.keys(spec.choice_sets).length > 0) {
    const choiceSetKeys = Object.keys(spec.choice_sets).sort();
    paths["/v1/system/options/{set_key}"] = {
      get: {
        operationId: "options_list",
        summary: "List options in a dynamic choice set",
        parameters: [
          {
            name: "set_key",
            in: "path",
            required: true,
            schema: { type: "string", enum: choiceSetKeys },
          },
          {
            name: "include_archived",
            in: "query",
            required: false,
            schema: { type: "boolean" },
          },
        ],
        responses: {
          "200": {
            description: "List of options",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    items: {
                      type: "array",
                      items: { $ref: "#/components/schemas/SrvOption" },
                    },
                  },
                  required: ["items"],
                },
              },
            },
          },
          "401": problemResponseRef("Unauthorized (RFC 9457)"),
          "403": problemResponseRef("Forbidden / ClientNotAllowed (RFC 9457)"),
          "404": problemResponseRef("ChoiceSetNotFound (RFC 9457)"),
        },
      },
    };
    paths["/v1/system/options/create"] = {
      post: {
        operationId: "options_create",
        summary: "Create a new option in a choice set",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  set_key: { type: "string", enum: choiceSetKeys },
                  key: { type: "string" },
                  label: { type: "string" },
                  color: { type: ["string", "null"] },
                  sort_order: { type: "integer" },
                },
                required: ["set_key", "key", "label"],
              },
            },
          },
        },
        responses: {
          "201": {
            description: "Option created",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SrvOption" },
              },
            },
          },
          "401": problemResponseRef("Unauthorized (RFC 9457)"),
          "403": problemResponseRef("Forbidden (RFC 9457)"),
          "409": problemResponseRef("OptionExists (RFC 9457)"),
          "422": problemResponseRef("ValidationError (RFC 9457)"),
        },
      },
    };
    paths["/v1/system/options/update"] = {
      post: {
        operationId: "options_update",
        summary: "Update an option in a choice set",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  id: { type: "string", format: "uuid" },
                  label: { type: "string" },
                  color: { type: ["string", "null"] },
                  sort_order: { type: "integer" },
                },
                required: ["id"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Option updated",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SrvOption" },
              },
            },
          },
          "401": problemResponseRef("Unauthorized (RFC 9457)"),
          "403": problemResponseRef("Forbidden (RFC 9457)"),
          "404": problemResponseRef("OptionNotFound (RFC 9457)"),
        },
      },
    };
    paths["/v1/system/options/reorder"] = {
      post: {
        operationId: "options_reorder",
        summary: "Reorder options in a choice set",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  set_key: { type: "string", enum: choiceSetKeys },
                  ordered_ids: { type: "array", items: { type: "string", format: "uuid" } },
                },
                required: ["set_key", "ordered_ids"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Options reordered",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                    set_key: { type: "string" },
                    ordered_ids: { type: "array", items: { type: "string" } },
                  },
                  required: ["ok", "set_key", "ordered_ids"],
                },
              },
            },
          },
          "401": problemResponseRef("Unauthorized (RFC 9457)"),
          "403": problemResponseRef("Forbidden (RFC 9457)"),
          "404": problemResponseRef("ChoiceSetNotFound (RFC 9457)"),
        },
      },
    };
    paths["/v1/system/options/archive"] = {
      post: {
        operationId: "options_archive",
        summary: "Soft-archive an option in a choice set",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  id: { type: "string", format: "uuid" },
                },
                required: ["id"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Option archived",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    id: { type: "string", format: "uuid" },
                    set_key: { type: "string" },
                    active: { type: "boolean", const: false },
                  },
                  required: ["id", "set_key", "active"],
                },
              },
            },
          },
          "401": problemResponseRef("Unauthorized (RFC 9457)"),
          "403": problemResponseRef("Forbidden (RFC 9457)"),
          "404": problemResponseRef("OptionNotFound (RFC 9457)"),
        },
      },
    };
  }

  const components: Record<string, unknown> = {
    securitySchemes: buildSecuritySchemes(spec),
    schemas: {
      ProblemDetails: {
        type: "object",
        properties: {
          type: { type: "string", format: "uri" },
          title: { type: "string" },
          status: { type: "integer" },
          detail: { type: "string" },
          code: { type: "string" },
          errors: {
            type: "array",
            items: {
              type: "object",
              properties: {
                field: { type: "string" },
                message: { type: "string" },
              },
              required: ["field", "message"],
            },
          },
          error_id: { type: "string", format: "uuid" },
        },
        required: ["type", "title", "status", "detail", "code"],
      },
      ...(spec.choice_sets && Object.keys(spec.choice_sets).length > 0
        ? {
            SrvOption: {
              type: "object",
              properties: {
                id: { type: "string", format: "uuid" },
                set_key: { type: "string" },
                key: { type: "string" },
                label: { type: "string" },
                color: { type: ["string", "null"] },
                sort_order: { type: "integer" },
                active: { type: "boolean" },
                created_at: { type: "string", format: "date-time" },
                updated_at: { type: "string", format: "date-time" },
              },
              required: ["id", "set_key", "key", "label", "sort_order", "active"],
            },
          }
        : {}),
    },
  };

  const doc = {
    openapi: "3.1.0",
    info: {
      title: spec.service.name,
      version: spec.service.version,
      ...(spec.service.description ? { description: spec.service.description } : {}),
      "x-srv-format": spec.format,
      "x-srv-service-id": spec.service.id,
    },
    components,
    paths,
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
