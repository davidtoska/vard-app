import type { LockClinicalNoteHandler } from "../../gen/handlers.js";

export const lockClinicalNote: LockClinicalNoteHandler = async (_input, ctx) => {
  const now = new Date().toISOString();
  const updated = await ctx.tx.ClinicalNote.update(ctx.target.note.id, {
    is_locked: true,
    locked_at: now,
    locked_by_id: ctx.actor.id!,
  });

  await ctx.emit.ClinicalNoteLocked({
    note_id: updated.id,
    encounter_id: updated.encounter_id,
    locked_by_id: ctx.actor.id!,
  });

  return {
    note_id: updated.id,
    is_locked: updated.is_locked,
    version: updated.version,
  };
};
