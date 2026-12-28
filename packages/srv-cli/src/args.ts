import { type ParseArgsConfig, parseArgs } from "node:util";

type Options = NonNullable<ParseArgsConfig["options"]>;
const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;

const COMMANDS = new Map<string, { options: Options; maxPositionals: number }>([
  ["init", { options: {}, maxPositionals: 1 }],
  ["build", { options: { spec: str, out: str }, maxPositionals: 0 }],
  ["check", { options: { json: bool }, maxPositionals: 1 }],
  [
    "diff",
    {
      options: {
        json: bool,
        "base-git": str,
        "allow-destructive": bool,
        "fail-on-breaking": bool,
        "fail-on-security-review": bool,
      },
      maxPositionals: 2,
    },
  ],
  ["gen", { options: { "spec-json": str, out: str, dialect: str }, maxPositionals: 1 }],
  [
    "test-auth",
    { options: { snapshot: str, "update-snapshot": bool, json: bool }, maxPositionals: 1 },
  ],
  ["dev", { options: { spec: str, out: str, gen: str, dialect: str }, maxPositionals: 0 }],
]);

export interface ParsedCommand {
  text(name: string): string | undefined;
  flag(name: string): boolean;
  positionals: string[];
}

/** Unknown flags, missing values and extra arguments are errors: a misspelled gate must never pass silently. */
export function parseCommand(cmd: string, rest: string[]): ParsedCommand {
  const def = COMMANDS.get(cmd);
  if (!def) throw new Error(`Unknown command: "${cmd}"`);
  const { values, positionals } = parseArgs({
    args: rest,
    options: { ...def.options, help: { type: "boolean", short: "h" } },
    allowPositionals: true,
    strict: true,
  });
  if (positionals.length > def.maxPositionals) {
    throw new Error(`Unexpected argument: ${positionals[def.maxPositionals]}`);
  }
  const map = new Map<string, unknown>(Object.entries(values));
  for (const [name, value] of map) {
    if (value === "") throw new Error(`--${name} requires a non-empty value`);
  }
  const dialect = map.get("dialect");
  if (dialect !== undefined && dialect !== "sqlite" && dialect !== "postgres") {
    throw new Error(`--dialect must be "sqlite" or "postgres", not "${String(dialect)}"`);
  }
  if (map.has("update-snapshot") && !map.has("snapshot")) {
    throw new Error("--update-snapshot requires --snapshot <path>");
  }
  return {
    text: (name) => {
      const value = map.get(name);
      return typeof value === "string" ? value : undefined;
    },
    flag: (name) => map.get(name) === true,
    positionals,
  };
}
