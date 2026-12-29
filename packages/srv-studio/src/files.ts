import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** Every file below a directory, or the file itself. Missing paths give nothing. */
export function listFiles(path: string): string[] {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.parentPath.includes("node_modules"))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

export function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function hash(...parts: Array<string | null>): string {
  const h = createHash("sha256");
  for (const p of parts) h.update(p === null ? "-" : `+${p.length}:${p}`);
  return h.digest("hex").slice(0, 16);
}

/** A hash of names and contents, so a result can be reused until its inputs change. */
export function fingerprint(root: string, paths: string[]): string {
  const files = paths.flatMap((p) => listFiles(join(root, p)));
  return hash(...files.flatMap((f) => [relative(root, f), readText(f)]));
}

/** Remembers the last result per name, and shares one that is still being computed. */
export class Memo {
  #entries = new Map<string, { key: string; value: Promise<unknown> }>();

  get<T>(name: string, key: string, compute: () => Promise<T>): Promise<T> {
    const hit = this.#entries.get(name);
    if (hit?.key === key) return hit.value as Promise<T>;
    const value = compute();
    this.#entries.set(name, { key, value });
    value.catch(() => {
      if (this.#entries.get(name)?.value === value) this.#entries.delete(name);
    });
    return value;
  }
}
