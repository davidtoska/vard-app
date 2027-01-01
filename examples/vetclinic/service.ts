// Written by vard-ui types from the service "vetclinic" 0.1.0, for the client "web". Do not edit.
export const service = { id: "vetclinic", version: "0.1.0" } as const;

export type Service = {
  clients: "web";
  views: {
    "clinic.list": { params: "city"; fields: "id" | "code" | "name" | "city" | "opens_at" | "closes_at"; sort: "name" | "city"; relations: { "staff": "staff_role" | "user.name" } };
    "patient.list": { params: "search" | "species"; fields: "id" | "version" | "name" | "species" | "breed" | "born_on" | "weight_kg" | "chip_number" | "owner.name" | "owner.email" | "owner.phone"; sort: "name" | "born_on"; relations: {} };
    "appointment.calendar": { params: "clinic_id" | "from" | "to" | "status"; fields: "id" | "version" | "starts_at" | "duration_minutes" | "status" | "complaint" | "internal_note" | "patient.name" | "patient.species" | "patient.allergies" | "patient.owner.name" | "patient.owner.phone" | "vet.name"; sort: "starts_at"; relations: {} };
    "slot.free": { params: "clinic_id" | "before"; fields: "id" | "version" | "starts_at" | "duration_minutes" | "vet_id" | "vet.name"; sort: "starts_at"; relations: {} };
    "treatment.journal": { params: "patient_id"; fields: "id" | "version" | "diagnosis" | "notes" | "attachment" | "follow_up_on" | "created_at" | "vet.name"; sort: "created_at"; relations: { "prescriptions": "dosage" | "quantity" | "dispensed_at" | "item.name" | "item.controlled" } };
    "prescription.pending": { params: never; fields: "id" | "version" | "dosage" | "quantity" | "created_at" | "item.sku" | "item.name" | "item.stock" | "item.controlled" | "treatment.diagnosis" | "treatment.patient.name" | "treatment.patient.species"; sort: "created_at"; relations: {} };
    "inventory.list": { params: "clinic_id" | "low_only" | "search"; fields: "id" | "version" | "sku" | "name" | "unit_price" | "stock" | "reorder_level" | "controlled"; sort: "name" | "stock" | "unit_price"; relations: { "movements": "kind" | "quantity" | "created_at" } };
    "invoice.list": { params: "clinic_id" | "status" | "due_before"; fields: "id" | "version" | "number" | "status" | "total" | "paid" | "due_on" | "created_at" | "customer.name" | "customer.email" | "clinic.code"; sort: "number" | "total" | "due_on" | "created_at"; relations: {} };
    "invoice.detail": { params: "invoice_id"; fields: "id" | "version" | "number" | "status" | "total" | "paid" | "due_on" | "customer.name"; sort: never; relations: { "lines": "description" | "quantity" | "unit_price" | "line_total" | "service.label" | "item.name"; "payments": "method" | "amount" | "reference" | "created_at" } };
  };
  commands: {
    "clinic.create": { input: "code" | "name" | "city" | "opens_at" | "closes_at"; output: "clinic_id" };
    "clinic.addStaff": { input: "clinic_id" | "user_id" | "staff_role"; output: "staff_id" };
    "patient.register": { input: "owner_id" | "name" | "species" | "breed" | "born_on" | "chip_number"; output: "patient_id" | "version" };
    "patient.update": { input: "patient_id" | "weight_kg" | "allergies" | "deceased" | "expected_version"; output: "version" };
    "appointment.request": { input: "patient_id" | "clinic_id" | "starts_at" | "duration_minutes" | "complaint" | "service_id"; output: "appointment_id" | "status" };
    "appointment.confirm": { input: "appointment_id" | "vet_id" | "expected_version"; output: "status" | "version" };
    "appointment.cancel": { input: "appointment_id" | "reason"; output: "status" };
    "appointment.arrive": { input: "appointment_id" | "weight_kg"; output: "status" };
    "appointment.complete": { input: "appointment_id" | "internal_note" | "no_show"; output: "status" };
    "slot.publish": { input: "clinic_id" | "vet_id" | "starts_at" | "duration_minutes" | "repeat"; output: "slot_ids" };
    "slot.book": { input: "slot_id" | "patient_id" | "complaint" | "service_id" | "expected_version"; output: "appointment_id" };
    "treatment.record": { input: "appointment_id" | "diagnosis" | "notes" | "attachment" | "follow_up_on"; output: "treatment_id" };
    "prescription.add": { input: "treatment_id" | "item_id" | "dosage" | "quantity"; output: "prescription_id" };
    "prescription.dispense": { input: "prescription_id" | "expected_version"; output: "stock_left" };
    "inventory.addItem": { input: "clinic_id" | "sku" | "name" | "unit_price" | "reorder_level" | "controlled"; output: "item_id" };
    "inventory.receive": { input: "item_id" | "quantity" | "note"; output: "stock" };
    "invoice.create": { input: "appointment_id" | "due_on"; output: "invoice_id" | "number" };
    "invoice.addLine": { input: "invoice_id" | "description" | "service_id" | "item_id" | "quantity" | "unit_price" | "expected_version"; output: "line_id" | "total" };
    "invoice.issue": { input: "invoice_id" | "due_on"; output: "status" };
    "invoice.pay": { input: "invoice_id" | "amount" | "method"; output: "payment_id" | "status" | "left" };
    "invoice.void": { input: "invoice_id"; output: never };
  };
  enums: {
    "Species": "dog" | "cat" | "rabbit" | "bird" | "horse" | "reptile";
    "AppointmentStatus": "requested" | "confirmed" | "checked_in" | "completed" | "cancelled" | "no_show";
    "StaffRole": "vet" | "nurse" | "receptionist";
    "InvoiceStatus": "draft" | "issued" | "paid" | "void";
    "PaymentMethod": "card" | "vipps" | "invoice" | "insurance";
    "MovementKind": "received" | "dispensed" | "adjusted" | "expired";
  };
};
