import assert from "node:assert/strict";
import { test } from "node:test";
import { failed, ok } from "../gen/testing.ts";
import { world } from "./views.test.ts";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "utf8");

/** A visit that has come as far as the vet: slot, booking, arrival. */
async function visit(decline = false) {
  const w = world("2027-01-04T08:00:00.000Z", decline);
  const manager = w.t.as({ id: w.ids.admin, role: "manager", client: "web" });
  w.t.seed("ClinicStaff", {
    clinic_id: w.osl.id,
    user_id: w.ids.admin,
    staff_role: "receptionist",
  });
  const slots = ok(
    await w.vera.command("slot.publish", {
      clinic_id: w.osl.id,
      vet_id: w.ids.vera,
      starts_at: "2027-01-07T09:00:00.000Z",
      repeat: 3,
    }),
  );
  const free = ok(await w.anon.view("slot.free", { params: { clinic_id: w.osl.id } }));
  assert.equal(free.items.length, 3);
  assert.equal(free.items[0]?.vet_id, undefined);
  const slot = free.items[0];
  assert.ok(slot);
  const booked = ok(
    await w.eva.command(
      "slot.book",
      {
        slot_id: slot.id,
        patient_id: w.rex.id,
        complaint: "Klør seg",
        service_id: w.vaccine,
        expected_version: slot.version,
      },
      { idempotencyKey: "book-1" },
    ),
  );
  const appointment_id = booked.data.appointment_id;
  ok(await w.rita.command("appointment.arrive", { appointment_id, weight_kg: null }));
  const item = ok(
    await manager.command("inventory.addItem", {
      clinic_id: w.osl.id,
      sku: "APO100",
      name: "Apoquel 16 mg",
      unit_price: "12.50",
      reorder_level: 10,
    }),
  ).data.item_id;
  ok(await w.rita.command("inventory.receive", { item_id: item, quantity: 30 }));
  return { w, manager, slots, slot, appointment_id, item };
}

test("a slot can only be booked once", async () => {
  const { w, slot } = await visit();
  failed(
    await w.odd.command(
      "slot.book",
      {
        slot_id: slot.id,
        patient_id: w.pus.id,
        complaint: "Hoster",
        service_id: w.vaccine,
        expected_version: slot.version,
      },
      { idempotencyKey: "book-2" },
    ),
    "VersionConflict",
  );
  assert.equal(
    ok(await w.anon.view("slot.free", { params: { clinic_id: w.osl.id } })).items.length,
    2,
  );
  w.t.close();
});

test("journal, prescription and stock", async () => {
  const { w, appointment_id, item } = await visit();
  const file = ok(
    await w.vera.upload("treatment.record", "attachment", PDF, "prøve.pdf", "application/pdf"),
  );
  const treatment = ok(
    await w.vera.command("treatment.record", {
      appointment_id,
      diagnosis: "Atopisk dermatitt",
      notes: "Mistenker fôrallergi.",
      attachment: file.file,
    }),
  ).data.treatment_id;
  const prescription = ok(
    await w.vera.command("prescription.add", {
      treatment_id: treatment,
      item_id: item,
      dosage: "1 tablett daglig",
      quantity: 25,
    }),
  ).data.prescription_id;

  // The owner reads the journal, without the notes and the attachment.
  const journal = ok(await w.eva.view("treatment.journal", { params: { patient_id: w.rex.id } }));
  assert.equal(journal.items[0]?.diagnosis, "Atopisk dermatitt");
  assert.equal(journal.items[0]?.notes, undefined);
  assert.equal(journal.items[0]?.prescriptions.length, 1);
  // An owner may not read the stock, so the medicine itself is not there for them.
  assert.equal(journal.items[0]?.prescriptions[0]?.item, null);
  assert.equal(
    ok(await w.odd.view("treatment.journal", { params: { patient_id: w.rex.id } })).items.length,
    0,
  );

  const full = ok(await w.vera.view("treatment.journal", { params: { patient_id: w.rex.id } }));
  assert.equal(full.items[0]?.attachment?.filename, "prøve.pdf");
  const bytes = await w.vera.download("Treatment", treatment, "attachment");
  assert.equal(bytes.ok && bytes.bytes.length, PDF.length);
  failed(await w.eva.download("Treatment", treatment, "attachment"), "NotFound");

  const pending = ok(await w.nils.view("prescription.pending", { count: true }));
  assert.equal(pending.page_info.total, 1);
  const left = ok(
    await w.vera.command("prescription.dispense", {
      prescription_id: prescription,
      expected_version: 1,
    }),
  );
  assert.equal(left.data.stock_left, 5);
  assert.deepEqual(w.t.events().at(-1), {
    name: "StockLow",
    payload: { item_id: item, sku: "APO100", stock: 5 },
  });
  failed(
    await w.vera.command("prescription.dispense", {
      prescription_id: prescription,
      expected_version: 2,
    }),
    "AlreadyDispensed",
  );
  const low = ok(
    await w.rita.view("inventory.list", { params: { clinic_id: w.osl.id, low_only: true } }),
  );
  assert.equal(low.items.length, 1);
  assert.equal(low.items[0]?.movements.length, 2);
  w.t.close();
});

test("invoice from draft to paid", async () => {
  const { w, manager, appointment_id, item } = await visit();
  const invoice = ok(await w.rita.command("invoice.create", { appointment_id })).data;
  assert.equal(invoice.number, "F-000001");
  failed(await w.rita.command("invoice.create", { appointment_id }), "AlreadyInvoiced");
  // A draft is not for the customer.
  const hidden = ok(
    await w.eva.view("invoice.detail", { params: { invoice_id: invoice.invoice_id } }),
  );
  assert.equal(hidden.items.length, 0);

  let version = 1;
  for (const line of [
    { description: "Konsultasjon", service_id: w.vaccine, unit_price: "650.00" },
    { description: "Apoquel", item_id: item, quantity: 25 },
  ]) {
    const added = ok(
      await w.rita.command("invoice.addLine", {
        invoice_id: invoice.invoice_id,
        expected_version: version++,
        ...line,
      }),
    );
    assert.ok(added.data.total);
  }
  failed(
    await w.rita.command("invoice.addLine", {
      invoice_id: invoice.invoice_id,
      expected_version: version,
      description: "Uten pris",
    }),
    "PriceMissing",
  );
  ok(
    await w.rita.command("invoice.issue", { invoice_id: invoice.invoice_id, due_on: "2027-01-21" }),
  );
  assert.match(w.local.sms[0]?.text ?? "", /F-000001 på kr 962.50/);

  const detail = ok(
    await w.eva.view("invoice.detail", { params: { invoice_id: invoice.invoice_id } }),
  );
  assert.equal(detail.items[0]?.total, "962.50");
  assert.equal(detail.items[0]?.lines.length, 2);
  assert.equal(detail.items[0]?.lines[0]?.service?.label, "Vaksine");

  const pay = (amount: string, key: string) =>
    w.eva.command(
      "invoice.pay",
      { invoice_id: invoice.invoice_id, amount, method: "vipps" },
      { idempotencyKey: key },
    );
  failed(await pay("1000.00", "p0"), "TooMuch");
  const first = ok(await pay("500.00", "p1"));
  assert.equal(first.data.left, "462.50");
  // The same request again is the same payment.
  assert.equal(ok(await pay("500.00", "p1")).data.payment_id, first.data.payment_id);
  const second = ok(await pay("462.50", "p2"));
  assert.equal(second.data.status, "paid");
  assert.equal(w.local.charges.length, 2);
  failed(await manager.command("invoice.void", { invoice_id: invoice.invoice_id }), "HasPayments");
  const mine = ok(await w.eva.view("invoice.mine"));
  assert.equal(mine.items[0]?.paid, "962.50");
  w.t.close();
});

test("a declined payment stores nothing", async () => {
  const { w, appointment_id } = await visit(true);
  const invoice = ok(await w.rita.command("invoice.create", { appointment_id })).data;
  ok(
    await w.rita.command("invoice.addLine", {
      invoice_id: invoice.invoice_id,
      expected_version: 1,
      description: "Konsultasjon",
      unit_price: "650.00",
    }),
  );
  ok(
    await w.rita.command("invoice.issue", { invoice_id: invoice.invoice_id, due_on: "2027-01-21" }),
  );
  failed(
    await w.eva.command(
      "invoice.pay",
      { invoice_id: invoice.invoice_id, amount: "650.00", method: "card" },
      { idempotencyKey: "d1" },
    ),
    "Declined",
  );
  assert.equal(ok(await w.eva.view("invoice.mine")).items[0]?.paid, "0.00");
  w.t.close();
});
