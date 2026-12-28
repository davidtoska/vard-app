import type { CreateTenantHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createTenant: CreateTenantHandler = async (input, ctx) => {
  const existing = await ctx.tx.Tenant.findOne({ slug: input.slug });
  if (existing) {
    throw new SrvDomainError("SlugTaken", 409, `Tenant slug "${input.slug}" is already taken.`);
  }
  const tenant = await ctx.tx.Tenant.insert({
    slug: input.slug,
    name: input.name,
    plan_tier: input.plan_tier,
    country_code: input.country_code,
    is_active: true,
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.TenantMembership.insert({
    tenant_id: tenant.id,
    user_id: ctx.actor.id!,
    role: "owner",
    is_primary: true,
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.AuditLog.insert({
    tenant_id: tenant.id,
    actor_user_id: ctx.actor.id,
    action: "tenant.created",
    resource_type: "Tenant",
    resource_id: tenant.id,
    created_by_id: ctx.actor.id!,
  });
  await ctx.emit.TenantCreated({ tenant_id: tenant.id, slug: tenant.slug });
  return { tenant_id: tenant.id, slug: tenant.slug };
};
