import type { SlotPublishHandler } from "../../../gen/types.ts";

export const handler: SlotPublishHandler = (ctx) => {
  const works = ctx.tx.ClinicStaff.count({
    clinic_id: ctx.target.id,
    user_id: ctx.input.vet_id,
    staff_role: "vet",
  });
  if (works === 0) return ctx.fail("VetNotAtClinic");
  const ids: string[] = [];
  let start = Date.parse(ctx.input.starts_at);
  for (let i = 0; i < ctx.input.repeat; i++) {
    const starts_at = new Date(start).toISOString();
    if (ctx.tx.Slot.count({ vet_id: ctx.input.vet_id, starts_at }) > 0) {
      return ctx.fail("SlotExists", starts_at);
    }
    const slot = ctx.tx.Slot.create({
      clinic_id: ctx.target.id,
      vet_id: ctx.input.vet_id,
      starts_at,
      duration_minutes: ctx.input.duration_minutes,
    });
    ids.push(slot.id);
    start += ctx.input.duration_minutes * 60_000;
  }
  return { slot_ids: ids };
};
