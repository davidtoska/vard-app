import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createStudio, type Studio } from "../src/index.js";

export const repo = fileURLToPath(new URL("../../../", import.meta.url));

/** A git checkout of its own with taskhub in it, so a test can change and commit files. */
export class TestApp {
  readonly root = mkdtempSync(join(tmpdir(), "srv-studio-app-"));
  readonly dir = join(this.root, "examples/taskhub");
  studio!: Studio;

  static async start(prepare?: (app: TestApp) => void): Promise<TestApp> {
    const app = new TestApp();
    const source = join(repo, "examples/taskhub");
    mkdirSync(app.dir, { recursive: true });
    for (const f of ["spec", "gen", "src", "clients", "package.json", "tsconfig.json"]) {
      cpSync(join(source, f), join(app.dir, f), { recursive: true });
    }
    for (const f of ["dist/srv.json", "srv.auth-matrix.snap.json"]) {
      cpSync(join(source, f), join(app.dir, f));
    }
    cpSync(join(repo, "tsconfig.base.json"), join(app.root, "tsconfig.base.json"));
    symlinkSync(join(repo, "node_modules"), join(app.root, "node_modules"), "junction");
    symlinkSync(join(source, "node_modules"), join(app.dir, "node_modules"), "junction");
    writeFileSync(join(app.root, ".gitignore"), "node_modules\n");
    prepare?.(app);
    app.git("init", "-q");
    app.commit();
    app.studio = await createStudio({ appDir: app.dir, port: 0 });
    return app;
  }

  git(...args: string[]): void {
    execFileSync("git", args, { cwd: this.root, stdio: "pipe" });
  }

  commit(): void {
    this.git("add", "-A");
    const who = ["-c", "user.name=test", "-c", "user.email=test@example.test"];
    this.git(...who, "-c", "commit.gpgsign=false", "commit", "-qm", "test");
  }

  read(rel: string): string {
    return readFileSync(join(this.dir, rel), "utf8");
  }

  write(rel: string, text: string): void {
    mkdirSync(join(this.dir, rel, ".."), { recursive: true });
    writeFileSync(join(this.dir, rel), text);
  }

  /** Replaces text that must be there, so a test cannot pass because nothing changed. */
  edit(rel: string, from: string, to: string): void {
    const text = this.read(rel);
    if (!text.includes(from)) throw new Error(`"${from}" is not in ${rel}`);
    this.write(rel, text.replace(from, to));
  }

  async get<T>(path: string): Promise<T> {
    const res = await fetch(this.studio.url + path);
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  async post<T>(
    path: string,
    body: unknown = {},
    headers: Record<string, string> = {},
  ): Promise<{ status: number; body: T }> {
    const res = await fetch(this.studio.url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as T };
  }

  async stop(): Promise<void> {
    await this.studio.close();
    rmSync(this.root, { recursive: true, force: true });
  }
}
