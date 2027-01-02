import type { ToStringHandler } from "../../gen/types.ts";

// toString
//   creates Machine (name, constructor, part)
//
// This file is yours. vard-app wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that creates a Machine from the input. Check that it is what you want.
export const handler: ToStringHandler = (ctx) => {
  const machineRow = ctx.tx.Machine.create({
    name: ctx.input.name,
    constructor: ctx.input.constructor,
    part: ctx.input.part,
  });
  return {
    constructor: machineRow.constructor,
  };
};
