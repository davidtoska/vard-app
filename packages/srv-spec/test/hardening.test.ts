import { validateSpec } from "@srv/format";
import { describe, expect, it } from "vitest";
import {
  allow,
  command,
  defineService,
  desugarService,
  e,
  entity,
  f,
  forbid,
  rel,
  type ServiceDefinition,
  view,
} from "../src/index.js";

const visibility = { row: allow.authenticated() };
const service = (patch: Partial<ServiceDefinition>): ServiceDefinition =>
  defineService({
    service: { id: "t.demo", name: "Demo", version: "1.0.0" },
    clients: {
      web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
    },
    auth: { roles: ["viewer", "member", "admin"], default_role: "member" },
    entities: [],
    views: [],
    commands: [],
    ...patch,
  });
const build = (patch: Partial<ServiceDefinition>) => desugarService(service(patch));
const doc = (fields: Record<string, unknown>, extra: object = {}) =>
  entity("Doc", { fields, visibility, ...extra } as never);

describe("desugarService rejects mistakes that used to pass silently", () => {
  it.each(["id", "created_at", "updated_at", "version", "created_by_id"])(
    "redefining the system field %s",
    (name) => {
      expect(() => build({ entities: [doc({ [name]: f.string() })] })).toThrow(name);
      expect(() => build({ user_entity: { fields: { [name]: f.string() } } })).toThrow(name);
    },
  );

  it("redefining a built-in User field", () => {
    expect(() => build({ user_entity: { fields: { role: f.string() } } })).toThrow('"role"');
    expect(() => build({ user_entity: { fields: { phone: f.string() } } })).not.toThrow();
  });

  it("a field and a relation with the same name", () => {
    expect(() =>
      build({ entities: [doc({ owner_id: f.ref("User"), owner: f.string() })] }),
    ).toThrow(/field "owner" and a relation "owner"/);
    expect(() =>
      build({
        entities: [
          doc({ boss_id: f.ref("User") }, { relations: { boss: rel.hasMany("Doc", "boss_id") } }),
        ],
      }),
    ).toThrow(/collides/);
  });

  it("unknown keys and missing required keys, by name", () => {
    const entities = [doc({ title: f.string() })];
    const v = { from: "Doc", access: allow.authenticated(), fields: ["title"] };
    expect(() =>
      build({ entities, views: [view("docs", { ...v, row_scop: {} } as never)] }),
    ).toThrow('view("docs") has unknown key "row_scop". Did you mean "row_scope"?');
    expect(() => build({ entities: [entity("Doc", { fields: {} } as never)] })).toThrow(
      'entity("Doc") is missing required key "visibility"',
    );
  });

  it("a misspelled reference in input, params and output", () => {
    const cmd = command("doIt", {
      access: allow.authenticated(),
      input: { doc_id: f.ref("Dok") },
      output: {},
    });
    expect(() => build({ entities: [doc({ title: f.string() })], commands: [cmd] })).toThrow(
      'Input "doIt.doc_id" references unknown entity or enum "Dok". Did you mean "Doc"?',
    );
  });

  it("a builder function that was not called", () => {
    expect(() => build({ entities: [doc({ title: f.string })] })).toThrow('Field "Doc.title"');
  });

  it(".optimisticLock(), which never had an effect", () => {
    expect(() => build({ entities: [doc({ rev: f.int().optimisticLock() })] })).toThrow("version");
  });

  it("choice sets with conflicting roles, in either order", () => {
    const a = f.choice("kind", { managed_by_roles: ["admin"] });
    const b = f.choice("kind", { managed_by_roles: ["member"] });
    expect(() => build({ entities: [doc({ a_id: a, b_id: b })] })).toThrow("conflicting");
    const plain = f.choice("kind");
    const one = build({ entities: [doc({ a_id: plain, b_id: b })] });
    const two = build({ entities: [doc({ a_id: b, b_id: plain })] });
    expect(one.choice_sets).toEqual({ kind: { key: "kind", managed_by_roles: ["member"] } });
    expect(two.choice_sets).toEqual(one.choice_sets);
  });

  it("values JSON cannot hold", () => {
    expect(() => build({ entities: [doc({ n: f.float().default(Number.NaN) })] })).toThrow("NaN");
  });
});

describe("policy builders", () => {
  it("reject arrays, empty lists and plain expressions", () => {
    expect(() => forbid.role(["viewer"] as never)).toThrow("forbid.role()");
    expect(() => allow.role()).toThrow("allow.role()");
    expect(() => allow.all()).toThrow("allow.public()");
    expect(() => forbid.any()).toThrow("forbid.any()");
    expect(() => allow.any(e.eq("actor.role", "admin") as never)).toThrow("allow.where");
    const withRow = (row: unknown) =>
      build({ entities: [entity("Doc", { fields: {}, visibility: { row } } as never)] });
    expect(() => withRow(e.eq("actor.role", "admin"))).toThrow("allow.where");
    expect(() => withRow({ permit: allow.public(), forbids: [] })).toThrow('"forbids"');
  });

  it("reject exists aliases that shadow a variable root or an internal alias", () => {
    for (const alias of ["row", "_t", 'a"b']) {
      expect(() => e.exists("memberships", alias, e.lit(true))).toThrow("alias");
    }
  });

  it("warn about a misspelled variable root", () => {
    const spec = build({
      entities: [
        entity("Doc", {
          fields: { status: f.string() },
          visibility: {
            row: { permit: allow.authenticated(), forbid: forbid.where(e.eq("rwo.status", "x")) },
          },
        }),
      ],
      views: [view("docs", { from: "Doc", access: allow.authenticated(), fields: ["status"] })],
    });
    expect(validateSpec(spec).warnings.map((w) => w.code)).toContain("LIKELY_VAR_PATH_LITERAL");
  });
});

describe("generated JSON", () => {
  const spec = build({
    entities: [
      entity("Project", {
        fields: { name: f.string() },
        relations: { memberships: rel.hasMany("Membership", "project_id") },
        visibility: {
          row: allow.where(e.exists("memberships", "m", (m) => e.eq(m.user_id!, "actor.id"))),
        },
      }),
      entity("Membership", {
        fields: { project_id: f.ref("Project"), user_id: f.ref("User") },
        visibility,
      }),
    ],
    views: [
      view("myProjects", { from: "Project", access: allow.authenticated(), fields: ["name"] }),
    ],
    commands: [
      command("addMember", {
        access: allow.authenticated(),
        input: { kind_id: f.choice("member_kind") },
        output: { picked_id: f.choice("only_in_output") },
        writes: ["Membership"],
      }),
    ],
  });

  it("invalidates views whose visibility depends on a written entity through exists()", () => {
    expect(spec.derived?.invalidation_map).toEqual({ addMember: ["myProjects"] });
  });

  it("registers choice sets wherever they are used", () => {
    expect(Object.keys(spec.choice_sets ?? {})).toEqual(["member_kind", "only_in_output"]);
  });

  it("is identical before and after serialization, and valid", () => {
    expect(JSON.parse(JSON.stringify(spec))).toStrictEqual(spec);
    expect(validateSpec(spec).errors).toEqual([]);
  });

  it("does not share objects with the input", () => {
    const copy = desugarService(spec);
    expect(copy).toEqual(spec);
    expect(copy.entities).not.toBe(spec.entities);
  });
});
