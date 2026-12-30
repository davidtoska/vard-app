import type { TaskCreateHandler } from "../../../gen/types.ts";

// task.create
//   creates Task (project_id, title, due_on)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: TaskCreateHandler = (ctx) => {
  const taskRow = ctx.tx.Task.create({
    project_id: ctx.input.project_id,
    title: ctx.input.title,
    due_on: ctx.input.due_on,
  });
  return {
    task_id: taskRow.id,
  };
};
