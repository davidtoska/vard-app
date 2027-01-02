// What a service says about the role of a user, for the sign-in that an app gets: where the role
// is stored, and who may change it.
import { type Caller, canEverAllow, createCtx } from "../runtime/conditions.ts";
import { isForPeople } from "../runtime/util.ts";

type Doc = Record<string, any>;

/** `field`: User.role says it. `only`: the service has one role. Null: nothing says it. */
export type RoleSource = { from: "field" } | { from: "only"; role: string } | null;

export function roleSource(doc: Doc): RoleSource {
  const field = doc.entities.User?.fields?.role;
  const values: string[] | undefined = field && !field.array && doc.types?.[field.type]?.values;
  // A value that is no role would be a user who cannot get in, and nobody would know why.
  if (values?.every((value) => doc.roles.includes(value))) return { from: "field" };
  return doc.roles.length === 1 ? { from: "only", role: doc.roles[0] } : null;
}

/** The roles that User.role can say, in the order of the service. One may be for an API key only. */
export function storedRoles(doc: Doc): string[] {
  if (roleSource(doc)?.from !== "field") return [];
  const values: string[] = doc.types[doc.entities.User.fields.role.type].values;
  return doc.roles.filter((role: string) => values.includes(role));
}

/** The clients that people sign in through. */
export const peopleClients = (doc: Doc): string[] =>
  Object.keys(doc.clients).filter((name) => isForPeople(doc.clients[name]));

const and = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join();

interface RoleWriter {
  command: string;
  /** The roles that can perhaps run it. */
  roles: string[];
  /** Somebody who is not signed in can perhaps run it. */
  anyone: boolean;
}

/** The commands that write User.role, and who can perhaps run each. */
function roleWriters(doc: Doc): RoleWriter[] {
  if (roleSource(doc)?.from !== "field") return [];
  const writers: RoleWriter[] = [];
  for (const [name, command] of Object.entries<Doc>(doc.commands)) {
    const { create = [], update = [] } = command.writes?.User ?? {};
    if (![...create, ...update].includes("role")) continue;
    const may = (client: string, role: string | null) => {
      const signedIn = doc.clients[client].auth !== "none";
      if (signedIn !== (role !== null)) return false;
      const id = signedIn ? "00000000-0000-7000-8000-000000000000" : null;
      const actor: Caller["actor"] = { id, role, kind: doc.clients[client].actor_kind };
      const caller = { actor, client, now: "2026-01-01T00:00:00.000Z" };
      return canEverAllow(createCtx(doc, caller), command.access);
    };
    const clients: string[] = command.clients;
    writers.push({
      command: name,
      roles: (doc.roles as string[]).filter((role) => clients.some((c) => may(c, role))),
      anyone: clients.some((c) => may(c, null)),
    });
  }
  return writers;
}

/**
 * The role of the first administrator: the one that alone can give others a role. Null when the
 * service does not say which one it is, and a person must choose.
 */
export function highestRole(doc: Doc): string | null {
  if (doc.roles.includes("admin")) return "admin";
  if (doc.roles.length === 1) return doc.roles[0];
  const roles = new Set(roleWriters(doc).flatMap((writer) => writer.roles));
  return roles.size === 1 ? [...roles][0]! : null;
}

/**
 * Commands that write User.role and that more than one role, or somebody who is not signed in, can
 * perhaps run. A rule such as "only your own row" counts as yes for every role: it is the one
 * that lets a user give themselves another role.
 */
export function roleWarnings(doc: Doc): string[] {
  return roleWriters(doc)
    .filter(({ roles, anyone }) => roles.length > 1 || anyone)
    .map(
      ({ command, roles, anyone }) =>
        `${and([...(anyone ? ["callers who are not signed in"] : []), ...roles])} may run ${command}, which writes User.role. Someone who may run it can perhaps give a user, or themselves, another role. Limit who may run it, or take role out of what it writes.`,
    );
}

/** In the draft of src/auth.ts when nothing says the role. As long as it is there, gen says so. */
export const ROLE_DRAFT =
  "role: () => null, // nobody gets in until this says which role a user has";

/** gen/auth.ts: `defineSignIn`, typed for the service. */
export function authFile(doc: Doc, header: string): string {
  const source = roleSource(doc);
  const clients = peopleClients(doc).map((name) => JSON.stringify(name));
  const role =
    source === null
      ? `  /**
   * Which role a user has, or null for no access. It is asked on every request.
   *
   * The service has the roles ${doc.roles.join(", ")}, and no stored field says which one a user
   * has. Add \`role: UserRole\` to User in service.vard.ts, an enum with those values. Or give
   * role: (user) => ... here.
   */
  role: (user: Rows["User"]) => Role | null;`
      : `  /**
   * Which role a user has, or null for no access. It is asked on every request. Default: ${source.from === "field" ? "\n   * `User.role`." : `\n   * ${JSON.stringify(source.role)}, the only role there is.`}
   */
  role?: (user: Rows["User"]) => Role | null;`;
  const settings =
    source === null
      ? "options"
      : `{ ...options, role: options.role ?? ${source.from === "field" ? '((user: Rows["User"]) => user.role)' : `(() => ${JSON.stringify(source.role)})`} }`;
  return `${header}import type { Authenticate } from "./app.ts";
import { SignIn } from "./runtime/auth.ts";
import type { Role, Rows } from "./types.ts";

export type { Auth, AuthErrorCode, ExternalIdentity } from "./runtime/auth.ts";
export { SignIn } from "./runtime/auth.ts";

/** The clients that people sign in through. Not those of a service or an AI agent. */
export type UserClient = ${clients.join(" | ") || "never"};

export interface SignInOptions {
  /** The client that the screens are, and every session is of. */
  client: UserClient;
  /**
   * The roles that may invite users, reset passwords and close accounts. Each of them can become
   * ANY user, by making a link for that user: ask a person before you add one. With an empty list,
   * only "npm run user" can.
   */
  managers: Role[];
${role}
  /** When a session ends: after 12 hours without use, and after 7 days in any case. */
  session?: { idleHours?: number; maxDays?: number };
  /**
   * Asked only when a request has no session cookie: for the API key of a service or an AI agent.
   * Never decide from a cookie here: only the session is protected against other sites.
   */
  otherwise?: Authenticate;
}

/**
 * Signing in with a password, sessions, invitations and the addresses under /auth. Give what it
 * returns to \`createApp\` as \`authenticate\`. See node_modules/vard-app/docs/signing-in.md.
 */
export function defineSignIn(options: SignInOptions): SignIn {
  return new SignIn(${settings});
}
`;
}

/** The first src/auth.ts of an app that people sign in to. */
export function authDraft(doc: Doc, client: string): string {
  const source = roleSource(doc);
  const managers = doc.roles.includes("admin") ? ["admin"] : [];
  const others = Object.keys(doc.clients).filter(
    (name) => doc.clients[name].auth !== "none" && !isForPeople(doc.clients[name]),
  );
  return `import { defineSignIn } from "../gen/auth.ts";

// Who may sign in, and how. This file is yours: vard-app wrote it once.
// ${source?.from === "field" ? "The role of a user is User.role, and is read from the stored User on every request." : "The role of a user is worked out from the stored User on every request."}
// How it works: node_modules/vard-app/docs/signing-in.md.
export const authenticate = defineSignIn({
  client: ${JSON.stringify(client)},
  // These roles may invite users and reset passwords, and can so become any user. Ask a person
  // before you add one. With none, only "npm run user" can do it.
  managers: ${JSON.stringify(managers)},
${source === null ? `  ${ROLE_DRAFT}\n` : ""}${
  others.length
    ? `  // ${others.join(", ")}: not a person, so it does not sign in. Let it in by a key that it sends:
  //   otherwise: (request, read) => ...   see "API keys" in docs/signing-in.md.
`
    : ""
}});
`;
}
