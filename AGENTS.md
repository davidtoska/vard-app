# vard-app

A tool that takes its user, often an AI, from an idea to a finished application. The application is always a Node.js server on SQLite with screens in React: the stack is chosen once, here, so that the one who needs an app has less to think about. As much as possible of what is hard is kept out of the user's way.

It builds on four libraries, installed from GitHub at a tag (`davidtoska/<name>`): vard-format and vard-spec are vard/1 and the language for writing it, vard-ui-format and vard-ui-spec are vard-ui/1, a format for user interfaces, and its language. They are being frozen. Nothing here may add to a format or read it differently: if the generator and a standard disagree, the generator is wrong.

## The principle

**The safe way is the easy way.** The types show the author what a command may do, and a mistake shows while the code is written. We do not promise that nothing can go wrong. We make the right way the shortest one.

The types are a railing, not a cage. Judge a change by whether it makes the right thing easier to write and an honest mistake harder to make, not by whether it stops an author who wants to go around it.

## Where things are

- `src/`: the generator. `generate.ts` decides the files, `types.ts` writes `gen/types.ts`, `meta.ts` writes `gen/meta.ts`, `cli.ts` is the `vard-app` command: `init`, `new`, `gen`, `check`, `approve`, `dev` and `reset`. `review.ts` keeps what nobody has approved yet. `drafts.ts` writes the first handler and the first test of a command, with the rows that `rules.ts` reads from its rules. `guide.ts` is the `AGENTS.md` a new app starts with.
- `template/`: the small app that `vard-app new` starts an app with: a service, its handlers, tests and a screen. It must stay whole: a test starts an app from it, and runs its `gen`, its types and its tests. Every command of an app is a script in the `package.json` that `startFiles` writes, and `guide.ts` names each of them.
- `src/ui.ts`: writes `gen/ui` from a vard-ui/1 document: one file of React for each screen.
- `ui-react/`: the components the screens are made of. It is copied as it is into an app as `gen/ui/lib`, so it can only import from React. `ui.css` gets an addition on the way, so that `npm run build` keeps its colours: see `builtSafely` in `src/ui.ts`. It follows chapter 3 of vard-ui/1, and may not decide who sees or does what.
- `runtime/`: the runtime. It is copied as it is into every app as `gen/runtime`, so it can only import from `vard-format` and Node.js.
- `test/fixtures`: two small services for the tests of the generator. `pnpm gen` keeps them up to date. They are not apps to copy.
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
- A mistake in one of the four libraries is reported as an issue in its repository on GitHub, not worked around here.
- What using the four teaches us is reported the same way, whenever there is something to report: a message that misleads, something the format or the language cannot say, a hole in the docs. The issues are left to gather, and solved together when there are enough of them.
- How an issue is written is in "Reporting what was in the way" in `node_modules/vard-ui-spec/docs/guide.md`. Every AI agent that uses a library follows it, in this repository and in an app made with `vard-app`.
- The steps of building an app, the files of an app, and where a change starts, are in `docs/workflow.md`. Keep it true when a step, a command, a script or a generated file changes. `docs/changing-a-service.md` says what is done by hand with a database when a service changes: keep it true when the runtime checks or changes a table differently.
- The steps go one way: a step reads only what an earlier step has written, and knows nothing of the steps after it. A change to a command, a script or a generated file must keep that true.

## Never without a person's approval

- Putting a rule in `gen/meta.ts`: visibility, access, invariants, `where`, the `when` of an error, what a total is made of or when it is left out, or a field that no view returns. An error has only its status there, and a total only whether it counts or adds up, and that it may be missing (`guarded`). The file is sent to browsers.
- Editing anything under a `gen/` folder, or a `vard.json`, by hand.
- A change that `vard diff` reports as `review`, in any app, and running `vard-app approve --by` for it.
- Making a check on the caller, the client or a policy weaker in `runtime/`.
- Turning on `conformance: true` outside tests. It opens the whole database.
