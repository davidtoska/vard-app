# Signing in

An app made by `vard-app` has a real sign-in from its first day: accounts with a password, sessions, invitations, limits on attempts, and the screens for it. It is generated, and you never write your own. This says how to use it, what it does, and what it does not do.

## The first administrator

Nobody can sign in to a new app. There is no default password, and no open page for the first user. Start the server once, or run `node gen/ops.ts create`, so that the database is there, and then, where it runs:

```
npm run user add ada@example.com role=admin "name=Ada Strand"
```

The server prints this command, with the fields of your service, as long as nobody can sign in. The role must be the one that may make the other users. Where the service does not say which one that is, the command has `role=...`, and you choose.

It makes the `User` and an account, and prints a link. Ada opens the link, chooses a password, and is signed in. The link works once, for 7 days.

| Command | What it does |
|---|---|
| `npm run user add <login> [<field>=<value>]...` | A new `User` with an account. `email` is set from the login. A field that the service needs and that you left out is named |
| `npm run user invite <login> id=<User id>` | An account for a `User` that is there |
| `npm run user link <login>` | A new link: for a forgotten password. The old password works until the link is used |
| `npm run user close <login>` | Nobody gets in with it any more: no password, no session, no link. `link` opens it again. An API key that acts for the user is not stopped: see "API keys" |
| `npm run user sign-out <login>` | Ends every session of the user |
| `npm run user list` | Who there is, and who can sign in |

- There are no options that begin with `--`. npm would take them for itself.
- It opens the database that `DATABASE` names, or `data/<service id>.db`, and begins the link with `PUBLIC_URL`. Give both the values that the server has. Without `PUBLIC_URL` the link is for this machine, at the port in `PORT`, or 3000.
- It can run while the server does, and holds at once. It never makes or changes tables.
- Where the app runs without npm: `node gen/user.ts add ...`.

## The screens

`SignIn` in `web/App.tsx` is made of the same components as the rest of the app, and looks like it. It shows the sign-in until somebody is signed in. Then the header of the screens has their name, with a menu: **Accounts** for a manager, **Change password** and **Sign out**. The accounts are a step in the history of the browser, so its button leads back from them. Somebody who is signed in and opens the link of another user is told so before they choose a password. The menu follows the role when it is changed, as the rest of the screens do. With the sign-in for development there is also a line above the screens, where you choose who to be. A role is shown by the labels that the interface has in `enums` for the type of `User.role`.

| Of `SignIn` | For |
|---|---|
| `client` | Makes the client of the service, with the headers that say who the page is for |
| `words`, `signInWords` | Words in another language, or other ones: `words` as in `App`, `signInWords` for those of signing in |
| `theme` | `"light"`, `"dark"` or `"system"`. Give `App` the same |

Give `App` an `account` of your own, and the header shows that. The line above the screens then has the name and the buttons, so that nobody is left without a way out. It is the same around a page without the header of `App`.

## The next users

A `User` is a row of the service, and an account is the right to sign in as it. A command of the service makes the `User`, as `user.create` does in the start app. Then somebody with a role in `managers` opens the menu under their own name, at the top of the page, chooses **Accounts**, and then **Invite** beside the name. They get a link to send. Nobody but the user ever knows the password.

The link is a secret as long as it works. It is shown once, and only its hash is stored. Send it in a way that only the user reads.

A forgotten password is the same: **New link**. Somebody who leaves: **Close the account**. If the app has API keys, remove theirs too: closing an account does not stop a key.

## src/auth.ts

```ts
import { defineSignIn } from "../gen/auth.ts";

export const authenticate = defineSignIn({
  client: "web",
  managers: ["admin"],
});
```

| Option | Meaning |
|---|---|
| `client` | The client that the screens are, and every session is of. Only one that people sign in through: its rules, and `actor.kind`, rest on it |
| `managers` | The roles that may invite, reset and close accounts. **Each of them can become any user**, by making a link for that user. They also see the name, the login and the role of every user, whatever the service lets them see. A person decides who they are |
| `role` | `(user) => role`, when the role is not `User.role`. Null is no access |
| `session` | `{ idleHours: 12, maxDays: 7 }`: a session ends after so long without use, and after so long in any case. Use is written every 5 minutes, or every tenth of `idleHours` when that is less, so a session can end that much early |
| `otherwise` | Who a request is from when it has no session cookie: see "API keys" |

### The role

The role of a user is read from the stored `User` on every request. It is never in the request, in the session or in the account, so there is one place to look, and a change holds from the next request, and for those that already wait for their turn: the role is read once more when the command, the view or the file is, and the session too. What `otherwise` has said, for an API key, is not asked for again. `POST /api/caller`, which the screens ask before they show a button, answers from the same role.

It is found by itself when `User` has a field `role` that is an enum, and every value is one of the `roles` of the service:

```ts
const UserRole = enumType("UserRole", ["member", "admin"]);
const User = entity("User", { fields: { name: f.string(), email: f.email(), role: f.enum(UserRole) }, ... });
```

A service with one role needs nothing. Otherwise `role` must be given, and the app does not compile without it.

Whoever can write `User.role` can become anything. Let only the highest role run a command that writes it, and not on the one who runs it. `npm run gen` warns when more than one role may perhaps run such a command. A rule such as "only your own row" is not enough: it is how a user gives themselves another role. When two roles rightly may, the warning stays.

## Where others use the app

| Variable | Value |
|---|---|
| `PUBLIC_URL` | The address people use, such as `https://app.example.com`, and nothing after it |
| `NODE_ENV` | `production`. The server then refuses to start without `PUBLIC_URL`, and with the sign-in for development |

Everything else about it is in [production.md](production.md).

- It must be https, since a password and a session would otherwise be sent in the open. `http` is accepted for `localhost` only. When something in front of the server handles https, give the address that people see.
- With a wrong `PUBLIC_URL` every sign-in is refused with `OtherSite`, and the log says which address it should have been.
- The server sends the page with `Referrer-Policy: same-origin`. A proxy must not change it to `no-referrer`: a browser then sends `Origin: null` on some requests from the page itself, and they are refused.
- **Behind a proxy, set `TRUST_PROXY`** to how many there are, and let each send `X-Forwarded-For`: see "Behind a proxy" in [production.md](production.md). Otherwise the server sees the address of the proxy, and counts everybody as one: 100 wrong passwords from anyone then stop everybody from signing in for 15 minutes. The log says `proxy_not_counted`.
- A backup has the hashes of the passwords in it: keep it as secret as the database. `node gen/ops.ts restore` ends every session and every link, and names the accounts that are closed now, since they can be open in the backup. Close them again with `npm run user close`.

## Trying the app

`npm run dev` turns on the sign-in for development. At the top of the page you choose which user to be, without a password, and `src/main.ts` has made one user for each role. "The one who signs in" shows the real sign-in. A request without the screens sends a header:

```
Vard-Dev-Actor: {"id":"<a User id>"}
```

The role is the stored one here too, so development shows what people will meet. It works only for a request from the same machine, for an address on the same machine, and through a proxy only when every address it passed on is of the same machine. So Vite, when it is opened to the network with `--host`, does not let others in. The server does not start with it when `NODE_ENV` is `production` or `PUBLIC_URL` is another address.

The proxy in `vite.config.ts` must be as it was written, with `changeOrigin: false` and `xfwd: true`. Written as only an address, Vite hides where a request comes from.

## Testing

`as` says who is calling, and is what most tests need. A test of signing in gives `createTestApp` the sign-in of the app:

```ts
import { authenticate } from "../src/auth.ts";

const t = createTestApp({ authenticate });
const user = t.seed("User", { name: "Ada", email: "ada@example.com", role: "member" });
await t.account(user.id, "ada@example.com", "a password for a test");

const browser = t.visitor(); // keeps its cookies, and says where its requests come from
ok(await browser.auth("sign-in", { login: "ada@example.com", password: "a password for a test" }));
ok(await browser.view("note.list"));
failed(await t.visitor().view("note.list"), "Unauthorized");

const token = await t.link(user.id); // of a one-time link
await t.request({ method: "POST", path: "/auth/sign-in", headers, body, remote: "203.0.113.7" });
```

## API keys

A service or an AI agent does not sign in. It is another client of the service, with its own rules, and sends a key with each request. `otherwise` finds out who it is:

```ts
export const authenticate = defineSignIn({
  client: "web",
  managers: ["admin"],
  otherwise: async (request, read) => {
    const key = request.headers.authorization?.replace(/^Bearer /, "");
    if (!key) return null;
    const hash = createHash("sha256").update(key).digest("hex");
    const [found] = await read((tx) => tx.ApiKey.find({ hash }, { limit: 1 }));
    return found ? { client: "assistant", id: found.user_id, role: "member" } : null;
  },
});
```

- Make a key with `randomBytes(32).toString("base64url")`, show it once, and store only its hash. Let no view return the hash.
- **A key goes on working when the account of its user is closed**, and `otherwise` cannot see that it is. Closing stops the password, the sessions and the link, and a key is a row of your service that the sign-in knows nothing of. So when somebody leaves, remove their keys as well: give the service a command for it, such as `api_key.remove`, and let a manager run it. `otherwise` finds no row from the next request on.
- **Return the client that the key is for, and never the one of the screens.** What is returned is what the rules see: with `client: "web"` the caller counts as a person, and a rule such as `forbid.actorKind("agent")` no longer holds. `auth: "api_key"` in the service is a word for people, and nothing checks it. The log says `key_as_user` the first time a key comes in as a client that people sign in through.
- Never decide from a cookie here. Only the session is protected against requests that another site makes the browser send.

An app where no people sign in has a function in `src/auth.ts` instead, which does the same.

## An identity provider

`vard.auth.signInExternal({ provider, userId })` opens a session for somebody that another service has signed in, such as Entra ID or Google. It is the place for it, and the rest is yours to write in `routes` of `src/main.ts`, with a library that knows the protocol:

1. Your own address sends the browser to the provider, with a `state` that you can check.
2. Your own address for the answer checks the answer and the `state`, and finds the stored `User`.
3. It calls `signInExternal`, and gives the headers it returns to the browser, with a redirect to `/`.

- Find the user by the identifier that the provider says never changes (`sub`), stored in a field of `User`. Never by an email that the provider has not checked.
- The user must have an account that is open, so that closing an account closes this way in as well. Make it with `npm run user invite`, and throw the link away. Accounts shows it as invited.
- The role is still that of the stored `User`.

For data that is sensitive this is the better way in, since the provider can ask for a second factor. The sign-in here does not.

`vard.auth.makeLink(userId, login)` makes the link of an invitation, for an app that sends it by email itself. Call it from `onEvent` or from an address of your own, and never in a handler: it waits for the command to end.

## How it works

- **Tables.** Four tables beside those of the service: `_vard_auth_accounts`, `_vard_auth_sessions`, `_vard_auth_links` and `_vard_auth_attempts`. No view, command, handler or file reaches them. When a `User` is deleted, its account, sessions and link go with it, also when a migration deletes it.
- **Passwords** are hashed with scrypt (N 32768, r 8, p 3), with a salt for each, and the parameters are stored with the hash. When they are raised in a later version, a password is hashed again the next time it is used. At least 12 characters, and not one of the common ones. There are no rules about digits and signs.
- **Sessions.** The cookie has 32 random bytes, and only their hash is stored. It is `HttpOnly`, `SameSite=Strict`, and `Secure` with the prefix `__Host-` when the app is on https. A new sign-in and a new password give a new one. A new password ends every session of the user.
- **Requests from other sites.** A request that is let in by the cookie, and every `POST` under `/auth`, must come from the page of the app itself: `Origin` and `Sec-Fetch-Site` are checked.
- **Two users in one browser.** All tabs share one cookie. The page says which user it is for, in the header `Vard-User`, and a request from Ada's page is refused when Bo has signed in in another tab. Give `createClient` the `headers` that `SignIn` gives, and it is done.
- **Attempts.** 10 in 15 minutes for a login from one address, 50 for a login from all addresses, and 100 for an address. They are counted before the password is checked. Changing a password counts in the same way. Otherwise those who are signed in notice nothing.
- **What an answer tells.** A user name that nobody has, a wrong password and a closed account give the same answer, after the same work.
- **When a session ends**, the screens say so, and "Sign in" shows the sign-in in front of them. What the same user had typed is there afterwards, and so are the rows they had read, which are then asked for again. When somebody signs out, or another user signs in, the screens are gone at once.
- **Somebody who can use no screen** is told so. "Sign in" there lets them be another user, and `onSignIn` is then given `true`. `ask` of `SignIn` takes it as it is.
- **The log** gets `signed_in`, `sign_in_failed`, `sign_in_limited`, `signed_out`, `password_changed`, `link_made`, `link_used`, `account_closed` and `no_role`, with `user_id` and `address`. Never a password, a link or a session. They are in the log of the server with everything else, and are the only lines there that say who somebody is.

### The addresses

They are beside the service, and not under `/api`. All but the two first are `POST` with JSON.

| Address | Sent | Answer |
|---|---|---|
| `GET /auth/me` | | `{ session, development }`. `session` is null, or `{ user_id, name, login, role, manages, password }` |
| `GET /auth/development` | | `{ users }`, only with the sign-in for development |
| `/auth/sign-in` | `{ login, password }` | As `me` |
| `/auth/sign-out` | `{}` | `{ session: null }` |
| `/auth/password` | `{ current, password }` | As `me` |
| `/auth/set-password` | `{ token, password }` | As `me` |
| `/auth/accounts` | `{ search? }` | Managers: `{ accounts, more }`, at most 100 |
| `/auth/invite` | `{ user_id, login? }` | Managers: `{ url, expires_at }` |
| `/auth/close` | `{ user_id }` | Managers: `{ closed: true }` |

## What it does not do

- No second factor, and no email. Use an identity provider when you need the first.
- Somebody who knows a login can use up its 50 attempts, and keep that user from signing in for 15 minutes at a time. An open session goes on, but its user cannot change the password in that time: the current password is counted as an attempt. `npm run user link` makes a link that changes it all the same.
- Behind a proxy that `TRUST_PROXY` does not count, anyone can stop everybody from signing in: see "Where others use the app".
- When more than 20 passwords wait to be checked, the next one is answered `Busy`. A small server is slower than the one this was measured on.
- While the sign-in waits over the screens of a session that ended, those screens are still in the memory of the browser.

## Moving an app from before

The whole way to a new version, in order, is in [moving an app to a new version](upgrading.md). This is the part about signing in.

An app made before vard-app had this keeps its own `src/auth.ts`, and works as it did. Its database gets the four tables, empty. To move to the real sign-in:

1. **The role.** Give `User` a field `role`, as above. In a service that is in use the rows need a value: `npm run migration user-role`, and give them the role that may do the least. A person decides who gets more.
2. **`src/auth.ts`**: first look for every reason the old one has to refuse somebody, such as a user with `active: false`, a date that is over, or a department that is closed. The new one knows only of a role, and **lets in everybody who has one**. Keep each reason in `role`, where `null` lets nobody in: `role: (user) => (user.active ? user.role : null)`. Then replace the file with the one at the top of this page. Where it read API keys, they go in `otherwise`. Nothing can see for you that a reason is gone: move the tests of the old one too.
3. **`src/main.ts`**: replace it, as "An app from before" in [production.md](production.md) says. Remove `/dev/users`. The first user gets a `role`, and is only made in `developmentData`.
4. **The screens**: in `web/App.tsx`, put `SignIn` from `gen/ui/sign-in.tsx` around them, as below, and remove `web/dev-sign-in.tsx`. In `vite.config.ts`, change the proxy. Add `cssTarget` if `npm run gen` names it.
5. **The accounts**: `npx vard-app production --files` adds the script `user`. Then `npm run user list`, and `npm run user invite <login> id=<id>` for each user who may still get in. `list` does not say who the old app refused: you must know. Do not use `npm run user add` for somebody who is there: that makes a second `User`, without the rows of the first.

```tsx
export function App() {
  return (
    <SignIn client={(headers) => createClient({ url: "/api", headers })}>
      {(me) => <Screens key={me.key} client={me.client} onSignIn={me.ask} />}
    </SignIn>
  );
}
```

```ts
const server = {
  target: `http://127.0.0.1:${process.env.PORT || 3000}`,
  changeOrigin: false,
  xfwd: true,
};
// proxy: { "/api": server, "^/auth/": server, "/health": server }
```

**Until it is moved, never open its Vite to the network** (`vite --host`, or a tunnel to port 5173). The sign-in for development of such an app believes what a request says about itself, and Vite makes every caller look like the machine it runs on: anyone who reaches it can be any user.
