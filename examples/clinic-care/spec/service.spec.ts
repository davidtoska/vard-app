import {
  allow,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  port,
  rel,
  view,
} from "@srv/spec";

const PatientStatus = enumType("PatientStatus", ["active", "inactive", "archived"]);
const AppointmentStatus = enumType("AppointmentStatus", [
  "scheduled",
  "checked_in",
  "completed",
  "cancelled",
  "no_show",
]);
const EncounterStatus = enumType("EncounterStatus", ["open", "in_review", "closed"]);
const NoteType = enumType("NoteType", ["soap", "nursing", "progress", "addendum"]);
const PrescriptionStatus = enumType("PrescriptionStatus", ["active", "dispensed", "discontinued"]);
const InvoiceStatus = enumType("InvoiceStatus", ["draft", "issued", "paid", "void"]);
const ClaimStatus = enumType("ClaimStatus", ["submitted", "verified", "approved", "denied"]);

export default defineService({
  service: {
    id: "clinic_care",
    name: "Clinic Care Backend",
    version: "1.0.0",
  },

  auth: {
    roles: ["patient", "nurse", "doctor", "billing", "admin"],
    default_role: "patient",
  },

  clients: {
    clinic_web: {
      label: "Clinic Web App",
      auth: "session",
      actor_kind: "user",
      default_exposed: true,
    },
    patient_mobile: {
      label: "Patient Mobile App",
      auth: "bearer",
      actor_kind: "user",
      default_exposed: true,
    },
    billing_service: {
      label: "Billing Service Worker",
      auth: "api_key",
      actor_kind: "service",
      default_exposed: false,
    },
    triage_agent: {
      label: "AI Triage Agent",
      auth: "api_key",
      actor_kind: "agent",
      default_exposed: false,
    },
  },

  types: [
    PatientStatus,
    AppointmentStatus,
    EncounterStatus,
    NoteType,
    PrescriptionStatus,
    InvoiceStatus,
    ClaimStatus,
  ],

  user_entity: {
    fields: {
      full_name: f.string().length(1, 120),
    },
  },

  entities: [
    entity("Patient", {
      fields: {
        user_id: f.ref("User").onDelete("restrict").unique(),
        primary_doctor_id: f.ref("User").onDelete("set_null").nullable(),
        mrn: f.string().length(3, 32).unique(),
        date_of_birth: f.string().length(8, 32),
        phone: f.string().length(0, 40).nullable(),
        ssn_last4: f.string().length(4, 4).nullable(),
        insurance_provider: f.string().length(0, 120).nullable(),
        insurance_member_id: f.string().length(0, 80).nullable(),
        insurance_verified: f.bool().default(false),
        insurance_verified_at: f.timestamp().nullable(),
        status: f.ref("PatientStatus").default("active"),
      },
      relations: {
        appointments: rel.hasMany("Appointment", "patient_id"),
        encounters: rel.hasMany("Encounter", "patient_id"),
        invoices: rel.hasMany("Invoice", "patient_id"),
      },
      visibility: {
        row: {
          permit: [allow.role("admin", "doctor", "nurse", "billing"), allow.owner("user_id")],
          forbid: [],
        },
        fields: {
          ssn_last4: {
            permit: [allow.role("admin", "doctor"), allow.owner("user_id")],
            forbid: [forbid.role("billing"), forbid.actorKind("agent")],
          },
        },
      },
    }),

    entity("ClinicRoom", {
      fields: {
        code: f.string().length(1, 24).unique(),
        name: f.string().length(1, 80),
        floor: f.int().min(0).max(100),
        specialty_id: f.choice("specialty"),
        active: f.bool().default(true),
      },
      visibility: {
        row: {
          permit: [allow.authenticated(), allow.actorKind("agent", "service")],
          forbid: [],
        },
      },
    }),

    entity("Appointment", {
      fields: {
        patient_id: f.ref("Patient").onDelete("cascade"),
        doctor_id: f.ref("User").onDelete("restrict"),
        room_id: f.ref("ClinicRoom").onDelete("set_null").nullable(),
        appointment_type_id: f.choice("appointment_type"),
        specialty_id: f.choice("specialty"),
        status: f.ref("AppointmentStatus").default("scheduled"),
        start_at: f.timestamp(),
        end_at: f.timestamp(),
        reason: f.string().length(0, 500).nullable(),
      },
      invariants: {
        valid_time_window: e.gt(e.var("row.end_at"), e.var("row.start_at")),
      },
      visibility: {
        row: {
          permit: [
            allow.role("admin", "doctor", "nurse", "billing"),
            allow.actorKind("agent"),
            allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
          ],
          forbid: [],
        },
      },
    }),

    entity("Encounter", {
      fields: {
        patient_id: f.ref("Patient").onDelete("cascade"),
        appointment_id: f.ref("Appointment").onDelete("set_null").nullable(),
        doctor_id: f.ref("User").onDelete("restrict"),
        nurse_id: f.ref("User").onDelete("set_null").nullable(),
        status: f.ref("EncounterStatus").default("open"),
        chief_complaint: f.string().length(1, 500),
        diagnosis: f.string().length(0, 1000).nullable(),
        clinical_notes: f.string().length(0, 4000).nullable(),
        started_at: f.timestamp(),
        closed_at: f.timestamp().nullable(),
      },
      relations: {
        notes: rel.hasMany("ClinicalNote", "encounter_id"),
        prescriptions: rel.hasMany("Prescription", "encounter_id"),
        vitals: rel.hasMany("VitalSign", "encounter_id"),
      },
      visibility: {
        row: {
          permit: [
            allow.role("admin", "doctor", "nurse", "billing"),
            allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
          ],
          forbid: [forbid.actorKind("agent")],
        },
        fields: {
          diagnosis: {
            permit: [
              allow.role("admin", "doctor", "nurse"),
              allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
            ],
            forbid: [forbid.role("billing"), forbid.actorKind("agent")],
          },
          clinical_notes: {
            permit: [allow.role("admin", "doctor", "nurse")],
            forbid: [forbid.role("billing"), forbid.role("patient"), forbid.actorKind("agent")],
          },
        },
      },
    }),

    entity("ClinicalNote", {
      fields: {
        encounter_id: f.ref("Encounter").onDelete("cascade"),
        patient_id: f.ref("Patient").onDelete("cascade"),
        author_id: f.ref("User").onDelete("restrict"),
        note_type: f.ref("NoteType").default("soap"),
        content: f.string().length(1, 8000),
        is_locked: f.bool().default(false),
        locked_at: f.timestamp().nullable(),
        locked_by_id: f.ref("User").onDelete("set_null").nullable(),
      },
      visibility: {
        row: {
          permit: [
            allow.role("admin", "doctor", "nurse"),
            allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
          ],
          forbid: [forbid.role("billing"), forbid.actorKind("agent")],
        },
        fields: {
          content: {
            permit: [
              allow.role("admin", "doctor", "nurse"),
              allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
            ],
            forbid: [forbid.role("billing"), forbid.actorKind("agent")],
          },
        },
      },
    }),

    entity("VitalSign", {
      fields: {
        encounter_id: f.ref("Encounter").onDelete("cascade"),
        patient_id: f.ref("Patient").onDelete("cascade"),
        recorded_by_id: f.ref("User").onDelete("restrict"),
        heart_rate_bpm: f.int().min(20).max(300).nullable(),
        systolic_mmhg: f.int().min(40).max(300).nullable(),
        diastolic_mmhg: f.int().min(20).max(200).nullable(),
        temperature_c: f.float().min(25).max(46).nullable(),
        spo2_pct: f.int().min(50).max(100).nullable(),
        recorded_at: f.timestamp(),
      },
      visibility: {
        row: {
          permit: [
            allow.role("admin", "doctor", "nurse"),
            allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
          ],
          forbid: [forbid.role("billing"), forbid.actorKind("agent")],
        },
      },
    }),

    entity("Prescription", {
      fields: {
        encounter_id: f.ref("Encounter").onDelete("cascade"),
        patient_id: f.ref("Patient").onDelete("cascade"),
        prescribed_by_id: f.ref("User").onDelete("restrict"),
        medication_name: f.string().length(1, 160),
        dosage: f.string().length(1, 80),
        frequency: f.string().length(1, 80),
        quantity: f.int().min(1).max(1000),
        refills_remaining: f.int().min(0).max(24).default(0),
        status: f.ref("PrescriptionStatus").default("active"),
        instructions: f.string().length(0, 500).nullable(),
      },
      invariants: {
        positive_quantity: e.gt(e.var("row.quantity"), e.lit(0)),
      },
      visibility: {
        row: {
          permit: [
            allow.role("admin", "doctor", "nurse"),
            allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
          ],
          forbid: [forbid.role("billing"), forbid.actorKind("agent")],
        },
      },
    }),

    entity("Invoice", {
      fields: {
        patient_id: f.ref("Patient").onDelete("restrict"),
        encounter_id: f.ref("Encounter").onDelete("set_null").nullable(),
        invoice_number: f.string().length(3, 40).unique(),
        status: f.ref("InvoiceStatus").default("issued"),
        amount_cents: f.int().min(0),
        insurance_covered_cents: f.int().min(0).default(0),
        due_at: f.timestamp().nullable(),
        paid_at: f.timestamp().nullable(),
      },
      relations: {
        claims: rel.hasMany("InsuranceClaim", "invoice_id"),
      },
      invariants: {
        non_negative_amount: e.gte(e.var("row.amount_cents"), e.lit(0)),
        coverage_within_amount: e.lte(
          e.var("row.insurance_covered_cents"),
          e.var("row.amount_cents"),
        ),
      },
      visibility: {
        row: {
          permit: [
            allow.role("admin", "billing"),
            allow.actorKind("service"),
            allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
          ],
          forbid: [forbid.actorKind("agent")],
        },
      },
    }),

    entity("InsuranceClaim", {
      fields: {
        invoice_id: f.ref("Invoice").onDelete("cascade"),
        patient_id: f.ref("Patient").onDelete("restrict"),
        payer_name: f.string().length(1, 120),
        member_id: f.string().length(1, 80),
        claimed_cents: f.int().min(0),
        approved_cents: f.int().min(0).nullable(),
        status: f.ref("ClaimStatus").default("submitted"),
        external_ref: f.string().length(0, 120).nullable(),
        checked_at: f.timestamp().nullable(),
      },
      visibility: {
        row: {
          permit: [
            allow.role("admin", "billing"),
            allow.actorKind("service"),
            allow.where(e.exists("patient", "p", e.eq(e.var("p.user_id"), e.var("actor.id")))),
          ],
          forbid: [forbid.actorKind("agent")],
        },
      },
    }),
  ],

  ports: [
    port("InsuranceVerifyPort", {
      methods: {
        verifyEligibility: {
          input: {
            member_id: f.string(),
            payer_name: f.string(),
            service_date: f.string(),
          },
          output: {
            eligible: f.bool(),
            copay_cents: f.int(),
            reference_code: f.string(),
            reason: f.string().nullable(),
          },
        },
      },
    }),
  ],

  events: [
    event("PatientRegistered", {
      payload: {
        patient_id: f.uuid(),
        user_id: f.uuid(),
        mrn: f.string(),
      },
    }),
    event("AppointmentScheduled", {
      payload: {
        appointment_id: f.uuid(),
        patient_id: f.uuid(),
        doctor_id: f.uuid(),
        start_at: f.timestamp(),
        end_at: f.timestamp(),
      },
    }),
    event("EncounterOpened", {
      payload: {
        encounter_id: f.uuid(),
        patient_id: f.uuid(),
        doctor_id: f.uuid(),
      },
    }),
    event("ClinicalNoteLocked", {
      payload: {
        note_id: f.uuid(),
        encounter_id: f.uuid(),
        locked_by_id: f.uuid(),
      },
    }),
    event("InsuranceClaimVerified", {
      payload: {
        claim_id: f.uuid(),
        invoice_id: f.uuid(),
        status: f.ref("ClaimStatus"),
        external_ref: f.string().nullable(),
      },
    }),
    event("InvoicePaid", {
      payload: {
        invoice_id: f.uuid(),
        amount_cents: f.int(),
        paid_at: f.timestamp(),
      },
    }),
  ],

  views: [
    view("listClinicRooms", {
      from: "ClinicRoom",
      clients: ["clinic_web", "patient_mobile", "triage_agent"],
      access: {
        permit: [allow.authenticated(), allow.actorKind("agent")],
        forbid: [],
      },
      fields: ["id", "code", "name", "floor", "specialty_id", "active", "created_at"],
      params: {
        specialty_id: f.uuid().optional(),
      },
      where: [{ field: "specialty_id", op: "eq", param: "specialty_id", optional: true }],
      include: {
        specialty: { fields: ["key", "label"] },
      },
      sort_by: ["code", "floor", "created_at"],
    }),

    view("listPatients", {
      from: "Patient",
      clients: ["clinic_web", "patient_mobile", "billing_service"],
      access: {
        permit: [allow.authenticated(), allow.actorKind("service")],
        forbid: [forbid.actorKind("agent")],
      },
      fields: [
        "id",
        "user_id",
        "primary_doctor_id",
        "mrn",
        "date_of_birth",
        "phone",
        "ssn_last4",
        "insurance_provider",
        "insurance_member_id",
        "insurance_verified",
        "insurance_verified_at",
        "status",
        "version",
        "created_at",
      ],
      params: {
        mrn_contains: f.string().optional(),
        status: f.ref("PatientStatus").optional(),
      },
      where: [
        { field: "mrn", op: "contains", param: "mrn_contains", optional: true },
        { field: "status", op: "eq", param: "status", optional: true },
      ],
      include: {
        user: { fields: ["id", "full_name", "email"] },
        primary_doctor: { fields: ["id", "full_name"] },
      },
      sort_by: ["mrn", "created_at"],
    }),

    view("getPatient", {
      from: "Patient",
      clients: ["clinic_web", "patient_mobile"],
      access: {
        permit: [allow.authenticated()],
        forbid: [forbid.actorKind("agent")],
      },
      fields: [
        "id",
        "user_id",
        "primary_doctor_id",
        "mrn",
        "date_of_birth",
        "phone",
        "ssn_last4",
        "insurance_provider",
        "insurance_member_id",
        "insurance_verified",
        "insurance_verified_at",
        "status",
        "version",
        "created_at",
      ],
      params: {
        id: f.uuid(),
      },
      where: [{ field: "id", op: "eq", param: "id" }],
      include: {
        user: { fields: ["id", "full_name", "email"] },
        appointments: {
          fields: ["id", "doctor_id", "room_id", "status", "start_at", "end_at", "reason"],
          limit: 20,
          sort_by: [{ field: "start_at", dir: "asc" }],
        },
        encounters: {
          fields: [
            "id",
            "doctor_id",
            "status",
            "chief_complaint",
            "diagnosis",
            "clinical_notes",
            "started_at",
          ],
          limit: 20,
          sort_by: [{ field: "started_at", dir: "desc" }],
        },
        invoices: {
          fields: [
            "id",
            "invoice_number",
            "status",
            "amount_cents",
            "insurance_covered_cents",
            "due_at",
            "paid_at",
          ],
          limit: 20,
          sort_by: [{ field: "created_at", dir: "desc" }],
        },
      },
    }),

    view("listAppointments", {
      from: "Appointment",
      clients: ["clinic_web", "patient_mobile", "triage_agent"],
      access: {
        permit: [allow.authenticated(), allow.actorKind("agent")],
        forbid: [],
      },
      fields: [
        "id",
        "patient_id",
        "doctor_id",
        "room_id",
        "appointment_type_id",
        "specialty_id",
        "status",
        "start_at",
        "end_at",
        "reason",
        "created_at",
      ],
      params: {
        patient_id: f.uuid().optional(),
        doctor_id: f.uuid().optional(),
        status: f.ref("AppointmentStatus").optional(),
      },
      where: [
        { field: "patient_id", op: "eq", param: "patient_id", optional: true },
        { field: "doctor_id", op: "eq", param: "doctor_id", optional: true },
        { field: "status", op: "eq", param: "status", optional: true },
      ],
      include: {
        patient: { fields: ["id", "mrn", "ssn_last4"] },
        doctor: { fields: ["id", "full_name"] },
        room: { fields: ["id", "code", "name"] },
        appointment_type: { fields: ["key", "label"] },
        specialty: { fields: ["key", "label"] },
      },
      sort_by: ["start_at", "created_at"],
    }),

    view("getEncounter", {
      from: "Encounter",
      clients: ["clinic_web", "patient_mobile"],
      access: {
        permit: [allow.authenticated()],
        forbid: [forbid.actorKind("agent")],
      },
      fields: [
        "id",
        "patient_id",
        "appointment_id",
        "doctor_id",
        "nurse_id",
        "status",
        "chief_complaint",
        "diagnosis",
        "clinical_notes",
        "started_at",
        "closed_at",
        "version",
      ],
      params: {
        id: f.uuid(),
      },
      where: [{ field: "id", op: "eq", param: "id" }],
      include: {
        patient: { fields: ["id", "mrn", "ssn_last4", "insurance_provider"] },
        doctor: { fields: ["id", "full_name"] },
        nurse: { fields: ["id", "full_name"] },
        notes: {
          fields: [
            "id",
            "author_id",
            "note_type",
            "content",
            "is_locked",
            "locked_at",
            "version",
            "created_at",
          ],
          limit: 50,
          sort_by: [{ field: "created_at", dir: "asc" }],
        },
        prescriptions: {
          fields: [
            "id",
            "medication_name",
            "dosage",
            "frequency",
            "quantity",
            "refills_remaining",
            "status",
            "instructions",
          ],
          limit: 50,
          sort_by: [{ field: "created_at", dir: "asc" }],
        },
        vitals: {
          fields: [
            "id",
            "heart_rate_bpm",
            "systolic_mmhg",
            "diastolic_mmhg",
            "temperature_c",
            "spo2_pct",
            "recorded_at",
          ],
          limit: 50,
          sort_by: [{ field: "recorded_at", dir: "desc" }],
        },
      },
    }),

    view("listClinicalNotes", {
      from: "ClinicalNote",
      clients: ["clinic_web", "patient_mobile"],
      access: {
        permit: [allow.role("admin", "doctor", "nurse", "patient")],
        forbid: [forbid.role("billing"), forbid.actorKind("agent")],
      },
      fields: [
        "id",
        "encounter_id",
        "patient_id",
        "author_id",
        "note_type",
        "content",
        "is_locked",
        "locked_at",
        "locked_by_id",
        "version",
        "created_at",
      ],
      params: {
        encounter_id: f.uuid().optional(),
      },
      where: [{ field: "encounter_id", op: "eq", param: "encounter_id", optional: true }],
      include: {
        author: { fields: ["id", "full_name"] },
      },
      sort_by: ["created_at"],
    }),

    view("listInvoices", {
      from: "Invoice",
      clients: ["clinic_web", "patient_mobile", "billing_service"],
      access: {
        permit: [allow.authenticated(), allow.actorKind("service")],
        forbid: [forbid.actorKind("agent")],
      },
      fields: [
        "id",
        "patient_id",
        "encounter_id",
        "invoice_number",
        "status",
        "amount_cents",
        "insurance_covered_cents",
        "due_at",
        "paid_at",
        "version",
        "created_at",
      ],
      params: {
        patient_id: f.uuid().optional(),
        status: f.ref("InvoiceStatus").optional(),
      },
      where: [
        { field: "patient_id", op: "eq", param: "patient_id", optional: true },
        { field: "status", op: "eq", param: "status", optional: true },
      ],
      include: {
        patient: { fields: ["id", "mrn", "insurance_provider", "ssn_last4"] },
        claims: {
          fields: [
            "id",
            "payer_name",
            "member_id",
            "claimed_cents",
            "approved_cents",
            "status",
            "external_ref",
            "checked_at",
          ],
          limit: 20,
          sort_by: [{ field: "created_at", dir: "desc" }],
        },
      },
      sort_by: ["created_at", "due_at", "amount_cents"],
    }),
  ],

  commands: [
    command("registerPatient", {
      clients: ["clinic_web"],
      idempotency: "required",
      access: {
        permit: [allow.role("admin", "doctor", "nurse")],
        forbid: [forbid.role("billing"), forbid.role("patient"), forbid.actorKind("agent")],
      },
      input: {
        user_id: f.uuid(),
        primary_doctor_id: f.uuid().optional().nullable(),
        mrn: f.string().length(3, 32),
        date_of_birth: f.string().length(8, 32),
        phone: f.string().length(0, 40).optional().nullable(),
        ssn_last4: f.string().length(4, 4).optional().nullable(),
        insurance_provider: f.string().length(0, 120).optional().nullable(),
        insurance_member_id: f.string().length(0, 80).optional().nullable(),
      },
      output: {
        patient_id: f.uuid(),
        mrn: f.string(),
      },
      errors: {
        DuplicateMrn: 409,
        UserNotFound: 404,
        PatientAlreadyExists: 409,
      },
      reads: ["User", "Patient"],
      writes: ["Patient"],
      emits: ["PatientRegistered"],
    }),

    command("updatePatientInsurance", {
      clients: ["clinic_web", "patient_mobile"],
      target: {
        name: "patient",
        entity: "Patient",
        by: "patient_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "PatientNotFound",
        conflict_error: "VersionConflict",
        on_not_found: "forbid",
      },
      access: {
        permit: [
          allow.role("admin", "billing", "nurse"),
          allow.where(e.eq(e.var("target.user_id"), e.var("actor.id"))),
        ],
        forbid: [forbid.actorKind("agent")],
      },
      input: {
        patient_id: f.uuid(),
        expected_version: f.int().min(1),
        insurance_provider: f.string().length(0, 120).nullable(),
        insurance_member_id: f.string().length(0, 80).nullable(),
      },
      output: {
        patient_id: f.uuid(),
        version: f.int(),
      },
      errors: {
        PatientNotFound: 404,
        VersionConflict: 409,
      },
      writes: ["Patient"],
    }),

    command("scheduleAppointment", {
      clients: ["clinic_web", "patient_mobile", "triage_agent"],
      idempotency: "optional",
      target: {
        name: "patient",
        entity: "Patient",
        by: "patient_id",
        on_not_found: "forbid",
        not_found_error: "PatientNotFound",
      },
      access: {
        permit: [
          allow.role("admin", "doctor", "nurse"),
          allow.actorKind("agent"),
          // A patient books in their own record only.
          allow.all(allow.role("patient"), allow.where(e.eq("target.user_id", "actor.id"))),
        ],
        forbid: [forbid.role("billing")],
      },
      input: {
        patient_id: f.uuid(),
        doctor_id: f.uuid(),
        room_id: f.uuid().optional().nullable(),
        appointment_type_id: f.choice("appointment_type"),
        specialty_id: f.choice("specialty"),
        start_at: f.timestamp(),
        end_at: f.timestamp(),
        reason: f.string().length(0, 500).optional().nullable(),
      },
      output: {
        appointment_id: f.uuid(),
        status: f.ref("AppointmentStatus"),
      },
      errors: {
        PatientNotFound: 404,
        DoctorNotFound: 404,
        RoomNotFound: 404,
        DoctorConflict: 409,
        RoomConflict: 409,
        InvalidTimeWindow: 422,
      },
      reads: ["Patient", "User", "ClinicRoom", "Appointment"],
      writes: ["Appointment"],
      emits: ["AppointmentScheduled"],
    }),

    command("openEncounter", {
      clients: ["clinic_web"],
      idempotency: "required",
      access: {
        permit: [allow.role("admin", "doctor", "nurse")],
        forbid: [forbid.role("billing"), forbid.role("patient"), forbid.actorKind("agent")],
      },
      input: {
        patient_id: f.uuid(),
        appointment_id: f.uuid().optional().nullable(),
        doctor_id: f.uuid(),
        nurse_id: f.uuid().optional().nullable(),
        chief_complaint: f.string().length(1, 500),
        diagnosis: f.string().length(0, 1000).optional().nullable(),
        clinical_notes: f.string().length(0, 4000).optional().nullable(),
      },
      output: {
        encounter_id: f.uuid(),
        status: f.ref("EncounterStatus"),
      },
      errors: {
        PatientNotFound: 404,
        AppointmentNotFound: 404,
        DoctorNotFound: 404,
      },
      reads: ["Patient", "Appointment", "User"],
      writes: ["Encounter"],
      emits: ["EncounterOpened"],
    }),

    command("addClinicalNote", {
      clients: ["clinic_web"],
      idempotency: "optional",
      access: {
        permit: [allow.role("admin", "doctor", "nurse")],
        forbid: [forbid.role("billing"), forbid.role("patient"), forbid.actorKind("agent")],
      },
      input: {
        encounter_id: f.uuid(),
        note_type: f.ref("NoteType").default("soap"),
        content: f.string().length(1, 8000),
      },
      output: {
        note_id: f.uuid(),
        is_locked: f.bool(),
      },
      errors: {
        EncounterNotFound: 404,
        EncounterClosed: 409,
      },
      reads: ["Encounter"],
      writes: ["ClinicalNote"],
    }),

    command("updateClinicalNote", {
      clients: ["clinic_web"],
      target: {
        name: "note",
        entity: "ClinicalNote",
        by: "note_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "ClinicalNoteNotFound",
        conflict_error: "VersionConflict",
        on_not_found: "forbid",
      },
      access: {
        permit: [allow.role("admin", "doctor", "nurse")],
        forbid: [
          forbid.where(e.eq(e.var("target.is_locked"), e.lit(true))),
          forbid.role("billing"),
          forbid.role("patient"),
          forbid.actorKind("agent"),
        ],
      },
      input: {
        note_id: f.uuid(),
        expected_version: f.int().min(1),
        content: f.string().length(1, 8000),
      },
      output: {
        note_id: f.uuid(),
        version: f.int(),
      },
      errors: {
        ClinicalNoteNotFound: 404,
        VersionConflict: 409,
      },
      writes: ["ClinicalNote"],
    }),

    command("lockClinicalNote", {
      clients: ["clinic_web"],
      target: {
        name: "note",
        entity: "ClinicalNote",
        by: "note_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "ClinicalNoteNotFound",
        conflict_error: "VersionConflict",
        on_not_found: "forbid",
      },
      access: {
        permit: [allow.role("admin", "doctor")],
        forbid: [
          forbid.where(e.eq(e.var("target.is_locked"), e.lit(true))),
          forbid.role("billing"),
          forbid.role("patient"),
          forbid.role("nurse"),
          forbid.actorKind("agent"),
        ],
      },
      input: {
        note_id: f.uuid(),
        expected_version: f.int().min(1),
      },
      output: {
        note_id: f.uuid(),
        is_locked: f.bool(),
        version: f.int(),
      },
      errors: {
        ClinicalNoteNotFound: 404,
        VersionConflict: 409,
      },
      writes: ["ClinicalNote"],
      emits: ["ClinicalNoteLocked"],
    }),

    command("prescribeMedication", {
      clients: ["clinic_web"],
      idempotency: "required",
      access: {
        permit: [allow.role("admin", "doctor")],
        forbid: [
          forbid.role("billing"),
          forbid.role("patient"),
          forbid.role("nurse"),
          forbid.actorKind("agent"),
        ],
      },
      input: {
        encounter_id: f.uuid(),
        medication_name: f.string().length(1, 160),
        dosage: f.string().length(1, 80),
        frequency: f.string().length(1, 80),
        quantity: f.int().min(1).max(1000),
        refills_remaining: f.int().min(0).max(24).default(0),
        instructions: f.string().length(0, 500).optional().nullable(),
      },
      output: {
        prescription_id: f.uuid(),
        status: f.ref("PrescriptionStatus"),
      },
      errors: {
        EncounterNotFound: 404,
        EncounterClosed: 409,
      },
      reads: ["Encounter"],
      writes: ["Prescription"],
    }),

    command("issueInvoice", {
      clients: ["clinic_web", "billing_service"],
      idempotency: "required",
      access: {
        permit: [allow.role("admin", "billing"), allow.actorKind("service")],
        forbid: [forbid.role("patient"), forbid.actorKind("agent")],
      },
      input: {
        patient_id: f.uuid(),
        encounter_id: f.uuid().optional().nullable(),
        invoice_number: f.string().length(3, 40),
        amount_cents: f.int().min(0),
        insurance_covered_cents: f.int().min(0).default(0),
        due_at: f.timestamp().optional().nullable(),
      },
      output: {
        invoice_id: f.uuid(),
        status: f.ref("InvoiceStatus"),
      },
      errors: {
        PatientNotFound: 404,
        EncounterNotFound: 404,
        DuplicateInvoiceNumber: 409,
        InvalidAmount: 422,
      },
      reads: ["Patient", "Encounter"],
      writes: ["Invoice"],
    }),

    command("verifyInsuranceClaim", {
      clients: ["clinic_web", "billing_service"],
      idempotency: "required",
      cache_domain_errors: true,
      access: {
        permit: [allow.role("admin", "billing"), allow.actorKind("service")],
        forbid: [forbid.role("patient"), forbid.actorKind("agent")],
      },
      input: {
        invoice_id: f.uuid(),
        payer_name: f.string().length(1, 120),
        member_id: f.string().length(1, 80),
        claimed_cents: f.int().min(0),
        service_date: f.string().length(8, 32),
      },
      output: {
        claim_id: f.uuid(),
        status: f.ref("ClaimStatus"),
        approved_cents: f.int().nullable(),
        external_ref: f.string().nullable(),
      },
      errors: {
        InvoiceNotFound: 404,
        InsuranceIneligible: 409,
        InvalidClaimAmount: 422,
      },
      reads: ["Invoice"],
      writes: ["InsuranceClaim", "Invoice"],
      emits: ["InsuranceClaimVerified"],
      uses_ports: ["InsuranceVerifyPort"],
    }),

    command("payInvoice", {
      clients: ["clinic_web", "billing_service"],
      idempotency: "required",
      target: {
        name: "invoice",
        entity: "Invoice",
        by: "invoice_id",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        not_found_error: "InvoiceNotFound",
        conflict_error: "VersionConflict",
        on_not_found: "forbid",
      },
      access: {
        permit: [allow.role("admin", "billing"), allow.actorKind("service")],
        forbid: [forbid.role("patient"), forbid.actorKind("agent")],
      },
      input: {
        invoice_id: f.uuid(),
        expected_version: f.int().min(1),
      },
      output: {
        invoice_id: f.uuid(),
        status: f.ref("InvoiceStatus"),
        paid_at: f.timestamp(),
        version: f.int(),
      },
      errors: {
        InvoiceNotFound: 404,
        VersionConflict: 409,
        InvoiceAlreadyPaid: 409,
        InvoiceNotPayable: 409,
      },
      writes: ["Invoice"],
      emits: ["InvoicePaid"],
    }),
  ],
});
