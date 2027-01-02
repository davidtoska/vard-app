# Roadmap

## Order

1. ~~**A generator for vard/1** that passes the [HTTP tests](https://github.com/davidtoska/vard-format/tree/main/conformance) on a database.~~ Done for SQLite.
2. ~~**A generator of screens** from a vard-ui/1 document.~~ Done for React: `vard-app gen`.
3. **A real application** built on it. The six larger `srv/1` apps are the candidates: `git show 6d14e68:examples/`. The six apps that were built on vard/1 are in `git show 6010b08:examples/`.
4. **Themes:** CSS, icons and fonts. The values at the top of `ui-react/ui.css` are the fixed interface for the look, and the names of the classes are not: see "The look" in [the components](components.md). Left: whether an app may replace a component with its own.
5. **1.0.0 of the four libraries**, which freezes the formats.

## Next for the generator

- **PostgreSQL**, with the same tests. Decimals become `numeric` there, and several requests can run at once.
- ~~**Migrations.**~~ Done: the server makes what cannot lose anything, and a file decides the rest. See [changing a service that is in use](changing-a-service.md).
- ~~**Signing in.**~~ Done: accounts with a password, sessions and invitations, in every new app. See [signing in](signing-in.md). Not built: a second factor, and sending email.
- ~~**Running an app for real.**~~ Done: log, limits, headers, health, a graceful stop, backups, a Docker image and a check of all of it. See [running an app for real](production.md). Not built: a list in the database of who did what, and removing old events, replies and files that were uploaded and never used.
- **Several requests at once** on SQLite: a connection of its own for views, so that they do not wait for commands. Until then a command is ended after 30 seconds, and a slow port is called from `onEvent`, where nobody waits. It is not a small change: who is calling, and with which role, is read again when a request gets its turn, and a view must go on seeing what the same user stored a moment before.
- **Checked ports:** validate what goes in and out against the document.
- **Contracts** for the clients that are not the screens: OpenAPI, and tools for AI agents named `task_create`, since some do not accept a dot. Until then such a client has `gen/client.ts` and `gen/types.ts`, or the addresses in chapter 4 of vard-format. Both are of the whole service, and not of one client, since every client uses them: a call that the client may not make is answered `ClientNotAllowed`.
- **A studio** for looking at a spec in the browser. The one for `srv/1` is in `git show 0ce779b:packages/srv-studio`.
- **Tests in a browser** for the screens.

What is open in each library is under "Open questions" in its changelog, and in the issues of its repository on GitHub. What is open here is in the [issues of vard-app](https://github.com/davidtoska/vard-app/issues).

## Waiting for a person

- A review of the sign-in by somebody who did not write it: `runtime/auth.ts`, `runtime/password.ts` and `ui-react/sign-in.tsx`.
- The names of three codes, before a freeze: `CLIENT_ALWAYS_DENIED` in vard-format, `RELATION_TWICE` in vard-ui-format, and `NOT_COMPILED` in vard-ui-spec.
- Whether an app may replace a named component with its own. Wanted, not built.
