# `srv/1` — Backend DSL Monorepo

> **Format Status:** `srv/1`, not published yet. The format can change until the first npm release — see [`docs/SRV-1-SPEC.md`](docs/SRV-1-SPEC.md), [`docs/API-DESIGN-RATIONALE.md`](docs/API-DESIGN-RATIONALE.md), and [`docs/LESSONS-LEARNED.md`](docs/LESSONS-LEARNED.md).

A clean, implementation-independent backend specification language (`format: "srv/1"`) implementing asymmetric CQRS:

- **Data Views (`views`)** — 100% declarative, compiled to Guarded CTE SQL queries with row- and field-level security (`__vis_*` key omission + side-channel protection), batched `belongs_to` and bounded/sorted `has_many` includes, `contains`/`starts_with`/`in` filters, and NULL-safe keyset cursor pagination.
- **Commands (`commands`)** — Explicit, typed mutations backed by a deterministic 10-step security & protocol pipeline (auth with explicit anonymous fallback, client allowlist, idempotency validation + TTL reclaim + `cache_domain_errors`, input validation & defaults, transactional target locking with `target.field` natural-key lookup, **authorization before optimistic lock check**, capability-sandboxed manual handler with `count`/`exists`/`findMany(opts)`, transactional outbox, and `X-Srv-Invalidates`).
- **One Server, Many Clients** — Tailored SDKs generated per client profile (`user`, `service`, `agent`, `anonymous`), plus OpenAPI 3.1 and MCP tool manifests.

## Architecture (Strict One-Way Chain)

```text
spec/service.spec.ts  ──(@srv/spec)──▶  dist/srv.json  ──(@srv/codegen)──▶  gen/  (never edited)
                                        (format: "srv/1")                   src/  (100% manual)
```

## Documentation

| Document | Description |
|---|---|
| [`docs/index.html`](docs/index.html) | Landing page with an overview of the whole library. Open it in a browser. |
| [`docs/SRV-1-SPEC.md`](docs/SRV-1-SPEC.md) | Canonical `srv/1` specification, execution semantics, and versioning. |
| [`docs/AUTHORING-GUIDE.md`](docs/AUTHORING-GUIDE.md) | `@srv/spec` TypeScript DSL reference, HTTP/runtime envelopes, and testing (`createTestHarness` / `runTestAuth`). |
| [`docs/API-DESIGN-RATIONALE.md`](docs/API-DESIGN-RATIONALE.md) | Architectural rationale behind every major DSL and runtime decision. |
| [`docs/LESSONS-LEARNED.md`](docs/LESSONS-LEARNED.md) | Concrete bugs caught, security invariants tightened, capabilities added, and deliberate non-goals. |

## Packages

| Package | Role |
|---|---|
| `packages/srv-format` | Zero-dependency `srv-1.schema.json` (Draft 2020-12), `SRV_FORMAT_VERSION`, TS types, `validateSpec()`, and two-sided `diffSpecs()`. |
| `packages/srv-spec` | Ergonomic TypeScript authoring DSL (`defineService`, `entity`, `view`, `command`, `event`, `port`, `rel.hasMany`, `f.*`, `allow.*`, `forbid.*`, `e.*` with `exists` alias proxy) and `desugarService()`. |
| `packages/srv-sql` | Closed `ExprIR` → parameterized SQL (`?` / `$1`), Guarded CTE compiler, batched `belongs_to` & `has_many` includes, LIKE escaping, NULL-safe keyset cursor pagination, DDL generator with `CHECK` invariants & `ON DELETE` (SQLite & PostgreSQL 18), and DB adapters (`node:sqlite`, and any `pg`-compatible pool), `serveNode` (node:http), `relayOutbox`, `purgeSystemTables` and `findSchemaDrift`. |
| `packages/srv-codegen` | Deterministic emitters for `schema.sql`, `schema.ts` (the DDL as a module), `types.ts`, `views.ts`, `handlers.ts`, `router.ts`, `testing.ts` (`createTestHarness` with `seedUser`, `seedOption`, `fetch`), `clients/*.ts`, `contracts/openapi.json`, and `contracts/mcp.json`. |
| `packages/srv-cli` | CLI tool: `srv init`, `srv build`, `srv check [--json]`, `srv diff [--base-git <ref>] [--fail-on-security-review]`, `srv gen`, `srv test-auth [--snapshot]`, `srv dev` (watch-mode). |
| `packages/srv-studio` | Local web workspace for one app (private, not part of a release): project phases and `GET /api/status` for AI agents, security review with an approve button, spec explorer and draft editor, and a live preview per role. See [its README](packages/srv-studio/README.md). |
| `examples/taskhub` | Reference app (4 clients, 3 views, 2 commands, dynamic `choice_sets`, Web UI + Admin CLI, `srv.auth-matrix.snap.json`, E2E & schema evolution tests). |

## AI-Native Guardrails

1. **`srv test-auth`** — Spins up in-memory SQLite (zero mocks) with two `default_role` users, every other role, service/agent/anonymous clients, and choice-set options (active + archived). Handles composite unique indexes, distinct-FK invariants, self-referencing FKs, and ReBAC `exists` BOLA checks. Compares the resulting matrix with `srv.auth-matrix.snap.json`. The matrix covers, per client and role, which views and commands are allowed, how many synthetic rows a view returns and which base fields are visible. It does not cover fields of included relations or command policies that depend on `input.*`, and it does not send requests through the generated router.
2. **Security-regression diff (`srv diff --fail-on-security-review`)** — Exits 1 on changes that can widen access: `AGENT_EXPOSED`, `PUBLIC_ACCESS_ADDED`, `AUTH_METHOD_WEAKENED`, `CHOICE_SET_ROLES_WIDENED`, `POLICY_WIDENED` (also when a field policy, `row_scope` or `where` filter is removed), new view fields and includes, and any security-relevant difference it cannot classify (`UNCLASSIFIED_CHANGE`). Use `--base-git HEAD` to compare with the committed version.
3. **CI (`.github/workflows/ci.yml`)** — Runs `pnpm check`, which fails when `dist/srv.json` or `gen/` is not what the spec and the emitters give, and runs the security diff against the target branch. A person approves wider access with the label `security-reviewed`.
4. **`gen/testing.ts` (`createTestHarness`)** — In-memory SQLite harness for testing handlers through the full 10-step command pipeline with `seedUser`, `seedOption`, `asActor`, `anonymous`, `fetch`, and `getOutbox()` instead of mocks.
5. **AI-friendly diagnostics** — `srv check --json` / `srv test-auth --json` plus Levenshtein `"Did you mean ...?"` suggestions in `validateSpec()`.

## The 8 Golden Conventions

1. **Consistent naming**: `PascalCase` entities/types, `camelCase` views/commands, `snake_case` fields/params.
2. **Implicit system fields**: `id` (UUIDv7), `created_at`, `updated_at`, `version` (`optimistic_lock: true`), `created_by_id` (opt-out: `track_creator: false`).
3. **Built-in `User` entity**: Extensible via `user_entity`, with default `email` visibility (self or admin).
4. **`*_id` foreign keys & explicit `has_many`**: `f.ref("Entity")` auto-creates column, FK (`onDelete`), index, and `belongs_to` relation; reverse collections use `rel.hasMany(target, fk)`.
5. **`*_id` dynamic choices**: `f.choice("set_key")` registers `_srv_options` with soft archiving (`active: false`) and built-in CRUD endpoints.
6. **Fixed access patterns**: `allow.public()`, `allow.authenticated()`, `allow.self()`, `allow.owner(field?)`, `allow.role(...roles)`, `allow.actorKind(...kinds)`, `allow.any/all(...)`, `allow.where(...)`, plus `forbid.where/role/actorKind/owner/self/any/all(...)` (Cedar default-deny semantics).
7. **Safe default clients**: Omitting `clients` includes only `default_exposed: true` clients; `agent`, `service`, and `anonymous` require explicit opt-in. A choice set can be read by default-exposed clients and by clients whose views or commands use it, and changed only through default-exposed clients.
8. **Auto-derived invalidation**: `derived.invalidation_map` is computed by intersecting `command.writes` with every entity a view reads: `view.from`, `view.include` (both `belongs_to` and `has_many`), and entities its row policies reach through `exists`.

## Quick Start

Requires Node.js 22.18 or later.

```bash
# Install & build all packages
pnpm install
pnpm -r build

# Generate TaskHub artifacts from spec/service.spec.ts
pnpm --filter taskhub srv:build
pnpm --filter taskhub srv:check
pnpm --filter taskhub srv:gen

# Regenerate every example after changing a spec or an emitter
pnpm gen:all

# Run everything CI runs: build, generated files up to date, types, lint, tests
pnpm check

# Run TaskHub live server + Web UI on http://localhost:3000
pnpm --filter taskhub build
pnpm --filter taskhub start
```

### Open an app in Studio

```bash
pnpm build
pnpm studio --app examples/taskhub --port 4100
```

Then open http://127.0.0.1:4100.

### Start a new app

```bash
node packages/srv-cli/bin/srv.js init ../my-app
cd ../my-app
pnpm install
pnpm srv:build && pnpm srv:gen && pnpm build
SRV_DEV_AUTH=1 pnpm start
```

The `@srv/*` packages are not published, so the new project links to this checkout.

## Before You Go to Production

1. **Write a real `src/auth.ts`.** The file from `srv init` trusts request headers and only works with `SRV_DEV_AUTH=1`. The TaskHub example has fixed demo tokens.
2. **Create the auth snapshot and read it.** Run `srv test-auth dist/srv.json --snapshot srv.auth-matrix.snap.json --update-snapshot` once, check that every line is what you want, and commit the file.
3. **Plan schema changes.** The generated DDL only creates missing tables. It never alters an existing one. Call `findSchemaDrift(db, SRV_SPEC)` at startup and write migrations by hand.
4. **Run the outbox relay and the cleanup.** Call `relayOutbox(db, deliver)` and `purgeSystemTables(db)` on a timer. Delivery is at least once, so receivers must tolerate duplicates.
5. **Make ports idempotent.** Idempotency protects database effects. A call through `ctx.ports` is not rolled back and can be repeated.
6. **Put a proxy in front.** TLS, rate limiting and CORS are outside the router. `serveNode` listens on `127.0.0.1` and limits bodies to 1 MiB unless you say otherwise.
7. **Send errors to your log.** Set `onError` on `createServer`. Its `errorId` is the `error_id` the caller gets in a `500` response.
