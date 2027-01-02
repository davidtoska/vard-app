import type { NoteSetDoneHandler } from "../../../gen/types.ts";

// note.setDone
//   updates Note (done)
//
// Step 4: what the command does. This file is yours.
// Who may run the command, the input and the target are already checked when this runs, and
// ctx.tx reaches only what the command says it writes. A new command gets a draft like this one
// from "npm run gen", with a first test.
export const handler: NoteSetDoneHandler = (ctx) => {
  ctx.tx.Note.update(ctx.target.id, {
    done: ctx.input.done,
  });
};
