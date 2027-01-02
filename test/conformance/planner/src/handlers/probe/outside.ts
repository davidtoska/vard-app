import type { ProbeOutsideHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: ProbeOutsideHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, { title: "called" });
  if (ctx.target.priority === "urgent") return;
  const codes = { open: "OutsideBroken", doing: "OutsideDown", done: "OutsideSlow" } as const;
  return ctx.fail(codes[ctx.target.status]);
};
