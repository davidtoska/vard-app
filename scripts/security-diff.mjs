// Runs srv diff --fail-on-security-review for every example against a git ref (default origin/main).
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { runDiff } from "../packages/srv-cli/dist/index.js";

const root = join(import.meta.dirname, "..");
const gitRef = process.argv[2] ?? "origin/main";
execFileSync("git", ["rev-parse", "--verify", `${gitRef}^{commit}`], { cwd: root, stdio: "pipe" });
const committed = execFileSync("git", ["ls-tree", "-r", "--name-only", gitRef, "examples"], {
  cwd: root,
  encoding: "utf8",
}).split("\n");

for (const name of readdirSync(join(root, "examples")).sort()) {
  if (!committed.includes(`examples/${name}/dist/srv.json`)) {
    console.log(`${name}: new, nothing to compare with`);
    continue;
  }
  const { result, diff } = runDiff({ gitRef }, join(root, "examples", name, "dist/srv.json"), {
    failOnSecurityReview: true,
  });
  const changes = diff ? diff.dbChanges.length + diff.contractChanges.length : 1;
  console.log(changes > 0 ? `${name}:\n${result.message}` : `${name}: no changes`);
  if (!result.ok) process.exitCode = 1;
}
