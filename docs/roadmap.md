# Roadmap

## Order

1. ~~**A generator for vard/1** that passes the [HTTP tests](https://github.com/davidtoska/vard-format/tree/main/conformance) on a database.~~ Done for SQLite.
2. ~~**A generator of screens** from a vard-ui/1 document.~~ Done for React: `vard-app gen`.
3. **A real application** built on it. The six larger `srv/1` apps are the candidates: `git show 6d14e68:examples/`. The six apps that were built on vard/1 are in `git show 6010b08:examples/`.
4. **Themes:** CSS, icons and fonts. Today the look is the values at the top of `ui-react/ui.css`, which an app can give other values in its own style sheet. Whether that list is the fixed interface for themes is not decided.
5. **1.0.0 of the four libraries**, which freezes the formats.

## Next for the generator

- **PostgreSQL**, with the same tests. Decimals become `numeric` there, and several requests can run at once.
- ~~**Migrations.**~~ Done: the server makes what cannot lose anything, and a file decides the rest. See [changing a service that is in use](changing-a-service.md).
- ~~**Signing in.**~~ Done: accounts with a password, sessions and invitations, in every new app. See [signing in](signing-in.md). Not built: a second factor, and sending email.
- ~~**Running an app for real.**~~ Done: log, limits, headers, health, a graceful stop, backups, a Docker image and a check of all of it. See [running an app for real](production.md). Not built: a list in the database of who did what, work on a schedule, and removing old events, replies and files that were uploaded and never used.
- **Several requests at once** on SQLite: a connection of its own for views, so that they do not wait for commands.
- **Checked ports:** validate what goes in and out against the document.
- **Contracts:** OpenAPI, and tools for AI agents named `task_create`, since some do not accept a dot.
- **A studio** for looking at a spec in the browser. The one for `srv/1` is in `git show 0ce779b:packages/srv-studio`.
- **Tests in a browser** for the screens.

What is open in each library, and what waits for a person, is in [what we have learned](lessons.md).
