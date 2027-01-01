import type { InventoryAddItemHandler } from "../../../gen/types.ts";

export const handler: InventoryAddItemHandler = (ctx) => {
  const item = ctx.tx.InventoryItem.create({
    clinic_id: ctx.target.id,
    sku: ctx.input.sku,
    name: ctx.input.name,
    unit_price: ctx.input.unit_price,
    reorder_level: ctx.input.reorder_level,
    controlled: ctx.input.controlled,
  });
  return { item_id: item.id };
};
