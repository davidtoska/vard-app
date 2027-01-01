# vard-gen

Generates complete full-stack applications from a [vard/1](https://github.com/davidtoska/vard-format) document: SQLite database, **Hono** HTTP server, typed handlers, a typed browser client, **React** hooks with automatic view invalidation, a starter Vite + React UI, and test tools. You write the spec and the handlers. Everything about who may read and change what comes from the document.

It builds on four packages, installed from GitHub at a tag:

| Package | Used for |
|---|---|
| [vard-format](https://github.com/davidtoska/vard-format) `v0.3.0` | The standard: the validator, what follows from a document, and the HTTP tests |
| [vard-spec](https://github.com/davidtoska/vard-spec) `v0.3.0` | Writing the document in TypeScript, and the `vard` command |
| [vard-ui-format](https://github.com/davidtoska/vard-ui-format) `v0.2.0` | **vard-ui/1**, a format for the screens of an application, and its validator |
| [vard-ui-spec](https://github.com/davidtoska/vard-ui-spec) `v0.2.0` | Writing the screens in TypeScript, and the `vard-ui` command |

> **Status: an experiment.** The four packages above are being frozen. This repository is where things are tried. The generated Hono + SQLite apps pass all 133 HTTP tests of vard-format, see [what that covers](#conformance).

## From spec to running app

The eight steps, what each generator writes, and where a change starts are in [the workflow](docs/workflow.md).

```sh
pnpm gen                                            # steps 2, 3, 6 and 7 for every app
VARD_DEV_AUTH=1 node examples/fieldops/src/main.ts
```

The same for one app, one command for each step:

```sh
cd examples/fieldops
pnpm vard build service.vard.ts --out vard.json                                        # 2
node ../../src/cli.ts vard.json                                                        # 3
pnpm vard-ui types vard.json --client web --out service.ts                             # 3
pnpm vard-ui build interface.vard-ui.ts --service vard.json --out vard-ui.json         # 6
node ../../src/cli.ts vard.json --ui vard-ui.json                                      # 7
```

For the React frontend:

```sh
pnpm exec vite build --config examples/fieldops/vite.config.ts
# or during development (proxies /api and /health to port 3000):
pnpm exec vite --config examples/fieldops/vite.config.ts
```

`vard-gen [vard.json] [--ui <vard-ui.json>] [--out <folder>] [--check] [--no-scaffold]` writes:

| Files | Written | Content |
|---|---|---|
| `gen/` | every time | `schema.sql`, `types.ts`, `app.ts` (Hono), `meta.ts` (browser-safe metadata), `client.ts`, `react.tsx`, `testing.ts`, and the runtime in `gen/runtime` |
| `gen/ui/` | every time, with `--ui` | The screens of a [vard-ui/1](https://github.com/davidtoska/vard-ui-format) document in React: `app.tsx`, one file in `screens/` for each screen, and the components in `lib/`. `web/App.tsx` shows them |
| `src/handlers/<group>/<name>.ts` | once | A draft of each handler: `task.create` is in `src/handlers/task/create.ts` |
| `test/<command>.test.ts` | with its handler | A first test of each new command, marked `todo` until you have made it right |
| `src/auth.ts`, `src/main.ts`, `test/app.test.ts`, `package.json`, `tsconfig.json` | once | The Hono server around `gen/`. Left out with `--no-scaffold` |
| `vite.config.ts`, `web/*` | once, with `--ui` | The Vite and React start files that show the screens. Left out with `--no-scaffold` |

Files outside `gen/` are never overwritten, and `gen/` is never edited by hand. `--check` writes nothing and fails when `gen/` is not up to date. A document that is not valid is never generated from.

A generated backend runs on Node.js 22.18 or newer without a build step, using `node:sqlite`, `hono` and `@hono/node-server`. `gen/runtime` only imports from `vard-format` and `node:*`; the Hono router lives in `gen/app.ts`.

## Handlers

A handler gets a typed `ctx`, and can only do what the command declares in the spec:

```ts
import type { TaskCreateHandler } from "../../../gen/types.ts";

export const handler: TaskCreateHandler = (ctx) => {
  if (ctx.input.assignee_id && !ctx.tx.User.get(ctx.input.assignee_id)) {
    return ctx.fail("AssigneeNotFound");
  }
  const task = ctx.tx.Task.create({ project_id: ctx.target.id, title: ctx.input.title });
  ctx.emit("TaskCreated", { task_id: task.id, project_id: task.project_id });
  return { task_id: task.id, version: task.version };
};
```

| | |
|---|---|
| `ctx.input`, `ctx.target`, `ctx.actor`, `ctx.now` | Checked input, the row the command is about, the caller, and the time of the request |
| `ctx.tx.<Entity>` | `get`, `find`, `count`, and `create`, `update` and `delete` for what `writes` lists. Stored rows, without policies |
| `ctx.emit`, `ctx.fail`, `ctx.ports` | Only the events, errors and ports the command declares |

`find` takes values to match, and comparisons: `tx.Order.find({ customer_id, total: { gte: "100" } }, { sort_by: [{ field: "number", dir: "desc" }], limit: 1 })`. The comparisons are `gt`, `gte`, `lt`, `lte`, `ne` and `in`. A value that is `undefined` is an error, since leaving it out would match every row. `ctx.actor.id` is a `string` in a command that no client without sign-in can reach.

The types stop a handler that writes a field it may not, and the runtime stops it again if the types are cast away. When a command only stores its input, the draft that vard-gen writes is already the whole handler.

## React client & hooks

`gen/client.ts` exposes typed methods for views, commands, choice sets (`options`), and file uploads/downloads (`files`), with zero Node.js imports. `gen/react.tsx` builds on it:

- `<VardProvider client={client}>` — shares the client and automatically refetches subscribed views when a command returns them in `invalidates`.
- `useVardView(name, request)` — loading/error state, cursor pagination (`loadMore`), and automatic invalidation.
- `useVardCommand(name)` — runs a command, exposes `ApiError` field errors, and invalidates affected views.
- `useVardOptions(set, config)` — lists, creates, and updates/archives choice-set options.
- `useVardUpload(command, input)` — uploads files to `/files/{command}/{input}`.

## What the browser gets

`gen/meta.ts` is the client edition of the document: the names and types of views and commands, enum values, choice sets, and which clients may use what. It holds no rule (`visibility`, `access`, invariants, `where`, `writes`), no events or ports, and no field that no view returns. Everything in a bundle can be read by anyone, so the rules stay on the server. Never import `gen/vard.json` or `gen/app.ts` from `web/`.

## User interfaces

A vard-ui/1 document names the views and commands of one vard/1 service, and is checked against it. `vard-gen --ui vard-ui.json` writes its screens in React, as `gen/ui`, from the components in [`ui-react/`](ui-react).

An app shows them by giving `App` of `gen/ui/app.tsx` its client, as [`examples/tasks/web/App.tsx`](examples/tasks/web/App.tsx) does. `web/` is written once, with the first screens, and by nothing before them. An app with a `web/` folder of its own must do this itself, or show the screens on a page of their own, as [`examples/fieldops/web/ui.tsx`](examples/fieldops/web/ui.tsx) does.

## Tests

`gen/testing.ts` runs the whole Hono application on a database in memory, without mocks:

```ts
const t = createTestApp();
const anna = t.seed("User", { name: "Anna", email: "anna@example.com" });
const web = t.as({ id: anna.id, role: "member", client: "web" });
const made = await web.command("project.create", { slug: "garden", name: "Garden" });
const page = await web.view("project.list", { sort_by: [{ field: "name", dir: "asc" }] });
```

`ok(reply)` fails the test unless the request went well, and gives the answer. `failed(reply, "Forbidden")` does the same for a refusal.

| | |
|---|---|
| `createTestApp({ now, ports, handlers, onEvent, log })` | A clock for the test, the ports a handler calls, a handler to use instead of the one in `src/handlers`, and what the application reports |
| `t.as(actor)`, `t.as(null)` | Requests as a caller with `id`, `role` and `client`, or without credentials: `view`, `command` (with `{ idempotencyKey }`), `options.list`, `options.create`, `options.update`, `upload` and `download` |
| `t.seed(entity, values)` | Stores a row without policies and without a command |
| `t.option(set, key)` | Adds an option to a choice set, and gives its id |
| `t.events()` | The events that commands have emitted, in order |

In a handler, a file is the id that an upload answered with. On a row it is `{ id, filename, content_type, size }`.

## The apps

| App | What it is |
|---|---|
| [`examples/fieldops`](examples/fieldops) | Full-stack showcase: 6 clients, 5 roles, 5 enums, 3 choice sets, 9 entities, 6 events, 2 ports, 10 views, 15 commands, file upload/download, exact decimal math, multi-hop ABAC, and a custom React frontend with live persona switching |
| [`examples/vetclinic`](examples/vetclinic) | A veterinary clinic, built in four steps with `vard diff` between them: 13 entities, 21 commands, and an interface of ten screens written from the guide alone |
| [`examples/library`](examples/library) | A lending library, written from the documentation alone: a catalogue without sign-in, a kiosk, fines as decimals, and ten screens in two languages |
| [`examples/helpdesk`](examples/helpdesk) | A support desk for several organisations, written from the documentation alone: access through membership, an AI agent as a client, and 39 tests that try to get past the rules |
| [`examples/taskhub`](examples/taskhub) | The first app written for `srv/1`, moved to vard/1: projects, tasks, a choice set, events and an AI agent as a client |
| [`examples/tasks`](examples/tasks) | The example of vard-spec. Its handlers are the drafts from vard-gen, unchanged |
| [`test/conformance/staff`](test/conformance/staff), [`casework`](test/conformance/casework) | The two apps of the standard, generated from its documents, with the handlers it describes |

## Conformance

`pnpm conformance` generates nothing, starts both apps of the standard on SQLite in memory, and runs `vard-format/conformance/runner.js` against them over HTTP. All 133 tests pass.

The tests do not cover everything, and neither does this generator:

- **One request at a time.** A command and its transaction run alone, and views wait for it. That is correct, but slow when a handler waits for something outside.
- **No migrations.** `gen/schema.sql` creates tables that are missing. It never changes a table that exists. A database whose tables differ from the document is refused at startup, with a list of what differs.
- **Signing in** is yours to write, in `src/auth.ts`. The draft only has a switch for development. The id it returns must be the id of a stored `User`: the first one is inserted when the service is set up, since no command can make it.
- **Events** are stored with the changes and given to `onEvent` afterwards, again after a restart only when another command runs.
- **Ports** are passed through to the handler. Their input and output are not checked. A port is called inside the transaction, before the changes are stored: what it did outside is not undone if the command then fails.
- **Only SQLite.** Decimals are compared and sorted by functions written in JavaScript, so an index cannot be used for them.

## Working here

```sh
pnpm install   # fetches the four packages from GitHub
pnpm gen       # builds every vard.json and generates every app again
pnpm check     # generated files up to date, types, lint, tests
```

| Folder | Content |
|---|---|
| `src/` | The generator: `generate.ts`, `types.ts`, `meta.ts` and the `vard-gen` command |
| `ui-react/` | The components of the screens, copied into an app as `gen/ui/lib` |
| `runtime/` | The runtime that is copied into every app as `gen/runtime` |
| `examples/` | Apps written with vard-spec and vard-ui-spec |
| `test/` | Tests of the generator and the runtime, and the conformance apps |

## License

[MIT](LICENSE)
