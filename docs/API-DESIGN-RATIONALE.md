# `srv/1` — API Design Rationale

This document records **why** `srv/1` is shaped the way it is—the tradeoffs accepted, the failure modes prevented, and the alternatives intentionally rejected.

---

## 1. Asymmetric CQRS (Declarative Views, Imperative Commands)

**Decision:** Reads (`views`) are 100% declarative and compiled to SQL. Writes (`commands`) use a generated security/protocol pipeline wrapping a manual TypeScript handler.

**Why:**
- 80%+ of backend security bugs in read APIs are forgotten `WHERE` tenant filters, N+1 leaks, or returning restricted columns. Declarative views let the compiler enforce row and field policies identically across every query and nested include.
- Complex business mutations (multi-entity invariants, external payment/notification calls, dual-control state transitions) cannot be cleanly expressed in a tiny declarative language without turning the DSL into a worse general-purpose programming language. Explicit handlers give developers full TypeScript expressiveness inside a strict transaction and capability sandbox.

---

## 2. Strict One-Way Generation Gap

**Decision:** `spec/service.spec.ts` → `dist/srv.json` → `gen/` (wiped and regenerated on every build) alongside untouched `src/handlers/*.ts`.

**Why:**
- Developers and AI agents never merge generated edits with hand-written code.
- Any breaking spec change surfaces immediately as a TypeScript compiler error inside `src/handlers/*.ts`, not as a runtime surprise in production.
- Separating `dist/srv.json` (code-free canonical IR) from `@srv/spec` (TypeScript authoring ergonomics) makes contract diffing, schema verification, and multi-language codegen trivial.

---

## 3. Closed `ExprIR` (No Lambdas, No Raw SQL)

**Decision:** Policies, invariants, and filters compile from a closed algebraic AST (`ExprIR`) with 7 node kinds and zero arbitrary code or SQL strings.

**Why:**
- A closed IR guarantees static validation (field existence, relation hops, scope rules, Levenshtein diagnostics) before any server boots.
- It compiles cleanly to both SQLite and PostgreSQL 18 DDL/queries *and* evaluates in memory when no database hop is required.
- It eliminates SQL injection structurally across every policy, filter, `CHECK` constraint, and cursor predicate.

---

## 4. Guarded CTE + `__vis_*` Key Omission (Not `null`)

**Decision:** Field-level security projects a paired boolean marker (`__vis_<col>`) inside a CTE (`"_guarded"`), wraps all outer `WHERE`/sort/cursor clauses against `"_guarded"`, and **omits** unauthorized keys from JSON responses rather than replacing them with `null`.

**Why:**
- Returning `null` for unauthorized fields destroys the semantic distinction between *"you are not allowed to see this value"* and *"this value is genuinely unknown/empty in the database."*
- Evaluating outer filters (`view.where`, `extra_where`, pagination cursors) strictly against `"_guarded"` blocks **side-channel oracle attacks** where an attacker probes `?internal_cost_cents__gt=100000` to binary-search hidden values.
- Generated TypeScript DTOs mark field-policy-protected properties as optional (`?`), aligning compile-time client types with runtime omission behavior.

---

## 5. Cedar Default-Deny (`permit` / `forbid`)

**Decision:** Every policy is a `{ permit, forbid }` pair evaluated as `(OR permit) AND NOT (OR forbid)`. Empty `permit` always denies.

**Why:**
- Additive RBAC systems make it notoriously hard to enforce hard invariants such as *"read-only auditors can never mutate,"* *"locked records cannot be dispatched,"* or *"requesters cannot self-approve their own action."*
- A single `forbid` rule overrides every `permit` rule regardless of how many roles or future rules are added, making separation-of-duties and emergency lockouts auditable at a glance.

---

## 6. 10-Step Command Pipeline & AuthZ-Before-Optimistic-Lock

**Decision:** Commands execute authentication → client allowlist → idempotency key validation → input validation & defaults → atomic idempotency claim → choice-set check → target load → **authorization** → **optimistic lock check** → handler execution.

**Why:**
- Checking optimistic lock versions *before* authorization leaks target existence and version state (`409 VersionConflict` vs `403 Forbidden`) to unauthorized callers. Running authorization at Step 8 gives such callers `403`. Steps 3 to 7 answer first, so they can also see `400`, `422`, `409 IdempotencyConflict` or the not-found error.
- Putting `target.on_not_found: "forbid"` lets sensitive domains hide even whether a record ID exists (`403` for both missing and unauthorized records).
- Storing idempotency claims atomically via `INSERT ... ON CONFLICT DO NOTHING` and updating them inside the same database transaction as the mutation and `_srv_outbox` insert makes a retried command replay its stored response instead of running again. This covers database effects. Calls through `ctx.ports` are not rolled back and can repeat, so ports must be idempotent. After a crash the key is free again when its lease (60 seconds by default) runs out.
- `cache_domain_errors: true` prevents retrying deterministic domain rejections (such as external port checks returning `409`) from repeatedly triggering expensive or side-effectful downstream calls.

---

## 7. Capability-Sandboxed Repositories & Ports

**Decision:** Handlers only receive `ctx.tx.<Entity>` for entities explicitly listed in `reads` (read-only) or `writes` (read-write), `ctx.emit.<Event>` for declared `emits`, and `ctx.ports.<Port>` for declared `uses_ports`.

**Why:**
- The declared spec becomes a truthful, statically enforced capability manifest. Code reviewers and AI agents can trust that a command without `writes: [Ledger]` cannot mutate ledger rows through `ctx.tx`.
- Adding `count`, `exists`, and bounded `findMany(where, { orderBy, limit })` keeps common quota, duplicate, and ordering checks clean without opening a raw SQL escape hatch.
- Auto-incrementing `optimistic_lock` fields inside `update()` when omitted removes repetitive boilerplate while still honoring explicit version patches.

---

## 8. Implicit `belongs_to` vs Explicit `has_many`

**Decision:** Foreign-key columns (`<name>_id: f.ref("Entity")`) automatically synthesize `belongs_to` relations, indexes, and FK constraints. Reverse `has_many` relations must be declared explicitly via `rel.hasMany(target, foreignKey)`.

**Why:**
- Implicit reverse relations pollute entity namespaces with unpredictable pluralized names and accidental naming collisions when an entity holds multiple FKs to the same target (e.g., `created_by_id`, `assignee_id`, `reviewer_id`, or `from_id` / `to_id`).
- Explicit `has_many` keeps relation names clear, enables strict `validateSpec` checking, and supports bounded, sorted batched Guarded CTE array includes without N+1 queries.

---

## 9. Static Enums vs Dynamic `_srv_options`

**Decision:** Domain state machines use static `types` enums (`CHECK` constraints + TS unions). User-editable dropdowns/taxonomies use `choice_sets` stored in `_srv_options` with soft archiving.

**Why:**
- Adding a new category label should not require a schema migration or redeploy—and archiving an old option must never break historical records or violate foreign keys.
- Conversely, workflow statuses that handlers branch on belong in static enums where exhaustive TypeScript checks and database `CHECK` constraints protect correctness.

---

## 10. Explicit Client Profiles & Opt-In Agent Exposure

**Decision:** Every operation restricts callers by *both* actor policy and client profile allowlist (`clients`). Omitting `clients` includes only `default_exposed: true` clients; `agent`, `service`, and `anonymous` clients always require explicit opt-in.

**Why:**
- Separating *who* (role/identity) from *where* (web app, mobile app, internal service worker, AI agent) prevents privileged users from calling admin-only audit endpoints or sensitive workflows through an unintended client surface (such as an MCP agent or mobile app).
- Tailored SDKs (`gen/clients/<id>.ts`) and MCP manifests (`gen/contracts/mcp.json`) omit disallowed operations completely at compile time.

---

## 11. No Array Columns on Entities

**Decision:** `array: true` is supported on view params, command I/O, events, and ports, but explicitly forbidden on entity DB columns.

**Why:**
- Array columns break cross-dialect portability between SQLite and PostgreSQL, prevent native foreign-key constraints and row-level visibility on child elements, and degrade relational indexing.
- Requiring normalized child entities with `has_many` relations preserves uniform FK integrity, per-child Guarded CTE row/field security, and identical behavior on both dialects.

---

## 12. AI-Native Deterministic Verification

**Decision:** Ship `srv test-auth` (in-memory SQLite matrix + snapshot locking), `srv diff --fail-on-security-review`, structured `--json` diagnostics with Levenshtein hints, and `gen/testing.ts` (`createTestHarness`).

**Why:**
- Human reviewers and AI coding agents alike benefit from machine-checkable security guarantees:
  - Side-channel probing, `null`-vs-omission and cross-owner BOLA are checked against real SQLite SQL or the in-memory policy evaluator. Client isolation and unauthenticated deny are derived from the spec; `srv test-auth` does not send requests through the generated router.
  - Security-widening changes (`AGENT_EXPOSED`, `PUBLIC_ACCESS_ADDED`, `AUTH_METHOD_WEAKENED`, `CHOICE_SET_ROLES_WIDENED`, `POLICY_WIDENED`, and any change that cannot be classified) fail the CI job on pull requests until a person adds the label `security-reviewed`.
  - `AGENTS.md` describes the workflow. CI enforces that `dist/srv.json` and `gen/` match the spec and the emitters.
