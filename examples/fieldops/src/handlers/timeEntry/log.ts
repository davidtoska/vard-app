import type { TimeEntryLogHandler } from "../../../gen/types.ts";
import { addDecimal, calcBillableAmount } from "../../decimals.ts";

export const handler: TimeEntryLogHandler = (ctx) => {
  if (!ctx.actor.id)
    return ctx.fail("MissingHourlyRate", "Anonym bruker kan ikke registrere timer.");
  const worker = ctx.tx.User.get(ctx.actor.id);
  if (!worker?.hourly_rate) {
    return ctx.fail(
      "MissingHourlyRate",
      "Brukeren mangler timesats for å beregne fakturerbart beløp.",
    );
  }

  const overtimeFactor = ctx.input.overtime_factor ?? "1.0000";
  const billableAmount = calcBillableAmount(ctx.input.hours, worker.hourly_rate, overtimeFactor);
  const entry = ctx.tx.TimeEntry.create({
    work_order_id: ctx.target.id,
    worker_id: worker.id,
    work_date: ctx.input.work_date,
    hours: ctx.input.hours,
    overtime_factor: overtimeFactor,
    billable_amount: billableAmount,
    note: ctx.input.note,
  });

  const nextTotal = addDecimal(ctx.target.actual_cost, billableAmount, 2);
  ctx.tx.WorkOrder.update(ctx.target.id, { actual_cost: nextTotal });

  ctx.emit("TimeLogged", {
    time_entry_id: entry.id,
    work_order_id: ctx.target.id,
    billable_amount: billableAmount,
  });

  return {
    time_entry_id: entry.id,
    billable_amount: billableAmount,
    work_order_actual_cost: nextTotal,
  };
};
