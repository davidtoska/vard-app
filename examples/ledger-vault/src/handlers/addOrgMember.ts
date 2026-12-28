import type { AddOrgMemberHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const addOrgMember: AddOrgMemberHandler = async (input, ctx) => {
  const org = await ctx.tx.Organization.findById(input.organization_id);
  if (!org) {
    throw new SrvDomainError("OrgNotFound", 404, "Organization not found.");
  }

  const user = await ctx.tx.User.findById(input.user_id);
  if (!user) {
    throw new SrvDomainError("UserNotFound", 404, "User not found.");
  }

  const existing = await ctx.tx.OrgMembership.exists({
    organization_id: input.organization_id,
    user_id: input.user_id,
  });
  if (existing) {
    throw new SrvDomainError(
      "AlreadyMember",
      409,
      "User is already a member of this organization.",
    );
  }

  const membership = await ctx.tx.OrgMembership.insert({
    organization_id: input.organization_id,
    user_id: input.user_id,
    org_role: input.org_role ?? "member",
    created_by_id: ctx.actor.id!,
  });

  await ctx.emit.OrgMemberAdded({
    organization_id: membership.organization_id,
    user_id: membership.user_id,
    org_role: membership.org_role,
  });

  return {
    membership_id: membership.id,
    organization_id: membership.organization_id,
    user_id: membership.user_id,
    org_role: membership.org_role,
  };
};
