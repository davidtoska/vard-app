# Running an app for real

How an app made with vard-app is put where others use it, and kept there. Almost all of it is in the app already: the server in `gen/server.ts`, the commands in `gen/ops.ts`, the `Dockerfile` and the CI. This says what you must decide, and what to do on the day something goes wrong.

## The short way

```
npm run approve          # who may see and do what. A person reads it, and approves it
npm run build
npm run release          # what the service stores is now what is in use. Commit migrations/
npm run production       # is the app ready? It names everything that is not
```

Where the app runs, with the variables below set:

```
node gen/ops.ts create   # the database, the first time and never again
npm start
npm run user add you@example.com role=admin "name=Your name"
```

`npm run production` looks at the code, at who has approved the service and at what is released, and then starts the app in production mode on an empty database in a temporary folder. It sees that the app starts without what is only there for development, refuses whoever is not signed in, can be backed up and put back, and stops in order. No variable of yours reaches the app that is started, so no real key is used. At the end it has a short list for a person. With `npx vard-app production --url https://app.example.com` it also looks at the server that runs there, and changes nothing in it.

## What the server reads

| Variable | In production | Otherwise |
|---|---|---|
| `NODE_ENV` | `production` | left out |
| `DATABASE` | must be set: the full path of the file | `data/<service id>.db` |
| `PUBLIC_URL` | must be set: the address people use, with `https://` and nothing after it | `http://localhost:<PORT>` |
| `BACKUP_DIR` | must be set: a folder on **another disk** than the database, or `off` when something else takes backups | none are made |
| `BACKUP_KEEP` | how many backups are left in `BACKUP_DIR`, and in no other folder. Default 14 | 14 |
| `PORT` | 3000 | 3000 |
| `HOST` | `0.0.0.0` | `127.0.0.1`, and nothing that others can reach |
| `TRUST_PROXY` | how many proxies of your own are in front: see below. Default 0 | 0 |

The app's own variables are declared in `src/config.ts`:

```ts
export const config = defineConfig({
  MAIL_KEY: { kind: "secret", about: "the key of the mail service" },
  MAIL_FROM: { kind: "text", about: "who mail is from", default: "no-reply@example.com" },
});
```

- Use it as `config.MAIL_KEY`, and never read `process.env` for it. The type follows from `kind`: `text`, `secret`, `url`, `int` or `bool`.
- `MAIL_KEY_FILE` can name a file that holds the value, as with the secrets of Docker.
- A `secret` is never in a message, and is taken out of the log wherever it is written as it is, also when one secret is a part of another, and when it has several lines and is inside an object that was thrown.
- **A `secret` must have 16 characters or more in production**, or the server does not start. Elsewhere a shorter one is taken, so a value to try with can be anything. `npm run production` names the secrets, and looks at those that are set where it runs. When somebody else gives you a shorter key, ask them for a longer one.
- A test needs none of them: a value is read when it is used.

**The server does not start when something is wrong**, and says everything that is, at once. The exit code is then 78, and starting it again does not help. `node src/main.ts --check` looks at the same things and at the database, and writes nothing.

**Only a server with `NODE_ENV=production` answers other machines.** The others refuse a request that was made for another name than `localhost`, or that came through a proxy from somewhere else.

### Behind a proxy

Something in front of the server must handle https. With [Caddy](https://caddyserver.com), which renews the certificate by itself, this is all:

```
app.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

Set `TRUST_PROXY=1`. The server then knows who is calling from the last address in `X-Forwarded-For`, which the proxy wrote. It is used to count attempts to sign in. With two proxies in a row, set 2.

- **Nothing may reach the server around the proxy**, or a caller can write any address there. Set `HOST=127.0.0.1` when the proxy is on the same machine, and let Docker publish the port only there.
- Left at 0 behind a proxy, everybody has the same address, and 100 wrong passwords from anyone stop everybody from signing in for 15 minutes. The log says `proxy_not_counted`.
- nginx sends the header only when it is told: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. Its limit for a body is 1 MB: raise `client_max_body_size` when the app takes files.

## With Docker

```
docker build --tag app .

# The folder for backups is on another disk, and is the server's to write in.
sudo install -d -o 1000 -g 1000 /mnt/backup/app

cat > app.env <<END
PUBLIC_URL=https://app.example.com
BACKUP_DIR=/backups
TRUST_PROXY=1
END

run="--env-file app.env -v app-data:/data -v /mnt/backup/app:/backups"
docker run --rm $run app node gen/ops.ts create
docker run -d --name app --restart unless-stopped --stop-timeout 30 \
  -p 127.0.0.1:3000:3000 $run app
docker exec app node gen/user.ts add you@example.com role=admin "name=Your name"
```

- The database is `/data/app.db`. **Without the volume for `/data` it is gone with the container.** The server refuses to start where there is no database, so a volume that is missing is found at once.
- The image has no folder for backups, and the server does not start until you choose one.
- `--stop-timeout 30` lets the requests that run be finished. Docker waits only 10 seconds otherwise.
- Docker says that a container is `unhealthy`, and does nothing about it. Something must watch it: see "Watching it".
- The secrets do not belong in the image, and `.dockerignore` keeps `.env` out of it.

## On a machine without Docker

Node.js 22.18 or newer, and the app built somewhere with `npm ci && npm run build && npm prune --omit=dev`. Copy `package.json`, `node_modules`, `gen`, `migrations`, `src` and `dist`. As a service of systemd:

```
[Service]
User=app
WorkingDirectory=/srv/app
EnvironmentFile=/etc/app.env
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning src/main.ts
Restart=on-failure
# The configuration is wrong: starting again does not help.
RestartPreventExitStatus=78
TimeoutStopSec=30
# It can write where the database and the backups are, and nowhere else.
ProtectSystem=strict
ReadWritePaths=/var/lib/app /mnt/backup/app
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

Let nobody but `app` read `/etc/app.env` and the folder of the database.

## A new version

What a change does to the rows is in [changing-a-service.md](changing-a-service.md). With the variables of the server set:

1. `npm run production`, where the new version is built.
2. While the old one runs, from the new one: `node src/main.ts --check`, and `node gen/migrate.ts --status`. They write nothing, and say whether something waits.
3. `node gen/ops.ts backup`.
4. Stop the old server. One server uses a database at a time.
5. `node gen/migrate.ts`, when step 2 said so.
6. Start the new one, and see that `/health/ready` answers 200.

**Going back** to the version before works as long as the database was not changed. When it was, the old version refuses to start: put the backup of step 3 back, and what was stored since is gone from the app.

## Backups

```
node gen/ops.ts backup                       # npm run backup
node gen/ops.ts restore <backup> --try       # can it be put back? Nothing is changed
node gen/ops.ts restore <backup>             # says what would happen
node gen/ops.ts restore <backup> --confirm <service id>
```

The server makes one every day in `BACKUP_DIR` while it runs, and the log says `backup_made` or `backup_failed`. Everything is in the one file, also the files that users have uploaded. Each backup is read again from end to end before it gets its name, and has a checksum beside it. 14 are kept; an older one is removed only after a new one is made. `BACKUP_KEEP=30` keeps more: the server and the command both read it. `backup --keep 30` is for that one run only, and the next backup of the day removes what is above `BACKUP_KEEP` in the same folder. A backup with a time that has not come, made while a clock was wrong, is neither counted nor removed until that day: the command and `backup_made` in the log name one, and you can remove it yourself. In another folder, given with `backup --to <folder>`, nothing is removed unless `--keep` is given too: see to it yourself that the disk does not get full.

**Write the options after `node gen/ops.ts`, and not after `npm run`.** npm keeps `--try`, `--confirm`, `--keep` and `--to` for itself. The command sees it, does nothing, and says how to write it. The same holds for `node gen/migrate.ts`.

**You must do the rest:**

- Copy the folder to another place, such as another machine or a storage service. A backup on the disk that broke is no backup.
- A backup has everyone's data, and it is not encrypted. Keep it as well guarded as the database, and encrypt the copy that leaves the machine.
- Decide how long they are kept. What a user has asked to have deleted is in the old ones until they are gone.

### Putting one back

1. Stop the server. The command refuses while one runs, and no server starts until it is done.
2. `node gen/ops.ts restore <backup>`. Read what it says: how many rows are replaced, and what waits.
3. The same with `--confirm <service id>`. The database that was there is kept beside the new one, as `<file>.replaced-<time>`, and is yours to remove.
4. `node gen/migrate.ts --status`, when it said that the backup is of another version.
5. Start the server. Everybody must sign in again.

- On a new machine there is no database to replace, and nothing to confirm.
- Events that waited when the backup was made can have been sent since. They are sent again, unless you add `--skip-events`. Outside production they are not sent, so a copy on your own machine sends nobody anything. The same goes for what the app does at a time: a job whose time has passed since the backup is done once when the server starts, or not before its next time with `--skip-events`.
- An event that is emitted after this has a higher number than any before it, also those that are gone. So a service outside that knows events by their number never takes a new one for an old.
- An account that was closed after the backup was made is open in it. The command names those that are closed now.
- Stopped halfway, by a lost connection or the power: run the same command again. It finishes what was begun.

**Practise it**, before you need it and a few times a year: take the copy from the other place, put it back on another machine, start the app there, and look at it. `--try` is the daily version of that.

## Watching it

| Address | What it says |
|---|---|
| `/health/live` | The server answers. When it does not, start it again |
| `/health/ready` | It can be used: 503 while it starts or stops, when the database does not answer, when the file was moved or changed under it, and when another process has kept it from storing anything for 5 seconds |
| `/health` | The same, with the name of the service |

Let something outside the machine ask `/health/ready` every minute, and tell a person when it fails. And let something tell a person about a line in the log with the level `error`: a question about health cannot see everything. `ready` does not see

- a table that somebody removed or changed by hand. It looks at what vard-app has recorded about the tables, and does not read them;
- a disk that is full, a port that is down, or a mistake in one handler. The requests that meet it fail, and the others do not;
- a lock that nobody has met yet. It is found by the first command that must wait for it, or the first job.

### The log

One JSON object on each line, on standard output:

```json
{"time":"2027-01-02T03:04:05.006Z","level":"info","event":"request","request":"0198c…","method":"POST","route":"command note.create","status":403,"code":"Forbidden","client":"web","role":"member","ms":4}
```

**From a user to the error:** every answer has `X-Request-Id`, and an error in the browser has it as `requestId` of `ApiError`. Every line about that request has it as `request`, and the one with `internal_error` has the whole error with where it came from. The user was only told that something went wrong.

- A request is logged by what it was, and never by what was in it: no body, no address with an id or a search in it, no name of a file, no user and no IP address. The exceptions are signing in, where the lines have `user_id` and `address`, and `overloaded`, which has the `address` that holds on to the places: they are how an attack is found. Decide how long the log is kept.
- Write your own lines with `log("info", "mail_sent", { count: 3 })` from `gen/server.ts`. Never with a name, an email or a text that somebody wrote.
- **An error from your own code can have what people wrote in it.** `JSON.parse` does, by itself. Catch such an error, and throw another that says what failed and not on what.

| Event | What it means | What to do |
|---|---|---|
| `internal_error` | The app has a mistake, or something it needs failed | Read the error |
| `uncaught` | An error that nothing caught, often an `await` that is missing | Correct the handler it names |
| `command_timeout` | A command took more than 30 seconds, and was undone | Look at the port it waited for |
| `event_delivery_failed` | `onEvent` threw, or did not end in 30 seconds. It is tried again after a second, and then after longer and longer, up to five minutes, and those after it wait. After five calls that never ended, no more are made until one ends | Correct it: nothing more is sent before. Give what it calls a limit, such as `fetch(url, { signal: AbortSignal.timeout(10_000) })` |
| `scheduled_run_failed` | A job failed, and nothing of it is stored. It is tried again after a minute, and then after longer and longer, up to an hour, and always at its next time | Read the error |
| `database_migrated` | The tables were changed when the server started, after a backup when a row could be touched | Nothing. It says what was done |
| `backup_failed` | There is no backup from today | At once. It is tried again each hour |
| `not_ready`, `database_changed` | The server cannot be used, and `reason` says why: the database is not the one it opened, or another process does not let go of it | Start the server again, or stop the other process |
| `events_kept` | The service emits events, and `src/main.ts` has no `onEvent`. They are kept, and none is lost | Nothing, until somebody is to get them. Then write `onEvent`: it is given all of them |
| `key_as_user` | `otherwise` in `src/auth.ts` let a key in through a client that people sign in through, so the rules take it for a person. Said once | Return the client that the key is for: see "API keys" in [signing-in.md](signing-in.md) |
| `overloaded` | More than 200 requests at once | Look for what is slow, or who sends them. With an `address`, that one has sent many half requests, or reads no answers: shut it out in the proxy |
| `proxy_not_counted`, `unknown_address` | It is not known who is calling | Set `TRUST_PROXY`. When it is set: each proxy must add to `X-Forwarded-For`, and nothing may reach the server around them. A question to one of the three addresses of `/health` is not counted |
| `stop_forced` | Something did not end before the server had to stop: a request, `onEvent`, a job or `background`. It says which | Look at what it waited for |

## What the server stands for

| Limit | | When it is passed |
|---|---|---|
| A body with JSON, and every body to an address of your own | 1 MiB, within 30 seconds | 413, or the connection is closed |
| A file | `max_bytes` in the service, within 5 minutes | 413, or 408 |
| The first lines of a request | 10 seconds | The connection is closed |
| Requests at once | 200 | 503, and `Retry-After` |
| Of those, from one address, that wait for the caller to send the rest or to read the answer | 10, when all 200 places are taken | The oldest gives its place to the one that comes. The log has the code `PlaceTaken` |
| An answer that the caller takes nothing of | 30 seconds. One that is read slowly goes on | The connection is closed. The log has the code `AnswerTimeout` |
| Requests on one connection | One is answered at a time, and 10 can wait | The connection is closed |
| Files that arrive at once | 10, and only from those who may send them | 503 |
| A command | 30 seconds, with the ports it waits for. `handlerTimeoutMs` in `src/main.ts` changes it | 500, and it is undone |
| `onEvent`, for one event | 30 seconds. `eventTimeout` in `src/main.ts` changes it | It is logged, and the event is sent again. One that ends later after all is not |
| A body that has not arrived when the server is told to stop, and is no file | 5 seconds more | The connection is closed, and the stop goes on |
| An answer that the caller takes nothing of when the server is told to stop | 10 seconds. One that is read slowly has the whole time of the stop | The connection is closed, and the stop goes on |
| A connection with no whole request when the server is told to stop | A moment | It is closed |
| A stop | 25 seconds for what runs: requests, the event that is being sent and the job that is being done. No other is begun | It is cut off, with exit code 1. What was not done is done when the server starts |

Every answer has headers that keep the browser from doing what the app does not need: no script, style or connection from anywhere but the app, never in a frame of another page, always https. There is no option to loosen them. A font, a picture or a script from elsewhere is copied into `web/`.

What it is not made for:

- **An attack from many machines at once.** One or a few that hold on to their requests shut nobody out. Against hundreds of them, something in front of the server must help, such as a service that takes such traffic away.
- **One server for each database.** Two would wait for each other, and send events twice. Only jobs are done once between them. A bigger machine is the way to grow, and SQLite goes far on one.
- **Never on a network drive.** SQLite cannot lock a file there, and the database is damaged.
- **Large files.** They are held in memory and stored in the database: at most 50 MB each, and not many of them.
- A handler that loops, or a very slow query, stops everything while it runs. `/health/live` then does not answer.

## Addresses of your own

For something that is not a user of the app, such as a payment service that calls back:

```ts
await startServer({
  // ...
  routes: (server, vard) => {
    server.post("/hooks/paid", async (c) => {
      const body = await c.req.text();
      if (!signedByThem(body, c.req.header("Signature"), config.PAYMENT_KEY)) return c.text("", 401);
      await vard.system((tx) => tx.Order.update(JSON.parse(body).order, { paid: true }));
      return c.text("");
    });
  },
});
```

**Nothing there knows who is calling, and `vard.system` has no rules.** Check a signature first, over the bytes as they came. Never decide from the cookie of a user: only `/api` and `/auth` are protected against requests from other sites. Ask a person before you add one. An error in it is logged in full and answered without detail, and the limits above hold.

`background` starts work that goes on beside the requests, and gives how to stop it. What the app does at a time belongs there: `background: (vard) => vard.schedule([{ command: "booking.expire", everyMinutes: 15 }]).stop`. `setUp` runs at each start, before the first request.

## An app from before

The whole way to a new version, in order, is in [moving an app to a new version](upgrading.md). This is the part about the server.

After `npm run gen` an app with its own server in `src/main.ts` runs as before, with these differences:

- **A handler that goes on after its command has ended gets an error.** An `await` is missing in it. Before, what it wrote could land in the command of another user, or nowhere. In a server of its own such an error can end the process: look for handlers that call something without `await`.
- A command is on the disk before it is answered, which can take a few milliseconds more.
- `createApp` refuses `VARD_DEV_AUTH=1` and `conformance: true` when `NODE_ENV` is `production`.
- `npm run db:reset` refuses a database that has been used in production.

To get the log, the limits, the headers, the graceful stop and the daily backups:

1. Commit. Look in `src/main.ts` for what is your own: addresses, work at each start, what `onEvent` does.
2. Remove `src/main.ts`, and run `npm run gen`. It writes the new one, and `src/config.ts`.
3. Put what was your own in `routes`, `setUp`, `background` and `onEvent`, which gets `vard` as its second argument, and the variables it reads in `src/config.ts`. Do the same with what `src/ports.ts`, the handlers and the rest of `src/` read from `process.env`: a variable that is not declared is not missed when the server starts, and a secret in it is not kept out of the log. `npm run production` names each one.
4. `npx vard-app production --files` writes the `Dockerfile`, the CI, every script that is missing, `"migrations"` in `tsconfig.json`, and the guide of this version as `AGENTS.new.md`, when `AGENTS.md` is of another one. It never writes over a file or a script.
5. `npm run check`, and `npm run production`.

The database stays. Set `DATABASE` to the file it is in: in production it has no default.
