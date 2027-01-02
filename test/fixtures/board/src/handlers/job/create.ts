import type { JobCreateHandler } from "../../../gen/types.ts";

// job.create
//   creates Job (site_id, title, due_on, assignee_id, label_id, tools)
//
// This file is yours. vard-app wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that creates a Job from the input. Check that it is what you want.
export const handler: JobCreateHandler = (ctx) => {
  const jobRow = ctx.tx.Job.create({
    site_id: ctx.input.site_id,
    title: ctx.input.title,
    due_on: ctx.input.due_on,
    assignee_id: ctx.input.assignee_id,
    label_id: ctx.input.label_id,
    tools: ctx.input.tools,
  });
  return {
    job_id: jobRow.id,
  };
};
