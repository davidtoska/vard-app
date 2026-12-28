import type { ApprovePurchaseOrderHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const approvePurchaseOrder: ApprovePurchaseOrderHandler = async (_input, ctx) => {
  const po = ctx.target.purchase_order;
  if (po.status !== "draft") {
    throw new SrvDomainError("InvalidState", 409, "Only draft purchase orders can be approved.");
  }
  const updated = await ctx.tx.PurchaseOrder.update(po.id, {
    status: "confirmed",
    approved_by_id: ctx.actor.id,
  });
  await ctx.tx.AuditLog.insert({
    tenant_id: po.tenant_id,
    actor_user_id: ctx.actor.id,
    action: "purchase_order.approved",
    resource_type: "PurchaseOrder",
    resource_id: po.id,
    created_by_id: ctx.actor.id!,
  });
  await ctx.emit.PurchaseOrderApproved({
    purchase_order_id: updated.id,
    approved_by_id: ctx.actor.id!,
  });
  return {
    purchase_order_id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
