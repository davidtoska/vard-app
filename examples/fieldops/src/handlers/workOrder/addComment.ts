import type { WorkOrderAddCommentHandler } from "../../../gen/types.ts";

export const handler: WorkOrderAddCommentHandler = (ctx) => {
  const comment = ctx.tx.WorkOrderComment.create({
    work_order_id: ctx.target.id,
    author_id: ctx.actor.id,
    body: ctx.input.body,
    is_internal: ctx.input.is_internal,
  });
  return { comment_id: comment.id };
};
