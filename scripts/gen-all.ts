// Builds and generates every app in this repository. With --check it writes nothing, and fails
// when a vard.json or a gen/ folder is not up to date.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const check = process.argv.includes("--check") ? ["--check"] : [];
const run = (args: string[]) => {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const vard = join(root, "node_modules/vard-spec/dist/cli.js");
const gen = join(root, "src/cli.ts");
const ui = join(root, "node_modules/vard-ui-spec/dist/cli.js");
for (const name of readdirSync(join(root, "examples"))) {
  const app = join("examples", name);
  if (!existsSync(join(root, app, "service.vard.ts"))) continue;
  run([vard, "build", join(app, "service.vard.ts"), "--out", join(app, "vard.json"), ...check]);
  // The names of the service come with it, so that the first screen can be written with them.
  const names = ["--client", "web", "--out", join(app, "service.ts")];
  run([ui, "types", join(app, "vard.json"), ...names, ...check]);
  // An interface is checked against its service, and written as vard-ui.json.
  const screens: string[] = [];
  if (existsSync(join(root, app, "interface.vard-ui.ts"))) {
    const out = ["--service", join(app, "vard.json"), "--out", join(app, "vard-ui.json")];
    run([ui, "build", join(app, "interface.vard-ui.ts"), ...out, ...check]);
    screens.push("--ui", join(app, "vard-ui.json"));
  }
  // The application, and the screens of its interface in gen/ui.
  run([gen, join(app, "vard.json"), ...screens, ...check]);
}
// The apps of the standard come as documents, straight from vard-format.
for (const name of ["staff", "casework"]) {
  run([gen, join("test/conformance", name, "vard.json"), "--no-scaffold", ...check]);
}
