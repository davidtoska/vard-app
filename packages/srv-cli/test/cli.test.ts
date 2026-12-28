import { spawnSync } from "node:child_process";
import {
  existsSync,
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
import type { SrvSpec } from "@srv/format";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/args.js";
import { runBuild, runCheck, runDiff, runGen, runInit, runTestAuth } from "../src/index.js";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const taskhub = join(repo, "examples/taskhub");
const srv = (...args: string[]) =>
  spawnSync(process.execPath, [join(repo, "packages/srv-cli/dist/bin.js"), ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), "srv-cli-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("@srv/cli", () => {
  it("init scaffolds spec/ and src/ without overwriting existing files", () => {
    const dir = makeTempDir();
    const res = runInit(dir);
    expect(res.ok).toBe(true);
    expect(existsSync(join(dir, "spec", "service.spec.ts"))).toBe(true);
    expect(existsSync(join(dir, "src", "handlers", "createItem.ts"))).toBe(true);
    expect(existsSync(join(dir, "AGENTS.md"))).toBe(true);
    expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toContain("srv test-auth");

    writeFileSync(join(dir, "src", "handlers", "createItem.ts"), "// custom", "utf8");
    runInit(dir);
    expect(readFileSync(join(dir, "src", "handlers", "createItem.ts"), "utf8")).toBe("// custom");
  });

  it("check, gen, and diff operate on canonical srv.json and never touch src/", () => {
    const dir = makeTempDir();
    runInit(dir);
    const sentinel = "// DO NOT OVERWRITE ME";
    writeFileSync(join(dir, "src", "custom.ts"), sentinel, "utf8");

    const v1: SrvSpec = {
      format: "srv/1",
      service: { id: "acme.cli", name: "CLI Test", version: "1.0.0" },
      clients: {
        web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
      },
      auth: { roles: ["member", "admin"], default_role: "member" },
      entities: {
        User: {
          table: "user",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            email: { type: "email", unique: true },
            role: { type: "string", default: "member" },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          visibility: {
            row: {
              permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
              forbid: [],
            },
          },
        },
        Note: {
          table: "note",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            body: { type: "string" },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          visibility: {
            row: {
              permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
              forbid: [],
            },
          },
        },
      },
      views: {
        listNotes: {
          from: "Note",
          access: {
            permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
            forbid: [],
          },
          clients: ["web"],
          fields: ["id", "body", "version"],
        },
      },
      commands: {},
    };

    const v1Path = join(dir, "v1.srv.json");
    writeFileSync(v1Path, JSON.stringify(v1, null, 2), "utf8");

    expect(runCheck(v1Path).ok).toBe(true);
    const genRes = runGen(v1Path, join(dir, "gen"), "sqlite");
    expect(genRes.ok).toBe(true);
    expect(existsSync(join(dir, "gen", "router.ts"))).toBe(true);
    expect(existsSync(join(dir, "gen", "clients", "web.ts"))).toBe(true);
    expect(readFileSync(join(dir, "src", "custom.ts"), "utf8")).toBe(sentinel);

    // Rename vs destructive drop
    const v2Renamed = structuredClone(v1);
    delete v2Renamed.entities.Note!.fields.body;
    v2Renamed.entities.Note!.fields.content = { type: "string", renamed_from: "body" };
    v2Renamed.views.listNotes!.fields = ["id", "content", "version"];
    const v2RenamePath = join(dir, "v2-rename.srv.json");
    writeFileSync(v2RenamePath, JSON.stringify(v2Renamed, null, 2), "utf8");
    expect(runDiff(v1Path, v2RenamePath).result.ok).toBe(true);

    const v2Drop = structuredClone(v1);
    delete v2Drop.entities.Note!.fields.body;
    v2Drop.views.listNotes!.fields = ["id", "version"];
    const v2DropPath = join(dir, "v2-drop.srv.json");
    writeFileSync(v2DropPath, JSON.stringify(v2Drop, null, 2), "utf8");
    const dropDiff = runDiff(v1Path, v2DropPath);
    expect(dropDiff.result.ok).toBe(false);
    expect(dropDiff.result.exitCode).toBe(1);
    expect(dropDiff.diff?.hasDestructiveDbChanges).toBe(true);

    // check --json
    const checkJson = runCheck(v1Path, { json: true });
    expect(checkJson.ok).toBe(true);
    const parsedCheck = JSON.parse(checkJson.message!) as { valid: boolean; errors: unknown[] };
    expect(parsedCheck.valid).toBe(true);
    expect(parsedCheck.errors).toEqual([]);
  });

  it("diff --fail-on-security-review blocks widened policy and AGENT_EXPOSED", () => {
    const dir = makeTempDir();
    const v1: SrvSpec = {
      format: "srv/1",
      service: { id: "acme.sec", name: "Sec", version: "1.0.0" },
      clients: {
        web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        mcp_agent: { label: "Agent", auth: "api_key", actor_kind: "agent", default_exposed: false },
      },
      auth: { roles: ["member", "admin"], default_role: "member" },
      entities: {
        Note: {
          table: "note",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            body: { type: "string" },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          visibility: {
            row: {
              permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
              forbid: [],
            },
          },
        },
      },
      views: {
        listNotes: {
          from: "Note",
          access: {
            permit: [{ op: "eq", left: { var: "actor.role" }, right: { lit: "admin" } }],
            forbid: [],
          },
          clients: ["web"],
          fields: ["id", "body"],
        },
      },
      commands: {},
    };
    const v2 = structuredClone(v1);
    v2.views.listNotes!.clients.push("mcp_agent");
    const v1Path = join(dir, "v1.json");
    const v2Path = join(dir, "v2.json");
    writeFileSync(v1Path, JSON.stringify(v1), "utf8");
    writeFileSync(v2Path, JSON.stringify(v2), "utf8");

    const diffRes = runDiff(v1Path, v2Path, { failOnSecurityReview: true });
    expect(diffRes.result.ok).toBe(false);
    expect(diffRes.result.exitCode).toBe(1);
    expect(diffRes.diff?.contractChanges.some((c) => c.kind === "AGENT_EXPOSED")).toBe(true);
  });

  it("test-auth runs invariants, writes snapshot, passes match, and fails on drift", async () => {
    const dir = makeTempDir();
    const spec: SrvSpec = {
      format: "srv/1",
      service: { id: "acme.auth", name: "Auth Test", version: "1.0.0" },
      clients: {
        web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        admin: { label: "Admin", auth: "session", actor_kind: "user", default_exposed: true },
      },
      auth: { roles: ["viewer", "member", "admin"], default_role: "member" },
      entities: {
        User: {
          table: "user",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            email: { type: "email", unique: true },
            name: { type: "string" },
            role: { type: "string", default: "member" },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          visibility: {
            row: {
              permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
              forbid: [],
            },
          },
        },
        Doc: {
          table: "doc",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            created_by_id: {
              type: "uuid",
              system: true,
              references: { entity: "User", field: "id" },
            },
            secret_score: { type: "int", nullable: true },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          visibility: {
            row: {
              permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
              forbid: [],
            },
            fields: {
              secret_score: {
                permit: [
                  { op: "eq", left: { var: "row.created_by_id" }, right: { var: "actor.id" } },
                  { op: "eq", left: { var: "actor.role" }, right: { lit: "admin" } },
                ],
                forbid: [],
              },
            },
          },
        },
      },
      views: {
        docs: {
          from: "Doc",
          access: {
            permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
            forbid: [],
          },
          clients: ["web", "admin"],
          fields: ["id", "secret_score"],
        },
      },
      commands: {
        deleteDoc: {
          access: {
            permit: [
              { op: "eq", left: { var: "target.created_by_id" }, right: { var: "actor.id" } },
              { op: "eq", left: { var: "actor.role" }, right: { lit: "admin" } },
            ],
            forbid: [],
          },
          clients: ["web", "admin"],
          idempotency: "required",
          input: { doc_id: { type: "uuid" } },
          output: { ok: { type: "bool" } },
          errors: { DocNotFound: 404 },
          target: { name: "doc", entity: "Doc", by: "doc_id", not_found_error: "DocNotFound" },
          reads: ["Doc"],
          writes: ["Doc"],
          emits: [],
        },
      },
    };
    const specPath = join(dir, "srv.json");
    const snapPath = join(dir, "srv.auth-matrix.snap.json");
    writeFileSync(specPath, JSON.stringify(spec, null, 2), "utf8");

    const updated = await runTestAuth(specPath, { snapshotPath: snapPath, updateSnapshot: true });
    expect(updated.result.ok).toBe(true);
    expect(updated.report?.snapshotStatus).toBe("updated");
    expect(updated.report?.invariants.some((i) => i.kind === "side-channel-oracle" && i.ok)).toBe(
      true,
    );
    expect(updated.report?.invariants.some((i) => i.kind === "bola-cross-owner" && i.ok)).toBe(
      true,
    );

    const matched = await runTestAuth(specPath, { snapshotPath: snapPath });
    expect(matched.result.ok).toBe(true);
    expect(matched.report?.snapshotStatus).toBe("matched");

    // Widen deleteDoc to allow all members -> snapshot MUST fail with mismatch!
    const widened = structuredClone(spec);
    widened.commands.deleteDoc!.access.permit.push({
      op: "eq",
      left: { var: "actor.role" },
      right: { lit: "member" },
    });
    const widenedPath = join(dir, "widened.json");
    writeFileSync(widenedPath, JSON.stringify(widened, null, 2), "utf8");
    const drifted = await runTestAuth(widenedPath, { snapshotPath: snapPath });
    expect(drifted.result.ok).toBe(false);
    expect(drifted.report?.snapshotStatus).toBe("mismatch");
    expect(drifted.report?.snapshotDiffs?.some((d) => d.includes("deleteDoc"))).toBe(true);
  });

  it("test-auth handles composite unique indexes, distinct-FK invariants, self-FKs, anonymous & service clients, and ReBAC exists BOLA checks", async () => {
    const dir = makeTempDir();
    const spec: SrvSpec = {
      format: "srv/1",
      service: { id: "acme.complex", name: "Complex", version: "1.0.0" },
      clients: {
        anon: { label: "Public", auth: "none", actor_kind: "anonymous", default_exposed: false },
        web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
        svc: { label: "Service", auth: "api_key", actor_kind: "service", default_exposed: false },
      },
      auth: { roles: ["member", "admin"], default_role: "member" },
      entities: {
        User: {
          table: "user",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            email: { type: "email", unique: true },
            name: { type: "string" },
            role: { type: "string", default: "member" },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          visibility: {
            row: {
              permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
              forbid: [],
            },
          },
        },
        Node: {
          table: "node",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            parent_node_id: {
              type: "uuid",
              nullable: true,
              references: { entity: "Node", field: "id" },
            },
            code: { type: "string", unique: true },
            is_public: { type: "bool", default: true },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          relations: {
            parent_node: { kind: "belongs_to", target: "Node", foreign_key: "parent_node_id" },
            members: { kind: "has_many", target: "NodeMember", foreign_key: "node_id" },
          },
          visibility: {
            row: {
              permit: [
                { op: "eq", left: { var: "row.is_public" }, right: { lit: true } },
                { op: "neq", left: { var: "actor.id" }, right: { lit: null } },
              ],
              forbid: [],
            },
          },
        },
        NodeMember: {
          table: "node_member",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            node_id: { type: "uuid", references: { entity: "Node", field: "id" } },
            user_id: { type: "uuid", references: { entity: "User", field: "id" } },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          indexes: [{ fields: ["node_id", "user_id"], unique: true }],
          visibility: {
            row: {
              permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
              forbid: [],
            },
          },
        },
        Edge: {
          table: "edge",
          fields: {
            id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
            from_node_id: { type: "uuid", references: { entity: "Node", field: "id" } },
            to_node_id: { type: "uuid", references: { entity: "Node", field: "id" } },
            version: { type: "int", default: 1, optimistic_lock: true, system: true },
          },
          invariants: {
            distinct_nodes: {
              op: "neq",
              left: { var: "row.from_node_id" },
              right: { var: "row.to_node_id" },
            },
          },
          visibility: {
            row: {
              permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
              forbid: [],
            },
          },
        },
      },
      views: {
        publicNodes: {
          from: "Node",
          access: { permit: [{ lit: true }], forbid: [] },
          clients: ["anon", "web"],
          params: { codes: { type: "string", array: true, optional: true } },
          where: [{ field: "code", op: "in", param: "codes", optional: true }],
          fields: ["id", "code", "parent_node_id"],
        },
      },
      commands: {
        updateNode: {
          access: {
            permit: [
              {
                op: "exists",
                relation: "members",
                alias: "m",
                where: { op: "eq", left: { var: "m.user_id" }, right: { var: "actor.id" } },
              },
              { op: "eq", left: { var: "actor.role" }, right: { lit: "admin" } },
            ],
            forbid: [],
          },
          clients: ["web", "svc"],
          idempotency: "required",
          input: { code: { type: "string" } },
          output: { ok: { type: "bool" } },
          errors: { NodeNotFound: 404 },
          target: {
            name: "node",
            entity: "Node",
            by: "code",
            field: "code",
            not_found_error: "NodeNotFound",
          },
          reads: ["Node"],
          writes: ["Node"],
          emits: [],
        },
      },
    };
    const specPath = join(dir, "srv.json");
    writeFileSync(specPath, JSON.stringify(spec, null, 2), "utf8");

    const { result, report } = await runTestAuth(specPath);
    expect(result.ok).toBe(true);
    expect(report?.matrix.matrix["anon:anonymous"]).toBeDefined();
    expect(report?.matrix.matrix["svc:admin"]).toBeDefined();
    expect(report?.invariants.some((i) => i.kind === "bola-cross-owner" && i.ok)).toBe(true);
  });

  it("rejects misspelled flags, missing values and extra arguments", () => {
    for (const [cmd, ...args] of [
      ["check", "x.json", "--jsno"],
      ["test-auth", "x.json", "--snapshot"],
      ["test-auth", "x.json", "--update-snapshot"],
      ["gen", "--out", ""],
      ["gen", "--dialect", "mysql"],
      ["build", "extra"],
      ["nope"],
    ] as Array<[string, ...string[]]>) {
      expect(() => parseCommand(cmd, args), [cmd, ...args].join(" ")).toThrow();
    }
    expect(parseCommand("gen", ["--out=g4"]).text("out")).toBe("g4");
    expect(srv("diff", "a.json", "b.json", "--fail-on-security-reveiw").status).toBe(2);
  });

  it("reports unreadable and invalid documents as one JSON document", async () => {
    const dir = makeTempDir();
    const bad = join(dir, "bad.json");
    const empty = join(dir, "empty.json");
    writeFileSync(bad, "{");
    writeFileSync(empty, "{}");
    const good = join(taskhub, "dist/srv.json");
    const codeOf = (message?: string) =>
      (JSON.parse(message!) as { errors: Array<{ code: string }> }).errors[0]?.code;
    expect(codeOf(runCheck(bad, { json: true }).message)).toBe("INVALID_JSON");
    expect(codeOf(runCheck(join(dir, "none"), { json: true }).message)).toBe("FILE_NOT_FOUND");
    expect(codeOf((await runTestAuth(bad, { json: true })).result.message)).toBe("INVALID_JSON");
    expect(runDiff(good, empty).result.ok).toBe(false);
    expect(runDiff(empty, good).result.ok).toBe(false);
    const child = srv("check", bad, "--json");
    expect([child.status, codeOf(child.stdout)]).toEqual([2, "INVALID_JSON"]);
  });

  it("writes output beyond 64 KiB in full to a pipe", () => {
    const { stdout, status } = srv(
      "test-auth",
      join(repo, "examples/nexus-erp/dist/srv.json"),
      "--json",
    );
    expect(status).toBe(0);
    expect(stdout.length).toBeGreaterThan(65_536);
    expect(JSON.parse(stdout)).toHaveProperty("valid", true);
  });

  it("only replaces directories that srv gen created", () => {
    const dir = makeTempDir();
    const spec = join(taskhub, "dist/srv.json");
    const src = join(dir, "src");
    mkdirSync(src);
    writeFileSync(join(src, "mine.ts"), "// mine");
    expect(runGen(spec, src).ok).toBe(false);
    expect(runGen(spec, dir).ok).toBe(false);
    expect(readFileSync(join(src, "mine.ts"), "utf8")).toBe("// mine");
    const gen = join(dir, "gen");
    expect([runGen(spec, gen).ok, runGen(spec, gen).ok]).toEqual([true, true]);
  });

  it("reports a spec that does not parse, and one without a service", async () => {
    const dir = makeTempDir();
    for (const [name, text] of [
      ["syntax.ts", "export default {"],
      ["other.ts", "export default { hello: 1 };"],
    ] as const) {
      writeFileSync(join(dir, name), text);
      const { result } = await runBuild(join(dir, name), join(dir, "out.json"));
      expect(result.ok, name).toBe(false);
      expect(existsSync(join(dir, "out.json"))).toBe(false);
    }
  });

  it("init gives a project that builds, checks, generates and passes test-auth", async () => {
    const dir = makeTempDir();
    runInit(dir);
    // The new project has no node_modules yet, so resolve @srv/spec from this package.
    symlinkSync(join(repo, "packages/srv-cli/node_modules"), join(dir, "node_modules"));
    const out = join(dir, "dist/srv.json");
    const built = srv("build", "--spec", join(dir, "spec/service.spec.ts"), "--out", out);
    expect(built.stderr).toBe("");
    expect(runCheck(out)).toMatchObject({
      ok: true,
      message: "Check passed: 0 errors, 0 warning(s).",
    });
    expect(runGen(out, join(dir, "gen")).ok).toBe(true);
    expect((await runTestAuth(out)).result.ok).toBe(true);
  });

  it("gives new projects the same golden conventions as this repository", () => {
    const dir = makeTempDir();
    runInit(dir);
    const conventions = (path: string) =>
      readFileSync(path, "utf8")
        .split("## The 8 Golden Conventions")[1]!
        .split("\n")
        .filter((l) => /^\d\./.test(l));
    expect(conventions(join(dir, "AGENTS.md"))).toEqual(conventions(join(repo, "AGENTS.md")));
  });
});
