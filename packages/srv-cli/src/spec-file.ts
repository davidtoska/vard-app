import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Diagnostic, type SrvSpec, type ValidationResult, validateSpec } from "@srv/format";
import type { CliResult } from "./commands.js";

export type SpecFile = { ok: true; doc: unknown } | { ok: false; diagnostic: Diagnostic };

const problem = (code: string, message: string): Diagnostic => ({
  severity: "error",
  code,
  path: "$",
  message,
});

const text = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function parseSpecJson(label: string, read: () => string): SpecFile {
  let content: string;
  try {
    content = read();
  } catch (err) {
    return {
      ok: false,
      diagnostic: problem("FILE_NOT_FOUND", `Could not read ${label}: ${text(err)}`),
    };
  }
  try {
    return { ok: true, doc: JSON.parse(content) as unknown };
  } catch (err) {
    return { ok: false, diagnostic: problem("INVALID_JSON", `${label}: ${text(err)}`) };
  }
}

export function readSpecJson(path: string): SpecFile {
  const abs = resolve(path);
  if (!existsSync(abs)) {
    return { ok: false, diagnostic: problem("FILE_NOT_FOUND", `srv.json not found: ${abs}`) };
  }
  return parseSpecJson(abs, () => readFileSync(abs, "utf8"));
}

/** validateSpec, but a crash inside it is reported as a finding instead of a stack trace. */
export function validateDocument(doc: unknown): ValidationResult {
  try {
    return validateSpec(doc);
  } catch (err) {
    return { valid: false, errors: [problem("CHECK_FAILED", text(err))], warnings: [] };
  }
}

/** A file that could not be read. In --json mode stdout still gets exactly one JSON document. */
export function failure(diagnostic: Diagnostic, json = false): CliResult {
  return {
    ok: false,
    exitCode: 2,
    message: json
      ? JSON.stringify({ valid: false, errors: [diagnostic], warnings: [] }, null, 2)
      : diagnostic.message,
  };
}

export function loadValidSpec(
  file: SpecFile,
  json = false,
): { ok: true; spec: SrvSpec } | { ok: false; result: CliResult } {
  if (!file.ok) return { ok: false, result: failure(file.diagnostic, json) };
  const check = validateDocument(file.doc);
  if (check.valid) return { ok: true, spec: file.doc as SrvSpec };
  const lines = check.errors.map((e) => `  ERROR ${e.path} [${e.code}]: ${e.message}`);
  return {
    ok: false,
    result: {
      ok: false,
      exitCode: 1,
      message: json ? JSON.stringify(check, null, 2) : `Invalid spec:\n${lines.join("\n")}`,
    },
  };
}
