// Writes vard-ui-format and vard-ui-spec as two repositories of their own, side by side in a
// folder, and runs the checks of each there. It shows that neither needs anything from this
// repository, and it is how they are moved out.
//
//   node scripts/ui-standalone.ts <folder>            an override makes vard-ui-spec read the format from the folder beside it
//   node scripts/ui-standalone.ts <folder> --release  no override, and nothing is run: the tag must be on GitHub first
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const [folder, ...flags] = process.argv.slice(2);
if (!folder || folder.startsWith("--")) {
  console.error("usage: node scripts/ui-standalone.ts <folder> [--release]");
  process.exit(2);
}
const out = resolve(folder);
const release = flags.includes("--release");
const skip = new Set(["node_modules", "dist"]);

for (const name of ["vard-ui-format", "vard-ui-spec"]) {
  rmSync(join(out, name), { recursive: true, force: true });
  mkdirSync(join(out, name), { recursive: true });
  cpSync(join(root, name), join(out, name), {
    recursive: true,
    filter: (from) =>
      !skip.has(from.split(/[\\/]/).pop()!) && !/[\\/]test[\\/][a-z]+-\w+$/.test(from),
  });
  cpSync(join(root, "LICENSE"), join(out, name, "LICENSE"));
}

// What vard-ui-spec gets from the root of this repository: the format, and the rules of the linter.
const spec = join(out, "vard-ui-spec");
const pack = JSON.parse(readFileSync(join(spec, "package.json"), "utf8"));
pack.dependencies["vard-ui-format"] = `github:davidtoska/vard-ui-format#v${pack.version}`;
writeFileSync(join(spec, "package.json"), `${JSON.stringify(pack, null, 2)}\n`);
// pnpm only builds a package from GitHub that is named with its whole address, as it is here.
const allowed = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")
  .replaceAll("\r\n", "\n")
  .match(/onlyBuiltDependencies:\n(?: {2}- .*\n?)+/)![0]
  .trimEnd();
const biome = JSON.parse(readFileSync(join(root, "biome.json"), "utf8"));
biome.files.includes = [
  "src/**",
  "test/**",
  "examples/**",
  "scripts/**",
  "!**/vard.json",
  "!**/vard-ui.json",
  "!examples/tasks/service.ts",
];
writeFileSync(join(spec, "biome.json"), `${JSON.stringify(biome, null, 2)}\n`);
writeFileSync(
  join(spec, "pnpm-workspace.yaml"),
  `packages:\n  - .\n${allowed}\n${
    // Until the tag is there, the format is the folder beside this one.
    release ? "" : "overrides:\n  vard-ui-format: file:../vard-ui-format\n"
  }`,
);

if (release) {
  console.log(
    `Written to ${out}. Tag vard-ui-format first, then run pnpm install in vard-ui-spec.`,
  );
  process.exit(0);
}
const run = (cwd: string, command: string) => {
  console.log(`\n${cwd}> ${command}`);
  const result = spawnSync(command, { cwd, stdio: "inherit", shell: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
};
run(join(out, "vard-ui-format"), "npm install --no-audit --no-fund");
run(join(out, "vard-ui-format"), "npm test");
run(spec, "pnpm install");
run(spec, "pnpm check");
console.log("\nBoth packages pass their checks on their own.");
