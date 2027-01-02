// "npm run user": accounts from the command line, such as the first administrator. It is in the
// app itself, so that it is there where the app runs. Whoever can run it can read the database
// file already, so it gives nobody a new right.
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { entityFields, parseValue } from "vard-format";
import {
  accountNamed,
  accountState,
  closeAccount,
  endSessions,
  linkUrl,
  makeLink,
  normalLogin,
  publicAddress,
  userName,
} from "./auth.ts";
import { readMigrations } from "./changes.ts";
import { isCurrent, shownPath } from "./migrate.ts";
import { createRuntime, insertRow, loadRow, presentRow, type Runtime } from "./runtime.ts";
import { refuseRestoring } from "./schema.ts";
import { type Doc, Problem } from "./util.ts";

const USAGE = `npm run user: who can sign in

  npm run user add <login> [<field>=<value>]...   a new User with an account, such as the first
                                                  administrator
  npm run user invite <login> id=<User id>        an account for a User that is there
  npm run user link <login>                       a new link: a forgotten password
  npm run user close <login>                      nobody gets in with it any more
  npm run user sign-out <login>                   ends every session
  npm run user list

  add, invite and link print a link where the user chooses a password. It works once. Send it in
  a way that only the user reads. No password is ever given here.

  The database is the one that DATABASE names, or data/<service id>.db, and the link begins with
  PUBLIC_URL: give both the values that the server has. Without PUBLIC_URL it is for this machine,
  and the port that PORT names. It can run while the server does.

Exit codes: 0 = fine, 1 = refused, 2 = wrong use.
`;

interface Command {
  doc: Doc;
  /** The folder of the app. */
  root: string;
  made_by: string;
  args: string[];
}

/** What is said to the one who runs the command, and nothing is stored. */
class Refused extends Error {}
/** The command was written in a wrong way. */
class WrongUse extends Error {}

const TEXTS = ["string", "email", "uuid", "date", "timestamp", "decimal"];

/** The values of a new User from `role=admin name=Ada`. */
function userValues(doc: Doc, login: string, given: string[]): Record<string, unknown> {
  const fields = doc.entities.User.fields as Record<string, any>;
  const values: Record<string, unknown> = {};
  const email = parseValue({ type: "email" }, login.trim());
  if (fields.email?.type === "email" && !fields.email.array && email.ok) values.email = email.value;
  for (const one of given) {
    const at = one.indexOf("=");
    if (at < 1) throw new WrongUse(`${one} must be a field of User and its value: name=Ada.`);
    const name = one.slice(0, at);
    const text = one.slice(at + 1);
    const def = Object.hasOwn(fields, name) ? fields[name] : undefined;
    if (!def && name === "role") {
      throw new Refused(
        "User has no field role. Which role a user has is worked out by role in src/auth.ts, from the fields that User has.",
      );
    }
    if (!def) {
      throw new Refused(`User has no field ${name}. It has: ${Object.keys(fields).join(", ")}.`);
    }
    let value: unknown = text;
    if (def.array || !(TEXTS.includes(def.type) || doc.types?.[def.type])) {
      try {
        value = JSON.parse(text);
      } catch {
        throw new Refused(`${name} must be written as JSON, such as true, 12 or ["a"]: ${text}`);
      }
    }
    const parsed = parseValue(def, value, doc.types);
    if (!parsed.ok) throw new Refused(`${name}: ${parsed.message}`);
    values[name] = parsed.value;
  }
  const missing = Object.entries(fields)
    .filter(([name, def]) => !def.nullable && def.default === undefined && !(name in values))
    .map(([name]) => name);
  if (missing.length) {
    throw new Refused(
      `User needs a value for ${missing.join(" and ")}. Add: ${missing.map((name) => `${name}=...`).join(" ")}`,
    );
  }
  return values;
}

/** The ports are not used here, and the runtime does not start without them. */
const noPorts = (doc: Doc) =>
  Object.fromEntries(
    Object.entries<any>(doc.ports ?? {}).map(([port, def]) => [
      port,
      Object.fromEntries(
        Object.keys(def.methods ?? {}).map((method) => [
          method,
          () => {
            throw new Error(`The port ${port}.${method} is not used here.`);
          },
        ]),
      ),
    ]),
  );

/** Where the server for development is, on this machine: the port is the one it has too. */
function here(): string {
  const port = Number(process.env.PORT || 3000);
  return `http://localhost:${Number.isInteger(port) && port > 0 && port < 65_536 ? port : 3000}`;
}

/** What a new User has that only one may have. When it is their email, they are there already. */
function alreadyThere(rt: Runtime, email: unknown, login: string): Refused | null {
  if (typeof email !== "string") return null;
  const user = rt.get(`SELECT "id" FROM "User" WHERE "email" = :email`, { email });
  if (!user) return null;
  const account = rt.get(`SELECT "login" FROM "_vard_auth_accounts" WHERE "user_id" = :id`, {
    id: user.id,
  });
  return new Refused(
    account
      ? `There is a User with this email already, who signs in as ${account.login}. For a new password: npm run user link ${account.login}`
      : `There is a User with this email already, without an account. To give them one: npm run user invite ${login} id=${user.id}`,
  );
}

export async function userCommand({ doc, root, made_by, args }: Command): Promise<number> {
  const [command, login, ...rest] = args;
  try {
    if (command === undefined || command === "help" || command === "--help" || command === "-h") {
      console.log(USAGE);
      return command === undefined ? 2 : 0;
    }
    const option = args.find((arg) => arg.startsWith("--"));
    if (option) {
      throw new WrongUse(
        `There are no options here: write ${option.replace(/^-+/, "") || "the field"}${option.includes("=") ? "" : "=..."} without the lines before it, as in "npm run user add ada@example.com role=admin name=Ada".`,
      );
    }
    const takesFields = command === "add" || command === "invite";
    const known = ["add", "invite", "link", "close", "sign-out", "list"].includes(command);
    if (!known) throw new WrongUse(`There is no command ${command}.`);
    if (command === "list" ? login !== undefined : !login || (!takesFields && rest.length)) {
      throw new WrongUse(`That is not how ${command} is written.`);
    }
    const publicUrl = process.env.PUBLIC_URL;
    const production = process.env.NODE_ENV === "production";
    const { origin } = publicAddress(publicUrl || (production ? undefined : here()), production);
    const file = resolve(process.env.DATABASE ?? `data/${doc.service.id}.db`);
    if (!existsSync(file) || statSync(file).size === 0) {
      // A server in production refuses to start where there is none, and does not make it.
      const make =
        process.env.NODE_ENV === "production"
          ? 'Set DATABASE to the file the server uses, or make a new one with "node gen/ops.ts create"'
          : "Start the server once to make it, or set DATABASE to the file it uses";
      throw new Refused(`There is no database at ${shownPath(file)}. ${make}.`);
    }
    refuseRestoring(file);
    const db = new DatabaseSync(file, { timeout: 5000 });
    try {
      const migrations = readMigrations(root, made_by);
      // The runtime would change the tables, and a server that runs on them would then stop.
      if (!isCurrent(db, doc, migrations)) {
        throw new Refused(
          `The tables of ${shownPath(file)} are not those of this version of the app. Start the server of this version first, or see "node gen/migrate.ts --status".`,
        );
      }
      const rt = createRuntime({ doc, db, handlers: {}, ports: noPorts(doc), migrations });
      const lines = await rt.exclusive(() =>
        rt.transaction(command === "list" ? "read" : "write", () => run(rt, command, login, rest)),
      );
      console.log(`Database: ${shownPath(file)}`);
      for (const line of lines.said) console.log(line);
      if (lines.link) {
        const { token, expires_at } = lines.link;
        const until = `${expires_at.slice(0, 16).replace("T", " ")} UTC`;
        console.log(`\n  ${linkUrl(origin, token)}\n`);
        console.log(`The user chooses a password there. It works once, until ${until}.`);
        if (!publicUrl) {
          console.log(
            'PUBLIC_URL is not set, so the link is for this machine. With "npm run dev" the screens are at http://localhost:5173: open it there.',
          );
        }
      }
      return 0;
    } finally {
      db.close();
    }
  } catch (err: any) {
    if (err instanceof WrongUse) {
      console.error(`${err.message}\n\n${USAGE}`);
      return 2;
    }
    if (err instanceof Problem) {
      const errors = (err.errors ?? []).map((e) => `${e.field}: ${e.message}`);
      console.error(errors.join("\n") || err.detail);
    } else if (err instanceof Refused) console.error(err.message);
    else if (err?.errcode === 5) {
      console.error("The database is in use by something that writes for long. Run this again.");
    } else console.error(err?.message ?? String(err));
    return 1;
  }
}

interface Done {
  said: string[];
  link?: { token: string; expires_at: string };
}

/** One command, inside a transaction. What it throws leaves nothing behind. */
function run(rt: Runtime, command: string, given = "", rest: string[] = []): Done {
  const { doc } = rt;
  const role = Object.hasOwn(entityFields(doc, "User"), "role");
  const shown = (user: Record<string, any>, login: string | null) =>
    [userName(rt, user, login), ...(role ? [`role ${user.role ?? "none"}`] : []), `id ${user.id}`]
      .map((part) => part.replace(/\p{Cc}/gu, " "))
      .join(", ");

  if (command === "list") {
    const rows = rt.all(
      `SELECT u.*, a."user_id" AS "__account", a."login" AS "__login", a."closed_at" AS "__closed", a."password" IS NOT NULL AS "__password" FROM "User" AS u LEFT JOIN "_vard_auth_accounts" AS a ON a."user_id" = u."id" ORDER BY a."login" IS NULL, a."login", u."id"`,
    );
    const said = rows.map((row) => {
      const account = row.__account && { closed_at: row.__closed, password: row.__password };
      const state = { none: "no account", invited: "invited", active: "active", closed: "closed" };
      return `${row.__login ?? "-"}  ${state[accountState(account || undefined)]}  ${shown(presentRow(rt, "User", row), row.__login)}`;
    });
    return { said: said.length ? said : ["There are no users."] };
  }

  const login = normalLogin(given);
  if (login === null) throw new Refused("A login must have 1 to 254 characters, on one line.");
  if (command === "add") {
    const caller = {
      actor: { id: null, role: null, kind: "system" },
      client: "system",
      now: rt.now(),
    };
    const values = userValues(doc, given, rest);
    let user: ReturnType<typeof insertRow>;
    try {
      user = insertRow(rt, caller, "User", values);
    } catch (err) {
      const taken = err instanceof Problem && err.code === "UniqueConflict";
      throw (taken && alreadyThere(rt, values.email, login)) || err;
    }
    const link = makeLink(rt, user.id, login);
    return { said: [`Added ${login}: ${shown(user, login)}`], link };
  }
  if (command === "invite") {
    const id = rest.length === 1 && /^id=(.+)$/.exec(rest[0]!)?.[1];
    if (!id) throw new WrongUse("Say which User it is: id=<User id>.");
    const row = loadRow(rt, "User", id.toLowerCase());
    if (!row) throw new Refused(`There is no User with the id ${id}.`);
    const link = makeLink(rt, row.id, login);
    return { said: [`Invited ${login}: ${shown(presentRow(rt, "User", row), login)}`], link };
  }
  const account = accountNamed(rt, login);
  if (!account) throw new Refused(`Nobody signs in as ${login}. See "npm run user list".`);
  const who = shown(presentRow(rt, "User", loadRow(rt, "User", account.user_id)!), login);
  if (command === "link") {
    return {
      said: [`A new link for ${login}: ${who}`],
      link: makeLink(rt, account.user_id),
    };
  }
  if (command === "close") {
    closeAccount(rt, account.user_id);
    return {
      said: [`Closed ${login}: ${who}`, "Nobody gets in with it, and every session ended."],
    };
  }
  endSessions(rt, account.user_id);
  return { said: [`Ended every session of ${login}: ${who}`] };
}
