import type { SrvSpec } from "@srv/format";
import { GENERATED_HEADER, pascalCase } from "./util.js";

export function emitClientSdk(spec: SrvSpec, clientId: string): string {
  const allowedViews = Object.entries(spec.views)
    .filter(([, v]) => v.clients.includes(clientId))
    .sort(([a], [b]) => a.localeCompare(b));
  const allowedCommands = Object.entries(spec.commands)
    .filter(([, c]) => c.clients.includes(clientId))
    .sort(([a], [b]) => a.localeCompare(b));

  const hasChoiceSets = Boolean(spec.choice_sets && Object.keys(spec.choice_sets).length > 0);
  const isAnonClient = spec.clients[clientId]?.actor_kind === "anonymous";
  const typeImports = new Set<string>(
    hasChoiceSets ? ["ProblemDetails", "SrvOptionRow"] : ["ProblemDetails"],
  );
  for (const [vname] of allowedViews) {
    const vp = pascalCase(vname);
    typeImports.add(`${vp}Request`);
    typeImports.add(`${vp}Response`);
  }
  for (const [cname] of allowedCommands) {
    const cp = pascalCase(cname);
    typeImports.add(`${cp}Input`);
    typeImports.add(`${cp}Response`);
  }

  const factoryName = `create${pascalCase(clientId)}Client`;

  const viewMethods = allowedViews.map(([vname, vdef]) => {
    const vp = pascalCase(vname);
    const hasRequiredParams = Object.values(vdef.params ?? {}).some(
      (p) => !p.optional && !p.nullable && p.default === undefined,
    );
    const paramSig = hasRequiredParams
      ? `req: ${vp}Request, opts?: ViewCallOptions`
      : `req: ${vp}Request = {}, opts?: ViewCallOptions`;
    return `    ${vname}: (${paramSig}): Promise<${vp}Response> =>
      request<${vp}Response>("/v1/views/${vname}", { method: "POST", body: JSON.stringify(req), signal: opts?.signal }),`;
  });

  const commandMethods = allowedCommands.map(([cname, cdef]) => {
    const cp = pascalCase(cname);
    const usesIdem = cdef.idempotency !== "none";
    const idempotencyLine = usesIdem
      ? `\n      const idemKey = opts?.idempotencyKey ?? crypto.randomUUID();\n      headers["Idempotency-Key"] = \`"\${idemKey}"\`;`
      : "";
    return `    ${cname}: async (input: ${cp}Input, opts?: CommandCallOptions): Promise<${cp}Response> => {
      const headers: Record<string, string> = {};${idempotencyLine}
      return request<${cp}Response>(
        "/v1/commands/${cname}",
        { method: "POST", body: JSON.stringify(input), headers, signal: opts?.signal },
        true,
      );
    },`;
  });

  const optionsBlock = !hasChoiceSets
    ? ""
    : isAnonClient
      ? `
    options: {
      list: (setKey: string, includeArchived = false, opts?: ViewCallOptions): Promise<{ items: SrvOptionRow[] }> =>
        request<{ items: SrvOptionRow[] }>(
          \`/v1/system/options/\${encodeURIComponent(setKey)}\${includeArchived ? "?include_archived=true" : ""}\`,
          { method: "GET", signal: opts?.signal },
        ),
    },`
      : `
    options: {
      list: (setKey: string, includeArchived = false, opts?: ViewCallOptions): Promise<{ items: SrvOptionRow[] }> =>
        request<{ items: SrvOptionRow[] }>(
          \`/v1/system/options/\${encodeURIComponent(setKey)}\${includeArchived ? "?include_archived=true" : ""}\`,
          { method: "GET", signal: opts?.signal },
        ),
      create: (input: { set_key: string; key: string; label: string; color?: string | null; sort_order?: number }, opts?: ViewCallOptions): Promise<SrvOptionRow> =>
        request<SrvOptionRow>("/v1/system/options/create", { method: "POST", body: JSON.stringify(input), signal: opts?.signal }),
      update: (input: { id: string; label?: string; color?: string | null; sort_order?: number }, opts?: ViewCallOptions): Promise<SrvOptionRow> =>
        request<SrvOptionRow>("/v1/system/options/update", { method: "POST", body: JSON.stringify(input), signal: opts?.signal }),
      reorder: (input: { set_key: string; ordered_ids: string[] }, opts?: ViewCallOptions): Promise<{ ok: boolean }> =>
        request<{ ok: boolean }>("/v1/system/options/reorder", { method: "POST", body: JSON.stringify(input), signal: opts?.signal }),
      archive: (input: { id: string }, opts?: ViewCallOptions): Promise<{ id: string; set_key: string; active: boolean }> =>
        request<{ id: string; set_key: string; active: boolean }>("/v1/system/options/archive", {
          method: "POST",
          body: JSON.stringify(input),
          signal: opts?.signal,
        }),
    },`;

  return `${GENERATED_HEADER}import type { ${[...typeImports].sort().join(", ")} } from "../types.js";

export interface ClientConfig {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
  onInvalidate?: (viewNames: string[]) => void;
}

export interface ViewCallOptions {
  signal?: AbortSignal;
}

export interface CommandCallOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export class SrvClientError extends Error {
  public readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail);
    this.name = "SrvClientError";
    this.problem = problem;
  }
}

export function ${factoryName}(config: ClientConfig) {
  const fetchFn = config.fetch ?? globalThis.fetch;
  const baseUrl = config.baseUrl.replace(/\\/+$/, "");

  const request = async <T>(
    path: string,
    init: RequestInit,
    checkInvalidates = false,
  ): Promise<T> => {
    const extraHeaders = config.getHeaders ? await config.getHeaders() : {};
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...extraHeaders,
      ...(init.headers as Record<string, string> | undefined),
    };
    const res = await fetchFn(\`\${baseUrl}\${path}\`, { ...init, headers });
    if (!res.ok) {
      let problem: ProblemDetails;
      try {
        problem = (await res.json()) as ProblemDetails;
      } catch {
        problem = {
          type: "https://srv-dsl.dev/problems/HttpError",
          title: "HttpError",
          status: res.status,
          detail: res.statusText || "Request failed",
          code: "HttpError",
        };
      }
      throw new SrvClientError(problem);
    }
    const data = (await res.json()) as T;
    if (checkInvalidates && config.onInvalidate) {
      const hdr = res.headers.get("X-Srv-Invalidates");
      if (hdr) {
        try {
          const parsed = JSON.parse(hdr);
          if (Array.isArray(parsed) && parsed.length > 0) {
            config.onInvalidate(parsed.map(String));
          }
        } catch {
          // ignore malformed header
        }
      }
    }
    return data;
  };

  return {
    views: {
${viewMethods.join("\n")}
    },
    commands: {
${commandMethods.join("\n")}
    },${optionsBlock}
  };
}

export type ${pascalCase(clientId)}Client = ReturnType<typeof ${factoryName}>;
`;
}
