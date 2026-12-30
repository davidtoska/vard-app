import type { TaskSetCostHandler } from "../../../gen/types.ts";

// task.setCost
//   updates Task (cost)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: TaskSetCostHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, {
    cost: ctx.input.cost,
  });
};
