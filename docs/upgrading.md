# Moving an app to a new version of vard-app

An app that is not changed goes on as it is: it is on the versions in its own `package.json`, and `gen/` is in its repository. This is the way to a new version, in order, for an app made with 0.1.2 or older that goes to 0.2.0. What is new is in the [changelog](../CHANGELOG.md).

Do it on a branch, with everything committed first, and **without changing the service meanwhile**. Steps 1 to 4 are enough to have the app run on the new version. Steps 5 to 8 give it what a new app has. An app that others use needs all of them, and step 9.

## 1. The packages

```sh
npm install -D "github:davidtoska/vard-app#v0.2.0"
npm run gen
```

An app has four of the five packages in its own `package.json`, each at a tag: `vard-format` under `dependencies`, and `vard-app`, `vard-spec` and `vard-ui-spec` under `devDependencies`. The fifth, `vard-ui-format`, comes with the others. They belong together. When the other three are not those of the new vard-app, `gen` writes nothing, and prints the `npm install` lines with the right tags. Run them, and then `npm run gen` again.

## 2. What means something else

`npm run gen` writes `gen/` again, and names what it can see. The same service now differs in this:

- **Rows that are sorted by an enum come in the order its values are written** in `service.vard.ts`, and not in alphabetical order: `low, normal, high, urgent`, and not `high, low, normal, urgent`. It holds for views, for `find` in a handler, and for groups of totals. `gen` names the views. Look at each list of values: does it stand in the order people expect?
- **A handler that goes on after its command has ended gets an error.** An `await` is missing in it. Before, what it wrote could land in the command of somebody else, or nowhere. Look for a handler that calls something without `await`.
- **A command is on the disk before it is answered**, which can take a few milliseconds more.
- **A caller whose `id` is no stored `User` gets `401`** at every address.
- **An answer about a value that is taken names the inputs that were sent**, in `errors`, and never another field.
- **The screens leave out what the service would refuse**: a button, a form or a whole screen that the user may never use is not shown.

Some specs that built before are now refused, and each was a mistake already. The message says what to write:

- A text in a condition that is written as a path, such as `"row.depot.code"` or `"user.name"`. When the text itself is meant: `e.lit("user.created")`.
- An input that finds the target of a command, and is made with `f.ref` of another entity. `f.ref` of an entity that does not exist, and `f.ref(...).default(...)` on a param or an input.
- In the interface: a filter without `options`, for a param with a choice set that does not list the client.

The changelogs of the libraries have all of it: `node_modules/vard-format/CHANGELOG.md`, and the same in `vard-spec`, `vard-ui-format` and `vard-ui-spec`.

## 3. The tests

```sh
npm run check
```

A test that expects rows in the old order of an enum is corrected to the new one, and so is one that expects `403` or an empty list for a user who is not stored. Any other test that fails has found something: do not change it before you know what.

## 4. What is in use

```sh
npx vard-app release
```

It says that this service, unchanged, is the one in use, so that later changes know what the stored rows are. Commit `vard-review.json`, `migrations/` and `.gitattributes` with the rest. When the service **has** changed since it was last deployed, see "An app from before this" in [changing a service that is in use](changing-a-service.md) first.

## 5. The files that were written once

They are yours, so nothing changes them for you. Write down what is your own in each before you replace it.

1. `npx vard-app production --files` adds what is missing and writes over nothing: the `Dockerfile`, the CI, every script that an app starts with today, and `"migrations"` in `tsconfig.json`, so that the types of a migration are checked. A script you have keeps what it does. Compare these with a new app: `check` and `test` have `--disable-warning=ExperimentalWarning`, `dev` runs the server and the screens together, so `dev:api`, which was `vard-app dev`, must be `vard-app dev --api`, and `build` was called `build:web`.
2. It also writes `AGENTS.new.md`, the guide of this version. Move your own rules from `AGENTS.md` into it, and let it take the place of the old one. The old guide tells the next AI to write its own sign-in, and knows nothing of approval, releases or migrations.
3. `src/main.ts` and `src/config.ts`: see "An app from before" in [running an app for real](production.md). Every variable that the code reads goes in `src/config.ts`, also those that `src/ports.ts` and the handlers read from `process.env`. `npm run production` names the ones that are left.
4. `src/auth.ts`, `web/App.tsx` and `vite.config.ts`: see "Moving an app from before" in [signing in](signing-in.md). **Look for every reason the old `src/auth.ts` has to refuse somebody**, and keep each in `role`. The new file knows only of a role.

Then `npm run check`.

## 6. Yes from a person

`npm run approve` shows who may see and do what. A person reads it, and says yes: `npx vard-app approve --by "<name of the person>"`.

## 7. Whether it is ready

```sh
npm run build
npm run production
```

Until nothing in it says `FAIL`. Commit.

## 8. The database, while the old server runs

With the new version in a folder of its own on the machine where it runs, or with a copy of the database, and `DATABASE` set to the file:

```sh
node gen/migrate.ts --status
```

It changes nothing, and says whether the new server will start. When rows break a rule, it names them.

## 9. Where it runs

1. **Stop the old server.** It must never run beside the new one: it does not notice that the database has changed.
2. Take a copy of the database that you keep: the file, with the `-wal` and `-shm` beside it if they are there, when nothing uses it. The new server takes one of its own too, before it changes a table.
3. Put the new version there, and start it, with the variables in [running an app for real](production.md).
4. `npm run user list` shows every `User`, and that none of them has an account. Run `npm run user invite <login> id=<id>` for **each one who may still get in**, and give them the link. Not for one that the old app refused. Do not use `npm run user add` for somebody who is there: it makes a second `User`, and the rows of the first stay with the first.
5. `npx vard-app production --url <the address>` from your own machine.

To go back: stop the new server, and start the old version on the copy from 2. What was stored since is not in it.
