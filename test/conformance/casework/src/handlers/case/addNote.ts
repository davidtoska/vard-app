import type { CaseAddNoteHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/casework/handlers.md.
export const handler: CaseAddNoteHandler = (ctx) => {
  ctx.tx.CaseNote.create(ctx.input);
};
