// What scripts/release-check.ts looks at before a tag is made, and when one is pushed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { releaseProblems } from "../scripts/release-check.ts";

const HASH = "10c2729b809684f4e11a3a04dce029b7408c61b7";
const NAMES = ["vard-format", "vard-spec", "vard-ui-format", "vard-ui-spec"];
const pin = (name: string, tag = "v0.9.0") => `github:davidtoska/${name}#${tag}`;

test("a release is refused when its tag, its version or its libraries do not agree", () => {
  const dir = mkdtempSync(join(tmpdir(), "vard-release-"));
  const root = join(dir, "app");
  const write = (path: string, text: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const git = (...args: string[]) => {
    const who = [
      "-c",
      "user.name=a",
      "-c",
      "user.email=a@example.com",
      "-c",
      "core.autocrlf=false",
    ];
    const done = spawnSync("git", [...who, ...args], { cwd: root, encoding: "utf8" });
    assert.equal(done.status, 0, done.stderr);
  };
  const manifest = (version: string, change: Record<string, string> = {}) =>
    write(
      "package.json",
      JSON.stringify({
        version,
        dependencies: { ...Object.fromEntries(NAMES.map((name) => [name, pin(name)])), ...change },
      }),
    );
  const commit = () => {
    git("add", ".");
    git("commit", "-qm", "x");
  };
  try {
    mkdirSync(root);
    git("init", "-q", "--bare", join(dir, "github.git"));
    git("init", "-q");
    git("remote", "add", "origin", join(dir, "github.git"));
    write(".gitignore", "node_modules/\n");
    manifest("0.9.0");
    for (const name of NAMES) {
      const dependencies = name === "vard-spec" ? { "vard-format": pin("vard-format") } : {};
      const its = { version: "0.9.0", dependencies };
      write(`node_modules/${name}/package.json`, JSON.stringify(its));
    }
    write(
      "README.md",
      NAMES.map((name) => `| [${name}](https://github.com/davidtoska/${name}) \`v0.9.0\` |`).join(
        "\n",
      ),
    );
    const at = `https://codeload.github.com/davidtoska/vard-spec/tar.gz/${HASH}`;
    const lock = `${NAMES.map((name) => `specifier: ${pin(name)}\n`).join("")}${at}\n`;
    write("pnpm-lock.yaml", lock);
    write("pnpm-workspace.yaml", `onlyBuiltDependencies:\n  - "vard-spec@${at}"\n`);
    commit();

    // Before the tag is there, and when it is, also as one with a message.
    assert.deepEqual(releaseProblems(root), []);

    // A link to a checkout says the version of the tag, and can have other code.
    const installed = join(root, "node_modules/vard-format");
    renameSync(installed, join(dir, "checkout"));
    symlinkSync(join(dir, "checkout"), installed, "junction");
    const linked = releaseProblems(root);
    assert.equal(linked.length, 1);
    assert.match(linked[0]!, /^vard-format is a link to .*, and not the tag v0\.9\.0/);
    rmSync(installed);
    renameSync(join(dir, "checkout"), installed);

    git("tag", "-a", "v0.9.0", "-m", "x");
    git("push", "-q", "origin", "v0.9.0");
    assert.deepEqual(releaseProblems(root, "v0.9.0"), []);
    assert.match(releaseProblems(root, "v1.0.0").join(), /^The tag is v1\.0\.0, and the version/);

    // The next commit still says the version that is released: new apps would get the old one.
    write("new.ts", "");
    assert.match(releaseProblems(root).join(), /^There is something here that is not committed/);
    commit();
    const [here, there, ...rest] = releaseProblems(root);
    assert.match(here!, /^There is a tag v0\.9\.0 here already/);
    assert.match(there!, /^There is a tag v0\.9\.0 on GitHub already/);
    assert.deepEqual(rest, []);
    git("tag", "-d", "v0.9.0");
    assert.equal(releaseProblems(root).length, 1);

    // A library that was moved in one place, and not in the others.
    manifest("0.10.0", { "vard-format": pin("vard-format", "v0.10.0") });
    write("pnpm-lock.yaml", lock.replace(HASH, "0".repeat(40)));
    commit();
    const found = releaseProblems(root);
    for (const [i, pattern] of [
      /^pnpm-lock\.yaml does not have github:davidtoska\/vard-format#v0\.10\.0/,
      /^vard-format is pinned to v0\.10\.0, and the one that is installed.*says it is 0\.9\.0/,
      /^The table of libraries in README\.md does not say vard-format `v0\.10\.0`/,
      /^vard-spec is built on github:davidtoska\/vard-format#v0\.9\.0/,
      /^pnpm-workspace\.yaml lets vard-spec be built at 10c2729/,
    ].entries()) {
      assert.match(found[i] ?? "", pattern);
    }
    assert.equal(found.length, 5, found.join("\n"));
    manifest("0.10.0", { "vard-format": "github:davidtoska/vard-format" });
    assert.match(releaseProblems(root).join("\n"), /vard-format is .* and must be a tag of it/);
  } finally {
    rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 100 });
  }
});
