import type { CreateProductHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createProduct: CreateProductHandler = async (input, ctx) => {
  const dup = await ctx.tx.Product.findOne({ tenant_id: input.tenant_id, sku: input.sku });
  if (dup) {
    throw new SrvDomainError("SkuTaken", 409, `SKU "${input.sku}" already exists.`);
  }
  const product = await ctx.tx.Product.insert({
    tenant_id: input.tenant_id,
    sku: input.sku,
    name: input.name,
    unit_price_cents: input.unit_price_cents,
    unit_cost_cents: input.unit_cost_cents,
    is_active: true,
    created_by_id: ctx.actor.id!,
  });
  return { product_id: product.id };
};
