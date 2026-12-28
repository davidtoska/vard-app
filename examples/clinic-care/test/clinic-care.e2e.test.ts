import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createSqliteAdapter, generateUuidV7 } from "@srv/sql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InsuranceVerifyPort } from "../gen/handlers.js";
import { createTestHarness } from "../gen/testing.js";
import type {
  GetEncounterResponse,
  GetPatientResponse,
  ListAppointmentsResponse,
  ListClinicRoomsResponse,
  ListInvoicesResponse,
  ListPatientsResponse,
} from "../gen/types.js";
import { SRV_SPEC } from "../gen/views.js";
import { createDefaultTokenStore } from "../src/auth.js";
import { handlers } from "../src/handlers/index.js";
import { createStubInsuranceVerifyPort } from "../src/ports.js";
import { createClinicCareServer } from "../src/server.js";

const SPEC_PATH = resolve(import.meta.dirname, "../dist/srv.json");
const SNAP_PATH = resolve(import.meta.dirname, "../srv.auth-matrix.snap.json");
const SCHEMA_PATH = resolve(import.meta.dirname, "../gen/schema.sql");

interface CmdResp<T> {
  data: T;
  meta: { command: string; invalidates: string[] };
}

describe("clinic-care E2E", () => {
  let harness: Awaited<ReturnType<typeof createTestHarness>>;
  let verifyEligibilitySpy: ReturnType<typeof vi.fn<InsuranceVerifyPort["verifyEligibility"]>>;

  let admin: { id: string };
  let doctor: { id: string };
  let nurse: { id: string };
  let billingUser: { id: string };
  let patientUserA: { id: string };
  let patientUserB: { id: string };
  let serviceUser: { id: string };
  let agentUser: { id: string };

  let cardiologyOpt: { id: string };
  let followUpOpt: { id: string };
  let archivedOpt: { id: string };
  let examRoomId: string;

  beforeEach(async () => {
    const basePort = createStubInsuranceVerifyPort();
    verifyEligibilitySpy = vi.fn(basePort.verifyEligibility);

    harness = await createTestHarness({
      handlers,
      ports: {
        InsuranceVerifyPort: {
          verifyEligibility: verifyEligibilitySpy,
        },
      },
    });

    admin = await harness.seedUser({
      email: "admin@clinic.test",
      name: "Admin",
      full_name: "Ada Admin",
      role: "admin",
    });
    doctor = await harness.seedUser({
      email: "doctor@clinic.test",
      name: "Doctor",
      full_name: "Dr. Gregory House",
      role: "doctor",
    });
    nurse = await harness.seedUser({
      email: "nurse@clinic.test",
      name: "Nurse",
      full_name: "Nancy Nurse",
      role: "nurse",
    });
    billingUser = await harness.seedUser({
      email: "billing@clinic.test",
      name: "Billing",
      full_name: "Bob Billing",
      role: "billing",
    });
    patientUserA = await harness.seedUser({
      email: "alice@patient.test",
      name: "Alice",
      full_name: "Alice Patient",
      role: "patient",
    });
    patientUserB = await harness.seedUser({
      email: "bob@patient.test",
      name: "Bob",
      full_name: "Bob Patient",
      role: "patient",
    });
    serviceUser = await harness.seedUser({
      email: "billing-svc@clinic.test",
      name: "BillingSvc",
      full_name: "Billing Worker",
      role: "billing",
    });
    agentUser = await harness.seedUser({
      email: "triage@clinic.test",
      name: "TriageAgent",
      full_name: "Triage AI Agent",
      role: "patient",
    });

    cardiologyOpt = await harness.seedOption({
      set_key: "specialty",
      key: "cardiology",
      label: "Cardiology",
      sort_order: 1,
      active: true,
    });
    followUpOpt = await harness.seedOption({
      set_key: "appointment_type",
      key: "follow_up",
      label: "Follow-up Visit",
      sort_order: 1,
      active: true,
    });
    archivedOpt = await harness.seedOption({
      set_key: "appointment_type",
      key: "legacy_phone",
      label: "Legacy Phone Consult",
      sort_order: 99,
      active: false,
    });

    examRoomId = generateUuidV7();
    const now = new Date().toISOString();
    await harness.db.execute(
      `INSERT INTO "clinic_room" ("id", "created_at", "updated_at", "version", "created_by_id", "code", "name", "floor", "specialty_id", "active")
       VALUES (?, ?, ?, 1, ?, 'EXAM-101', 'Exam Room 101', 1, ?, 1)`,
      [examRoomId, now, now, admin.id, cardiologyOpt.id],
    );
  });

  afterEach(async () => {
    await harness.close();
  });

  function asDoctor() {
    return harness.asActor({ id: doctor.id, role: "doctor", clientId: "clinic_web" });
  }
  function asNurse() {
    return harness.asActor({ id: nurse.id, role: "nurse", clientId: "clinic_web" });
  }
  function asBilling() {
    return harness.asActor({ id: billingUser.id, role: "billing", clientId: "clinic_web" });
  }
  function asAdmin() {
    return harness.asActor({ id: admin.id, role: "admin", clientId: "clinic_web" });
  }
  function asPatientA(clientId: "clinic_web" | "patient_mobile" = "patient_mobile") {
    return harness.asActor({ id: patientUserA.id, role: "patient", clientId });
  }
  function asPatientB() {
    return harness.asActor({ id: patientUserB.id, role: "patient", clientId: "patient_mobile" });
  }
  function asBillingService() {
    return harness.asActor({
      id: serviceUser.id,
      role: "billing",
      clientId: "billing_service",
      kind: "service",
      authMethod: "api_key",
    });
  }
  function asTriageAgent() {
    return harness.asActor({
      id: agentUser.id,
      role: "patient",
      clientId: "triage_agent",
      kind: "agent",
      authMethod: "api_key",
    });
  }

  it("enforces full clinical & billing lifecycle with PHI redaction (omission vs null) and has_many includes", async () => {
    // 1. Register patient A (with ssn_last4) and patient B (with null ssn_last4)
    const regA = await asDoctor().command<CmdResp<{ patient_id: string; mrn: string }>>(
      "registerPatient",
      {
        user_id: patientUserA.id,
        primary_doctor_id: doctor.id,
        mrn: "MRN-1001",
        date_of_birth: "1985-04-12",
        phone: "555-0101",
        ssn_last4: "4321",
        insurance_provider: "Acme Health",
        insurance_member_id: "ACM-999",
      },
      { idempotencyKey: "reg-a-1" },
    );
    expect(regA.status).toBe(200);
    expect(regA.body.meta.command).toBe("registerPatient");
    const patientAId = regA.body.data.patient_id;

    const regB = await asNurse().command<CmdResp<{ patient_id: string; mrn: string }>>(
      "registerPatient",
      {
        user_id: patientUserB.id,
        mrn: "MRN-1002",
        date_of_birth: "1990-08-22",
        ssn_last4: null,
      },
      { idempotencyKey: "reg-b-1" },
    );
    expect(regB.status).toBe(200);
    const patientBId = regB.body.data.patient_id;

    // 2. Verify PHI omission vs explicit null on listPatients
    const doctorList = await asDoctor().view<ListPatientsResponse>("listPatients", {});
    expect(doctorList.status).toBe(200);
    const docRowA = doctorList.body.items.find((r) => r.id === patientAId)!;
    const docRowB = doctorList.body.items.find((r) => r.id === patientBId)!;
    expect(docRowA.ssn_last4).toBe("4321");
    expect("ssn_last4" in docRowB).toBe(true);
    expect(docRowB.ssn_last4).toBeNull(); // Authorized + DB NULL => explicit null

    // Billing sees row, but ssn_last4 KEY IS OMITTED (not null!)
    const billingList = await asBilling().view<ListPatientsResponse>("listPatients", {});
    expect(billingList.status).toBe(200);
    const billRowA = billingList.body.items.find((r) => r.id === patientAId)!;
    expect("ssn_last4" in billRowA).toBe(false);

    // Nurse sees row, ssn_last4 key omitted
    const nurseList = await asNurse().view<ListPatientsResponse>("listPatients", {});
    const nurseRowA = nurseList.body.items.find((r) => r.id === patientAId)!;
    expect("ssn_last4" in nurseRowA).toBe(false);

    // Patient A sees ONLY their own row, WITH their own ssn_last4
    const selfList = await asPatientA().view<ListPatientsResponse>("listPatients", {});
    expect(selfList.body.items).toHaveLength(1);
    expect(selfList.body.items[0]!.id).toBe(patientAId);
    expect(selfList.body.items[0]!.ssn_last4).toBe("4321");

    // Patient B cannot see Patient A
    const bobList = await asPatientB().view<ListPatientsResponse>("listPatients", {});
    expect(bobList.body.items).toHaveLength(1);
    expect(bobList.body.items[0]!.id).toBe(patientBId);

    // 3. Schedule appointment via triage_agent (explicitly allowed client)
    const appt = await asTriageAgent().command<CmdResp<{ appointment_id: string; status: string }>>(
      "scheduleAppointment",
      {
        patient_id: patientAId,
        doctor_id: doctor.id,
        room_id: examRoomId,
        appointment_type_id: followUpOpt.id,
        specialty_id: cardiologyOpt.id,
        start_at: "2026-12-30T10:00:00.000Z",
        end_at: "2026-12-30T10:30:00.000Z",
        reason: "Routine cardiology check",
      },
    );
    expect(appt.status).toBe(200);
    expect(appt.body.data.status).toBe("scheduled");

    // 4. Open encounter with diagnosis + clinical_notes
    const enc = await asDoctor().command<CmdResp<{ encounter_id: string; status: string }>>(
      "openEncounter",
      {
        patient_id: patientAId,
        appointment_id: appt.body.data.appointment_id,
        doctor_id: doctor.id,
        nurse_id: nurse.id,
        chief_complaint: "Mild chest tightness",
        diagnosis: "Benign palpitations",
        clinical_notes: "Sensitive clinician-only differential notes",
      },
      { idempotencyKey: "enc-a-1" },
    );
    expect(enc.status).toBe(200);
    const encounterId = enc.body.data.encounter_id;

    // 5. Add clinical note, prescribe medication, seed a vital sign
    const note = await asNurse().command<CmdResp<{ note_id: string; is_locked: boolean }>>(
      "addClinicalNote",
      {
        encounter_id: encounterId,
        note_type: "nursing",
        content: "Patient resting comfortably. BP normal.",
      },
    );
    expect(note.status).toBe(200);
    expect(note.body.data.is_locked).toBe(false);

    const rx = await asDoctor().command<CmdResp<{ prescription_id: string; status: string }>>(
      "prescribeMedication",
      {
        encounter_id: encounterId,
        medication_name: "Metoprolol",
        dosage: "25mg",
        frequency: "daily",
        quantity: 30,
      },
      { idempotencyKey: "rx-a-1" },
    );
    expect(rx.status).toBe(200);

    await harness.db.execute(
      `INSERT INTO "vital_sign" ("id", "created_at", "updated_at", "version", "created_by_id", "encounter_id", "patient_id", "recorded_by_id", "heart_rate_bpm", "systolic_mmhg", "diastolic_mmhg", "temperature_c", "spo2_pct", "recorded_at")
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, 72, 118, 76, 36.7, 99, ?)`,
      [
        generateUuidV7(),
        new Date().toISOString(),
        new Date().toISOString(),
        nurse.id,
        encounterId,
        patientAId,
        nurse.id,
        new Date().toISOString(),
      ],
    );

    // 6. Verify getEncounter has_many includes and field-level PHI redaction per role
    const docEnc = await asDoctor().view<GetEncounterResponse>("getEncounter", {
      params: { id: encounterId },
    });
    expect(docEnc.status).toBe(200);
    expect(docEnc.body.items).toHaveLength(1);
    const de = docEnc.body.items[0]!;
    expect(de.diagnosis).toBe("Benign palpitations");
    expect(de.clinical_notes).toBe("Sensitive clinician-only differential notes");
    expect(de.notes).toHaveLength(1);
    expect(de.prescriptions).toHaveLength(1);
    expect(de.vitals).toHaveLength(1);

    // Patient A sees diagnosis + notes/prescriptions/vitals, but clinical_notes key is OMITTED
    const patEnc = await asPatientA().view<GetEncounterResponse>("getEncounter", {
      params: { id: encounterId },
    });
    expect(patEnc.status).toBe(200);
    const pe = patEnc.body.items[0]!;
    expect(pe.diagnosis).toBe("Benign palpitations");
    expect("clinical_notes" in pe).toBe(false);
    expect(pe.notes).toHaveLength(1);
    expect(pe.prescriptions).toHaveLength(1);
    expect(pe.vitals).toHaveLength(1);

    // Billing sees encounter row for invoicing, but diagnosis & clinical_notes are OMITTED,
    // AND Cedar forbid blocks ClinicalNote/Prescription/VitalSign inside has_many includes!
    const billEnc = await asBilling().view<GetEncounterResponse>("getEncounter", {
      params: { id: encounterId },
    });
    expect(billEnc.status).toBe(200);
    const be = billEnc.body.items[0]!;
    expect("diagnosis" in be).toBe(false);
    expect("clinical_notes" in be).toBe(false);
    expect(be.notes).toHaveLength(0);
    expect(be.prescriptions).toHaveLength(0);
    expect(be.vitals).toHaveLength(0);

    // Billing explicitly forbidden from listClinicalNotes view
    const billNotesView = await asBilling().view("listClinicalNotes", {});
    expect(billNotesView.status).toBe(403);

    // 7. Issue invoice, verify insurance claim via InsuranceVerifyPort, and pay invoice
    const inv = await asBillingService().command<CmdResp<{ invoice_id: string; status: string }>>(
      "issueInvoice",
      {
        patient_id: patientAId,
        encounter_id: encounterId,
        invoice_number: "INV-2026-001",
        amount_cents: 15000,
      },
      { idempotencyKey: "inv-1" },
    );
    expect(inv.status).toBe(200);

    const claim = await asBillingService().command<
      CmdResp<{
        claim_id: string;
        status: string;
        approved_cents: number | null;
        external_ref: string | null;
      }>
    >(
      "verifyInsuranceClaim",
      {
        invoice_id: inv.body.data.invoice_id,
        payer_name: "Acme Health",
        member_id: "ACM-999",
        claimed_cents: 15000,
        service_date: "2026-12-30",
      },
      { idempotencyKey: "claim-1" },
    );
    expect(claim.status).toBe(200);
    expect(claim.body.data.status).toBe("verified");
    expect(claim.body.data.approved_cents).toBe(12500);
    expect(claim.body.data.external_ref).toBe("VER-ACME-ACM-999");
    expect(verifyEligibilitySpy).toHaveBeenCalledTimes(1);

    const invList = await asBillingService().view<ListInvoicesResponse>("listInvoices", {
      params: { patient_id: patientAId },
    });
    expect(invList.status).toBe(200);
    expect(invList.body.items[0]!.insurance_covered_cents).toBe(12500);
    expect(invList.body.items[0]!.claims).toHaveLength(1);

    const paid = await asBillingService().command<CmdResp<{ status: string; version: number }>>(
      "payInvoice",
      {
        invoice_id: inv.body.data.invoice_id,
        expected_version: invList.body.items[0]!.version,
      },
      { idempotencyKey: "pay-1" },
    );
    expect(paid.status).toBe(200);
    expect(paid.body.data.status).toBe("paid");

    // 8. getPatient includes appointments, encounters, and invoices
    const patDetail = await asPatientA().view<GetPatientResponse>("getPatient", {
      params: { id: patientAId },
    });
    expect(patDetail.status).toBe(200);
    expect(patDetail.body.items[0]!.appointments).toHaveLength(1);
    expect(patDetail.body.items[0]!.encounters).toHaveLength(1);
    expect(patDetail.body.items[0]!.invoices).toHaveLength(1);

    // 9. Outbox contains all emitted domain events
    const outbox = await harness.getOutbox();
    const names = outbox.map((ev) => ev.event_name);
    expect(names).toEqual([
      "PatientRegistered",
      "PatientRegistered",
      "AppointmentScheduled",
      "EncounterOpened",
      "InsuranceClaimVerified",
      "InvoicePaid",
    ]);
  });

  it.each(["void", "draft"])("refuses payment of a %s invoice", async (status) => {
    const now = new Date().toISOString();
    const patientId = generateUuidV7();
    const invoiceId = generateUuidV7();
    const insert = (table: string, row: Record<string, unknown>) =>
      harness.db.execute(
        `INSERT INTO "${table}" (${Object.keys(row)
          .map((k) => `"${k}"`)
          .join(", ")}) VALUES (${Object.keys(row)
          .map(() => "?")
          .join(", ")})`,
        Object.values(row),
      );
    const sys = { created_at: now, updated_at: now, version: 1, created_by_id: admin.id };
    const required = (entity: string) =>
      Object.fromEntries(
        Object.entries(SRV_SPEC.entities[entity]!.fields)
          .filter(([, f]) => !f.system && !f.nullable && f.default === undefined)
          .map(([k, f]) => [k, f.type === "timestamp" ? now : f.type === "int" ? 100 : `${k}-1`]),
      );
    await insert("patient", {
      id: patientId,
      ...sys,
      ...required("Patient"),
      user_id: patientUserA.id,
    });
    await insert("invoice", {
      id: invoiceId,
      ...sys,
      ...required("Invoice"),
      patient_id: patientId,
      status,
    });
    const res = await asBilling().command<{ code: string }>(
      "payInvoice",
      { invoice_id: invoiceId, expected_version: 1 },
      { idempotencyKey: `pay-${status}` },
    );
    expect(res.body.code).toBe("InvoiceNotPayable");
    expect(await harness.getOutbox()).toEqual([]);
  });

  it("lets patients book only for themselves, and never double-books a doctor", async () => {
    const registered = await asNurse().command<CmdResp<{ patient_id: string }>>(
      "registerPatient",
      { user_id: patientUserA.id, mrn: "MRN-A", date_of_birth: "1990-01-01" },
      { idempotencyKey: "reg-booking" },
    );
    expect(registered.status).toBe(200);
    const patientA = registered.body.data.patient_id;
    const book = async (
      caller: ReturnType<typeof asPatientB>,
      hour: string,
      over: Record<string, unknown> = {},
    ) => {
      const res = await caller.command<{ code?: string }>("scheduleAppointment", {
        patient_id: patientA,
        doctor_id: doctor.id,
        appointment_type_id: followUpOpt.id,
        specialty_id: cardiologyOpt.id,
        start_at: `2026-12-30T${hour}:00:00.000Z`,
        end_at: `2026-12-30T${hour}:30:00.000Z`,
        ...over,
      });
      return [res.status, res.body.code];
    };
    expect(await book(asPatientB(), "08")).toEqual([403, "Forbidden"]);
    expect(await book(asPatientB(), "08", { patient_id: generateUuidV7() })).toEqual([
      403,
      "Forbidden",
    ]);
    expect(await book(asPatientA(), "08")).toEqual([200, undefined]);
    expect(await book(asNurse(), "08")).toEqual([409, "DoctorConflict"]);
    expect(await book(asNurse(), "09")).toEqual([200, undefined]);
    expect(await book(asTriageAgent(), "10")).toEqual([200, undefined]);
    expect(await book(asPatientA(), "11", { doctor_id: patientUserA.id })).toEqual([
      404,
      "DoctorNotFound",
    ]);
  });

  it("enforces Cedar forbid on locked clinical notes and billing writes", async () => {
    const reg = await asDoctor().command<CmdResp<{ patient_id: string }>>(
      "registerPatient",
      { user_id: patientUserA.id, mrn: "MRN-2001", date_of_birth: "1980-01-01" },
      { idempotencyKey: "lock-reg-1" },
    );
    const enc = await asDoctor().command<CmdResp<{ encounter_id: string }>>(
      "openEncounter",
      { patient_id: reg.body.data.patient_id, doctor_id: doctor.id, chief_complaint: "Headache" },
      { idempotencyKey: "lock-enc-1" },
    );
    const note = await asNurse().command<CmdResp<{ note_id: string }>>("addClinicalNote", {
      encounter_id: enc.body.data.encounter_id,
      note_type: "soap",
      content: "Initial draft note",
    });

    // Billing forbidden from modifying or adding clinical notes
    const billAdd = await asBilling().command("addClinicalNote", {
      encounter_id: enc.body.data.encounter_id,
      content: "Should fail",
    });
    expect(billAdd.status).toBe(403);

    const billUpdate = await asBilling().command("updateClinicalNote", {
      note_id: note.body.data.note_id,
      expected_version: 1,
      content: "Should fail",
    });
    expect(billUpdate.status).toBe(403);

    // Nurse can update unlocked note
    const upd1 = await asNurse().command<CmdResp<{ version: number }>>("updateClinicalNote", {
      note_id: note.body.data.note_id,
      expected_version: 1,
      content: "Updated draft note",
    });
    expect(upd1.status).toBe(200);
    expect(upd1.body.data.version).toBe(2);

    // Nurse cannot lock note (doctor/admin only)
    const nurseLock = await asNurse().command("lockClinicalNote", {
      note_id: note.body.data.note_id,
      expected_version: 2,
    });
    expect(nurseLock.status).toBe(403);

    // Doctor locks note -> emits ClinicalNoteLocked
    const lock = await asDoctor().command<CmdResp<{ is_locked: boolean; version: number }>>(
      "lockClinicalNote",
      {
        note_id: note.body.data.note_id,
        expected_version: 2,
      },
    );
    expect(lock.status).toBe(200);
    expect(lock.body.data.is_locked).toBe(true);
    expect(lock.body.data.version).toBe(3);

    // Cedar forbid: even ADMIN cannot modify or re-lock a locked clinical note!
    const adminEdit = await asAdmin().command("updateClinicalNote", {
      note_id: note.body.data.note_id,
      expected_version: 3,
      content: "Attempted tamper after lock",
    });
    expect(adminEdit.status).toBe(403);

    const doctorRelock = await asDoctor().command("lockClinicalNote", {
      note_id: note.body.data.note_id,
      expected_version: 3,
    });
    expect(doctorRelock.status).toBe(403);

    const outbox = await harness.getOutbox();
    expect(outbox.some((ev) => ev.event_name === "ClinicalNoteLocked")).toBe(true);
  });

  it("enforces on_not_found: forbid and authz-before-optimistic-lock", async () => {
    const missingId = generateUuidV7();

    for (const [cmd, input] of [
      [
        "updatePatientInsurance",
        {
          patient_id: missingId,
          expected_version: 1,
          insurance_provider: "X",
          insurance_member_id: "Y",
        },
      ],
      ["updateClinicalNote", { note_id: missingId, expected_version: 1, content: "Nope" }],
      ["lockClinicalNote", { note_id: missingId, expected_version: 1 }],
      ["payInvoice", { invoice_id: missingId, expected_version: 1 }],
    ] as const) {
      const res = await asAdmin().command(cmd, input as Record<string, unknown>, {
        idempotencyKey: `nf-${cmd}`,
      });
      expect(res.status).toBe(403);
    }

    // AuthZ before optimistic lock: Patient B with stale version gets 403, not 409
    const regA = await asDoctor().command<CmdResp<{ patient_id: string }>>(
      "registerPatient",
      { user_id: patientUserA.id, mrn: "MRN-3001", date_of_birth: "1991-02-02" },
      { idempotencyKey: "authz-reg-a" },
    );
    const patUpdateB = await asPatientB().command("updatePatientInsurance", {
      patient_id: regA.body.data.patient_id,
      expected_version: 999,
      insurance_provider: "HackCo",
      insurance_member_id: "000",
    });
    expect(patUpdateB.status).toBe(403);

    // Authorized owner with stale version DOES get 409 VersionConflict
    const patUpdateAStale = await asPatientA().command("updatePatientInsurance", {
      patient_id: regA.body.data.patient_id,
      expected_version: 999,
      insurance_provider: "NewCo",
      insurance_member_id: "111",
    });
    expect(patUpdateAStale.status).toBe(409);
  });

  it("enforces CHECK invariants, dynamic choice sets, and client allowlists", async () => {
    const reg = await asDoctor().command<CmdResp<{ patient_id: string }>>(
      "registerPatient",
      { user_id: patientUserA.id, mrn: "MRN-4001", date_of_birth: "1995-05-05" },
      { idempotencyKey: "chk-reg" },
    );
    const patientId = reg.body.data.patient_id;

    // Invalid time window rejected by handler
    const badAppt = await asDoctor().command("scheduleAppointment", {
      patient_id: patientId,
      doctor_id: doctor.id,
      room_id: examRoomId,
      appointment_type_id: followUpOpt.id,
      specialty_id: cardiologyOpt.id,
      start_at: "2026-12-30T11:00:00.000Z",
      end_at: "2026-12-30T10:00:00.000Z",
    });
    expect(badAppt.status).toBe(422);

    // Direct SQL insert violating CHECK constraint chk_appointment_valid_time_window
    const now = new Date().toISOString();
    await expect(
      harness.db.execute(
        `INSERT INTO "appointment" ("id", "created_at", "updated_at", "version", "created_by_id", "patient_id", "doctor_id", "appointment_type_id", "specialty_id", "status", "start_at", "end_at")
         VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 'scheduled', '2026-12-30T12:00:00.000Z', '2026-12-30T11:00:00.000Z')`,
        [
          generateUuidV7(),
          now,
          now,
          doctor.id,
          patientId,
          doctor.id,
          followUpOpt.id,
          cardiologyOpt.id,
        ],
      ),
    ).rejects.toThrow(/CHECK constraint failed/i);

    // Archived choice_set option rejected by command
    const archRes = await asDoctor().command("scheduleAppointment", {
      patient_id: patientId,
      doctor_id: doctor.id,
      appointment_type_id: archivedOpt.id,
      specialty_id: cardiologyOpt.id,
      start_at: "2026-12-30T10:00:00.000Z",
      end_at: "2026-12-30T10:30:00.000Z",
    });
    expect(archRes.status).toBe(422);
    expect((archRes.body as { code?: string }).code).toBe("OptionArchived");

    // Historical appointment referencing an archived option still resolves its label in views
    await harness.db.execute(
      `INSERT INTO "appointment" ("id", "created_at", "updated_at", "version", "created_by_id", "patient_id", "doctor_id", "appointment_type_id", "specialty_id", "status", "start_at", "end_at")
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 'completed', '2026-01-10T10:00:00.000Z', '2026-01-10T10:30:00.000Z')`,
      [
        generateUuidV7(),
        now,
        now,
        doctor.id,
        patientId,
        doctor.id,
        archivedOpt.id,
        cardiologyOpt.id,
      ],
    );
    const histAppts = await asDoctor().view<ListAppointmentsResponse>("listAppointments", {
      params: { patient_id: patientId },
    });
    expect(histAppts.status).toBe(200);
    expect(histAppts.body.items[0]!.appointment_type?.label).toBe("Legacy Phone Consult");

    // Direct SQL insert violating Invoice coverage_within_amount CHECK constraint
    await expect(
      harness.db.execute(
        `INSERT INTO "invoice" ("id", "created_at", "updated_at", "version", "created_by_id", "patient_id", "invoice_number", "status", "amount_cents", "insurance_covered_cents")
         VALUES (?, ?, ?, 1, ?, ?, 'INV-BAD-CHK', 'issued', 1000, 2000)`,
        [generateUuidV7(), now, now, billingUser.id, patientId],
      ),
    ).rejects.toThrow(/CHECK constraint failed/i);

    // Client allowlist isolation: triage_agent can read rooms/appointments, not PHI views
    const rooms = await asTriageAgent().view<ListClinicRoomsResponse>("listClinicRooms", {});
    expect(rooms.status).toBe(200);
    expect(rooms.body.items).toHaveLength(1);
    expect(rooms.body.items[0]!.specialty?.label).toBe("Cardiology");

    const appts = await asTriageAgent().view<ListAppointmentsResponse>("listAppointments", {});
    expect(appts.status).toBe(200);

    expect((await asTriageAgent().view("listPatients", {})).status).toBe(403);
    expect((await asTriageAgent().view("listClinicalNotes", {})).status).toBe(403);
    expect((await asTriageAgent().view("listInvoices", {})).status).toBe(403);
    expect(
      (
        await asTriageAgent().command(
          "registerPatient",
          { user_id: patientUserB.id, mrn: "MRN-X", date_of_birth: "2000-01-01" },
          { idempotencyKey: "agent-reg" },
        )
      ).status,
    ).toBe(403);
  });

  it("enforces idempotency replay, key reuse detection, and cache_domain_errors", async () => {
    // Missing Idempotency-Key returns 400
    const missingKey = await asDoctor().command("registerPatient", {
      user_id: patientUserA.id,
      mrn: "MRN-5001",
      date_of_birth: "1988-03-03",
    });
    expect(missingKey.status).toBe(400);

    // Replay returns identical response with Idempotent-Replayed: true
    const first = await asDoctor().command<CmdResp<{ patient_id: string }>>(
      "registerPatient",
      { user_id: patientUserA.id, mrn: "MRN-5001", date_of_birth: "1988-03-03" },
      { idempotencyKey: "idem-reg-1" },
    );
    const replay = await asDoctor().command<CmdResp<{ patient_id: string }>>(
      "registerPatient",
      { user_id: patientUserA.id, mrn: "MRN-5001", date_of_birth: "1988-03-03" },
      { idempotencyKey: "idem-reg-1" },
    );
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body.data.patient_id).toBe(first.body.data.patient_id);
    expect(replay.headers.get("idempotent-replayed")).toBe("true");

    // Reusing key with different payload -> 422 IdempotencyKeyReused
    const mismatch = await asDoctor().command(
      "registerPatient",
      { user_id: patientUserA.id, mrn: "MRN-DIFF", date_of_birth: "1988-03-03" },
      { idempotencyKey: "idem-reg-1" },
    );
    expect(mismatch.status).toBe(422);

    // cache_domain_errors: true on verifyInsuranceClaim caches 409 and calls port only once
    const inv = await asBilling().command<CmdResp<{ invoice_id: string }>>(
      "issueInvoice",
      {
        patient_id: first.body.data.patient_id,
        invoice_number: "INV-DENY-1",
        amount_cents: 8000,
      },
      { idempotencyKey: "inv-deny-1" },
    );
    expect(inv.status).toBe(200);

    const denyPayload = {
      invoice_id: inv.body.data.invoice_id,
      payer_name: "Acme Health",
      member_id: "DENY-42",
      claimed_cents: 8000,
      service_date: "2026-12-30",
    };
    const err1 = await asBilling().command("verifyInsuranceClaim", denyPayload, {
      idempotencyKey: "claim-deny-1",
    });
    const err2 = await asBilling().command("verifyInsuranceClaim", denyPayload, {
      idempotencyKey: "claim-deny-1",
    });
    expect(err1.status).toBe(409);
    expect(err2.status).toBe(409);
    expect(err2.headers.get("idempotent-replayed")).toBe("true");
    expect(verifyEligibilitySpy).toHaveBeenCalledTimes(1);
  });

  it("authenticates clinic_web, patient_mobile, billing_service, and triage_agent via src/server.ts", async () => {
    const db = createSqliteAdapter(":memory:");
    await db.exec!(readFileSync(SCHEMA_PATH, "utf8"));
    const now = new Date().toISOString();
    const docId = generateUuidV7();
    await db.execute(
      `INSERT INTO "user" ("id", "created_at", "updated_at", "version", "email", "name", "role", "full_name")
       VALUES (?, ?, ?, 1, 'dr@clinic.test', 'Dr', 'doctor', 'Dr. Auth')`,
      [docId, now, now],
    );

    const tokenStore = createDefaultTokenStore();
    tokenStore.sessions.set("sess-doc", { actorId: docId, role: "doctor" });
    tokenStore.bearerTokens.set("tok-pat", { actorId: docId, role: "patient" });
    tokenStore.serviceApiKeys.set("key-billing", {
      actorId: docId,
      role: "billing",
      clientId: "billing_service",
    });
    tokenStore.serviceApiKeys.set("key-agent", {
      actorId: docId,
      role: "patient",
      clientId: "triage_agent",
    });

    const app = createClinicCareServer({ db, tokenStore });

    // Unauthenticated -> 401
    const unauth = await app.server.fetch(
      new Request("http://clinic.test/v1/views/listClinicRooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
    );
    expect(unauth.status).toBe(401);

    // Valid session cookie (clinic_web) -> 200
    const authedSession = await app.server.fetch(
      new Request("http://clinic.test/v1/views/listClinicRooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: "clinic_session=sess-doc",
        },
        body: "{}",
      }),
    );
    expect(authedSession.status).toBe(200);

    // Valid bearer token (patient_mobile) -> 200
    const authedBearer = await app.server.fetch(
      new Request("http://clinic.test/v1/views/listClinicRooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer tok-pat",
        },
        body: "{}",
      }),
    );
    expect(authedBearer.status).toBe(200);

    // Valid billing_service API key on allowed view -> 200; disallowed view -> 403
    const billingSvcOk = await app.server.fetch(
      new Request("http://clinic.test/v1/views/listInvoices", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": "key-billing",
        },
        body: "{}",
      }),
    );
    expect(billingSvcOk.status).toBe(200);

    const billingSvcBlocked = await app.server.fetch(
      new Request("http://clinic.test/v1/views/listClinicalNotes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": "key-billing",
        },
        body: "{}",
      }),
    );
    expect(billingSvcBlocked.status).toBe(403);

    // Valid agent API key (triage_agent) on allowed view -> 200; disallowed view -> 403
    const agentOk = await app.server.fetch(
      new Request("http://clinic.test/v1/views/listClinicRooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": "key-agent",
        },
        body: "{}",
      }),
    );
    expect(agentOk.status).toBe(200);

    const agentBlocked = await app.server.fetch(
      new Request("http://clinic.test/v1/views/listPatients", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": "key-agent",
        },
        body: "{}",
      }),
    );
    expect(agentBlocked.status).toBe(403);

    await db.close();
  });

  it("ships valid srv.json and auth-matrix snapshot covering all 5 roles and 4 clients", () => {
    const spec = JSON.parse(readFileSync(SPEC_PATH, "utf8")) as {
      format: string;
      auth: { roles: string[]; default_role: string };
      clients: Record<string, unknown>;
      entities: Record<string, unknown>;
    };
    const snap = JSON.parse(readFileSync(SNAP_PATH, "utf8")) as Record<string, unknown>;
    expect(spec.format).toBe("srv/1");
    expect(spec.auth.roles).toEqual(["patient", "nurse", "doctor", "billing", "admin"]);
    expect(spec.auth.default_role).toBe("patient");
    expect(Object.keys(spec.clients).sort()).toEqual([
      "billing_service",
      "clinic_web",
      "patient_mobile",
      "triage_agent",
    ]);
    expect(Object.keys(spec.entities).length).toBe(10); // 9 domain + built-in User
    expect(snap).toBeTruthy();
    expect(Object.keys(snap).length).toBeGreaterThan(0);
  });
});
