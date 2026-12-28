import type { PostReviewHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const postReview: PostReviewHandler = async (input, ctx) => {
  const product = await ctx.tx.Product.findById(input.product_id);
  if (!product) {
    throw new SrvDomainError("ProductNotFound", 404, "Product not found.");
  }

  const created = await ctx.tx.Review.insert({
    product_id: product.id,
    author_id: ctx.actor.id!,
    rating: input.rating,
    title: input.title,
    body: input.body ?? null,
    status: "published",
  });

  await ctx.emit.ReviewPosted({
    review_id: created.id,
    product_id: created.product_id,
    rating: created.rating,
  });

  return {
    id: created.id,
    status: created.status,
  };
};
