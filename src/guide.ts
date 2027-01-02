// The guide that an app starts with: AGENTS.md, for the person or the AI that writes the app.
import { PACKAGE } from "./self.ts";

const SMALL_APP = `The app starts as a small one that runs: notes that belong to the one who wrote them, users with a role, and a real sign-in. Change it into yours, a part at a time, and keep \`npm run check\` green on the way.`;
const NOTHING_YET = `The app is empty: it has no service, no screens and no tests yet. Begin with \`service.vard.ts\`, and \`npm run gen\` makes the rest around it.`;

const FROM_SMALL_APP = `## Changing the small app into yours

- Write your entities, views and commands in \`service.vard.ts\`, and \`npm run gen\`. Each new command gets a draft of its handler and a first test, marked \`todo\`.
- Keep the \`User\` with its \`role\`, and \`user.create\` and \`user.setRole\`: signing in needs to know the role. A new role goes in \`UserRole\` and in \`roles\`.
- Remove what you do not keep of the notes: from the service, then the files in \`src/handlers/note/\` and \`test/note.test.ts\`, then the screen. \`npm run gen\` names a handler or a test whose command is gone.
- \`npm run db:reset\` when the database for development no longer fits the service. \`gen\` and the server say when.`;
const FROM_NOTHING = `## Starting from nothing

- The smallest whole app, a service with its screen and its test, is in "The two languages" in \`node_modules/vard-app/docs/workflow.md\`. Write those three files, run \`npm run gen\` and \`npm run check\`, and change them into yours.
- Each new command gets a draft of its handler and a first test, marked \`todo\`.
- An app with more than one role needs a \`role\` on its \`User\`, an enum with the roles of the service, and a command that only the highest role may run to set it: signing in reads it there.
- \`npm run db:reset\` when the database for development no longer fits the service. \`gen\` and the server say when.`;

const THERE = `The app is there, and is in use or on its way to it. Keep \`npm run check\` green for every change.`;

/**
 * `empty`: the app was made with "vard-app new --empty", and has none of the small app. `there`: it
 * is an app that has been made already, and the guide is the one of a new version.
 */
export const appGuide = (name: string, empty = false, there = false) => `# ${name}

An application made with [vard-app](https://github.com/davidtoska/vard-app): a Node.js server on SQLite, and screens in React. You write in four places, and a command makes everything else.

This guide was written by vard-app ${PACKAGE.version}. When the app gets another version, follow \`node_modules/vard-app/docs/upgrading.md\`.

${there ? THERE : empty ? NOTHING_YET : SMALL_APP}

## The commands

Every command is a script in \`package.json\`.

| Command | What it does |
|---|---|
| \`npm run gen\` | Checks the service and the screens, and writes everything generated. Run it after a change in \`service.vard.ts\` or \`interface.vard-ui.ts\` |
| \`npm run check\` | Fails when a generated file is not up to date, and runs the types and the tests. Run it before you say that something is done |
| \`npm run approve\` | Shows what nobody has approved yet: who may see or do more, and what becomes of stored rows. See "Before others use the app" |
| \`npm test\` | Only the tests. \`npm run test:watch\` runs them again when a file changes |
| \`npm run typecheck\` | Only the types. It names every place that does not fit, when \`gen\` says too little |
| \`npm run dev\` | The app for development: the server on port 3000 and the screens on http://localhost:5173. At the top of the page you choose who to be, without a password |
| \`npm run dev:api\`, \`npm run dev:web\` | The two halves of \`dev\`, each alone |
| \`npm run build\` | Builds the screens to \`dist/web\`, where the server serves them |
| \`npm start\` | The server as it runs for real: people sign in with a password |
| \`npm run user\` | Who can sign in: \`npm run user add ada@example.com role=admin name=Ada\` makes the first administrator, and prints a link where Ada chooses a password. Also \`invite\`, \`link\` for a forgotten password, \`close\`, \`sign-out\` and \`list\` |
| \`npm run db:reset\` | Removes the database for development, \`data/<service id>.db\`. It is made again, empty, when the server starts. The backups beside it, from before a migration, are left |
| \`npm run production\` | Whether the app is ready for others to use: looks at the code, tries the app in production mode on an empty database, and names everything that is not ready |
| \`npm run db:create\` | Where the app runs: makes its database, the first time |
| \`npm run backup\`, \`npm run restore\` | A backup while the server runs, and putting one back: \`node gen/ops.ts restore <backup>\` says what would happen, and how to go on. Write options after \`node gen/ops.ts\`, never after \`npm run\`: npm keeps them for itself |
| \`npm run release\` | Says that the service as it is now is the one in use. Run it when the app is first put into use, and for each version after that |
| \`npm run migration\` | For a service in use, with a name after it: drafts what the stored rows become, after a change that could lose something or needs a value |
| \`npm run db:try\` | Does that to a copy of the database, and says what happened. It changes nothing |
| \`npm run db:migrate\` | Does it to the database, after a backup. Stop the server first |

## The files

\`\`\`
service.vard.ts            1  the data, the views, the commands, and who may see and do what
src/handlers/<group>/      4  what each command does: ${empty ? "task.create is in src/handlers/task/create.ts" : "note.create is in src/handlers/note/create.ts"}
test/                      4  tests of the commands and of who sees what
interface.vard-ui.ts       5  the screens
web/styles.css             8  the look

src/auth.ts                   who may sign in, and who may invite others
src/main.ts                   what the server is given: users to try with, events, addresses of your own
src/config.ts                 what the app needs from outside, such as the key of a mail service
src/ports.ts                  what the commands call outside the service, when the service has ports
migrations/                   what the stored rows become when a service in use changes. Commit it
src/lib/                      code that several handlers share. Make it when you need it
web/App.tsx, web/main.tsx     the start of the screens

vard.json, service.ts, vard-ui.json, gen/      generated. Never edit them
vard-review.json                               what a person has approved, and what waits. Never edit it
data/, dist/                                   the database for development, and the built screens
Dockerfile, .github/workflows/ci.yml           how the app is run for real, and checked at each change
\`\`\`

The numbers are the steps you write, in the order you write them. \`npm run gen\` does the steps between. A file outside \`gen/\` that vard-app wrote is written once, and is yours from then on: the start files, and a draft of each new handler with a first test.

## The order

The numbers are those of the files above. They are the same in everything that is written about vard-app.

- **Step 1, the service:** \`service.vard.ts\`. Then \`npm run gen\`, which does steps 2 and 3.
- **Step 4, the handlers and their tests:** \`src/handlers/\` and \`test/\`. Then \`npm run check\`.
- **Step 5, the screens:** \`interface.vard-ui.ts\`, written with the names in \`service.ts\`. Then \`npm run gen\`, which does steps 6 and 7.
- **Step 8, the look:** \`web/styles.css\`. Then \`npm run check\`, and \`npm run dev\` to look at it.

A change starts in the earliest step that owns it: a field, a view, a command or an access rule in step 1, what a command does in step 4, what a screen shows in step 5, colours and sizes in step 8. Everything after it follows from there.

Think of the screens already in step 1. They can show and do only this:

| A screen with | Needs in the service |
|---|---|
| One row, such as a customer | A view with a param that narrows it to that row: \`params: { customer_id: f.ref(Customer) }\` and \`where: e.eq("row.id", "param.customer_id")\` |
| Rows under it that are only read | An \`include\` of them in that view |
| Rows under it with buttons, filters or pages | A view of their own, with a param for the row they are under |
| A button on a row, or a form that changes it | \`id\` in the view, \`version\` when the command has \`check_version\`, and each field that the form starts with |
| A field where the user chooses a row | A view that lists the rows to choose from |

${there ? "" : `${empty ? FROM_NOTHING : FROM_SMALL_APP}\n\n`}## How to write

- The service: \`node_modules/vard-spec/docs/guide.md\`. What a type, a field or a limit means is in \`node_modules/vard-format/spec/1-format.md\`, and what happens in which order when a view or a command runs in \`3-execution.md\` beside it.
- A handler: the type of each is in \`gen/types.ts\`, and says what the command may read and write. \`ctx.fail("Code", "text")\` ends it with an error the service has declared for it.
- A test: ${empty ? "the comment at the top of `test/app.test.ts`, which the first `gen` writes, shows the way" : "`test/note.test.ts` shows the way"}, and \`gen/testing.ts\` has the rest: \`createTestApp\`, \`seed\`, \`as\`, \`ok\` and \`failed\`. \`as\` says who is calling. A test of signing in gives \`createTestApp({ authenticate })\`, and uses \`account\` and \`visitor\`: see \`test/sign-in.test.ts\`. Test each command, and for each rule of access both one who may and one who may not. A view gets no draft of a test: one made from the rule would only say the rule again, and not whether it is the right one.
- The screens: \`node_modules/vard-ui-spec/docs/guide.md\`. How each kind of value is shown and written is in \`node_modules/vard-ui-format/spec/3-rendering.md\`. A \`json\` input is a field for JSON as text. A stored value that is not among the choices of a field stays until the user chooses another. An id is never shown: it is said by the label the view brought along with it, such as \`label.label\`, and is "Not available" when the view did not.
- The look: the values at the top of \`gen/ui/lib/ui.css\`, which \`web/styles.css\` gives other values.

**Several files.** When \`service.vard.ts\` gets long, put an area in \`service/<area>.ts\`, with an export for each list, and put the lists together in \`service.vard.ts\`: \`entities: [...sales.entities, ...stock.entities]\`. Screens can go in \`interface/<area>.ts\` in the same way, each file with its own \`const ui = interfaceFor<Service>(service)\`, and \`screens: [...sales, ...stock]\` in \`interface.vard-ui.ts\`. The two files that \`gen\` reads keep their names and their places. Code that several handlers share goes in \`src/lib/\`. Such a function takes only what it reads, and every command that declares it can then give its \`ctx.tx\`:

\`\`\`ts
import type { BookingRow, Reads } from "../../gen/types.ts";
export const overlaps = (tx: { Booking: Reads<BookingRow> }, start: string, end: string) =>
  tx.Booking.count({ starts_at: { lt: end }, ends_at: { gt: start } }) > 0;
\`\`\`

One that also writes takes the \`tx\` of a command: \`BookingCreateContext["tx"]\`.

**Without a browser** you can still check most of the screens. \`npm run gen\` holds every name in them up against the service, \`npm run typecheck\` and \`npm run build\` say whether they compile, and a test says what each screen gets and may do: \`view\` with the params the screen sends, and \`can\` for each of its buttons. How it looks, and whether it is easy to use, you have not seen. Say so, and ask a person to look at it with \`npm run dev\`.

When the editor or \`npm run gen\` says no, change what you wrote, and never what was generated.

### Let the service do it

Write a rule in the service when it can be said there. It is then the same for every client, a screen can ask about it beforehand, and no handler can forget it. Before you add a field that is worked out from others, look here:

| You are about to | Write this instead |
|---|---|
| Store a sum or a count on a row, and write it again in every command | \`totals\` in the view, or in an \`include\` of it: \`include: { lines: { fields: [], totals: { lines_sum: { op: "sum", field: "amount" }, number_of_lines: { op: "count" } } } }\` is one object, which is there also when there are no lines |
| Count in a handler, only to show it | The same. In a handler \`count\` and \`sum\` are for what it must decide |
| Store the moment when something is overdue, or run a command each night that marks it | \`time_zone\` in \`service\`, and \`e.lt("row.due_on", "request.today")\` in \`where\`. \`e.today(14)\` is the day in 14 days |
| Send the day or the time of now from a screen | A default on the input: \`f.date().default("request.today")\`, \`f.timestamp().default("request.now")\` |
| Make an entity only for words on a row, such as tags | \`f.string().array()\`, or a list of an enum. Make an entity when each one has something of its own, refers to a row, or is an option of a choice set |
| Add the first options of a choice set in \`src/main.ts\` | \`options\` in the \`choiceSet\` |
| Check the state of the row first in a handler | An error with a \`when\` |

There are five places for a rule, and each answers in its own way:

| The rule is about | Where | The caller is told |
|---|---|---|
| Who may see a row or a field | \`visibility\` | Nothing: to them it is not there |
| Who may run the command | \`access\` | \`Forbidden\`, with one fixed text |
| What state the row, or a row related to it, must be in | \`when\` of an error: \`errors: { AlreadySent: { status: 409, when: e.neq("target.status", "draft") } }\` | The code, and a general text. A button for it is not shown |
| What must always be true of one row, whichever command writes it | \`invariants\` | \`InvariantViolation\` |
| What needs a count, a sum, a port, or a number or a name in the text | The handler: \`return ctx.fail("TooFewLeft", \\\`Only \${left} are left.\\\`)\` | The code, and your text |

An error with a \`when\` is right for a button that should not be there, such as "Send" on an invoice that is sent. When people must learn why, keep the error in the handler, or give the code words in the interface: \`ui.define({ errors: { AlreadySent: "..." } })\`. An answer that says too much is a leak: the text of \`ctx.fail\` must not name what the caller may not see.

In a test, \`await ada.can("invoice.send", { invoice_id })\` says whether the command would be let through to the handler, and \`ok(await ada.view("..."))\` gives the totals as this caller sees them.

In a handler, \`ctx.tx.<Entity>\` has \`get\`, \`find\`, \`count\` and \`sum\`, and \`create\`, \`update\` and \`delete\` for what the command says it writes. A port is called inside the transaction of its command: what it did outside is not undone when the command then fails, so call it last. Every call that gives a promise has \`await\` before it: \`ctx\` throws once the command has ended, the log has \`uncaught\`, and the caller is not told. A command that is not done within 30 seconds is rolled back, unless \`handlerTimeoutMs\` in \`src/main.ts\` says otherwise. Never call \`vard.system\`, \`vard.run\`, \`vard.schedule\` or \`vard.call\` from a handler or a port: they throw there. A file in an input is the id that the upload answered with.

\`find\`, \`count\` and \`sum\` take the same question, and the database answers it. Never read every row to compare in the handler:

- \`{ status: "booked" }\` is equal to, and \`{ ended_at: null }\` has no value.
- \`{ total: { gte: "100", lt: "200" } }\` is a range: \`gt\`, \`gte\`, \`lt\` and \`lte\`, for numbers, decimals, dates, times and texts.
- \`{ status: { in: ["held", "booked"] } }\` is one of these, \`{ status: { not: "gone" } }\` is not, \`not\` takes a list too, and \`{ not: null }\` has a value.
- What overlaps a period: \`ctx.tx.Booking.find({ room_id, starts_at: { lt: end }, ends_at: { gt: start } })\`.

A file on a row, and in an input, is only its description or its id. The content is in \`ctx.files\`, for a command that reaches a file field:

- \`ctx.files.read(ctx.target.document)\` gives \`{ filename, content_type, size, content }\`. A text is \`new TextDecoder().decode(file.content)\`. It reads the files of the input, and those on rows the command may read.
- \`ctx.files.create({ filename: "march.csv", content_type: "text/csv", content: lines.join("\\n") })\` makes one, such as an export, and gives the id to write to a file field. Put the field in \`writes\`, and in a view: the screens then offer it as a download.
- A port whose input has an \`f.file(...)\` gets a reader as its second argument: \`async send(input, files) { const file = files.read(input.file); ... }\`.

### Which component shows it

The interface makes the screens, and most apps need nothing else. Write in \`interface.vard-ui.ts\`:

| To show or do | Use |
|---|---|
| Rows, with filters, an order and a button for each row | \`ui.list\`. A filter the user must fill in first makes the list wait for it |
| One row, and the rows under it | \`ui.detail\`, with \`rows\` |
| A count or a sum | \`totals\` in a view of the service, and a column or a field of a list or a detail. The screen never adds up rows |
| Something to fill in and send | \`ui.form\`. A file, a day, a list of values and a choice get the right field by themselves |
| One press, such as "Done" or "Delete" | \`ui.action\`, with \`confirm\` for what cannot be taken back |
| The labels or categories that people change themselves | \`ui.choiceSet\` |
| Parts of a screen | \`group\`, with \`layout: "tabs"\` when one at a time is enough |
| Who is signed in, or the day today, as a value | \`me\` and \`today\` |

What the interface cannot say is a screen of your own, beside the others in \`App\`. Make it of the same components, from \`gen/ui/lib/components.tsx\`, and never of another library:

| To show or do | Use |
|---|---|
| A table with work on many rows, totals below it, or CSV | \`DataTable\` |
| Figures at a glance, or a few numbers beside each other | \`Stat\`, \`BarChart\` |
| A form in parts, or with a rule between its fields | \`FormSteps\`, \`FormLayout\` with the fields, and \`useCommand\` |
| One of a few, one of many, several | \`Select\` or \`RadioGroup\`, \`Combobox\`, \`MultiSelect\` |
| A case over time | \`Steps\`, \`Timeline\`, \`CommentList\` |
| Units or folders, or a list beside what is chosen | \`TreeView\`, \`SplitView\` |
| A question, a page above the page, a word when it is done | \`ConfirmDialog\`, \`Dialog\` or \`Drawer\`, \`useNotify\` |
| Something only some may do | \`Can\`, which asks the service. Never read a role in a screen |

Start with \`node_modules/vard-app/docs/own-screens.md\`. All the components, with an example of each, are in \`node_modules/vard-app/docs/components.md\`.

### Ports: what is outside the service

A command that calls a port holds its transaction open until the port answers. Everyone else waits, and what the port did is not undone when the command then fails. So a port that is slow, that can be down, or whose answer must be stored, is called after the commit:

1. The command that the user runs stores that it is under way, such as \`status: "sending"\`, and emits an event.
2. \`onEvent\` in \`src/main.ts\` calls the port. No transaction is open, and nobody waits. A file in its input is read first, when no command is running.
3. A command with \`clients: []\` stores the answer, and another one that it was refused. The screens show the status.

\`\`\`ts
onEvent: async (event, vard) => {
  if (event.name !== "InvoiceSending") return;
  const { invoice_id } = event.payload as Events["InvoiceSending"];
  const key = \`InvoiceSending:\${event.seq}\`;
  const invoice = await vard.system((tx) => tx.Invoice.get(invoice_id));
  if (!invoice || invoice.status !== "sending") return; // it was done the last time
  const sent = await vard.ports.Invoices.send({ key, number: invoice.number, file: invoice.document.id });
  if (sent.refused) await vard.run("invoice.refused", { invoice_id, reason: sent.refused }, { key });
  else await vard.run("invoice.sent", { invoice_id, reference: sent.reference }, { key });
},
\`\`\`

- To test it, give the same function to a test. Put it in \`src/events.ts\` as \`export const onEvent: NonNullable<ServeOptions["onEvent"]> = async (event, vard) => { ... }\`, with \`import type { ServeOptions } from "../gen/server.ts"\`, and give it to \`startServer\` and to \`createTestApp({ ports, onEvent })\`. In the test \`vard\` is the app of the test, with its ports.
- Without an \`onEvent\`, events are kept, and all are sent when there is one. So leave it out until somebody is to get them: an event it does nothing with is done.
- When the service gets its first port, \`gen\` writes \`src/ports.ts\`, and \`src/main.ts\` must be given it: \`import { ports } from "./ports.ts";\`, and \`ports,\` in \`startServer({ ... })\`. \`gen\` says so until it is done.
- An event is given at least once. When \`onEvent\` throws, or does not end within 30 seconds, it is given again after a second, and then after longer and longer, up to five minutes. When the server stopped before it was done, it is given again when one starts. So give the service outside a key that is the same each time, such as the one above, and let it say that it has done that already.
- Throw only for what may go well later, such as a service that is down: the events after this one wait for it. An answer that will never be yes is stored, as \`invoice.refused\` does. Let the port give it as a part of its output.
- Give each call a time limit in \`src/ports.ts\`: \`fetch(url, { signal: AbortSignal.timeout(10_000) })\`.
- A port that is quick, and whose answer the user must have now, can be called in the handler: declare it in \`uses_ports\`. Do every check first, call it last, and after it only store the answer. When it throws, the user is told \`InternalError\`: catch it, and \`return ctx.fail(...)\` with an error the command declares.

### Work at a time

What no user starts, such as a reminder each morning or a booking that expires, is a command of its own with \`clients: []\`. No request can run it, and \`gen\` says \`EMPTY_CLIENTS\` of it, which is what you want here. Its \`access\` is never asked, so write \`allow.authenticated()\`, and it has no \`ctx.actor.id\`. The application runs it, from \`startServer\` in \`src/main.ts\`:

\`\`\`ts
background: (vard) =>
  vard.schedule([
    { command: "booking.expire", everyMinutes: 15 },
    { command: "reminder.send", at: "06:00", timeZone: "Europe/Oslo" },
  ]).stop,
\`\`\`

- Each time is done once, also with two servers on one database. What was missed while no server ran is done once when one starts. A server that stops lets the job that runs be finished, and begins no other. A new job starts at its next time.
- The command finds what is due itself, from \`ctx.now\`: \`ctx.tx.Booking.find({ status: "held", held_until: { lt: ctx.now } })\`. Never count on that it ran at the exact minute.
- When it fails nothing is stored, \`scheduled_run_failed\` is logged, and it is tried again after a minute, and then after longer and longer, and always at its next time.
- A test sets the clock with \`createTestApp({ now })\`, and runs the command with \`await t.app.run("booking.expire", {})\`, which gives its output. \`vard.run\` does the same in the application.
- A command that people run too is refused. Share the code between the two in \`src/lib/\`.

### The server

\`src/main.ts\` gives \`startServer\` in \`gen/server.ts\` what is yours. The server has the request log, the limits, the safe headers, a stop that finishes what runs, and a backup every day.

- Never write your own server, and never add a header or a limit in front of it that is there already.
- What the app needs from outside goes in \`src/config.ts\`, and is used as \`config.NAME\`. Never read \`process.env\`, and never write a key in the code or in a test. A \`secret\` with fewer than 16 characters stops the server in production.
- \`log("info", "mail_sent", { count: 3 })\` from \`gen/server.ts\` writes in the log. Never write there, or in the text of an error, what a person has written, a name or an email: an id of a row is enough. \`console.log\` has no id of the request, and is for trying things.
- An address that is not a user of the app, such as a payment service that calls back, goes in \`routes\` in \`src/main.ts\`. Nothing there knows who is calling: check a signature first, and ask a person before you add one.

## Signing in, and calling the service

- Signing in is made for you, in \`gen/\`: accounts with a password, sessions, invitations, limits on attempts and the screens for it. Never write your own. \`src/auth.ts\` says the few things that are yours: \`defineSignIn({ client, managers })\`. How it works, and how to add an identity provider or API keys: \`node_modules/vard-app/docs/signing-in.md\`.
- The role of a user is \`User.role\` in the database, read on every request. It is never in the request, and never anywhere else. Only a command that the highest role alone may run writes it, and not on the caller. \`gen\` warns about a command that more roles may run.
- A \`User\` and an account are two things: a command makes the \`User\`, and a manager then invites them in Accounts, at the top of the page. The manager gets a link to send. Nobody but the user ever knows the password: never put one in a field, a seed, a test of real data or the environment.
- \`npm run dev\` also turns on the sign-in for development: choose a user at the top of the page, or "the one who signs in" for the real sign-in. \`src/main.ts\` makes one user for each role to try with. A request without the screens sends \`Vard-Dev-Actor: {"id":"<a User id>"}\`. It works only on this machine.
- The service answers under \`/api\`: \`POST /api/views/<name>\` and \`POST /api/commands/<name>\`, with JSON. Every address, what is sent and what comes back is in \`node_modules/vard-format/spec/4-http.md\`.

## Easy to guess wrong

| Guess | What is true |
|---|---|
| A command answers with its output | It answers \`{ data, invalidates }\`: the output is in \`.data\` |
| A view answers with a list | It answers \`{ items, page_info }\`, and \`page_info.total\` only with \`count: true\` in the request |
| \`ctx.fail(...)\` ends the handler for TypeScript | Write \`return ctx.fail(...)\` |
| System fields can be read | \`version\`, \`created_at\` and the others must be in \`open\` of the entity, and in \`fields\` of the view |
| A caller who may not see a row is told \`Forbidden\` | To them the row is not there: \`NotFound\`. \`Forbidden\` is for one who sees the row, and may not run the command |
| Access is checked first | Validation is: wrong input is \`ValidationError\`, also from one who may not run the command |
| A command is open to every client | Only to the clients that are \`default_exposed\`, unless it lists \`clients\` |
| A field the caller may not read comes as \`null\` | It is missing from the row: \`undefined\`, and its type is optional. \`null\` is a value that is empty. So test with \`assert.equal("salary" in row, false)\` |
| The \`where\` of a view reads every row, as \`visibility\` does | It reads only what the caller may see. A condition on a field hidden from them is never true, and the list is empty without a word: a list for managers over \`person.manager_id\` needs \`manager_id\` to be readable for the manager |
| \`exists\` over a relation means "when I may see that row" | In \`visibility\` and \`access\` it reads stored rows, without rules. Write the rule of the other row again |
| \`forbid\` can say why | It answers \`Forbidden\` with one fixed text. When the user should know the reason, such as an invoice that is issued, declare an error with a condition on the command: \`errors: { InvoiceIssued: { status: 409, when: e.eq("target.status", "issued") } }\`. The service stops with it by itself, before the handler, and a screen can be told beforehand. What a condition cannot say is checked in the handler: \`return ctx.fail("InvoiceIssued", "The text the user reads.")\` |
| An error with a \`when\` stops only when the condition is true | It also stops when it is unknown, as when it compares an empty field or an input that was left out. Write \`e.and(e.notNull("input.ends_on"), e.lt("input.ends_on", "input.starts_on"))\`, or the command stops for everyone who leaves it out. \`gen\` warns with \`NULLABLE_IN_FORBID\` |
| The errors are tried in the order they are written | When several conditions hold, the code that is first in the alphabet is the answer. Make them exclude each other when it matters: a trip that is started already is the trip that keeps its vehicle busy, so \`VehicleBusy\` must ask for another trip, \`e.neq(trip.id, "target.id")\`, or \`WrongStatus\` is never said |
| An error with a \`when\` can say what was wrong | The text is the same for all of them: "This is not possible as things are now." The screen gives words for the code, or the handler stops with the error |
| A condition cannot ask for today | It can when the service has a \`time_zone\`: \`"request.today"\`, and \`e.today(14)\` for the day 14 days later. A handler has \`ctx.today\`. A status that changes with the day is set by a command that runs at a time |
| \`sort_by: [{ field: "name" }]\` sorts a view | A request must say \`dir\` too: \`"asc"\` or \`"desc"\`. In \`find\` of a handler it may be left out |
| An enum is sorted as a text | It comes in the order its values are written, in views and in \`find\`. Write them from the lowest to the highest |
| A view can be sorted by a field of a related row | Only by fields of its own entity. Keep a copy of the name on the row, and write it in every command that changes it |
| A stored list can be \`null\` | It is never \`null\`, and one that is left out is \`[]\`. A list of ids cannot refer to rows: make an entity with a row for each. A handler finds rows by a value in it with \`find({ tags: { has: "urgent" } })\` |
| A view cannot add up | It can count and sum, with \`totals\`: of everything with \`fields: []\`, or of the rows with the same values in \`fields\`. It adds only what the caller may see, and leaves a sum out when one of the rows hides its value. There is no sum of a product, such as price times number: store that on the row |
| A total is the same for everyone | It is of the rows the caller may see. A driver who sees only their own trips gets their own kilometers, and nothing says that it is not all. When that would mislead, make a view of its own for those who see everything, and leave it to them: \`where: e.eq("actor.role", "manager")\` |
| Every group is there, also one with no rows | A group is there when it has a row. A screen that shows each status with a zero must say so itself. An \`include\` with \`fields: []\` is always there, with \`0\` |
| A view can take one total from another, such as given minus used | It cannot, and it cannot give the largest or the earliest either. Store rows that say how much each one changes, with a minus for what is used: their sum is what is left. The next date is still a field that the commands write |
| A list can be sorted by the total of an \`include\` | Only by fields of its own entity, or by the totals of the view itself. For the largest customers, make the view from the orders, grouped by \`customer_id\`, with the customer as an \`include\` and the total in \`sort_by\` |
| Rows can be grouped by month | Only by fields that are open. Store the first day of the month on the row, as a date, or refer to a row for the period |
| A total can have the name of the field it sums | \`NAME_COLLISION\`. Call it \`amount_sum\` |
| A total can have a \`where\`, such as the open ones of all | The \`include\` has it. For two counts of the same rows, give the entity two relations with the same foreign key, and make an \`include\` of each: \`open_jobs: hasMany("Job", "vehicle_id")\` and \`jobs: hasMany("Job", "vehicle_id")\` |
| An option of a choice set can have properties | It has a label, a color and an order. When it must carry more, such as whether an absence counts, make it an entity. Those the service cannot do without are written in its \`options\`, and a handler finds one with \`ctx.options.<set>.byKey("road")\`. \`vard.system\` does not reach options: a person with a role in \`managed_by_roles\` makes them through \`/api/options\`, and \`t.option\` in a test |
| The service can refuse two rows that overlap | No rule looks at other rows, except \`unique\`. Ask with \`ctx.tx.<Entity>.count\` and a range, in one function in \`src/lib/\` that every command calls that could make an overlap. Commands run one at a time, so nothing comes between |
| \`.pattern("[A-Z]{3}")\` finds it anywhere in the text | It must match the whole text. A form says so when it does not fit, with an example when one can be made from the pattern. Say how it is written in the interface, where the user reads it beforehand: \`help: "Such as BLT-0042."\` on the field of the form. \`.describe(...)\` on the input is only for the one who calls the service |
| \`f.decimal(2).default("0")\` | A default has all its decimals: \`"0.00"\`. \`min\` and \`max\` need not |
| \`update(id, { field: undefined })\` empties the field | \`undefined\` leaves it as it is. \`null\` empties it |
| \`find\` gives the first page | It gives every row that matches, unless it gets a \`limit\` |
| \`.unique()\` on an email sees \`Ada@example.com\` and \`ada@example.com\` as the same | It compares every letter as it is written, and stores both. Store one form: \`email: ctx.input.email.toLowerCase()\` in every handler that writes it. Only the name people sign in with is made the same by itself |
| A reference in an input is checked before the handler runs | Only the row of \`target\` is. Whether another id is that of a row is found when it is stored, and the answer is then \`ReferenceViolation\`. To say it in your own words, or to use the row, \`get\` it first and \`return ctx.fail(...)\` with an error the command declares |
| A \`json\` input has the shape you think of | It is any JSON. Check it in the handler, and take out each value by its name. A wrong value for a field is refused when it is stored, but a key that the entity does not have is a mistake in the handler: \`InternalError\` |
| A decimal is a number | It is a string, such as \`"12.50"\`. Never use \`+\` or \`Number()\` on money: \`decimal\` in \`gen/runtime/decimal.ts\` adds, multiplies, divides and compares. \`percent\` is for VAT, \`part\` for 17 of 31 days and \`split\` for parts that must add up, each rounded once and the way you say: \`decimal.percent(net, "25", 2, "half_up")\` |
| \`ctx.now.slice(0, 10)\` is today | It is the day in UTC, which is yesterday for an hour or two after midnight in Norway. Give the service a \`time_zone\`, and use \`ctx.today\`, and \`ctx.dayOf(row.ends_at)\` for the day of another moment. \`dates\` in \`gen/runtime/dates.ts\` has \`addDays\`, \`addMonths\`, \`daysBetween\` and the moment a day begins. Do not write the name of the zone a second time |
| A test with a role the service does not have shows that a rule refuses | It is answered \`Unauthorized\`, and shows nothing. Use a role the service has |
| An enum can have any name | \`gen/types.ts\` has types of its own, such as \`Role\`, \`Actor\`, \`Commands\` and \`<Entity>Row\`. \`gen\` refuses a name that is taken, writes nothing, and says what to change |

The error codes there are, with what each means, are the type \`ErrorCode\` in \`gen/types.ts\`.

## Before others use the app

\`gen\` says nothing of what the first version lets people do, so that you can build in peace. Then, once:

1. \`npm run approve\` shows who may see and do what. Give it to a person, and wait. When they say yes: \`npx vard-app approve --by "<name of the person>"\`.
2. \`npm run build\`, and \`npm run release\`: this service is now the one in use. Commit, with \`vard-review.json\` and \`migrations/\`.
3. \`npm run production\`, until nothing in it says \`FAIL\`. Then give a person the list at its end, and wait for the answer.

Where it runs, \`NODE_ENV=production\` is set, and \`DATABASE\`, \`PUBLIC_URL\` and \`BACKUP_DIR\` too. The server says at the start what is missing or wrong. How it is put there, with a proxy in front, and what to do when something goes wrong: \`node_modules/vard-app/docs/production.md\`.

## When the app is in use

From the day someone has rows to keep, the database must follow the service. The server makes the changes that cannot lose anything by itself, after a backup, and refuses to start when something must be decided. For each change:

1. Change \`service.vard.ts\`, and \`npm run gen\`. It says two things, each time until they are settled: \`review\`, someone may see or do more than a person has approved, and \`data\`, what must be decided about the stored rows.
2. For \`data\`: \`npm run migration <name>\`. Answer each \`todo\` in \`migrations/\`, with what a person has decided, and finish the test of it in \`test/\`. Write rows, never tables.
3. \`npm run check\`, and then \`npm run db:try\` with \`DATABASE\` set to the database in use, or to a copy of it.
4. \`npm run approve\`, and a person, as the first time. It is the same list for \`review\` and \`data\`.
5. \`npm run build\`, \`npm run release\`, and commit. A migration that is released is never changed: write a new one. Then \`npm run production\`.
6. Where it runs: stop the server, \`node gen/migrate.ts\`, start the new one.

Everything about it, with what to do when the server does not start: \`node_modules/vard-app/docs/changing-a-service.md\`.

## Rules

- Never edit \`gen/\`, \`vard.json\`, \`service.ts\`, \`vard-ui.json\` or \`vard-review.json\` by hand. Never remove the last one: then nothing counts as approved any more.
- Who may see and do what is said in the service, and nowhere else. A screen that hides something protects nothing.
- A screen shows only what a view returns, and runs only a command the service has. When a screen lacks something, add it to the service.
- A person approves who may see and do what: the first version before anyone else uses the app, and then each change that \`npm run gen\` reports. Never run \`npx vard-app approve --by\` without a yes from the person it names.
- Ask a person before a migration that has a \`drop\`, since the values are gone for good, and before anything is run on a database that people use. Never make up what an old row gets: ask.
- Never change the tables of a database by hand, never copy a database file into place, and never remove a backup. Ask a person before you put a backup back: what was stored since is then gone from the app.
- Ask a person before anyone but you can reach the server, after \`npm run production\` has found nothing, and never with \`npm run dev\`: it lets a request say itself who it is from.
- Ask a person before you add a role to \`managers\` in \`src/auth.ts\`, before you turn \`role\` there into something else, and before \`npm run user\` on a database that people use. A manager can become any user.
- When a library is in the way, report it as an issue in its repository, and do not work around it. See "Reporting what was in the way" in \`node_modules/vard-ui-spec/docs/guide.md\`.
`;
