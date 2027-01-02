// Whether this commit can be the release that package.json says it is: pnpm release:check before
// the tag is made, and with the name of the tag in the CI of the tag.
//
// A new app is pinned to the tag `v` and the version in package.json, and to the tags of the
// libraries there. When the tag is missing, or is of another commit, every new app gets another
// vard-app than the one that made it, and nothing else says so.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const LIBRARIES = ["vard-format", "vard-spec", "vard-ui-format", "vard-ui-spec"];

/** What is in the way of the release, and nothing when it can be made. `tag` is the one made. */
export function releaseProblems(root: string, tag?: string): string[] {
  const problems: string[] = [];
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const { version, dependencies } = JSON.parse(read("package.json"));
  const own = `v${version}`;

  // --- The tag ------------------------------------------------------------------------------------
  if (tag !== undefined && tag !== own) {
    problems.push(
      `The tag is ${tag}, and the version in package.json is ${version}. A tag is never moved: set the version, run "pnpm gen", commit, and make the tag ${own} on that commit.`,
    );
  }
  const head = git("rev-parse", "HEAD").stdout.trim();
  const local = git("rev-parse", "--verify", "--quiet", `refs/tags/${own}^{commit}`).stdout.trim();
  const asked = git("ls-remote", "--tags", "origin", `refs/tags/${own}`, `refs/tags/${own}^{}`);
  if (asked.status !== 0) {
    problems.push(`The tags on GitHub could not be read: ${asked.stderr.trim()}`);
  }
  // A tag with a message is an object of its own, and its commit is on the line with ^{}.
  const lines = asked.stdout.split("\n").filter(Boolean).sort();
  const remote = (lines.find((line) => line.endsWith("^{}")) ?? lines[0])?.split("\t")[0];
  for (const [where, commit] of [
    ["here", local],
    ["on GitHub", remote],
  ] as const) {
    if (commit && commit !== head) {
      problems.push(
        `There is a tag ${own} ${where} already, of the commit ${commit.slice(0, 7)}, and this is ${head.slice(0, 7)}. Give package.json a version that is not released.`,
      );
    }
  }
  if (git("status", "--porcelain").stdout.trim() !== "") {
    problems.push("There is something here that is not committed, and a tag would not have it.");
  }

  // --- The libraries ------------------------------------------------------------------------------
  const readme = read("README.md");
  const lock = read("pnpm-lock.yaml");
  for (const name of LIBRARIES) {
    const pin: string = dependencies[name] ?? "";
    const pinned = /^github:davidtoska\/[\w-]+#(v\d+\.\d+\.\d+)$/.exec(pin)?.[1];
    if (!pinned) {
      problems.push(`${name} is ${pin || "not there"} in package.json, and must be a tag of it.`);
      continue;
    }
    if (!lock.includes(`specifier: ${pin}\n`)) {
      problems.push(`pnpm-lock.yaml does not have ${pin}. Run "pnpm install".`);
    }
    const installed = JSON.parse(read(`node_modules/${name}/package.json`));
    if (`v${installed.version}` !== pinned) {
      problems.push(
        `${name} is pinned to ${pinned}, and the one that is installed, and was tested, says it is ${installed.version}.`,
      );
    }
    // A link to a checkout can have the version of the tag, and other code than the tag.
    const at = realpathSync(join(root, "node_modules", name));
    if (!at.startsWith(realpathSync(join(root, "node_modules")) + sep)) {
      problems.push(
        `${name} is a link to ${at}, and not the tag ${pinned}. Run "pnpm install", and "pnpm check" again.`,
      );
    }
    // Two versions of one library in an app do not know each other's types.
    for (const [other, its] of Object.entries<string>(installed.dependencies ?? {})) {
      if (LIBRARIES.includes(other) && its !== dependencies[other]) {
        problems.push(`${name} is built on ${its}, and package.json has ${dependencies[other]}.`);
      }
    }
    if (!readme.includes(`[${name}](https://github.com/davidtoska/${name}) \`${pinned}\``)) {
      problems.push(`The table of libraries in README.md does not say ${name} \`${pinned}\`.`);
    }
  }
  for (const [, name, commit] of read("pnpm-workspace.yaml").matchAll(
    /"([\w-]+)@https:[^"]*\/([0-9a-f]{40})"/g,
  )) {
    if (!lock.includes(`/${name}/tar.gz/${commit}`)) {
      problems.push(
        `pnpm-workspace.yaml lets ${name} be built at ${commit!.slice(0, 7)}, and pnpm-lock.yaml has another commit of it.`,
      );
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const problems = releaseProblems(root, process.argv[2]);
  for (const problem of problems) console.error(`FAIL  ${problem}`);
  if (!problems.length) console.log("This commit can be the release.");
  process.exitCode = problems.length ? 1 : 0;
}
