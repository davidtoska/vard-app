import type { PrescriptionDispenseHandler } from "../../../gen/types.ts";

export const handler: PrescriptionDispenseHandler = (ctx) => {
  if (ctx.target.dispensed_at) return ctx.fail("AlreadyDispensed");
  const item = ctx.tx.InventoryItem.get(ctx.target.item_id);
  if (!item || item.stock < ctx.target.quantity) return ctx.fail("OutOfStock");
  if (item.controlled && ctx.actor.role !== "vet") return ctx.fail("ControlledNeedsVet");
  ctx.tx.Prescription.update(ctx.target.id, {
    dispensed_at: ctx.now,
    dispensed_by_id: ctx.actor.id,
  });
  const left = ctx.tx.InventoryItem.update(item.id, { stock: item.stock - ctx.target.quantity });
  ctx.tx.StockMovement.create({
    item_id: item.id,
    kind: "dispensed",
    quantity: -ctx.target.quantity,
    note: null,
  });
  if (left.stock <= left.reorder_level) {
    ctx.emit("StockLow", { item_id: item.id, sku: item.sku, stock: left.stock });
  }
  return { stock_left: left.stock };
};
