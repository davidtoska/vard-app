// Where this package is, and what it is built on. It runs from its sources here, and from dist/
// when it is installed.
import { readFileSync } from "node:fs";

export const ROOT = new URL(
  import.meta.url.includes("/dist/src/") ? "../../" : "../",
  import.meta.url,
);

export const PACKAGE: { version: string; dependencies: Record<string, string> } = JSON.parse(
  readFileSync(new URL("package.json", ROOT), "utf8"),
);

/** The four libraries, at the tags this package is built on. */
export const LIBRARIES = PACKAGE.dependencies as Record<
  "vard-format" | "vard-spec" | "vard-ui-format" | "vard-ui-spec",
  string
>;
