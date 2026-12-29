# `srv/1` — Frozen Canonical Specification

> **Status:** **FROZEN** (`SRV_FORMAT_VERSION = "srv/1"`, `SRV_FORMAT_FROZEN = true`)  
> **Schema:** [`packages/srv-format/srv-1.schema.json`](../packages/srv-format/srv-1.schema.json) (JSON Schema Draft 2020-12, `additionalProperties: false`)

`srv/1` is a declarative, implementation-independent backend specification language implementing **asymmetric CQRS** with a strict **Generation Gap**:

```text
spec/service.spec.ts  ──(@srv/spec)──▶  dist/srv.json  ──(@srv/codegen)──▶  gen/  (never edited)
                                        (format: "srv/1")                   src/  (manual handlers)
```

Every `srv/1` document is self-contained JSON with zero embedded code, lambdas, or SQL strings. For the `@srv/spec` TypeScript authoring API, HTTP envelopes, and testing harness reference, see [`AUTHORING-GUIDE.md`](AUTHORING-GUIDE.md).

---

## 1. Top-Level Structure

| Key | Required | Description |
|---|---|---|
| `format` | Yes | Constant `"srv/1"`. |
| `service` | Yes | `{ id, name, version, description? }`. |
| `clients` | Yes | Map of `snake_case` client IDs to `ClientDef`. Must be non-empty. |
| `auth` | Yes | `{ roles: string[], default_role: string }`. `default_role` must be in `roles`. |
| `types` | No | Map of `PascalCase` static enum definitions (`{ kind: "enum", values: string[] }`). |
| `choice_sets` | No | Map of `snake_case` dynamic UI option sets (`{ key, managed_by_roles }`). Stored in `_srv_options`. |
| `entities` | Yes | Map of `PascalCase` entities to `EntityDef`. Must be non-empty. |
| `views` | Yes | Map of `camelCase` declarative read views to `ViewDef`. |
| `commands` | Yes | Map of `camelCase` explicit mutations to `CommandDef`. |
| `events` | No | Map of `PascalCase` domain events written atomically to `_srv_outbox`. |
| `ports` | No | Map of `PascalCase` external capability interfaces injected into sandboxed handlers. |
| `derived` | No | Computed metadata (`invalidation_map`) derived from `command.writes` ∩ every entity a view reads (`view.from`, `view.include`, and `exists` paths in the row policies involved). |

### Text for readers
- `description` (optional, non-empty string) is allowed on `service`, enum types, entities, fields, views, commands, events, ports and port methods. It has no effect on behavior. Generators may show it to API clients.
- `handler_notes` (optional, on commands) is an array of single-line strings: guidance or pseudocode for whoever writes the handler. It is never executed, and generators must not show it to API clients.

---

## 2. Type System & Field Modifiers

### Scalar Types (`SCALAR_TYPES`)
`uuid`, `string`, `int`, `float`, `bool`, `timestamp`, `email`, `json`.

- `int` is a whole number within ±(2^53 − 1), stored as 64 bits on both databases.
- `timestamp` is RFC 3339 with a time zone. It is stored and returned as UTC with milliseconds (`2026-05-01T08:00:00.000Z`), so string order is time order.

### Static Enums vs Dynamic Choice Sets
- **Static enums** (`types`): Compile to SQL `CHECK ("col" IN (...))` constraints and TypeScript union types. Use for state machines and values that code branches on.
- **Dynamic choice sets** (`choice_sets`): Backed by the system table `_srv_options` with soft archiving (`active: false`), sort ordering, and built-in endpoints (`/v1/system/options/*`). Commands reject unknown (`422 InvalidOption`) and archived (`422 OptionArchived`) options while historical views still resolve archived labels cleanly.

### Field Flags & Constraints
- `primary`, `generated` (`"uuidv7" | "now"`), `nullable`, `optional`, `array`, `unique`, `default`, `optimistic_lock`, `system`, `references`, `choice_set`, `renamed_from`, `deprecated`.
- `constraints`: `min_len`, `max_len`, `min`, `max`, `pattern`.
- **Array rule**: `array: true` is permitted on view `params`, command `input`/`output`, event `payload`, and port `input`/`output`. It is **forbidden on entity DB columns** (`ARRAY_NOT_ALLOWED_ON_ENTITY`); model multi-valued persistence with normalized child entities + `has_many` relations or `json`.

### Implicit System Fields (Authoring DSL)
Entities automatically receive: `id` (UUIDv7 PK), `created_at`, `updated_at`, `version` (`optimistic_lock: true`), and `created_by_id` (opt-out via `track_creator: false`, recommended when public anonymous commands write the entity).

### Built-in `User` Entity
Synthesized automatically when omitted, extensible via `user_entity` (`fields` and `visibility`). Default `email` field visibility restricts reads to `self` or `admin`.

---

## 3. Clients, Roles & Actor Kinds

Each client profile defines:
- `auth`: `"session" | "bearer" | "api_key" | "none"`
- `actor_kind`: `"user" | "service" | "agent" | "anonymous"`
- `default_exposed`: `boolean`

When an operation omits `clients`, it inherits only clients with `default_exposed: true`. Agent (`actor_kind: "agent"`), service, and anonymous clients require explicit opt-in.

A choice set has no client list of its own. Default-exposed clients, and clients whose views or commands use the set, can read it. Only default-exposed clients can change it, and only roles in `managed_by_roles` can change it or list archived options.

Anonymous fallback applies on views/commands only when `authenticate(req)` returns `null` AND the operation explicitly lists a client with `auth: "none"` and `actor_kind: "anonymous"`. Mutating option endpoints (`/v1/system/options/{create,update,reorder,archive}`) always deny anonymous actors.

---

## 4. Relations, Indexes & Invariants

### Relations
- **`belongs_to`**: Auto-synthesized by `f.ref("Entity")` or `f.choice("set_key")` on `<name>_id` fields (creating column, FK constraint, index, and relation `<name>`). Supports `on_delete: "cascade" | "restrict" | "set_null"`.
- **`has_many`**: Explicitly declared via `rel.hasMany(target, foreignKey)`. Enables batched Guarded CTE array includes and multi-hop `exists` traversal.

### Indexes
Single-column and composite indexes (`{ fields: string[], unique?: boolean }`).

### Invariants
Row-only `ExprIR` predicates compiled directly into SQL `CHECK` table constraints (`CONSTRAINT "chk_<table>_<name>" CHECK (...)`). `exists` is rejected inside invariants (`INVARIANT_EXISTS_NOT_ALLOWED`). Database `CHECK` constraint failures map to HTTP `422 InvariantViolation`.

---

## 5. Closed Expression IR (`ExprIR`) & Cedar Policy Semantics

### Node Kinds
- Literal: `{ lit: scalar | scalar[] }`
- Variable: `{ var: "root.field" }` (scoped to `actor`, `row`, `param`, `input`, `target`, `loaded.<name>`, `request`, or an active `exists` alias)
- Request time: `{ var: "request.now" }`, a `timestamp`. It is allowed wherever `actor` is, so not in invariants. One view request uses one value in every policy, and one command uses one value for its access decision, read after the target is loaded and locked. A result can change with time without a command, so `invalidation_map` does not cover it.
- Logic: `{ op: "and" | "or", args }`, `{ op: "not", arg }`
- Null check: `{ op: "is_null", arg }`
- Comparisons (`CmpOp`): `eq`, `neq`, `lt`, `lte`, `gt`, `gte`, `in`, `contains`, `starts_with`
  - `contains` and `starts_with` are case-insensitive with mandatory LIKE wildcard escaping (`\`, `%`, `_`).
  - `lt`, `lte`, `gt` and `gte` on strings use Unicode code point order on every database, whatever its collation. Sorting and `where` filters in views follow the database's own collation, so the order users see can differ between databases.
  - Both sides must have the same type. Literals compared with a `timestamp` are UTC with milliseconds (`2026-05-01T08:00:00.000Z`) and those compared with a `uuid` are lowercase; `srv check` warns otherwise (`UNPORTABLE_LITERAL`, `MIXED_TYPE_COMPARISON`).
  - `in` in `view.where` requires a parameter with `array: true`.
  - `null` follows SQL three-valued logic in memory and in SQL: a comparison with `null` is *unknown*, `not unknown` is *unknown*, and an unknown `permit` does not permit. `eq`/`neq` against a literal `null` are null checks.
- Existential traversal: `{ op: "exists", root?, relation, alias, where }`
  - Supports multi-hop dotted relation paths (e.g., `"environment.workspace.organization.memberships"`).
  - Supports nested `exists` where `root` references an outer alias.

### Cedar Default-Deny Evaluation
Every `PolicyBlock` (`{ permit: ExprIR[], forbid: ExprIR[] }`) evaluates as:

```text
allowed <=> (OR permit) AND NOT (OR forbid)
```

Empty `permit` always evaluates to `false` (`(1 = 0)` in SQL).

---

## 6. Guarded CTE View Execution Semantics

1. Verify client allowlist (`403 ClientNotAllowed`).
2. Apply `default` values to omitted view `params`, then validate types/constraints (`422 ValidationError`). Undeclared params are rejected.
3. Evaluate `view.access` (`403 Forbidden`). Policies containing `exists` fail closed at view-access level.
4. Compile and execute the Guarded CTE:
   ```sql
   WITH "_guarded" AS (
     SELECT
       CASE WHEN <field_policy> THEN "_t"."col" ELSE NULL END AS "col",
       CASE WHEN <field_policy> THEN 1 ELSE 0 END AS "__vis_col",
       ...
     FROM "entity_table" "_t"
     WHERE (<entity.visibility.row> AND <view.row_scope>)
   )
   SELECT ... FROM "_guarded"
   WHERE <view.where + cursor>
   ORDER BY <allowed sort_by NULLS LAST>, "id" ASC
   LIMIT <limit + 1>
   ```
5. **Key omission vs `null`**: When `__vis_<col>` is `0`, the key is omitted completely from the serialized JSON object. When `__vis_<col>` is `1` and the database value is `NULL`, the key is emitted with value `null`.
6. **Side-channel protection**: All `view.where`, `extra_where`, and cursor predicates execute against `"_guarded"` rather than the base table, preventing inference of redacted field values.
7. **Default sort safety**: When `view.sort_by` is omitted, only `"id"` is sortable (never arbitrary unprojected columns).
8. **NULL-safe keyset cursor pagination**: Uses `NULLS LAST` ordering with tuple tie-breaking (`"id" ASC`) and null-aware cursor predicates. A cursor is bound to its view and sort order. It is encoded, not encrypted: it contains the sort values of the last row.
9. **Batched includes**:
   - `belongs_to`: One batched Guarded CTE query per relation (or `_srv_options` lookup for choice sets), enforcing target entity's row and field visibility.
   - `has_many`: One batched Guarded CTE query per relation filtered by `foreign_key IN (...)`, honoring target entity visibility, `sort_by`, and per-parent `limit` (default `50`).
   - Enforces `query_limits.max_depth` (default `2`).

---

## 7. Deterministic 10-Step Command Pipeline

Every `POST /v1/commands/{commandName}` executes in this exact order:

1. **Authenticate** request (with explicit anonymous fallback only if command lists an `auth: "none"` + `actor_kind: "anonymous"` client) and verify client `auth` method + `actor_kind` match.
2. **Client allowlist check** (`403 ClientNotAllowed`).
3. **Validate `Idempotency-Key` header** (`400 MissingIdempotencyKey` if `idempotency: "required"`; `400 InvalidIdempotencyKey` if malformed).
4. **Validate input schema & apply defaults** (`422 ValidationError`; checks scalar/enum/array/min/max/length/pattern/timestamp, rejects undeclared fields, and allows at most 1000 array items).
5. **Atomic idempotency claim** (`INSERT ... ON CONFLICT DO NOTHING` into `_srv_idempotency` scoped by `(actor_id, command, idem_key)`):
   - An unfinished claim expires after a short lease (`idempotencyLeaseSeconds`, default 60), a completed one after `idempotency_ttl_seconds`. The lease must be longer than the slowest handler.
   - Expired rows (`expires_at <= now`) are atomically reclaimed once. A request that lost its claim this way rolls back with `409 IdempotencyConflict`.
   - Same key + different canonical payload hash → `422 IdempotencyKeyReused`.
   - Same key + `completed` → exact replay with `Idempotent-Replayed: true` (including `application/problem+json` for cached domain errors).
   - Same key + `in_progress` → `409 IdempotencyConflict`.
6. **Begin transaction & validate `choice_set` options** against `_srv_options` (`422 InvalidOption` or `422 OptionArchived`).
7. **Pre-load target** using `target.field ?? "id"` (`FOR UPDATE` on PostgreSQL when `lock: "for_update"` or `optimistic_lock_param` is set). Missing row returns `target.not_found_error` or `403 Forbidden` when `on_not_found: "forbid"`, identical to the response of step 8.
8. **Evaluate `command.access` (Authorization)** *before* checking optimistic lock versions. On SQLite, `target.id` is bound before `compilePolicy` to guarantee left-to-right `?` placeholder order.
9. **Check optimistic lock** (`target[optLockField] === input[optimistic_lock_param]`). Mismatch returns `target.conflict_error` (`409`).
10. **Invoke capability-sandboxed manual handler** with scoped `ctx.actor`, `ctx.client`, `ctx.target`, `ctx.tx` (read-only vs read-write repos with `findById`, `findByIdForUpdate`, `findOne`, `findMany(where, { orderBy, limit })`, `count`, `exists`, and auto-incrementing `update(id, patch, { expectedVersion? })`), `ctx.emit` (transactional `_srv_outbox`), and `ctx.ports`. Only declared `output` fields are returned, event payloads are validated, and a `SrvDomainError` whose code is not in `errors` becomes `500`. Persist completed idempotency row inside the same transaction and return `X-Srv-Invalidates`.

On rollback:
- If `cache_domain_errors: true` and the error is a `SrvDomainError`, persist the problem response as `completed` in `_srv_idempotency`.
- Otherwise, delete the `in_progress` claim so retries can succeed cleanly.

---

## 8. Freeze & Versioning Policy

### Frozen in `srv/1`
- Canonical top-level keys and `additionalProperties: false` schema contract.
- The 8 scalar types (`uuid`, `string`, `int`, `float`, `bool`, `timestamp`, `email`, `json`).
- The 9 comparison operators (`eq`, `neq`, `lt`, `lte`, `gt`, `gte`, `in`, `contains`, `starts_with`).
- The 4 auth methods (`session`, `bearer`, `api_key`, `none`) and 4 actor kinds (`user`, `service`, `agent`, `anonymous`).
- The 3 idempotency modes (`none`, `optional`, `required`).
- Cedar default-deny policy semantics, Guarded CTE key-omission semantics, and the 10-step command pipeline order (including AuthZ-before-optimistic-lock).

### Evolution Rules
- **Allowed within `srv/1`:** Bug fixes, codegen optimizations, additional CLI diagnostics, new database dialect targets, and non-breaking runtime hardening that preserve canonical schema validity and semantics.
- **Requires `srv/2`:** Any change that alters policy evaluation semantics, removes/renames a canonical schema key, adds arbitrary code/SQL inside the spec, adds new top-level DSL primitives, or breaks existing valid `srv/1` documents. A new check that would reject a schema-valid document is added as a warning.

Any change to `packages/srv-format/srv-1.schema.json` or core constants is caught by the Format Freeze Lock test, which compares the SHA-256 of the schema file, in `packages/srv-format/test/format.test.ts`.
