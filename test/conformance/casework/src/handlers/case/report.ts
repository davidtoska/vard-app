import type { CaseReportHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/casework/handlers.md.
export const handler: CaseReportHandler = (ctx) => {
  const row = ctx.tx.Case.create({ category_id: null, ...ctx.input, owner_id: ctx.actor.id });
  ctx.emit("CaseReported", { case_id: row.id, title: ctx.input.title });
  return { case_id: row.id };
};
