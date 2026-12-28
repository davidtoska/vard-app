# `srv/1` — Lessons Learned & Hardening Summary

This document captures the concrete bugs caught, security invariants tightened, ergonomic upgrades added, and deliberate non-goals preserved while stress-testing `srv/1` across five progressively complex multi-role (5 roles), multi-client (4 clients) backend architectures.

---

## 1. Critical Bugs Caught & Fixed

### 1.1 SQLite `?` Parameter-Order Swap on `exists` Command Policies
- **Symptom:** Every command whose `access` policy contained an `exists` expression silently returned `403 Forbidden` on SQLite—even for fully authorized actors.
- **Root cause:** In both `emit-router.ts` and `test-auth.ts`, `compilePolicy` pushed `?` parameters into `ParamCollector` *before* `pCol.add(targetRow.id)` was evaluated inside the SQL template string (`WHERE "_tgt"."id" = ${pCol.add(targetRow.id)} AND ${policySql}`). PostgreSQL's numbered `$1`/`$2` placeholders masked the bug, whereas SQLite's positional `?` placeholders swapped the bound values.
- **Fix:** Always allocate `const targetIdPh = pCol.add(targetRow.id);` before calling `compilePolicy(...)`.
- **Same class of bug fixed proactively:** In `srv-sql/src/expr.ts` (`case "in"`), `leftSql = compileOperand(node.left, ctx)` is now evaluated before right-hand array placeholders are added to `ctx.collector`.

### 1.2 Authorization-Before-Optimistic-Lock Oracle
- **Symptom:** Unauthorized callers sending a stale `expected_version` could receive `409 VersionConflict` instead of `403 Forbidden`, leaking record existence and version information.
- **Fix:** Reordered the command pipeline so `command.access` evaluates at **Step 8** and optimistic locking checks execute at **Step 9** (strictly for authorized callers).

### 1.3 `cache_domain_errors: true` Stuck `in_progress` Row
- **Symptom:** When a command configured `cache_domain_errors: true` and threw a `SrvDomainError`, the idempotency row remained stuck in `status = 'in_progress'`, causing retries to hang on `409 IdempotencyConflict` instead of replaying the cached domain error.
- **Fix:** Persist `status = 'completed'`, `response_status = err.httpStatus`, and the RFC 9457 `application/problem+json` payload into `_srv_idempotency`. On replay, serve `application/problem+json` for status codes `>= 400`.

### 1.4 Unreclaimed Expired Idempotency Keys
- **Symptom:** `_srv_idempotency.expires_at` was written on claim but never checked on conflict.
- **Fix:** When a claim conflicts and `existing.expires_at <= nowIso`, atomically delete the expired row and retry the claim once.

### 1.5 Default-Valued Input & Param Optionality Mismatch
- **Symptom:** Fields declared with `.default(...)` on `command.input` or `view.params` were accepted as optional at runtime (`validateFieldValues`, `applyFieldDefaults`, `diffSpecs`) yet typed as **required** in generated TypeScript DTOs, OpenAPI 3.1, MCP manifests, and client SDKs.
- **Fix:** Aligned `emit-types.ts`, `emit-openapi.ts`, `emit-mcp.ts`, and `emit-clients.ts` to treat `default !== undefined` as optional for inputs/params (while outputs and events remain strictly typed).

### 1.6 `.optional()` Dropping `nullable: true` During Desugaring
- **Symptom:** `fieldBuilderToDef` stripped `nullable: true` when `optional: true` was set in non-entity modes, rejecting explicit `null` values at runtime even though generated TS types allowed `T | null`.
- **Fix:** Preserve both `optional: true` and `nullable: true` whenever both flags are set.

### 1.7 `emit-router.ts` Strict TypeScript Cast on `ServicePorts`
- **Symptom:** Any spec declaring `ports` failed strict `tsc --noEmit` because `config as { ports?: Record<string, unknown> }` is rejected when `ServicePorts` has no string index signature.
- **Fix:** Cast via `config as unknown as { ports?: Record<string, unknown> }`.

### 1.8 `emit-handlers.ts` Missing Enum Imports for Port Signatures
- **Symptom:** Port methods referencing declared static enum types emitted unimported type identifiers in `gen/handlers.ts`.
- **Fix:** Collect enum types referenced in `spec.ports.*.methods.*.{input,output}` into `typeImports`.

### 1.9 In-Memory Null Comparison Coercion
- **Symptom:** JavaScript coerced `null < 5` to `0 < 5 === true` inside `evaluatePolicyInMemory`.
- **Fix:** Return `false` immediately for `lt`/`lte`/`gt`/`gte` whenever either operand is `null` or `undefined`, matching SQL three-valued logic.

### 1.10 View Access `exists` Bypass & Overbroad Default Sort
- **Symptom:** `executeView` skipped `evaluatePolicyInMemory` if `policyHasExists(view.access)` was true; `compileViewQuery` allowed sorting by any entity field when `view.sort_by` was omitted.
- **Fix:** Fail closed (`403 Forbidden`) if `view.access` contains `exists`, and default `allowedSort` to `["id"]`.

### 1.11 `srv test-auth` Synthetic Seeding Gaps
- **Issues found across complex relational graphs:**
  - Entities with unique FKs or composite unique indexes crashed with `UNIQUE constraint failed`.
  - Entities with two FKs targeting the same table plus a `neq` invariant (e.g., `from_id != to_id`) crashed with `CHECK constraint failed`.
  - Self-referencing FKs required seeding `null` on the root row and referencing it on child rows.
  - Anonymous clients were exercised with authenticated roles instead of `actor_kind: "anonymous"`.
  - Date-range invariants failed because all timestamp fields synthesized identical timestamps.
  - Required params referenced only in `row_scope` (not `view.where`) were omitted.
  - ReBAC `exists` owner checks were missed by BOLA cross-owner verification.
- **Fix:** Hardened `packages/srv-cli/src/test-auth.ts` to handle all seven cases deterministically while keeping existing single-FK specs and snapshots 100% unchanged.

---

## 2. High-Value Capabilities Added Before Freeze

| Area | Addition | Why It Mattered |
|---|---|---|
| Query ops | `contains`, `starts_with` (case-insensitive, LIKE-escaped) + `f.array` for `in` filters | Covers real search/filter UIs without regex or raw SQL. |
| Relations | Explicit `rel.hasMany`, `on_delete` (`cascade`/`restrict`/`set_null`), batched Guarded CTE `has_many` includes with `sort_by` and `limit` | Supports nested parent-child graphs with full per-child row/field security. |
| ReBAC | Nested `exists` (alias root), `e.exists(relation, alias, (a) => ...)` proxy callback, multi-hop dotted paths | Eliminates string-literal typos in multi-tenant authorization rules. |
| Policy ergonomics | `allow.actorKind(...)`, `forbid.role(...)`, `forbid.actorKind(...)`, `forbid.owner(...)`, `forbid.self()` | Clean Cedar `forbid` blocks without awkward `allow.*` nesting. |
| Targeting | `target.field` (primary or unique natural key lookup) | Supports slug/code/VIN-style service commands natively. |
| Pagination | `NULLS LAST` + null-aware keyset cursor conditions | Prevents silent row skips/loops when sorting on nullable columns. |
| DDL & integrity | Enum `CHECK` constraints, row-only invariant `CHECK` constraints, `422 InvariantViolation` error mapping | Enforces domain integrity at the database boundary as defense-in-depth. |
| Anonymous access | First-class `allow.public()` with `auth: "none"` client fallback and `ActorRole = Role \| "anonymous"` | Supports public read portals and anonymous submissions without weakening authenticated routes. |
| Repo ergonomics | `ReadRepo.count()`, `exists()`, `findMany(where, { orderBy, limit })`, and auto-incremented `optimistic_lock` | Covers quota, uniqueness, and ordered lookup checks inside handlers cleanly. |
| Testing | Dynamic `seedUser`, `seedOption`, and `fetch` on `createTestHarness` | Lets generated client SDKs talk directly to the in-memory harness with zero glue code. |
| Diff coverage | `ENUM_VALUE_ADDED/REMOVED`, `VIEW_FIELD_REMOVED`, `VIEW_INCLUDE_REMOVED`, `VIEW_SORT_REMOVED`, `PARAM_REMOVED`, `IDEMPOTENCY_TIGHTENED`, `RELATION_ON_DELETE_CHANGED`, `INVARIANT_CHANGED`, and `PUBLIC_ACCESS_ADDED` on new entities/views/commands | Catches silent contract breakage and security regressions in CI. Semantic policy comparison and a catch-all (`DETAIL_CHANGED` / `UNCLASSIFIED_CHANGE`) cover the rest of the document. |

---

## 3. Verification Discipline Takeaways

1. **Always test SQLite AND PostgreSQL assumptions separately.** Set `SRV_TEST_PG_URL` to run the SQL and router tests on both; CI does. Positional `?` placeholders catch parameter-order bugs immediately that `$1`/`$2` hide.
2. **Test the generated code under `strict: true` TypeScript.** Multiple real bugs (port enum imports, `ServicePorts` cast, default-value optionality) only appear when compiling generated output against real callers.
3. **Never substitute mocks for the 10-step pipeline.** Testing real handlers against `createTestHarness` with real client SDKs catches auth/allowlist/idempotency/CTE interactions that unit tests miss—including Guarded CTE filtering inside `has_many` includes and `forbid` overrides on locked states.
4. **Read-only roles and cross-tenant isolation deserve negative tests.** Asserting that a service client *without* membership receives `[]` and an auditor receives `403` on every mutation confirms default-deny truly holds.

---

## 4. Deliberate Non-Goals (Kept Out of `srv/1`)

These ideas were intentionally **excluded** from `srv/1` to keep the format minimal, static, and auditable:

- **Arbitrary raw SQL or user lambdas inside `srv.json`** — destroys static verification, dialect portability, and injection immunity.
- **Database array columns (`text[]`, etc.)** — breaks SQLite/Postgres parity and prevents FK/row-level visibility on elements; use child entities + `has_many` or `json`.
- **Implicit reverse `has_many` relations** — causes name collisions when entities hold multiple FKs to the same target.
- **Built-in aggregations / `GROUP BY` / reporting cubes** — orthogonal to OLTP views; belongs in a future `srv/2` extension or dedicated read model.
- **Automatic workflow state-machine DSL** — state transitions are clearest and safest inside explicit command handlers backed by static enum checks and transactional target locking.
- **Dynamic `view.access` `exists` joins** — view-level access gates the endpoint before querying; row-level `exists` belongs on `entity.visibility.row` or `view.row_scope`.
