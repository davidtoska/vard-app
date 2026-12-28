import type { CreateDepartmentHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createDepartment: CreateDepartmentHandler = async (input, ctx) => {
  const subsidiary = await ctx.tx.Subsidiary.findById(input.subsidiary_id);
  if (!subsidiary || subsidiary.tenant_id !== ctx.target.tenant.id) {
    throw new SrvDomainError("SubsidiaryNotFound", 404, "Subsidiary not found in tenant.");
  }
  const dept = await ctx.tx.Department.insert({
    tenant_id: ctx.target.tenant.id,
    subsidiary_id: subsidiary.id,
    code: input.code,
    name: input.name,
    created_by_id: ctx.actor.id!,
  });
  return { department_id: dept.id };
};
