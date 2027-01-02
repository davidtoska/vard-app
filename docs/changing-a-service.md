# Changing a service that is in use

A service changes: a new field, a stricter limit, an entity that is no longer needed. The code follows by itself, since `npm run gen` writes it again. The rows that are already stored must follow too, and nobody may lose one without having said so. This is how that is done, and what must be approved by a person first.

In short:

- **What cannot lose anything is done by the server** when it starts: in one transaction, after a backup.
- **What can lose something, or needs a value, is never guessed.** It becomes a migration: a file that you write, from a draft that says what must be decided. A command applies it once.
- **A server never runs on a database that does not fit.** It says what differs, and has changed nothing.

## The order of work

Once, when the app is first put into use, and then commit `vard-review.json` and `migrations/`:

```sh
npm run approve                            # what the service lets people do. Give it to a person
npx vard-app approve --by "Kari Nordmann"  # she says yes
npx vard-app release                       # this service is now what is in use
```

Then, for each change:

1. Change `service.vard.ts`, and `npm run gen`. It says what the stored rows need, and what a person must approve, if anything.
2. `npm run migration <name>` when it does. It drafts `migrations/0001-<name>.ts`, with a line for each decision, and a test of it. When `gen` says nothing of the rows, there is nothing to write: go to step 5.
3. Decide, write what the rows become, and finish the test. `npm run check`.
4. Try it on a copy of the database in use: `npm run db:try`, with `DATABASE` set to the file.
5. `npm run approve`, and a person approves: both what becomes of the rows, and who may see or do more.
6. `npx vard-app release`, and commit. From now on that migration is never changed. `npm run production` says whether anything is left.

Where the app is in use:

```sh
node gen/migrate.ts --status    # what would happen. Changes nothing
node gen/migrate.ts --try       # does it on a copy, and says how long it took. Changes nothing
# stop every server that uses the database
node gen/migrate.ts             # does it, after a backup
# start the new server
```

`DATABASE` names the file, and without it the command uses `data/<service id>.db`. The first two can run while the old server does. `migrations/` and `gen/` are deployed with the app.

## What `npm run gen` says about a change

`gen` compares the service as a person last approved it with the service as it is now, and prints the changes that need attention. They are the levels of [`vard diff`](https://github.com/davidtoska/vard-spec/blob/main/docs/diff.md):

| Level | Means | What to do |
|---|---|---|
| `review` | Someone may see or do more than before: a rule that lets more through, a new command, a new role, a handler that may write something new | **Stop, and ask a person to approve it.** An AI never approves this itself |
| `data` | Rows that are already stored need attention | Follow this page. When something is released, `gen` compares with that, and names each decision until a migration has it |
| `breaking` | A client that was written for the old service no longer fits: an input that is gone, a view that returns less | Change the screens and every other client. `npm run check` finds the ones in the app |
| `info` | Everything else | Nothing |

`gen` keeps `review` and `data` in `vard-review.json`. They are said each time, also when a run fails or the change is made in several steps, until a person has approved them. `npm run approve` shows what waits, with who may run a new command and who sees a changed field, and approves nothing without `--by`. Do it last, when the migration says what the rows become.

The file holds the service as it was approved, and who approved it. A later change that nobody has to approve, such as access that is narrowed, is taken into it by `gen`. So when it is widened back to what was approved once, a person approves that again: people lost the access, and get it. The same goes for a field that was added and then removed: rows may have a value in it. Keep it with the code. An app that is being built for the first time has nothing approved, and `gen` says nothing of this: before anyone else uses it, `npm run approve` shows everything its first version lets people do: each rule for rows, fields and commands, in words. An app made before vard-app kept the file gets it with its next `gen`, which says so: the service it then had counts as approved, and only what differs from it waits. Nobody has put a name to it, so `npx vard-app approve` shows all of it until a person does, and `npm run production` asks for that.

`npm run production` fails as long as something waits, or nobody has approved the first version.

A change says the same whether it is made in one `gen` or in several. So a hidden field that is replaced by an open one is `review`, also when the new field came first and the old one went later: the open one may be the same data with a new name.

**When `vard-review.json` is gone** from an app that has had one, nothing counts as approved: `gen` and `check` say so, and everything the service lets people do waits. Get the file back from git, as in `git checkout vard-review.json`, and run `gen` again. When that cannot be done, a person reads and approves all of it with `vard-app approve`. `gen/review-kept.txt` and the history in git are how vard-app knows that there was one.

To see every change between two documents, with `breaking` and `info`:

```sh
git show HEAD:vard.json > old.json
npx vard diff old.json vard.json
```

## What needs a migration

| The change | What happens to the rows |
|---|---|
| A new entity, a new field that may be null, a new index that is not unique | Nothing to decide |
| A field that may now be null, is no longer unique, has a looser limit or a new enum value | Nothing to decide |
| A new field that must have a value, with a `default` | Old rows get the default. The server says how many. `request.today` and `request.now` are then the day and the time of the change, in the time zone of the service |
| A new field that is a list | It is empty in the old rows |
| Another order in an enum, `totals`, an error with a `when`, another label of an option | Nothing: the database has nothing of it |
| A new option that a choice set starts with | It is added. One that is there is never changed, also when a person has renamed or archived it |
| A new field that must have a value, without a `default` | `fill`: you say which value |
| A field or an entity that is gone | `drop`: the values are gone for good |
| A field of another type, with fewer decimals, or that becomes a list or is no longer one | `convert`: you say what each value becomes |
| A field that may no longer be null | `require`: rows without a value need one |
| A field or an index that is now unique | `unique`: rows that are the same must be made different |
| A field that refers to another entity or choice set | `refer`: each value must point to a row there |
| A value removed from an enum | `values`: rows with it need another one, also inside a list |
| A stricter limit, rule for files, or more decimals | `fit`: rows that do not fit need another value |
| A new or changed invariant | `hold`: rows that break it must be made right |
| Another `service.id` | `service`: is this the right database? |

`npm run check` asks for a migration for every line with a name, since it cannot see the rows in use. The server and the command can. Without a file they make such a change only when the rows show that nothing is lost: a field may become required when no row lacks it. A field or an entity that is gone is never removed without a file, also when it is empty.

A field that may be null stays null in old rows, also when it has a `default`: a default is for a new row.

## Writing a migration

The draft for a new field `priority` and a removed field `note`:

```ts
import { migration, todo } from "../gen/migration.ts";

export default migration({
  // Each line is a decision. "drop" throws the values away for good: a person approves it.
  decides: ["drop Task.note", "fill Task.priority"],
  run(db) {
    todo("Task.note is removed. Are its values needed somewhere else? Copy them here.");
    todo("Task.priority (int) must have a value in every row. Which one?");
    // db.run(`UPDATE "Task" SET "priority" = :value`, { value: 0 });
  },
});
```

The tool changes the tables. You only say what the rows become. While `run` runs, the new fields are there and empty, and what is removed is still there. Nothing is stricter than it was or will be: a field that may now be null can be set to null. When `run` is done the rows are checked, and when one does not fit, nothing of it is stored.

Remove each `todo` when you have answered it. `check` and the command refuse a file that has one left.

| In `run` | |
|---|---|
| `db.all(sql, values)` | The rows of a question. It cannot change anything |
| `db.run(sql, values)` | One `INSERT INTO`, `UPDATE` or `DELETE FROM`, on an entity or on `_vard_options`. Gives the number of rows that changed |
| `db.now`, `db.newId()` | The time of the migration, and an id for a new row |

Values are named: `:value` in the SQL, and `{ value: 0 }` beside it.

- **A new type.** The old values keep the name, and the new ones are written to `"_new_<field>"`: `` db.run(`UPDATE "Task" SET "_new_cost" = CAST("cost" AS INTEGER)`) ``. A row that had a value and gets none is refused, unless `decides` also has `drop Task.cost`.
- **A list** is JSON: `json_array("tag")` is a list of one value, `json_extract("tags", '$[0]')` the first in a list, and `'[]'` an empty one. A row without a value gets an empty list by itself.
- **An option** that the new service starts with is there already while `run` runs: `` db.all(`SELECT "id" FROM "_vard_options" WHERE "set_name" = 'kind' AND "key" = 'sea'`) ``.
- **A new name** is a new field and a removed one: `` db.run(`UPDATE "Task" SET "title" = "name"`) ``, with `fill Task.title` and `drop Task.name`. An entity with a new name is the same: `INSERT INTO "Member" (...) SELECT ... FROM "Person"`. The database does not tell upper and lower case apart in the name of an entity, so `TodoItem` cannot become `Todoitem` in one release: go by way of another name.
- **An option** that gets another `set_name` must not be left on a row whose field is of the old set: that is refused.
- **An enum that becomes a choice set.** Make the options in `_vard_options` (`id`, `set_name`, `key`, `label`), and set the new field to their ids.
- **Only rows.** A migration with an empty `decides` changes rows and nothing else. `npm run migration <name>` drafts one when nothing in the service has changed.
- **A new row** needs `id`, `created_at`, `updated_at` and `version` too: `db.newId()`, `db.now` twice, and `1`.
- **A deleted row** takes nothing with it: `on_delete` is not followed. Rows that refer to it must be changed first. The one exception is the account of a deleted `User`: see "What the app has for itself".
- `version` and `updated_at` are raised for you in rows where a value that was there before is changed, also when it became another value in a new type, or nothing. A form that was opened before then gets `VersionConflict`, and cannot write over it. They are the tool's own: what a migration writes in them in a row that was there is not kept, and a row that only got a new value has them as they were.
- A migration imports nothing but `../gen/migration.ts`. Code that it shared with the app could change after it was applied.

How a value is stored: text, `uuid`, `email`, `date`, `timestamp`, `decimal`, enums and `json` are `TEXT`, `int` and `bool` are `INTEGER` with `0` and `1` for a bool, `float` is `REAL`, and a file or a choice is the id of its row as `TEXT`. A timestamp is written as `2026-01-31T12:00:00.000Z`, a decimal with all its decimals, such as `12.50`, and a list of values as JSON.

### The test of a migration

```ts
const m = await migrationTest("0001-task-priority");
const id = m.seed("Task", { title: "Old", note: "x" }); // the service as it was before
const t = m.migrate();                                  // as createTestApp, on that database
```

Store rows like those in use, and the odd ones: empty fields, old values, two that are the same. `m.fails(/Task\.priority/)` instead of `m.migrate()` says that rows must be refused. `m.option(set, key)` and `m.file({ ... })` make what a field can point to. The test may be removed when the migration is applied everywhere. The migration itself stays: a database that is restored from an old backup needs it.

## The files

| File | |
|---|---|
| `migrations/released.json` | What is in use: a number, and what the service stores. Written by `vard-app release` |
| `migrations/0001-task-priority.ts` | What the rows become. Yours, until it is released |
| `migrations/0001-task-priority.json` | The service before and after it. Made by the tool |
| `gen/migrate.ts` | The command. `node gen/migrate.ts --help` lists what it takes |

All are committed. Two branches that both release something get a conflict in `released.json`, which is right: one of them must come after the other. Take the other branch's file, and make your migration again on top of it.

The database itself has a table `_vard_schema`, with a row for each change: what the service was, which files were applied, what was done, and where the backup is.

Release every change of what is stored, also one that needs no migration, before it is in use. The server makes such a change anyway, and says that it is not released. If the field is then removed, no draft knows that the database has it, and the server refuses to start because of its values. Make a migration with `npm run migration <name>`, and write `"drop Task.extra"` in `decides` yourself.

`npx vard-app release --check` fails when the service or a migration is not what was released. Run it before a deployment.

## When the server does not start

It has changed nothing, and the version before can be started again. The message says what to do. The cases:

- **It waits for a migration.** Stop every server, and run `node gen/migrate.ts`. When the migration is not released, and the database is one that people use, release and deploy it first. Nothing is then said of beginning again: that is only for a database for development.
- **It does not fit, and there is no migration.** Write one. For a database for development, `npm run db:reset` is enough.
- **It was changed by a newer version of the app.** Start that version. Going back means restoring the backup from before, and what was stored since is then lost.
- **A migration that was applied is another file now.** Put it back as it was.
- **A table is gone.** Is it the right file?
- **It has no record**, and fits nothing: see below.

A server that is running when its database is changed answers `503` with `DatabaseChanged` to everything from then on, and stores nothing. Start it again with the new code.

If a migration is stopped in the middle, by a crash or a lost connection, the database is as it was before. Run the command again. `--status` and `--try` also work then: what was half written in the file is first taken back, as every program that opens it does. Two that run at once do no harm: the second waits, and then finds nothing to do. A stop can leave a half written backup that ends in `.partial`, or a copy from `--try`: `--status` names them, and they can be removed.

## What the app has for itself

Tables whose names start with `_vard_` belong to vard-app: who can sign in, files, options, events that wait, when each job was last run, and the answers to repeated commands. A new version of vard-app can need more of them, and the server adds it when it starts. No row is lost. When it cannot, it says what is missing, changes nothing and does not start. A file that was uploaded before such a start, and not yet used in a command, can be refused with `InvalidFile` after it: the user uploads it again.

A migration reaches only `_vard_options`. The rest stays as it is when the tables of the service change: an event that waits is sent afterwards with what was in it then, and a job runs at its next time.

Who can sign in is stored in `_vard_auth_*`. A `User` that a migration deletes takes its account, its sessions and its link with it, as in the app, and the command says how many: `--try` shows it first. When `User` changes, its table may be made again, and everybody can still sign in afterwards. Never do that by hand: with `foreign_keys` on, `DROP TABLE "User"` deletes every account and says nothing.

A new role on a `User` that people have needs a value for the rows that are there. Give them the role that may do the least, and let a person say who gets more.

## Backups

A backup is made before a change is stored, beside the database: `data/tasks.db.before-3-20270102T100000Z.db`. It is a whole database, with everyone's data and files in it, and the same rules for who may read the file. Nothing removes it, and `npm run db:reset` leaves it. Decide how long they are kept: what is removed from the service is still in them.

To go back to one: stop the server, and `node gen/ops.ts restore <backup>` with the version of the app that fits it. It says what would happen, and how to go on. Never copy the file into place by hand: what lies beside the old database would be read into the new one. The backups of every day, and more about this, are in [production.md](production.md).

A large database needs about three times its size on the disk while this runs.

## An app from before this

An app made with vard-app 0.1.2 or older has a database without a record. The whole way to a new version, in order, is in [moving an app to a new version](upgrading.md). This is the part about the database.

1. Move to the new version **without changing the service**: `npm install -D "github:davidtoska/vard-app#v0.2.0"`, and then `npm run gen`. It stops when `vard-format`, `vard-spec` and `vard-ui-spec` in `package.json` are not those of the new version, and prints the lines that raise them. Raised alone, vard-app would write code that does not compile. Then `npx vard-app release`, and commit.
2. While the old server runs, with `DATABASE` set to its file: `node gen/migrate.ts --status`. It says whether the new server will start, and names rows that break a rule.
3. **Stop the old server**, deploy, and start the new one. It compares the tables with the service, writes a record, and goes on. Never let an old server run beside a new one: it does not notice that the database has changed.

Rows that are sorted by an enum come in the order its values are written now, and no longer in alphabetical order. No row is changed by it, and no migration is needed, but lists look different: `gen` names the views. `tsconfig.json` of such an app does not include `migrations`, so that a mistake in the types of a migration is not seen: `npx vard-app production --files` adds it, with the scripts that are missing.

Nothing in `src/main.ts` has to change for this. "An app from before" in [production.md](production.md) says what a new one gives. If the scripts `release`, `migration`, `db:migrate` and `db:try` are not in `package.json`, `npx vard-app release`, `npx vard-app migration <name>`, `node gen/migrate.ts` and `node gen/migrate.ts --try` do the same.

If the service has changed since it was last deployed, say what is in use first:

```sh
git show <what is in use>:vard.json > old.json
npx vard-app release --from old.json
npm run migration <name>
```

The same is the way when the server says that an entity is in the database with so many rows, and not in the service: it was removed or got another name, or this is the database of another app. Nobody would see those rows any more, so it does not start. When the entity was removed so long ago that no `vard.json` in use has it, put it back in the service, release and start that, and then remove it with a migration. An empty table of that kind stops nothing, and is left where it is. A table that somebody made by hand is not looked at, unless it has the name and the columns of an entity: give it a name in lower case.

A table that was changed by hand may lack a rule that the service has, such as `UNIQUE`. It is put in place when the rows allow it. When they do not, the server does not start, and the way out is a migration that only changes rows.

A database without a record can be moved past several releases at once. What they added without a migration, such as a field with a default, is put in place before the first migration that is run, so a migration does the same to it as to any other database.

If the database fits both before and after a migration, nobody but you knows whether it is done. The command says so, and takes the answer: `--adopt 0001-fix-codes` when it is, `--adopt start` when none are.

## A database for development

```sh
npm run db:reset
```

It removes `data/<service id>.db`, and the server makes it again, empty, when it starts. With `npm run dev`, `src/main.ts` then makes the users to try with again. Never do this to a database with rows someone needs, and the command does not: it removes only that one file, never one that `DATABASE` names, and never one that has been used with `NODE_ENV=production`.

To keep the rows there instead, apply the migration you are writing with `node gen/migrate.ts --unreleased`. If you then change the file, that database must be made again.

Tests are not touched by any of this. They run on a database in memory that is made from the service each time.

## From what the handlers keep to what the service works out

A service that was written before vard-app knew totals, `request.today` and errors with a condition often stores what it can now ask for. Move one thing at a time, and keep the tests green between:

| The app has | Move it like this |
|---|---|
| A sum or a count on a row, which every command writes again | Add the `totals` to the view, beside the old field, and compare the two on a copy of the database. Then change the screens, and remove the field from the entity, from `writes` and from the handlers |
| A field with the moment when something is overdue | Give the service a `time_zone`, and compare the date with `request.today` in `where`. Then remove the field |
| An entity only for the words on a row | Add the list, and fill it from the rows of the entity before that table is removed |
| A check of the state at the top of a handler | Give the error a `when`, and remove the lines from the handler. Keep it there when the text has a number or a name in it: the text is then a general one |
| Options that `src/main.ts` adds | Write them in `options` of the choice set, with the same keys. Those that are there are not changed |

`gen` says what each step means. Some of it waits for a person, as it should:

- **A field that is gone** is `data`. The values are lost, so compare before the column is removed.
- **A `time_zone`** that is new, or another one, is `review`: it decides which day it is in every rule that asks.
- **An error that loses its `when`**, or gets one that stops less, is `review`.
- **A new total** is `info`, so nobody is asked. It adds only the rows a caller may see, so a field that was the sum for everyone can become a smaller number for some. Look at the view as each role.

Some things must still be stored: the smallest or the largest of something, such as the next date, and a number that is a product or a difference. For what is left of something, store what each row changes, with a minus for what is used.

## What a person decides

- The first version of the service, and every change that `gen` reports after it, with `npx vard-app approve`. That includes every `drop`: the values are gone for good.
- What happens to rows that a change leaves without a valid value: it is the data of the users, and the answer is seldom technical.
- Running anything on the database that people use, and when it is stopped. An AI writes the migration, tests it, and tries it on a copy.
