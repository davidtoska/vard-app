import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type SrvSpec, validateSpec } from "@srv/format";
import { generateDDL, type SqlDialect } from "@srv/sql";
import { emitClientSdk } from "./emit-clients.js";
import { emitHandlers } from "./emit-handlers.js";
import { emitMcpManifest } from "./emit-mcp.js";
import { emitOpenApi } from "./emit-openapi.js";
import { emitRouter } from "./emit-router.js";
import { emitTesting } from "./emit-testing.js";
import { emitTypes } from "./emit-types.js";
import { emitViews } from "./emit-views.js";

export interface GenerateOptions {
  dialect?: SqlDialect;
}

export function generateAll(spec: SrvSpec, opts: GenerateOptions = {}): Map<string, string> {
  const validation = validateSpec(spec);
  if (!validation.valid) {
    const details = validation.errors.map((e) => `${e.path}: [${e.code}] ${e.message}`).join("\n");
    throw new Error(`Cannot generate code from invalid srv/1 spec:\n${details}`);
  }

  const dialect: SqlDialect = opts.dialect ?? "postgres";
  const files = new Map<string, string>();

  files.set("schema.sql", generateDDL(spec, dialect));
  files.set("schema.postgres.sql", generateDDL(spec, "postgres"));
  files.set("schema.sqlite.sql", generateDDL(spec, "sqlite"));
  files.set("types.ts", emitTypes(spec));
  files.set("views.ts", emitViews(spec));
  files.set("handlers.ts", emitHandlers(spec));
  files.set("router.ts", emitRouter(spec));
  files.set("testing.ts", emitTesting(spec));

  for (const clientId of Object.keys(spec.clients).sort()) {
    files.set(`clients/${clientId}.ts`, emitClientSdk(spec, clientId));
  }

  files.set("contracts/openapi.json", emitOpenApi(spec));
  files.set("contracts/mcp.json", emitMcpManifest(spec));

  return files;
}

/**
 * Writes generated artifacts cleanly to outDir (strict Generation Gap: never touches src/).
 */
export function writeGeneratedFiles(
  spec: SrvSpec,
  outDir: string,
  opts: GenerateOptions = {},
): string[] {
  const files = generateAll(spec, opts);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const written: string[] = [];
  for (const [relPath, content] of files) {
    const fullPath = join(outDir, relPath);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content, "utf8");
    written.push(relPath);
  }
  return written;
}
