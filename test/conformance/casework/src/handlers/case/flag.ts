import type { CaseFlagHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/casework/handlers.md.
export const handler: CaseFlagHandler = (ctx) => {
  ctx.tx.Case.update(ctx.target.id, { priority: 1 });
};
