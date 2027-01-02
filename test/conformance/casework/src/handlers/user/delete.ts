import type { UserDeleteHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/casework/handlers.md.
export const handler: UserDeleteHandler = (ctx) => ctx.tx.User.delete(ctx.target.id);
