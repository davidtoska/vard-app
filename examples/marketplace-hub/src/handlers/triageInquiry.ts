import type { TriageInquiryHandler } from "../../gen/handlers.js";

export const triageInquiry: TriageInquiryHandler = async (input, ctx) => {
  const inquiry = ctx.target.inquiry;

  const updated = await ctx.tx.PublicInquiry.update(inquiry.id, {
    status: input.new_status,
    internal_note: input.internal_note ?? inquiry.internal_note,
  });

  await ctx.emit.InquiryTriaged({
    inquiry_id: updated.id,
    new_status: updated.status,
  });

  return {
    id: updated.id,
    status: updated.status,
    version: updated.version,
  };
};
