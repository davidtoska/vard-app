import type { FineWaiveHandler } from "../../../gen/types.ts";

export const handler: FineWaiveHandler = (ctx) => {
  ctx.tx.Fine.update(ctx.target.id, { status: "waived", settled_at: ctx.now });
  ctx.emit("FineSettled", { fine_id: ctx.target.id, status: "waived" });
};
