// The app that "vard-app new" starts: a small service with its handlers, tests and a screen, in
// the files of template/. It is whole, so that the first "npm run check" is green, and small, so
// that it is soon changed into the app it is to be.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT } from "./self.ts";

/** An id of a service from the name of a folder: lower case letters, digits and underscores. */
export function serviceId(name: string): string {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return /^[a-z]/.test(id) ? id : `app_${id}`.replace(/_$/, "");
}

/** The name people read: "my-app" is "My app". */
export function serviceName(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}]+/gu, " ").trim() || "App";
  return words[0]!.toUpperCase() + words.slice(1);
}

function filesUnder(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory()
      ? filesUnder(path, base)
      : [relative(base, path).replaceAll("\\", "/")];
  });
}

/** The files of the template, with the name of the app in the service and the interface. */
export function templateFiles(name: string): Record<string, string> {
  const dir = fileURLToPath(new URL("template/", ROOT));
  const id = serviceId(name);
  const label = JSON.stringify(serviceName(name));
  return Object.fromEntries(
    filesUnder(dir).map((path) => [
      path,
      readFileSync(join(dir, path), "utf8")
        .replaceAll('"starter_web"', JSON.stringify(`${id}_web`))
        .replaceAll('"starter"', JSON.stringify(id))
        .replaceAll('"Starter"', label),
    ]),
  );
}
