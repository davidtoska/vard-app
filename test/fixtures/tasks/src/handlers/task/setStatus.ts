import type { TaskSetStatusHandler } from "../../../gen/types.ts";

// task.setStatus
//   updates Task (status)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: TaskSetStatusHandler = (ctx) => {
  ctx.tx.Task.update(ctx.target.id, {
    status: ctx.input.status,
  });
};
