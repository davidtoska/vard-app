import { execFileSync } from "node:child_process";
import { existsSync, type FSWatcher, watch } from "node:fs";
import { join } from "node:path";

const DEEP = ["spec", "gen", "src", "test", "clients"];
const FLAT = [".", "dist"];

function gitDir(dir: string): string | null {
  try {
    const args = ["rev-parse", "--absolute-git-dir"];
    return execFileSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/** Calls back once per burst of changes to the app or its git history. Returns a stop function. */
export function watchApp(dir: string, onChange: () => void): () => void {
  let watchers: FSWatcher[] = [];
  let timer: NodeJS.Timeout | undefined;
  const git = gitDir(dir);

  const open = (path: string, recursive: boolean, relevant: (file: string) => boolean) => {
    if (!existsSync(path)) return;
    const watcher = watch(path, { recursive }, (_event, file) => {
      if (file !== null && relevant(file)) schedule();
    });
    watcher.on("error", () => {}); // the folder was removed; the watcher above it reports that
    watchers.push(watcher);
  };
  const start = () => {
    for (const d of DEEP) open(join(dir, d), true, () => true);
    for (const d of FLAT) open(join(dir, d), false, (f) => d === "." || f === "srv.json");
    // A commit moves HEAD, which is what the diff compares with.
    if (git) open(git, false, (f) => /^(HEAD|index|packed-refs)$/.test(f));
  };
  const stop = () => {
    for (const w of watchers) w.close();
    watchers = [];
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // A recursive watcher on Linux loses files that were replaced by rename, so start new ones.
      stop();
      start();
      onChange();
    }, 100);
  };

  start();
  return () => {
    clearTimeout(timer);
    stop();
  };
}
