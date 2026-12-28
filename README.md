# `srv/1` — Backend DSL Monorepo

> **Format Status:** **FROZEN (`srv/1`)** — see [`docs/SRV-1-SPEC.md`](docs/SRV-1-SPEC.md), [`docs/API-DESIGN-RATIONALE.md`](docs/API-DESIGN-RATIONALE.md), and [`docs/LESSONS-LEARNED.md`](docs/LESSONS-LEARNED.md).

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
| [`docs/SRV-1-SPEC.md`](docs/SRV-1-SPEC.md) | Frozen `srv/1` canonical specification, execution semantics, and freeze/versioning policy. |
| [`docs/AUTHORING-GUIDE.md`](docs/AUTHORING-GUIDE.md) | `@srv/spec` TypeScript DSL reference, HTTP/runtime envelopes, and testing (`createTestHarness` / `runTestAuth`). |
| [`docs/API-DESIGN-RATIONALE.md`](docs/API-DESIGN-RATIONALE.md) | Architectural rationale behind every major DSL and runtime decision. |
| [`docs/LESSONS-LEARNED.md`](docs/LESSONS-LEARNED.md) | Concrete bugs caught, security invariants tightened, capabilities added, and deliberate non-goals. |

## Packages

| Package | Role |
|---|---|
| `packages/srv-format` | Zero-dependency frozen `srv-1.schema.json` (Draft 2020-12), `SRV_FORMAT_VERSION`/`SRV_FORMAT_FROZEN`, TS types, `validateSpec()`, and two-sided `diffSpecs()`. |
| `packages/srv-spec` | Ergonomic TypeScript authoring DSL (`defineService`, `entity`, `view`, `command`, `event`, `port`, `rel.hasMany`, `f.*`, `allow.*`, `forbid.*`, `e.*` with `exists` alias proxy) and `desugarService()`. |
| `packages/srv-sql` | Closed `ExprIR` → parameterized SQL (`?` / `$1`), Guarded CTE compiler, batched `belongs_to` & `has_many` includes, LIKE escaping, NULL-safe keyset cursor pagination, DDL generator with `CHECK` invariants & `ON DELETE` (SQLite & PostgreSQL 18), and DB adapters (`node:sqlite` + `pg`). |
| `packages/srv-codegen` | Deterministic emitters for `schema.sql`, `types.ts`, `views.ts`, `handlers.ts`, `router.ts`, `testing.ts` (`createTestHarness` with `seedUser`, `seedOption`, `fetch`), `clients/*.ts`, `contracts/openapi.json`, and `contracts/mcp.json`. |
| `packages/srv-cli` | CLI tool: `srv init`, `srv build`, `srv check [--json]`, `srv diff [--fail-on-security-review]`, `srv gen`, `srv test-auth [--snapshot]`, `srv dev` (watch-mode). |
| `examples/taskhub` | Reference app (4 clients, 3 views, 2 commands, dynamic `choice_sets`, Web UI + Admin CLI, `srv.auth-matrix.snap.json`, E2E & schema evolution tests). |

## AI-Native Guardrails

1. **`srv test-auth`** — Spins up in-memory SQLite (zero mocks) with two `default_role` users, every other role, service/agent/anonymous clients, and choice-set options (active + archived). Handles composite unique indexes, distinct-FK invariants, self-referencing FKs, and ReBAC `exists` BOLA checks. Locks permissions against `srv.auth-matrix.snap.json`.
2. **Security-regression diff (`srv diff --fail-on-security-review`)** — Flags `AGENT_EXPOSED`, `PUBLIC_ACCESS_ADDED`, `AUTH_METHOD_WEAKENED`, `CHOICE_SET_ROLES_WIDENED`, and `POLICY_WIDENED` for mandatory human approval.
3. **`AGENTS.md` workflow lock** — Enforces `spec/ → srv build → srv check --json → srv diff → src/handlers/ → tsc --noEmit → srv test-auth → test`.
4. **`gen/testing.ts` (`createTestHarness`)** — In-memory SQLite harness for testing handlers through the full 10-step command pipeline with `seedUser`, `seedOption`, `asActor`, `anonymous`, `fetch`, and `getOutbox()` instead of mocks.
5. **AI-friendly diagnostics** — `srv check --json` / `srv test-auth --json` plus Levenshtein `"Did you mean ...?"` suggestions in `validateSpec()`.

## The 8 Golden Conventions

1. **Consistent naming**: `PascalCase` entities/types, `camelCase` views/commands, `snake_case` fields/params.
2. **Implicit system fields**: `id` (UUIDv7), `created_at`, `updated_at`, `version` (`optimistic_lock: true`), `created_by_id` (opt-out: `track_creator: false`).
3. **Built-in `User` entity**: Extensible via `user_entity`, with default `email` visibility (self or admin).
4. **`*_id` foreign keys & explicit `has_many`**: `f.ref("Entity")` auto-creates column, FK (`onDelete`), index, and `belongs_to` relation; reverse collections use `rel.hasMany(target, fk)`.
5. **`*_id` dynamic choices**: `f.choice("set_key")` registers `_srv_options` with soft archiving (`active: false`) and built-in CRUD endpoints.
6. **Fixed access patterns**: `allow.public()`, `allow.authenticated()`, `allow.self()`, `allow.owner(field?)`, `allow.role(...roles)`, `allow.actorKind(...kinds)`, `allow.any/all(...)`, `allow.where(...)`, plus `forbid.where/role/actorKind/owner/self/any/all(...)` (Cedar default-deny semantics).
7. **Safe default clients**: Omitting `clients` includes only `default_exposed: true` clients; `agent`, `service`, and `anonymous` require explicit opt-in.
8. **Auto-derived invalidation**: `derived.invalidation_map` is computed by intersecting `command.writes` with `view.from` and `view.include` (both `belongs_to` and `has_many`).

## Quick Start

```bash
# Install & build all packages
pnpm install
pnpm -r build

# Generate TaskHub artifacts from spec/service.spec.ts
pnpm --filter taskhub srv:build
pnpm --filter taskhub srv:check
pnpm --filter taskhub srv:gen

# Run full verification suite (unit, SQL security, codegen, CLI, E2E, evolution)
pnpm test
pnpm typecheck
pnpm lint

# Run TaskHub live server + Web UI on http://localhost:3000
pnpm --filter taskhub build
pnpm --filter taskhub start
```
