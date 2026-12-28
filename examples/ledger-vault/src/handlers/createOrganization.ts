import type { CreateOrganizationHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createOrganization: CreateOrganizationHandler = async (input, ctx) => {
  const existing = await ctx.tx.Organization.findOne({ slug: input.slug });
  if (existing) {
    throw new SrvDomainError(
      "DuplicateOrgSlug",
      409,
      `Organization with slug "${input.slug}" already exists.`,
    );
  }

  const org = await ctx.tx.Organization.insert({
    name: input.name,
    slug: input.slug,
    base_currency: input.base_currency,
    status: "active",
    tax_id: input.tax_id ?? null,
    created_by_id: ctx.actor.id!,
  });

  await ctx.tx.OrgMembership.insert({
    organization_id: org.id,
    user_id: ctx.actor.id!,
    org_role: "owner",
    created_by_id: ctx.actor.id!,
  });

  const legalEntity = await ctx.tx.LegalEntity.insert({
    organization_id: org.id,
    name: input.legal_entity_name,
    code: input.legal_entity_code,
    jurisdiction: input.jurisdiction,
    kyc_status: "verified",
    created_by_id: ctx.actor.id!,
  });

  await ctx.emit.OrganizationCreated({
    organization_id: org.id,
    slug: org.slug,
    name: org.name,
  });

  return {
    organization_id: org.id,
    legal_entity_id: legalEntity.id,
    slug: org.slug,
  };
};
