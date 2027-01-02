// The configuration of a server: the variables it has, and those of the app in src/config.ts.
// Everything that is wrong is found at the start and said at once, and never with a secret in it.
import { accessSync, constants, existsSync, readFileSync, statSync } from "node:fs";
import { isIP } from "node:net";
import { dirname, isAbsolute, resolve } from "node:path";
import { publicAddress } from "./auth.ts";
import { hideSecret } from "./log.ts";

export interface Variable {
  /** `secret` is never shown, and is taken out of the log. `url` is a whole address. */
  kind: "text" | "secret" | "url" | "int" | "bool";
  /** What it is, for the one who must set it. */
  about: string;
  /** What it is when it is not set. */
  default?: string | number | boolean;
  /** It may be left out, and is then undefined. */
  optional?: boolean;
}

type ValueOf<V extends Variable> = V["kind"] extends "int"
  ? number
  : V["kind"] extends "bool"
    ? boolean
    : string;
export type Config<T extends Record<string, Variable>> = {
  readonly [K in keyof T]: T[K]["optional"] extends true
    ? ValueOf<T[K]> | undefined
    : ValueOf<T[K]>;
};

type Env = Record<string, string | undefined>;
const declared = new WeakMap<object, Record<string, Variable>>();

const SERVER = [
  "DATABASE",
  "PUBLIC_URL",
  "BACKUP_DIR",
  "BACKUP_KEEP",
  "PORT",
  "HOST",
  "TRUST_PROXY",
];
/** What the server and Node.js read themselves. */
export const TAKEN = [...SERVER, "NODE_ENV", "VARD_DEV_AUTH", "NODE_OPTIONS", "PATH"];

/** The configuration cannot be used. The message is for the one who starts the server. */
export class ConfigError extends Error {
  declare problems: string[];
  constructor(message: string, problems: string[] = []) {
    super(message);
    Object.defineProperty(this, "name", { value: "ConfigError" });
    Object.defineProperty(this, "problems", { value: problems });
    this.stack = message;
  }
}

/**
 * The variables of the app, in src/config.ts. A value is read from the environment when it is
 * used, so a test that only imports this needs none. `startServer` checks all of them at once.
 * `NAME_FILE` can name a file that holds the value instead.
 */
export function defineConfig<const T extends Record<string, Variable>>(variables: T): Config<T> {
  const config = {};
  for (const [name, variable] of Object.entries<Variable>(variables)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(name) || name.endsWith("_FILE")) {
      throw new Error(
        `${name} cannot be a variable: write it as MAIL_KEY, and not with _FILE last.`,
      );
    }
    if (TAKEN.includes(name)) throw new Error(`${name} is a variable of the server itself.`);
    Object.defineProperty(config, name, {
      enumerable: true,
      get() {
        const { value, problem } = readValue(name, variable, process.env);
        if (problem) throw new ConfigError(problem);
        return value;
      },
    });
  }
  declared.set(config, variables);
  return config as Config<T>;
}

/** What a config of `defineConfig` has declared, or null when it is something else. */
export const variablesOf = (config: unknown): Record<string, Variable> | null =>
  (typeof config === "object" && config !== null && declared.get(config)) || null;

/** One value as it is given, from the variable or from the file that NAME_FILE names. */
function given(name: string, env: Env): { text?: string; problem?: string } {
  const text = env[name] || undefined;
  const file = env[`${name}_FILE`] || undefined;
  if (file === undefined) return { text };
  if (text !== undefined) return { problem: `${name} and ${name}_FILE are both set. Remove one.` };
  try {
    return { text: readFileSync(file, "utf8").replace(/\r?\n$/, "") || undefined };
  } catch (err: any) {
    return { problem: `${name}_FILE is ${file}, which cannot be read (${err.code ?? "error"}).` };
  }
}

function readValue(
  name: string,
  { kind, about, default: otherwise, optional }: Variable,
  env: Env,
): { value?: string | number | boolean; problem?: string } {
  const { text, problem } = given(name, env);
  if (problem) return { problem };
  if (text === undefined) {
    if (otherwise !== undefined) return { value: otherwise };
    if (optional) return {};
    const how = kind === "secret" ? `Set it, or ${name}_FILE to a file that holds it` : "Set it";
    return { problem: `${name} is not set: ${about}. ${how}.` };
  }
  const wrong = (must: string) => ({ problem: `${name} is ${JSON.stringify(text)}. ${must}` });
  switch (kind) {
    case "secret":
      hideSecret(name, text);
      if (env.NODE_ENV === "production" && text.length < 16) {
        return { problem: `${name} is too short to be a secret: it must have 16 characters.` };
      }
      return { value: text };
    case "int":
      return /^-?\d{1,15}$/.test(text)
        ? { value: Number(text) }
        : wrong("It must be a whole number.");
    case "bool":
      if (/^(1|true)$/i.test(text)) return { value: true };
      if (/^(0|false)$/i.test(text)) return { value: false };
      return wrong("It must be true or false.");
    case "url":
      // An address can have a password in it, so it is not shown.
      return URL.canParse(text)
        ? { value: text }
        : { problem: `${name} is not a whole address, such as https://example.com.` };
    default:
      return { value: text };
  }
}

/** Everything that is wrong with the variables of the app. */
export function configProblems(config: unknown, env: Env = process.env): string[] {
  return Object.entries(variablesOf(config) ?? {}).flatMap(([name, variable]) => {
    const { problem } = readValue(name, variable, env);
    return problem ? [problem] : [];
  });
}

/** Values that fit, and that mean nothing: for a trial, where no real one must be used. */
export function placeholders(config: unknown): Record<string, string> {
  const values = {
    text: "placeholder",
    secret: "placeholder-placeholder",
    url: "https://placeholder.invalid",
    int: "1",
    bool: "false",
  };
  return Object.fromEntries(
    Object.entries(variablesOf(config) ?? {}).flatMap(
      ([name, { kind, default: value, optional }]) =>
        value !== undefined || optional ? [] : [[name, values[kind]]],
    ),
  );
}

// --- The server ---------------------------------------------------------------------------------

export interface ServerSettings {
  /**
   * `production`: NODE_ENV says so, and others can reach the server. `development`: "npm run dev".
   * `local`: neither. The last two are only for the machine they run on.
   */
  mode: "development" | "local" | "production";
  /** The whole path of the database file. */
  database: string;
  publicUrl: string;
  /** Where a backup is made every day. Null when something else makes them. */
  backupDir: string | null;
  port: number;
  host: string;
  /** How many proxies there are in front. */
  proxies: number;
}

export const inProduction = (env: Env = process.env) => env.NODE_ENV === "production";

const canWrite = (folder: string) => {
  try {
    accessSync(folder, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};
const user = () => (process.getuid ? ` for this user (uid ${process.getuid()})` : "");

/** The database file that DATABASE names, and what is wrong with the name. */
export function databaseSetting(
  id: string,
  env: Env = process.env,
): { file: string; problems: string[] } {
  const text = env.DATABASE || undefined;
  const file = resolve(text ?? `data/${id}.db`);
  if (!inProduction(env)) return { file, problems: [] };
  if (text === undefined) {
    return {
      file,
      problems: [
        `DATABASE is not set. It is the full path of the database file, such as /data/${id}.db.`,
      ],
    };
  }
  if (!isAbsolute(text)) {
    const problem = `DATABASE is ${JSON.stringify(text)}. In production it must be a full path, such as /data/${id}.db.`;
    return { file, problems: [problem] };
  }
  const folder = dirname(file);
  if (existsSync(folder) && !canWrite(folder)) {
    const problem = `${folder} is not writable${user()}. The database needs to write beside its file too.`;
    return { file, problems: [problem] };
  }
  return { file, problems: [] };
}

/** How many backups BACKUP_KEEP says are left in the folder, and what is wrong with it. */
export function backupsKept(env: Env = process.env): { keep: number; problem?: string } {
  const text = env.BACKUP_KEEP || undefined;
  if (text === undefined) return { keep: 14 };
  if (/^[1-9]\d{0,4}$/.test(text)) return { keep: Number(text) };
  const problem = `BACKUP_KEEP is ${JSON.stringify(text)}. It must be a whole number from 1 to 99999.`;
  return { keep: 14, problem };
}

/** The variables of the server, and everything that is wrong with them. */
export function serverSettings(
  id: string,
  env: Env = process.env,
): { settings: ServerSettings; problems: string[] } {
  const production = inProduction(env);
  const development = !production && env.VARD_DEV_AUTH === "1";
  const problems: string[] = [];
  if (!["", "production", "development", "test"].includes(env.NODE_ENV ?? "")) {
    problems.push(
      `NODE_ENV is ${JSON.stringify(env.NODE_ENV)}. It must be "production" where others use the app, also to try it there, and is otherwise left out.`,
    );
  }
  if (production && env.VARD_DEV_AUTH === "1") {
    problems.push(
      "VARD_DEV_AUTH=1 lets every request say itself who it is from, and NODE_ENV is production. Remove VARD_DEV_AUTH.",
    );
  }
  const database = databaseSetting(id, env);
  problems.push(...database.problems);

  const number = (name: string, otherwise: number, most: number): number => {
    const text = env[name] || undefined;
    if (text === undefined) return otherwise;
    if (/^\d{1,5}$/.test(text) && Number(text) <= most) return Number(text);
    problems.push(
      `${name} is ${JSON.stringify(text)}. It must be a whole number from 0 to ${most}.`,
    );
    return otherwise;
  };
  const port = number("PORT", 3000, 65_535);
  const proxies = number("TRUST_PROXY", 0, 10);

  const host = env.HOST || (production ? "0.0.0.0" : "127.0.0.1");
  if (!production && !/^(localhost|127\.\d+\.\d+\.\d+|::1)$/.test(host)) {
    problems.push(
      `HOST is ${host}, and NODE_ENV is not production. Only a production server may be reached from other machines. Set NODE_ENV=production, or remove HOST.`,
    );
  } else if (host !== "localhost" && !isIP(host)) {
    problems.push(`HOST is ${JSON.stringify(host)}. It must be an IP address of this machine.`);
  }

  let publicUrl = `http://localhost:${port || 3000}`;
  if (production && !env.PUBLIC_URL) {
    problems.push(
      "PUBLIC_URL is not set. It is the address people use, such as https://app.example.com.",
    );
  } else if (env.PUBLIC_URL) {
    try {
      publicUrl = publicAddress(env.PUBLIC_URL, production).origin;
    } catch (err: any) {
      problems.push(err.message);
    }
  }

  let backupDir: string | null = null;
  const folder = env.BACKUP_DIR || undefined;
  if (production && folder === undefined) {
    problems.push(
      "BACKUP_DIR is not set. Give a folder, on another disk than the database, and the server takes a backup every day. Set BACKUP_DIR=off only when something else takes them.",
    );
  } else if (folder !== undefined && folder !== "off") {
    backupDir = resolve(folder);
    if (production && !isAbsolute(folder)) {
      problems.push(
        `BACKUP_DIR is ${JSON.stringify(folder)}. In production it must be a full path.`,
      );
    } else if (!existsSync(backupDir) || !statSync(backupDir).isDirectory()) {
      problems.push(
        `BACKUP_DIR is ${backupDir}, and there is no such folder. Is its disk mounted?`,
      );
    } else if (!canWrite(backupDir)) {
      problems.push(`BACKUP_DIR is ${backupDir}, which is not writable${user()}.`);
    }
  }
  const { problem } = backupsKept(env);
  if (problem) problems.push(problem);
  const mode = production ? "production" : development ? "development" : "local";
  return {
    settings: { mode, database: database.file, publicUrl, backupDir, port, host, proxies },
    problems,
  };
}

/** The message of everything that is wrong, or null. */
export function refusal(problems: string[]): ConfigError | null {
  if (!problems.length) return null;
  const many =
    problems.length > 1
      ? `${problems.length} things in the configuration are`
      : "One thing in the configuration is";
  return new ConfigError(
    `The server did not start. ${many} wrong:\n${problems.map((p) => `  ${p}`).join("\n")}`,
    problems,
  );
}
