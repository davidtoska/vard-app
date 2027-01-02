# vard-app

A tool that takes its user, often an AI, from an idea to a finished application. The application is always a Node.js server on SQLite with screens in React: the stack is chosen once, here, so that the one who needs an app has less to think about. As much as possible of what is hard is kept out of the user's way.

It builds on four libraries, installed from GitHub at a tag (`davidtoska/<name>`): vard-format and vard-spec are vard/1 and the language for writing it, vard-ui-format and vard-ui-spec are vard-ui/1, a format for user interfaces, and its language. They are being frozen. Nothing here may add to a format or read it differently: if the generator and a standard disagree, the generator is wrong.

## The principle

**The safe way is the easy way.** The types show the author what a command may do, and a mistake shows while the code is written. We do not promise that nothing can go wrong. We make the right way the shortest one.

The types are a railing, not a cage. Judge a change by whether it makes the right thing easier to write and an honest mistake harder to make, not by whether it stops an author who wants to go around it.

## Where things are

- `src/`: the generator. `generate.ts` decides the files, `types.ts` writes `gen/types.ts`, `meta.ts` writes `gen/meta.ts`, `cli.ts` is the `vard-app` command: `init`, `new`, `gen`, `check`, `approve`, `dev`, `reset`, `production`, `release` and `migration`. `review.ts` keeps what nobody has approved yet. `migration.ts` writes the files in `migrations/` of an app. `drafts.ts` writes the first handler and the first test of a command, with the rows that `rules.ts` reads from its rules. `guide.ts` is the `AGENTS.md` a new app starts with. `sign-in.ts` finds where a service stores the role of a user, and writes `gen/auth.ts`. `server.ts` writes `gen/server.ts`, `gen/ops.ts` and the first `src/main.ts`. `source.ts` reads the code of an app without its comments. `production.ts` is what `vard-app production` looks at, and `deploy.ts` the `Dockerfile` and the CI of an app. `upgrade.ts` is what an app from before is told: packages that do not fit together, lists in another order, an old guide.
- `template/`: the small app that `vard-app new` starts an app with: a service, its handlers, tests and a screen. It must stay whole: a test starts an app from it, and runs its `gen`, its types and its tests. Every command of an app is a script in the `package.json` that `startFiles` writes, and `guide.ts` names each of them.
- `src/ui.ts`: writes `gen/ui` from a vard-ui/1 document: one file of React for each screen.
- `ui-react/`: the components the screens are made of. It is copied as it is into an app as `gen/ui/lib`, so it can only import from React. `ui.css` gets an addition on the way, so that `npm run build` keeps its colours: see `builtSafely` in `src/ui.ts`. It follows chapter 3 of vard-ui/1, and may not decide who sees or does what.
- `runtime/`: the runtime. It is copied as it is into every app as `gen/runtime`, so it can only import from `vard-format` and Node.js. `changes.ts` says what a change to a service needs, and `migrate.ts` does it to a database: nothing else changes a table. `system.ts` is what the application runs itself, such as jobs at their times. `auth.ts` is signing in, `password.ts` how a password is stored, and `user-cli.ts` is `npm run user`. `server.ts` is what every answer of a server has and how it stops, `config.ts` what it reads, and `log.ts` what it writes. `backup.ts`, `restore.ts` and `trial.ts` are behind `gen/ops.ts`, which `ops-cli.ts` is.
- `test/fixtures`: three small services, `tasks`, `taskhub` and `board`, for the tests of the generator. `pnpm gen` keeps them up to date. They are not apps to copy.
- `test/conformance`: the three apps of the standard, and the run of its HTTP tests.

## Working on an app

The eight steps are in `docs/workflow.md`, and a step has the same number everywhere. Four of them are written:

- Step 1: data, views, commands and access, only in `service.vard.ts`.
- Step 4: the handler in `src/handlers/<group>/<name>.ts`. It can only do what the command declares. Test it through `createTestApp` in `gen/testing.ts`: the real application on a database in memory.
- Step 5: the screens, only in `interface.vard-ui.ts`, with the names in `service.ts`.
- Step 8: the look, only in `web/styles.css`.

`vard-app gen` does the other four, steps 2, 3, 6 and 7, and writes `vard.json`, `service.ts`, `vard-ui.json` and `gen/` again. No app is built in this repository: an app has a folder of its own, outside it.

## Working here

- What the user meets comes first: one command, few files to write, and messages that say what to do next. Put what is hard in the tool, not in the guide.
- Run `pnpm check` before you finish. It fails when a `vard.json`, a `service.ts`, a `vard-ui.json` or a `gen/` folder is not up to date.
- After a change in `src/` or `runtime/`: `pnpm gen`, and read the difference in `gen/`.
- Every HTTP test of the standard must pass: `pnpm conformance` runs them, and says how many there are. Never change a handler in `test/conformance` to make a test pass: they are described by the standard.
- A rule of the standard that the HTTP tests do not cover gets a test in `test/runtime.test.ts`.
- This repository always builds on the newest tag of each of the four libraries on GitHub. When one of them has a new tag, move to it in `package.json`, and run `pnpm install`, `pnpm gen` and `pnpm check`. A new app gets its tags from there.
- A release: the four libraries first, each with a tag. Then move to those tags here, in `package.json`, `pnpm-workspace.yaml` and the table in `README.md`, raise the version, say in `CHANGELOG.md` what is new and what means something else, and in `docs/upgrading.md` what the owner of an app must do and the tag to install, run `pnpm install`, `pnpm gen`, `pnpm check` and `pnpm conformance`, and commit. `pnpm release:check` says whether the commit can have the tag `v` and its version, and the CI of the tag asks the same and makes an app from it. A tag is never moved: a new app is pinned to it.
- A mistake in one of the four libraries is reported as an issue in its repository on GitHub, not worked around here.
- What using the four teaches us is reported the same way, whenever there is something to report: a message that misleads, something the format or the language cannot say, a hole in the docs. The issues are left to gather, and solved together when there are enough of them.
- How an issue is written is in "Reporting what was in the way" in `node_modules/vard-ui-spec/docs/guide.md`. Every AI agent that uses a library follows it, in this repository and in an app made with `vard-app`.
- The steps of building an app, the files of an app, and where a change starts, are in `docs/workflow.md`. Keep it true when a step, a command, a script or a generated file changes. `docs/changing-a-service.md` says what happens to a database when a service changes: keep it true when the runtime checks or changes a table differently. `docs/signing-in.md` says how people sign in, and what it does not protect against: keep it true when `runtime/auth.ts` or `ui-react/sign-in.tsx` changes. `docs/production.md` says how an app is run for others: keep its variables, limits and events true.
- What the log says must not hold what people wrote, and not in a message of an error either: use `shown` from `runtime/util.ts` for a value.
- A new system table goes in `SYSTEM_TABLES`, and an existing one only ever gets new columns that may be null: old databases get them when they start, from `migrate.ts`.
- The steps go one way: a step reads only what an earlier step has written, and knows nothing of the steps after it. A change to a command, a script or a generated file must keep that true.

## Never without a person's approval

- Putting a rule in `gen/meta.ts`: visibility, access, invariants, `where`, the `when` of an error, what a total is made of or when it is left out, or a field that no view returns. An error has only its status there, and a total only whether it counts or adds up, and that it may be missing (`guarded`). The file is sent to browsers.
- Editing anything under a `gen/` folder, or a `vard.json`, by hand.
- A change that `vard diff` reports as `review`, in any app, and running `vard-app approve --by` for it.
- Making a check on the caller, the client or a policy weaker in `runtime/`, or anything in `runtime/auth.ts` and `runtime/password.ts`: who may sign in, how long, how often, and from where.
- Letting the server or a command lose a stored value, or make one up, without a migration that says so.
- Loosening the policy, a header or a limit in `runtime/server.ts`, or letting a server that is not in production answer another machine.
- Turning on `conformance: true` outside tests. It opens the whole database.
