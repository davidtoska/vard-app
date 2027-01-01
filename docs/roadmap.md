# Roadmap

## Order

1. ~~**A generator for vard/1** that passes the [HTTP tests](https://github.com/davidtoska/vard-format/tree/main/conformance) on a database.~~ Done for SQLite, with vard-format 0.1.1.
2. **A real application** built on it. The six larger `srv/1` apps are the candidates: `git show 6d14e68:examples/`.
3. **vard-format 1.0.0**, which freezes the format.

## A format for user interfaces

**vard-ui/1** is in [`vard-ui-format`](../vard-ui-format/README.md), with its language in [`vard-ui-spec`](../vard-ui-spec/README.md). Both are at 0.1.0, with a standard text, a validator and tests. The order from here:

1. ~~Write the interface of a larger app.~~ `examples/fieldops/interface.vard-ui.ts` has eight screens, shown at `/ui.html` beside the interface written by hand. Nothing was added to the format. What it could not say:
   - **Rows inside a row.** The comments and invoices of a work order come with `workOrder.detail`, but a relation to many rows is not a field. They are only shown when the service has a view of their own for them, as it has for photos and hours.
   - **A label for a filter**, and a choice among rows for a filter that is a `uuid`, such as `district_id`.
   - **The default of an input** is not shown in the form. The field is empty, and the service uses the default.
2. ~~A generator of screens from a document.~~ Done for React: `vard-gen --ui vard-ui.json` writes `gen/ui`. The components are in `ui-react/`. It has been run by hand with `examples/tasks` and `examples/fieldops`, and has no tests in a browser yet.
3. Themes: CSS, icons and fonts, after everything else. Today the look is the values at the top of `ui-react/ui.css`, which an app can give other values in its own style sheet. Whether that list is the fixed interface for themes is not decided.
4. Repositories of their own. Both packages are ready to move: each has its own CI, release notes and checks, and `node scripts/ui-standalone.ts <folder>` writes them as two repositories and runs their checks there. `--release` writes them as they are pushed. Both were pushed to [vard-ui-format](https://github.com/davidtoska/vard-ui-format) and [vard-ui-spec](https://github.com/davidtoska/vard-ui-spec) on 1 January 2027, and are tagged `v0.1.0` and `v0.2.0`. The folders here are still what this repository builds with. Next: install both from GitHub at the tag, as the two for services are, and remove the folders.

## Next for the generator

- **PostgreSQL**, with the same tests. Decimals become `numeric` there, and several requests can run at once.
- **Migrations:** compare the schema of two documents, and write the SQL between them. `vard diff` already says which changes touch stored data.
- **Several requests at once** on SQLite: a connection of its own for views, so that they do not wait for commands.
- **Checked ports:** validate what goes in and out against the document.
- **Contracts:** OpenAPI, and tools for AI agents named `task_create`, since some do not accept a dot.
- **A studio** for looking at a spec in the browser. The one for `srv/1` is in `git show 0ce779b:packages/srv-studio`.

## Done from the earlier list

- `gen/meta.ts` is a client edition of the document, without rules.
- `find` in a handler compares and sorts, and `count` counts.
- A caller that is not a stored `User`, and credentials of a wrong form, give a clear answer.
- Handlers in folders by group: `src/handlers/task/create.ts` for `task.create`.
- The log says why a row was reported as not found. The caller is not told.
- A filter is left out of the SQL when its param is missing, so that indexes are used.
- Access is checked before the version.
- The generated code compiles with `strict`.

Older notes, in Norwegian, are in the git history: `git show 14bd269:docs/IDEER-OG-VEIKART.md`.
