# AGENTS.md — TaskHub (`srv/1` Reference App)

## Required Workflow

1. Edit only `spec/service.spec.ts` for schema, views, commands, and access rules.
2. Run `pnpm --filter taskhub srv:build`, `srv:check`, and `srv:gen`.
3. On spec changes, run `srv diff` with `--fail-on-security-review`. Human approval is required for `AGENT_EXPOSED`, `PUBLIC_ACCESS_ADDED`, `AUTH_METHOD_WEAKENED`, `CHOICE_SET_ROLES_WIDENED`, or `POLICY_WIDENED`.
4. Write command logic ONLY in `src/handlers/*.ts`.
5. Write handler integration tests with `createTestHarness` from `gen/testing.ts` (real in-memory SQLite + 10-step pipeline, no mocks).
6. Verify with `pnpm --filter taskhub typecheck`, `pnpm --filter taskhub srv:test-auth`, and `pnpm test`.

## Forbidden Without Explicit Human Approval

- Do NOT edit `gen/*` or `dist/srv.json` manually.
- Do NOT modify `src/auth.ts`.
- Do NOT run `srv test-auth --update-snapshot` without showing the matrix diff to a human.
