import type { InvoiceCreateHandler } from "../../../gen/types.ts";

export const handler: InvoiceCreateHandler = (ctx) => {
  if (ctx.tx.Invoice.count({ appointment_id: ctx.target.id }) > 0)
    return ctx.fail("AlreadyInvoiced");
  const patient = ctx.tx.Patient.get(ctx.target.patient_id);
  if (!patient) throw new Error("An appointment without a patient.");
  const [last] = ctx.tx.Invoice.find({}, { sort_by: [{ field: "number", dir: "desc" }], limit: 1 });
  const next = last ? Number(last.number.slice(2)) + 1 : 1;
  const invoice = ctx.tx.Invoice.create({
    number: `F-${String(next).padStart(6, "0")}`,
    clinic_id: ctx.target.clinic_id,
    customer_id: patient.owner_id,
    appointment_id: ctx.target.id,
    due_on: ctx.input.due_on,
  });
  return { invoice_id: invoice.id, number: invoice.number };
};
