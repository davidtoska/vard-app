import type { BookCreateHandler } from "../../../gen/types.ts";

// book.create
//   creates Book (isbn, title, author, genre_id, published_on, summary)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: BookCreateHandler = (ctx) => {
  const bookRow = ctx.tx.Book.create({
    isbn: ctx.input.isbn,
    title: ctx.input.title,
    author: ctx.input.author,
    genre_id: ctx.input.genre_id,
    published_on: ctx.input.published_on,
    summary: ctx.input.summary,
  });
  return {
    book_id: bookRow.id,
  };
};
