import { join, resolve } from "node:path";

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
import { SRV_SPEC } from "../gen/views.js";

type Role = AuthResult["actor"]["role"];

function toRole(value: string | null): Role {
  const known = value !== null && SRV_SPEC.auth.roles.includes(value);
  return (known ? value : SRV_SPEC.auth.default_role) as Role;
}

// DEVELOPMENT ONLY: anyone can claim any user id and role through these headers.
// Replace this with a real session lookup before you deploy. Without SRV_DEV_AUTH=1 every request is anonymous.
export async function authenticate(req: Request): Promise<AuthResult | null> {
  if (process.env.SRV_DEV_AUTH !== "1") return null;
  const userId = req.headers.get("x-user-id");
  if (!userId) return null;
  return {
    actor: { id: userId, role: toRole(req.headers.get("x-user-role")), kind: "user" },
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

const STARTER_SERVER = `import { createSqliteAdapter, findSchemaDrift } from "@srv/sql";
import { createServer } from "../gen/router.js";
import { SQLITE_DDL } from "../gen/schema.js";
import { SRV_SPEC } from "../gen/views.js";
import { authenticate } from "./auth.js";
import { createItem } from "./handlers/createItem.js";

export async function buildApp(dbPath = ":memory:") {
  const db = createSqliteAdapter(dbPath);
  await db.exec!(SQLITE_DDL);
  // The DDL only creates missing tables. Refuse to start on a database that needs a migration.
  const drift = await findSchemaDrift(db, SRV_SPEC);
  if (drift.length > 0) {
    await db.close();
    throw new Error("Database schema is out of date:\\n" + drift.join("\\n"));
  }
  return { db, server: createServer({ db, authenticate, handlers: { createItem } }) };
}
`;

const STARTER_MAIN = `import { serveNode } from "@srv/sql";
import { buildApp } from "./server.js";

const { db, server } = await buildApp(process.env.DB_PATH ?? "app.db");

if (process.env.SRV_DEV_AUTH === "1") {
  // Rows record who created them, so the development user must exist. Send this id as x-user-id.
  const now = new Date().toISOString();
  await db.execute(
    'INSERT OR IGNORE INTO "user" ("id", "email", "name", "role", "created_at", "updated_at", "version") VALUES (?, ?, ?, ?, ?, ?, ?)',
    ["00000000-0000-7000-8000-000000000001", "dev@example.test", "Dev User", "admin", now, now, 1],
  );
}
const port = Number(process.env.PORT ?? 3000);
// Listens on 127.0.0.1 unless HOST is set (use 0.0.0.0 in a container).
const http = serveNode(server, { port, host: process.env.HOST });
http.once("listening", () => console.log("Listening on port", port));

process.once("SIGTERM", () => {
  http.close(() => void db.close());
});
`;

const STARTER_TSCONFIG = `${JSON.stringify(
  {
    compilerOptions: {
      target: "ES2023",
      module: "NodeNext",
      moduleResolution: "NodeNext",
      strict: true,
      noUncheckedIndexedAccess: true,
      isolatedModules: true,
      skipLibCheck: true,
      types: ["node"],
      rewriteRelativeImportExtensions: true,
      erasableSyntaxOnly: true,
      outDir: "./dist",
      rootDir: ".",
    },
    include: ["spec/**/*.ts", "gen/**/*.ts", "src/**/*.ts"],
  },
  null,
  2,
)}\n`;

const STARTER_GITIGNORE = `node_modules/
dist/*
!dist/srv.json
*.db
*.db-wal
*.db-shm
.env
`;

/** The @srv packages are not published, so a new project links to the checkout this CLI runs from. */
function starterPackageJson(name: string): string {
  const packages = resolve(import.meta.dirname, "../..");
  const link = (dir: string) => `link:${join(packages, dir)}`;
  return `${JSON.stringify(
    {
      name,
      private: true,
      type: "module",
      engines: { node: ">=22.18.0" },
      scripts: {
        "srv:build": "srv build --spec spec/service.spec.ts --out dist/srv.json",
        "srv:check": "srv check dist/srv.json",
        "srv:gen": "srv gen --spec-json dist/srv.json --out gen --dialect sqlite",
        "srv:test-auth": "srv test-auth dist/srv.json --snapshot srv.auth-matrix.snap.json",
        "srv:dev": "srv dev",
        build: "tsc -p tsconfig.json",
        typecheck: "tsc -p tsconfig.json --noEmit",
        start: "node dist/src/main.js",
      },
      dependencies: {
        "@srv/format": link("srv-format"),
        "@srv/spec": link("srv-spec"),
        "@srv/sql": link("srv-sql"),
      },
      devDependencies: {
        "@srv/cli": link("srv-cli"),
        "@types/node": "^26.6.12",
        typescript: "^7.1.2",
      },
    },
    null,
    2,
  )}\n`;
}

const STARTER_AGENTS_MD = `# AGENTS.md — srv/1 Guardrails

This project uses \`srv/1\` (asymmetric CQRS, strict Generation Gap).

## Required Workflow

1. Edit only \`spec/service.spec.ts\` for schema, views, commands, and access rules.
2. Run \`srv build\` -> \`srv check --json\` -> \`srv gen\`.
3. When modifying an existing spec, run \`srv diff --base-git HEAD dist/srv.json --fail-on-security-review\`.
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
4. Foreign keys & collections: \`<name>_id: f.ref("Entity")\` creates column, FK (\`onDelete\`), index, and \`belongs_to\` relation \`<name>\`; reverse collections use explicit \`rel.hasMany(target, foreignKey)\`.
5. Dynamic UI choices: \`<name>_id: f.choice("set_key")\` uses \`_srv_options\` with soft archiving.
6. Access patterns: \`allow.public()\`, \`allow.authenticated()\`, \`allow.self()\`, \`allow.owner(field?)\`, \`allow.role(...roles)\`, \`allow.actorKind(...kinds)\`, \`allow.any/all(...)\`, \`allow.where(...)\`, and \`forbid.where/role/actorKind/owner/self/any/all(...)\` (Cedar default-deny).
7. Safe defaults: omitting \`clients\` includes only \`default_exposed: true\`; \`agent\`, \`service\`, and \`anonymous\` clients require explicit opt-in.
8. Auto-derived invalidation: declare \`writes: [Entity]\` to compute \`derived.invalidation_map\` across \`view.from\` and \`view.include\` (\`belongs_to\` and \`has_many\`).
`;

/** Every file of a new project, keyed by its path relative to the project root. */
export function starterFiles(name: string): Record<string, string> {
  return {
    "package.json": starterPackageJson(name),
    "tsconfig.json": STARTER_TSCONFIG,
    ".gitignore": STARTER_GITIGNORE,
    "spec/service.spec.ts": STARTER_SPEC,
    "src/auth.ts": STARTER_AUTH,
    "src/handlers/createItem.ts": STARTER_HANDLER,
    "src/server.ts": STARTER_SERVER,
    "src/main.ts": STARTER_MAIN,
    "AGENTS.md": STARTER_AGENTS_MD,
  };
}
