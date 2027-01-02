# What we have learned

> **A closed diary.** It says how things stood when it was written, and is not kept up. "Open" means open then: much of it is done since. What is open now is in the [roadmap](roadmap.md), and what each version changed in the [changelog](../CHANGELOG.md).

> The apps these notes name were removed on 1 January 2027, to build everything again from an empty repository. They are in the history: `git show 6010b08:examples/`.

Notes from the sessions between 30 December 2026 and 1 January 2027, in which the generator, six applications and the two packages for user interfaces were built. Each point says where it stood: **fixed**, **filed**, **open** or **decided**. The two longer notes from vard 0.1.1 are in the git history: `git show e868f2c:docs/hardening-enterprise.md` and `git show e868f2c:docs/feedback-vard-0.1.1.md`. What comes next is in the [roadmap](roadmap.md).

## The short version

1. **The validator is what makes this work.** In every session, `vard build` found nearly every mistake, named it, and often said what was meant. TypeScript alone found 3 of 17. The same holds for `vard-ui build`. Better messages have paid off more than new words in the languages.
2. **One mistake got past everything, and it widened access.** A rule meant as "visible when the project is visible" let everybody in. It is now a warning, `EXISTS_ALWAYS_TRUE`. The lesson is wider than the one rule: a condition that reads stored rows is not a condition on what the caller may see.
3. **An application is written in four places**: the service, the handlers, the interface, and the theme. Everything else is generated, and `pnpm gen` and `pnpm check` are the whole loop.
4. **What the browser gets must be decided, not inherited.** The whole document once went to the browser, with every rule in it.
5. **Friction keeps a standard frozen.** The formats and languages are in repositories of their own for that reason, and experiments happen here.

## Three apps from the documentation alone

On 1 January 2027 three agents each got one task and only the documentation of the four libraries: write `library` and `helpdesk` from nothing, and write the interface of `vetclinic`, a service the agent had not seen. They were told to make mistakes on purpose, and to write down every time the documentation was not enough.

| | library | helpdesk | vetclinic |
|---|---|---|---|
| Entities, views, commands | 8, 12, 15 | 8, 12, 18 | 13, 11, 21 |
| Screens | 10 | 6 | 10 |
| Tests | 31 | 39 | 23, from before |
| Builds before the service was valid | 1 | 1 for each of 3 steps | |
| Builds before the interface was valid | 1 | 1 | 2 |

- **The guides are enough.** Every service and every interface was valid at the first or second build. No agent read the source of a library, or another app.
- **No request from a caller gave 500**, in about 300 odd requests against helpdesk: wrong types, `"1e3"` as a decimal, a cursor that was changed, sorting by a field the caller may not read. Nothing widened access.
- **Of about 75 mistakes made on purpose, the message alone was enough for all but three.** Those three are below.
- **The condition for freezing vard-ui-spec is met once**: "an AI has written an interface for a service it had not seen, from the guide alone". The agent went beyond the guide twice, both times to learn that something cannot be written.
- **What was wrong was mostly the renderer and the start files**, which are the youngest parts, and the README of this repository.

**Fixed** after these three, each with a test:

- A switch for an input that may be left out sent `false`, also over a default of `true`. It is now left out until it is touched, and starts at the default.
- A number field sent `0` for a space, `16` for `0x10`, and another number for one that is too large. A time lost its seconds when a form was saved without a change.
- A form that stayed after a save showed the values from before it, so a second save would have sent them again. Seen in a browser, and the only mistake that needed one to be found. A form now follows its row until the user types.
- A list of choices that could not be read looked like an empty one. It now shows the error, and a way to try again.
- `vard-gen` without `--ui` removed the screens of an app that had them, and the `gen` script of a new app did not name the interface. `--check` then said "Run vard-gen again".
- `vard-ui build --json` printed plain text for two screens with one name. It is now `NOT_COMPILED`, in the same form as the rest.
- `UNKNOWN_VIEW` suggested views that the client may not use. An empty text in one language was reported as "Must be string, not object". A param with a type that does not exist also got "at most undefined decimals".
- `call()` of a generated app threw on `HEAD`. A view answered `params.` with a dot, and "This view cannot count" for a `count` that was not a boolean.
- The guide of vard-ui-spec now says what a needed param, a relation to many, a `detail`, `options` with params and an id given by hand mean, and that `service.ts` has names and no types.
- The README here said that nothing generates screens, left out most of the test tools, and did not say how an app that exists gets its screens shown.

## Twenty apps from the guide of an app

On 1 and 2 January 2027 twenty apps were built from `AGENTS.md` alone. What they lacked in a handler, and what was done:

- **Ranges, days and parts of an amount** were written by each app, in its own way and with its own mistakes around midnight and rounding. **Fixed**: comparisons in `find`, `count` and `sum`, `dates`, and `div`, `percent`, `part` and `split` of `decimal`.
- **The content of a file** could not be reached from a handler or a port. **Fixed**: `ctx.files`, which reaches as far as the command does.
- **Nothing could happen by itself**, and "call the port last" did not fit a port whose answer must be stored. **Fixed** with one idea for both: a command with `clients: []` is the application's own. No request reaches it, `vard.schedule` runs it at a time, and `vard.run` after an event. A command that people may run is refused there, so that no rule is gone around.
- **The guide was silent where a guess fails without an error**: a hidden field that is missing, a `where` over a hidden field, an enum sorted as a text. **Fixed**: each is in "Easy to guess wrong", and `test/guide.test.ts` holds the runtime to it.
- **Texts for developers were shown in forms.** **Fixed** for the service, in English. An interface in another language still shows them in English: **open**.

## Three apps with vard/1 0.4.0

`crm`, `fleet` and `leave`, which were built before, had their service files and handlers written again with what the format can now say. The old service files were valid as they were, and their tests passed unchanged.

| | crm | fleet | leave |
|---|---|---|---|
| Lines of handlers and their shared code, before and after | 259, 203 | 383, 236 | 241, 209 |
| `ctx.fail` in them, before and after | 8, 1 | 25, 6 | 16, 10 |

- **What is gone:** the sums and the counts that commands wrote again, the moments when something is overdue, an entity for the total of a stage, the code that recounted, and the code that added options at the start.
- **What had to stay:** the next date of something, since there is no smallest value. What is left of an allowance is a sum of rows with a plus or a minus, since a total cannot be taken from another. The last admin is counted in the handler, and so is every error whose text has a number or a name in it.
- **What was lost on the way:** a stage without deals has no group, so the list no longer shows it with a zero. An error with a `when` hides its button and does not say why.
- **Found while writing:** two conditions that both hold answer with the code that is first in the alphabet. A handler had to name the time zone a second time to compare a moment with a date. **Fixed**: `ctx.dayOf`. The draft of a test did not know about the conditions, so it was stopped by them. **Fixed**: it gives rows and input that get past them, where they can be read.

## The formats

### vard/1 could not say

| What | Seen in | Today |
|---|---|---|
| A row that is visible when its parent is | Nordvik ERP, vetclinic | The rule is copied to the child with a helper in the spec. **Open**: a helper in vard-spec that expands to the same |
| Input with lines, such as an order | Nordvik ERP | `json`, checked by hand, without errors for each field. **Open**, in the changelog of vard-format |
| More than one role for a caller | Nordvik ERP | **Open**, in the changelog |
| A default order for a view | Nordvik ERP | Rows come by `id`. **Open**, in the changelog |
| A date compared with now | vetclinic, library | `TYPE_MISMATCH Compares date with timestamp`. **Fixed in 0.4.0**: `request.today`, in the `time_zone` of the service |
| Sorting by a field of a related row | vetclinic | **Open** |
| Sums and computed fields in views | Nordvik ERP | **Fixed in 0.4.0** for counts and sums: `totals`. A product, a difference and the smallest or largest are **open** |
| A claim of the caller, such as the active organisation | fieldops, helpdesk | A membership entity and `exists` in every policy. Can wait until 1.1 |
| Time with arithmetic, such as "within seven days" | helpdesk | The handler stores the time limit as a field, and a command that `vard.schedule` runs acts on it. Days from today are **fixed in 0.4.0**: `e.today(7)`. Hours are **open** |
| A rule over several rows, such as "at most five loans" | library, helpdesk | An invariant cannot use `exists`, so it is code in the handler with an error of its own. **Open** |
| Which status may follow which | library, helpdesk, vetclinic | **Fixed in 0.4.0** for what the stored row decides: an error with a `when`. What depends on both the old and the new value is a longer condition, or the handler |
| A role for a client that is not a person | library | The kiosk carries the role `member`. Nothing says that it must have one. **Open** |

### vard-ui/1 could not say

| What | Seen in | Today |
|---|---|---|
| Rows of a relation to many, inside the row | fieldops | Only shown when the service has a view of its own for them. **Open**, question 2 in the changelog |
| A label for a filter, and a filter that chooses among rows | fieldops | Filter labels come from the names, in one language. **Open** |
| The default of an input | fieldops | The field is empty, and the service uses the default. **Open**, for the renderer |
| A param the view needs, set by the user | vetclinic | A calendar from 2020 to 2100. **Open** |
| A value for the caller, such as "assign to me" | helpdesk | **Open** |
| The output of a command, shown where the user is | library, vetclinic | It can only be given to another screen, and a `decimal` cannot be a param. **Open** |
| Emptying a stored value | library, helpdesk | An empty field is left out, and never sent as `null`. **Open** |
| Confirming a form | vetclinic | Only an action can ask first. **Open** |
| A title with a value in it, a file as a picture, the total of a list | all three | **Open**, questions 5 and 6 in the changelog |
| What the caller may do | all | A button may give an error. **Decided** for now: the format has no rules about access. Question 1 in the changelog |

**Decided** while building the renderer: no key for mobile or desktop, since a key can never be removed. A mobile app is a client of its own with a document of its own. The technology belongs to the renderer, one for each framework, all reading the same document. A theme may hide something because it does not fit, never because of who is looking, and holds no JavaScript.

## The libraries

### vard-format

- **Fixed in 0.2.0:** `NULLABLE_IN_FORBID` warned about an input with a default. `EXISTS_ALWAYS_TRUE` is new. The text now says that `set_null` raises `version` once for each row, and that wrong event data is `500`. `docs/` is in the package.
- **Filed** as [vard-format#1](https://github.com/davidtoska/vard-format/issues/1): an implementation that lets an unknown `forbid` through passes all 133 HTTP tests. 0.2.0 answers several other points of the issue, and the issue has not been updated.
- **Not clear in the text**, found by helpdesk: whether "the same caller" of an uploaded file also means the same client (the runtime says no). Which lower case mapping `contains` uses (`Σ` at the end of a word differs between languages). That a repeated request with an idempotency key is answered before access is checked again. What a body with invalid UTF-8 or the same key twice gives. None of these widened access.
- **Open:** a role-only command can be offered to a client without sign-in, and a view can be given to a client that can never get a row from it, both without a warning. `extensions` refuses a key with a hyphen, such as `vard-gen`. Options of a choice set do not say which views they make out of date. A file cannot be shown by `<img>` when sign-in is a header.

### vard-spec

- **Fixed in 0.2.0:** `forbid.owner()` is safe for a row without a creator. `vard diff` prints rules so that they can be read, and says when it cannot tell. The guide covers the whole language, with a section on what is easy to get wrong. `docs/` and `api.txt` are in the package.
- **Filed** as [vard-spec#1](https://github.com/davidtoska/vard-spec/issues/1), and mostly answered by 0.2.0. Not updated.
- **Open:**
  - Something that is defined and not listed in `defineService` gives `There is no event named "InvoiceIssued"`, or for an entity a guess at another one.
  - A rule written with `row` cannot be used for a command, where it is `target`. `allow.owner()` adapts, and `allow.where` does not.
  - Errors come in rounds: one first, then four more. A mistake in the file itself gives `Cannot read properties of undefined`, without a line.
  - `forbid.owner("assignee_id")` on a field that can be empty still warns, so the helper depends on the field.
  - `forbid.role("x")` also stops a caller without sign-in, without saying so.
  - Names of roles, clients, events and relations are plain texts until `vard build`.
  - `vard diff`: a new open field is `ACCESS_WIDENED` with "Before: is hidden" when another field of the entity is removed in the same change, and `FIELD_OPENED` otherwise. The path of a change to visibility, `/visibility/fields/<name>`, is not in the document. `array` added to an input gives "Was string, is now string true".
  - The README says "There is no generator for vard/1 yet".
  - `--out` is only in the help of the command.
  - The branch `claude/adoring-knuth-pgyz5t` has 17 commits of notes that are not in `main`. Nobody has decided what to do with it.

### vard-ui-format and vard-ui-spec

- **Fixed:** `then` was renamed to `after`, since an object with a key `then` looks like a promise. The names of a service are written by `vard-ui types`, so that the language needs no generator.
- **Decided:** their names, that they share a version, and that each has a repository of its own. They were moved out on 1 January 2027, and are installed from GitHub at a tag, as the two for services are.
- **Open:** the questions in the changelogs of vard-ui-format and vard-ui-spec. There are no tests for renderers, so nothing shows that two renderers draw the same.
- **Open in the text of the standard:** chapter 2 says that the children of a group can read the row of the group, and a group can never have one. Chapter 3 does not say what "its first values" are when the row has changed, how a row is opened, whether a hidden tab keeps what was typed, or how an input with a choice set is shown in a list.
- **Open in the renderer:** only the first column of a row opens it. A failed "show more" drops the rows that were there. The renderer's own words are in English and Norwegian only.

## The generator and the runtime

**Fixed**, each with a test:

- `gen/meta.ts` is a client edition of the document: names and types, no rules, no field that no view returns. Before that, the bundle of one app held every access rule.
- `find` in a handler compares and sorts, and `count` counts. A number made as `find().length + 1` took 58 ms at 20,000 rows.
- A caller that is not a stored user gets an answer that says so. A broken development header is `401`, not `500`.
- `ctx.actor.id` is a `string` where no client without sign-in can reach the command.
- A test shows why a request gave `500`: what the log said, with the stack.
- A database from another version of the document is refused at start, with a list of what differs. Before, the first request failed with an error from SQLite. Note that a database which has drifted quietly now refuses to start.
- A handler file whose command is gone gives a warning.

**Open then.** Done in 0.2.0: the drafts, the types of `t.seed`, the scripts of a new app, which run in every shell, functions for decimals in `gen/runtime/decimal.ts`, a review that keeps the service as it was approved, answers that name the inputs, a `src/main.ts` with its ports and no CORS, a caller who is not stored, values outside an enum at the start, and migrations. Still so: SQLite only, and no tests in a browser.

- Drafts of handlers are uneven: one did not compile, one ignored the errors the command declares, and two commands got none.
- The types of the test tools are loose: a view with required params can be called without them, `t.as` offers views the client does not have, and `t.seed` accepts a row without its required fields.
- The scaffold's `package.json` has `"gen": "vard-gen vard.json"` without the package, and `VARD_DEV_AUTH=1 node ...` does not run in PowerShell.
- Every app writes its own arithmetic for decimals.
- `pnpm gen` writes `vard.json` again without keeping the old one, which `vard diff` needs.
- Answers that name nothing: `UniqueConflict` and `ReferenceViolation` do not say which field.
- The start file `src/main.ts` gives the ports as `{} as never`, so an app with a port starts, and answers `500` at the first call. It also opens CORS for every origin.
- A caller with an id that is not a stored user can read, and is only stopped when it writes.
- A database is checked for columns and whether they can be empty, not for values: a row with a value outside its enum is stored again without complaint.
- Ports are called inside the transaction, before invariants are checked. What happens when the save then fails is not tested.
- No migrations, SQLite only, one request at a time, and no tests in a browser. The screens of `library` were tried by hand: lists, filters, a form with a wrong number, a command that leads on, a form that stays, and both languages.

## For the one who writes an app

These were guessed wrong more than once, by people and by AI. The guides should say them early.

| Guess | What is true |
|---|---|
| `exists` over a relation means "when I may see that row" | It reads stored rows. Write the rule of the parent again |
| System fields can be read | `version`, `created_at` and the others must be in `open` |
| A command answers with its output | It answers `{ data, invalidates }` |
| The error is `Forbidden` or `ConstraintViolation` | `ClientNotAllowed`, `InvariantViolation`. Look them up in chapter 4 |
| A command is open to every client | Only to those that are `default_exposed`, unless `clients` lists them |
| `page_info.total` is always there | Only with `count: true` in the request |
| A role that sees nothing gets an empty list | It gets `403` |
| Access is checked first | Validation is. A caller without access learns the form of the input |
| `vard check` takes the spec | It takes `vard.json`. For the spec it is `vard build --check` |
| `ctx.fail(...)` ends the handler for TypeScript | Write `return ctx.fail(...)` |

## How the work went

- **Build in steps, and read `vard diff` between them.** Four steps of one app gave 2, then 10, then 49 changes, each described correctly.
- **Seed mistakes on purpose.** Nineteen in one app, seventeen in another. It is the fastest way to find a message that misleads.
- **Build something large and throw it away.** The ERP with 33 entities was deleted after its note was written. The note was the product.
- **Several agents at once work when each has one library**, and a lock file shows exactly what changed. They widen their task, so their changes must be read.
- **A release is two repositories in a fixed order.** The test that the versions agree fails until the format is tagged, and a tag is never moved.
- **Ask once.** Questions that were not answered are listed below instead of being asked again.

## Migrations

What was tried on SQLite before the tool for migrations was written, and would have failed in use:

- A migration that imports the command that is loading it never finishes: Node exits with 13. So `gen/migration.ts` and `gen/migrate.ts` are two files.
- A table cannot be made again under its old name when an SQL view, or a trigger on another table, names it. `PRAGMA legacy_alter_table` is on meanwhile.
- A backup beside a change that is not stored needs the database to be in WAL mode. Two processes that turn that on at once can both be told that the database is locked, with a timeout too.
- `UPDATE OR REPLACE` deletes rows, `WITH ... DELETE` passes as a read, and a value that is not given becomes null. None of them say so.
- A crash just after a backup, and a new try in the same second, met its own file. Only the test that stops a process at each point found it.

## Signing in

What was found while the sign-in was made:

- **Vite hides where a request comes from.** A proxy written as only an address sets `Host` to 127.0.0.1, and the server sees a caller on its own machine. The sign-in for development of every app before this was open to the network with `vite --host`. `changeOrigin: false` and `xfwd: true` show both.
- **All tabs of a browser share one cookie.** When Bo signs in in a second tab, Ada's open page would store things as Bo. So a page says which user it is for.
- **`Referrer-Policy: no-referrer` makes a browser send `Origin: null`** from the page of the app itself.
- **The screens had no colours after `npm run build`**, in every app before this, and nobody had looked: Vite writes `light-dark()` in another way for older browsers, which does not work with a `color-scheme` that is a value. `cssTarget` in a new app stops it, and the style sheet in `gen/` has the colours once more for a `vite.config.ts` from before. A look at the built app, and not only at `npm run dev`, finds such things.
- **npm takes `--role=admin` for itself**, and says nothing. So `npm run user` has no options: `role=admin` always arrives.
- **SQLite deletes every account without a word** when the table of the users is made again with `foreign_keys` on. A migration turns it off before it begins, and a test holds it there.

## Running for real

What was found while the server and the backups were made:

- **A backup put in the place of a database gives back the old rows** when the old `-wal` is still beside it, and `integrity_check` says `ok`. So `restore` moves everything away first, and no server starts meanwhile.
- **A query does not show that the database is there.** SQLite answered from memory after its file was written over. The server compares the file with the one it opened.
- **A handler that forgot an `await` wrote into the command of somebody else**, and the row was gone when that one was rolled back. What a handler was given now ends with its command.
- **A refused upload and the next request on the same connection**: what nobody read of a body is taken for a request, or the connection is closed under it. An answer before the whole body has come says `Connection: close`.
- **A folder in an image hides that nothing is mounted there**, and every backup is gone with the container. The image has none, and the server asks.
- **`process.exit` right after a `fetch` ends Node with an assertion on Windows**, and another exit code. Set `process.exitCode`.

## The releases of 1 January 2027

What the sessions up to then had found was put into the four libraries, and released the same day.

- **vard-format and vard-spec 0.3.0.** The format, the HTTP protocol and `api.txt` are the same. New: the warning `CLIENT_ALWAYS_DENIED` for a client that a view or a command can never let through, names that exist in every "unknown" message, rules checked beside a view or a command with a broken structure, and in `vard build` objects that are used and not listed, fields that are undefined, the place of an exception, and a hint in the words of the language. Three mistakes in `vard diff` are fixed.
- **vard-ui-format and vard-ui-spec 0.2.0.** A filter can have a label, a choice among rows and a first value. A detail shows the rows of a relation to many with `rows`. A form can ask first with `confirm`. Chapter 3 now says what it left to the renderer: defaults, emptying a value, tabs, pages, errors of choices and files, numbers and times.
- **ui-react** follows chapter 3 sentence by sentence, with a test for each, and is tested by rendering into a small document of its own in `test/ui-dom.ts`.

What the releases did not settle:

- `CLIENT_ALWAYS_DENIED` is given for `vetclinic`: the view `treatment.journal` lists the client `lab_sync`, and the row rule of `Treatment` never lets a service through. The app is left as it is, since it is a change of access.
- The HTTP tests are still 133. A test for an unknown `forbid`, and one for `set_null`, need a change to an app of the standard.
- `createClient` in a generated app does not take the signal that `ui-react` sends, so a request that is no longer wanted runs to its end. Done since.
- The open questions 14 to 18 in the changelog of vard-ui-format: a file the user did not touch, a filter for a param with a default, emptying a default, an archived option, and numbers the text does not cover.
- The issues in the four repositories are left open, for a person to close.

## Waiting for a person then

What still waits is in the [roadmap](roadmap.md).

- The apps `vetclinic`, `library` and `helpdesk` are new, so everything in them is `review`. In `vetclinic`: public rows in `Clinic` and `Slot`, open to the client `booking` without sign-in. In `library`: `Branch`, `Book` and `Copy` are public, the client `catalogue` reads them without sign-in, and the kiosk reads every member and loan and lends to any card number. In `helpdesk`: nothing is public, and the AI client `assistant` reads internal notes and scores, downloads attachments, and sets the score.
- The names of three codes, before a freeze: `CLIENT_ALWAYS_DENIED` in vard-format, `RELATION_TWICE` in vard-ui-format, and `NOT_COMPILED` in vard-ui-spec.
- Whether `on_delete` changed to `restrict` is `breaking` in `vard diff`, and the other proposals under "Open questions" in the changelog of vard-spec.
- The ten proposals from the hardening note, six for vard-spec and four for vard-format: "not now".
- The notes branch in vard-spec.
- Whether the values at the top of `ui-react/ui.css` are the fixed interface for themes. Decided since: they are.
- Whether an app may replace a named component with its own. Wanted, not built.
- The six larger `srv/1` apps are not moved to vard/1. Views no longer have rules of their own, so it is a rewrite by hand.
