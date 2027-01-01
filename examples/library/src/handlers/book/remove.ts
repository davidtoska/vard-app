import type { BookRemoveHandler } from "../../../gen/types.ts";

// book.remove: Deletes a book, its copies and its reservations.
//   deletes Book
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: BookRemoveHandler = (ctx) => {
  ctx.tx.Book.delete(ctx.target.id);
};
