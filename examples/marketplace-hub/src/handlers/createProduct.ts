import type { CreateProductHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createProduct: CreateProductHandler = async (input, ctx) => {
  const store = await ctx.tx.Store.findById(input.store_id);
  if (!store) {
    throw new SrvDomainError("StoreNotFound", 404, "Store not found.");
  }

  if (ctx.actor.role !== "admin" && store.owner_id !== ctx.actor.id) {
    throw new SrvDomainError(
      "NotStoreOwner",
      403,
      "Only the store owner or an admin can create products in this store.",
    );
  }

  const created = await ctx.tx.Product.insert({
    store_id: store.id,
    seller_id: store.owner_id,
    category_id: input.category_id,
    sku: input.sku,
    title: input.title,
    description: input.description ?? null,
    status: input.status ?? "draft",
    price_cents: input.price_cents,
    wholesale_cost_cents: input.wholesale_cost_cents ?? null,
    stock_qty: input.stock_qty ?? 0,
    featured_rank: input.featured_rank ?? null,
  });

  await ctx.emit.ProductCreated({
    product_id: created.id,
    store_id: created.store_id,
    sku: created.sku,
    category_id: created.category_id,
  });

  return {
    id: created.id,
    sku: created.sku,
    status: created.status,
  };
};
