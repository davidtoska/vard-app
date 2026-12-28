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
}

export class FieldBuilder {
  public readonly __kind = "field" as const;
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
    };
  }

  private clone(patch: Partial<FieldBuilderData>): FieldBuilder {
    return new FieldBuilder({
      ...this._data,
      ...patch,
      constraints: { ...this._data.constraints, ...(patch.constraints ?? {}) },
    });
  }

  optional(): FieldBuilder {
    return this.clone({ optional: true, nullable: true });
  }

  nullable(): FieldBuilder {
    return this.clone({ nullable: true });
  }

  unique(): FieldBuilder {
    return this.clone({ unique: true });
  }

  default(value: ScalarValue): FieldBuilder {
    return this.clone({ hasDefault: true, defaultValue: value });
  }

  length(min: number, max?: number): FieldBuilder {
    const constraints: FieldConstraints = { ...this._data.constraints, min_len: min };
    if (max !== undefined) constraints.max_len = max;
    return this.clone({ constraints });
  }

  min(value: number): FieldBuilder {
    return this.clone({ constraints: { ...this._data.constraints, min: value } });
  }

  max(value: number): FieldBuilder {
    return this.clone({ constraints: { ...this._data.constraints, max: value } });
  }

  pattern(regex: string): FieldBuilder {
    return this.clone({ constraints: { ...this._data.constraints, pattern: regex } });
  }

  renamedFrom(oldName: string): FieldBuilder {
    return this.clone({ renamedFrom: oldName });
  }

  deprecated(): FieldBuilder {
    return this.clone({ deprecated: true });
  }

  optimisticLock(): FieldBuilder {
    return this.clone({ optimisticLock: true });
  }

  onDelete(action: "cascade" | "restrict" | "set_null"): FieldBuilder {
    return this.clone({ onDelete: action });
  }

  array(): FieldBuilder {
    return this.clone({ array: true });
  }
}

export interface ChoiceOptions {
  managed_by_roles?: string[];
}

export const f = {
  uuid: () => new FieldBuilder({ type: "uuid" }),
  string: () => new FieldBuilder({ type: "string" }),
  int: () => new FieldBuilder({ type: "int" }),
  float: () => new FieldBuilder({ type: "float" }),
  bool: () => new FieldBuilder({ type: "bool" }),
  timestamp: () => new FieldBuilder({ type: "timestamp" }),
  email: () => new FieldBuilder({ type: "email" }),
  json: () => new FieldBuilder({ type: "json" }),
  ref: (target: string | NamedEntityRef | NamedEnumRef): FieldBuilder => {
    if (typeof target === "string") {
      return new FieldBuilder({
        type: target,
        isRef: true,
        refTargetName: target,
        refTargetKind: "unknown",
      });
    }
    if (target.__kind === "enum") {
      return new FieldBuilder({
        type: target.name,
        isRef: true,
        refTargetName: target.name,
        refTargetKind: "enum",
      });
    }
    return new FieldBuilder({
      type: "uuid",
      isRef: true,
      refTargetName: target.name,
      refTargetKind: "entity",
    });
  },
  choice: (setKey: string, opts?: ChoiceOptions): FieldBuilder =>
    new FieldBuilder({
      type: "uuid",
      choiceSetKey: setKey,
      choiceManagedByRoles: opts?.managed_by_roles,
    }),
  array: (item: FieldBuilder): FieldBuilder => item.array(),
};
