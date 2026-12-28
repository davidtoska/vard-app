import type { AdjustInventoryHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const adjustInventory: AdjustInventoryHandler = async (input, ctx) => {
  const wh = await ctx.tx.Warehouse.findById(input.warehouse_id);
  if (!wh || wh.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("WarehouseNotFound", 404, "Warehouse not found.");
  }
  const product = await ctx.tx.Product.findById(input.product_id);
  if (!product || product.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("ProductNotFound", 404, "Product not found.");
  }
  const known = await ctx.tx.InventoryStock.findOne({
    warehouse_id: wh.id,
    product_id: product.id,
  });
  // Lock before reading the quantity, so two adjustments cannot start from the same number.
  let stock = known && (await ctx.tx.InventoryStock.findByIdForUpdate(known.id));
  const currentQty = stock?.on_hand_qty ?? 0;
  const delta = input.movement_type === "outbound" ? -input.quantity : input.quantity;
  const nextQty = currentQty + delta;
  if (nextQty < 0) {
    throw new SrvDomainError("InsufficientStock", 422, "Insufficient stock for adjustment.");
  }
  if (!stock) {
    stock = await ctx.tx.InventoryStock.insert({
      tenant_id: input.tenant_id,
      warehouse_id: wh.id,
      product_id: product.id,
      on_hand_qty: nextQty,
      reserved_qty: 0,
      created_by_id: ctx.actor.id!,
    });
  } else {
    stock = await ctx.tx.InventoryStock.update(stock.id, { on_hand_qty: nextQty });
  }
  await ctx.tx.StockMovement.insert({
    tenant_id: input.tenant_id,
    warehouse_id: wh.id,
    product_id: product.id,
    movement_type: input.movement_type,
    quantity: input.quantity,
    reference_code: input.reference_code ?? null,
    created_by_id: ctx.actor.id!,
  });
  await ctx.emit.StockAdjusted({
    warehouse_id: wh.id,
    product_id: product.id,
    quantity: input.quantity,
  });
  return { stock_id: stock.id, on_hand_qty: stock.on_hand_qty };
};
