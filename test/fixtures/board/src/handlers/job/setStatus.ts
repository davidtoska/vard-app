import type { JobSetStatusHandler } from "../../../gen/types.ts";

// job.setStatus
//   updates Job (status)
//   fails with SameStatus
//
// This file is yours. vard-app wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// So is what SameStatus is about: the service stops with it by itself.
// The body below is a draft that updates the Job with the input. Check that it is what you want.
export const handler: JobSetStatusHandler = (ctx) => {
  ctx.tx.Job.update(ctx.target.id, {
    status: ctx.input.status,
  });
};
