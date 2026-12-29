import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { diffSpecs, type SrvSpec, validateSpec } from "../src/index.js";

const examplesDir = new URL("../../../examples/", import.meta.url);
const exampleNames = readdirSync(examplesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
const load = (name: string): SrvSpec =>
  JSON.parse(readFileSync(new URL(`${name}/dist/srv.json`, examplesDir), "utf8")) as SrvSpec;

// Mutation tests write invalid shapes on purpose.
type Doc = any;
const mutate = (fn: (doc: Doc) => void, name = "taskhub"): Doc => {
  const doc = structuredClone(load(name)) as Doc;
  fn(doc);
  return doc;
};
const codes = (doc: unknown) => {
  const r = validateSpec(doc);
  return { errors: r.errors.map((e) => e.code), warnings: r.warnings.map((w) => w.code) };
};

type Path = Array<string | number>;
function paths(v: unknown, at: Path = [], out: Path[] = []): Path[] {
  if (at.length > 0) out.push(at);
  if (typeof v === "object" && v !== null) {
    for (const k of Object.keys(v)) {
      paths((v as Doc)[k], [...at, Array.isArray(v) ? Number(k) : k], out);
    }
  }
  return out;
}
function setAt(doc: Doc, path: Path, value: unknown): void {
  let cur = doc;
  for (const k of path.slice(0, -1)) cur = cur[k];
  cur[path[path.length - 1]!] = value;
}

describe("validateSpec structure", () => {
  it.each(exampleNames)("accepts %s without errors or warnings", (name) => {
    expect(codes(load(name))).toEqual({ errors: [], warnings: [] });
  });

  it("never throws, whatever a single value is replaced with", () => {
    const base = load("taskhub");
    // Every 7th path keeps the test fast; the stride is coprime with the document's repetition.
    for (const path of paths(base).filter((_, i) => i % 7 === 0)) {
      for (const value of [null, 42, "x", [], {}]) {
        const doc = structuredClone(base);
        setAt(doc, path, value);
        expect(
          () => validateSpec(doc),
          `${path.join(".")} = ${JSON.stringify(value)}`,
        ).not.toThrow();
      }
    }
  });

  it("rejects unknown and missing keys with the exact path", () => {
    const doc = mutate((d) => {
      d.views.projectTasks.row_scop = {};
    });
    const issue = validateSpec(doc).errors.find((e) => e.code === "STRUCT_UNKNOWN_KEY");
    expect(issue?.path).toBe("$.views.projectTasks.row_scop");
    expect(issue?.message).toContain('Did you mean "row_scope"');
    expect(codes(mutate((d) => delete d.commands.createTask.output)).errors).toEqual([
      "STRUCT_MISSING_KEY",
    ]);
  });

  it.each(["constructor", "toString", "valueOf", "hasOwnProperty"])(
    "does not treat Object.prototype.%s as a declared name",
    (name) => {
      const refs: Array<(d: Doc, n: string) => void> = [
        (d, n) => d.views.projectTasks.fields.push(n),
        (d, n) => d.views.projectTasks.sort_by.push(n),
        (d, n) => {
          d.views.projectTasks.where[0].field = n;
        },
        (d, n) => {
          d.commands.archiveTask.target.by = n;
        },
        (d, n) =>
          d.entities.Task.visibility.row.forbid.push({
            op: "eq",
            left: { var: `row.${n}` },
            right: { lit: "x" },
          }),
      ];
      for (const ref of refs) {
        const got = codes(mutate((d) => ref(d, name))).errors;
        expect(got.length).toBeGreaterThan(0);
        expect(got).toEqual(codes(mutate((d) => ref(d, "nonexistent"))).errors);
      }
    },
  );
});

describe("validateSpec warnings for silent mistakes", () => {
  const rowForbid = (expr: unknown) =>
    codes(mutate((d) => d.entities.Task.visibility.row.forbid.push(expr))).warnings;

  it("flags a misspelled variable root", () => {
    const w = rowForbid({ op: "eq", left: { lit: "rwo.status" }, right: { lit: "archived" } });
    expect(w).toContain("LIKELY_VAR_PATH_LITERAL");
    expect(w).toContain("CONSTANT_COMPARISON");
  });

  it("flags forbid rules that read a nullable column unguarded", () => {
    const rule = { op: "eq", left: { var: "row.assignee_id" }, right: { var: "actor.id" } };
    const notNull = { op: "not", arg: { op: "is_null", arg: { var: "row.assignee_id" } } };
    expect(rowForbid(rule)).toContain("NULLABLE_FIELD_IN_FORBID");
    expect(rowForbid({ op: "and", args: [notNull, rule] })).not.toContain(
      "NULLABLE_FIELD_IN_FORBID",
    );
  });

  it("flags bare values used as conditions", () => {
    expect(rowForbid({ var: "row.title" })).toContain("NON_BOOLEAN_PREDICATE");
    expect(rowForbid({ lit: "yes" })).toContain("NON_BOOLEAN_PREDICATE");
  });

  it("flags one error code with two statuses", () => {
    const w = codes(
      mutate((d) => {
        d.commands.createTask.errors.TaskNotFound = 410;
      }),
    ).warnings;
    expect(w).toContain("ERROR_STATUS_CONFLICT");
  });

  it("flags names the runtime or generator cannot use", () => {
    const w = codes(
      mutate((d) => {
        d.types.Role = { kind: "enum", values: ["a"] };
        d.commands.projectTasks = d.commands.createTask;
        d.service.name = "Task\nCREATE TABLE x (y TEXT);";
      }),
    ).warnings;
    expect(w).toEqual(
      expect.arrayContaining([
        "RESERVED_TYPE_NAME",
        "OPERATION_NAME_COLLISION",
        "SERVICE_CONTROL_CHARACTER",
      ]),
    );
  });
});

describe("diffSpecs coverage", () => {
  const diff = (fn: (d: Doc) => void) => diffSpecs(load("taskhub"), mutate(fn));

  it("reports nothing for a spec that only differs in key order", () => {
    const reorder = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(reorder)
        : typeof v === "object" && v !== null
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, reorder(x)]),
            )
          : v;
    const d = diffSpecs(load("taskhub"), reorder(load("taskhub")) as SrvSpec);
    expect([...d.dbChanges, ...d.contractChanges]).toEqual([]);
  });

  it("lets no attribute change unnoticed", () => {
    const base = load("taskhub");
    // choice_sets.<k>.key must equal <k>, so it cannot change on its own in a valid document.
    const benign = /^(service|derived)\.|^clients\.[^.]+\.label$|^choice_sets\.[^.]+\.key$/;
    const silent: string[] = [];
    for (const path of paths(base)) {
      const doc = structuredClone(base) as Doc;
      let cur = doc;
      for (const k of path.slice(0, -1)) cur = cur[k];
      const last = path[path.length - 1]!;
      const v = cur[last];
      if (typeof v === "object" && v !== null) continue;
      cur[last] = typeof v === "boolean" ? !v : typeof v === "number" ? v + 1 : `${v}_x`;
      const d = diffSpecs(base, doc);
      if (d.dbChanges.length + d.contractChanges.length === 0 && !benign.test(path.join("."))) {
        silent.push(path.join("."));
      }
    }
    expect(silent).toEqual([]);
  });

  const review: Array<[string, string, (d: Doc) => void]> = [
    [
      "removed field policy",
      "POLICY_WIDENED",
      (d) => delete d.entities.User.visibility.fields.email,
    ],
    [
      "default role",
      "DEFAULT_ROLE_CHANGED",
      (d) => {
        d.auth.default_role = "admin";
      },
    ],
    ["dropped filter", "UNCLASSIFIED_CHANGE", (d) => d.views.projectTasks.where.shift()],
    [
      "idempotency",
      "IDEMPOTENCY_WEAKENED",
      (d) => {
        d.commands.archiveTask.idempotency = "none";
      },
    ],
    [
      "optimistic lock",
      "UNCLASSIFIED_CHANGE",
      (d) => delete d.commands.archiveTask.target.optimistic_lock_param,
    ],
    ["writes", "COMMAND_CAPABILITY_WIDENED", (d) => d.commands.createTask.writes.push("User")],
    [
      "renamed view",
      "VIEW_ADDED",
      (d) => {
        d.views.renamed = d.views.projectTasks;
        delete d.views.projectTasks;
      },
    ],
  ];
  it.each(review)("sends %s to security review as %s", (_name, kind, fn) => {
    const hit = diff(fn).contractChanges.find((c) => c.kind === kind);
    expect(hit?.securityReviewRequired).toBe(true);
  });

  it("does not call added names on Object.prototype a change of something else", () => {
    const d = diff((doc) => {
      doc.views.valueOf = structuredClone(doc.views.projectTasks);
      doc.entities.Task.fields.constructor = { type: "string", nullable: true };
    });
    expect(d.contractChanges.some((c) => c.kind === "VIEW_ADDED")).toBe(true);
    expect(d.dbChanges.map((c) => c.kind)).toContain("ADD_FIELD");
  });

  it("classifies policy edits by direction and ignores reordering", () => {
    const inRoles = (roles: string[]) => ({
      op: "in",
      left: { var: "actor.role" },
      right: { lit: roles },
    });
    const between = (from: string[], to: string[]) => {
      const make = (roles: string[]) =>
        mutate((d) => {
          d.commands.createTask.access = { permit: [inRoles(roles)], forbid: [] };
        });
      return diffSpecs(make(from), make(to)).contractChanges.map((c) => c.kind);
    };
    expect(between(["admin", "member"], ["member", "admin"])).toEqual([]);
    expect(between(["admin", "member"], ["admin"])).toEqual(["POLICY_TIGHTENED"]);
    expect(between(["admin"], ["admin", "member"])).toEqual(["POLICY_WIDENED"]);
  });
});

describe("warnings about documents that behave differently per database", () => {
  const codes = (fn: (d: any) => void) => {
    const result = validateSpec(mutate(fn));
    expect(result.errors).toEqual([]);
    return result.warnings.map((w) => w.code);
  };
  const access = (left: unknown, right: unknown, op = "eq") => ({
    permit: [{ op, left, right }],
    forbid: [],
  });

  it.each<[string, (d: any) => void]>([
    [
      "UNPORTABLE_LITERAL",
      (d) => (d.entities.Task.fields.due = { type: "timestamp", default: "nå" }),
    ],
    ["UNPORTABLE_LITERAL", (d) => (d.entities.Task.fields.ext = { type: "uuid", default: "abc" })],
    [
      "UNPORTABLE_LITERAL",
      (d) =>
        (d.entities.Task.visibility.row = access(
          { var: "row.created_at" },
          { lit: "2026-01-01T00:00:00Z" },
          "gte",
        )),
    ],
    [
      "MIXED_TYPE_COMPARISON",
      (d) => (d.entities.Task.visibility.row = access({ var: "row.title" }, { var: "actor.id" })),
    ],
    [
      "IDENTIFIER_TOO_LONG",
      (d) => (d.entities.Task.fields["a".repeat(64)] = { type: "string", nullable: true }),
    ],
    ["STALE_INVALIDATION_MAP", (d) => delete d.derived],
  ])("%s", (code, fn) => {
    expect(codes(fn)).toContain(code);
  });

  it("reports roles that lose a choice set", () => {
    const from = mutate((d) => {
      d.choice_sets.task_category.managed_by_roles = ["admin", "member"];
    });
    const to = mutate((d) => {
      d.choice_sets.task_category.managed_by_roles = ["admin"];
    });
    expect(diffSpecs(from, to).contractChanges.map((c) => c.kind)).toEqual([
      "CHOICE_SET_ROLES_NARROWED",
    ]);
  });
});

describe("request.now, description and handler_notes", () => {
  const now = { var: "request.now" };
  const after = (left: unknown) => ({ permit: [{ op: "gt", left, right: now }], forbid: [] });

  it("accepts request.now in policies without warnings", () => {
    const result = validateSpec(
      mutate((d) => {
        d.entities.Task.visibility.row = after({ var: "row.created_at" });
      }),
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings.map((w) => w.code)).not.toContain("MIXED_TYPE_COMPARISON");
  });

  it.each<[string, (d: any) => void]>([
    [
      "UNKNOWN_REQUEST_FIELD",
      (d) => (d.entities.Task.visibility.row = after({ var: "request.ip" })),
    ],
    [
      "VAR_OUT_OF_SCOPE",
      (d) =>
        (d.entities.Task.invariants = {
          r: { op: "lt", left: { var: "row.created_at" }, right: now },
        }),
    ],
    ["TYPE_MISMATCH", (d) => (d.entities.Task.visibility.row = after({ var: "row.version" }))],
    ["STRUCT_WRONG_TYPE", (d) => (d.commands.createTask.handler_notes = "one string")],
    ["STRUCT_INVALID_VALUE", (d) => (d.commands.createTask.handler_notes = ["two\nlines"])],
    ["STRUCT_INVALID_VALUE", (d) => (d.entities.Task.description = "")],
  ])("rejects with %s", (code, fn) => {
    expect(validateSpec(mutate(fn)).errors.map((e) => e.code)).toContain(code);
  });

  it("lists changed text without asking for a security review", () => {
    const from = mutate((d) => {
      delete d.commands.createTask.handler_notes;
    });
    const to = mutate((d) => {
      d.entities.Task.fields.title.description = "x";
      d.commands.createTask.input.title.description = "x";
      d.commands.createTask.handler_notes = ["x"];
    });
    const changes = diffSpecs(from, to).contractChanges;
    expect(changes).toHaveLength(3);
    for (const c of changes) {
      expect(c).toMatchObject({ kind: "DETAIL_CHANGED", breaking: false });
      expect(c.securityReviewRequired).toBeUndefined();
    }
  });
});
