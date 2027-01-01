# The workflow

How an application is built here, by a person or by an AI. There are eight steps. Four of them are written, and four are done by a command. After the last step, the next round starts at the earliest step that owns what must change.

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
  s4 --> c1{{"pnpm check"}}
  c1 --> s5
  s8 --> c2{{"pnpm check, and look at the app"}}
  c2 -. "data, rules" .-> s1
  c2 -. "behaviour" .-> s4
  c2 -. "screens" .-> s5
  c2 -. "only the look" .-> s8
  classDef written fill:#EEEDFE,stroke:#534AB7,color:#26215C
  classDef made fill:#E1F5EE,stroke:#0F6E56,color:#04342C
```

Purple is written by a person or an AI. Green is made by a command, and is never edited by hand.

## The steps

| | Step | Done by | Reads | Writes |
|---|---|---|---|---|
| 1 | Write the service: data, views, commands and access | You | | `service.vard.ts` |
| 2 | Build the document | `vard build` | `service.vard.ts` | `vard.json` |
| 3 | Generate the app, and the names of the service | `vard-gen`, `vard-ui types` | `vard.json` | `gen/`, `service.ts`, and once a draft of each handler |
| 4 | Write handlers and tests | You | `gen/types.ts`, `gen/testing.ts` | `src/handlers/<group>/<name>.ts`, `test/` |
| 5 | Write the screens | You | `service.ts` | `interface.vard-ui.ts` |
| 6 | Build the document | `vard-ui build` | `vard.json`, `interface.vard-ui.ts` | `vard-ui.json` |
| 7 | Generate the screens | `vard-gen --ui` | `vard.json`, `vard-ui.json` | `gen/ui/` |
| 8 | Make it look right | You | `gen/ui/lib/ui.css` | `web/styles.css` |

## One direction

The steps are one chain: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8, until the app is done. We write in four places on the way: steps 1, 4, 5 and 8.

A step reads only what an earlier step has written, and knows nothing of the steps after it. The column "Reads" above names only files of earlier steps. When a step needs a file that a later step writes, the flow is wrong, not the step: move the making of that file to an earlier step. That is why `service.ts` is written in step 3, and not with the document of the interface in step 6.

A new round is not a way back. It starts again at an earlier step, and goes the same way from there.

## The commands

An app has one script for each step that a command does, run in this order:

| Step | Script | Command |
|---|---|---|
| 2 | `build` | `vard build service.vard.ts --out vard.json` |
| 3 | `gen` | `vard-gen vard.json`, then `vard-ui types vard.json --out service.ts` |
| 6 | `build:ui` | `vard-ui build interface.vard-ui.ts --service vard.json --out vard-ui.json` |
| 7 | `gen:ui` | `vard-gen vard.json --ui vard-ui.json` |

`vard-gen --ui` writes all of `gen/`, and not only `gen/ui/`: step 7 does the work of step 3 again. `vard-gen` without `--ui` leaves the screens in `gen/ui/` as they are, and says so.

`pnpm gen` in the root does the four steps for every app in `examples/`. For an app with an interface it runs `vard-gen` once, with `--ui`, after step 6. It writes `service.ts` for every app, also one without an interface, so that the first screen is written with the names of the service. There it gives `vard-ui types` the client `web`, so that `service.ts` has only what that client may use.

So the loop is short:

1. **Write** in one of the four places.
2. **`pnpm gen`**.
3. **`pnpm check`**. It fails when a `vard.json`, a `service.ts`, a `vard-ui.json` or a `gen/` folder is not up to date, and runs the types, the lint and the tests.
4. **Look** at the app when a screen has changed: `pnpm dev:api` and `pnpm dev:web` in the folder of the app.
5. **Choose where the next round starts**, from the table below.

## What a generator writes

| Command | Written every time | Written once, then yours |
|---|---|---|
| `vard build` | `vard.json` | |
| `vard-gen` | `gen/vard.json`, `schema.sql`, `types.ts`, `handlers.ts`, `app.ts`, `client.ts`, `meta.ts`, `react.tsx`, `testing.ts` and `gen/runtime/` | A draft of each handler, and the start files of the server: `package.json`, `tsconfig.json`, `src/main.ts`, `src/auth.ts`, a first test. Nothing in `web/` |
| `vard-ui types` | `service.ts`: the names the screens can use | |
| `vard-ui build` | `vard-ui.json`, checked against `vard.json` | |
| `vard-gen --ui` | All that `vard-gen` writes, and `gen/ui/app.tsx`, one file in `gen/ui/screens/` for each screen, and the components in `gen/ui/lib/` | The start files of the browser: `vite.config.ts` and `web/`, with `web/App.tsx` that shows the screens and `web/styles.css` for step 8 |

Each file has one step that writes it. `web/` belongs to step 7: an app without an interface gets no `web/` from the generator. A file that is written once is never overwritten. A file under `gen/` is written again every time, and anything else in `gen/` is removed.

## Where the next round starts

Go back to the earliest step that owns the change. Everything after it is generated again.

| What must change | Start at | Then |
|---|---|---|
| A field, a view, a command, or who may see or do something | 1 | `pnpm gen`, and the handlers and screens that use it |
| What a command does | 4 | `pnpm check` |
| What a screen shows, or where it leads | 5 | `pnpm gen` |
| Colours, fonts, sizes and distances | 8 | Nothing: the screens are not touched |

A screen can only show what a view returns, and only run a command the service has. When a screen lacks something, the change is often in step 1.

Hiding is three different things, and each has its own step:

- **Who may see it** is decided in the service, step 1. Nothing else protects the data.
- **What a screen shows** is decided in the interface, step 5.
- **How it fits a narrow screen** is decided by the components and the look, step 8.

## Where the loop stops for a person

These need a person's approval before the loop goes on. The full list is in [`AGENTS.md`](../AGENTS.md).

- A change to a service that `vard diff` reports as `review`.
- Anything that puts a rule in `gen/meta.ts`, which is sent to browsers.
- An edit by hand under `gen/`, or in a `vard.json`.
- A key in vard-ui/1 that says who may see or do something, or a place in it for code, markup or CSS.

## When a library is in the way

The loop uses four libraries: [vard-format](https://github.com/davidtoska/vard-format), [vard-spec](https://github.com/davidtoska/vard-spec), [vard-ui-format](https://github.com/davidtoska/vard-ui-format) and [vard-ui-spec](https://github.com/davidtoska/vard-ui-spec). A mistake in one of them, a message that misleads, something that cannot be said, or a hole in its documentation becomes an issue in the repository of that library. It is not worked around in the app or in the generator. The issues are left to gather, and are solved together.

This is a rule for every AI agent that uses the libraries, not only here. How an issue is written is in ["Reporting what was in the way"](https://github.com/davidtoska/vard-ui-spec/blob/main/docs/guide.md#reporting-what-was-in-the-way) of the guide to vard-ui-spec.

## What is not there yet

- **Themes.** Step 8 is a list of values at the top of `gen/ui/lib/ui.css`, which `web/styles.css` gives other values. Whether that list is the fixed interface for the look is not decided. An app cannot yet replace one component with its own.
- **Other frameworks.** Step 7 writes React. A generator for another framework reads the same `vard-ui.json`.
- **Tests in a browser.** The screens are checked by types and by hand.

See the [roadmap](roadmap.md) for the order, and [what we have learned](lessons.md) for why the loop looks like this.
