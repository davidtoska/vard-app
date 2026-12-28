import { generateUuidV7 } from "@srv/sql";
import type { PlaceOrderHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const placeOrder: PlaceOrderHandler = async (input, ctx) => {
  const store = await ctx.tx.Store.findById(input.store_id);
  if (!store) {
    throw new SrvDomainError("StoreNotFound", 404, "Store not found.");
  }

  const product = await ctx.tx.Product.findByIdForUpdate(input.product_id);
  if (!product) {
    throw new SrvDomainError("ProductNotFound", 404, "Product not found.");
  }

  if (product.status !== "active" || product.store_id !== store.id) {
    throw new SrvDomainError(
      "ProductUnavailable",
      409,
      "Product is not active or does not belong to the specified store.",
    );
  }

  if (product.stock_qty < input.quantity) {
    throw new SrvDomainError(
      "InsufficientStock",
      409,
      `Requested quantity ${input.quantity} exceeds available stock ${product.stock_qty}.`,
    );
  }

  await ctx.tx.Product.update(product.id, {
    stock_qty: product.stock_qty - input.quantity,
  });

  const totalCents = product.price_cents * input.quantity;
  const orderNumber = `ORD-${generateUuidV7().slice(-12).toUpperCase()}`;

  const order = await ctx.tx.Order.insert({
    buyer_id: ctx.actor.id!,
    store_id: store.id,
    seller_id: store.owner_id,
    shipping_tier_id: input.shipping_tier_id,
    order_number: orderNumber,
    status: "pending",
    total_cents: totalCents,
    currency: "USD",
    shipping_address: input.shipping_address,
    shipped_at: null,
  });

  await ctx.tx.OrderItem.insert({
    order_id: order.id,
    product_id: product.id,
    quantity: input.quantity,
    unit_price_cents: product.price_cents,
    line_total_cents: totalCents,
  });

  await ctx.emit.OrderPlaced({
    order_id: order.id,
    order_number: order.order_number,
    buyer_id: order.buyer_id,
    store_id: order.store_id,
    total_cents: order.total_cents,
  });

  return {
    id: order.id,
    order_number: order.order_number,
    status: order.status,
    total_cents: order.total_cents,
    version: order.version,
  };
};
