import type { CaseCloseHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/casework/handlers.md.
export const handler: CaseCloseHandler = (ctx) => {
  ctx.tx.Case.update(ctx.target.id, { status: "closed", resolution: ctx.input.resolution });
};
