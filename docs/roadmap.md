# Roadmap

## Order

1. ~~**A generator for vard/1** that passes the [HTTP tests](https://github.com/davidtoska/vard-format/tree/main/conformance) on a database.~~ Done for SQLite, with vard-format 0.1.1.
2. **A real application** built on it. The six larger `srv/1` apps are the candidates: `git show 6d14e68:examples/`.
3. **vard-format 1.0.0**, which freezes the format.

## Next for the generator

- **PostgreSQL**, with the same tests. Decimals become `numeric` there, and several requests can run at once.
- **Migrations:** compare the schema of two documents, and write the SQL between them. `vard diff` already says which changes touch stored data.
- **Several requests at once** on SQLite: a connection of its own for views, so that they do not wait for commands.
- **Checked ports:** validate what goes in and out against the document.
- **Contracts:** OpenAPI, and tools for AI agents named `task_create`, since some do not accept a dot.
- **A studio** for looking at a spec in the browser. The one for `srv/1` is in `git show 0ce779b:packages/srv-studio`.

## Done from the earlier list

- Handlers in folders by group: `src/handlers/task/create.ts` for `task.create`.
- The log says why a row was reported as not found. The caller is not told.
- A filter is left out of the SQL when its param is missing, so that indexes are used.
- Access is checked before the version.
- The generated code compiles with `strict`.

Older notes, in Norwegian, are in the git history: `git show 14bd269:docs/IDEER-OG-VEIKART.md`.
