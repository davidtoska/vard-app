import type { BookSetCoverHandler } from "../../../gen/types.ts";

// book.setCover
//   updates Book (cover)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: BookSetCoverHandler = (ctx) => {
  ctx.tx.Book.update(ctx.target.id, {
    cover: ctx.input.cover,
  });
};
