import type { WorkOrderDeleteHandler } from "../../../gen/types.ts";

// workOrder.delete: Sletter en arbeidsordre (cascade på bilder/kommentarer/timer, restrict på faktura).
//   deletes WorkOrder
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: WorkOrderDeleteHandler = (ctx) => {
  ctx.tx.WorkOrder.delete(ctx.target.id);
};
