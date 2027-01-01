# vard-gen

Generates complete applications from [vard/1](https://github.com/davidtoska/vard-format) documents. The format is defined in vard-format, and the language for writing it in vard-spec. Both are installed from GitHub and are being frozen. Nothing here may add to the format or read it differently: if the generator and the standard disagree, the generator is wrong.

## Where things are

- `src/`: the generator. `generate.ts` decides the files, `types.ts` writes `gen/types.ts`, `meta.ts` writes `gen/meta.ts`, `cli.ts` is `vard-gen`.
- `src/ui.ts`: writes `gen/ui` from a vard-ui/1 document: one file of React for each screen.
- `ui-react/`: the components the screens are made of. It is copied as it is into an app as `gen/ui/lib`, so it can only import from React. It follows chapter 3 of vard-ui/1, and may not decide who sees or does what.
- `runtime/`: the runtime. It is copied as it is into every app as `gen/runtime`, so it can only import from `vard-format` and Node.js.
- `vard-ui-format/` and `vard-ui-spec/`: vard-ui/1, a format for user interfaces, and the language for writing it. They are packages of their own, with their own `AGENTS.md`, and will move to repositories of their own. They only read a vard/1 document, and add nothing to it. Nothing in them may import from the rest of this repository, and `node scripts/ui-standalone.ts <folder>` checks that each still passes on its own.
- `examples/`: apps written with vard-spec. `service.vard.ts` → `vard.json` → `gen/`.
- `test/conformance`: the two apps of the standard, and the run of its HTTP tests.

## Working on an app

1. Change data, views, commands and access only in `service.vard.ts`.
2. `pnpm gen` builds `vard.json` and writes `gen/` again.
3. Write the handler in `src/handlers/<group>/<name>.ts`. It can only do what the command declares.
4. Test through `createTestApp` in `gen/testing.ts`: the real application on a database in memory.

## Working here

- Run `pnpm check` before you finish. It fails when a `vard.json` or a `gen/` folder is not up to date.
- After a change in `src/` or `runtime/`: `pnpm gen`, and read the difference in `gen/`.
- Every one of the 133 HTTP tests must pass. Never change a handler in `test/conformance` to make a test pass: they are described by the standard.
- A rule of the standard that the HTTP tests do not cover gets a test in `test/runtime.test.ts`.
- A mistake in vard-format, vard-spec, vard-ui-format or vard-ui-spec is reported as an issue in that repository on GitHub (`davidtoska/<name>`), not worked around here.
- What using the four teaches us is reported the same way, whenever there is something to report: a message that misleads, something the format or the language cannot say, a hole in the docs. The issues are left to gather, and solved together when there are enough of them.
- How an issue is written is in "Reporting what was in the way" in `vard-ui-spec/docs/guide.md`. Every AI agent that uses a library follows it, in this repository and in an app made with `vard-gen`.
- The steps of building an app, and where a change starts, are in `docs/workflow.md`. Keep it true when a step, a command or a generated file changes.

## Never without a person's approval

- Putting a rule in `gen/meta.ts`: visibility, access, invariants, `where`, or a field that no view returns. The file is sent to browsers.
- Editing anything under a `gen/` folder, or a `vard.json`, by hand.
- A change that `vard diff` reports as `review`, in any app.
- Making a check on the caller, the client or a policy weaker in `runtime/`.
- Turning on `conformance: true` outside tests. It opens the whole database.
