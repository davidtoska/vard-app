import assert from "node:assert/strict";
import { test } from "node:test";
import { failed, ok } from "../gen/testing.ts";
import { world } from "./views.test.ts";

test("an owner registers an animal and asks for an appointment", async () => {
  const w = world();
  const made = ok(
    await w.eva.command("patient.register", { name: "Luna", species: "cat", breed: "Maine Coon" }),
  );
  const asked = ok(
    await w.eva.command("appointment.request", {
      patient_id: made.data.patient_id,
      clinic_id: w.osl.id,
      starts_at: "2027-01-06T10:00:00.000Z",
      complaint: "Halter",
      service_id: w.vaccine,
    }),
  );
  assert.equal(asked.data.status, "requested");
  failed(
    await w.eva.command("appointment.request", {
      patient_id: made.data.patient_id,
      clinic_id: w.osl.id,
      starts_at: "2027-01-06T20:00:00.000Z",
      complaint: "Halter",
      service_id: w.vaccine,
    }),
    "OutsideOpeningHours",
  );
  // Someone else's animal.
  failed(
    await w.odd.command("appointment.request", {
      patient_id: made.data.patient_id,
      clinic_id: w.osl.id,
      starts_at: "2027-01-06T10:00:00.000Z",
      complaint: "Halter",
      service_id: w.vaccine,
    }),
    "NotFound",
  );
  w.t.close();
});

test("only the reception chooses the owner", async () => {
  const w = world();
  failed(
    await w.eva.command("patient.register", {
      name: "X",
      species: "dog",
      breed: "Puddel",
      owner_id: w.ids.odd,
    }),
    "OnlyStaffCanChooseOwner",
  );
  ok(
    await w.rita.command("patient.register", {
      name: "X",
      species: "dog",
      breed: "Puddel",
      owner_id: w.ids.odd,
    }),
  );
  w.t.close();
});

test("the reception confirms, checks in, and the vet completes", async () => {
  const w = world();
  const asked = ok(
    await w.eva.command("appointment.request", {
      patient_id: w.rex.id,
      clinic_id: w.osl.id,
      starts_at: "2027-01-06T10:00:00.000Z",
      complaint: "Halter",
      service_id: w.vaccine,
    }),
  );
  const id = asked.data.appointment_id;
  failed(
    await w.rita.command("appointment.confirm", {
      appointment_id: id,
      vet_id: w.ids.nils,
      expected_version: 1,
    }),
    "VetNotAtClinic",
  );
  const confirmed = ok(
    await w.rita.command("appointment.confirm", {
      appointment_id: id,
      vet_id: w.ids.vera,
      expected_version: 1,
    }),
  );
  assert.equal(confirmed.data.status, "confirmed");
  assert.deepEqual(
    w.t.events().map((e) => e.name),
    ["AppointmentConfirmed"],
  );
  ok(await w.rita.command("appointment.arrive", { appointment_id: id, weight_kg: "32.10" }));
  assert.equal(ok(await w.eva.view("patient.list")).items[0]?.weight_kg, "32.10");
  const done = ok(await w.vera.command("appointment.complete", { appointment_id: id }));
  assert.equal(done.data.status, "completed");
  w.t.close();
});

test("an owner cancels in time, with a reason", async () => {
  const w = world();
  const portal = w.eva;
  failed(
    await portal.command("appointment.cancel", { appointment_id: w.appt.id, reason: null }),
    "InvariantViolation",
  );
  const gone = ok(
    await portal.command("appointment.cancel", { appointment_id: w.appt.id, reason: "Syk selv" }),
  );
  assert.equal(gone.data.status, "cancelled");
  w.t.close();
});

test("an owner updates the weight", async () => {
  const w = world();
  const done = ok(
    await w.eva.command("patient.update", {
      patient_id: w.rex.id,
      weight_kg: "30.00",
      expected_version: 1,
    }),
  );
  assert.equal(done.data.version, 2);
  const page = ok(await w.eva.view("patient.list"));
  assert.equal(page.items[0]?.weight_kg, "30.00");
  w.t.close();
});

test("input that is wrong", async () => {
  const w = world();
  const bad = failed(
    await w.rita.command("patient.register", {
      name: "",
      breed: "x",
      species: "fish" as never,
      chip_number: "12",
      born_on: "2027-13-01",
    }),
    "ValidationError",
  );
  assert.deepEqual(
    bad.errors?.map((e) => e.field),
    ["name", "species", "born_on", "chip_number"],
  );
  w.t.close();
});
