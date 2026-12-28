import type { CreateSalesOrderHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createSalesOrder: CreateSalesOrderHandler = async (input, ctx) => {
  const customer = await ctx.tx.Customer.findById(input.customer_id);
  if (!customer || customer.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("CustomerNotFound", 404, "Customer not found.");
  }
  const product = await ctx.tx.Product.findById(input.product_id);
  if (!product || product.tenant_id !== input.tenant_id) {
    throw new SrvDomainError("ProductNotFound", 404, "Product not found.");
  }
  const lineSubtotal = product.unit_price_cents * input.quantity;
  const { tax_cents } = await ctx.ports.TaxEnginePort.calculateTax({
    subtotal_cents: lineSubtotal,
    country_code: "NO",
  });
  const total = lineSubtotal + tax_cents;
  const order = await ctx.tx.SalesOrder.insert({
    tenant_id: input.tenant_id,
    customer_id: customer.id,
    order_number: input.order_number,
    status: "draft",
    total_cents: total,
    currency_code: "NOK",
    created_by_id: ctx.actor.id!,
  });
  await ctx.tx.SalesOrderLine.insert({
    tenant_id: input.tenant_id,
    sales_order_id: order.id,
    product_id: product.id,
    quantity: input.quantity,
    unit_price_cents: product.unit_price_cents,
    line_total_cents: lineSubtotal,
    created_by_id: ctx.actor.id!,
  });
  return { sales_order_id: order.id, total_cents: total, status: order.status };
};
