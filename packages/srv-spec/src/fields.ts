import type { FieldConstraints, ScalarValue } from "@srv/format";

export interface NamedEntityRef {
  readonly __kind: "entity";
  readonly name: string;
}

export interface NamedEnumRef {
  readonly __kind: "enum";
  readonly name: string;
}

export interface FieldBuilderData {
  type: string;
  isRef: boolean;
  refTargetName?: string;
  refTargetKind?: "entity" | "enum" | "unknown";
  onDelete?: "cascade" | "restrict" | "set_null";
  choiceSetKey?: string;
  choiceManagedByRoles?: string[];
  nullable: boolean;
  optional: boolean;
  array: boolean;
  unique: boolean;
  hasDefault: boolean;
  defaultValue?: ScalarValue;
  constraints: FieldConstraints;
  optimisticLock: boolean;
  renamedFrom?: string;
  deprecated: boolean;
  description?: string;
}

export type FieldKind = "string" | "number" | "ref" | "other";

export class FieldBuilder<TKind extends FieldKind = FieldKind> {
  public readonly __kind = "field" as const;
  public readonly __fieldKind?: TKind;
  public readonly _data: FieldBuilderData;

  constructor(data: Partial<FieldBuilderData> & { type: string }) {
    this._data = {
      type: data.type,
      isRef: data.isRef ?? false,
      refTargetName: data.refTargetName,
      refTargetKind: data.refTargetKind,
      onDelete: data.onDelete,
      choiceSetKey: data.choiceSetKey,
      choiceManagedByRoles: data.choiceManagedByRoles,
      nullable: data.nullable ?? false,
      optional: data.optional ?? false,
      array: data.array ?? false,
      unique: data.unique ?? false,
      hasDefault: data.hasDefault ?? false,
      defaultValue: data.defaultValue,
      constraints: { ...(data.constraints ?? {}) },
      optimisticLock: data.optimisticLock ?? false,
      renamedFrom: data.renamedFrom,
      deprecated: data.deprecated ?? false,
      description: data.description,
    };
  }

  private clone(patch: Partial<FieldBuilderData>): FieldBuilder<TKind> {
    return new FieldBuilder<TKind>({
      ...this._data,
      ...patch,
      constraints: { ...this._data.constraints, ...(patch.constraints ?? {}) },
    });
  }

  optional(): FieldBuilder<TKind> {
    return this.clone({ optional: true, nullable: true });
  }

  nullable(): FieldBuilder<TKind> {
    return this.clone({ nullable: true });
  }

  unique(): FieldBuilder<TKind> {
    return this.clone({ unique: true });
  }

  default(value: ScalarValue): FieldBuilder<TKind> {
    return this.clone({ hasDefault: true, defaultValue: value });
  }

  length(this: FieldBuilder<"string">, min: number, max?: number): FieldBuilder<"string"> {
    const constraints: FieldConstraints = { ...this._data.constraints, min_len: min };
    if (max !== undefined) constraints.max_len = max;
    return this.clone({ constraints });
  }

  min(this: FieldBuilder<"number">, value: number): FieldBuilder<"number"> {
    return this.clone({ constraints: { ...this._data.constraints, min: value } });
  }

  max(this: FieldBuilder<"number">, value: number): FieldBuilder<"number"> {
    return this.clone({ constraints: { ...this._data.constraints, max: value } });
  }

  pattern(this: FieldBuilder<"string">, regex: string): FieldBuilder<"string"> {
    return this.clone({ constraints: { ...this._data.constraints, pattern: regex } });
  }

  renamedFrom(oldName: string): FieldBuilder<TKind> {
    return this.clone({ renamedFrom: oldName });
  }

  /** Text for readers of the API, such as OpenAPI and MCP clients. */
  describe(text: string): FieldBuilder<TKind> {
    return this.clone({ description: text });
  }

  deprecated(): FieldBuilder<TKind> {
    return this.clone({ deprecated: true });
  }

  /** @deprecated Has no effect: every entity already has `version` as its lock field. Throws at build. */
  optimisticLock(): FieldBuilder<TKind> {
    return this.clone({ optimisticLock: true });
  }

  onDelete(
    this: FieldBuilder<"ref">,
    action: "cascade" | "restrict" | "set_null",
  ): FieldBuilder<"ref"> {
    return this.clone({ onDelete: action });
  }

  array(): FieldBuilder<TKind> {
    return this.clone({ array: true });
  }
}

export interface ChoiceOptions {
  managed_by_roles?: string[];
}

export const f = {
  uuid: (): FieldBuilder<"other"> => new FieldBuilder<"other">({ type: "uuid" }),
  string: (): FieldBuilder<"string"> => new FieldBuilder<"string">({ type: "string" }),
  int: (): FieldBuilder<"number"> => new FieldBuilder<"number">({ type: "int" }),
  float: (): FieldBuilder<"number"> => new FieldBuilder<"number">({ type: "float" }),
  bool: (): FieldBuilder<"other"> => new FieldBuilder<"other">({ type: "bool" }),
  timestamp: (): FieldBuilder<"other"> => new FieldBuilder<"other">({ type: "timestamp" }),
  email: (): FieldBuilder<"string"> => new FieldBuilder<"string">({ type: "email" }),
  json: (): FieldBuilder<"other"> => new FieldBuilder<"other">({ type: "json" }),
  ref: (target: string | NamedEntityRef | NamedEnumRef): FieldBuilder<"ref"> => {
    if (typeof target === "string") {
      return new FieldBuilder<"ref">({
        type: target,
        isRef: true,
        refTargetName: target,
        refTargetKind: "unknown",
      });
    }
    if (target.__kind === "enum") {
      return new FieldBuilder<"ref">({
        type: target.name,
        isRef: true,
        refTargetName: target.name,
        refTargetKind: "enum",
      });
    }
    return new FieldBuilder<"ref">({
      type: "uuid",
      isRef: true,
      refTargetName: target.name,
      refTargetKind: "entity",
    });
  },
  choice: (setKey: string, opts?: ChoiceOptions): FieldBuilder<"ref"> =>
    new FieldBuilder<"ref">({
      type: "uuid",
      choiceSetKey: setKey,
      choiceManagedByRoles: opts?.managed_by_roles,
    }),
  array: <K extends FieldKind>(item: FieldBuilder<K>): FieldBuilder<K> => item.array(),
};
