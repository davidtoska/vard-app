import type { TransitionOrderStatusHandler } from "../../gen/handlers.js";
import { type OrderStatus, SrvDomainError } from "../../gen/types.js";

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["delivered", "refunded"],
  delivered: ["refunded"],
  cancelled: [],
  refunded: [],
};

export const transitionOrderStatus: TransitionOrderStatusHandler = async (input, ctx) => {
  const order = ctx.target.order;
  const oldStatus = order.status;
  const allowed = ALLOWED_TRANSITIONS[oldStatus];

  if (!allowed.includes(input.new_status)) {
    throw new SrvDomainError(
      "InvalidStatusTransition",
      422,
      `Cannot transition order from "${oldStatus}" to "${input.new_status}".`,
    );
  }

  const isAdminOrSupport = ctx.actor.role === "admin" || ctx.actor.role === "support";
  const isSeller = order.seller_id === ctx.actor.id || ctx.actor.role === "admin";

  if (input.new_status === "confirmed" && !isSeller) {
    throw new SrvDomainError(
      "InvalidStatusTransition",
      422,
      "Only the seller or admin can confirm an order.",
    );
  }
  if (input.new_status === "shipped" && !isSeller) {
    throw new SrvDomainError(
      "InvalidStatusTransition",
      422,
      "Only the seller or admin can ship an order.",
    );
  }
  if (input.new_status === "refunded" && !isAdminOrSupport) {
    throw new SrvDomainError(
      "InvalidStatusTransition",
      422,
      "Only support or admin can refund an order.",
    );
  }

  const patch: {
    status: OrderStatus;
    shipped_at?: string | null;
    support_note?: string | null;
  } = {
    status: input.new_status,
  };

  if (input.new_status === "shipped") {
    if (!input.carrier || !input.tracking_number) {
      throw new SrvDomainError(
        "ShipmentDetailsRequired",
        422,
        "Carrier and tracking_number are required when shipping an order.",
      );
    }
    const now = new Date().toISOString();
    patch.shipped_at = now;
    await ctx.tx.Shipment.insert({
      order_id: order.id,
      shipping_tier_id: order.shipping_tier_id,
      carrier: input.carrier,
      tracking_number: input.tracking_number,
      dispatched_at: now,
    });
  }

  if (input.support_note !== undefined && isAdminOrSupport) {
    patch.support_note = input.support_note;
  }

  const updated = await ctx.tx.Order.update(order.id, patch);

  await ctx.ports.NotificationPort.sendEmail({
    to: `${order.buyer_id}@marketplace.local`,
    subject: `Order ${order.order_number} status updated`,
    body: `Your order status changed from ${oldStatus} to ${updated.status}.`,
  });

  await ctx.emit.OrderStatusChanged({
    order_id: updated.id,
    old_status: oldStatus,
    new_status: updated.status,
    actor_id: ctx.actor.id!,
  });

  return {
    id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
