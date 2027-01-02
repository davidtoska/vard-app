// What waits for a person is never lost: not when a run fails, not when a change is made in
// several steps, and not because nobody read what was printed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { allow, compile, defineService, diff, entity, f, view } from "vard-spec";
import { main } from "../src/cli.ts";
import { approvedBy, type Change, type Diff, withService } from "../src/review.ts";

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
  ["const Note =", `const Kind = enumType("${name}", ["a"]);\nconst Note =`],
  [
    "done: f.bool().default(false),",
    "done: f.bool().default(false),\n    kind: f.enum(Kind).nullable(),",
  ],
  ["  types: [UserRole],", "  types: [UserRole, Kind],"],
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
    // Such an app has neither the file nor what says in gen/ that there is one.
    rmSync(join(out, "vard-review.json"));
    rmSync(join(out, "gen/review-kept.txt"), { force: true });
    // Nothing is said of what is already there, and everything of what changes from now on.
    assert.equal((await run("check")).status, 1);
    assert.equal(existsSync(join(out, "vard-review.json")), false);
    service(WIDER);
    const { said } = await run("gen");
    assert.match(said, /from before vard-app kept vard-review\.json/);
    assert.match(said, /ACCESS_WIDENED/);
    assert.doesNotMatch(said, /COMMAND_ADDED/);
    assert.deepEqual(waiting(read("vard-review.json")), ["ACCESS_WIDENED"]);
    assert.match((await run("gen")).said, /ACCESS_WIDENED/);
  });
});

test("an app from before is told where the steps are, and which lists come in another order", async () => {
  await withApp(async ({ out, run, service }) => {
    service(['sort_by: ["name", "email"]', 'sort_by: ["name", "role"]']);
    const fresh = await run("gen");
    assert.equal(fresh.status, 0, fresh.said);
    assert.doesNotMatch(fresh.said, /older vard-app/);
    rmSync(join(out, "vard-review.json"));
    rmSync(join(out, "gen/review-kept.txt"));
    const first = await run("gen");
    assert.match(first.said, /older vard-app\. .*node_modules\/vard-app\/docs\/upgrading\.md/);
    assert.match(first.said, /sorted by an enum .*: user\.\w+ \(role\)/);
    // It is said once, when the version is new.
    assert.doesNotMatch((await run("gen")).said, /older vard-app/);
  });
});

test("gen writes nothing with libraries that are not those of this version, and says what to run", async () => {
  await withApp(async ({ out, run }) => {
    const put = (name: string, version: string) => {
      mkdirSync(join(out, "node_modules", name), { recursive: true });
      writeFileSync(
        join(out, "node_modules", name, "package.json"),
        JSON.stringify({ name, version, main: "index.js" }),
      );
    };
    put("vard-format", "0.0.1");
    put("vard-ui-spec", "0.0.2");
    for (const command of ["gen", "check"]) {
      const { status, said } = await run(command);
      assert.equal(status, 1);
      assert.match(
        said,
        /vard-format is 0\.0\.1, and must be \d+\.\d+\.\d+; vard-ui-spec is 0\.0\.2/,
      );
      assert.match(
        said,
        /\n {2}npm install "vard-format@github:davidtoska\/vard-format#v[\d.]+"\n/,
      );
      assert.match(
        said,
        /\n {2}npm install -D "vard-ui-spec@github:davidtoska\/vard-ui-spec#v[\d.]+"\n/,
      );
      assert.doesNotMatch(said, /vard-spec@/);
    }
    assert.equal(existsSync(join(out, "gen")), false);
  });
});

test("a person can approve an app from before the file was kept, also when nothing has changed", async () => {
  await withApp(async ({ out, run, read }) => {
    await run("gen");
    rmSync(join(out, "vard-review.json"));
    rmSync(join(out, "gen/review-kept.txt"), { force: true });
    assert.equal((await run("gen")).status, 0);
    const before = read("vard-review.json");
    assert.deepEqual([JSON.parse(before).approved, waiting(before)], [null, []]);

    // All of it is shown, since the name is for all of it.
    const shown = await run("approve");
    assert.equal(shown.status, 1);
    assert.match(shown.said, /No person has approved this service/);
    assert.match(
      shown.said,
      /note\.setDone, through web \(user\)\n *who: target\.created_by_id = actor\.id/,
    );
    assert.match(shown.said, /Nothing was approved/);
    assert.equal(read("vard-review.json"), before);
    assert.equal((await run("approve", "--by", "Kari Nordmann")).status, 0);
    assert.equal(JSON.parse(read("vard-review.json")).approved.by, "Kari Nordmann");
    assert.match((await run("approve")).said, /Nothing waits/);
  });
});

test("the first version is shown with every rule, and who each field is for", async () => {
  await withApp(async ({ run, service }) => {
    service(SECRET, [
      'open: ["version", "title", "text", "done"],',
      'open: ["version", "title", "done"],\n    fields: { text: allow.role("admin") },',
    ]);
    assert.equal((await run("gen")).status, 0);
    const { said } = await run("approve");
    const part = (from: string) => said.slice(said.indexOf(from)).split("\n");
    assert.deepEqual(part("    Note\n").slice(0, 7), [
      "    Note",
      "      who: row.created_by_id = actor.id",
      '      who: actor.role = "admin"',
      "      everyone who sees the row sees: version, title, done",
      "      text is seen by fewer",
      '        who: actor.role = "admin"',
      "      nobody sees: secret",
    ]);
    assert.deepEqual(part("    user.setRole, ").slice(0, 4), [
      "    user.setRole, through web (user)",
      '      who: actor.role = "admin"',
      "      but never when: target.id = actor.id",
      "      changes User: role",
    ]);
    assert.match(said, /note\.list: Note rows, through web \(user\)/);
  });
});

test("when only the screens do not fit, it is not said that nothing was written", async () => {
  await withApp(async ({ out, service }) => {
    service(['"title", "text", "done"],\n      sort_by', '"title", "done"],\n      sort_by']);
    const args = [join(root, "src/bin.ts"), "gen", out];
    const { status, stderr } = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.equal(status, 1);
    assert.match(stderr, /error\(s\)\. Nothing was written of the screens\./);
    assert.doesNotMatch(stderr, /Nothing was written\./);
    assert.match(stderr, /The service was generated, and the screens were not/);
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
    service(WIDER, ...enumOf("NoteKind"));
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

/** The body of a note as a field that nobody reads over the service, or as one that is open. */
const SECRET: [string, string] = [
  "done: f.bool().default(false),",
  "done: f.bool().default(false),\n    secret: f.string().nullable(),",
];
const SHOWN: [string, string] = [
  "done: f.bool().default(false),",
  "done: f.bool().default(false),\n    shown: f.string().nullable(),",
];
const BOTH: [string, string] = [
  "done: f.bool().default(false),",
  "done: f.bool().default(false),\n    secret: f.string().nullable(),\n    shown: f.string().nullable(),",
];
const OPEN: [string, string] = [
  'open: ["version", "title", "text", "done"',
  'open: ["shown", "version", "title", "text", "done"',
];

test("a hidden field that is replaced by an open one waits, in one gen or in several", async () => {
  await withApp(async ({ run, read, service }) => {
    const replaced =
      /ACCESS_WIDENED[^\n]*visibility\/open\n *"shown" is new, and is open[^\n]*"secret"/;
    const approve = () => run("approve", "--by", "Kari Nordmann");
    service(SECRET);
    await run("gen");
    await approve();
    // In one gen.
    service(SHOWN, OPEN);
    assert.match((await run("gen")).said, replaced);
    const atOnce = waiting(read("vard-review.json"));

    // The new one first, which is nothing to approve, and then the old one goes.
    service(SECRET);
    await run("gen");
    await approve();
    service(BOTH, OPEN);
    assert.doesNotMatch((await run("gen")).said, /review:/);
    service(SHOWN, OPEN);
    assert.match((await run("gen")).said, replaced);
    assert.deepEqual(waiting(read("vard-review.json")).sort(), atOnce.sort());
    // It is kept, and is said again until a person has approved it.
    const kept = read("vard-review.json");
    assert.equal((await run("check")).status, 0);
    assert.match((await run("gen")).said, replaced);
    assert.equal(read("vard-review.json"), kept);
    await approve();
    assert.doesNotMatch((await run("gen")).said, /review:|data:/);

    // A person who has approved the two side by side is not asked when one of them goes.
    service(BOTH);
    await run("gen");
    service(BOTH, OPEN);
    await run("gen");
    await approve();
    service(SHOWN, OPEN);
    assert.doesNotMatch((await run("gen")).said, /review:/);
  });
});

test("a hidden field that nobody approved yet, and that an open one replaces, waits too", async () => {
  await withApp(async ({ run, service }) => {
    await run("gen");
    await run("approve", "--by", "Kari Nordmann");
    for (const changes of [[SECRET], [BOTH, OPEN]]) {
      service(...changes);
      assert.doesNotMatch((await run("gen")).said, /review:/);
    }
    service(SHOWN, OPEN);
    assert.match((await run("gen")).said, /"shown" is new, and is open[^\n]*"secret"/);
  });
});

test("what is taken out and put back as something wider waits", async () => {
  await withApp(async ({ run, read, service }) => {
    const clients = (kind: string): [string, string] => [
      "  clients: {",
      `  clients: {\n    kiosk: { label: "Kiosk", auth: "session", actor_kind: "${kind}" },`,
    ];
    service(clients("user"));
    await run("gen");
    await run("approve", "--by", "Kari Nordmann");
    service();
    assert.doesNotMatch((await run("gen")).said, /review:/);
    service(clients("service"));
    assert.match((await run("gen")).said, /review:[\s\S]*CHANGED \/clients\/kiosk\/actor_kind/);
    assert.equal((await run("check")).status, 0);
    // Taken back to what was approved, it waits no longer.
    service(clients("user"));
    assert.doesNotMatch((await run("gen")).said, /review:/);
    assert.deepEqual(waiting(read("vard-review.json")), []);
  });
});

test("a review that is gone approves nothing, and says so", async () => {
  await withApp(async ({ out, run, read, write, service }) => {
    await run("gen");
    await run("approve", "--by", "Kari Nordmann");
    service(WIDER);
    await run("gen");
    const lost = read("vard-review.json");
    const said = /vard-review\.json was missing, and this app has had one[\s\S]*git checkout/;

    // What waited still waits, with everything else that was approved in the file.
    rmSync(join(out, "vard-review.json"));
    const check = await run("check");
    assert.equal(check.status, 1);
    assert.match(check.said, said);
    assert.equal(existsSync(join(out, "vard-review.json")), false);
    const gen = await run("gen");
    assert.match(gen.said, said);
    assert.match(gen.said, /COMMAND_ADDED \/commands\/note\.create/);
    assert.equal(JSON.parse(read("vard-review.json")).approved, null);
    assert.equal((await run("check")).status, 0);

    // It is said until the file is back, or a person has approved all of it.
    assert.match((await run("gen")).said, said);
    const shown = await run("approve");
    assert.equal(shown.status, 1);
    assert.match(shown.said, said);
    write("vard-review.json", lost);
    const back = await run("gen");
    assert.doesNotMatch(back.said, said);
    assert.match(back.said, /ACCESS_WIDENED/);
    assert.equal(read("vard-review.json"), lost);

    rmSync(join(out, "vard-review.json"));
    // Nor is anything approved when gen/ goes with it, or is written from the document alone.
    rmSync(join(out, "gen"), { recursive: true });
    assert.match((await run("check")).said, said);
    await run("gen");
    rmSync(join(out, "vard-review.json"));
    assert.equal(
      await main([
        "generate",
        join(out, "vard.json"),
        "--ui",
        join(out, "vard-ui.json"),
        "--check",
      ]),
      0,
    );
    await main(["generate", join(out, "vard.json"), "--ui", join(out, "vard-ui.json")]);
    assert.match((await run("gen")).said, said);
    assert.equal((await run("approve", "--by", "Kari Nordmann")).status, 0);
    assert.doesNotMatch((await run("gen")).said, /review:|was missing/);
  });
});

test("a new command and a field that takes the place of another are shown with their rules", async () => {
  await withApp(async ({ run, service }) => {
    const field = (name: string, rule: string): [string, string][] => [
      [
        "done: f.bool().default(false),",
        `done: f.bool().default(false),\n    ${name}: f.string().nullable(),`,
      ],
      [
        'open: ["version", "title", "text", "done"],',
        `open: ["version", "title", "text", "done"],\n    fields: { ${name}: ${rule} },`,
      ],
    ];
    service(...field("internal_note", 'allow.role("admin")'));
    await run("gen");
    await run("approve", "--by", "Kari Nordmann");
    service(...field("remark", 'allow.any(allow.role("admin"), allow.role("member"))'), [
      '    command("note.delete", {',
      `    command("note.remove", {
      access: allow.authenticated(),
      input: { note_id: f.ref(Note) },
      target: { entity: Note, by: "note_id", allow_hidden: true },
      writes: [write.delete(Note)],
    }),
    command("note.delete", {`,
    ]);
    await run("gen");
    const shown = await run("approve");
    assert.equal(shown.status, 1);
    assert.match(
      shown.said,
      /COMMAND_ADDED \/commands\/note\.remove\n.*\n +Who can run it, through web \(user\):\n +who: [^\n]+\n +also for a Note that the caller cannot see\n +deletes Note\n/,
    );
    assert.match(
      shown.said,
      /Who sees "remark" now:\n +who: [^\n]*"admin"\n +who: [^\n]*"member"\n/,
    );
    assert.match(shown.said, /Who saw "internal_note" before:\n +who: [^\n]*"admin"\n +[A-Z]/);
    // What is not asked about is not said again.
    assert.doesNotMatch(shown.said, /note\.setDone/);
  });
});

test("a service that cannot be compared is shown as a whole, and not only said to be different", async () => {
  await withApp(async ({ run, service, read, write }) => {
    service();
    await run("gen");
    await run("approve", "--by", "Kari Nordmann");
    service(['row: allow.any(allow.owner(), allow.role("admin")),', "row: allow.authenticated(),"]);
    // A service that the language stops at, whatever it is that it cannot read.
    const review = JSON.parse(read("vard-review.json"));
    review.service.entities.Note.visibility = null;
    write("vard-review.json", JSON.stringify(review));
    assert.match((await run("gen")).said, /NOT_COMPARED[\s\S]*npx vard-app approve/);
    const shown = await run("approve");
    assert.equal(shown.status, 1);
    assert.match(shown.said, /NOT_COMPARED[\s\S]*this is all of the service as it is now/);
    assert.match(shown.said, /\n {4}Note\n {6}who: [^\n]+\n {6}everyone who sees the row sees/);
    assert.match(shown.said, /Who can do what:\n[\s\S]*note\.delete/);
  });
});

test("access that is widened together with another type of a field with limits is shown", async () => {
  const cost = (type: string): [string, string] => [
    "done: f.bool().default(false),",
    `done: f.bool().default(false),\n    cost: ${type}.nullable(),`,
  ];
  const all: [string, string] = [
    'row: allow.any(allow.owner(), allow.role("admin")),',
    "row: allow.authenticated(),",
  ];
  const types = ["f.int().min(1).max(100)", 'f.decimal(2).min("2").max("50")'];
  for (const [before, after] of [types, [...types].reverse()]) {
    await withApp(async ({ run, service, read }) => {
      service(cost(before!));
      await run("gen");
      await run("approve", "--by", "Kari Nordmann");
      service(cost(after!), all);
      const codes = (said: string) => {
        assert.match(said, /ACCESS_WIDENED \/entities\/Note\/visibility\/row/);
        assert.match(said, /\/entities\/Note\/fields\/cost/);
        assert.doesNotMatch(said, /NOT_COMPARED|this is all of the service/);
      };
      codes((await run("gen")).said);
      assert.ok(waiting(read("vard-review.json")).includes("ACCESS_WIDENED"));
      const shown = await run("approve");
      assert.equal(shown.status, 1);
      codes(shown.said);
    });
  }
});

test("git knows that an app has had a review, also when nothing in the app does", async () => {
  await withApp(async ({ out, run }) => {
    const git = (...args: string[]) =>
      assert.equal(spawnSync("git", args, { cwd: out, stdio: "ignore" }).status, 0, args.join(" "));
    await run("gen");
    git("init");
    git("add", "vard-review.json");
    git(
      "-c",
      "user.name=a",
      "-c",
      "user.email=a@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "a",
    );
    for (const file of ["vard-review.json", "gen/review-kept.txt"])
      rmSync(join(out, file), { force: true });
    assert.match((await run("gen")).said, /vard-review\.json was missing/);
  });
});

/** One of the services that the test below goes between. */
function variant({ row = "owner", fields = {} as Record<string, string>, kind = "", sees = "" }) {
  const rows = { owner: allow.owner(), all: allow.authenticated() }[row]!;
  const Note = entity("Note", {
    fields: {
      title: f.string(),
      ...Object.fromEntries(Object.keys(fields).map((name) => [name, f.string().nullable()])),
    },
    visibility: {
      row: rows,
      open: ["title", ...Object.keys(fields).filter((name) => fields[name] === "open")] as any,
    },
  });
  const web = { label: "Web", auth: "session", actor_kind: "user" } as const;
  return compile(
    defineService({
      service: { id: "small", name: "Small", version: "1.0.0" },
      clients: {
        web: { ...web, default_exposed: true },
        ...(kind ? { kiosk: { ...web, actor_kind: kind as "user" } } : {}),
      },
      roles: ["member"],
      entities: [Note],
      views: sees
        ? [view("note.list", { from: Note, clients: sees.split(" ") as any, fields: ["id"] })]
        : [],
      commands: [],
    }),
  ) as Record<string, any>;
}

test("whatever steps a change is made in, all that waits in one gen waits", () => {
  const services = [
    variant({}),
    variant({ row: "all" }),
    variant({ fields: { secret: "hidden" } }),
    variant({ fields: { secret: "hidden", shown: "open" } }),
    variant({ fields: { shown: "open" } }),
    variant({ kind: "user", sees: "web kiosk" }),
    variant({ kind: "service", sees: "web kiosk" }),
  ];
  const names = (review: { waiting: Change[] }) =>
    review.waiting
      .filter((c) => c.level === "review")
      .map((c) => `${c.code} ${c.path} ${/^"[^"]*"/.exec(c.message)?.[0] ?? ""}`);
  const gen = (review: any, now: object) => withService(review, diff as Diff, now);
  for (const from of services) {
    const start = approvedBy(from, "Kari Nordmann");
    for (const one of services) {
      for (const two of services) {
        const between = gen(gen(start, one), two);
        for (const to of services) {
          const many = gen(between, to);
          const missing = names(gen(start, to)).filter((name) => !names(many).includes(name));
          assert.deepEqual(missing, []);
          // Another gen of the same service changes nothing.
          assert.deepEqual(gen(many, to), many);
        }
      }
    }
  }
});
