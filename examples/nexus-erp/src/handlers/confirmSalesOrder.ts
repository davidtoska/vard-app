import type { ConfirmSalesOrderHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const confirmSalesOrder: ConfirmSalesOrderHandler = async (_input, ctx) => {
  const order = ctx.target.sales_order;
  if (order.status !== "draft") {
    throw new SrvDomainError("InvalidState", 409, "Only draft orders can be confirmed.");
  }
  const warehouses = await ctx.tx.Warehouse.findMany({ tenant_id: order.tenant_id }, { limit: 1 });
  const whCode = warehouses[0]?.code ?? "MAIN";
  const { tracking_code } = await ctx.ports.ShippingCarrierPort.createShipment({
    order_number: order.order_number,
    warehouse_code: whCode,
  });
  const updated = await ctx.tx.SalesOrder.update(order.id, { status: "confirmed" });
  await ctx.emit.SalesOrderConfirmed({
    sales_order_id: updated.id,
    total_cents: updated.total_cents,
  });
  return {
    sales_order_id: updated.id,
    status: updated.status,
    tracking_code,
  };
};
