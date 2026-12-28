import type { AddClinicalNoteHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const addClinicalNote: AddClinicalNoteHandler = async (input, ctx) => {
  const encounter = await ctx.tx.Encounter.findById(input.encounter_id);
  if (!encounter) {
    throw new SrvDomainError(
      "EncounterNotFound",
      404,
      `Encounter "${input.encounter_id}" not found.`,
    );
  }
  if (encounter.status === "closed") {
    throw new SrvDomainError(
      "EncounterClosed",
      409,
      `Cannot add a clinical note to closed encounter "${input.encounter_id}".`,
    );
  }

  const created = await ctx.tx.ClinicalNote.insert({
    created_by_id: ctx.actor.id!,
    encounter_id: encounter.id,
    patient_id: encounter.patient_id,
    author_id: ctx.actor.id!,
    note_type: input.note_type,
    content: input.content,
    is_locked: false,
    locked_at: null,
    locked_by_id: null,
  });

  return {
    note_id: created.id,
    is_locked: created.is_locked,
  };
};
