# Changing a service that is in use

A service changes: a new field, a stricter limit, an entity that is no longer needed. The code follows by itself, since `npm run gen` writes it again. The rows that are already stored do not. This is what to do about them, and what must be approved by a person first.

There is no tool for migrations yet. It is on the [roadmap](roadmap.md), and how it should work is a person's decision. Until then the tables of a database with rows to keep are changed by hand, as described here.

## What `npm run gen` says about a change

`gen` compares the service as a person last approved it with the service as it is now, and prints the changes that need attention. They are the levels of [`vard diff`](https://github.com/davidtoska/vard-spec/blob/main/docs/diff.md):

| Level | Means | What to do |
|---|---|---|
| `review` | Someone may see or do more than before: a rule that lets more through, a new command, a new role, a handler that may write something new | **Stop, and ask a person to approve it.** An AI never approves this itself |
| `data` | Rows that are already stored need attention: a field that is gone, a new field that must have a value, a stricter limit, a value removed from an enum | Follow this page |
| `breaking` | A client that was written for the old service no longer fits: an input that is gone, a view that returns less | Change the screens and every other client. `npm run check` finds the ones in the app |
| `info` | Everything else | Nothing |

`gen` prints `review` and `data`, and keeps them in `vard-review.json`. They are said each time, also when a run fails or the change is made in several steps, until a person has approved them:

```sh
npm run approve                                # shows what waits, and approves nothing
npx vard-app approve --by "Kari Nordmann"      # a person has read it, and says yes
```

The file holds the service as it was approved, and who approved it. A later change that nobody has to approve, such as access that is narrowed, is taken into it by `gen`. So when it is widened back to what was approved once, a person approves that again: people lost the access, and get it. The same goes for a field that was added and then removed: rows may have a value in it. Keep it with the code. An app that is being built for the first time has nothing approved, and `gen` says nothing of this: before anyone else uses it, `npm run approve` shows everything its first version lets people do. An app made before vard-app kept the file gets it with its next `gen`, which says so: the service it then had counts as approved.

A change says the same whether it is made in one `gen` or in several. So a hidden field that is replaced by an open one is `review`, also when the new field came first and the old one went later: the open one may be the same data with a new name.

**When `vard-review.json` is gone** from an app that has had one, nothing counts as approved: `gen` and `check` say so, and everything the service lets people do waits. Get the file back from git, as in `git checkout vard-review.json`, and run `gen` again. When that cannot be done, a person reads and approves all of it with `vard-app approve`. `gen/review-kept.txt` and the history in git are how vard-app knows that there was one.

To see every change between two documents, with `breaking` and `info`:

```sh
git show HEAD:vard.json > old.json
npx vard diff old.json vard.json
```

## What the server does when it starts

The server makes the tables and indexes that are missing, and **never changes a table of the service that is there**. Before it does anything, it compares each table with the service:

- a field of the service that is not a column, or a column that is no field,
- a column of another type than the field,
- a column that can be empty where the field cannot, or the other way round,
- a field that is a list where the column has one value, or the other way round,
- a row with a value that its enum no longer has, also inside a list.

When one of these is true the server does not start. It names the database file and every difference. `npm run gen` says the same as a warning, for the database for development.

It also adds the options that a choice set starts with and that are missing. One that is there is never changed, also when a person has renamed or archived it.

**A new version of vard-app** can need more of its own tables, whose names start with `_vard_`. The server adds such columns itself when it starts, and no row is lost. When it cannot, it says which columns are missing, changes nothing and does not start. A file that was uploaded before such a start, and not yet used in a command, can be refused with `InvalidFile` after it: the user uploads it again.

Three things the server does not see, and that are yours to check:

- **A field that became unique.** The rule is part of the table, so a table made before the change does not have it. Rebuild the table, as below.
- **A stricter limit**, such as a shorter longest length or a new pattern. Rows that are stored keep their values, and a view returns them as they are. Find them with a query, and decide what they become.
- **A new invariant.** Rows that are stored are not checked against it until a command writes them. Such a command is then refused, also when it changed something else. Find the rows with a query first.

## A database for development

```sh
npm run db:reset
```

It removes `data/<service id>.db`, and the server makes it again, empty, when it starts. `src/main.ts` then makes the first user again. Never do this to a database with rows someone needs, and the command does not: it removes only that one file, never one that `DATABASE` names.

Tests are not touched by any of this. They run on a database in memory that is made from the service each time.

## A database with rows to keep

1. **Read what `gen` printed** as `data`, and decide for each change what happens to the rows: which value a new field gets, what becomes of rows with a value that is removed.
2. **Stop the server.**
3. **Take a copy of the database file**, and of the files beside it that end in `-wal` and `-shm`, if they are there.
4. **Change the tables** with the `sqlite3` command or another tool for SQLite, as the table below says. `gen/schema.sql` is what every table must look like when you are done: the same columns, with the same types.
5. **Start the server.** It says what still differs, and does not start until nothing does.
6. **Try the app** on the changed database before anyone else uses it.

How a value is stored: text, `uuid`, `email`, `date`, `timestamp`, `decimal`, enums and `json` are `TEXT`, `int` and `bool` are `INTEGER` with `0` and `1` for a bool, `float` is `REAL`, and a file or a choice is the id of its row as `TEXT`. A timestamp is written as `2026-01-31T12:00:00.000Z`, and a list of values as JSON, with `'[]'` for an empty one.

| The change | What to do |
|---|---|
| A new entity | Nothing. The server makes the table |
| A new index that is not unique | Nothing. The server makes the index |
| A new unique index | Make sure no two rows have the same values first: the server fails to make the index otherwise |
| A new field that may be null | `ALTER TABLE "Task" ADD COLUMN "due_on" TEXT;` |
| A new field that must have a value | `ALTER TABLE "Task" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;` and then an `UPDATE` where the rows need different values |
| A new field that is a list | `ALTER TABLE "Task" ADD COLUMN "tags" TEXT NOT NULL DEFAULT '[]';` The default is how the server knows a list from one value, so it must be there |
| A field that becomes a list | Rebuild the table, with `json_array("tag")` for the value, and `'[]'` where there was none |
| A field that is gone | `ALTER TABLE "Task" DROP COLUMN "note";` The values are gone for good. SQLite refuses when the column is unique or has an index: rebuild the table |
| Another order of the values in an enum | Nothing. Lists sorted by it get the new order |
| A value removed from an enum | `UPDATE "Task" SET "status" = 'done' WHERE "status" = 'archived';` |
| A field that may no longer be null, or that now may | Rebuild the table, with a value for the rows that have none |
| A field of another type | Rebuild the table, and turn each value into the new type |
| A field that became unique | Rebuild the table, after making the values different |
| An entity that is gone | `DROP TABLE "Draft";` when the rows are not needed. The server does not mind a table it does not know |

### Rebuilding a table

SQLite cannot change the type of a column or whether it may be empty. The table is made again, and the rows copied:

```sql
PRAGMA foreign_keys = OFF;
BEGIN;
-- CREATE TABLE "Task" from gen/schema.sql, with the name "Task_new" and without its indexes.
CREATE TABLE "Task_new" (
  "id" TEXT PRIMARY KEY,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "created_by_id" TEXT REFERENCES "User" ("id"),
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL
) STRICT;
INSERT INTO "Task_new" ("id", "created_at", "updated_at", "version", "created_by_id", "title", "status")
  SELECT "id", "created_at", "updated_at", "version", "created_by_id", "title", COALESCE("status", 'todo')
  FROM "Task";
DROP TABLE "Task";
ALTER TABLE "Task_new" RENAME TO "Task";
PRAGMA foreign_key_check;
COMMIT;
PRAGMA foreign_keys = ON;
```

Make the new table under another name, and give it the name last, in that order: the tables that refer to `Task` then still do. Name every column, so that each value lands where it belongs. `PRAGMA foreign_key_check` must return nothing before `COMMIT`: a row it names refers to a row that is not there. The indexes went with the old table, and the server makes them again when it starts.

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

- Every change that `gen` reports as `review`.
- What happens to rows that a change leaves without a valid value: it is the data of the users, and the answer is seldom technical.
- Removing a field or an entity with values in it.
- Running anything on the database that people use. An AI prepares the SQL and tries it on a copy.
