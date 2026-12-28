import { existsSync, mkdirSync, readFileSync, watch, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeGeneratedFiles } from "@srv/codegen";
import { diffSpecs, type SpecDiff, type SrvSpec, validateSpec } from "@srv/format";
import { desugarService, type ServiceDefinition } from "@srv/spec";
import type { SqlDialect } from "@srv/sql";

export interface CliResult {
  ok: boolean;
  exitCode: number;
  message?: string;
}

const STARTER_SPEC = `import { allow, command, defineService, entity, f, view } from "@srv/spec";

const Item = entity("Item", {
  fields: {
    title: f.string().length(1, 200),
    done: f.bool().default(false),
  },
  visibility: {
    row: allow.authenticated(),
  },
});

const listItems = view("listItems", {
  from: Item,
  access: allow.authenticated(),
  fields: ["id", "title", "done", "version", "created_at"],
  sort_by: ["created_at", "id"],
});

const createItem = command("createItem", {
  access: allow.role("member", "admin"),
  idempotency: "optional",
  input: { title: f.string().length(1, 200) },
  output: { item_id: f.uuid(), version: f.int() },
  writes: [Item],
});

export default defineService({
  service: { id: "acme.starter", name: "Starter Service", version: "1.0.0" },
  clients: {
    web: { label: "Web App", auth: "session", actor_kind: "user", default_exposed: true },
  },
  auth: {
    roles: ["viewer", "member", "admin"],
    default_role: "member",
  },
  entities: [Item],
  views: [listItems],
  commands: [createItem],
});
`;

const STARTER_AUTH = `import type { AuthResult } from "../gen/types.js";

export async function authenticate(req: Request): Promise<AuthResult | null> {
  const userId = req.headers.get("x-user-id");
  const role = (req.headers.get("x-user-role") ?? "member") as AuthResult["actor"]["role"];
  if (!userId) return null;
  return {
    actor: { id: userId, role, kind: "user" },
    clientId: "web",
    authMethod: "session",
  };
}
`;

const STARTER_HANDLER = `import type { CreateItemHandler } from "../../gen/handlers.js";

export const createItem: CreateItemHandler = async (input, ctx) => {
  const item = await ctx.tx.Item.insert({ title: input.title, done: false });
  return { item_id: item.id, version: item.version };
};
`;

const STARTER_SERVER = `import { createSqliteAdapter } from "@srv/sql";
import { createServer } from "../gen/router.js";
import { authenticate } from "./auth.js";
import { createItem } from "./handlers/createItem.js";

export function buildApp(dbPath = ":memory:") {
  const db = createSqliteAdapter(dbPath);
  return createServer({
    db,
    authenticate,
    handlers: { createItem },
  });
}
`;

const STARTER_AGENTS_MD = `# AGENTS.md — srv/1 Guardrails

This project uses \`srv/1\` (asymmetric CQRS, strict Generation Gap).

## Required Workflow
1. Edit only \`spec/service.spec.ts\` for schema, views, commands, and access rules.
2. Run \`srv build\` -> \`srv check --json\` -> \`srv gen\`.
3. When modifying an existing spec, run \`srv diff old.srv.json dist/srv.json --fail-on-security-review\`.
   Any \`AGENT_EXPOSED\`, \`PUBLIC_ACCESS_ADDED\`, \`AUTH_METHOD_WEAKENED\`, \`CHOICE_SET_ROLES_WIDENED\`, or \`POLICY_WIDENED\` change requires human approval.
4. Write or update business logic ONLY in \`src/handlers/*.ts\`.
5. Test handlers through the real 10-step pipeline using \`createTestHarness\` from \`gen/testing.ts\` (no mocks).
6. Verify with \`tsc --noEmit\`, \`srv test-auth dist/srv.json --snapshot srv.auth-matrix.snap.json\`, and your test suite.

## Forbidden Without Explicit Human Approval
- Do NOT edit files inside \`gen/\` or \`dist/srv.json\` manually (auto-generated).
- Do NOT modify \`src/auth.ts\` or disable client/actor checks.
- Do NOT run \`srv test-auth --update-snapshot\` without showing the matrix diff to a human.
- Do NOT bypass \`ctx.tx\` / \`ctx.emit\` with raw SQL strings.

## The 8 Golden Conventions
1. Naming: \`PascalCase\` entities/types, \`camelCase\` views/commands, \`snake_case\` fields/params.
2. Implicit system fields: \`id\` (UUIDv7), \`created_at\`, \`updated_at\`, \`version\` (\`optimistic_lock: true\`), \`created_by_id\`.
3. Built-in \`User\` entity with default \`email\` visibility (self or admin).
4. Foreign keys: \`<name>_id: f.ref("Entity")\` auto-creates column, FK, index, and relation \`<name>\`.
5. Dynamic UI choices: \`<name>_id: f.choice("set_key")\` uses \`_srv_options\` with soft archiving.
6. 7 access patterns: \`allow.public()\`, \`allow.authenticated()\`, \`allow.self()\`, \`allow.owner(field?)\`, \`allow.role(...roles)\`, \`allow.any/all(...)\`, \`allow.where(...)\` / \`forbid.where(...)\` (Cedar default-deny).
7. Safe defaults: omitting \`clients\` includes only \`default_exposed: true\`; agent clients require explicit opt-in.
8. Auto-derived invalidation: declare \`writes: [Entity]\` and \`derived.invalidation_map\` is computed automatically.
`;

export function runInit(targetDir: string): CliResult {
  const root = resolve(targetDir);
  mkdirSync(join(root, "spec"), { recursive: true });
  mkdirSync(join(root, "src", "handlers"), { recursive: true });
  mkdirSync(join(root, "dist"), { recursive: true });

  const writeIfMissing = (rel: string, content: string) => {
    const full = join(root, rel);
    if (!existsSync(full)) {
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, "utf8");
    }
  };

  writeIfMissing("spec/service.spec.ts", STARTER_SPEC);
  writeIfMissing("src/auth.ts", STARTER_AUTH);
  writeIfMissing("src/handlers/createItem.ts", STARTER_HANDLER);
  writeIfMissing("src/server.ts", STARTER_SERVER);
  writeIfMissing("AGENTS.md", STARTER_AGENTS_MD);

  return { ok: true, exitCode: 0, message: `Initialized srv/1 project in ${root}` };
}

export async function runBuild(
  specPath: string,
  outPath: string,
): Promise<{ result: CliResult; spec?: SrvSpec }> {
  const absSpec = resolve(specPath);
  if (!existsSync(absSpec)) {
    return { result: { ok: false, exitCode: 1, message: `Spec file not found: ${absSpec}` } };
  }

  // Cache-bust query ensures watch mode always reloads fresh spec edits
  const url = `${pathToFileURL(absSpec).href}?t=${Date.now()}`;
  const mod = (await import(url)) as { default?: ServiceDefinition | SrvSpec };
  if (!mod.default) {
    return {
      result: {
        ok: false,
        exitCode: 1,
        message: `Spec file must export a default defineService(...) value.`,
      },
    };
  }

  let spec: SrvSpec;
  try {
    spec = desugarService(mod.default);
  } catch (err) {
    return {
      result: {
        ok: false,
        exitCode: 1,
        message: `Build failed: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
  const validation = validateSpec(spec);
  if (!validation.valid) {
    const warnLines = validation.warnings.map((w) => `  WARN  ${w.path} [${w.code}]: ${w.message}`);
    const errLines = validation.errors.map((e) => `  ERROR ${e.path} [${e.code}]: ${e.message}`);
    return {
      result: {
        ok: false,
        exitCode: 1,
        message: `Validation failed with ${validation.errors.length} error(s):\n${[...warnLines, ...errLines].join("\n")}`,
      },
    };
  }

  const absOut = resolve(outPath);
  mkdirSync(dirname(absOut), { recursive: true });
  writeFileSync(absOut, `${JSON.stringify(spec, null, 2)}\n`, "utf8");

  const warnLines = validation.warnings.map((w) => `  WARN  ${w.path} [${w.code}]: ${w.message}`);
  const warnNote =
    validation.warnings.length > 0 ? ` (${validation.warnings.length} warning(s))` : "";
  const msg = `Built ${absOut}${warnNote}`;
  return {
    result: {
      ok: true,
      exitCode: 0,
      message: warnLines.length > 0 ? `${msg}\n${warnLines.join("\n")}` : msg,
    },
    spec,
  };
}

export interface CheckOptions {
  json?: boolean;
}

export function runCheck(specJsonPath: string, opts: CheckOptions = {}): CliResult {
  const absPath = resolve(specJsonPath);
  if (!existsSync(absPath)) {
    const msg = `srv.json not found: ${absPath}`;
    return {
      ok: false,
      exitCode: 1,
      message: opts.json
        ? JSON.stringify(
            { valid: false, errors: [{ code: "FILE_NOT_FOUND", message: msg }], warnings: [] },
            null,
            2,
          )
        : msg,
    };
  }
  const raw = JSON.parse(readFileSync(absPath, "utf8")) as unknown;
  const res = validateSpec(raw);
  if (opts.json) {
    return {
      ok: res.valid,
      exitCode: res.valid ? 0 : 1,
      message: JSON.stringify(res, null, 2),
    };
  }
  const lines: string[] = [];
  for (const w of res.warnings) {
    lines.push(`  WARN  ${w.path} [${w.code}]: ${w.message}`);
  }
  for (const e of res.errors) {
    lines.push(`  ERROR ${e.path} [${e.code}]: ${e.message}`);
  }
  if (!res.valid) {
    return {
      ok: false,
      exitCode: 1,
      message: `Check failed (${res.errors.length} error(s), ${res.warnings.length} warning(s)):\n${lines.join("\n")}`,
    };
  }
  const summary = `Check passed: 0 errors, ${res.warnings.length} warning(s).`;
  return {
    ok: true,
    exitCode: 0,
    message: lines.length > 0 ? `${summary}\n${lines.join("\n")}` : summary,
  };
}

export interface DiffOptions {
  json?: boolean;
  allowDestructive?: boolean;
  failOnBreaking?: boolean;
  failOnSecurityReview?: boolean;
}

export function runDiff(
  oldPath: string,
  newPath: string,
  opts: DiffOptions = {},
): { result: CliResult; diff?: SpecDiff } {
  const oldSpec = JSON.parse(readFileSync(resolve(oldPath), "utf8")) as SrvSpec;
  const newSpec = JSON.parse(readFileSync(resolve(newPath), "utf8")) as SrvSpec;
  const diff = diffSpecs(oldSpec, newSpec);

  const shouldFail =
    (diff.hasDestructiveDbChanges && !opts.allowDestructive) ||
    (diff.hasBreakingContractChanges && Boolean(opts.failOnBreaking)) ||
    (diff.hasSecurityReviewChanges && Boolean(opts.failOnSecurityReview));

  if (opts.json) {
    return {
      result: {
        ok: !shouldFail,
        exitCode: shouldFail ? 1 : 0,
        message: JSON.stringify(diff, null, 2),
      },
      diff,
    };
  }

  const lines: string[] = [];
  lines.push(`Database changes (${diff.dbChanges.length}):`);
  for (const c of diff.dbChanges) {
    const tag = c.destructive ? "DESTRUCTIVE" : "SAFE";
    lines.push(
      `  [${tag}] ${c.kind} ${c.entity}${c.field ? `.${c.field}` : ""}${c.from ? ` (from ${c.from})` : ""}`,
    );
    if (c.note) lines.push(`          ${c.note}`);
  }
  lines.push(`Contract changes (${diff.contractChanges.length}):`);
  for (const c of diff.contractChanges) {
    const tag = c.breaking ? "BREAKING" : c.securityReviewRequired ? "SEC-REVIEW" : "COMPAT";
    lines.push(`  [${tag}] ${c.kind} ${c.target}${c.field ? `.${c.field}` : ""}`);
    if (c.note) lines.push(`          ${c.note}`);
  }

  return {
    result: { ok: !shouldFail, exitCode: shouldFail ? 1 : 0, message: lines.join("\n") },
    diff,
  };
}

export function runGen(
  specJsonPath: string,
  outDir: string,
  dialect: SqlDialect = "sqlite",
): CliResult {
  const absSpec = resolve(specJsonPath);
  if (!existsSync(absSpec)) {
    return { ok: false, exitCode: 1, message: `srv.json not found: ${absSpec}` };
  }
  const spec = JSON.parse(readFileSync(absSpec, "utf8")) as SrvSpec;
  const check = validateSpec(spec);
  if (!check.valid) {
    const lines = check.errors.map((e) => `  ERROR ${e.path} [${e.code}]: ${e.message}`);
    return { ok: false, exitCode: 1, message: `Invalid spec:\n${lines.join("\n")}` };
  }
  const absOut = resolve(outDir);
  const written = writeGeneratedFiles(spec, absOut, { dialect });
  return {
    ok: true,
    exitCode: 0,
    message: `Generated ${written.length} file(s) in ${absOut} (dialect: ${dialect})`,
  };
}

export async function runDev(opts: {
  specPath: string;
  outPath: string;
  genDir: string;
  dialect: SqlDialect;
}): Promise<() => void> {
  const cycle = async () => {
    const start = Date.now();
    const { result, spec } = await runBuild(opts.specPath, opts.outPath);
    if (!result.ok || !spec) {
      console.error(`[srv dev] ${result.message}`);
      return;
    }
    const written = writeGeneratedFiles(spec, resolve(opts.genDir), { dialect: opts.dialect });
    console.log(
      `[srv dev] Rebuilt ${opts.outPath} -> generated ${written.length} files in ${Date.now() - start}ms`,
    );
  };

  await cycle();

  const specDir = dirname(resolve(opts.specPath));
  let timer: NodeJS.Timeout | undefined;
  const watcher = watch(specDir, { recursive: true }, (_event, filename) => {
    if (!filename || (!filename.endsWith(".ts") && !filename.endsWith(".js"))) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void cycle();
    }, 100);
  });
  console.log(`[srv dev] Watching ${specDir} for changes...`);
  return () => {
    if (timer) clearTimeout(timer);
    watcher.close();
  };
}
