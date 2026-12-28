import type { CreatePurchaseOrderHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createPurchaseOrder: CreatePurchaseOrderHandler = async (input, ctx) => {
  const vendor = await ctx.tx.Vendor.findById(input.vendor_id);
  if (!vendor || vendor.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("VendorNotFound", 404, "Vendor not found.");
  }
  const po = await ctx.tx.PurchaseOrder.insert({
    tenant_id: input.tenant_id,
    vendor_id: vendor.id,
    po_number: input.po_number,
    status: "draft",
    total_cents: input.total_cents,
    created_by_id: ctx.actor.id!,
  });
  return { purchase_order_id: po.id, status: po.status };
};
