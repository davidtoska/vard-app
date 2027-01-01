import type { CopyWithdrawHandler } from "../../../gen/types.ts";

// Only a copy that is available gets here: the command forbids the others.
export const handler: CopyWithdrawHandler = (ctx) => {
  ctx.tx.Copy.update(ctx.target.id, { status: "withdrawn" });
};
