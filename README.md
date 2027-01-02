# vard-app

From an idea to an application. You describe the service and its screens, and vard-app makes the rest: a **Node.js** server on **SQLite** with **Hono**, typed handlers, a typed client for the browser, and screens in **React**.

The stack is chosen for you. That is the point: the one who needs an app, often an AI, has less to think about, and what is hard is kept out of the way.

> **Status: a first draft.** The formats it builds on are being frozen. The generated apps pass every HTTP test of vard-format, see [what that covers](#conformance).

## The principle

**The safe way is the easy way.** Nothing is visible and nothing can be changed unless the service says so. The types show the author what a command may do, and a mistake shows while the code is written. The types are a railing, not a cage.

## Start an app

You need Node.js 22.18 or newer. Nothing else.

```sh
npx github:davidtoska/vard-app init my-app   # a small app that runs, installed and generated
cd my-app
npm run check            # generated files up to date, types, tests
npm run dev              # the server on port 3000, the screens on http://localhost:5173
```

`init` makes the app in an empty folder. In a folder that already has a `package.json`, install vard-app and run `npx vard-app new`, then `npm install` and `npm run gen`: it adds what an app needs, and keeps what is there.

An app made with an older version is moved as [docs/upgrading.md](docs/upgrading.md) says, in order. What each version brings is in the [changelog](CHANGELOG.md).

The first install takes a minute or two: npm builds vard-app and two of its libraries from their sources.

The app starts as a small one that is whole: notes that belong to the one who wrote them, with a service, handlers, tests and a screen. You change it into yours. `vard-app new --empty` starts without it.

You write in four places, in this order. `npm run gen` does the four steps between, so run it after step 1 and after step 5:

| Step | You write | In | How to write it |
|---|---|---|---|
| 1 | The data, the views, the commands, and who may see and do what | `service.vard.ts` | [The guide to vard-spec](https://github.com/davidtoska/vard-spec/blob/main/docs/guide.md), in `node_modules/vard-spec/docs/guide.md` |
| 4 | What each command does, and tests of it | `src/handlers/`, `test/` | [Handlers](#handlers) and [tests](#tests) below |
| 5 | The screens | `interface.vard-ui.ts` | [The guide to vard-ui-spec](https://github.com/davidtoska/vard-ui-spec/blob/main/docs/guide.md), in `node_modules/vard-ui-spec/docs/guide.md` |
| 8 | The look | `web/styles.css` | The values at the top of `gen/ui/lib/ui.css` |

[The two languages](docs/workflow.md#the-two-languages) shows both in the smallest app that is whole.

Every command of an app is a script in its `package.json`:

| Command | What it does |
|---|---|
| `npm run gen` | Checks the service and the screens, and writes everything generated |
| `npm run check` | Fails when a generated file is not up to date, and runs the types and the tests |
| `npm run approve` | Shows what nobody has approved yet: who may see or do more than before, and what becomes of stored rows |
| `npm test`, `npm run test:watch` | Only the tests, once or each time a file changes |
| `npm run typecheck` | Only the types |
| `npm run dev` | The server on port 3000 and the screens on port 5173, where you choose who to be |
| `npm run user` | Who can sign in: makes the first administrator, and a new link for a forgotten password |
| `npm run dev:api`, `npm run dev:web` | The two halves of `dev`, each alone |
| `npm run build` | Builds the screens to `dist/web`, where the server serves them |
| `npm start` | The server as it runs for real |
| `npm run db:reset` | Removes the database for development |
| `npm run production` | Whether the app is ready for others to use, and what is not |
| `npm run db:create`, `npm run backup`, `npm run restore` | The database where the app runs: made the first time, backed up while the server runs, and put back |
| `npm run release`, `npm run migration <name>` | For a service that is in use: what is released, and what the stored rows become when it changes |
| `npm run db:try`, `npm run db:migrate` | Applies that, on a copy and for real |

The eight steps behind this, what is written when, where each file of an app is, and where a change starts are in [the workflow](docs/workflow.md). What to do with rows that are stored when a service changes is in [changing a service that is in use](docs/changing-a-service.md). Who can sign in, and how, is in [signing in](docs/signing-in.md). How an app is run where others use it, with its log, limits, backups and Docker image, is in [running an app for real](docs/production.md).

## The command

```
vard-app init [folder]    Makes a start app in an empty folder: the files of "new", then
                          "npm install" and "gen". --no-install: only the files.
vard-app new [folder]     Starts an app in the folder: a small app that runs, and a guide.
                          --empty: only the packages and the guide.
vard-app gen [folder]     Checks the service and the screens, and writes everything generated.
vard-app check [folder]   Writes nothing, and fails if a generated file is not up to date.
vard-app approve [folder] Shows what nobody has approved yet: who may see or do more than
                          before. --by "<name>": a person, who approves it.
vard-app dev [folder]     Runs the server and the screens for development: a request says
                          itself who it is from. --api: only the server.
vard-app reset [folder]   Removes the database for development, data/<service id>.db.
vard-app production [folder]
                          Whether the app is ready for others. --url <address>: also a server
                          that runs. --files: the Dockerfile, the CI and the scripts it lacks,
                          and the guide of this version beside an older AGENTS.md.
vard-app release          Says that the service as it is now is the one in use. --check, --from <vard.json>.
vard-app migration <name> Drafts what the stored rows become after a change that could lose something.
```

## What it builds on

Four libraries, installed from GitHub at a tag. An app gets the same tags as its vard-app.

| Package | Used for |
|---|---|
| [vard-format](https://github.com/davidtoska/vard-format) `v0.4.0` | **vard/1**, the standard for a service: the validator, what follows from a document, and the HTTP tests |
| [vard-spec](https://github.com/davidtoska/vard-spec) `v0.4.0` | Writing the service in TypeScript |
| [vard-ui-format](https://github.com/davidtoska/vard-ui-format) `v0.3.0` | **vard-ui/1**, the format for the screens, and its validator |
| [vard-ui-spec](https://github.com/davidtoska/vard-ui-spec) `v0.3.0` | Writing the screens in TypeScript |

## What is generated

`vard-app gen` ends with `vard-app generate [vard.json] [--ui <vard-ui.json>] [--out <folder>] [--check] [--no-scaffold]`, which writes:

| Files | Written | Content |
|---|---|---|
| `gen/` | every time | `schema.sql`, `types.ts`, `app.ts` and `server.ts` (Hono), `ops.ts` (the database where the app runs), `meta.ts` (browser-safe metadata), `client.ts`, `react.tsx`, `testing.ts`, and the runtime in `gen/runtime` |
| `gen/ui/` | every time, with `--ui` | The screens of a [vard-ui/1](https://github.com/davidtoska/vard-ui-format) document in React: `app.tsx`, one file in `screens/` for each screen, `sign-in.tsx`, and [the components](docs/components.md) in `lib/`. `web/App.tsx` shows them |
| `src/handlers/<group>/<name>.ts` | once | A draft of each handler: `task.create` is in `src/handlers/task/create.ts` |
| `test/<command>.test.ts` | with its handler | A first test of each new command, marked `todo` until you have made it right |
| `src/auth.ts`, `src/main.ts`, `src/config.ts`, `test/app.test.ts`, `test/sign-in.test.ts`, `package.json`, `tsconfig.json` | once | What the server in `gen/server.ts` is given. Left out with `--no-scaffold` |
| `vite.config.ts`, `web/*` | once, with `--ui` | The Vite and React start files that show the screens, behind the sign-in. Left out with `--no-scaffold` |

Files outside `gen/` are never overwritten, and `gen/` is never edited by hand. `--check` writes nothing and fails when `gen/` is not up to date. A document that is not valid is never generated from.

A generated backend runs on Node.js 22.18 or newer without a build step, using `node:sqlite`, `hono` and `@hono/node-server`. `gen/runtime` only imports from `vard-format` and `node:*`; Hono is only in `gen/app.ts` and `gen/server.ts`.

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
| `ctx.today`, `ctx.dayOf(moment)` | The day of the request, and the day a moment is on, when the service has a `time_zone` |
| `ctx.options.<set>` | `byKey(key)` and `get(id)` give an option of a choice set, or `null` |
| `ctx.tx.<Entity>` | `get`, `find`, `count`, `sum` of a number or a decimal field, and `create`, `update` and `delete` for what `writes` lists. Stored rows, without policies |
| `ctx.files` | `read` gives the content of a file in the input or on a row the command may read, and `create` stores one that the handler made, for a command that writes a file field |
| `ctx.emit`, `ctx.fail`, `ctx.ports` | Only the events, errors and ports the command declares |

`find` takes values to match, and comparisons: `tx.Order.find({ customer_id, total: { gte: "100" } }, { sort_by: [{ field: "number", dir: "desc" }], limit: 1 })`. `count` and `sum` take the same. The comparisons are `gt`, `gte`, `lt`, `lte`, `in` and `not`, as the type of the field allows: an enum has no order, and `not` takes a value, a list or `null`. A stored list is asked for a value in it, with `{ tags: { has: "urgent" } }`. Rows sorted by an enum come in the order its values are declared. A value that is `undefined` is an error, since leaving it out would match every row. `ctx.actor.id` is a `string` in a command that no client without sign-in can reach.

An error with a `when` in the service is not the handler's work. The service stops with it before the handler runs, and `POST /caller` tells a screen beforehand.

The types stop a handler that writes a field it may not, and the runtime stops it again if the types are cast away. When a command only stores its input, the draft that vard-app writes is already the whole handler.

## Commands that the application runs

A command with `clients: []` can be reached by no request, and the application itself can run it. Its `access` is not asked, the actor is `{ id: null, role: null, kind: "system" }`, and every other check is the same:

| | |
|---|---|
| `vard.run(command, input, { key })` | Runs it once, and gives the output. It throws a `Problem` with a `code` when it is refused. With a `key`, a second call with the same key and input does nothing, and gives the first answer. A command with `idempotency: "none"` refuses a key |
| `vard.ports.<Port>.<method>(input)` | Calls a port outside every transaction, for `onEvent`, which gets `vard` as its second argument in `src/main.ts` and in a test. Store the answer with `vard.run`, and a key such as the `seq` of the event. "Ports" in the `AGENTS.md` of an app has the whole pattern |
| `vard.schedule([{ command, everyMinutes: 15 }, { command, at: "06:00", timeZone: "Europe/Oslo" }])` | Runs them at their times. Each time is done once, by one of the processes that share the database, and what was missed while no server ran is done once at the start. The time is kept in `_vard_schedule`, in the same transaction as the work. Returns `{ runDue(), stop() }`, and `stop` is done when the job that runs is. In an app it belongs in `background` in `src/main.ts` |

## React client & hooks

`gen/client.ts` is the client for every program that uses the service, and not only for the screens. It exposes typed methods for views, commands, choice sets (`options`), file uploads/downloads (`files`), and what the caller can use (`caller`), with zero Node.js imports. `gen/react.tsx` builds on it:

- `<VardProvider client={client}>` — shares the client and automatically refetches subscribed views when a command returns them in `invalidates`.
- `useVardView(name, request)` — loading/error state, cursor pagination (`loadMore`), and automatic invalidation.
- `useVardCommand(name)` — runs a command, exposes `ApiError` field errors, and invalidates affected views.
- `useVardOptions(set, config)` — lists, creates, and updates/archives choice-set options.
- `useVardUpload(command, input)` — uploads files to `/files/{command}/{input}`.

## What the browser gets

`gen/meta.ts` is the client edition of the document: the names and types of views and commands, enum values and choice sets. With screens, it has only what their client is listed for. It does not say who may use what: the screens ask `POST /caller` for that. It holds no rule (`visibility`, `access`, invariants, `where`, the `when` of an error, `writes`), no events or ports, and no field that no view returns. Everything in a bundle can be read by anyone, so the rules stay on the server. Never import `gen/vard.json` or `gen/app.ts` from `web/`.

`guarded` on a field is for a screen of your own: a row can come without the field, for a caller who may not read it. The generated screens do not need it, since they show what a row has. It does not say who the field is hidden from.

## User interfaces

A vard-ui/1 document names the views and commands of one vard/1 service, and is checked against it. `vard-app gen` writes its screens in React, as `gen/ui`, from the components in [`ui-react/`](ui-react).

An app shows them by giving `App` of `gen/ui/app.tsx` its client, as the `web/App.tsx` that is written with the first screens does. `web/` is written once, with the first screens, and by nothing before them. An app with a `web/` folder of its own must do this itself. [A screen of your own](docs/own-screens.md) tells how to add one that the document cannot describe.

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
| `t.as(actor)`, `t.as(null)` | Requests as a caller with `id`, `role` and `client`, or without credentials: `view`, `command` (with `{ idempotencyKey }`), `options.list`, `options.create`, `options.update`, `upload` and `download`. `caller(checks)` asks what the caller can use, and `can(command, input)` whether one command could be run, as a screen does |
| `t.seed(entity, values)` | Stores a row without policies and without a command |
| `t.option(set, key)` | Adds an option to a choice set, and gives its id |
| `t.events()` | The events that commands have emitted, in order |

In a handler, a file is the id that an upload answered with. On a row it is `{ id, filename, content_type, size }`, and `ctx.files.read(...)` gives its content. A port gets `files` as its second argument, for the files that its input names.

## The apps

| App | What it is |
|---|---|
| [`test/conformance/staff`](test/conformance/staff), [`casework`](test/conformance/casework), [`planner`](test/conformance/planner) | The three apps of the standard, generated from its documents, with the handlers it describes |
| [`test/fixtures/tasks`](test/fixtures/tasks), [`taskhub`](test/fixtures/taskhub), [`board`](test/fixtures/board) | Three small services that the tests of the generator use. They are not apps to copy |

The six apps that were here until 1 January 2027 are in the history: `git show 6010b08:examples/`.

## Conformance

`pnpm conformance` generates nothing, starts the three apps of the standard on SQLite in memory, and runs `vard-format/conformance/runner.js` against them over HTTP. Every test passes.

The tests do not cover everything, and neither does this generator:

- **One request at a time.** A command and its transaction run alone, and views wait for it, until they get [a connection of their own](docs/roadmap.md#next-for-the-generator). That is correct, but slow when a handler waits for something outside. A handler that is not done within 30 seconds, with the ports it waits for, is rolled back and answered as an `InternalError`: `handlerTimeoutMs` in `createApp` sets another limit. Since the service would wait for itself, `vard.system`, `vard.run`, `vard.schedule` and `vard.call` throw inside a handler or a port: use `ctx.tx`, or do it in `onEvent`. Several processes can have the same database file on one machine. Only one of them writes at a time, and the others wait for it 10 seconds longer than `handlerTimeoutMs`, so give them all the same limit.
- **Tables follow the service, and never by a guess.** The server makes the changes that cannot lose anything, in one transaction after a backup. Everything else waits for a migration that someone wrote, and is applied with `node gen/migrate.ts`. A database that does not fit is refused at startup, unchanged, with what differs. See [changing a service that is in use](docs/changing-a-service.md).
- **Signing in** is made for each app: accounts with a password, sessions, invitations, limits on attempts, and the screens for it. `npm run user add ada@example.com role=admin name=Ada` makes the first administrator. `src/auth.ts` only says through which client people sign in, and which roles may invite others. The role is always that of the stored `User`. [docs/signing-in.md](docs/signing-in.md) says how it works, and how to add API keys or an identity provider.
- **Events** are stored with the changes and given to `onEvent` afterwards, one at a time and in order. Without an `onEvent` they are kept, the log says `events_kept`, and all of them are sent when there is one. When it throws, or does not end within the 30 seconds of `startServer`, the event is given again after a second, and then after longer and longer, up to five minutes, and the events after it wait. A command that ends in between is also a reason to try, and does not put off the next attempt. What was not delivered when the server stopped is delivered when it starts. A server that stops lets what runs be finished, and begins nothing new.
- **An `Idempotency-Key`** is remembered for 30 days, with the answer it got. Older ones are removed when a new one is stored.
- **Uploads** are read when the caller is known and may use the command. So `authenticate` gets the headers of an upload, and no `body`: it can ask for it with `request.read`. The whole file is then held in memory, up to its `max_bytes`, for each upload that is under way.
- **Ports** are passed through to the handler. Their input and output are not checked. A port is called inside the transaction, before the changes are stored: what it did outside is not undone if the command then fails, also when the time limit ends it.
- **Only SQLite.** Decimals are compared and sorted by functions written in JavaScript, so an index cannot be used for them.

## Working here

```sh
pnpm install   # fetches the four packages from GitHub
pnpm gen       # writes the services of the tests and the apps of the standard again
pnpm check     # generated files up to date, types, lint, tests
pnpm release:check  # whether this commit can have the tag of its version
pnpm vard-app  # the command, from its sources: pnpm vard-app gen <folder>
```

| Folder | Content |
|---|---|
| `src/` | The generator: `generate.ts`, `types.ts`, `meta.ts` and the `vard-app` command |
| `template/` | The small app that `vard-app new` starts an app with |
| `ui-react/` | The components of the screens, copied into an app as `gen/ui/lib` |
| `runtime/` | The runtime that is copied into every app as `gen/runtime` |
| `test/` | Tests of the generator and the runtime, the conformance apps, and the services in `test/fixtures` |

## License

[MIT](LICENSE)
