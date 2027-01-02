// The screens as "npm run build" makes them. What is right in the source, and in development, can
// be lost there: the build writes the style sheet again for the browsers it is set to.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { lookNotes, writeApp } from "../src/cli.ts";
import { generate } from "../src/generate.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const fixture = (file: string) =>
  JSON.parse(readFileSync(join(root, "test/fixtures/tasks", file), "utf8"));

/** Builds the screens of an app in the folder, and gives the style sheet of the page. */
function built(out: string): string {
  const vite = join(root, "node_modules/vite/bin/vite.js");
  const run = spawnSync(process.execPath, [vite, "build"], { cwd: out, encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const assets = join(out, "dist/web/assets");
  return readdirSync(assets)
    .filter((file) => file.endsWith(".css"))
    .map((file) => readFileSync(join(assets, file), "utf8"))
    .join("\n");
}

/** Takes the style sheet apart: what is inside `@supports` for light-dark(), and the rest. */
function native(css: string): { inside: string; rest: string } {
  let inside = "";
  let rest = css;
  for (;;) {
    const at = rest.search(/@supports \(color:\s*light-dark/);
    if (at < 0) return { inside, rest };
    let end = rest.indexOf("{", at) + 1;
    for (let open = 1; open > 0; end++) open += { "{": 1, "}": -1 }[rest[end]!] ?? 0;
    inside += rest.slice(at, end);
    rest = rest.slice(0, at) + rest.slice(end);
  }
}

test("the built screens keep every colour, in an app from before too", () => {
  // Inside the repository, so that the app finds the packages it imports.
  const out = mkdtempSync(join(root, "test/.new-app-"));
  try {
    writeApp(out, generate(fixture("vard.json"), { scaffold: true, ui: fixture("vard-ui.json") }));
    const source = readFileSync(join(root, "ui-react/ui.css"), "utf8");
    const colours = [...source.matchAll(/^ {2}(--vui-[\w-]+): light-dark\(/gm)].map((m) => m[1]!);
    assert.ok(colours.length >= 11, colours.join());
    // The colours of the app itself are in its own file, which vard-app never writes again.
    const styles = join(out, "web/styles.css");
    writeFileSync(
      styles,
      `${readFileSync(styles, "utf8")}\n:root { --vui-primary: light-dark(#112233, #aabbcc); }\n`,
    );

    // A new app: nothing is rewritten.
    const now = built(out);
    assert.doesNotMatch(now, /var\(--lightningcss-/);
    assert.match(now, /--vui-primary:light-dark\(#123,#abc\)/);

    // An app from before has a vite.config.ts that says nothing about the browsers, and gets only
    // what is in gen/. Its build rewrites light-dark(a, b) to two variables.
    const config = join(out, "vite.config.ts");
    const text = readFileSync(config, "utf8");
    const old = text.replace(/^ *\/\/.*\n(?= *(?:\/\/|cssTarget))|^ *cssTarget:.*\n/gm, "");
    assert.notEqual(old, text);
    assert.doesNotMatch(old, /cssTarget/);
    writeFileSync(config, old);
    const { inside, rest } = native(built(out));
    for (const name of colours) {
      assert.match(inside, new RegExp(`${name}:light-dark\\(#[0-9a-f]+,#[0-9a-f]+\\)`), name);
    }
    assert.doesNotMatch(inside, /var\(--lightningcss-/);
    // What was rewritten, as the colour of the app, has the two variables it reads: one of them
    // is empty in the light, and the other in the dark.
    assert.match(
      rest,
      /--vui-primary:var\(--lightningcss-light,#123\)\s?var\(--lightningcss-dark,#abc\)/,
    );
    const [light, dark] = rest.split(/@media \(prefers-color-scheme:\s*dark\)/);
    assert.match(light!, /--lightningcss-light:initial;--lightningcss-dark: ?[;}]/);
    assert.match(dark!, /^\{[^}]*--lightningcss-light: ?;--lightningcss-dark:initial\}/);
  } finally {
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("an app whose own two colours cannot follow a fixed look is told the line to add", () => {
  const out = mkdtempSync(join(root, "test/.new-app-"));
  try {
    writeApp(out, generate(fixture("vard.json"), { scaffold: true, ui: fixture("vard-ui.json") }));
    const styles = join(out, "web/styles.css");
    const config = join(out, "vite.config.ts");
    const own = ":root { --vui-scheme: light; --vui-primary: light-dark(#112233, #aabbcc); }\n";
    writeFileSync(styles, own);
    assert.deepEqual(lookNotes(out), []);
    writeFileSync(config, readFileSync(config, "utf8").replace(/^ *cssTarget:.*\n/gm, ""));
    assert.match(lookNotes(out).join(), /vite\.config\.ts.*cssTarget: \["chrome123"/);
    // Following the system works without the line, and a comment is no colour.
    writeFileSync(styles, own.replace("--vui-scheme: light; ", ""));
    assert.deepEqual(lookNotes(out), []);
    writeFileSync(styles, `/* ${own} */\n`);
    assert.deepEqual(lookNotes(out), []);
  } finally {
    rmSync(out, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});
