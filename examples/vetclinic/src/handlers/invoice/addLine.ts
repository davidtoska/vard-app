import type { InvoiceAddLineHandler } from "../../../gen/types.ts";
import { fromOre, toOre } from "../../money.ts";

export const handler: InvoiceAddLineHandler = (ctx) => {
  if (ctx.target.status !== "draft") return ctx.fail("NotDraft");
  const item = ctx.input.item_id ? ctx.tx.InventoryItem.get(ctx.input.item_id) : null;
  const unit_price = ctx.input.unit_price ?? item?.unit_price;
  if (unit_price === undefined) return ctx.fail("PriceMissing");
  const line_total = fromOre(toOre(unit_price) * BigInt(ctx.input.quantity));
  const line = ctx.tx.InvoiceLine.create({
    invoice_id: ctx.target.id,
    description: ctx.input.description,
    service_id: ctx.input.service_id,
    item_id: ctx.input.item_id,
    quantity: ctx.input.quantity,
    unit_price,
    line_total,
  });
  const invoice = ctx.tx.Invoice.update(ctx.target.id, {
    total: fromOre(toOre(ctx.target.total) + toOre(line_total)),
  });
  return { line_id: line.id, total: invoice.total };
};
