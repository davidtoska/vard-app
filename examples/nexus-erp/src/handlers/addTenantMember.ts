import type { AddTenantMemberHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const addTenantMember: AddTenantMemberHandler = async (input, ctx) => {
  const user = await ctx.tx.User.findById(input.user_id);
  if (!user) {
    throw new SrvDomainError("UserNotFound", 404, "User not found.");
  }
  const dup = await ctx.tx.TenantMembership.findOne({
    tenant_id: ctx.target.tenant.id,
    user_id: user.id,
  });
  if (dup) {
    throw new SrvDomainError("AlreadyMember", 409, "User is already a member of this tenant.");
  }
  const membership = await ctx.tx.TenantMembership.insert({
    tenant_id: ctx.target.tenant.id,
    user_id: user.id,
    role: input.role,
    is_primary: false,
    created_by_id: ctx.actor.id!,
  });
  return { membership_id: membership.id };
};
