import type { CopyAddHandler } from "../../../gen/types.ts";

// copy.add
//   creates Copy (book_id, branch_id, barcode, shelf_note)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: CopyAddHandler = (ctx) => {
  const copyRow = ctx.tx.Copy.create({
    book_id: ctx.input.book_id,
    branch_id: ctx.input.branch_id,
    barcode: ctx.input.barcode,
    shelf_note: ctx.input.shelf_note,
  });
  return {
    copy_id: copyRow.id,
  };
};
