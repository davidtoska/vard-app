// Checks that every committed dist/srv.json and gen/ is what the spec and the emitters give now.
// With --write it regenerates them instead.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { runBuild, runGen } from "../packages/srv-cli/dist/index.js";

const root = join(import.meta.dirname, "..");
const write = process.argv.includes("--write");
const tmp = mkdtempSync(join(tmpdir(), "srv-verify-"));
const problems = [];

const filesIn = (dir) =>
  new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .map((path) => [relative(dir, path).replaceAll("\\", "/"), readFileSync(path, "utf8")]),
  );

for (const name of readdirSync(join(root, "examples")).sort()) {
  const dir = join(root, "examples", name);
  const target = write ? dir : join(tmp, name);
  const json = join(target, "dist/srv.json");
  const { result } = await runBuild(join(dir, "spec/service.spec.ts"), json);
  const generated = result.ok ? runGen(json, join(target, "gen"), "sqlite") : result;
  if (!generated.ok) {
    problems.push(`${name}: ${generated.message}`);
    continue;
  }
  if (write) continue;
  if (readFileSync(json, "utf8") !== readFileSync(join(dir, "dist/srv.json"), "utf8")) {
    problems.push(`${name}: dist/srv.json is out of date`);
  }
  const fresh = filesIn(join(target, "gen"));
  const committed = filesIn(join(dir, "gen"));
  for (const rel of new Set([...fresh.keys(), ...committed.keys()])) {
    if (fresh.get(rel) !== committed.get(rel)) problems.push(`${name}: gen/${rel} is out of date`);
  }
}

rmSync(tmp, { recursive: true, force: true });
if (problems.length > 0) {
  console.error(`${problems.join("\n")}\nRun "pnpm gen:all" and review the diff.`);
  process.exitCode = 1;
}
