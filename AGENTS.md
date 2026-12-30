# vard-gen

Generates complete applications from [vard/1](https://github.com/davidtoska/vard-format) documents. The format is defined in vard-format, and the language for writing it in vard-spec. Both are installed from GitHub and are being frozen. Nothing here may add to the format or read it differently: if the generator and the standard disagree, the generator is wrong.

## Where things are

- `src/`: the generator. `generate.ts` decides the files, `types.ts` writes `gen/types.ts`, `cli.ts` is `vard-gen`.
- `runtime/`: the runtime. It is copied as it is into every app as `gen/runtime`, so it can only import from `vard-format` and Node.js.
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
- A mistake in vard-format or vard-spec is reported as an issue in that repository, not worked around here.

## Never without a person's approval

- Editing anything under a `gen/` folder, or a `vard.json`, by hand.
- A change that `vard diff` reports as `review`, in any app.
- Making a check on the caller, the client or a policy weaker in `runtime/`.
- Turning on `conformance: true` outside tests. It opens the whole database.
