import type { OpenDisputeHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const openDispute: OpenDisputeHandler = async (input, ctx) => {
  const order = await ctx.tx.Order.findById(input.order_id);
  if (!order) {
    throw new SrvDomainError("OrderNotFound", 404, "Order not found.");
  }

  const isStaff = ctx.actor.role === "support" || ctx.actor.role === "admin";
  if (!isStaff && order.buyer_id !== ctx.actor.id) {
    throw new SrvDomainError(
      "NotOrderParticipant",
      403,
      "Only the order buyer, support, or admin can open a dispute.",
    );
  }

  const created = await ctx.tx.Dispute.insert({
    order_id: order.id,
    opened_by_id: ctx.actor.id!,
    reason: input.reason,
    status: "open",
  });

  await ctx.emit.DisputeOpened({
    dispute_id: created.id,
    order_id: created.order_id,
  });

  return {
    id: created.id,
    status: created.status,
  };
};
