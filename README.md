# vard-gen

Generates a complete application from a [vard/1](https://github.com/davidtoska/vard-format) document: the database, the HTTP server, typed handlers, a typed client and tools for tests. You write the spec and the handlers. Everything about who may read and change what comes from the document.

It builds on two packages, installed from GitHub at the same version:

| Package | Used for |
|---|---|
| [vard-format](https://github.com/davidtoska/vard-format) `v0.1.1` | The standard: the validator, what follows from a document, and the HTTP tests |
| [vard-spec](https://github.com/davidtoska/vard-spec) `v0.1.1` | Writing the document in TypeScript, and the `vard` command |

> **Status: an experiment.** The two packages above are being frozen. This repository is where things are tried. The generated apps pass all 133 HTTP tests of vard-format 0.1.1 on SQLite, see [what that covers](#conformance).

## From spec to running app

```sh
pnpm vard build examples/taskhub/service.vard.ts --out examples/taskhub/vard.json
node src/cli.ts examples/taskhub/vard.json
VARD_DEV_AUTH=1 node examples/taskhub/src/main.ts
```

`vard-gen [vard.json] [--out <folder>] [--check] [--no-scaffold]` writes:

| Files | Written | Content |
|---|---|---|
| `gen/` | every time | `schema.sql`, `types.ts`, `app.ts`, `client.ts`, `testing.ts`, and the runtime in `gen/runtime` |
| `src/handlers/<group>/<name>.ts` | once | A draft of each handler: `task.create` is in `src/handlers/task/create.ts` |
| `src/auth.ts`, `src/main.ts`, `test/app.test.ts`, `package.json`, `tsconfig.json` | once | What an app needs around `gen/`. Left out with `--no-scaffold` |

Files outside `gen/` are never overwritten, and `gen/` is never edited by hand. `--check` writes nothing and fails when `gen/` is not up to date. A document that is not valid is never generated from.

A generated app runs on Node.js 22.18 or newer without a build step, and depends only on `vard-format`. The database is SQLite, through `node:sqlite`.

## Handlers

A handler gets a typed `ctx`, and can only do what the command declares in the spec:

```ts
import type { TaskCreateHandler } from "../../../gen/types.ts";

export const handler: TaskCreateHandler = (ctx) => {
  if (ctx.input.assignee_id && !ctx.tx.User.get(ctx.input.assignee_id)) {
    ctx.fail("AssigneeNotFound");
  }
  const task = ctx.tx.Task.create({ project_id: ctx.target.id, title: ctx.input.title });
  ctx.emit("TaskCreated", { task_id: task.id, project_id: task.project_id });
  return { task_id: task.id, version: task.version };
};
```

| | |
|---|---|
| `ctx.input`, `ctx.target`, `ctx.actor`, `ctx.now` | Checked input, the row the command is about, the caller, and the time of the request |
| `ctx.tx.<Entity>` | `get`, `find`, and `create`, `update` and `delete` for what `writes` lists. Stored rows, without policies |
| `ctx.emit`, `ctx.fail`, `ctx.ports` | Only the events, errors and ports the command declares |

The types stop a handler that writes a field it may not, and the runtime stops it again if the types are cast away. When a command only stores its input, the draft that vard-gen writes is already the whole handler.

## Tests

`gen/testing.ts` runs the whole application on a database in memory, without mocks:

```ts
const t = createTestApp();
const anna = t.seed("User", { name: "Anna", email: "anna@example.com" });
const web = t.as({ id: anna.id, role: "member", client: "web" });
const made = await web.command("project.create", { slug: "garden", name: "Garden" });
const page = await web.view("project.list", { sort_by: [{ field: "name", dir: "asc" }] });
```

## The apps

| App | What it is |
|---|---|
| [`examples/taskhub`](examples/taskhub) | The first app written for `srv/1`, moved to vard/1: projects, tasks, a choice set, events and an AI agent as a client |
| [`examples/tasks`](examples/tasks) | The example of vard-spec. Its handlers are the drafts from vard-gen, unchanged |
| [`test/conformance/staff`](test/conformance/staff), [`casework`](test/conformance/casework) | The two apps of the standard, generated from its documents, with the handlers it describes |

The six other `srv/1` apps (campus-lms, clinic-care, fleet-dispatch, ledger-vault, marketplace-hub, nexus-erp) are not moved yet. They are in the git history: `git show 6d14e68:examples/nexus-erp/spec/service.spec.ts`.

## Conformance

`pnpm conformance` generates nothing, starts both apps of the standard on SQLite in memory, and runs `vard-format/conformance/runner.js` against them over HTTP. All 133 tests of vard-format 0.1.1 pass.

The tests do not cover everything, and neither does this generator:

- **One request at a time.** A command and its transaction run alone, and views wait for it. That is correct, but slow when a handler waits for something outside.
- **No migrations.** `gen/schema.sql` creates tables that are missing. It never changes a table that exists.
- **Signing in** is yours to write, in `src/auth.ts`. The draft only has a switch for development.
- **Events** are stored with the changes and given to `onEvent` afterwards, again after a restart only when another command runs.
- **Ports** are passed through to the handler. Their input and output are not checked.
- **Only SQLite.** Decimals are compared and sorted by functions written in JavaScript, so an index cannot be used for them.

## Working here

```sh
pnpm install   # fetches vard-format and vard-spec from GitHub
pnpm gen       # builds every vard.json and generates every app again
pnpm check     # generated files up to date, types, lint, tests
```

| Folder | Content |
|---|---|
| `src/` | The generator: `generate.ts`, `types.ts` and the `vard-gen` command |
| `runtime/` | The runtime that is copied into every app as `gen/runtime` |
| `test/` | Tests of the generator and the runtime, and the conformance apps |

## License

[MIT](LICENSE)
