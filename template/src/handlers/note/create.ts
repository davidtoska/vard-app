import type { NoteCreateHandler } from "../../../gen/types.ts";

// note.create
//   creates Note (title, text)
//
// Step 4: what the command does. This file is yours.
// Who may run the command, the input and the target are already checked when this runs, and
// ctx.tx reaches only what the command says it writes. A new command gets a draft like this one
// from "npm run gen", with a first test.
export const handler: NoteCreateHandler = (ctx) => {
  const noteRow = ctx.tx.Note.create({
    title: ctx.input.title,
    text: ctx.input.text,
  });
  return {
    note_id: noteRow.id,
  };
};
