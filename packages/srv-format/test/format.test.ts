import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  diffSpecs,
  SCALAR_TYPES,
  SRV_FORMAT_FROZEN,
  SRV_FORMAT_VERSION,
  type SrvSpec,
  validateSpec,
} from "../src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function baseSpec(): SrvSpec {
  return {
    format: "srv/1",
    service: { id: "acme.demo", name: "Demo", version: "1.0.0" },
    clients: {
      web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true },
      agent: { label: "Agent", auth: "api_key", actor_kind: "agent", default_exposed: false },
    },
    auth: { roles: ["viewer", "member", "admin"], default_role: "member" },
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
      Item: {
        table: "item",
        fields: {
          id: { type: "uuid", primary: true, generated: "uuidv7", system: true },
          owner_id: { type: "uuid", references: { entity: "User", field: "id" } },
          title: { type: "string", constraints: { min_len: 1, max_len: 100 } },
          version: { type: "int", default: 1, optimistic_lock: true, system: true },
        },
        relations: {
          owner: { kind: "belongs_to", target: "User", foreign_key: "owner_id" },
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
      listItems: {
        from: "Item",
        access: {
          permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
          forbid: [],
        },
        clients: ["web"],
        fields: ["id", "title", "owner_id", "version"],
        include: {
          owner: { fields: ["id", "email"] },
        },
      },
    },
    commands: {
      updateItem: {
        access: {
          permit: [{ op: "eq", left: { var: "target.owner_id" }, right: { var: "actor.id" } }],
          forbid: [],
        },
        clients: ["web"],
        idempotency: "required",
        input: {
          item_id: { type: "uuid" },
          expected_version: { type: "int" },
          title: { type: "string" },
        },
        output: { item_id: { type: "uuid" }, version: { type: "int" } },
        errors: { ItemNotFound: 404, VersionConflict: 409 },
        target: {
          name: "item",
          entity: "Item",
          by: "item_id",
          lock: "for_update",
          optimistic_lock_param: "expected_version",
          not_found_error: "ItemNotFound",
          conflict_error: "VersionConflict",
        },
        reads: ["Item"],
        writes: ["Item"],
        emits: [],
      },
    },
  };
}

describe("@srv/format validateSpec", () => {
  it("accepts a valid srv/1 specification", () => {
    const res = validateSpec(baseSpec());
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it("rejects wrong format version", () => {
    const spec = { ...baseSpec(), format: "srv/99" };
    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "UNSUPPORTED_FORMAT" && e.path === "$.format")).toBe(
      true,
    );
  });

  it("rejects entity without primary key", () => {
    const spec = baseSpec();
    delete spec.entities.Item!.fields.id!.primary;
    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "INVALID_PRIMARY_KEY_COUNT")).toBe(true);
  });

  it("rejects unknown field in ExprIR and bad exists hop", () => {
    const spec = baseSpec();
    spec.entities.Item!.visibility.row.permit.push({
      op: "eq",
      left: { var: "row.nonexistent" },
      right: { lit: "x" },
    });
    spec.entities.Item!.visibility.row.permit.push({
      op: "exists",
      relation: "missing_rel",
      alias: "m",
      where: { op: "eq", left: { var: "m.id" }, right: { var: "actor.id" } },
    });
    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "UNKNOWN_FIELD")).toBe(true);
    expect(res.errors.some((e) => e.code === "UNKNOWN_RELATION")).toBe(true);
  });

  it("rejects optimistic_lock_param when entity lacks optimistic_lock field", () => {
    const spec = baseSpec();
    delete spec.entities.Item!.fields.version!.optimistic_lock;
    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "MISSING_OPTIMISTIC_LOCK_FIELD")).toBe(true);
  });

  it("rejects invalid client reference and missing target.by", () => {
    const spec = baseSpec();
    spec.views.listItems!.clients.push("ghost");
    spec.commands.updateItem!.target!.by = "missing_input";
    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "UNKNOWN_CLIENT")).toBe(true);
    expect(res.errors.some((e) => e.code === "MISSING_TARGET_BY_PARAM")).toBe(true);
  });

  it("warns on empty permit policy (default-deny)", () => {
    const spec = baseSpec();
    spec.entities.Item!.visibility.row.permit = [];
    const res = validateSpec(spec);
    expect(res.valid).toBe(true);
    expect(res.warnings.some((w) => w.code === "EMPTY_PERMIT_POLICY")).toBe(true);
  });
});

describe("@srv/format diffSpecs", () => {
  it("distinguishes non-destructive RENAME_FIELD from destructive DROP_FIELD", () => {
    const oldSpec = baseSpec();
    const renamedSpec = baseSpec();
    delete renamedSpec.entities.Item!.fields.title;
    renamedSpec.entities.Item!.fields.headline = {
      type: "string",
      renamed_from: "title",
    };

    const renameDiff = diffSpecs(oldSpec, renamedSpec);
    expect(renameDiff.hasDestructiveDbChanges).toBe(false);
    expect(renameDiff.dbChanges.some((c) => c.kind === "RENAME_FIELD" && !c.destructive)).toBe(
      true,
    );
    expect(renameDiff.hasBreakingContractChanges).toBe(true);
    expect(renameDiff.contractChanges.some((c) => c.kind === "FIELD_RENAMED" && c.breaking)).toBe(
      true,
    );

    const droppedSpec = baseSpec();
    delete droppedSpec.entities.Item!.fields.title;
    const dropDiff = diffSpecs(oldSpec, droppedSpec);
    expect(dropDiff.hasDestructiveDbChanges).toBe(true);
    expect(dropDiff.dbChanges.some((c) => c.kind === "DROP_FIELD" && c.destructive)).toBe(true);
  });

  it("allows dropping a deprecated field without blocking CI", () => {
    const oldSpec = baseSpec();
    oldSpec.entities.Item!.fields.title!.deprecated = true;
    const newSpec = baseSpec();
    delete newSpec.entities.Item!.fields.title;

    const diff = diffSpecs(oldSpec, newSpec);
    expect(diff.hasDestructiveDbChanges).toBe(false);
    expect(diff.dbChanges.some((c) => c.kind === "DROP_FIELD" && !c.destructive)).toBe(true);
  });

  it("classifies required vs optional command input additions and policy changes", () => {
    const oldSpec = baseSpec();
    const newSpec = baseSpec();
    newSpec.commands.updateItem!.input.note = { type: "string", optional: true };
    newSpec.commands.updateItem!.input.reason = { type: "string" };
    newSpec.entities.Item!.visibility.row.forbid.push({
      op: "eq",
      left: { var: "actor.role" },
      right: { lit: "viewer" },
    });
    newSpec.commands.updateItem!.access.permit.push({
      op: "eq",
      left: { var: "actor.role" },
      right: { lit: "admin" },
    });

    const diff = diffSpecs(oldSpec, newSpec);
    expect(
      diff.contractChanges.some((c) => c.kind === "INPUT_OPTIONAL_FIELD_ADDED" && !c.breaking),
    ).toBe(true);
    expect(
      diff.contractChanges.some((c) => c.kind === "INPUT_REQUIRED_FIELD_ADDED" && c.breaking),
    ).toBe(true);
    expect(diff.contractChanges.some((c) => c.kind === "POLICY_TIGHTENED")).toBe(true);
    expect(diff.hasSecurityReviewChanges).toBe(true);
  });

  it("flags AGENT_EXPOSED, PUBLIC_ACCESS_ADDED, AUTH_METHOD_WEAKENED, and CHOICE_SET_ROLES_WIDENED", () => {
    const oldSpec = baseSpec();
    oldSpec.choice_sets = { cat: { key: "cat", managed_by_roles: ["admin"] } };
    const newSpec = structuredClone(oldSpec);
    newSpec.commands.updateItem!.clients.push("agent");
    newSpec.views.listItems!.access.permit.push({ lit: true });
    newSpec.clients.web!.auth = "none";
    newSpec.choice_sets!.cat!.managed_by_roles.push("member");

    const diff = diffSpecs(oldSpec, newSpec);
    expect(diff.hasSecurityReviewChanges).toBe(true);
    expect(
      diff.contractChanges.some((c) => c.kind === "AGENT_EXPOSED" && c.securityReviewRequired),
    ).toBe(true);
    expect(
      diff.contractChanges.some(
        (c) => c.kind === "PUBLIC_ACCESS_ADDED" && c.securityReviewRequired,
      ),
    ).toBe(true);
    expect(
      diff.contractChanges.some(
        (c) => c.kind === "AUTH_METHOD_WEAKENED" && c.securityReviewRequired,
      ),
    ).toBe(true);
    expect(
      diff.contractChanges.some(
        (c) => c.kind === "CHOICE_SET_ROLES_WIDENED" && c.securityReviewRequired,
      ),
    ).toBe(true);
  });

  it("suggests close field/client names with Did you mean diagnostics", () => {
    const spec = baseSpec();
    spec.entities.Item!.visibility.row.permit.push({
      op: "eq",
      left: { var: "row.ownerId" },
      right: { var: "actor.id" },
    });
    spec.views.listItems!.clients.push("agnt");
    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    const fieldErr = res.errors.find((e) => e.code === "UNKNOWN_FIELD");
    expect(fieldErr?.message).toContain('Did you mean "owner_id"?');
    const clientErr = res.errors.find((e) => e.code === "UNKNOWN_CLIENT");
    expect(clientErr?.message).toContain('Did you mean "agent"?');
  });

  it("enforces frozen srv/1 structural lock and constants", () => {
    expect(SRV_FORMAT_VERSION).toBe("srv/1");
    expect(SRV_FORMAT_FROZEN).toBe(true);
    expect([...SCALAR_TYPES].sort()).toEqual([
      "bool",
      "email",
      "float",
      "int",
      "json",
      "string",
      "timestamp",
      "uuid",
    ]);

    const schema = JSON.parse(readFileSync(join(__dirname, "../srv-1.schema.json"), "utf8")) as {
      additionalProperties: boolean;
      properties: { format: { const: string } };
      $defs: {
        ExprCmp: { properties: { op: { enum: string[] } } };
        ClientDef: { properties: { auth: { enum: string[] }; actor_kind: { enum: string[] } } };
        CommandDef: { properties: { idempotency: { enum: string[] } } };
        FieldDef: { properties: Record<string, unknown> };
        ViewIncludeDef: { properties: Record<string, unknown> };
        CommandTargetDef: { properties: Record<string, unknown> };
      };
    };
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.format.const).toBe("srv/1");
    expect(schema.$defs.ExprCmp.properties.op.enum).toEqual([
      "eq",
      "neq",
      "lt",
      "lte",
      "gt",
      "gte",
      "in",
      "contains",
      "starts_with",
    ]);
    expect(schema.$defs.ClientDef.properties.auth.enum).toEqual([
      "session",
      "bearer",
      "api_key",
      "none",
    ]);
    expect(schema.$defs.ClientDef.properties.actor_kind.enum).toEqual([
      "user",
      "service",
      "agent",
      "anonymous",
    ]);
    expect(schema.$defs.CommandDef.properties.idempotency.enum).toEqual([
      "none",
      "optional",
      "required",
    ]);
    expect(schema.$defs.FieldDef.properties.array).toBeDefined();
    expect(schema.$defs.ViewIncludeDef.properties.limit).toBeDefined();
    expect(schema.$defs.ViewIncludeDef.properties.sort_by).toBeDefined();
    expect(schema.$defs.CommandTargetDef.properties.field).toBeDefined();
  });

  it("validates array restrictions, has_many FKs, target.field uniqueness, string/in ops, and invariant exists bans", () => {
    const spec = baseSpec();
    spec.entities.Item!.fields.tags = { type: "string", array: true };
    spec.entities.Item!.relations!.bad_children = {
      kind: "has_many",
      target: "Item",
      foreign_key: "missing_fk",
    };
    spec.entities.Item!.invariants = {
      no_exists: {
        op: "exists",
        relation: "owner",
        alias: "o",
        where: { op: "eq", left: { var: "o.id" }, right: { var: "actor.id" } },
      },
    };
    spec.views.listItems!.params = {
      single_title: { type: "string" },
      bad_num: { type: "int" },
    };
    spec.views.listItems!.where = [
      { field: "title", op: "in", param: "single_title" },
      { field: "title", op: "contains", param: "bad_num" },
    ];
    spec.commands.updateItem!.target!.field = "title"; // not primary or unique

    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    const codes = new Set(res.errors.map((e) => e.code));
    expect(codes.has("ARRAY_NOT_ALLOWED_ON_ENTITY")).toBe(true);
    expect(codes.has("UNKNOWN_FOREIGN_KEY")).toBe(true);
    expect(codes.has("INVARIANT_EXISTS_NOT_ALLOWED")).toBe(true);
    expect(codes.has("INVALID_IN_PARAM")).toBe(true);
    expect(codes.has("INVALID_STRING_OP")).toBe(true);
    expect(codes.has("INVALID_TARGET_FIELD")).toBe(true);
  });

  it("diffs enum removals, view removals, idempotency tightening, new public access, on_delete, and invariants", () => {
    const oldSpec = baseSpec();
    oldSpec.types = { Status: { kind: "enum", values: ["open", "closed"] } };
    oldSpec.entities.Item!.relations!.owner!.on_delete = "cascade";
    oldSpec.entities.Item!.invariants = {
      min_title: { op: "neq", left: { var: "row.title" }, right: { lit: "" } },
    };
    oldSpec.commands.updateItem!.idempotency = "optional";

    const newSpec = structuredClone(oldSpec);
    newSpec.types!.Status!.values = ["open"];
    newSpec.views.listItems!.fields = ["id"];
    delete newSpec.views.listItems!.include;
    newSpec.commands.updateItem!.idempotency = "required";
    newSpec.entities.Item!.relations!.owner!.on_delete = "restrict";
    newSpec.entities.Item!.invariants = {};
    newSpec.views.publicList = {
      from: "Item",
      access: { permit: [{ lit: true }], forbid: [] },
      clients: ["web"],
      fields: ["id"],
    };

    const diff = diffSpecs(oldSpec, newSpec);
    const kinds = new Set(diff.contractChanges.map((c) => c.kind));
    expect(kinds.has("ENUM_VALUE_REMOVED")).toBe(true);
    expect(kinds.has("VIEW_FIELD_REMOVED")).toBe(true);
    expect(kinds.has("VIEW_INCLUDE_REMOVED")).toBe(true);
    expect(kinds.has("IDEMPOTENCY_TIGHTENED")).toBe(true);
    expect(kinds.has("RELATION_ON_DELETE_CHANGED")).toBe(true);
    expect(kinds.has("INVARIANT_CHANGED")).toBe(true);
    expect(kinds.has("PUBLIC_ACCESS_ADDED")).toBe(true);
    expect(diff.hasBreakingContractChanges).toBe(true);
    expect(diff.hasSecurityReviewChanges).toBe(true);
  });

  it("catches ExprIR roles, actor kinds, enum values, type mismatches, ordering errors, alias footguns, and view.access exists", () => {
    const spec = baseSpec();
    spec.types = { Status: { kind: "enum", values: ["open", "closed"] } };
    spec.entities.Item!.fields.status = { type: "Status", default: "open" };
    spec.entities.Item!.fields.active = { type: "bool", default: true };
    spec.entities.Item!.fields.count = { type: "int", default: 0 };
    spec.entities.Item!.visibility.row.permit.push(
      { op: "eq", left: { var: "actor.role" }, right: { lit: "admn" } },
      { op: "eq", left: { var: "actor.kind" }, right: { lit: "agnt" } },
      { op: "eq", left: { var: "row.status" }, right: { lit: "opne" } },
      { op: "eq", left: { var: "row.active" }, right: { lit: 42 } },
      { op: "gt", left: { var: "row.active" }, right: { lit: true } },
      { op: "in", left: { var: "row.count" }, right: { var: "row.count" } },
      {
        op: "exists",
        relation: "owner",
        alias: "o",
        where: {
          op: "and",
          args: [
            { op: "eq", left: { var: "o.id" }, right: { lit: "o.id" } },
            {
              op: "exists",
              root: "o",
              relation: "owner",
              alias: "o",
              where: { lit: true },
            },
          ],
        },
      },
    );
    spec.views.listItems!.access.permit.push({
      op: "exists",
      relation: "owner",
      alias: "u",
      where: { op: "eq", left: { var: "u.id" }, right: { var: "actor.id" } },
    });

    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    const byCode = (code: string) => res.errors.find((e) => e.code === code);
    expect(byCode("UNKNOWN_ROLE")?.message).toContain('Did you mean "admin"?');
    expect(byCode("UNKNOWN_ACTOR_KIND")?.message).toContain('Did you mean "agent"?');
    expect(byCode("UNKNOWN_ENUM_VALUE")?.message).toContain('Did you mean "open"?');
    expect(byCode("TYPE_MISMATCH")).toBeDefined();
    expect(byCode("INVALID_ORDERING_TYPE")).toBeDefined();
    expect(byCode("INVALID_IN_RIGHT_OPERAND")).toBeDefined();
    expect(byCode("LIKELY_UNBOUND_ALIAS_LITERAL")).toBeDefined();
    expect(byCode("DUPLICATE_EXISTS_ALIAS")).toBeDefined();
    expect(byCode("EXISTS_NOT_ALLOWED_IN_VIEW_ACCESS")).toBeDefined();
  });

  it("catches invalid defaults, constraint ranges, duplicates, table collisions, circular required FKs, on_delete set_null, has_many mismatch, include depth, and view/command contract errors", () => {
    const spec = baseSpec();
    spec.auth.roles.push("admin"); // duplicate
    spec.types = { Mode: { kind: "enum", values: ["fast", "fast"] } };
    spec.entities.Item!.fields.score = {
      type: "int",
      default: 99,
      constraints: { min: 10, max: 5 },
    };
    spec.entities.Item!.fields.mode = { type: "Mode", default: "fst" };
    spec.entities.Item!.fields.flag = { type: "bool", default: "yes" as unknown as boolean };
    spec.entities.Item!.fields.meta = { type: "json" };
    spec.entities.Item!.relations!.owner!.on_delete = "set_null"; // owner_id is not nullable
    spec.entities.Item!.relations!.bad_hm = {
      kind: "has_many",
      target: "Item",
      foreign_key: "owner_id", // references User, not Item
    };
    spec.entities.CycleA = {
      table: "cycle_a",
      fields: {
        id: { type: "uuid", primary: true },
        b_id: { type: "uuid", references: { entity: "CycleB", field: "id" } },
      },
      relations: { b: { kind: "belongs_to", target: "CycleB", foreign_key: "b_id" } },
      visibility: { row: { permit: [{ lit: true }], forbid: [] } },
    };
    spec.entities.CycleB = {
      table: "cycle_a", // duplicate table name!
      fields: {
        id: { type: "uuid", primary: true },
        a_id: { type: "uuid", references: { entity: "CycleA", field: "id" } },
      },
      relations: { a: { kind: "belongs_to", target: "CycleA", foreign_key: "a_id" } },
      visibility: { row: { permit: [{ lit: true }], forbid: [] } },
    };
    spec.views.listItems!.params = {
      title_filter: { type: "int", optional: true },
    };
    spec.views.listItems!.where = [{ field: "title", op: "eq", param: "title_filter" }];
    spec.views.listItems!.sort_by = ["meta"];
    spec.views.listItems!.query_limits = { default_limit: 50, max_limit: 10, max_depth: 0 };
    spec.commands.updateItem!.errors.BadStatus = 200;
    spec.commands.updateItem!.input.expected_version = { type: "string" };
    spec.commands.updateItem!.input.item_id = { type: "int" };
    spec.commands.updateItem!.idempotency_ttl_seconds = 0;

    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    const codes = new Set(res.errors.map((e) => e.code));
    expect(codes.has("DUPLICATE_VALUE")).toBe(true);
    expect(codes.has("DUPLICATE_TABLE_NAME")).toBe(true);
    expect(codes.has("INVALID_CONSTRAINT_RANGE")).toBe(true);
    expect(codes.has("INVALID_DEFAULT_CONSTRAINT")).toBe(true);
    expect(codes.has("UNKNOWN_ENUM_VALUE")).toBe(true);
    expect(codes.has("INVALID_DEFAULT_TYPE")).toBe(true);
    expect(codes.has("INVALID_ON_DELETE_SET_NULL")).toBe(true);
    expect(codes.has("HAS_MANY_FK_MISMATCH")).toBe(true);
    expect(codes.has("CIRCULAR_REQUIRED_FK")).toBe(true);
    expect(codes.has("WHERE_OPTIONAL_MISMATCH")).toBe(true);
    expect(codes.has("WHERE_TYPE_MISMATCH")).toBe(true);
    expect(codes.has("UNSORTABLE_FIELD_TYPE")).toBe(true);
    expect(codes.has("INVALID_QUERY_LIMITS")).toBe(true);
    expect(codes.has("INCLUDE_DEPTH_EXCEEDS_MAX_DEPTH")).toBe(true);
    expect(codes.has("INVALID_ERROR_STATUS")).toBe(true);
    expect(codes.has("TARGET_BY_TYPE_MISMATCH")).toBe(true);
    expect(codes.has("INVALID_OPTIMISTIC_LOCK_PARAM_TYPE")).toBe(true);
    expect(codes.has("INVALID_IDEMPOTENCY_TTL")).toBe(true);
  });

  it("emits helpful compiler warnings for empty clients, anon mismatches, missing _id suffix, and protected PK", () => {
    const spec = baseSpec();
    spec.clients.anon = {
      label: "Anon",
      auth: "none",
      actor_kind: "anonymous",
      default_exposed: false,
    };
    spec.entities.Item!.fields.creator = {
      type: "uuid",
      references: { entity: "User", field: "id" },
    };
    spec.entities.Item!.visibility.fields = {
      id: { permit: [{ lit: true }], forbid: [] },
    };
    spec.views.emptyView = {
      from: "Item",
      access: { permit: [{ lit: true }], forbid: [] },
      clients: [],
      fields: ["id"],
    };
    spec.views.publicWithoutAnon = {
      from: "Item",
      access: { permit: [{ lit: true }], forbid: [] },
      clients: ["web"],
      fields: ["id"],
    };
    spec.views.anonDenied = {
      from: "Item",
      access: {
        permit: [{ op: "neq", left: { var: "actor.id" }, right: { lit: null } }],
        forbid: [],
      },
      clients: ["anon"],
      fields: ["id"],
    };

    const res = validateSpec(spec);
    expect(res.valid).toBe(true);
    const wCodes = new Set(res.warnings.map((w) => w.code));
    expect(wCodes.has("FK_MISSING_ID_SUFFIX")).toBe(true);
    expect(wCodes.has("PROTECTED_PRIMARY_KEY")).toBe(true);
    expect(wCodes.has("EMPTY_CLIENTS")).toBe(true);
    expect(wCodes.has("PUBLIC_POLICY_WITHOUT_ANON_CLIENT")).toBe(true);
    expect(wCodes.has("ANON_CLIENT_DENIED_BY_POLICY")).toBe(true);
  });

  it("rejects incompatible field constraints (min/max on string, min_len/pattern on int, negative min_len)", () => {
    const spec = baseSpec();
    spec.entities.Item!.fields.label = {
      type: "string",
      constraints: { min: 1, max: 50 },
    };
    spec.entities.Item!.fields.count = {
      type: "int",
      constraints: { min_len: 1, pattern: "^\\d+$" },
    };
    spec.entities.Item!.fields.code = {
      type: "string",
      constraints: { min_len: -1 },
    };

    const res = validateSpec(spec);
    expect(res.valid).toBe(false);
    const labelErr = res.errors.find(
      (e) =>
        e.path === "$.entities.Item.fields.label.constraints" &&
        e.code === "INCOMPATIBLE_FIELD_CONSTRAINT",
    );
    expect(labelErr?.message).toContain(".length(min, max)");
    expect(
      res.errors.some(
        (e) =>
          e.path === "$.entities.Item.fields.count.constraints" &&
          e.code === "INCOMPATIBLE_FIELD_CONSTRAINT",
      ),
    ).toBe(true);
    expect(
      res.errors.some(
        (e) =>
          e.path === "$.entities.Item.fields.code.constraints" &&
          e.code === "INVALID_CONSTRAINT_RANGE",
      ),
    ).toBe(true);
  });
});

describe("Format freeze", () => {
  it("keeps srv-1.schema.json byte for byte", () => {
    const text = readFileSync(new URL("../srv-1.schema.json", import.meta.url), "utf8");
    const hash = createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");
    expect(hash, "srv/1 is frozen: a schema change requires srv/2").toBe(
      "42d52dc8f3ca849219b7e56b0e78c6d88e820f9ce9b7489243a8afc992b8ef56",
    );
  });

  it("accepts every committed example document without warnings", () => {
    const examples = new URL("../../../examples/", import.meta.url);
    for (const name of readdirSync(examples)) {
      const doc = JSON.parse(readFileSync(new URL(`${name}/dist/srv.json`, examples), "utf8"));
      expect(validateSpec(doc), name).toEqual({ valid: true, errors: [], warnings: [] });
    }
  });
});
