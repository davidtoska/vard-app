// The guide that an app starts with: AGENTS.md, for the person or the AI that writes the app.

export const appGuide = (name: string) => `# ${name}

An application made with [vard-app](https://github.com/davidtoska/vard-app): a Node.js server on SQLite, and screens in React. You write in four places, and a command makes everything else.

The app starts as a small one that runs: notes that belong to the one who wrote them, users with a role, and a real sign-in. Change it into yours, a part at a time, and keep \`npm run check\` green on the way.

## The commands

Every command is a script in \`package.json\`.

| Command | What it does |
|---|---|
| \`npm run gen\` | Checks the service and the screens, and writes everything generated. Run it after a change in \`service.vard.ts\` or \`interface.vard-ui.ts\` |
| \`npm run check\` | Fails when a generated file is not up to date, and runs the types and the tests. Run it before you say that something is done |
| \`npm test\` | Only the tests. \`npm run test:watch\` runs them again when a file changes |
| \`npm run typecheck\` | Only the types. It names every place that does not fit, when \`gen\` says too little |
| \`npm run dev\` | The app for development: the server on port 3000 and the screens on http://localhost:5173. At the top of the page you choose who to be, without a password |
| \`npm run dev:api\`, \`npm run dev:web\` | The two halves of \`dev\`, each alone |
| \`npm run build\` | Builds the screens to \`dist/web\`, where the server serves them |
| \`npm start\` | The server as it runs for real: people sign in with a password |
| \`npm run user\` | Who can sign in: \`npm run user add ada@example.com role=admin name=Ada\` makes the first administrator, and prints a link where Ada chooses a password. Also \`invite\`, \`link\` for a forgotten password, \`close\`, \`sign-out\` and \`list\` |
| \`npm run db:reset\` | Removes the database for development, \`data/\`. It is made again, empty, when the server starts |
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
src/handlers/<group>/      4  what each command does: note.create is in src/handlers/note/create.ts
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
data/, dist/                                   the database for development, and the built screens
Dockerfile, .github/workflows/ci.yml           how the app is run for real, and checked at each change
\`\`\`

The numbers are the steps you write, in the order you write them. \`npm run gen\` does the steps between. A file outside \`gen/\` that vard-app wrote is written once, and is yours from then on: the start files, and a draft of each new handler with a first test.

## The order

1. **The service**, \`service.vard.ts\`. Then \`npm run gen\`.
2. **The handlers and their tests**, \`src/handlers/\` and \`test/\`. Then \`npm run check\`.
3. **The screens**, \`interface.vard-ui.ts\`, written with the names in \`service.ts\`. Then \`npm run gen\`.
4. **The look**, \`web/styles.css\`. Then \`npm run check\`, and \`npm run dev\` to look at it.

A change starts in the earliest place that owns it: a field, a view, a command or an access rule in 1, what a command does in 2, what a screen shows in 3, colours and sizes in 4. Everything after it follows from there.

## Changing the small app into yours

- Write your entities, views and commands in \`service.vard.ts\`, and \`npm run gen\`. Each new command gets a draft of its handler and a first test, marked \`todo\`.
- Keep the \`User\` with its \`role\`, and \`user.create\` and \`user.setRole\`: signing in needs to know the role. A new role goes in \`UserRole\` and in \`roles\`.
- Remove what you do not keep of the notes: from the service, then the files in \`src/handlers/note/\` and \`test/note.test.ts\`, then the screen. \`npm run gen\` names a handler or a test whose command is gone.
- \`npm run db:reset\` when the database for development no longer fits the service. \`gen\` and the server say when.

## When the app is in use

From the day someone has rows to keep, the database must follow the service. The server makes the changes that cannot lose anything by itself, after a backup, and refuses to start when something must be decided. Before the first real use: \`npm run release\`, and commit \`migrations/\`. Then for each change:

1. Change \`service.vard.ts\`, and \`npm run gen\`. It names what must be decided about the stored rows, if anything.
2. When it does: \`npm run migration <name>\`. Answer each \`todo\` in \`migrations/\`, with what a person has decided, and finish the test of it in \`test/\`. Write rows, never tables.
3. \`npm run check\`, and then \`npm run db:try\` with \`DATABASE\` set to the database in use, or to a copy of it.
4. \`npm run release\`, and commit. A migration that is released is never changed: write a new one.
5. Where it runs: stop the server, \`node gen/migrate.ts\`, start the new one.

Everything about it, with what to do when the server does not start: \`node_modules/vard-app/docs/changing-a-service.md\`.

## Before others use the app

\`npm run build\`, \`npm run release\`, and \`npm run production\` until nothing in it says \`FAIL\`. Then give a person the list at its end, and wait for the answer. How the app is put where it runs, which variables it needs, and what to do when something goes wrong there, is in \`node_modules/vard-app/docs/production.md\`.

- The server has the request log, the limits, the safe headers, a stop that finishes what runs, and a backup every day. It is in \`gen/server.ts\`. Never write your own server, and never add a header or a limit in front of it that is there already.
- What the app needs from outside goes in \`src/config.ts\`, and is used as \`config.NAME\`. Never read \`process.env\`, and never write a key in the code or in a test.
- \`log("info", "mail_sent", { count: 3 })\` from \`gen/server.ts\` writes in the log. Never write there, or in the text of an error, what a person has written, a name or an email: an id of a row is enough. \`console.log\` has no id of the request, and is for trying things.
- An address that is not a user of the app, such as a payment service that calls back, goes in \`routes\` in \`src/main.ts\`. Nothing there knows who is calling: check a signature first, and ask a person before you add one.
- Every call in a handler that gives a promise has \`await\` before it. What goes on after the command has ended is stopped with an error. A command may take 30 seconds.

## How to write

- The service: \`node_modules/vard-spec/docs/guide.md\`.
- A handler: the type of each is in \`gen/types.ts\`, and says what the command may read and write. \`ctx.fail("Code", "text")\` ends it with an error the service has declared for it.
- A test: \`test/note.test.ts\` shows the way, and \`gen/testing.ts\` has the rest: \`createTestApp\`, \`seed\`, \`as\`, \`ok\` and \`failed\`. \`as\` says who is calling. A test of signing in gives \`createTestApp({ authenticate })\`, and uses \`account\` and \`visitor\`: see \`test/sign-in.test.ts\`. Test each command, and for each rule of access both one who may and one who may not.
- The screens: \`node_modules/vard-ui-spec/docs/guide.md\`.
- The look: the values at the top of \`gen/ui/lib/ui.css\`, which \`web/styles.css\` gives other values.
- A migration: \`node_modules/vard-app/docs/changing-a-service.md\`.

When the editor or \`npm run gen\` says no, change what you wrote, and never what was generated.

In a handler, \`ctx.tx.<Entity>\` has \`get\`, \`find\`, \`count\` and \`sum\`, and \`create\`, \`update\` and \`delete\` for what the command says it writes. A port is called inside the transaction of its command: what it did outside is not undone when the command then fails, so call it last. A file in an input is the id that the upload answered with.

## Signing in, and calling the service

- Signing in is made for you, in \`gen/\`: accounts with a password, sessions, invitations, limits on attempts and the screens for it. Never write your own. \`src/auth.ts\` says the few things that are yours: \`defineSignIn({ client, managers })\`. How it works, and how to add an identity provider or API keys: \`node_modules/vard-app/docs/signing-in.md\`.
- The role of a user is \`User.role\` in the database, read on every request. It is never in the request, and never anywhere else. Only a command that the highest role alone may run writes it, and not on the caller. \`gen\` warns about a command that more roles may run.
- A \`User\` and an account are two things: a command makes the \`User\`, and a manager then invites them in Accounts, at the top of the page. The manager gets a link to send. Nobody but the user ever knows the password: never put one in a field, a seed, a test of real data or the environment.
- \`npm run dev\` also turns on the sign-in for development: choose a user at the top of the page, or "the one who signs in" for the real sign-in. \`src/main.ts\` makes one user for each role to try with. A request without the screens sends \`Vard-Dev-Actor: {"id":"<a User id>"}\`. It works only on this machine.
- Where others use the app, \`PUBLIC_URL\` is the address they use, and begins with \`https://\`. \`NODE_ENV=production\` is set there too, and \`TRUST_PROXY\` when a proxy is in front: without it, attempts to sign in are not counted for each address.
- The service answers under \`/api\`: \`POST /api/views/<name>\` and \`POST /api/commands/<name>\`, with JSON. Every address, what is sent and what comes back is in \`node_modules/vard-format/spec/4-http.md\`.
- The server reads \`PORT\`, \`HOST\`, \`DATABASE\`, \`PUBLIC_URL\`, \`BACKUP_DIR\`, \`BACKUP_KEEP\` and \`TRUST_PROXY\`, and says at the start what is wrong with them.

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
| \`exists\` over a relation means "when I may see that row" | It reads stored rows, without rules. Write the rule of the other row again |
| \`update(id, { field: undefined })\` empties the field | \`undefined\` leaves it as it is. \`null\` empties it |
| \`find\` gives the first page | It gives every row that matches, unless it gets a \`limit\` |
| A decimal is a number | It is a string, such as \`"12.50"\`. Never use \`+\` or \`Number()\` on money: \`decimal\` in \`gen/runtime/decimal.ts\` adds, multiplies and compares |
| A test with a role the service does not have shows that a rule refuses | It is answered \`Unauthorized\`, and shows nothing. Use a role the service has |

The error codes there are, with what each means, are the type \`ErrorCode\` in \`gen/types.ts\`.

## Rules

- Never edit \`gen/\`, \`vard.json\`, \`service.ts\` or \`vard-ui.json\` by hand.
- Who may see and do what is said in the service, and nowhere else. A screen that hides something protects nothing.
- A screen shows only what a view returns, and runs only a command the service has. When a screen lacks something, add it to the service.
- Ask a person before a change to the service that \`npm run gen\` reports as \`review\`: someone may then see or do more than before.
- Ask a person before a migration that has a \`drop\`, since the values are gone for good, and before anything is run on a database that people use. Never make up what an old row gets: ask.
- Never change the tables of a database by hand, never copy a database file into place, and never remove a backup. Ask a person before you put a backup back: what was stored since is then gone from the app.
- Ask a person before anyone but you can reach the server, after \`npm run production\` has found nothing, and never with \`npm run dev\`: it lets a request say itself who it is from.
- Ask a person before you add a role to \`managers\` in \`src/auth.ts\`, before you turn \`role\` there into something else, and before \`npm run user\` on a database that people use. A manager can become any user.
- When a library is in the way, report it as an issue in its repository, and do not work around it. See "Reporting what was in the way" in \`node_modules/vard-ui-spec/docs/guide.md\`.
`;
