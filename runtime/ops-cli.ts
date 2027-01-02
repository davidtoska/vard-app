// "node gen/ops.ts": what is done to the database of an app where it runs. It is in the app
// itself, and runs with Node alone, since vard-app is not there.
import { existsSync, mkdirSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { makeBackup, megabytes } from "./backup.ts";
import { readMigrations } from "./changes.ts";
import { backupsKept, databaseSetting, inProduction } from "./config.ts";
import { createDatabase, DatabaseRefused, shownPath } from "./migrate.ts";
import {
  type Backup,
  RestoreRefused,
  readBackup,
  readCurrent,
  restoreBackup,
  serviceIds,
  tryRestore,
} from "./restore.ts";
import { refuseRestoring, restoringFile } from "./schema.ts";
import { type Doc, lostToNpm } from "./util.ts";

const USAGE = `node gen/ops.ts: the database of the app, where it runs

  create                      Makes the database, the first time. It refuses when there is one.
  backup                      A backup that is read again and checked, while the server runs, in
                              BACKUP_DIR. --to <folder>: there instead. --keep <n>: how many
                              backups are left in the folder. Without it BACKUP_KEEP says it for
                              BACKUP_DIR, also when the server makes the backup of every day, and
                              otherwise 14. In another folder nothing is removed without --keep.
  restore <backup>            Says what would happen if the backup became the database.
    --try                     Puts it in a temporary folder, reads it, and removes it again.
    --confirm <service id>    Does it. The server must be stopped. The database there is now is
                              kept beside it.
    --skip-events             Events that waited when the backup was made are not sent, and what
                              was to run at a time since then is not done. This is how it is
                              outside production: --send-events sends and does them.
  health                      Exit code 0 when the server on this machine lives.
  trial                       Starts the app in production mode on an empty database, in a
                              temporary folder, and sees that it does what it must.

  The database is the one that DATABASE names, or data/<service id>.db outside production.
  Write options after "node gen/ops.ts", and not after "npm run": npm keeps them for itself.

Exit codes: 0 = fine, 1 = refused or not done, 2 = wrong use.
`;

interface Command {
  doc: Doc;
  /** The folder of the app. */
  root: string;
  made_by: string;
  args: string[];
}

class WrongUse extends Error {}
class Refused extends Error {}

const parse = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: {
      to: { type: "string" },
      keep: { type: "string" },
      try: { type: "boolean" },
      confirm: { type: "string" },
      "skip-events": { type: "boolean" },
      "send-events": { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });

/** Which options each command takes. */
const TAKES: Record<string, string[]> = {
  create: [],
  backup: ["to", "keep"],
  restore: ["try", "confirm", "skip-events", "send-events"],
  trial: ["json"],
};

export async function opsCommand(given: Command): Promise<number> {
  // What is written here has the rows of everyone.
  process.umask(0o077);
  try {
    let parsed: ReturnType<typeof parse>;
    try {
      parsed = parse(given.args);
    } catch (err: any) {
      throw new WrongUse(err.message);
    }
    const { values, positionals } = parsed;
    const [command, ...rest] = positionals;
    if (values.help || command === undefined) {
      console.log(USAGE);
      return values.help ? 0 : 2;
    }
    const takes = Object.hasOwn(TAKES, command) ? TAKES[command]! : null;
    if (!takes) throw new WrongUse(`There is no command ${command}.`);
    const strange = Object.keys(values).filter((name) => !takes.includes(name));
    if (strange.length) throw new WrongUse(`${command} does not take --${strange[0]}.`);
    const lost = lostToNpm(takes, values);
    if (lost) {
      throw new Refused(
        `npm kept --${lost} for itself, so it did not get here. Nothing was done. Write it without npm: node gen/ops.ts ${command}${command === "restore" ? " <backup>" : ""} --${lost}${["try", "skip-events", "send-events", "json"].includes(lost) ? "" : " <value>"}`,
      );
    }
    if (rest.length !== (command === "restore" ? 1 : 0)) {
      throw new WrongUse(`That is not how ${command} is written.`);
    }
    if (command === "trial") {
      const { trialCommand } = await import("./trial.ts");
      return await trialCommand(given, Boolean(values.json));
    }
    const { file, problems } = databaseSetting(given.doc.service.id);
    if (problems.length) throw new Refused(problems.join("\n"));
    if (command === "create") create(given, file);
    else if (command === "backup") backup(given, file, values.to, values.keep);
    else return restore(given, file, rest[0]!, values);
    return 0;
  } catch (err: any) {
    if (err instanceof WrongUse) {
      console.error(`${err.message}\n\n${USAGE}`);
      return 2;
    }
    const known =
      err instanceof Refused || err instanceof RestoreRefused || err instanceof DatabaseRefused;
    console.error(known ? err.message : `It was not done: ${err?.message ?? err}`);
    return 1;
  }
}

const there = (file: string) => existsSync(file) && statSync(file).size > 0;

function create({ doc, root, made_by }: Command, file: string): void {
  refuseRestoring(file);
  if (there(file)) {
    throw new Refused(`There is already a database at ${shownPath(file)}. Nothing was changed.`);
  }
  if (inProduction() && !existsSync(dirname(file))) {
    // A folder that is made here would hide that the disk is not mounted.
    throw new Refused(
      `There is no folder ${dirname(file)}. Is its disk mounted? Nothing was made.`,
    );
  }
  mkdirSync(dirname(file), { recursive: true });
  createDatabase(file, doc, readMigrations(root, made_by));
  console.log(`Made ${shownPath(file)}, with no rows in it. The server can start.`);
}

function backup(
  { doc, root, made_by }: Command,
  database: string,
  to: string | undefined,
  asked: string | undefined,
): void {
  if (asked !== undefined && !/^[1-9]\d{0,4}$/.test(asked)) {
    throw new WrongUse("--keep must be a whole number from 1 to 99999.");
  }
  const setting = backupsKept();
  if (setting.problem) throw new Refused(`${setting.problem} No backup was made.`);
  const daily = process.env.BACKUP_DIR === "off" ? undefined : process.env.BACKUP_DIR;
  const given = to ?? daily;
  if (!given) {
    throw new Refused(
      "There is no folder for the backup. Set BACKUP_DIR, or say where with --to <folder>.",
    );
  }
  const folder = resolve(given);
  const isDaily = Boolean(daily) && resolve(daily!) === folder;
  // BACKUP_KEEP is about BACKUP_DIR. Another folder can be an archive, and is left as it is.
  const keep =
    asked !== undefined ? Number(asked) : isDaily ? setting.keep : Number.POSITIVE_INFINITY;
  if (!there(database)) {
    throw new Refused(
      `There is no database at ${shownPath(database)}. DATABASE names another file.`,
    );
  }
  if (!existsSync(folder)) {
    if (inProduction()) {
      throw new Refused(`There is no folder ${folder}. Is its disk mounted? Nothing was made.`);
    }
    mkdirSync(folder, { recursive: true });
  }
  const services = serviceIds(doc, readMigrations(root, made_by));
  const made = makeBackup(database, folder, { services, keep });
  const { tables, files, notes } = made.contents;
  console.log(
    `Backup made and checked: ${shownPath(made.file)} (${megabytes(made.size)}, ${tables.length} tables, ${files} stored files).`,
  );
  for (const note of notes) console.log(`Note: ${note}`);
  if (made.removed.length) {
    const why = asked === undefined ? "BACKUP_KEEP" : "--keep";
    console.log(`Removed ${made.removed.length} older: ${keep} are kept. ${why} changes it.`);
  }
  // Where nothing is removed by number, they are in nobody's way.
  if (made.ahead.length && keep !== Number.POSITIVE_INFINITY) {
    const [one] = made.ahead.slice(-1) as [string];
    const many = made.ahead.length > 1;
    console.log(
      `Note: ${made.ahead.length} ${many ? "backups" : "backup"} in this folder ${many ? "have" : "has"} a time that has not come, such as ${basename(one)}. A clock is or was wrong. ${many ? "They are" : "It is"} not among the ${keep} that are kept, and not removed before that day. Remove ${many ? "them" : "it"} yourself if the clock of this machine is right now.`,
    );
  }
  if (isDaily && keep > setting.keep) {
    console.log(
      `Note: the backup that the server makes every day leaves only ${setting.keep} in this folder. To keep ${keep}, set BACKUP_KEEP=${keep} for the server, and start it again.`,
    );
  }
}

const minute = (at: Date) => `${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;
const rows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;

function restore(
  { doc, root, made_by }: Command,
  database: string,
  file: string,
  values: ReturnType<typeof parse>["values"],
): number {
  if (values["skip-events"] && values["send-events"]) {
    throw new WrongUse("--skip-events and --send-events say the opposite of each other.");
  }
  if (values.try && values.confirm !== undefined) {
    throw new WrongUse("--try changes nothing, so it takes no --confirm.");
  }
  const id: string = doc.service.id;
  const production = inProduction();
  const backup = readBackup(file, doc, readMigrations(root, made_by));
  for (const line of about(backup)) console.log(line);
  if (values.try) {
    tryRestore(backup);
    console.log(
      "It can be put back: it was, in a temporary folder that is removed again. Nothing else was changed.",
    );
    return 0;
  }
  const current = readCurrent(database);
  const begun = existsSync(restoringFile(database));
  const skipEvents = values["skip-events"] ?? !(production || values["send-events"]);
  if (values.confirm !== undefined && values.confirm !== id) {
    throw new Refused(`--confirm must be the id of the service, ${id}. Nothing was changed.`);
  }
  // Everything that somebody must decide is said before, and not after.
  if (current) {
    console.log(
      current.rows === null
        ? `This replaces ${database}, which cannot be read: it is damaged, or no database. So it is not known whether a server uses it. Stop it first.`
        : `This replaces ${database} (${rows(current.rows)}, last changed ${minute(current.changed)}). What was stored after the backup is then gone from the app.`,
    );
    console.log("The file there now is kept beside it.");
    if (current.closed.length) {
      console.log(
        `Close these accounts again afterwards, if the backup has them open: ${current.closed.join(", ")}. With: node gen/user.ts close <login>`,
      );
    }
  } else if (begun) console.log("A restore was stopped halfway. This one finishes it.");
  const { waiting, jobs } = backup.contents;
  if (waiting) {
    console.log(
      skipEvents
        ? `${waiting} ${waiting === 1 ? "event" : "events"} waited when the backup was made. They will not be sent.${production ? "" : " To send them from here, add: --send-events"}`
        : `${waiting} ${waiting === 1 ? "event" : "events"} waited when the backup was made, and may have been sent since. They are sent when the server starts. To leave them unsent, add: --skip-events`,
    );
  }
  if (jobs) {
    console.log(
      skipEvents
        ? "What the app does at a time, and has not done since the backup was made, is not done now: each job runs at its next time."
        : "What the app does at a time is done once when the server starts, if its time has passed since the backup was made. It may have been done then. To wait for the next time, add: --skip-events",
    );
  }
  if (current && values.confirm === undefined) {
    console.log(`Nothing was changed. To go on, add: --confirm ${id}`);
    return 1;
  }
  if (!existsSync(dirname(database))) {
    if (production) {
      throw new Refused(
        `There is no folder ${dirname(database)}. Is its disk mounted? Nothing was changed.`,
      );
    }
    mkdirSync(dirname(database), { recursive: true });
  }
  const kept = restoreBackup({ backup, database, current, skipEvents, production });
  console.log(`${database} is now the backup.${kept ? ` What was there is ${kept}.` : ""}`);
  console.log("Everybody must sign in again.");
  return 0;
}

function about({ file, contents, current, compared }: Backup): string[] {
  const { tables, files, notes } = contents;
  const time = statSync(file).mtime;
  return [
    `The backup ${shownPath(file)} is whole: ${tables.map(([name, n]) => `${name} ${n}`).join(", ") || "no tables"}, and ${files} stored files. Written ${minute(time)}.`,
    ...(compared
      ? []
      : ["Note: there is no .sha256 beside it, so it was not compared with how it was written."]),
    ...notes.map((note) => `Note: ${note}`),
    ...(current
      ? []
      : [
          "Note: it is not of this version of the app. Before the server starts: node gen/migrate.ts --status says what happens, and node gen/migrate.ts does it.",
        ]),
  ];
}
