// Everything Studio knows about one app, worked out from its files each time it is asked.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import {
  type AuthMatrixSnapshot,
  type AuthTestReport,
  type CliResult,
  runGen,
  runTestAuth,
} from "@srv/cli";
import { generateAll } from "@srv/codegen";
import {
  type Diagnostic,
  deriveInvalidationMap,
  diffSpecs,
  type SpecDiff,
  type SrvSpec,
  validateSpec,
} from "@srv/format";
import { groupChanges, iterationBudget } from "./changes.js";
import { fingerprint, hash, listFiles, Memo, readText } from "./files.js";
import { describeStatus } from "./status.js";
import { buildSpec, readFromGit, runTests, typecheck } from "./tools.js";
import type {
  ActionId,
  DiffResponse,
  DraftResponse,
  MatrixResponse,
  SpecResponse,
  StudioStatus,
  TestRun,
} from "./types.js";

const SPEC = "spec/service.spec.ts";
const SRV_JSON = "dist/srv.json";
const SNAPSHOT = "srv.auth-matrix.snap.json";

/** A request that is understood but not possible in the current state. */
export class Refused extends Error {}

interface Current {
  /** The spec to look at: a fresh build when it works, else the last built file. */
  spec: SrvSpec | null;
  json: string | null;
  source: SpecResponse["source"];
  build: CliResult;
  /** Path of a file with `json` in it. */
  path: string;
  /** Whether dist/srv.json says the same as the spec source. */
  upToDate: boolean;
  warnings: Diagnostic[];
}

interface Review {
  id: string;
  base: SrvSpec | null;
  diff: SpecDiff | null;
}

function parseSpec(json: string | null): SrvSpec | null {
  if (json === null) return null;
  try {
    const doc = JSON.parse(json) as SrvSpec;
    return validateSpec(doc).valid ? doc : null;
  } catch {
    return null;
  }
}

export class Project {
  readonly dir: string;
  readonly baseRef: string;
  #memo = new Memo();
  #tmp = mkdtempSync(join(tmpdir(), "srv-studio-"));
  #approved = new Set<string>();
  #lastTest: { run: TestRun; inputs: string } | null = null;
  #running = new Map<ActionId, Promise<CliResult>>();

  constructor(dir: string, baseRef = "HEAD") {
    this.dir = resolve(dir);
    this.baseRef = baseRef;
    if (!existsSync(join(this.dir, SPEC))) {
      throw new Error(`${this.dir} is not an srv/1 app: ${SPEC} not found.`);
    }
    if (baseRef.startsWith("-")) throw new Error(`Invalid git ref "${baseRef}".`);
  }

  path(rel: string): string {
    return join(this.dir, rel);
  }

  async current(): Promise<Current> {
    const inputs = fingerprint(this.dir, ["spec", "package.json"]);
    const fresh = await this.#memo.get("build", inputs, async () => {
      const out = join(this.#tmp, `${inputs}.json`);
      const build = await buildSpec(this.path(SPEC), out);
      return { build, out, json: build.ok ? readText(out) : null };
    });
    const file = readText(this.path(SRV_JSON));
    const source = fresh.json === null ? "file" : "build";
    const json = fresh.json ?? file;
    const spec = parseSpec(json);
    return {
      spec,
      json,
      source,
      build: fresh.build,
      path: source === "build" ? fresh.out : this.path(SRV_JSON),
      upToDate: fresh.json !== null && fresh.json === file,
      warnings: spec ? validateSpec(spec).warnings : [],
    };
  }

  async #review(cur: Current): Promise<Review> {
    const text = await readFromGit(this.baseRef, this.dir, SRV_JSON);
    const base = parseSpec(text);
    return {
      id: hash(text, cur.json),
      base,
      diff: base && cur.spec ? diffSpecs(base, cur.spec) : null,
    };
  }

  /** The access matrix of the current spec, compared with the approved snapshot. */
  #authTest(cur: Current): Promise<AuthTestReport> {
    const snapshot = readText(this.path(SNAPSHOT));
    return this.#memo.get("auth", hash(cur.json, snapshot), async () => {
      const { report, result } = await runTestAuth(cur.path, { snapshotPath: this.path(SNAPSHOT) });
      if (!report) throw new Error(result.message);
      return report;
    });
  }

  #dialect(): "sqlite" | "postgres" {
    const ddl = readText(this.path("gen/schema.sql"));
    return ddl !== null &&
      ddl === readText(this.path("gen/schema.postgres.sql")) &&
      ddl !== readText(this.path("gen/schema.sqlite.sql"))
      ? "postgres"
      : "sqlite";
  }

  #staleGenerated(cur: Current): Promise<string[]> {
    const dialect = this.#dialect();
    const key = hash(cur.json, dialect, fingerprint(this.dir, ["gen"]));
    return this.#memo.get("gen", key, async () => {
      const want = generateAll(cur.spec!, { dialect });
      const dir = this.path("gen");
      const have = new Set(listFiles(dir).map((f) => relative(dir, f).replaceAll("\\", "/")));
      return [...new Set([...want.keys(), ...have])]
        .filter((rel) => want.get(rel) !== readText(join(dir, rel)))
        .sort();
    });
  }

  /** Files in src/handlers that export something, by exported name. */
  handlerExports(): Map<string, string> {
    const out = new Map<string, string>();
    for (const file of listFiles(this.path("src/handlers"))) {
      if (!file.endsWith(".ts") || /\.(d|test|spec)\.ts$/.test(file)) continue;
      const rel = relative(this.dir, file).replaceAll("\\", "/");
      const text = readText(file)!.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
      const names = [
        ...text.matchAll(/^export\s+(?:const|let|(?:async\s+)?function)\s+(\w+)/gm),
      ].map((m) => m[1]!);
      for (const list of text.matchAll(/^export\s*\{([^}]*)\}(?!\s*from)/gm)) {
        for (const item of list[1]!.split(",")) {
          const name = item
            .trim()
            .split(/\s+as\s+/)
            .at(-1);
          if (name) names.push(name);
        }
      }
      for (const name of names) if (!out.has(name)) out.set(name, rel);
    }
    return out;
  }

  #testInputs(): string {
    return fingerprint(this.dir, ["spec", "gen", "src", "clients", "test", "package.json"]);
  }

  async status(): Promise<StudioStatus> {
    const cur = await this.current();
    const { spec } = cur;
    const code = ["spec", "gen", "src", "clients", "tsconfig.json", "package.json"];
    const [review, auth, stale, types] = await Promise.all([
      this.#review(cur),
      spec ? this.#authTest(cur).catch((err: unknown) => String(err)) : null,
      spec ? this.#staleGenerated(cur) : [],
      this.#memo.get("types", fingerprint(this.dir, code), () => typecheck(this.dir)),
    ]);
    const exported = this.handlerExports();
    return describeStatus({
      app: { name: basename(this.dir), dir: this.dir, service: spec?.service.id ?? null },
      baseRef: this.baseRef,
      spec,
      build: cur.build,
      upToDate: cur.upToDate,
      warnings: cur.warnings,
      budget: review.base && spec ? iterationBudget(this.baseRef, review.base, spec) : null,
      review: { ...review, approved: this.#approved.has(review.id) },
      auth,
      dialect: this.#dialect(),
      staleGenerated: stale,
      commands: Object.keys(spec?.commands ?? {}).map((name) => ({
        name,
        file: exported.get(name) ?? null,
      })),
      typecheck: types,
      lastTest: this.#lastTest?.run ?? null,
      testOutOfDate: this.#lastTest !== null && this.#lastTest.inputs !== this.#testInputs(),
    });
  }

  async spec(): Promise<SpecResponse> {
    const { spec, source, build } = await this.current();
    if (!spec) throw new Refused(build.message ?? "There is no valid spec yet.");
    return { source, spec };
  }

  async diff(): Promise<DiffResponse> {
    const cur = await this.current();
    const { base, diff } = await this.#review(cur);
    if (!base || !diff || !cur.spec) return { base: null, objects: [] };
    return { base: this.baseRef, objects: groupChanges(diff, base, cur.spec) };
  }

  async matrix(): Promise<MatrixResponse> {
    const cur = await this.current();
    if (!cur.spec) throw new Refused(cur.build.message ?? "There is no valid spec yet.");
    const [{ id }, auth] = await Promise.all([this.#review(cur), this.#authTest(cur)]);
    const snapshot = readText(this.path(SNAPSHOT));
    return {
      review_id: id,
      matrix: auth.matrix.matrix,
      approved: snapshot ? (JSON.parse(snapshot) as AuthMatrixSnapshot).matrix : null,
      invariants: auth.invariants,
    };
  }

  /**
   * Accepts the matrix and the security findings a person has just read. `reviewId` names
   * exactly that version, so a spec that changed in the meantime is not approved by accident.
   */
  async approve(reviewId: string): Promise<CliResult> {
    const cur = await this.current();
    if (!cur.upToDate) throw new Refused(`${SRV_JSON} is not up to date with the spec. Build it.`);
    const { id } = await this.#review(cur);
    if (id !== reviewId) throw new Refused("The spec changed after this review was opened.");
    const auth = await this.#authTest(cur);
    const failed = auth.invariants.filter((i) => !i.ok).length;
    if (failed > 0) throw new Refused(`${failed} security check(s) fail. Fix the policies first.`);
    // A snapshot that already says the same is left alone, formatting included.
    if (auth.snapshotStatus !== "matched") {
      const { result } = await runTestAuth(this.path(SRV_JSON), {
        snapshotPath: this.path(SNAPSHOT),
        updateSnapshot: true,
      });
      if (!result.ok) return result;
    }
    this.#approved.add(id);
    return { ok: true, exitCode: 0, message: "Approved." };
  }

  /** Runs one of the tools. A second request while it runs gets the same result. */
  action(id: ActionId): Promise<CliResult> {
    const active = this.#running.get(id);
    if (active) return active;
    const started = this.#act(id).finally(() => this.#running.delete(id));
    this.#running.set(id, started);
    return started;
  }

  async #act(id: ActionId): Promise<CliResult> {
    if (id === "build") return buildSpec(this.path(SPEC), this.path(SRV_JSON));
    if (id === "gen") return runGen(this.path(SRV_JSON), this.path("gen"), this.#dialect());
    const inputs = this.#testInputs();
    const run = await runTests(this.dir);
    this.#lastTest = { run, inputs };
    return { ok: run.ok, exitCode: run.ok ? 0 : 1, message: run.output_tail || run.command };
  }

  /** Validates an edited spec without writing anything. */
  async draft(doc: unknown): Promise<DraftResponse> {
    let map: DraftResponse["invalidation_map"] = null;
    let draft = doc as SrvSpec;
    try {
      map = deriveInvalidationMap(draft);
      draft = { ...draft, derived: { ...draft.derived, invalidation_map: map } };
    } catch {
      // Too broken to derive anything from. The validator says why.
    }
    let result: ReturnType<typeof validateSpec>;
    try {
      result = validateSpec(draft);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const error: Diagnostic = { severity: "error", code: "CHECK_FAILED", path: "$", message };
      result = { valid: false, errors: [error], warnings: [] };
    }
    const { spec } = await this.current();
    return {
      ...result,
      invalidation_map: map,
      objects: result.valid && spec ? groupChanges(diffSpecs(spec, draft), spec, draft) : [],
    };
  }

  close(): void {
    rmSync(this.#tmp, { recursive: true, force: true });
  }
}
