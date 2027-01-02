// Keeps what the tests of this repository use up to date: the services in test/fixtures, and the
// three apps of the standard. An app of your own is built with the vard-app command.
// With --check it writes nothing, and fails when a generated file is not up to date.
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
const gen = join(root, "src/bin.ts");
const ui = join(root, "node_modules/vard-ui-spec/dist/cli.js");
// Steps 2, 3, 6 and 7 of docs/workflow.md for the app in a folder, in that order.
function app(dir: string, scaffold: boolean) {
  run([vard, "build", join(dir, "service.vard.ts"), "--out", join(dir, "vard.json"), ...check]);
  // Only a service: a document to test the generator with.
  if (!scaffold && !existsSync(join(root, dir, "src/handlers"))) return;
  // The names of the service come with it, so that the first screen can be written with them.
  const names = ["--client", "web", "--out", join(dir, "service.ts")];
  run([ui, "types", join(dir, "vard.json"), ...names, ...check]);
  // An interface is checked against its service, and written as vard-ui.json.
  const screens: string[] = [];
  if (existsSync(join(root, dir, "interface.vard-ui.ts"))) {
    const out = ["--service", join(dir, "vard.json"), "--out", join(dir, "vard-ui.json")];
    run([ui, "build", join(dir, "interface.vard-ui.ts"), ...out, ...check]);
    screens.push("--ui", join(dir, "vard-ui.json"));
  }
  // The application, and the screens of its interface in gen/ui.
  const only = scaffold ? [] : ["--no-scaffold"];
  run([gen, "generate", join(dir, "vard.json"), ...screens, ...only, ...check]);
}

const folders = (dir: string) =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir))
        .map((name) => join(dir, name))
        .filter((path) => existsSync(join(root, path, "service.vard.ts")))
    : [];
// The services the tests of the generator use: only gen/ and the handlers.
for (const dir of folders("test/fixtures")) app(dir, false);
// The apps of the standard come as documents, straight from vard-format.
for (const name of ["staff", "casework", "planner"]) {
  run([gen, "generate", join("test/conformance", name, "vard.json"), "--no-scaffold", ...check]);
}
