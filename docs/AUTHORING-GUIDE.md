# `srv/1` — Authoring Guide (`@srv/spec`, Runtime & Testing)

This guide documents the **TypeScript authoring DSL** (`@srv/spec`), the **HTTP/runtime envelopes** emitted by `@srv/codegen`, and **programmatic testing** (`createTestHarness` and `runTestAuth`). For the frozen JSON IR contract (`dist/srv.json`), see [`SRV-1-SPEC.md`](SRV-1-SPEC.md).

---

## 1. Minimal End-to-End `spec/service.spec.ts`

Note the key difference from canonical `srv.json`: `defineService(...)` takes **arrays** for `types`, `entities`, `views`, `commands`, `events`, and `ports`, and each builder takes **2 arguments** `(name, def)`. `clients` is a record map where **`label` is required**.

```ts
import {
  allow,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  port,
  rel,
  view,
} from "@srv/spec";

const Status = enumType("Status", ["draft", "published"]);

const Note = entity("Note", {
  fields: {
    title: f.string().length(1, 120),
    priority: f.int().min(1).max(5).default(3),
    status: f.ref(Status).default("draft"),
    author_id: f.ref("User").onDelete("restrict"),
    category_id: f.choice("note_category", { managed_by_roles: ["admin"] }).optional(),
  },
  invariants: {
    valid_priority: e.and(e.gte("row.priority", 1), e.lte("row.priority", 5)),
  },
  visibility: {
    row: {
      permit: allow.authenticated(),
      forbid: forbid.all(allow.role("viewer"), forbid.where(e.eq("row.status", "draft"))),
    },
  },
});

const listNotes = view("listNotes", {
  from: Note,
  access: allow.authenticated(),
  params: {
    q: f.string().optional(),
    statuses: f.array(f.ref(Status)).optional(),
  },
  where: [
    { field: "title", op: "contains", param: "q", optional: true },
    { field: "status", op: "in", param: "statuses", optional: true },
  ],
  row_scope: allow.where(e.eq("row.status", "published")),
  fields: ["id", "title", "priority", "status", "author_id", "category_id", "version"],
  include: {
    author: { fields: ["id", "name", "email"] },
    category: { fields: ["id", "key", "label", "active"] },
  },
  sort_by: ["priority", "id"],
});

const NotePublished = event("NotePublished", {
  payload: { note_id: f.uuid() },
});

const MailerPort = port("MailerPort", {
  methods: {
    send: {
      input: { to: f.email(), subject: f.string() },
      output: { ok: f.bool() },
    },
  },
});

const publishNote = command("publishNote", {
  access: {
    permit: allow.role("editor", "admin"),
    forbid: forbid.owner("author_id"), // Separation of Duties
  },
  clients: ["web"],
  idempotency: "required",
  input: { note_id: f.uuid(), expected_version: f.int() },
  output: { note_id: f.uuid(), status: f.ref(Status), version: f.int() },
  errors: { NoteNotFound: 404, VersionConflict: 409 },
  target: {
    name: "note",
    entity: Note,
    by: "note_id",
    field: "id",
    lock: "for_update",
    optimistic_lock_param: "expected_version",
    not_found_error: "NoteNotFound",
    on_not_found: "forbid",
    conflict_error: "VersionConflict",
  },
  reads: [Note],
  writes: [Note],
  emits: [NotePublished],
  uses_ports: [MailerPort],
});

export default defineService({
  service: { id: "acme.notes", name: "Notes", version: "1.0.0" },
  clients: {
    web: { label: "Web App", auth: "session", actor_kind: "user", default_exposed: true },
    agent: { label: "AI Agent", auth: "api_key", actor_kind: "agent", default_exposed: false },
  },
  auth: { roles: ["viewer", "editor", "admin"], default_role: "viewer" },
  user_entity: {
    fields: { display_title: f.string().length(0, 80).optional() },
    visibility: {
      row: allow.authenticated(),
      fields: { email: allow.any(allow.self(), allow.role("admin")) },
    },
  },
  types: [Status],
  entities: [Note],
  views: [listNotes],
  commands: [publishNote],
  events: [NotePublished],
  ports: [MailerPort],
});
```

---

## 2. Field Builders (`f.*`)

| Factory | Kind | Allowed constraint / modifier methods |
|---|---|---|
| `f.string()`, `f.email()` | `"string"` | `.length(min, max?)`, `.pattern(regex)` |
| `f.int()`, `f.float()` | `"number"` | `.min(n)`, `.max(n)` |
| `f.ref(target)` | `"ref"` | Entity ref (`"User"`, `EntityVar`) or enum ref (`EnumVar`, `"EnumName"`). Chain `.onDelete("cascade" \| "restrict" \| "set_null")` on entity FKs. |
| `f.choice(setKey, opts?)` | `"ref"` | Dynamic `_srv_options` FK. Registers `choice_sets[setKey]` inline — there is **no** top-level `choice_sets` key on `defineService`. `opts`: `{ managed_by_roles?: string[] }` (defaults to `["admin"]`). |
| `f.uuid()`, `f.bool()`, `f.timestamp()`, `f.json()` | `"other"` | Common modifiers only |
| `f.array(builder)` | preserves kind | Allowed on view `params`, command `input`/`output`, event `payload`, and port `input`/`output` (forbidden on entity columns). |

**Static enums:** There is no `f.enum(...)`. Declare with `const Status = enumType("Status", [...])`, register in `defineService({ types: [Status] })`, and reference with `f.ref(Status)`.

**Common modifiers:**
- `.optional()` sets **both** `optional: true` and `nullable: true` (emits `T | null | undefined` on inputs/params).
- `.nullable()` sets `nullable: true` (emits `T | null`).
- `.describe(text)` adds a `description` for readers of the API (OpenAPI and MCP).
- `.unique()`, `.default(value)`, `.renamedFrom(oldName)`, `.deprecated()`.
- `.length()`/`.pattern()` on numeric fields or `.min()`/`.max()` on string fields fail both TypeScript (`FieldBuilder<TKind>`) and `validateSpec()` (`INCOMPATIBLE_FIELD_CONSTRAINT`).

**Implicit entity fields & options:** Entities automatically receive `id`, `created_at`, `updated_at`, `version` (`optimistic_lock: true`), and `created_by_id` (opt out with `track_creator: false`, recommended when anonymous clients write rows).

**Relations:** Foreign keys named `<name>_id` synthesize `belongs_to` relation `<name>`. Reverse collections must be declared explicitly: `relations: { items: rel.hasMany("Item", "parent_id") }`.

**Indexes & invariants:**
- Only unique constraints and foreign-key columns get an index automatically. A view that filters on one column and sorts on another needs one of its own, for example `indexes: [{ fields: ["project_id", "created_at", "id"] }]`.
- `indexes: [{ fields: ["tenant_id", "code"], unique: true }]`
- `f.int()` holds whole numbers within ±(2^53 − 1). `f.timestamp()` takes RFC 3339 with a time zone and is stored as UTC with milliseconds. Convert a browser `datetime-local` value with `new Date(value).toISOString()` first.
- `invariants: { name: ExprIR }` (row-only predicates compiled to SQL `CHECK` constraints; no `exists`).

---

## 3. Policies (`allow.*` / `forbid.*`) — Cedar Semantics

Every `PolicyBlock` evaluates as `(OR permit) AND NOT (OR forbid)`.

- **`AllowRule`:** `allow.public()`, `allow.authenticated()`, `allow.self()`, `allow.owner(field?)`, `allow.role(...roles)`, `allow.actorKind(...kinds)`, `allow.any(...AllowRule[])`, `allow.all(...AllowRule[])`, `allow.where(expr)`.
- **`ForbidRule`:** `forbid.where(expr)`, `forbid.role(...roles)`, `forbid.actorKind(...kinds)`, `forbid.owner(field?)`, `forbid.self()`, `forbid.all(...PolicyRule[])`, `forbid.any(...PolicyRule[])`.
- **Do NOT nest `forbid.*` inside `permit`, `allow.all()`, or `allow.any()`** — TypeScript and `desugarPolicy()` reject it because it would silently turn into a contradictory `permit` clause. Always separate them:

```ts
// Correct
access: {
  permit: allow.role("admin", "dispatcher"),
  forbid: forbid.role("safety_auditor"),
}

// Also correct: compound condition inside forbid.all()
forbid: forbid.all(allow.role("viewer"), forbid.where(e.eq("row.status", "archived")))
```

---

**`entity.visibility` protects views, not commands.** A command reads its target without row or field policies. State who may use the target in `access`, for example with `forbid.where(e.eq("target.is_private", true))`; see `createTask` in `examples/taskhub`.

---

## 4. Expressions (`e.*`)

- **Strings:** a string that looks like a path (`"row.status"`, `"actor.id"`, `"target.owner_id"`) is a variable, every other string is a literal. Use `e.lit("row.status")` for literal text of that form.

- **Time:** `e.now()` is the time of the request, the same value everywhere in one policy decision. Use it for access that ends: `allow.where(e.gt("row.expires_at", e.now()))`. A row without `expires_at` is then not visible. There is no date arithmetic: store the end time in a column. It is not allowed in `invariants`. In tests, set the clock with `createTestHarness({ handlers, now: () => new Date("2026-03-01T00:00:00Z") })`.
- Variables & literals: `e.var("row.field")`, `e.col("alias", "field")`, `e.lit(val)`.
- Logic & null checks: `e.and(...)`, `e.or(...)`, `e.not(x)`, `e.isNull(x)`.
- Comparisons (camelCase helper for `starts_with`): `e.eq`, `e.neq`, `e.lt`, `e.lte`, `e.gt`, `e.gte`, `e.in`, `e.contains`, `e.startsWith`.
- Existential traversal (**3 arguments** for `e.exists`, 4 for `e.existsFrom`):
  - `e.exists(relationPath, alias, where)` — dot-separated hops supported (e.g. `"organization.memberships"`).
  - `e.existsFrom(root, relationPath, alias, where)` — traverse from an explicit root (`"target"`, `"loaded.<name>"`, or an outer alias).
- **`noUncheckedIndexedAccess` tip:** Inside the callback `(m) => ...`, `m.user_id` is typed as `ExprIR | undefined` under strict `noUncheckedIndexedAccess: true`. Prefer `e.col(alias, "user_id")` (or `e.var("m.user_id")`) instead of `m.user_id!`.

---

## 5. Views (`view(name, def)`)

- `fields: string[]` is **required**.
- `where` is an **array** of filter descriptors, **not** an `ExprIR`:
  ```ts
  where: [{ field: "title", op: "contains", param: "q", optional: true }]
  ```
  When a referenced param is `.optional()`, the matching `where` entry **must** repeat `optional: true` (otherwise `srv build` fails with `WHERE_OPTIONAL_MISMATCH`).
- `row_scope` takes a **`PolicyInput`** (wrap expressions in `allow.where(...)`).
- `include` entries require **`fields: string[]`**. On `has_many` includes, optional `limit` defaults to `50` and `sort_by` takes `Array<{ field: string; dir: "asc" | "desc" }>` (whereas top-level `view.sort_by` takes `string[]`).
- An include has no `where`. To show a filtered collection, declare a view with `from` set to the child entity and filter in its `row_scope`.
- Relationship checks (`exists`) belong in `row_scope`, not in `access`. A caller who only fails `row_scope` gets `200` with an empty list.
- `query_limits`: `{ default_limit?, max_limit?, max_depth? }` (default `max_depth: 2`).

---

## 6. Commands, Events & Ports

- `command.errors` is `Record<string, number>` (HTTP status codes, e.g. `{ ItemNotFound: 404, VersionConflict: 409 }`).
- `command.target`:
  - Required keys: `name`, `entity`, `by` (input param name), `not_found_error` (must be declared in `errors`).
  - Optional keys: `field` (target column, defaults to `"id"` — use for natural-key lookup like `"vin"` or `"code"`), `lock` (`"none" | "for_update"`), `optimistic_lock_param` (lives **inside** `target`; requires `conflict_error` declared in `errors`), `on_not_found` (`"not_found" | "forbid"`).
- `idempotency`: `"none" | "optional" | "required"`, default `"optional"` (plus `idempotency_ttl_seconds?` and `cache_domain_errors?`).
- **Errors:** a handler can only throw codes declared in `errors` (and `VersionConflict` from `update`). Any other code is treated as a bug and gives `500`.
- **Output:** only fields declared in `output` reach the caller. `ctx.tx` and `ctx.target` are privileged reads without row and field policies.
- **Writes:** `insert()` and `update()` write every column they are given, so pick fields one by one instead of spreading `input`.
- **Changing a number you have read:** load the row with `ctx.tx.X.findByIdForUpdate(id)` first, so two requests cannot start from the same value. Lock several rows in a fixed order. `update(id, patch, { expectedVersion })` gives `409 VersionConflict` when the row has changed.
- **Ports:** call them last, after every check and write. They are not rolled back.
- **Port interface naming:** `@srv/codegen` appends `Port` only when the port name does **not** already end with `Port` (`Mailer` → `MailerPort`, `InsuranceVerifyPort` → `InsuranceVerifyPort`).
- **Defaulted inputs inside handlers:** `CommandInput` marks fields with `.default(...)` as optional (`?`) because clients may omit them. Even though Step 4 runs `applyFieldDefaults` before invoking your handler, coalesce with `input.field ?? defaultVal` inside handlers under strict TypeScript.

---

### Descriptions and handler notes

- `description` is optional on the service, entities, fields (`.describe(text)`), enum types (third argument of `enumType`), views, commands, events, ports and port methods. View, command, service and field descriptions appear in OpenAPI, and the first two plus input fields in the MCP manifest. Do not put internal details there.
- `handler_notes: string[]` on a command is pseudocode for whoever writes the handler, one line per item. It becomes a comment above the handler type in `gen/handlers.ts`. It is never executed and never sent to clients.

```ts
handler_notes: [
  "if assignee_id is given and no such User exists: throw AssigneeNotFound",
  "insert Task with status todo",
],
```

---

## 7. HTTP & Runtime Protocol

| Endpoint | Method | Success Body / Status |
|---|---|---|
| `/v1/views/{viewName}` | `POST` | `200` `{ items: T[], page_info: { has_more, next_cursor } }` |
| `/v1/commands/{commandName}` | `POST` | `200` `{ data: TOutput, meta: { command, invalidates } }` + `X-Srv-Invalidates` header |
| `/v1/system/options/{set_key}` | `GET` | `200` active/all options for choice set |
| `/v1/system/options/create` | `POST` | `201 Created` |
| `/v1/system/options/{update,reorder,archive}` | `POST` | `200` |

- **Error format:** RFC 9457 `application/problem+json` (`{ type, title, status, detail, code, errors?, error_id? }`). `500` responses carry `error_id`, which is also passed to `onError`.
- **Requests:** `POST` needs `Content-Type: application/json` (`415` otherwise). Undeclared params and input fields give `422`.
- **`createServer` options:** `onError(err, info)`, `allowedOrigins` (checked when a `POST` has an `Origin` header) and `idempotencyLeaseSeconds`. A cookie-based `authenticate()` must also set `SameSite=Lax` or `Strict`.
- **`authenticate(req)`** returns `null` for a caller without valid credentials. A role that is not in `auth.roles` gives `401`.
- **Not in the router:** TLS, CORS, rate limiting and body size. `serveNode` limits the body size.
- **SQLite:** a file database uses WAL, which makes `-wal` and `-shm` files next to it and does not work on network drives. One process runs one transaction at a time.
- **Safe retries:** the SDK makes a new `Idempotency-Key` per call. Pass `idempotencyKey` yourself to make a retry safe.
- **`401` vs `403`:** Unauthenticated callers hitting non-public views/commands or mutating `/v1/system/options/*` receive `401`. Authenticated callers failing client allowlist or Cedar policy receive `403`.
- **Generated client SDKs (`gen/clients/<id>.ts`):** Throw `SrvClientError` with `err.problem` (`ProblemDetails`), never flat `err.status`/`err.code`.
- **Service/agent actors and `actor.id`:** `allow.authenticated()` checks `actor.id !== null`, so non-anonymous `service`/`agent` actors must supply a non-null `actor.id`. If an entity keeps the default `created_by_id NOT NULL REFERENCES user(id)`, either insert with a valid user ID (or set `track_creator: false`).

---

## 8. Testing & Verification

- **`createTestHarness` (`gen/testing.ts`):**
  - Accepts `{ handlers, ports?, onError? }`.
  - Exposes `{ db, server, fetch, seedUser, seedOption, asActor, anonymous, getOutbox, close }`.
  - Note: if `user_entity` adds non-nullable columns, pass them to `seedUser(...)`.
  - To use a generated client SDK directly against the harness, pass a wrapper around `harness.fetch` that sets the `x-srv-test-auth` header to `JSON.stringify(authResult)`.
- **Programmatic `runTestAuth` (`@srv/cli`):**
  ```ts
  import { runTestAuth } from "@srv/cli";
  const { result, report } = await runTestAuth("path/to/dist/srv.json", {
    snapshotPath: "path/to/srv.auth-matrix.snap.json",
  });
  // result: { ok, exitCode, message }
  // report: { valid, invariants, matrix: { format: "srv/1-auth-matrix", service, matrix }, snapshotStatus, snapshotDiffs }
  ```
- **Synthetic invariant tip for `srv test-auth`:** When declaring a numeric range `CHECK` invariant (e.g. `0 <= risk_score <= 100`), also declare `.min(0).max(100)` on the field so `srv test-auth` clamps synthetic seed values inside the valid range.
- **Real PostgreSQL:** set `SRV_TEST_PG_URL` (trust authentication, PostgreSQL 18) to run this repository's SQL and router tests on PostgreSQL as well.
- **Spec in several files:** relative imports must end in `.ts`, and only type syntax that can be stripped is allowed. The `tsconfig.json` from `srv init` has the two flags this needs.
