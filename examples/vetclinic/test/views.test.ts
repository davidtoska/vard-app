import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestApp, failed, ok } from "../gen/testing.ts";
import { createLocalPorts } from "../src/ports.ts";

export function world(now = "2027-01-04T08:00:00.000Z", decline = false) {
  const local = createLocalPorts(decline);
  const t = createTestApp({ now: () => now, ports: local.ports });
  const vaccine = t.option("service_type", "vaccine", "Vaksine");
  const user = (name: string) =>
    t.seed("User", { name, email: `${name.toLowerCase()}@vet.example`, phone: "+47 900 00 000" });
  const [admin, vera, nils, rita, eva, odd] = ["Admin", "Vera", "Nils", "Rita", "Eva", "Odd"].map(
    user,
  ) as [ReturnType<typeof user>, ...ReturnType<typeof user>[]];
  const osl = t.seed("Clinic", { code: "OSL", name: "Oslo Dyreklinikk", city: "Oslo" });
  const brg = t.seed("Clinic", { code: "BRG", name: "Bergen Dyreklinikk", city: "Bergen" });
  t.seed("ClinicStaff", { clinic_id: osl.id, user_id: vera!.id, staff_role: "vet" });
  t.seed("ClinicStaff", { clinic_id: osl.id, user_id: rita!.id, staff_role: "receptionist" });
  t.seed("ClinicStaff", { clinic_id: brg.id, user_id: nils!.id, staff_role: "nurse" });
  const rex = t.seed("Patient", {
    owner_id: eva!.id,
    name: "Rex",
    species: "dog",
    breed: "Labrador",
    weight_kg: "31.50",
    allergies: "Penicillin",
  });
  const pus = t.seed("Patient", {
    owner_id: odd!.id,
    name: "Pus",
    species: "cat",
    breed: "Huskatt",
  });
  const appt = t.seed("Appointment", {
    clinic_id: osl.id,
    patient_id: rex.id,
    vet_id: vera!.id,
    starts_at: "2027-01-05T09:00:00.000Z",
    status: "confirmed",
    complaint: "Vaksine",
    service_id: vaccine,
    internal_note: "Biter",
  });
  return {
    t,
    local,
    vaccine,
    osl,
    brg,
    rex,
    pus,
    appt,
    ids: {
      admin: admin.id,
      vera: vera!.id,
      nils: nils!.id,
      rita: rita!.id,
      eva: eva!.id,
      odd: odd!.id,
    },
    admin: t.as({ id: admin.id, role: "admin", client: "web" }),
    vera: t.as({ id: vera!.id, role: "vet", client: "web" }),
    nils: t.as({ id: nils!.id, role: "nurse", client: "web" }),
    rita: t.as({ id: rita!.id, role: "receptionist", client: "web" }),
    eva: t.as({ id: eva!.id, role: "customer", client: "portal" }),
    odd: t.as({ id: odd!.id, role: "customer", client: "portal" }),
    anon: t.as(null),
  };
}

test("an owner sees only their own animals", async () => {
  const w = world();
  const page = ok(await w.eva.view("patient.list"));
  assert.deepEqual(
    page.items.map((p) => p.name),
    ["Rex"],
  );
  assert.equal(page.items[0]?.weight_kg, "31.50");
  w.t.close();
});

test("a receptionist sees the animal, but not its weight", async () => {
  const w = world();
  const page = ok(await w.rita.view("patient.list", { sort_by: [{ field: "name", dir: "asc" }] }));
  assert.equal(page.items.length, 2);
  assert.equal(page.items[1]?.weight_kg, undefined);
  w.t.close();
});

test("the calendar is for the staff of the clinic", async () => {
  const w = world();
  const params = {
    clinic_id: w.osl.id,
    from: "2027-01-05T00:00:00.000Z",
    to: "2027-01-06T00:00:00.000Z",
  };
  assert.equal(ok(await w.vera.view("appointment.calendar", { params })).items.length, 1);
  assert.equal(ok(await w.nils.view("appointment.calendar", { params })).items.length, 0);
  failed(await w.eva.view("appointment.calendar", { params }), "ClientNotAllowed");
  w.t.close();
});

test("anyone can see the clinics, but not who works there", async () => {
  const w = world();
  const page = ok(await w.anon.view("clinic.list"));
  assert.equal(page.items.length, 2);
  assert.deepEqual(page.items[0]?.staff, []);
  w.t.close();
});
