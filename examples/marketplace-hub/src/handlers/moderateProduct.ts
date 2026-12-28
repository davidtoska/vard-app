import type { ModerateProductHandler } from "../../gen/handlers.js";

export const moderateProduct: ModerateProductHandler = async (input, ctx) => {
  const product = ctx.target.product;

  const updated = await ctx.tx.Product.update(product.id, {
    status: input.new_status,
    moderation_note: input.moderation_note ?? product.moderation_note,
  });

  await ctx.tx.ModerationAction.insert({
    product_id: product.id,
    moderator_id: ctx.actor.id!,
    action: input.action,
    reason: input.reason,
    internal_evidence: input.internal_evidence ?? null,
  });

  await ctx.emit.ProductModerated({
    product_id: updated.id,
    moderator_id: ctx.actor.id!,
    action: input.action,
    new_status: updated.status,
  });

  return {
    id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
