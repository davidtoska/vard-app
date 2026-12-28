import type {
  ContractChange,
  DbChange,
  FieldDef,
  PolicyBlock,
  SpecDiff,
  SrvSpec,
} from "./types.js";

function canonicalExpr(expr: unknown): string {
  return JSON.stringify(expr);
}

function diffPolicies(
  target: string,
  oldPol: PolicyBlock | undefined,
  newPol: PolicyBlock | undefined,
  contractChanges: ContractChange[],
) {
  if (!oldPol && !newPol) return;
  const oldPermit = new Set((oldPol?.permit ?? []).map(canonicalExpr));
  const newPermit = new Set((newPol?.permit ?? []).map(canonicalExpr));
  const oldForbid = new Set((oldPol?.forbid ?? []).map(canonicalExpr));
  const newForbid = new Set((newPol?.forbid ?? []).map(canonicalExpr));

  const addedPermit = [...newPermit].some((p) => !oldPermit.has(p));
  const removedPermit = [...oldPermit].some((p) => !newPermit.has(p));
  const addedForbid = [...newForbid].some((f) => !oldForbid.has(f));
  const removedForbid = [...oldForbid].some((f) => !newForbid.has(f));

  if (addedForbid || removedPermit) {
    contractChanges.push({
      kind: "POLICY_TIGHTENED",
      target,
      breaking: false,
      note: "Policy is stricter (added forbid or removed permit). May block existing flows safely.",
    });
  }
  if (addedPermit || removedForbid) {
    const oldHasPublic = oldPermit.has('{"lit":true}');
    const newHasPublic = newPermit.has('{"lit":true}');
    if (!oldHasPublic && newHasPublic) {
      contractChanges.push({
        kind: "PUBLIC_ACCESS_ADDED",
        target,
        breaking: false,
        securityReviewRequired: true,
        note: "Policy now permits public (unauthenticated) access via allow.public(). Requires security review.",
      });
    } else {
      contractChanges.push({
        kind: "POLICY_WIDENED",
        target,
        breaking: false,
        securityReviewRequired: true,
        note: "Policy grants broader access (added permit or removed forbid). Requires security review.",
      });
    }
  }
}

function isAgentClient(spec: SrvSpec, clientId: string): boolean {
  return spec.clients[clientId]?.actor_kind === "agent";
}

function isFieldOptional(field: FieldDef): boolean {
  return field.optional === true || field.nullable === true || field.default !== undefined;
}

function policyHasPublicPermit(policy: PolicyBlock | undefined): boolean {
  return Boolean(policy?.permit.some((p) => canonicalExpr(p) === '{"lit":true}'));
}

const IDEMPOTENCY_RANK: Record<string, number> = { none: 0, optional: 1, required: 2 };

export function diffSpecs(oldSpec: SrvSpec, newSpec: SrvSpec): SpecDiff {
  const dbChanges: DbChange[] = [];
  const contractChanges: ContractChange[] = [];

  // 0. Client auth / actor_kind / default_exposed & choice_set role regressions
  for (const [cid, newClient] of Object.entries(newSpec.clients)) {
    const oldClient = oldSpec.clients[cid];
    if (!oldClient) {
      if (newClient.actor_kind === "agent" && newClient.default_exposed) {
        contractChanges.push({
          kind: "AUTH_METHOD_WEAKENED",
          target: `client.${cid}`,
          breaking: false,
          securityReviewRequired: true,
          note: `New agent client "${cid}" has default_exposed: true. Explicit opt-in is recommended.`,
        });
      }
      continue;
    }
    if (oldClient.auth !== "none" && newClient.auth === "none") {
      contractChanges.push({
        kind: "AUTH_METHOD_WEAKENED",
        target: `client.${cid}`,
        field: "auth",
        from: oldClient.auth,
        breaking: false,
        securityReviewRequired: true,
        note: `Client "${cid}" auth weakened from "${oldClient.auth}" to "none".`,
      });
    }
    if (oldClient.actor_kind !== newClient.actor_kind) {
      contractChanges.push({
        kind: "AUTH_METHOD_WEAKENED",
        target: `client.${cid}`,
        field: "actor_kind",
        from: oldClient.actor_kind,
        breaking: false,
        securityReviewRequired: true,
        note: `Client "${cid}" actor_kind changed from "${oldClient.actor_kind}" to "${newClient.actor_kind}".`,
      });
    }
    if (
      newClient.actor_kind === "agent" &&
      !oldClient.default_exposed &&
      newClient.default_exposed
    ) {
      contractChanges.push({
        kind: "AUTH_METHOD_WEAKENED",
        target: `client.${cid}`,
        field: "default_exposed",
        breaking: false,
        securityReviewRequired: true,
        note: `Agent client "${cid}" switched to default_exposed: true.`,
      });
    }
  }

  for (const [ckey, newCs] of Object.entries(newSpec.choice_sets ?? {})) {
    const oldCs = oldSpec.choice_sets?.[ckey];
    if (!oldCs) continue;
    const oldRoles = new Set(oldCs.managed_by_roles);
    const addedRoles = newCs.managed_by_roles.filter((r) => !oldRoles.has(r));
    if (addedRoles.length > 0) {
      contractChanges.push({
        kind: "CHOICE_SET_ROLES_WIDENED",
        target: `choice_set.${ckey}`,
        field: addedRoles.join(","),
        breaking: false,
        securityReviewRequired: true,
        note: `Added role(s) [${addedRoles.join(", ")}] to choice_set "${ckey}" managed_by_roles.`,
      });
    }
  }

  // 0.5 Enum types
  const oldTypes = oldSpec.types ?? {};
  const newTypes = newSpec.types ?? {};
  for (const [tname, newEnum] of Object.entries(newTypes)) {
    const oldEnum = oldTypes[tname];
    if (!oldEnum) continue;
    const oldVals = new Set(oldEnum.values);
    const newVals = new Set(newEnum.values);
    for (const v of newVals) {
      if (!oldVals.has(v)) {
        contractChanges.push({
          kind: "ENUM_VALUE_ADDED",
          target: `type.${tname}`,
          field: v,
          breaking: false,
        });
      }
    }
    for (const v of oldVals) {
      if (!newVals.has(v)) {
        contractChanges.push({
          kind: "ENUM_VALUE_REMOVED",
          target: `type.${tname}`,
          field: v,
          breaking: true,
          note: `Removing enum value "${v}" from "${tname}" is breaking and destructive for existing rows.`,
        });
      }
    }
  }

  // 1. Entities & fields
  const oldEntities = oldSpec.entities;
  const newEntities = newSpec.entities;

  for (const entityName of Object.keys(oldEntities)) {
    if (!(entityName in newEntities)) {
      dbChanges.push({
        kind: "DROP_ENTITY",
        entity: entityName,
        destructive: true,
        note: `Entity "${entityName}" removed without migration marker.`,
      });
    }
  }

  for (const [entityName, newEnt] of Object.entries(newEntities)) {
    const oldEnt = oldEntities[entityName];
    if (!oldEnt) {
      dbChanges.push({
        kind: "ADD_ENTITY",
        entity: entityName,
        destructive: false,
      });
      if (policyHasPublicPermit(newEnt.visibility.row)) {
        contractChanges.push({
          kind: "PUBLIC_ACCESS_ADDED",
          target: `entity.${entityName}.visibility.row`,
          breaking: false,
          securityReviewRequired: true,
          note: `New entity "${entityName}" allows public row visibility via allow.public(). Requires security review.`,
        });
      }
      continue;
    }

    const oldFields = oldEnt.fields;
    const newFields = newEnt.fields;
    const renamedSources = new Set<string>();

    // Detect renames first
    for (const [newFieldName, newField] of Object.entries(newFields)) {
      if (
        newField.renamed_from &&
        newField.renamed_from in oldFields &&
        !(newField.renamed_from in newFields)
      ) {
        renamedSources.add(newField.renamed_from);
        dbChanges.push({
          kind: "RENAME_FIELD",
          entity: entityName,
          field: newFieldName,
          from: newField.renamed_from,
          to: newFieldName,
          destructive: false,
          note: `Non-destructive ALTER TABLE RENAME (${newField.renamed_from} -> ${newFieldName}). Consider expand-and-contract for zero-downtime deploys.`,
        });
        contractChanges.push({
          kind: "FIELD_RENAMED",
          target: `entity.${entityName}`,
          field: newFieldName,
          from: newField.renamed_from,
          breaking: true,
          note: `Clients selecting "${newField.renamed_from}" will break.`,
        });
      }
    }

    // Removed fields
    for (const [oldFieldName, oldField] of Object.entries(oldFields)) {
      if (!(oldFieldName in newFields) && !renamedSources.has(oldFieldName)) {
        const wasDeprecated = oldField.deprecated === true;
        dbChanges.push({
          kind: "DROP_FIELD",
          entity: entityName,
          field: oldFieldName,
          destructive: !wasDeprecated,
          note: wasDeprecated
            ? `Previously deprecated field "${oldFieldName}" dropped.`
            : `Unmarked DROP_FIELD "${oldFieldName}" blocks CI until deprecated first.`,
        });
        contractChanges.push({
          kind: "FIELD_REMOVED",
          target: `entity.${entityName}`,
          field: oldFieldName,
          breaking: true,
        });
      }
    }

    // Added & changed fields
    for (const [newFieldName, newField] of Object.entries(newFields)) {
      const oldField = oldFields[newFieldName];
      if (!oldField) {
        if (!newField.renamed_from || !renamedSources.has(newField.renamed_from)) {
          dbChanges.push({
            kind: "ADD_FIELD",
            entity: entityName,
            field: newFieldName,
            destructive: false,
          });
          contractChanges.push({
            kind: "FIELD_ADDED",
            target: `entity.${entityName}`,
            field: newFieldName,
            breaking: false,
          });
        }
        continue;
      }
      if (oldField.type !== newField.type) {
        dbChanges.push({
          kind: "CHANGE_FIELD_TYPE",
          entity: entityName,
          field: newFieldName,
          from: oldField.type,
          to: newField.type,
          destructive: true,
          note: `Field type changed from "${oldField.type}" to "${newField.type}".`,
        });
      }
    }

    // Entity visibility policy diffs
    diffPolicies(
      `entity.${entityName}.visibility.row`,
      oldEnt.visibility.row,
      newEnt.visibility.row,
      contractChanges,
    );
    const visFieldNames = new Set([
      ...Object.keys(oldEnt.visibility.fields ?? {}),
      ...Object.keys(newEnt.visibility.fields ?? {}),
    ]);
    for (const fname of visFieldNames) {
      diffPolicies(
        `entity.${entityName}.visibility.fields.${fname}`,
        oldEnt.visibility.fields?.[fname],
        newEnt.visibility.fields?.[fname],
        contractChanges,
      );
    }

    // Relation on_delete diffs
    const oldRels = oldEnt.relations ?? {};
    const newRels = newEnt.relations ?? {};
    for (const [rname, newRel] of Object.entries(newRels)) {
      const oldRel = oldRels[rname];
      if (oldRel && oldRel.on_delete !== newRel.on_delete) {
        contractChanges.push({
          kind: "RELATION_ON_DELETE_CHANGED",
          target: `entity.${entityName}.relations.${rname}`,
          from: oldRel.on_delete ?? "none",
          breaking: false,
          note: `on_delete changed from "${oldRel.on_delete ?? "none"}" to "${newRel.on_delete ?? "none"}".`,
        });
      }
    }

    // Invariant diffs
    const oldInvs = oldEnt.invariants ?? {};
    const newInvs = newEnt.invariants ?? {};
    const allInvs = new Set([...Object.keys(oldInvs), ...Object.keys(newInvs)]);
    for (const iname of allInvs) {
      if (canonicalExpr(oldInvs[iname]) !== canonicalExpr(newInvs[iname])) {
        contractChanges.push({
          kind: "INVARIANT_CHANGED",
          target: `entity.${entityName}.invariants.${iname}`,
          breaking: false,
          note: `Entity invariant "${iname}" was added, modified, or removed.`,
        });
      }
    }
  }

  // 2. Views
  for (const vname of Object.keys(oldSpec.views)) {
    if (!(vname in newSpec.views)) {
      contractChanges.push({ kind: "VIEW_REMOVED", target: `view.${vname}`, breaking: true });
    }
  }
  for (const [vname, newView] of Object.entries(newSpec.views)) {
    const oldView = oldSpec.views[vname];
    if (!oldView) {
      contractChanges.push({ kind: "VIEW_ADDED", target: `view.${vname}`, breaking: false });
      if (policyHasPublicPermit(newView.access)) {
        contractChanges.push({
          kind: "PUBLIC_ACCESS_ADDED",
          target: `view.${vname}.access`,
          breaking: false,
          securityReviewRequired: true,
          note: `New view "${vname}" permits public (unauthenticated) access via allow.public(). Requires security review.`,
        });
      }
      for (const cid of newView.clients) {
        if (isAgentClient(newSpec, cid)) {
          contractChanges.push({
            kind: "AGENT_EXPOSED",
            target: `view.${vname}`,
            field: cid,
            breaking: false,
            securityReviewRequired: true,
            note: `New view "${vname}" is exposed to AI agent client "${cid}". Requires security review.`,
          });
        }
      }
      continue;
    }
    const oldClients = new Set(oldView.clients);
    const newClients = new Set(newView.clients);
    for (const cid of oldClients) {
      if (!newClients.has(cid)) {
        contractChanges.push({
          kind: "CLIENT_REMOVED_FROM_OP",
          target: `view.${vname}`,
          field: cid,
          breaking: true,
        });
      }
    }
    for (const cid of newClients) {
      if (!oldClients.has(cid)) {
        if (isAgentClient(newSpec, cid)) {
          contractChanges.push({
            kind: "AGENT_EXPOSED",
            target: `view.${vname}`,
            field: cid,
            breaking: false,
            securityReviewRequired: true,
            note: `AI agent client "${cid}" granted access to view "${vname}". Requires security review.`,
          });
        } else {
          contractChanges.push({
            kind: "CLIENT_ADDED_TO_OP",
            target: `view.${vname}`,
            field: cid,
            breaking: false,
            securityReviewRequired: true,
          });
        }
      }
    }
    const oldParams = oldView.params ?? {};
    const newParams = newView.params ?? {};
    for (const [pname, pdef] of Object.entries(newParams)) {
      if (!(pname in oldParams)) {
        if (isFieldOptional(pdef)) {
          contractChanges.push({
            kind: "PARAM_OPTIONAL_ADDED",
            target: `view.${vname}`,
            field: pname,
            breaking: false,
          });
        } else {
          contractChanges.push({
            kind: "PARAM_REQUIRED_ADDED",
            target: `view.${vname}`,
            field: pname,
            breaking: true,
          });
        }
      }
    }
    for (const pname of Object.keys(oldParams)) {
      if (!(pname in newParams)) {
        contractChanges.push({
          kind: "PARAM_REMOVED",
          target: `view.${vname}`,
          field: pname,
          breaking: true,
        });
      }
    }
    const newFieldSet = new Set(newView.fields);
    for (const f of oldView.fields) {
      if (!newFieldSet.has(f)) {
        contractChanges.push({
          kind: "VIEW_FIELD_REMOVED",
          target: `view.${vname}`,
          field: f,
          breaking: true,
        });
      }
    }
    const oldIncludes = oldView.include ?? {};
    const newIncludes = newView.include ?? {};
    for (const relName of Object.keys(oldIncludes)) {
      if (!(relName in newIncludes)) {
        contractChanges.push({
          kind: "VIEW_INCLUDE_REMOVED",
          target: `view.${vname}`,
          field: relName,
          breaking: true,
        });
      }
    }
    const newSortSet = new Set(newView.sort_by ?? []);
    for (const sf of oldView.sort_by ?? []) {
      if (!newSortSet.has(sf)) {
        contractChanges.push({
          kind: "VIEW_SORT_REMOVED",
          target: `view.${vname}`,
          field: sf,
          breaking: true,
        });
      }
    }
    diffPolicies(`view.${vname}.access`, oldView.access, newView.access, contractChanges);
    diffPolicies(`view.${vname}.row_scope`, oldView.row_scope, newView.row_scope, contractChanges);
  }

  // 3. Commands
  for (const cname of Object.keys(oldSpec.commands)) {
    if (!(cname in newSpec.commands)) {
      contractChanges.push({ kind: "COMMAND_REMOVED", target: `command.${cname}`, breaking: true });
    }
  }
  for (const [cname, newCmd] of Object.entries(newSpec.commands)) {
    const oldCmd = oldSpec.commands[cname];
    if (!oldCmd) {
      contractChanges.push({ kind: "COMMAND_ADDED", target: `command.${cname}`, breaking: false });
      if (policyHasPublicPermit(newCmd.access)) {
        contractChanges.push({
          kind: "PUBLIC_ACCESS_ADDED",
          target: `command.${cname}.access`,
          breaking: false,
          securityReviewRequired: true,
          note: `New command "${cname}" permits public (unauthenticated) access via allow.public(). Requires security review.`,
        });
      }
      for (const cid of newCmd.clients) {
        if (isAgentClient(newSpec, cid)) {
          contractChanges.push({
            kind: "AGENT_EXPOSED",
            target: `command.${cname}`,
            field: cid,
            breaking: false,
            securityReviewRequired: true,
            note: `New command "${cname}" is exposed to AI agent client "${cid}". Requires security review.`,
          });
        }
      }
      continue;
    }
    const oldClients = new Set(oldCmd.clients);
    const newClients = new Set(newCmd.clients);
    for (const cid of oldClients) {
      if (!newClients.has(cid)) {
        contractChanges.push({
          kind: "CLIENT_REMOVED_FROM_OP",
          target: `command.${cname}`,
          field: cid,
          breaking: true,
        });
      }
    }
    for (const cid of newClients) {
      if (!oldClients.has(cid)) {
        if (isAgentClient(newSpec, cid)) {
          contractChanges.push({
            kind: "AGENT_EXPOSED",
            target: `command.${cname}`,
            field: cid,
            breaking: false,
            securityReviewRequired: true,
            note: `AI agent client "${cid}" granted access to command "${cname}". Requires security review.`,
          });
        } else {
          contractChanges.push({
            kind: "CLIENT_ADDED_TO_OP",
            target: `command.${cname}`,
            field: cid,
            breaking: false,
            securityReviewRequired: true,
          });
        }
      }
    }
    for (const [iname, idef] of Object.entries(newCmd.input)) {
      if (!(iname in oldCmd.input)) {
        if (isFieldOptional(idef)) {
          contractChanges.push({
            kind: "INPUT_OPTIONAL_FIELD_ADDED",
            target: `command.${cname}`,
            field: iname,
            breaking: false,
          });
        } else {
          contractChanges.push({
            kind: "INPUT_REQUIRED_FIELD_ADDED",
            target: `command.${cname}`,
            field: iname,
            breaking: true,
          });
        }
      }
    }
    for (const iname of Object.keys(oldCmd.input)) {
      if (!(iname in newCmd.input)) {
        contractChanges.push({
          kind: "INPUT_FIELD_REMOVED",
          target: `command.${cname}`,
          field: iname,
          breaking: true,
        });
      }
    }
    for (const oname of Object.keys(newCmd.output)) {
      if (!(oname in oldCmd.output)) {
        contractChanges.push({
          kind: "OUTPUT_FIELD_ADDED",
          target: `command.${cname}`,
          field: oname,
          breaking: false,
        });
      }
    }
    for (const oname of Object.keys(oldCmd.output)) {
      if (!(oname in newCmd.output)) {
        contractChanges.push({
          kind: "OUTPUT_FIELD_REMOVED",
          target: `command.${cname}`,
          field: oname,
          breaking: true,
        });
      }
    }
    if ((IDEMPOTENCY_RANK[newCmd.idempotency] ?? 0) > (IDEMPOTENCY_RANK[oldCmd.idempotency] ?? 0)) {
      contractChanges.push({
        kind: "IDEMPOTENCY_TIGHTENED",
        target: `command.${cname}`,
        from: oldCmd.idempotency,
        breaking: newCmd.idempotency === "required",
        note: `Idempotency tightened from "${oldCmd.idempotency}" to "${newCmd.idempotency}".`,
      });
    }
    diffPolicies(`command.${cname}.access`, oldCmd.access, newCmd.access, contractChanges);
  }

  return {
    dbChanges,
    contractChanges,
    hasDestructiveDbChanges: dbChanges.some((c) => c.destructive),
    hasBreakingContractChanges: contractChanges.some((c) => c.breaking),
    hasSecurityReviewChanges: contractChanges.some((c) => c.securityReviewRequired === true),
  };
}
