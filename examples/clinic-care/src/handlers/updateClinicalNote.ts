import type { UpdateClinicalNoteHandler } from "../../gen/handlers.js";

export const updateClinicalNote: UpdateClinicalNoteHandler = async (input, ctx) => {
  const updated = await ctx.tx.ClinicalNote.update(ctx.target.note.id, {
    content: input.content,
  });

  return {
    note_id: updated.id,
    version: updated.version,
  };
};
