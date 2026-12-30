import type { CaseDeleteHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/casework/handlers.md.
export const handler: CaseDeleteHandler = (ctx) => ctx.tx.Case.delete(ctx.target.id);
