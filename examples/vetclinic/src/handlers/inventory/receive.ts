import type { InventoryReceiveHandler } from "../../../gen/types.ts";

export const handler: InventoryReceiveHandler = (ctx) => {
  const item = ctx.tx.InventoryItem.update(ctx.target.id, {
    stock: ctx.target.stock + ctx.input.quantity,
  });
  ctx.tx.StockMovement.create({
    item_id: item.id,
    kind: "received",
    quantity: ctx.input.quantity,
    note: ctx.input.note,
  });
  return { stock: item.stock };
};
