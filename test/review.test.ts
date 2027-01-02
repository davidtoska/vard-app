// What waits for a person is never lost: not when a run fails, not when a change is made in
// several steps, and not because nobody read what was printed.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

/** The small app in a folder of its own, generated, and the command with what it says. */
async function withApp(
  work: (app: {
    out: string;
    run: (...args: string[]) => Promise<{ status: number; said: string }>;
    read: (file: string) => string;
    write: (file: string, text: string) => void;
    service: (...changes: [string, string][]) => void;
  }) => Promise<void>,
) {
  // Inside the repository, so that the app finds the packages it imports.
  const out = mkdtempSync(join(root, "test/.new-app-"));
  const run = async (command: string, ...args: string[]) => {
    const { log, error } = console;
    let said = "";
    console.log = console.error = (...line: unknown[]) => {
      said += `${line.join(" ")}\n`;
    };
    try {
      return { status: await main([command, out, ...args]), said };
    } finally {
      Object.assign(console, { log, error });
    }
  };
  const read = (file: string) => readFileSync(join(out, file), "utf8");
  const write = (file: string, text: string) => writeFileSync(join(out, file), text);
  try {
    assert.equal((await run("new")).status, 0);
    const original = read("service.vard.ts");
    /** The service of the small app with these changes, and no others. */
    const service = (...changes: [string, string][]) => {
      let text = original;
      for (const [from, to] of changes) {
        assert.ok(text.includes(from), from);
        text = text.replace(from, to);
      }
      write("service.vard.ts", text);
    };
    await work({ out, run, read, write, service });
  } finally {
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
}

const WIDER: [string, string] = [
  "row: allow.any(allow.owner(), allow.role(",
  "row: allow.any(allow.authenticated(), allow.role(",
];
const ROLE: [string, string] = [
  'roles: ["member", "admin"],',
  'roles: ["member", "admin", "guest"],',
];
/** An enum of this name, used by a field. */
const enumOf = (name: string): [string, string][] => [
  ["import { allow, command,", "import { enumType, allow, command,"],
  ["const Note =", `const Kind = enumType("${name}", ["a"]);\nconst Note =`],
  [
    "done: f.bool().default(false),",
    "done: f.bool().default(false),\n    kind: f.enum(Kind).nullable(),",
  ],
  ["  entities: [Note],", "  types: [Kind],\n  entities: [Note],"],
];
const waiting = (text: string) => JSON.parse(text).waiting.map((c: { code: string }) => c.code);

test("gen is silent while an app is first built, and a person approves the first version", async () => {
  await withApp(async ({ run, read, service }) => {
    assert.equal((await run("gen")).status, 0);
    service(WIDER, ROLE);
    const gen = await run("gen");
    assert.equal(gen.status, 0);
    assert.doesNotMatch(gen.said, /review:|data:/);
    assert.equal((await run("check")).status, 0);

    // The first version is shown as a whole, and is not approved by being shown.
    const before = read("vard-review.json");
    const shown = await run("approve");
    assert.equal(shown.status, 1);
    assert.match(shown.said, /COMMAND_ADDED \/commands\/note\.create/);
    assert.match(shown.said, /ROLE_ADDED[^\n]*\n *"guest"/);
    assert.match(shown.said, /Nothing was approved/);
    assert.equal(read("vard-review.json"), before);
    assert.equal((await run("approve", "--by", " ")).status, 2);
    assert.equal((await run("approve", "--by", "Kari Nordmann")).status, 0);
    assert.equal(JSON.parse(read("vard-review.json")).approved.by, "Kari Nordmann");

    // From then on a change waits.
    service(WIDER);
    assert.doesNotMatch((await run("gen")).said, /review:/);
    service(WIDER, ROLE, ["allow.authenticated(),\n      input", "allow.public(),\n      input"]);
    assert.match(
      (await run("gen")).said,
      /review:[\s\S]*PUBLIC_ACCESS \/commands\/note\.create\/access/,
    );
  });
});

test("what waits is kept when the run fails, over several changes, and until it is approved", async () => {
  await withApp(async ({ run, read, write, service }) => {
    await run("gen");
    await run("approve", "--by", "Kari Nordmann");

    // The screens do not fit the service, so the run fails after the service is generated.
    service(WIDER, [
      '"title", "text", "done"],\n      sort_by',
      '"title", "done"],\n      sort_by',
    ]);
    const failed = await run("gen");
    assert.equal(failed.status, 1);
    assert.match(failed.said, /ACCESS_WIDENED \/entities\/Note\/visibility\/row/);
    assert.deepEqual(waiting(read("vard-review.json")), ["ACCESS_WIDENED"]);

    // The next run goes well, and says it again. So does a later change, and check.
    service(WIDER);
    const next = await run("gen");
    assert.equal(next.status, 0);
    assert.match(next.said, /ACCESS_WIDENED/);
    assert.match(next.said, /npx vard-app approve --by/);
    service(WIDER, ROLE);
    assert.equal((await run("gen")).status, 0);
    assert.deepEqual(waiting(read("vard-review.json")), ["ACCESS_WIDENED", "ROLE_ADDED"]);
    const check = await run("check");
    assert.equal(check.status, 0);
    assert.match(check.said, /ACCESS_WIDENED/);

    // A change that is taken back no longer waits. The other one does.
    service(WIDER);
    await run("gen");
    assert.deepEqual(waiting(read("vard-review.json")), ["ACCESS_WIDENED"]);

    // Only the service that is generated can be approved.
    service(WIDER, ROLE);
    assert.equal((await run("approve", "--by", "Kari Nordmann")).status, 1);
    assert.deepEqual(waiting(read("vard-review.json")), ["ACCESS_WIDENED"]);
    await run("gen");
    assert.equal((await run("approve", "--by", "Kari Nordmann")).status, 0);
    assert.deepEqual(waiting(read("vard-review.json")), []);
    assert.doesNotMatch((await run("gen")).said, /review:/);
    assert.match((await run("approve")).said, /Nothing waits/);

    // A list that was emptied by hand is found, and a file that cannot be read stops the run.
    service(WIDER, ROLE, ["allow.authenticated(),\n      input", "allow.public(),\n      input"]);
    await run("gen");
    const kept = JSON.parse(read("vard-review.json"));
    assert.equal(kept.waiting.length, 1);
    write("vard-review.json", JSON.stringify({ ...kept, waiting: [] }));
    const emptied = await run("check");
    assert.equal(emptied.status, 1);
    assert.match(emptied.said, /not up to date: vard-review\.json/);
    write("vard-review.json", "<<<<<<< HEAD");
    const document = read("vard.json");
    service(WIDER);
    assert.equal((await run("gen")).status, 2);
    assert.equal(read("vard.json"), document);
  });
});

test("an app from before the file was kept loses nothing when it gets a newer vard-app", async () => {
  await withApp(async ({ out, run, read, service }) => {
    await run("gen");
    rmSync(join(out, "vard-review.json"));
    // Nothing is said of what is already there, and everything of what changes from now on.
    assert.equal((await run("check")).status, 1);
    assert.equal(existsSync(join(out, "vard-review.json")), false);
    service(WIDER);
    const { said } = await run("gen");
    assert.match(said, /ACCESS_WIDENED/);
    assert.doesNotMatch(said, /COMMAND_ADDED/);
    assert.deepEqual(waiting(read("vard-review.json")), ["ACCESS_WIDENED"]);
    assert.match((await run("gen")).said, /ACCESS_WIDENED/);
  });
});

test("a name that is taken is refused before anything is written", async () => {
  await withApp(async ({ out, run, read, service }) => {
    // In a new app nothing at all is there afterwards.
    service(...enumOf("Role"));
    const first = await run("gen");
    assert.equal(first.status, 1);
    assert.match(first.said, /Give the enum Role another name in the service, such as "UserRole"/);
    assert.match(first.said, /Nothing was written\./);
    for (const file of ["vard.json", "service.ts", "gen"]) {
      assert.equal(existsSync(join(out, file)), false, file);
    }

    service();
    assert.equal((await run("gen")).status, 0);
    await run("approve", "--by", "Kari Nordmann");
    const before = ["vard.json", "service.ts", "gen/vard.json", "vard-review.json"].map(read);
    service(WIDER, ...enumOf("Role"));
    assert.equal((await run("gen")).status, 1);
    assert.deepEqual(
      ["vard.json", "service.ts", "gen/vard.json", "vard-review.json"].map(read),
      before,
    );
    // With another name, the run that goes well has all there is to approve.
    service(WIDER, ...enumOf("UserRole"));
    const then = await run("gen");
    assert.equal(then.status, 0);
    assert.match(then.said, /ACCESS_WIDENED/);
  });
});

/** The rule that lets an admin see every note, and the small app without it. */
const ADMIN_SEES = 'row: allow.any(allow.owner(), allow.role("admin"))';
const NARROWER: [string, string] = [ADMIN_SEES, "row: allow.owner()"];

test("access that was narrowed and is widened back is a change that waits", async () => {
  await withApp(async ({ run, read, service }) => {
    await run("gen");
    await run("approve", "--by", "Kari Nordmann");
    service(NARROWER);
    const narrowed = await run("gen");
    assert.doesNotMatch(narrowed.said, /review:/);
    assert.match((await run("approve", "--by", "Kari Nordmann")).said, /Nothing waits/);
    assert.equal(JSON.parse(read("vard-review.json")).approved.by, "Kari Nordmann");
    assert.equal((await run("check")).status, 0);

    service();
    const widened = await run("gen");
    assert.match(widened.said, /ACCESS_WIDENED \/entities\/Note\/visibility\/row[\s\S]*admin/);
    assert.match((await run("check")).said, /ACCESS_WIDENED/);
    assert.equal((await run("approve", "--by", "Kari Nordmann")).status, 0);
    assert.doesNotMatch((await run("gen")).said, /review:/);
  });
});

test("what is narrowed while something else waits is not lost, and the other still waits", async () => {
  await withApp(async ({ run, read, service }) => {
    const kiosk = (...clients: string[]): [string, string] => [
      'command("note.create", {',
      `command("note.create", {\n      clients: [${clients.map((c) => `"${c}"`).join(", ")}],`,
    ];
    const more: [string, string] = [
      "  clients: {",
      '  clients: {\n    kiosk: { label: "Kiosk", auth: "session", actor_kind: "user" },\n    phone: { label: "Phone", auth: "session", actor_kind: "user" },',
    ];
    service(more, kiosk("web", "kiosk"));
    assert.equal((await run("gen")).status, 0);
    await run("approve", "--by", "Kari Nordmann");

    // A role waits, and so does a client of a command that another client is taken from.
    service(more, kiosk("web", "phone"), ROLE, NARROWER);
    await run("gen");
    assert.deepEqual(waiting(read("vard-review.json")), ["ROLE_ADDED", "CLIENT_ADDED"]);
    const kept = read("vard-review.json");
    // Another gen finds nothing more to change in the file.
    assert.equal((await run("check")).status, 0);
    await run("gen");
    assert.equal(read("vard-review.json"), kept);

    service(more, kiosk("web", "phone", "kiosk"), ROLE);
    const { said } = await run("gen");
    assert.match(said, /ACCESS_WIDENED \/entities\/Note\/visibility\/row/);
    assert.match(said, /CLIENT_ADDED[^\n]*\n *"kiosk"/);
    assert.match(said, /CLIENT_ADDED[^\n]*\n *"phone"/);
    assert.match(said, /ROLE_ADDED/);
  });
});
