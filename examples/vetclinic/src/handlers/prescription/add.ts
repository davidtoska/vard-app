import type { PrescriptionAddHandler } from "../../../gen/types.ts";

// prescription.add
//   creates Prescription (treatment_id, item_id, dosage, quantity)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: PrescriptionAddHandler = (ctx) => {
  const prescriptionRow = ctx.tx.Prescription.create({
    treatment_id: ctx.input.treatment_id,
    item_id: ctx.input.item_id,
    dosage: ctx.input.dosage,
    quantity: ctx.input.quantity,
  });
  return {
    prescription_id: prescriptionRow.id,
  };
};
