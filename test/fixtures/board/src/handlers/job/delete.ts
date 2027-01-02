import type { JobDeleteHandler } from "../../../gen/types.ts";

// job.delete
//   deletes Job
//
// This file is yours. vard-app wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that deletes the Job. Check that it is what you want.
export const handler: JobDeleteHandler = (ctx) => {
  ctx.tx.Job.delete(ctx.target.id);
};
