# AGENTS.md — `srv/1` Backend DSL Monorepo

This repository implements the `srv/1` backend DSL (`format: "srv/1"`, not published yet, so the format may still change) with strict *Generation Gap* and AI-native deterministic verification. See `docs/SRV-1-SPEC.md`, `docs/AUTHORING-GUIDE.md`, `docs/API-DESIGN-RATIONALE.md`, and `docs/LESSONS-LEARNED.md` for canonical semantics, authoring DSL syntax, and design rationale.

## Required Workflow for `srv/1` Apps (e.g. `examples/taskhub`)
1. Change data model, views, commands, or access rules ONLY in `spec/service.spec.ts`.
2. Build, validate, and regenerate:
   - `srv build --spec spec/service.spec.ts --out dist/srv.json`
   - `srv check dist/srv.json --json`
   - `srv gen --spec-json dist/srv.json --out gen --dialect sqlite`
3. When evolving an existing spec, run:
   - `srv diff --base-git HEAD dist/srv.json --fail-on-security-review`
   - Any `AGENT_EXPOSED`, `PUBLIC_ACCESS_ADDED`, `AUTH_METHOD_WEAKENED`, `CHOICE_SET_ROLES_WIDENED`, or `POLICY_WIDENED` change requires explicit human approval.
4. Implement or update command business logic ONLY in `src/handlers/*.ts`.
5. Test handlers through the real 10-step pipeline using `createTestHarness` from `gen/testing.ts` (in-memory SQLite, zero mocks).
6. Verify before finishing:
   - `pnpm check` (`pnpm.cmd check` in PowerShell): build, generated files up to date, types, lint, tests
   - `srv test-auth dist/srv.json --snapshot srv.auth-matrix.snap.json`
   - After a change in `packages/srv-codegen` or `packages/srv-spec`: `pnpm gen:all` first, and review the diff in `gen/`.
   - In this repository `srv` is `node packages/srv-cli/bin/srv.js`, or `pnpm --filter <app> srv:build` and the matching scripts.

## Forbidden Without Explicit Human Approval
- Do NOT hand-edit `gen/*` or `dist/srv.json` (auto-generated).
- Do NOT modify `src/auth.ts` or weaken client/actor checks.
- Do NOT run `srv test-auth --update-snapshot` without presenting the matrix diff to a human.
- Do NOT bypass `ctx.tx` / `ctx.emit` with raw SQL strings inside handlers.

## The 8 Golden Conventions
1. Naming: `PascalCase` entities/types, `camelCase` views/commands, `snake_case` fields/params.
2. Implicit system fields: `id` (UUIDv7), `created_at`, `updated_at`, `version` (`optimistic_lock: true`), `created_by_id`.
3. Built-in `User` entity with default `email` visibility (self or admin).
4. Foreign keys & collections: `<name>_id: f.ref("Entity")` creates column, FK (`onDelete`), index, and `belongs_to` relation `<name>`; reverse collections use explicit `rel.hasMany(target, foreignKey)`.
5. Dynamic UI choices: `<name>_id: f.choice("set_key")` uses `_srv_options` with soft archiving.
6. Access patterns: `allow.public()`, `allow.authenticated()`, `allow.self()`, `allow.owner(field?)`, `allow.role(...roles)`, `allow.actorKind(...kinds)`, `allow.any/all(...)`, `allow.where(...)`, and `forbid.where/role/actorKind/owner/self/any/all(...)` (Cedar default-deny).
7. Safe defaults: omitting `clients` includes only `default_exposed: true`; `agent`, `service`, and `anonymous` clients require explicit opt-in.
8. Auto-derived invalidation: declare `writes: [Entity]` to compute `derived.invalidation_map` across `view.from` and `view.include` (`belongs_to` and `has_many`).
