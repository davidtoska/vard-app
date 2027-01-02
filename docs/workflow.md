# The workflow

How an application is built with vard-app, by a person or by an AI: from an idea to a Node.js server on SQLite with screens in React. There are eight steps. Four of them are written, and one command does the other four.

```mermaid
flowchart TD
  subgraph service["The service, vard/1"]
    s1["1. Write the service<br/>service.vard.ts"]:::written --> s2["2. Build the document<br/>vard.json"]:::made
    s2 --> s3["3. Generate the app<br/>gen/, service.ts"]:::made
    s3 --> s4["4. Write handlers and tests<br/>src/handlers, test/"]:::written
  end
  subgraph interface["The interface, vard-ui/1"]
    s5["5. Write the screens<br/>interface.vard-ui.ts"]:::written --> s6["6. Build the document<br/>vard-ui.json"]:::made
    s6 --> s7["7. Generate the screens<br/>gen/ui/"]:::made
    s7 --> s8["8. Make it look right<br/>web/styles.css"]:::written
  end
  s4 --> c1{{"npm run check"}}
  c1 --> s5
  s8 --> c2{{"npm run check, and look at the app"}}
  c2 -. "data, rules" .-> s1
  c2 -. "behaviour" .-> s4
  c2 -. "screens" .-> s5
  c2 -. "only the look" .-> s8
  classDef written fill:#EEEDFE,stroke:#534AB7,color:#26215C
  classDef made fill:#E1F5EE,stroke:#0F6E56,color:#04342C
```

Purple is written by a person or an AI. Green is made by `vard-app gen`, and is never edited by hand.

## Starting a new app

```sh
npx github:davidtoska/vard-app init my-app   # a small app that runs, installed and generated
cd my-app
npm run check            # generated files up to date, types, tests
npm run dev              # the server on port 3000, the screens on http://localhost:5173
```

`init` makes the app in an empty folder: the files of `vard-app new`, then `npm install` and `npm run gen`. In a folder that already has a `package.json`, install vard-app with `npm install -D github:davidtoska/vard-app` and run `npx vard-app new`, `npm install` and `npm run gen`. `new` writes the version in `package.json`, so that the app stays on the one that made it. How an app gets a newer one is in [moving an app to a new version](upgrading.md).

An app uses npm, which comes with Node.js. npm builds a package from GitHub without asking. pnpm asks for an approval of each one, by the id of its commit.

`vard-app new` writes a small app that is whole: the four places that are written, already written once, for notes that belong to the one who wrote them. The first round of the eight steps is done, and every later round starts from something that runs. `AGENTS.md` is the guide of the app, for the person or the AI that writes it. Then, for each part of your own app:

- **Step 1:** write the service in `service.vard.ts`.
- **Steps 2 and 3:** `npm run gen`. It writes `vard.json`, `service.ts` and `gen/`, and a draft of each new handler with a first test.
- **Step 4:** write the handlers in `src/handlers/`, and the tests in `test/`. Then `npm run check`.
- **Step 5:** write the screens in `interface.vard-ui.ts`, with the names in `service.ts`.
- **Steps 6 and 7:** `npm run gen`. It writes `vard-ui.json` and `gen/ui/`.
- **Step 8:** change the look in `web/styles.css`.

Then `npm run check`, and look at the app with `npm run dev`: the server on port 3000, and the screens on http://localhost:5173, where you choose which user to be at the top of the page. `npm run user` lets real users in: see [signing-in.md](signing-in.md). Without a browser, `AGENTS.md` says what can be checked all the same, and what a person must then look at.

`vard-app new --empty` starts without the small app: only `package.json`, `tsconfig.json`, `.gitattributes`, `.gitignore`, `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml`, `AGENTS.md` and `vard-review.json`. The CI runs `npm run check` at each push to GitHub. The first `npm run gen` after the service is written then makes the start files of the server, and the first one with an interface makes `web/`.

## The two languages

Steps 1 and 5 are where most of an app is written, each in a language of its own. This is the smallest app that is whole: what each user has to do, seen by nobody else. Everything else in it is generated, the handler too.

**Step 1**, `service.vard.ts`. The language is in `node_modules/vard-spec/docs/guide.md`:

```ts
import { allow, command, defineService, entity, f, view, write } from "vard-spec";

const Task = entity("Task", {
  fields: { title: f.string().length(1, 120), done: f.bool().default(false) },
  visibility: { row: allow.owner(), open: ["version", "title", "done"] },
});

export default defineService({
  service: { id: "tasks", name: "Tasks", version: "0.1.0" },
  clients: {
    web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
  },
  roles: ["member"],
  entities: [Task],
  views: [
    view("task.list", {
      from: Task,
      fields: ["id", "version", "title", "done"],
      sort_by: ["title"],
    }),
  ],
  commands: [
    command("task.create", {
      access: allow.authenticated(),
      input: { title: Task.fields.title },
      output: { task_id: f.uuid() },
      writes: [write.create(Task, "title")],
    }),
    command("task.setDone", {
      access: allow.owner(),
      input: { task_id: f.ref(Task), done: f.bool() },
      target: { entity: Task, by: "task_id", check_version: true },
      writes: [write.update(Task, "done")],
    }),
  ],
});
```

**Step 4**, `test/task.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp, ok } from "../gen/testing.ts";

test("a task is seen only by the one who made it", async () => {
  const t = createTestApp();
  const person = (name: string) => {
    const user = t.seed("User", { name, email: `${name}@example.com` });
    return t.as({ id: user.id, role: "member", client: "web" });
  };
  const [ada, bo] = [person("ada"), person("bo")];
  ok(await ada.command("task.create", { title: "Buy milk" }));
  assert.equal(ok(await ada.view("task.list")).items[0]?.title, "Buy milk");
  assert.deepEqual(ok(await bo.view("task.list")).items, []);
  t.close();
});
```

**Step 5**, `interface.vard-ui.ts`, after `npm run gen` has written `service.ts`. The language is in `node_modules/vard-ui-spec/docs/guide.md`:

```ts
import { field, fixed, group, interfaceFor, screen } from "vard-ui-spec";
import { type Service, service } from "./service.ts";

const ui = interfaceFor<Service>(service);

export default ui.define({
  interface: { id: "tasks_web", name: "Tasks", version: "0.1.0" },
  client: "web",
  screens: [
    screen("tasks", {
      title: "Tasks",
      show: group([
        ui.list("task.list", {
          columns: ["title", "done"],
          rowActions: [
            ui.action("task.setDone", {
              label: "Done",
              values: {
                task_id: field("id"),
                expected_version: field("version"),
                done: fixed(true),
              },
            }),
          ],
        }),
        ui.form("task.create", { title: "New task", fields: ["title"] }),
      ]),
    }),
  ],
});
```

## The files of an app

```
my-app/
  package.json               every command of the app, as a script
  AGENTS.md                  the guide of the app
  service.vard.ts         1  the data, the views, the commands, and who may see and do what
  src/
    handlers/<group>/     4  what each command does: task.create is in handlers/task/create.ts
    lib/                     code that several handlers share, when there is any
    auth.ts                  who may sign in, and who may invite others
    main.ts                  what the server is given: users to try with, events, jobs at their times, own addresses
    config.ts                what the app needs from outside, such as the key of a mail service
    ports.ts                 what the commands call outside the service, when it has ports: after an event, when it is slow
  test/                   4  tests of the commands, and of who sees what
  interface.vard-ui.ts    5  the screens
  web/
    styles.css            8  the look
    App.tsx, main.tsx        the start of the screens
    index.html
  vite.config.ts, tsconfig.json
  Dockerfile, .dockerignore                     an image of the app, for where it runs
  .github/workflows/ci.yml                      the check, at each push to GitHub
  migrations/                what the stored rows become when a service in use changes

  vard.json, service.ts, vard-ui.json, gen/     generated, and never edited
  vard-review.json                              what a person has approved, and what waits
  data/, dist/                                  the database for development, the built screens
```

The numbers are the steps that are written. Everything in the upper part is the app's own: vard-app writes a file there once, as a start or a draft, and never again. Everything in the lower part is made by a command, and is not in the way of anything written.

| Script | Runs | For |
|---|---|---|
| `gen` | `vard-app gen` | Steps 2, 3, 6 and 7 |
| `check` | `vard-app check`, `tsc`, the tests | Before anything is called done |
| `test`, `test:watch` | `node --test` | The tests, once or each time a file changes |
| `typecheck` | `tsc --noEmit` | Every place that does not fit, by file and line |
| `approve` | `vard-app approve` | What nobody has approved yet: who may see or do more than before, and what becomes of stored rows |
| `dev` | `vard-app dev` | The server and the screens together, for development |
| `dev:api`, `dev:web` | `vard-app dev --api`, `vite` | One of the two alone |
| `build` | `vite build` | The screens in `dist/web`, which the server serves |
| `start` | `node src/main.ts` | The server as it runs for real |
| `db:reset` | `vard-app reset` | An empty database for development |
| `production` | `vard-app production` | Whether the app is ready for others to use, and what is not: see [production.md](production.md) |
| `db:create` | `node gen/ops.ts create` | The database where the app runs, the first time |
| `backup`, `restore` | `node gen/ops.ts backup`, `restore` | A backup while the server runs, and putting one back |
| `release` | `vard-app release` | Says that the service as it is now is the one in use |
| `migration` | `vard-app migration` | A draft of what the stored rows become, after a change that could lose something |
| `db:try` | `node gen/migrate.ts --try` | The migration on a copy of the database |
| `db:migrate` | `node gen/migrate.ts` | The migration on the database, after a backup |

## The steps

| | Step | Done by | Reads | Writes |
|---|---|---|---|---|
| 1 | Write the service: data, views, commands and access | You | | `service.vard.ts` |
| 2 | Build the document | `vard-app gen` | `service.vard.ts` | `vard.json` |
| 3 | Generate the app, and the names of the service | `vard-app gen` | `vard.json` | `gen/`, `service.ts`, and once a draft of each handler |
| 4 | Write handlers and tests | You | `gen/types.ts`, `gen/testing.ts` | `src/handlers/<group>/<name>.ts`, `test/` |
| 5 | Write the screens | You | `service.ts` | `interface.vard-ui.ts` |
| 6 | Build the document | `vard-app gen` | `vard.json`, `interface.vard-ui.ts` | `vard-ui.json` |
| 7 | Generate the screens | `vard-app gen` | `vard.json`, `vard-ui.json` | `gen/ui/` |
| 8 | Make it look right | You | `gen/ui/lib/ui.css` | `web/styles.css` |

A screen that `interface.vard-ui.ts` cannot describe is written by hand, in `web/`. `web/App.tsx` gives it to the generated `App`, as `screens` and `navigation`, and gives the words of another language as `words`. [A screen of your own](own-screens.md) goes through it from the start. [The components](components.md) lists every component, with an example of each. It also tells how a style sheet colours a status by its `data-value`.

## One direction

The steps are one chain: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8, until the app is done. We write in four places on the way: steps 1, 4, 5 and 8.

A step reads only what an earlier step has written, and knows nothing of the steps after it. The column "Reads" above names only files of earlier steps. When a step needs a file that a later step writes, the flow is wrong, not the step: move the making of that file to an earlier step. That is why `service.ts` is written in step 3, and not with the document of the interface in step 6.

A new round is not a way back. It starts again at an earlier step, and goes the same way from there.

## The commands

`vard-app gen` does steps 2, 3, 6 and 7 for the app in a folder, in that order, and stops at the first that fails. Nobody who writes an app has to know the order. `vard-app check` does the same and writes nothing: it fails when a generated file is not up to date. In an app they are `npm run gen` and `npm run check`, and `npm run check` also runs the types and the tests. `vard-app dev` runs the server and the screens for development, and is `npm run dev`.

After step 2, `gen` says what the change to the service means, from `vard diff` of the service as a person last approved it and as it is: a change that is `review` needs a person's approval, and one that is `data` touches rows that are stored. It is kept in `vard-review.json` before any later step can fail, and is said by every `gen` and `check` until it is approved. A change that needs no approval is a part of the approved service at once, so access that was narrowed and is widened back is said again. A change that is made in several steps says what it would have said in one. While an app is first built nothing is said: its first version is approved as a whole.

When the service is in use, `vard-app release` has written what it stores in `migrations/released.json`. `gen` then compares the rows with that, and names each thing that must be decided. `vard-app migration <name>` drafts the file where it is decided, `check` fails until it is, and `node gen/migrate.ts` applies it. This belongs to step 1: the rows must follow the service before anything after it can run on them. See [changing a service that is in use](changing-a-service.md). `vard-app production` looks at all of it together: what is approved, what is released, and whether the app runs.

`vard.json` is written only when the service can be generated from. A name that is taken in the generated types, such as an enum called `Role`, is refused before anything is written.

What `vard-app gen` runs, for the one who works on the tool:

| Step | Command |
|---|---|
| 2 | `vard build service.vard.ts` to a file aside, which becomes `vard.json` when the generator takes it, and then `vard-review.json` |
| 3 | `vard-ui types vard.json --out service.ts`, with `--client` and the client that the screens are: `web`, or the only one that people sign in through |
| 6 | `vard-ui build interface.vard-ui.ts --service vard.json --out vard-ui.json`, when there is an interface |
| 3 | `vard-app generate vard.json`, without the screens, when there is an interface |
| 6 | as above |
| 3 and 7 | `vard-app generate vard.json`, with `--ui vard-ui.json` when there is an interface |

With two such clients and none called `web`, `service.ts` has the names of both. Which one the screens are is first said in step 5, and a step reads nothing of a later one. Step 6 then refuses what the client of the interface may not use.

Step 3 is done before step 6, so that it never waits for a later step: when the screens no longer fit the service, `gen` fails at step 6, and the service is generated all the same. Handlers and tests can then be written and run against the service as it is, and `gen/ui` is of the screens as they were until the interface is changed. `gen` says so when it happens.

So the loop is short:

1. **Write** in one of the four places.
2. **`npm run gen`**.
3. **`npm run check`**.
4. **Look** at the app when a screen has changed.
5. **Choose where the next round starts**, from the table below.

## What is written, and when

| By | Written every time | Written once, then yours |
|---|---|---|
| `vard-app new` | `vard-review.json`, which `gen` and `approve` write again | `package.json`, `tsconfig.json`, `.gitattributes`, `.gitignore`, `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml` and `AGENTS.md`, and the small app: `service.vard.ts`, `interface.vard-ui.ts`, `src/handlers/note/` and `test/note.test.ts` |
| `vard-app gen` | `vard.json`, `vard-review.json`, `service.ts`, and `gen/`: `vard.json`, `schema.sql`, `types.ts`, `handlers.ts`, `app.ts`, `auth.ts`, `user.ts`, `server.ts`, `ops.ts`, `client.ts`, `meta.ts`, `react.tsx`, `testing.ts`, `review-kept.txt`, `migration.ts`, `migrate.ts` and `runtime/` | A draft of each handler with a first test, and the start files of the server: `src/main.ts`, `src/config.ts`, `src/auth.ts`, `test/app.test.ts`, `test/sign-in.test.ts`. A view gets no test: one made from its rule would only say the rule again, and not whether it is the right one |
| `vard-app gen`, with an interface | Also `vard-ui.json`, and `gen/ui/`: `app.tsx`, `sign-in.tsx`, one file in `screens/` for each screen, and the components in `lib/` | The start files of the browser: `vite.config.ts` and `web/`, with `web/App.tsx` that shows the screens behind the sign-in, and `web/styles.css` for step 8 |
| `vard-app release` | `migrations/released.json`, and the `.json` of the migration that it releases | |
| `vard-app migration` | | `migrations/<number>-<name>.ts` with its `.json`, and `test/migration.<number>-<name>.test.ts` |

Each file has one step that writes it. `web/` belongs to step 7: an app without an interface gets no `web/` from the generator. A file that is written once is never overwritten. A file under `gen/` is written again every time, and anything else in `gen/` is removed.

## Where the next round starts

Go back to the earliest step that owns the change. Everything after it is generated again.

| What must change | Start at | Then |
|---|---|---|
| A field, a view, a command, or who may see or do something | 1 | `vard-app gen`, and the handlers and screens that use it |
| What is stored, in a service that is in use | 1 | `vard-app gen`, the migration it asks for, and a person who approves it |
| What a command does | 4 | `vard-app check`, and the tests |
| What a screen shows, or where it leads | 5 | `vard-app gen` |
| Colours, fonts, sizes and distances | 8 | Nothing: the screens are not touched |

A screen can only show what a view returns, and only run a command the service has. When a screen lacks something, the change is often in step 1.

Hiding is three different things, and each has its own step:

- **Who may see it** is decided in the service, step 1. Nothing else protects the data.
- **What a screen shows** is decided in the interface, step 5.
- **How it fits a narrow screen** is decided by the components and the look, step 8.

## Where the loop stops for a person

These need a person's approval before the loop goes on. The full list is in [`AGENTS.md`](https://github.com/davidtoska/vard-app/blob/main/AGENTS.md) of vard-app.

- The first version of a service, before anyone else uses the app, and then a change that `vard diff` reports as `review`. `npm run gen` prints it, and `npx vard-app approve --by "<name of the person>"` says that a person has approved it.
- What becomes of rows that a change leaves without a valid value, every `drop` in a migration, and anything that is run on a database people use.
- Anything that puts a rule in `gen/meta.ts`, which is sent to browsers.
- An edit by hand under `gen/`, or in a `vard.json`.
- A key in vard-ui/1 that says who may see or do something, or a place in it for code, markup or CSS.

## When a library is in the way

The loop uses four libraries: [vard-format](https://github.com/davidtoska/vard-format), [vard-spec](https://github.com/davidtoska/vard-spec), [vard-ui-format](https://github.com/davidtoska/vard-ui-format) and [vard-ui-spec](https://github.com/davidtoska/vard-ui-spec). A mistake in one of them, a message that misleads, something that cannot be said, or a hole in its documentation becomes an issue in the repository of that library. It is not worked around in the app or in the generator. The issues are left to gather, and are solved together.

This is a rule for every AI agent that uses the libraries, not only here. How an issue is written is in ["Reporting what was in the way"](https://github.com/davidtoska/vard-ui-spec/blob/main/docs/guide.md#reporting-what-was-in-the-way) of the guide to vard-ui-spec.

## One stack

vard-app writes Node.js, SQLite and React, and nothing else. That is a choice: the one who needs an app has less to decide, and the tool has one thing to do well.

## What is not there yet

- **A component of your own in place of one that is there.** The look is changed by the values at the top of `gen/ui/lib/ui.css`, which are the fixed interface for it: see "The look" in [components.md](components.md). An app cannot yet replace one component with its own.
- **Tests in a browser.** The screens are checked by types, by tests without a browser, and by hand. The repository of vard-app has a page with every component in every state: `pnpm exec vite test/catalogue --port 3240`.

See the [roadmap](roadmap.md) for the order, and [what we learned](lessons.md), a closed diary, for why the loop looks like this.
