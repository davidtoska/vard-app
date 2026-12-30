# `@srv/studio`

A local web workspace for one `srv/1` app. It has no runtime dependencies outside this repository: `node:http`, `node:fs` and server-sent events on the server, plain HTML, CSS and TypeScript in the browser. The page is in Norwegian.

```bash
pnpm build
node packages/srv-studio/dist/bin.js --app examples/taskhub --port 4100
```

Open http://127.0.0.1:4100. `--base <ref>` compares with another git ref than `HEAD`.

## Pages

| Page            | What it does                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status          | The five phases, what blocks each one, and the iteration budget (more than 2 new entities or 4 new views gives a warning).                              |
| Sikkerhet       | The diff against `HEAD` by object, and the access matrix: client × role × view/command, with omitted fields. The approve button is here.                |
| Spec            | Clients and roles, choice sets, entities, views, commands with their invalidation map, and raw JSON. Edits go to a draft that is validated as you type. |
| Forhåndsvisning | The app on in-memory SQLite, with your handlers. Pick a user, read the views, run the commands.                                                         |

The page follows the files: save the spec or a handler and everything updates.

## For AI agents

`GET /api/status` is computed from the files on every call.

| Field         | Meaning                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| `phase`       | The first phase that is not finished: `spec`, `security`, `generation`, `handlers`, `verification`, or `done`. |
| `blocked_by`  | What stops that phase: `code`, `message` and `items`.                                                          |
| `next_action` | What to do now, with the `command` if there is one. With `requires_human: true`, stop and ask.                 |

`POST /api/actions/build`, `/gen` and `/test` run the tool and return the new status. Send `Content-Type: application/json`.

## What it writes

- `dist/srv.json` and `gen/`, when you press build or generate.
- `srv.auth-matrix.snap.json`, only when you press **Godkjenn sikkerhetsmatrise**. Run `pnpm format` afterwards in this repository: `srv test-auth` writes the file in a layout that `pnpm lint` rejects.

It never writes `spec/service.spec.ts`. A draft can be downloaded as `srv.json`, but the change must be made in the spec file, or the next build removes it.

## Limits

- **Approval is not a lock.** The approve call needs a token that is only in the page, so an agent that uses the API cannot approve by accident. A program with access to your machine can still read the page or edit the snapshot. Review the snapshot in the commit too.
- **Approved findings are remembered until Studio stops.** The snapshot is a file and stays. The diff findings are asked for again after a restart, until the spec is committed.
- **The preview has its own login.** It uses the generated router and your handlers, but not `src/auth.ts`. Ports are simulated and never call the outside world.
- **Sample data** comes from `seedDemoData` if the app has it, otherwise it is generated.
- **It runs the code of the app.** Only open apps you trust. The server listens on `127.0.0.1` and refuses requests from other sites.

## Tests

```bash
pnpm exec vitest run packages/srv-studio
```

The tests run the real server against a temporary git copy of TaskHub, without mocks. They need `pnpm build` first.
