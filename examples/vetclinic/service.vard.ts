// VetClinic: en kjede av dyreklinikker. Bygget i steg for å teste arbeidsflyten i vard-gen.
// Steg 4: journal, resepter, lager og faktura, og endringer i det som var der.
import {
  allow,
  choiceSet,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  hasMany,
  port,
  view,
  write,
} from "vard-spec";

const Species = enumType("Species", ["dog", "cat", "rabbit", "bird", "horse", "reptile"]);
const AppointmentStatus = enumType("AppointmentStatus", [
  "requested",
  "confirmed",
  "checked_in",
  "completed",
  "cancelled",
  "no_show",
]);
const StaffRole = enumType("StaffRole", ["vet", "nurse", "receptionist"]);
const InvoiceStatus = enumType("InvoiceStatus", ["draft", "issued", "paid", "void"]);
const PaymentMethod = enumType("PaymentMethod", ["card", "vipps", "invoice", "insurance"]);
const MovementKind = enumType("MovementKind", ["received", "dispensed", "adjusted", "expired"]);

const serviceType = choiceSet("service_type", {
  description: "Hva en time gjelder: vaksine, kontroll, operasjon.",
  clients: ["web", "portal", "mobile", "booking", "assistant"],
  managed_by_roles: ["manager", "admin"],
});

const User = entity("User", {
  description: "Ansatte og dyreeiere.",
  track_creator: false,
  fields: {
    name: f.string().length(1, 120),
    email: f.email().unique(),
    phone: f.string().nullable().pattern("[+]?[0-9 ]{8,16}"),
    is_active: f.bool().default(true),
  },
  visibility: {
    row: allow.authenticated(),
    open: ["name", "is_active"],
    fields: {
      email: allow.any(allow.self(), allow.role("receptionist", "manager", "admin")),
      phone: allow.any(allow.self(), allow.role("receptionist", "vet", "manager", "admin")),
    },
  },
});

const Clinic = entity("Clinic", {
  description: "En klinikk i kjeden.",
  fields: {
    code: f.string().unique().pattern("[A-Z]{3}"),
    name: f.string().length(2, 80),
    city: f.string().length(2, 80),
    opens_at: f.int().min(0).max(23).default(8),
    closes_at: f.int().min(1).max(24).default(16),
  },
  relations: {
    staff: hasMany("ClinicStaff", "clinic_id"),
    appointments: hasMany("Appointment", "clinic_id"),
  },
  invariants: {
    opens_before_closing: e.lt("row.opens_at", "row.closes_at"),
  },
  visibility: {
    row: allow.public(),
    open: ["code", "name", "city", "opens_at", "closes_at"],
  },
});

const ClinicStaff = entity("ClinicStaff", {
  description: "Hvem som jobber hvor, og som hva.",
  fields: {
    clinic_id: f.ref(Clinic).onDelete("cascade"),
    user_id: f.ref(User).onDelete("cascade"),
    staff_role: f.enum(StaffRole),
  },
  indexes: [{ fields: ["clinic_id", "user_id"], unique: true }],
  visibility: {
    row: allow.any(
      allow.role("manager", "admin"),
      allow.owner("user_id"),
      allow.where(e.exists("row.clinic.staff", "s", (s) => e.eq(s.user_id, "actor.id"))),
    ),
    open: ["clinic_id", "user_id", "staff_role"],
  },
});

const Patient = entity("Patient", {
  description: "Et dyr, med eier.",
  fields: {
    owner_id: f.ref(User).onDelete("restrict"),
    name: f.string().length(1, 60),
    species: f.enum(Species),
    breed: f.string().maxLength(80),
    born_on: f.date().nullable(),
    weight_kg: f.decimal(2).nullable().min("0.01").max("2000.00"),
    chip_number: f.string().nullable().unique().pattern("[0-9]{15}"),
    allergies: f.string().nullable().maxLength(500),
    deceased: f.bool().default(false),
  },
  relations: {
    appointments: hasMany("Appointment", "patient_id"),
    treatments: hasMany("Treatment", "patient_id"),
  },
  visibility: {
    row: allow.any(
      allow.owner("owner_id"),
      allow.role("vet", "nurse", "receptionist", "manager", "admin"),
    ),
    open: ["version", "owner_id", "name", "species", "breed", "born_on", "deceased"],
    fields: {
      weight_kg: allow.any(allow.owner("owner_id"), allow.role("vet", "nurse")),
      chip_number: allow.any(allow.owner("owner_id"), allow.role("vet", "nurse", "receptionist")),
      allergies: allow.any(allow.owner("owner_id"), allow.role("vet", "nurse", "receptionist")),
    },
  },
});

const Appointment = entity("Appointment", {
  description: "En time hos en klinikk.",
  fields: {
    clinic_id: f.ref(Clinic).onDelete("restrict"),
    patient_id: f.ref(Patient).onDelete("cascade"),
    vet_id: f.ref(User).nullable().onDelete("set_null"),
    starts_at: f.timestamp(),
    duration_minutes: f.int().min(10).max(240).default(30),
    status: f.enum(AppointmentStatus).default("requested"),
    complaint: f.string().length(3, 500),
    service_id: f.choice(serviceType),
    internal_note: f.string().nullable().maxLength(2000),
    cancelled_reason: f.string().nullable().maxLength(500),
  },
  indexes: [{ fields: ["clinic_id", "starts_at"] }, { fields: ["vet_id", "starts_at"] }],
  invariants: {
    cancelled_has_reason: e.or(e.neq("row.status", "cancelled"), e.notNull("row.cancelled_reason")),
    confirmed_has_vet: e.or(
      e.in("row.status", ["requested", "cancelled"]),
      e.notNull("row.vet_id"),
    ),
  },
  visibility: {
    row: allow.any(
      allow.role("manager", "admin"),
      allow.where(e.exists("row.patient", "p", (p) => e.eq(p.owner_id, "actor.id"))),
      allow.where(e.exists("row.clinic.staff", "s", (s) => e.eq(s.user_id, "actor.id"))),
    ),
    open: [
      "version",
      "clinic_id",
      "patient_id",
      "vet_id",
      "starts_at",
      "duration_minutes",
      "status",
      "complaint",
      "service_id",
      "cancelled_reason",
    ],
    fields: {
      internal_note: allow.role("vet", "nurse", "receptionist", "manager"),
    },
  },
});

const Slot = entity("Slot", {
  description: "En ledig tid som en klinikk har lagt ut. Alle kan se dem.",
  fields: {
    clinic_id: f.ref(Clinic).onDelete("cascade"),
    vet_id: f.ref(User).onDelete("cascade"),
    starts_at: f.timestamp(),
    duration_minutes: f.int().min(10).max(240).default(30),
    taken: f.bool().default(false),
  },
  indexes: [{ fields: ["vet_id", "starts_at"], unique: true }],
  visibility: {
    row: allow.public(),
    open: ["version", "clinic_id", "starts_at", "duration_minutes", "taken"],
    fields: { vet_id: allow.authenticated() },
  },
});

const InventoryItem = entity("InventoryItem", {
  description: "En vare eller et legemiddel på lager i en klinikk.",
  fields: {
    clinic_id: f.ref(Clinic).onDelete("restrict"),
    sku: f.string().pattern("[A-Z0-9]{3,12}"),
    name: f.string().length(2, 120),
    unit_price: f.decimal(2).min("0.00"),
    stock: f.int().min(0).default(0),
    reorder_level: f.int().min(0).default(0),
    controlled: f.bool().default(false).describe("Krever veterinær for utlevering."),
  },
  relations: { movements: hasMany("StockMovement", "item_id") },
  indexes: [{ fields: ["clinic_id", "sku"], unique: true }],
  visibility: {
    row: {
      permit: allow.where(e.exists("row.clinic.staff", "s", (s) => e.eq(s.user_id, "actor.id"))),
      forbid: forbid.role("customer"),
    },
    open: ["version", "clinic_id", "sku", "name", "stock", "reorder_level", "controlled"],
    fields: { unit_price: allow.role("receptionist", "manager", "admin") },
  },
});

const StockMovement = entity("StockMovement", {
  description: "Hver endring i lageret, og hvem som gjorde den.",
  fields: {
    item_id: f.ref(InventoryItem).onDelete("cascade"),
    kind: f.enum(MovementKind),
    quantity: f.int(),
    note: f.string().nullable().maxLength(300),
  },
  invariants: { not_zero: e.neq("row.quantity", 0) },
  visibility: {
    row: allow.where(e.exists("row.item.clinic.staff", "s", (s) => e.eq(s.user_id, "actor.id"))),
    open: ["item_id", "kind", "quantity", "note", "created_at", "created_by_id"],
  },
});

const Treatment = entity("Treatment", {
  description: "En journalføring fra en time.",
  fields: {
    appointment_id: f.ref(Appointment).onDelete("restrict"),
    patient_id: f.ref(Patient).onDelete("restrict"),
    vet_id: f.ref(User).onDelete("restrict"),
    diagnosis: f.string().length(2, 300),
    notes: f.string().nullable().maxLength(5000),
    attachment: f
      .file({ accept: ["application/pdf", "image/png", "image/jpeg"], max_bytes: 5_000_000 })
      .nullable(),
    follow_up_on: f.date().nullable(),
  },
  relations: { prescriptions: hasMany("Prescription", "treatment_id") },
  visibility: {
    row: {
      permit: [
        allow.where(e.exists("row.patient", "p", (p) => e.eq(p.owner_id, "actor.id"))),
        allow.role("vet", "nurse"),
      ],
      forbid: forbid.actorKind("agent", "service"),
    },
    open: [
      "version",
      "appointment_id",
      "patient_id",
      "vet_id",
      "diagnosis",
      "follow_up_on",
      "created_at",
    ],
    fields: {
      notes: allow.role("vet", "nurse"),
      attachment: allow.any(allow.role("vet", "nurse"), allow.owner("vet_id")),
    },
  },
});

const Prescription = entity("Prescription", {
  description: "Et legemiddel som er skrevet ut etter en behandling.",
  fields: {
    treatment_id: f.ref(Treatment).onDelete("cascade"),
    item_id: f.ref(InventoryItem).onDelete("restrict"),
    dosage: f.string().length(2, 200),
    quantity: f.int().min(1).max(1000),
    dispensed_at: f.timestamp().nullable(),
    dispensed_by_id: f.ref(User).nullable().onDelete("set_null"),
  },
  invariants: {
    dispensed_by_someone: e.or(
      e.and(e.isNull("row.dispensed_at"), e.isNull("row.dispensed_by_id")),
      e.and(e.notNull("row.dispensed_at"), e.notNull("row.dispensed_by_id")),
    ),
  },
  visibility: {
    row: allow.any(
      allow.role("vet", "nurse"),
      allow.where(e.exists("row.treatment.patient", "p", (p) => e.eq(p.owner_id, "actor.id"))),
    ),
    open: [
      "version",
      "treatment_id",
      "item_id",
      "dosage",
      "quantity",
      "dispensed_at",
      "created_at",
    ],
    fields: { dispensed_by_id: allow.role("vet", "nurse", "manager") },
  },
});

const Invoice = entity("Invoice", {
  description: "En faktura til en eier.",
  fields: {
    number: f.string().unique().pattern("F-[0-9]{6}"),
    clinic_id: f.ref(Clinic).onDelete("restrict"),
    customer_id: f.ref(User).onDelete("restrict"),
    appointment_id: f.ref(Appointment).nullable().unique().onDelete("set_null"),
    status: f.enum(InvoiceStatus).default("draft"),
    total: f.decimal(2).default("0.00").min("0.00"),
    paid: f.decimal(2).default("0.00").min("0.00"),
    due_on: f.date().nullable(),
  },
  relations: {
    lines: hasMany("InvoiceLine", "invoice_id"),
    payments: hasMany("Payment", "invoice_id"),
  },
  invariants: {
    not_overpaid: e.lte("row.paid", "row.total"),
    paid_in_full: e.or(e.neq("row.status", "paid"), e.eq("row.paid", "row.total")),
    issued_has_due_date: e.or(e.eq("row.status", "draft"), e.notNull("row.due_on")),
  },
  visibility: {
    row: {
      permit: [
        allow.all(allow.owner("customer_id"), allow.where(e.neq("row.status", "draft"))),
        allow.all(
          allow.role("receptionist", "manager"),
          allow.where(e.exists("row.clinic.staff", "s", (s) => e.eq(s.user_id, "actor.id"))),
        ),
        allow.role("admin"),
      ],
      forbid: forbid.actorKind("agent"),
    },
    open: [
      "version",
      "number",
      "clinic_id",
      "customer_id",
      "appointment_id",
      "status",
      "total",
      "paid",
      "due_on",
      "created_at",
    ],
  },
});

// The format has no "visible when its invoice is": the rule of Invoice is written again here.
const throughInvoice = allow.where(
  e.exists("row.invoice", "i", (i) =>
    e.or(
      e.and(e.eq(i.customer_id, "actor.id"), e.neq(i.status, "draft")),
      e.and(
        e.in("actor.role", ["receptionist", "manager"]),
        e.exists("i.clinic.staff", "s", (s) => e.eq(s.user_id, "actor.id")),
      ),
      e.eq("actor.role", "admin"),
    ),
  ),
);

const InvoiceLine = entity("InvoiceLine", {
  fields: {
    invoice_id: f.ref(Invoice).onDelete("cascade"),
    description: f.string().length(1, 200),
    service_id: f.choice(serviceType).nullable(),
    item_id: f.ref(InventoryItem).nullable().onDelete("set_null"),
    quantity: f.int().min(1).default(1),
    unit_price: f.decimal(2).min("0.00"),
    line_total: f.decimal(2).min("0.00"),
  },
  visibility: {
    row: { permit: throughInvoice, forbid: forbid.actorKind("agent") },
    open: [
      "invoice_id",
      "description",
      "service_id",
      "item_id",
      "quantity",
      "unit_price",
      "line_total",
    ],
  },
});

const Payment = entity("Payment", {
  fields: {
    invoice_id: f.ref(Invoice).onDelete("restrict"),
    method: f.enum(PaymentMethod),
    amount: f.decimal(2).min("0.01"),
    reference: f.string().nullable().maxLength(100),
  },
  visibility: {
    row: { permit: throughInvoice, forbid: forbid.actorKind("agent") },
    open: ["invoice_id", "method", "amount", "created_at"],
    fields: { reference: allow.role("receptionist", "manager", "admin") },
  },
});

const InvoiceIssued = event("InvoiceIssued", {
  payload: { invoice_id: f.uuid(), number: f.string(), total: f.decimal(2) },
});
const PaymentReceived = event("PaymentReceived", {
  payload: {
    invoice_id: f.uuid(),
    amount: f.decimal(2),
    method: f.enum(PaymentMethod),
    paid_in_full: f.bool(),
  },
});
const StockLow = event("StockLow", {
  payload: { item_id: f.uuid(), sku: f.string(), stock: f.int() },
});

const PaymentGateway = port("PaymentGateway", {
  methods: {
    charge: {
      input: { amount: f.decimal(2), method: f.enum(PaymentMethod), reference: f.string() },
      output: { approved: f.bool(), transaction_id: f.string().nullable() },
    },
  },
});
const Sms = port("Sms", {
  methods: { send: { input: { to: f.string(), text: f.string() }, output: { sent: f.bool() } } },
});

const AppointmentConfirmed = event("AppointmentConfirmed", {
  payload: { appointment_id: f.uuid(), vet_id: f.uuid(), starts_at: f.timestamp() },
});
const AppointmentCancelled = event("AppointmentCancelled", {
  payload: { appointment_id: f.uuid(), by_owner: f.bool() },
});

const STAFF = ["receptionist", "nurse", "vet", "manager", "admin"];
const atClinic = allow.where(
  e.exists("target.clinic.staff", "s", (s) => e.eq(s.user_id, "actor.id")),
);

const staffHere = allow.where(e.exists("target.staff", "s", (s) => e.eq(s.user_id, "actor.id")));

export default defineService({
  service: {
    id: "vetclinic",
    name: "VetClinic",
    version: "0.1.0",
    description: "Timebestilling, journal og fakturering for en kjede av dyreklinikker.",
  },
  clients: {
    web: { label: "Klinikkweb", auth: "session", actor_kind: "user", default_exposed: true },
    portal: { label: "Eierportal", auth: "session", actor_kind: "user" },
    mobile: { label: "Ansattapp", auth: "bearer", actor_kind: "user" },
    lab_sync: { label: "Laboratoriet", auth: "bearer", actor_kind: "service" },
    assistant: { label: "KI-assistent", auth: "api_key", actor_kind: "agent" },
    booking: { label: "Åpen timebestilling", auth: "none", actor_kind: "anonymous" },
  },
  roles: ["customer", "receptionist", "nurse", "vet", "manager", "admin"],
  types: [Species, AppointmentStatus, StaffRole, InvoiceStatus, PaymentMethod, MovementKind],
  choice_sets: [serviceType],
  entities: [
    User,
    Clinic,
    ClinicStaff,
    Patient,
    Appointment,
    Slot,
    InventoryItem,
    StockMovement,
    Treatment,
    Prescription,
    Invoice,
    InvoiceLine,
    Payment,
  ],
  ports: [PaymentGateway, Sms],
  views: [
    view("clinic.list", {
      from: Clinic,
      clients: ["web", "portal", "booking"],
      params: { city: f.string().optional() },
      where: e.given("param.city", e.eq("row.city", "param.city")),
      fields: ["id", "code", "name", "city", "opens_at", "closes_at"],
      include: { staff: { fields: ["staff_role"], include: { user: { fields: ["name"] } } } },
      sort_by: ["name", "city"],
    }),
    view("patient.list", {
      from: Patient,
      clients: ["web", "portal"],
      params: { search: f.string().optional(), species: f.enum(Species).optional() },
      where: [
        e.given("param.search", e.contains("row.name", "param.search")),
        e.given("param.species", e.eq("row.species", "param.species")),
        e.eq("row.deceased", false),
      ],
      fields: ["id", "version", "name", "species", "breed", "born_on", "weight_kg", "chip_number"],
      include: { owner: { fields: ["name", "email", "phone"] } },
      sort_by: ["name", "born_on"],
      count: true,
    }),
    view("appointment.calendar", {
      from: Appointment,
      clients: ["web", "mobile"],
      params: {
        clinic_id: f.uuid(),
        from: f.timestamp(),
        to: f.timestamp(),
        status: f.enum(AppointmentStatus).array().optional(),
      },
      where: [
        e.eq("row.clinic_id", "param.clinic_id"),
        e.gte("row.starts_at", "param.from"),
        e.lt("row.starts_at", "param.to"),
        e.given("param.status", e.in("row.status", "param.status")),
      ],
      fields: [
        "id",
        "version",
        "starts_at",
        "duration_minutes",
        "status",
        "complaint",
        "internal_note",
      ],
      include: {
        patient: {
          fields: ["name", "species", "allergies"],
          include: { owner: { fields: ["name", "phone"] } },
        },
        vet: { fields: ["name"] },
      },
      sort_by: ["starts_at"],
      default_limit: 200,
      max_limit: 500,
    }),
    view("slot.free", {
      from: Slot,
      clients: ["web", "portal", "booking", "assistant"],
      params: { clinic_id: f.uuid(), before: f.timestamp().optional() },
      where: [
        e.eq("row.clinic_id", "param.clinic_id"),
        e.eq("row.taken", false),
        e.gt("row.starts_at", "request.now"),
        e.given("param.before", e.lt("row.starts_at", "param.before")),
      ],
      fields: ["id", "version", "starts_at", "duration_minutes", "vet_id"],
      include: { vet: { fields: ["name"] } },
      sort_by: ["starts_at"],
    }),
    view("treatment.journal", {
      from: Treatment,
      clients: ["web", "portal", "mobile", "lab_sync"],
      params: { patient_id: f.uuid() },
      where: e.eq("row.patient_id", "param.patient_id"),
      fields: ["id", "version", "diagnosis", "notes", "attachment", "follow_up_on", "created_at"],
      include: {
        vet: { fields: ["name"] },
        prescriptions: {
          fields: ["dosage", "quantity", "dispensed_at"],
          include: { item: { fields: ["name", "controlled"] } },
        },
      },
      sort_by: ["created_at"],
    }),
    view("prescription.pending", {
      from: Prescription,
      clients: ["web", "mobile"],
      where: e.isNull("row.dispensed_at"),
      fields: ["id", "version", "dosage", "quantity", "created_at"],
      include: {
        item: { fields: ["sku", "name", "stock", "controlled"] },
        treatment: { fields: ["diagnosis"], include: { patient: { fields: ["name", "species"] } } },
      },
      sort_by: ["created_at"],
      count: true,
    }),
    view("inventory.list", {
      from: InventoryItem,
      clients: ["web", "mobile"],
      params: {
        clinic_id: f.uuid(),
        low_only: f.bool().default(false),
        search: f.string().optional(),
      },
      where: [
        e.eq("row.clinic_id", "param.clinic_id"),
        e.or(e.eq("param.low_only", false), e.lte("row.stock", "row.reorder_level")),
        e.given(
          "param.search",
          e.or(e.contains("row.name", "param.search"), e.startsWith("row.sku", "param.search")),
        ),
      ],
      fields: [
        "id",
        "version",
        "sku",
        "name",
        "unit_price",
        "stock",
        "reorder_level",
        "controlled",
      ],
      include: {
        movements: {
          fields: ["kind", "quantity", "created_at"],
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 5,
        },
      },
      sort_by: ["name", "stock", "unit_price"],
      count: true,
    }),
    view("invoice.list", {
      from: Invoice,
      clients: ["web"],
      params: {
        clinic_id: f.uuid().optional(),
        status: f.enum(InvoiceStatus).array().optional(),
        due_before: f.date().optional(),
      },
      where: [
        e.given("param.clinic_id", e.eq("row.clinic_id", "param.clinic_id")),
        e.given("param.status", e.in("row.status", "param.status")),
        e.given(
          "param.due_before",
          e.and(e.eq("row.status", "issued"), e.lt("row.due_on", "param.due_before")),
        ),
      ],
      fields: ["id", "version", "number", "status", "total", "paid", "due_on", "created_at"],
      include: { customer: { fields: ["name", "email"] }, clinic: { fields: ["code"] } },
      sort_by: ["number", "total", "due_on", "created_at"],
      count: true,
    }),
    view("invoice.detail", {
      from: Invoice,
      clients: ["web", "portal"],
      params: { invoice_id: f.uuid() },
      where: e.eq("row.id", "param.invoice_id"),
      fields: ["id", "version", "number", "status", "total", "paid", "due_on"],
      include: {
        customer: { fields: ["name"] },
        lines: {
          fields: ["description", "quantity", "unit_price", "line_total"],
          include: { service: { fields: ["label"] }, item: { fields: ["name"] } },
        },
        payments: { fields: ["method", "amount", "reference", "created_at"] },
      },
      default_limit: 1,
      max_limit: 1,
    }),
    view("invoice.mine", {
      from: Invoice,
      clients: ["portal"],
      where: e.eq("row.customer_id", "actor.id"),
      fields: ["id", "number", "status", "total", "paid", "due_on"],
      sort_by: ["due_on"],
    }),
    view("appointment.mine", {
      from: Appointment,
      clients: ["portal"],
      where: e.exists("row.patient", "p", (p) => e.eq(p.owner_id, "actor.id")),
      fields: ["id", "starts_at", "duration_minutes", "status", "complaint", "cancelled_reason"],
      include: { patient: { fields: ["name"] }, clinic: { fields: ["name", "city"] } },
      sort_by: ["starts_at"],
    }),
  ],
  events: [AppointmentConfirmed, AppointmentCancelled, InvoiceIssued, PaymentReceived, StockLow],
  commands: [
    command("clinic.create", {
      access: allow.role("admin"),
      input: {
        code: Clinic.fields.code,
        name: Clinic.fields.name,
        city: Clinic.fields.city,
        opens_at: Clinic.fields.opens_at.optional(),
        closes_at: Clinic.fields.closes_at.optional(),
      },
      output: { clinic_id: f.uuid() },
      writes: [write.create(Clinic, "code", "name", "city", "opens_at", "closes_at")],
    }),
    command("clinic.addStaff", {
      access: allow.role("manager", "admin"),
      input: {
        clinic_id: f.ref(Clinic),
        user_id: f.ref(User),
        staff_role: ClinicStaff.fields.staff_role,
      },
      output: { staff_id: f.uuid() },
      errors: { AlreadyStaff: 409 },
      target: { entity: Clinic, by: "clinic_id" },
      writes: [write.create(ClinicStaff, "clinic_id", "user_id", "staff_role")],
    }),
    command("patient.register", {
      description: "En eier registrerer sitt eget dyr. Resepsjonen kan registrere for en eier.",
      access: allow.authenticated(),
      clients: ["web", "portal"],
      input: {
        owner_id: f.ref(User).optional(),
        name: Patient.fields.name,
        species: Patient.fields.species,
        breed: Patient.fields.breed,
        born_on: Patient.fields.born_on.optional(),
        chip_number: Patient.fields.chip_number.optional(),
      },
      output: { patient_id: f.uuid(), version: f.int() },
      errors: { OnlyStaffCanChooseOwner: 403 },
      writes: [
        write.create(Patient, "owner_id", "name", "species", "breed", "born_on", "chip_number"),
      ],
    }),
    command("patient.update", {
      access: allow.any(allow.owner("owner_id"), allow.role("vet", "nurse")),
      clients: ["web", "portal", "mobile"],
      input: {
        patient_id: f.ref(Patient),
        weight_kg: Patient.fields.weight_kg.optional(),
        allergies: Patient.fields.allergies.optional(),
        deceased: Patient.fields.deceased.optional(),
      },
      output: { version: f.int() },
      target: { entity: Patient, by: "patient_id", check_version: true },
      writes: [write.update(Patient, "weight_kg", "allergies", "deceased")],
    }),
    command("appointment.request", {
      access: allow.any(allow.owner("owner_id"), allow.role("receptionist")),
      clients: ["web", "portal"],
      idempotency: "optional",
      input: {
        patient_id: f.ref(Patient),
        clinic_id: f.ref(Clinic),
        starts_at: Appointment.fields.starts_at,
        duration_minutes: Appointment.fields.duration_minutes.optional(),
        complaint: Appointment.fields.complaint,
        service_id: Appointment.fields.service_id,
      },
      output: { appointment_id: f.uuid(), status: f.enum(AppointmentStatus) },
      errors: { OutsideOpeningHours: 422, InThePast: 422, PatientDeceased: 409 },
      target: { entity: Patient, by: "patient_id" },
      reads: [Clinic],
      writes: [
        write.create(
          Appointment,
          "clinic_id",
          "patient_id",
          "starts_at",
          "duration_minutes",
          "complaint",
          "service_id",
        ),
      ],
    }),
    command("appointment.confirm", {
      access: { permit: allow.all(allow.role(...STAFF), atClinic), forbid: forbid.role("nurse") },
      clients: ["web", "mobile"],
      input: { appointment_id: f.ref(Appointment), vet_id: f.ref(User) },
      output: { status: f.enum(AppointmentStatus), version: f.int() },
      errors: { VetNotAtClinic: 422, VetBusy: 409, InvalidTransition: 409 },
      target: { entity: Appointment, by: "appointment_id", check_version: true },
      reads: [ClinicStaff],
      writes: [write.update(Appointment, "vet_id", "status")],
      emits: [AppointmentConfirmed],
    }),
    command("appointment.cancel", {
      access: allow.any(
        allow.where(e.exists("target.patient", "p", (p) => e.eq(p.owner_id, "actor.id"))),
        allow.all(allow.role(...STAFF), atClinic),
      ),
      clients: ["web", "portal", "mobile"],
      input: {
        appointment_id: f.ref(Appointment),
        reason: Appointment.fields.cancelled_reason,
      },
      output: { status: f.enum(AppointmentStatus) },
      errors: { InvalidTransition: 409, TooLate: 409 },
      target: { entity: Appointment, by: "appointment_id" },
      reads: [Patient],
      writes: [write.update(Appointment, "status", "cancelled_reason")],
      emits: [AppointmentCancelled],
    }),
    command("appointment.arrive", {
      access: allow.all(allow.role("receptionist", "nurse"), atClinic),
      clients: ["web", "mobile"],
      input: { appointment_id: f.ref(Appointment), weight_kg: Patient.fields.weight_kg },
      output: { status: f.enum(AppointmentStatus) },
      errors: { InvalidTransition: 409 },
      target: { entity: Appointment, by: "appointment_id" },
      writes: [write.update(Appointment, "status"), write.update(Patient, "weight_kg")],
    }),
    command("appointment.complete", {
      access: allow.owner("vet_id"),
      clients: ["web", "mobile"],
      input: {
        appointment_id: f.ref(Appointment),
        internal_note: Appointment.fields.internal_note.optional(),
        no_show: f.bool().default(false),
      },
      output: { status: f.enum(AppointmentStatus) },
      errors: { InvalidTransition: 409 },
      target: { entity: Appointment, by: "appointment_id" },
      writes: [write.update(Appointment, "status", "internal_note")],
    }),
    command("slot.publish", {
      access: allow.all(allow.role("vet", "receptionist"), staffHere),
      clients: ["web", "mobile"],
      input: {
        clinic_id: f.ref(Clinic),
        vet_id: f.ref(User),
        starts_at: Slot.fields.starts_at,
        duration_minutes: Slot.fields.duration_minutes.optional(),
        repeat: f.int().min(1).max(20).default(1),
      },
      output: { slot_ids: f.uuid().array() },
      errors: { SlotExists: 409, VetNotAtClinic: 422 },
      target: { entity: Clinic, by: "clinic_id" },
      reads: [ClinicStaff],
      writes: [write.create(Slot, "clinic_id", "vet_id", "starts_at", "duration_minutes")],
    }),
    command("slot.book", {
      description: "En eier tar en ledig tid. Timen er bekreftet med en gang.",
      access: allow.role("customer", "receptionist"),
      clients: ["web", "portal"],
      idempotency: "required",
      input: {
        slot_id: f.ref(Slot),
        patient_id: f.ref(Patient),
        complaint: Appointment.fields.complaint,
        service_id: Appointment.fields.service_id,
      },
      output: { appointment_id: f.uuid() },
      errors: { SlotTaken: 409, NotYourPatient: 403 },
      target: { entity: Slot, by: "slot_id", check_version: true },
      reads: [Patient],
      writes: [
        write.update(Slot, "taken"),
        write.create(
          Appointment,
          "clinic_id",
          "patient_id",
          "vet_id",
          "starts_at",
          "duration_minutes",
          "status",
          "complaint",
          "service_id",
        ),
      ],
      emits: [AppointmentConfirmed],
    }),
    command("treatment.record", {
      access: allow.owner("vet_id"),
      clients: ["web", "mobile"],
      input: {
        appointment_id: f.ref(Appointment),
        diagnosis: Treatment.fields.diagnosis,
        notes: Treatment.fields.notes.optional(),
        attachment: Treatment.fields.attachment.optional(),
        follow_up_on: Treatment.fields.follow_up_on.optional(),
      },
      output: { treatment_id: f.uuid() },
      errors: { NotCheckedIn: 409 },
      target: { entity: Appointment, by: "appointment_id" },
      writes: [
        write.create(
          Treatment,
          "appointment_id",
          "patient_id",
          "vet_id",
          "diagnosis",
          "notes",
          "attachment",
          "follow_up_on",
        ),
      ],
    }),
    command("prescription.add", {
      access: allow.owner("vet_id"),
      clients: ["web", "mobile"],
      input: {
        treatment_id: f.ref(Treatment),
        item_id: f.ref(InventoryItem),
        dosage: Prescription.fields.dosage,
        quantity: Prescription.fields.quantity,
      },
      output: { prescription_id: f.uuid() },
      target: { entity: Treatment, by: "treatment_id" },
      writes: [write.create(Prescription, "treatment_id", "item_id", "dosage", "quantity")],
    }),
    command("prescription.dispense", {
      access: allow.role("vet", "nurse"),
      clients: ["web", "mobile"],
      input: { prescription_id: f.ref(Prescription) },
      output: { stock_left: f.int() },
      errors: { AlreadyDispensed: 409, OutOfStock: 409, ControlledNeedsVet: 403 },
      target: { entity: Prescription, by: "prescription_id", check_version: true },
      writes: [
        write.update(Prescription, "dispensed_at", "dispensed_by_id"),
        write.update(InventoryItem, "stock"),
        write.create(StockMovement, "item_id", "kind", "quantity", "note"),
      ],
      emits: [StockLow],
    }),
    command("inventory.addItem", {
      access: allow.all(allow.role("manager", "receptionist"), staffHere),
      input: {
        clinic_id: InventoryItem.fields.clinic_id,
        sku: InventoryItem.fields.sku,
        name: InventoryItem.fields.name,
        unit_price: InventoryItem.fields.unit_price,
        reorder_level: InventoryItem.fields.reorder_level.optional(),
        controlled: InventoryItem.fields.controlled.optional(),
      },
      output: { item_id: f.uuid() },
      target: { entity: Clinic, by: "clinic_id" },
      writes: [
        write.create(
          InventoryItem,
          "clinic_id",
          "sku",
          "name",
          "unit_price",
          "reorder_level",
          "controlled",
        ),
      ],
    }),
    command("inventory.receive", {
      access: allow.role("nurse", "receptionist", "manager"),
      clients: ["web", "mobile"],
      input: {
        item_id: f.ref(InventoryItem),
        quantity: f.int().min(1).max(10000),
        note: StockMovement.fields.note.optional(),
      },
      output: { stock: f.int() },
      target: { entity: InventoryItem, by: "item_id" },
      writes: [
        write.update(InventoryItem, "stock"),
        write.create(StockMovement, "item_id", "kind", "quantity", "note"),
      ],
    }),
    command("invoice.create", {
      access: allow.all(allow.role("receptionist", "manager"), atClinic),
      input: { appointment_id: f.ref(Appointment), due_on: Invoice.fields.due_on.optional() },
      output: { invoice_id: f.uuid(), number: f.string() },
      errors: { AlreadyInvoiced: 409 },
      target: { entity: Appointment, by: "appointment_id" },
      reads: [Patient],
      writes: [
        write.create(Invoice, "number", "clinic_id", "customer_id", "appointment_id", "due_on"),
      ],
    }),
    command("invoice.addLine", {
      access: allow.role("receptionist", "manager"),
      input: {
        invoice_id: f.ref(Invoice),
        description: InvoiceLine.fields.description,
        service_id: InvoiceLine.fields.service_id.optional(),
        item_id: InvoiceLine.fields.item_id.optional(),
        quantity: InvoiceLine.fields.quantity.optional(),
        unit_price: InvoiceLine.fields.unit_price.optional(),
      },
      output: { line_id: f.uuid(), total: f.decimal(2) },
      errors: { NotDraft: 409, PriceMissing: 422 },
      target: { entity: Invoice, by: "invoice_id", check_version: true },
      reads: [InventoryItem],
      writes: [
        write.create(
          InvoiceLine,
          "invoice_id",
          "description",
          "service_id",
          "item_id",
          "quantity",
          "unit_price",
          "line_total",
        ),
        write.update(Invoice, "total"),
      ],
    }),
    command("invoice.issue", {
      access: allow.role("receptionist", "manager"),
      input: { invoice_id: f.ref(Invoice), due_on: f.date() },
      output: { status: f.enum(InvoiceStatus) },
      errors: { NotDraft: 409, Empty: 422 },
      target: { entity: Invoice, by: "invoice_id" },
      reads: [User],
      writes: [write.update(Invoice, "status", "due_on")],
      emits: [InvoiceIssued],
      uses_ports: [Sms],
    }),
    command("invoice.pay", {
      access: allow.any(allow.owner("customer_id"), allow.role("receptionist")),
      clients: ["web", "portal"],
      idempotency: "required",
      input: {
        invoice_id: f.ref(Invoice),
        amount: Payment.fields.amount,
        method: Payment.fields.method,
      },
      output: { payment_id: f.uuid(), status: f.enum(InvoiceStatus), left: f.decimal(2) },
      errors: { NotIssued: 409, TooMuch: 422, Declined: 402 },
      target: { entity: Invoice, by: "invoice_id" },
      writes: [
        write.create(Payment, "invoice_id", "method", "amount", "reference"),
        write.update(Invoice, "paid", "status"),
      ],
      emits: [PaymentReceived],
      uses_ports: [PaymentGateway],
    }),
    command("invoice.void", {
      access: allow.role("manager", "admin"),
      input: { invoice_id: f.ref(Invoice) },
      errors: { HasPayments: 409 },
      target: { entity: Invoice, by: "invoice_id" },
      reads: [Payment],
      writes: [write.update(Invoice, "status", "total"), write.delete(InvoiceLine)],
    }),
  ],
});
