import type { SubmitPublicInquiryHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const submitPublicInquiry: SubmitPublicInquiryHandler = async (input, ctx) => {
  if (input.product_id) {
    const product = await ctx.tx.Product.findById(input.product_id);
    if (!product) {
      throw new SrvDomainError("ProductNotFound", 404, "Referenced product does not exist.");
    }
  }

  const created = await ctx.tx.PublicInquiry.insert({
    product_id: input.product_id ?? null,
    contact_email: input.contact_email,
    contact_name: input.contact_name,
    subject: input.subject,
    message: input.message,
    status: "open",
  });

  await ctx.emit.InquirySubmitted({
    inquiry_id: created.id,
    product_id: created.product_id,
    subject: created.subject,
  });

  return {
    id: created.id,
    status: created.status,
  };
};
