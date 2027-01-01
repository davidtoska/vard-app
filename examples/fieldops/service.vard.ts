// FieldOps: Kommunal infrastruktur, inspeksjoner og arbeidsordrer.
// Bygget for å teste alle funksjoner i vard-format v0.1.1 og vard-spec v0.1.1.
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

// --- Enums ---------------------------------------------------------------------------------------

const AssetKind = enumType("AssetKind", ["road", "streetlight", "water_main", "bridge", "park"], {
  description: "Type kommunal infrastruktur.",
});
const AssetCondition = enumType("AssetCondition", [
  "excellent",
  "good",
  "fair",
  "poor",
  "critical",
]);
const WorkOrderStatus = enumType("WorkOrderStatus", [
  "reported",
  "triaged",
  "assigned",
  "in_progress",
  "completed",
  "cancelled",
]);
const Priority = enumType("Priority", ["low", "medium", "high", "urgent"]);
const InvoiceStatus = enumType("InvoiceStatus", [
  "draft",
  "submitted",
  "approved",
  "paid",
  "rejected",
]);

// --- Choice sets ---------------------------------------------------------------------------------

const issueCategory = choiceSet("issue_category", {
  description: "Kategorier for innmeldte avvik og arbeidsordrer.",
  clients: ["web", "mobile", "admin", "public_portal", "triage_agent", "erp_sync"],
  managed_by_roles: ["dispatcher", "admin"],
});

const equipmentType = choiceSet("equipment_type", {
  description: "Utstyr og maskiner som kreves for oppdraget.",
  clients: ["web", "mobile", "admin"],
  managed_by_roles: ["dispatcher", "admin"],
});

const safetyHazard = choiceSet("safety_hazard", {
  description: "Sikkerhetsrisikoer for feltarbeid.",
  clients: ["web", "mobile", "admin", "triage_agent"],
  managed_by_roles: ["dispatcher", "admin"],
});

// --- Entities ------------------------------------------------------------------------------------

const User = entity("User", {
  description: "Ansatte, saksbehandlere, innbyggere og tjenestebrukere.",
  track_creator: false,
  fields: {
    name: f.string().length(1, 120),
    email: f.email().unique(),
    phone: f.string().nullable().pattern("[+]?[0-9 -]{7,20}"),
    badge_code: f.string().nullable().unique().pattern("[A-Z]{2}-[0-9]{4}"),
    hourly_rate: f.decimal(2).nullable().min("0.00").max("5000.00"),
    avatar: f
      .file({ accept: ["image/png", "image/jpeg", "image/webp"], max_bytes: 512_000 })
      .nullable(),
    is_active: f.bool().default(true),
  },
  visibility: {
    row: allow.authenticated(),
    open: ["name", "badge_code", "avatar", "is_active"],
    fields: {
      email: allow.any(allow.self(), allow.role("dispatcher", "admin")),
      phone: allow.any(allow.self(), allow.role("dispatcher", "admin")),
      hourly_rate: {
        permit: [allow.self(), allow.role("finance", "admin")],
        forbid: forbid.actorKind("agent"),
      },
    },
  },
});

const District = entity("District", {
  description: "Geografisk driftsområde. Begrensede soner krever medlemskap.",
  fields: {
    code: f.string().unique().pattern("[A-Z]{2,4}-[0-9]{2}"),
    name: f.string().length(2, 80),
    restricted: f.bool().default(false),
    annual_budget: f.decimal(2).min("0.00"),
  },
  relations: {
    members: hasMany("DistrictMember", "district_id"),
    assets: hasMany("Asset", "district_id"),
    work_orders: hasMany("WorkOrder", "district_id"),
  },
  visibility: {
    row: allow.any(
      allow.where(e.eq("row.restricted", false)),
      allow.role("admin", "finance"),
      allow.where(e.exists("row.members", "m", (m) => e.eq(m.user_id, "actor.id"))),
    ),
    open: ["code", "name", "restricted", "created_at"],
    fields: {
      annual_budget: {
        permit: allow.role("finance", "admin"),
        forbid: forbid.actorKind("agent"),
      },
    },
  },
});

const DistrictMember = entity("DistrictMember", {
  description: "Knytter brukere til driftsområder.",
  fields: {
    district_id: f.ref(District).onDelete("cascade"),
    user_id: f.ref(User).onDelete("cascade"),
    can_dispatch: f.bool().default(false),
  },
  indexes: [{ fields: ["district_id", "user_id"], unique: true }],
  visibility: {
    row: allow.any(
      allow.role("admin", "dispatcher"),
      allow.owner("user_id"),
      allow.where(
        e.exists("row.district.members", "peer", (peer) => e.eq(peer.user_id, "actor.id")),
      ),
    ),
    open: ["district_id", "user_id", "can_dispatch", "created_at"],
  },
});

const Asset = entity("Asset", {
  description: "Registrert kommunalt objekt (vei, gatelys, vannledning, bru, park).",
  fields: {
    asset_code: f.string().unique().pattern("[A-Z]{2,6}-[0-9]{4}"),
    district_id: f.ref(District).onDelete("restrict"),
    kind: f.enum(AssetKind),
    condition: f.enum(AssetCondition).default("good"),
    label: f.string().length(2, 120),
    latitude: f.float().min(-90).max(90),
    longitude: f.float().min(-180).max(180),
    installed_on: f.date().nullable(),
    replacement_cost: f.decimal(2).min("0.00"),
    specs: f.json().nullable(),
  },
  relations: {
    work_orders: hasMany("WorkOrder", "asset_id"),
  },
  indexes: [{ fields: ["district_id", "kind"] }],
  visibility: {
    row: allow.any(
      allow.role("admin", "finance"),
      allow.where(
        e.exists("row.district", "d", (d) =>
          e.or(
            e.eq(d.restricted, false),
            e.exists("d.members", "m", (m) => e.eq(m.user_id, "actor.id")),
          ),
        ),
      ),
    ),
    open: [
      "version",
      "asset_code",
      "district_id",
      "kind",
      "condition",
      "label",
      "latitude",
      "longitude",
      "installed_on",
      "specs",
      "created_at",
    ],
    fields: {
      replacement_cost: {
        permit: allow.role("dispatcher", "finance", "admin"),
        forbid: forbid.actorKind("agent"),
      },
    },
  },
});

const WorkOrder = entity("WorkOrder", {
  description: "Arbeidsordre fra innmelding via AI-triagering til ferdigstilling.",
  fields: {
    order_number: f.string().unique().pattern("WO-[0-9]{6}"),
    district_id: f.ref(District).onDelete("restrict"),
    asset_id: f.ref(Asset).nullable().onDelete("set_null"),
    category_id: f.choice(issueCategory).nullable(),
    equipment_id: f.choice(equipmentType).nullable(),
    hazard_id: f.choice(safetyHazard).nullable(),
    reporter_id: f.ref(User).nullable().onDelete("set_null"),
    assignee_id: f.ref(User).nullable().onDelete("set_null"),
    title: f.string().length(3, 140),
    description: f.string().length(1, 2000),
    status: f.enum(WorkOrderStatus).default("reported"),
    priority: f.enum(Priority).default("medium"),
    is_public: f.bool().default(false),
    public_from: f.timestamp().nullable(),
    due_on: f.date().nullable(),
    estimated_cost: f.decimal(2).nullable().min("0.00"),
    actual_cost: f.decimal(2).default("0.00").min("0.00"),
    resolution_summary: f.string().nullable().maxLength(2000),
    internal_notes: f.string().nullable().maxLength(2000),
    triage_metadata: f.json().nullable(),
  },
  relations: {
    photos: hasMany("InspectionPhoto", "work_order_id"),
    time_entries: hasMany("TimeEntry", "work_order_id"),
    invoices: hasMany("Invoice", "work_order_id"),
    comments: hasMany("WorkOrderComment", "work_order_id"),
  },
  indexes: [
    { fields: ["district_id", "status"] },
    { fields: ["assignee_id", "status"] },
    { fields: ["due_on"] },
  ],
  invariants: {
    completed_has_summary: e.or(
      e.neq("row.status", "completed"),
      e.notNull("row.resolution_summary"),
    ),
    assigned_has_assignee: e.or(
      e.not(e.in("row.status", ["assigned", "in_progress"])),
      e.notNull("row.assignee_id"),
    ),
    cancelled_not_public: e.or(e.neq("row.status", "cancelled"), e.eq("row.is_public", false)),
  },
  visibility: {
    row: {
      permit: [
        allow.role("admin", "finance"),
        allow.owner("reporter_id"),
        allow.owner("assignee_id"),
        allow.where(
          e.and(
            e.eq("row.is_public", true),
            e.or(e.isNull("row.public_from"), e.lte("row.public_from", "request.now")),
          ),
        ),
        allow.where(e.exists("row.district.members", "m", (m) => e.eq(m.user_id, "actor.id"))),
      ],
      forbid: [
        forbid.all(forbid.actorKind("agent"), forbid.where(e.eq("row.status", "cancelled"))),
        forbid.all(
          forbid.actorKind("agent"),
          forbid.where(e.eq("row.is_public", false)),
          forbid.where(e.not(e.in("row.status", ["reported", "triaged"]))),
        ),
      ],
    },
    open: [
      "version",
      "order_number",
      "district_id",
      "asset_id",
      "category_id",
      "equipment_id",
      "hazard_id",
      "reporter_id",
      "assignee_id",
      "title",
      "description",
      "status",
      "priority",
      "is_public",
      "public_from",
      "due_on",
      "resolution_summary",
      "created_at",
      "updated_at",
    ],
    fields: {
      estimated_cost: {
        permit: [allow.role("dispatcher", "finance", "admin"), allow.owner("assignee_id")],
        forbid: forbid.actorKind("agent"),
      },
      actual_cost: {
        permit: [allow.role("dispatcher", "finance", "admin"), allow.owner("assignee_id")],
        forbid: forbid.actorKind("agent"),
      },
      internal_notes: {
        permit: allow.role("dispatcher", "technician", "admin"),
        forbid: [forbid.role("citizen"), forbid.actorKind("agent")],
      },
      triage_metadata: allow.any(allow.role("dispatcher", "admin"), allow.actorKind("agent")),
    },
  },
});

const InspectionPhoto = entity("InspectionPhoto", {
  description: "Dokumentasjonsbilder knyttet til en arbeidsordre.",
  fields: {
    work_order_id: f.ref(WorkOrder).onDelete("cascade"),
    caption: f.string().length(1, 200),
    is_sensitive: f.bool().default(false),
    image: f.file({ accept: ["image/png", "image/jpeg", "image/webp"], max_bytes: 512_000 }),
  },
  visibility: {
    row: allow.any(
      allow.role("admin", "dispatcher"),
      allow.where(
        e.exists("row.work_order", "w", (w) =>
          e.or(
            e.eq(w.reporter_id, "actor.id"),
            e.eq(w.assignee_id, "actor.id"),
            e.exists("w.district.members", "m", (m) => e.eq(m.user_id, "actor.id")),
            e.and(e.eq(w.is_public, true), e.eq("row.is_sensitive", false)),
          ),
        ),
      ),
    ),
    open: ["version", "work_order_id", "caption", "is_sensitive", "created_at"],
    fields: {
      image: allow.any(
        allow.role("admin", "dispatcher", "technician"),
        allow.where(e.eq("row.is_sensitive", false)),
        allow.where(e.exists("row.work_order", "w", (w) => e.eq(w.reporter_id, "actor.id"))),
      ),
    },
  },
});

const TimeEntry = entity("TimeEntry", {
  description: "Timeregistrering med eksakt desimalberegning av overtid og beløp.",
  fields: {
    work_order_id: f.ref(WorkOrder).onDelete("cascade"),
    worker_id: f.ref(User).onDelete("restrict"),
    work_date: f.date(),
    hours: f.decimal(2).min("0.25").max("24.00"),
    overtime_factor: f.decimal(4).default("1.0000").min("1.0000").max("3.0000"),
    billable_amount: f.decimal(2).min("0.00"),
    note: f.string().nullable().maxLength(500),
  },
  invariants: {
    positive_amount: e.gte("row.billable_amount", "0.00"),
  },
  visibility: {
    row: {
      permit: [allow.owner("worker_id"), allow.role("dispatcher", "finance", "admin")],
      forbid: forbid.actorKind("agent"),
    },
    open: [
      "version",
      "work_order_id",
      "worker_id",
      "work_date",
      "hours",
      "overtime_factor",
      "note",
      "created_at",
    ],
    fields: {
      billable_amount: allow.any(allow.owner("worker_id"), allow.role("finance", "admin")),
    },
  },
});

const Invoice = entity("Invoice", {
  description:
    "Fakturaer knyttet til arbeidsordrer. Hindrer sletting av ordren (on_delete: restrict).",
  fields: {
    invoice_number: f.string().unique().pattern("INV-[0-9]{6}"),
    work_order_id: f.ref(WorkOrder).onDelete("restrict"),
    status: f.enum(InvoiceStatus).default("draft"),
    amount: f.decimal(2).min("0.01"),
    tax_amount: f.decimal(2).default("0.00").min("0.00"),
    currency: f.string().default("NOK").pattern("[A-Z]{3}"),
    approved_by_id: f.ref(User).nullable().onDelete("set_null"),
    receipt_pdf: f.file({ accept: ["application/pdf"], max_bytes: 2_048_000 }).nullable(),
  },
  invariants: {
    approved_has_approver: e.or(
      e.not(e.in("row.status", ["approved", "paid"])),
      e.notNull("row.approved_by_id"),
    ),
  },
  visibility: {
    row: {
      permit: allow.role("dispatcher", "finance", "admin"),
      forbid: [forbid.role("citizen"), forbid.actorKind("agent")],
    },
    open: [
      "version",
      "invoice_number",
      "work_order_id",
      "status",
      "currency",
      "approved_by_id",
      "receipt_pdf",
      "created_at",
    ],
    fields: {
      amount: allow.role("finance", "admin"),
      tax_amount: allow.role("finance", "admin"),
    },
  },
});

const WorkOrderComment = entity("WorkOrderComment", {
  description: "Kommentarer på en arbeidsordre, enten offentlige eller interne.",
  fields: {
    work_order_id: f.ref(WorkOrder).onDelete("cascade"),
    author_id: f.ref(User).nullable().onDelete("set_null"),
    body: f.string().length(1, 1000),
    is_internal: f.bool().default(false),
  },
  visibility: {
    row: {
      permit: [
        allow.role("admin", "dispatcher", "technician", "finance"),
        allow.where(
          e.and(
            e.eq("row.is_internal", false),
            e.exists("row.work_order", "w", (w) =>
              e.or(
                e.eq(w.is_public, true),
                e.eq(w.reporter_id, "actor.id"),
                e.eq(w.assignee_id, "actor.id"),
              ),
            ),
          ),
        ),
      ],
      forbid: [
        forbid.all(forbid.role("citizen"), forbid.where(e.eq("row.is_internal", true))),
        forbid.all(forbid.actorKind("agent"), forbid.where(e.eq("row.is_internal", true))),
      ],
    },
    open: ["version", "work_order_id", "author_id", "body", "is_internal", "created_at"],
  },
});

// --- Events --------------------------------------------------------------------------------------

const WorkOrderReported = event("WorkOrderReported", {
  payload: { work_order_id: f.uuid(), order_number: f.string(), district_id: f.uuid() },
});
const WorkOrderAssigned = event("WorkOrderAssigned", {
  payload: { work_order_id: f.uuid(), assignee_id: f.uuid(), due_on: f.date().nullable() },
});
const WorkOrderStatusChanged = event("WorkOrderStatusChanged", {
  payload: {
    work_order_id: f.uuid(),
    from_status: f.enum(WorkOrderStatus),
    to_status: f.enum(WorkOrderStatus),
  },
});
const TimeLogged = event("TimeLogged", {
  payload: { time_entry_id: f.uuid(), work_order_id: f.uuid(), billable_amount: f.decimal(2) },
});
const InvoiceApproved = event("InvoiceApproved", {
  payload: { invoice_id: f.uuid(), invoice_number: f.string(), reference: f.string() },
});
const AssetConditionUpdated = event("AssetConditionUpdated", {
  payload: { asset_id: f.uuid(), condition: f.enum(AssetCondition) },
});

// --- Ports ---------------------------------------------------------------------------------------

const NotificationPort = port("NotificationPort", {
  description: "Sender varsler til teknikere og saksbehandlere.",
  methods: {
    sendAlert: {
      input: { recipient_id: f.uuid(), channel: f.string(), message: f.string() },
      output: { delivered: f.bool(), message_id: f.string() },
    },
  },
});

const PaymentPort = port("PaymentPort", {
  description: "Planlegger utbetalinger til eksternt ERP-system.",
  methods: {
    schedulePayout: {
      input: { invoice_number: f.string(), amount: f.decimal(2), currency: f.string() },
      output: { reference: f.string() },
    },
  },
});

// --- Client groups -------------------------------------------------------------------------------

const STAFF_AND_SYNC = ["web", "mobile", "admin", "erp_sync"];
const WITH_AGENT = ["web", "mobile", "admin", "triage_agent", "erp_sync"];

export default defineService({
  service: {
    id: "fieldops",
    name: "FieldOps",
    version: "1.0.0",
    description: "Kommunal infrastruktur, inspeksjoner, arbeidsordrer og fakturering.",
  },
  clients: {
    web: { label: "Web Portal", auth: "session", actor_kind: "user", default_exposed: true },
    mobile: { label: "Feltapp (Mobil)", auth: "bearer", actor_kind: "user", default_exposed: true },
    admin: { label: "Admin Console", auth: "session", actor_kind: "user" },
    public_portal: { label: "Publikumsportal", auth: "none", actor_kind: "anonymous" },
    triage_agent: { label: "AI Triage Agent", auth: "api_key", actor_kind: "agent" },
    erp_sync: { label: "ERP Sync", auth: "bearer", actor_kind: "service" },
  },
  roles: ["citizen", "technician", "dispatcher", "finance", "admin"],
  types: [AssetKind, AssetCondition, WorkOrderStatus, Priority, InvoiceStatus],
  choice_sets: [issueCategory, equipmentType, safetyHazard],
  entities: [
    User,
    District,
    DistrictMember,
    Asset,
    WorkOrder,
    InspectionPhoto,
    TimeEntry,
    Invoice,
    WorkOrderComment,
  ],
  events: [
    WorkOrderReported,
    WorkOrderAssigned,
    WorkOrderStatusChanged,
    TimeLogged,
    InvoiceApproved,
    AssetConditionUpdated,
  ],
  ports: [NotificationPort, PaymentPort],
  views: [
    view("district.list", {
      description: "Driftsområder brukeren har tilgang til, med medlemmer.",
      from: District,
      clients: [...WITH_AGENT, "public_portal"],
      params: { search: f.string().optional() },
      where: e.given("param.search", e.contains("row.name", "param.search")),
      fields: ["id", "code", "name", "restricted", "annual_budget", "created_at"],
      include: {
        members: {
          fields: ["id", "can_dispatch"],
          include: { user: { fields: ["id", "name", "badge_code"] } },
          limit: 20,
        },
      },
      sort_by: ["code", "name", "annual_budget", "created_at"],
      count: true,
    }),
    view("asset.list", {
      description: "Registrerte infrastruktur-objekter med tilstand og område.",
      from: Asset,
      clients: WITH_AGENT,
      params: {
        district_id: f.uuid().optional(),
        kind: f.enum(AssetKind).array().optional(),
        condition: f.enum(AssetCondition).optional(),
        search: f.string().optional(),
      },
      where: [
        e.given("param.district_id", e.eq("row.district_id", "param.district_id")),
        e.given("param.kind", e.in("row.kind", "param.kind")),
        e.given("param.condition", e.eq("row.condition", "param.condition")),
        e.given("param.search", e.contains("row.label", "param.search")),
      ],
      fields: [
        "id",
        "version",
        "asset_code",
        "district_id",
        "kind",
        "condition",
        "label",
        "latitude",
        "longitude",
        "installed_on",
        "replacement_cost",
        "specs",
      ],
      include: { district: { fields: ["code", "name"] } },
      sort_by: ["asset_code", "label", "installed_on", "replacement_cost"],
      count: true,
    }),
    view("workOrder.board", {
      description:
        "Arbeidsordre-oversikt med filtrering på statusliste, kostnadsintervall og frist.",
      from: WorkOrder,
      clients: WITH_AGENT,
      params: {
        district_id: f.uuid().optional(),
        status: f.enum(WorkOrderStatus).array().optional(),
        priority: f.enum(Priority).optional(),
        search: f.string().optional(),
        min_estimated_cost: f.decimal(2).optional(),
        max_estimated_cost: f.decimal(2).optional(),
        due_before: f.date().optional(),
      },
      where: [
        e.given("param.district_id", e.eq("row.district_id", "param.district_id")),
        e.given("param.status", e.in("row.status", "param.status")),
        e.given("param.priority", e.eq("row.priority", "param.priority")),
        e.given("param.search", e.contains("row.title", "param.search")),
        e.given(
          "param.min_estimated_cost",
          e.gte("row.estimated_cost", "param.min_estimated_cost"),
        ),
        e.given(
          "param.max_estimated_cost",
          e.lte("row.estimated_cost", "param.max_estimated_cost"),
        ),
        e.given("param.due_before", e.lte("row.due_on", "param.due_before")),
      ],
      fields: [
        "id",
        "version",
        "order_number",
        "district_id",
        "asset_id",
        "category_id",
        "equipment_id",
        "hazard_id",
        "assignee_id",
        "title",
        "status",
        "priority",
        "is_public",
        "public_from",
        "due_on",
        "estimated_cost",
        "actual_cost",
        "internal_notes",
        "triage_metadata",
        "created_at",
      ],
      include: {
        district: { fields: ["code", "name"] },
        asset: { fields: ["asset_code", "label", "condition"] },
        category: { fields: ["key", "label", "color", "active"] },
        equipment: { fields: ["key", "label", "color", "active"] },
        hazard: { fields: ["key", "label", "color", "active"] },
        assignee: { fields: ["id", "name", "badge_code"] },
        photos: {
          fields: ["id", "caption", "is_sensitive", "image"],
          sort_by: [{ field: "caption", dir: "asc" }],
          limit: 5,
        },
        comments: {
          fields: ["id", "body", "is_internal", "created_at"],
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 5,
        },
      },
      sort_by: [
        "priority",
        "due_on",
        "estimated_cost",
        "actual_cost",
        "created_at",
        "order_number",
      ],
      count: true,
      default_limit: 20,
      max_limit: 100,
    }),
    view("workOrder.publicFeed", {
      description: "Offentlige arbeidsordrer for innbyggere (også uten innlogging).",
      from: WorkOrder,
      clients: ["public_portal", "web", "mobile", "admin"],
      params: {
        search: f.string().optional(),
        priority: f.enum(Priority).optional(),
      },
      where: [
        e.eq("row.is_public", true),
        e.given("param.search", e.contains("row.title", "param.search")),
        e.given("param.priority", e.eq("row.priority", "param.priority")),
      ],
      fields: [
        "id",
        "order_number",
        "title",
        "description",
        "status",
        "priority",
        "due_on",
        "resolution_summary",
        "created_at",
      ],
      include: {
        district: { fields: ["code", "name"] },
        category: { fields: ["key", "label", "color"] },
        asset: { fields: ["asset_code", "label"] },
      },
      sort_by: ["created_at", "priority"],
      count: true,
    }),
    view("workOrder.detail", {
      description: "Komplett detaljvisning av én arbeidsordre med alle relasjoner.",
      from: WorkOrder,
      clients: WITH_AGENT,
      params: { work_order_id: f.uuid() },
      where: e.eq("row.id", "param.work_order_id"),
      fields: [
        "id",
        "version",
        "order_number",
        "district_id",
        "asset_id",
        "category_id",
        "equipment_id",
        "hazard_id",
        "reporter_id",
        "assignee_id",
        "title",
        "description",
        "status",
        "priority",
        "is_public",
        "public_from",
        "due_on",
        "estimated_cost",
        "actual_cost",
        "resolution_summary",
        "internal_notes",
        "triage_metadata",
        "created_at",
        "updated_at",
      ],
      include: {
        district: { fields: ["code", "name", "restricted"] },
        asset: { fields: ["asset_code", "label", "kind", "condition", "latitude", "longitude"] },
        category: { fields: ["key", "label", "color", "active"] },
        equipment: { fields: ["key", "label", "color", "active"] },
        hazard: { fields: ["key", "label", "color", "active"] },
        reporter: { fields: ["id", "name"] },
        assignee: { fields: ["id", "name", "badge_code"] },
        photos: {
          fields: ["id", "caption", "is_sensitive", "image", "created_at"],
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 20,
        },
        comments: {
          fields: ["id", "body", "is_internal", "created_at"],
          include: { author: { fields: ["id", "name"] } },
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 50,
        },
        time_entries: {
          fields: ["id", "work_date", "hours", "overtime_factor", "billable_amount", "note"],
          include: { worker: { fields: ["id", "name"] } },
          sort_by: [{ field: "work_date", dir: "desc" }],
          limit: 50,
        },
        invoices: {
          fields: [
            "id",
            "version",
            "invoice_number",
            "status",
            "amount",
            "tax_amount",
            "currency",
            "receipt_pdf",
          ],
          sort_by: [{ field: "created_at", dir: "desc" }],
          limit: 20,
        },
      },
      default_limit: 1,
      max_limit: 1,
    }),
    view("workOrder.myQueue", {
      description: "Arbeidsordrer tildelt innlogget bruker.",
      from: WorkOrder,
      clients: ["web", "mobile", "admin"],
      where: e.eq("row.assignee_id", "actor.id"),
      fields: [
        "id",
        "version",
        "order_number",
        "title",
        "status",
        "priority",
        "due_on",
        "actual_cost",
      ],
      include: {
        district: { fields: ["code", "name"] },
        category: { fields: ["key", "label", "color"] },
        hazard: { fields: ["key", "label", "color"] },
      },
      sort_by: ["due_on", "priority"],
      count: true,
    }),
    view("photo.list", {
      description: "Bilder knyttet til synlige arbeidsordrer.",
      from: InspectionPhoto,
      clients: ["web", "mobile", "admin"],
      params: { work_order_id: f.uuid().optional() },
      where: e.given("param.work_order_id", e.eq("row.work_order_id", "param.work_order_id")),
      fields: ["id", "work_order_id", "caption", "is_sensitive", "image", "created_at"],
      sort_by: ["caption", "created_at"],
      count: true,
    }),
    view("timeEntry.list", {
      description: "Registrerte timer med desimalbeløp.",
      from: TimeEntry,
      clients: STAFF_AND_SYNC,
      params: { work_order_id: f.uuid().optional() },
      where: e.given("param.work_order_id", e.eq("row.work_order_id", "param.work_order_id")),
      fields: [
        "id",
        "work_order_id",
        "worker_id",
        "work_date",
        "hours",
        "overtime_factor",
        "billable_amount",
        "note",
      ],
      include: {
        worker: { fields: ["id", "name", "badge_code"] },
        work_order: { fields: ["order_number", "title", "status"] },
      },
      sort_by: ["work_date", "hours", "billable_amount"],
      count: true,
    }),
    view("invoice.ledger", {
      description: "Fakturaliste med PDF-kvitteringer og feltbegrensede beløp.",
      from: Invoice,
      clients: ["web", "admin", "erp_sync"],
      params: { status: f.enum(InvoiceStatus).optional() },
      where: e.given("param.status", e.eq("row.status", "param.status")),
      fields: [
        "id",
        "version",
        "invoice_number",
        "work_order_id",
        "status",
        "amount",
        "tax_amount",
        "currency",
        "approved_by_id",
        "receipt_pdf",
        "created_at",
      ],
      include: {
        work_order: { fields: ["order_number", "title", "status"] },
        approved_by: { fields: ["id", "name"] },
      },
      sort_by: ["invoice_number", "amount", "created_at"],
      count: true,
    }),
    view("user.directory", {
      description: "Brukere i organisasjonen med rollebegrensede kontaktfelt.",
      from: User,
      clients: STAFF_AND_SYNC,
      params: { search: f.string().optional() },
      where: e.given("param.search", e.contains("row.name", "param.search")),
      fields: ["id", "name", "email", "phone", "badge_code", "hourly_rate", "is_active"],
      sort_by: ["name", "badge_code", "hourly_rate"],
      count: true,
    }),
  ],
  commands: [
    command("district.create", {
      description: "Oppretter et nytt driftsområde.",
      access: allow.role("admin"),
      clients: ["web", "admin"],
      input: {
        code: District.fields.code,
        name: District.fields.name,
        restricted: District.fields.restricted.optional(),
        annual_budget: District.fields.annual_budget,
      },
      output: { district_id: f.uuid() },
      writes: [write.create(District, "code", "name", "restricted", "annual_budget")],
    }),
    command("district.addMember", {
      description: "Gir en bruker tilgang til et driftsområde.",
      access: allow.role("admin", "dispatcher"),
      clients: ["web", "admin"],
      input: {
        district_id: DistrictMember.fields.district_id,
        user_id: DistrictMember.fields.user_id,
        can_dispatch: DistrictMember.fields.can_dispatch.optional(),
      },
      output: { member_id: f.uuid() },
      errors: { MemberAlreadyExists: 409 },
      target: { entity: District, by: "district_id" },
      reads: [User, DistrictMember],
      writes: [write.create(DistrictMember, "district_id", "user_id", "can_dispatch")],
    }),
    command("asset.register", {
      description: "Registrerer et nytt infrastrukturobjekt i et område.",
      access: allow.role("dispatcher", "admin"),
      clients: ["web", "admin", "erp_sync"],
      input: {
        asset_code: Asset.fields.asset_code,
        district_id: Asset.fields.district_id,
        kind: Asset.fields.kind,
        condition: Asset.fields.condition.optional(),
        label: Asset.fields.label,
        latitude: Asset.fields.latitude,
        longitude: Asset.fields.longitude,
        installed_on: Asset.fields.installed_on.optional(),
        replacement_cost: Asset.fields.replacement_cost,
        specs: Asset.fields.specs.optional(),
      },
      output: { asset_id: f.uuid(), version: f.int() },
      target: { entity: District, by: "district_id" },
      writes: [
        write.create(
          Asset,
          "asset_code",
          "district_id",
          "kind",
          "condition",
          "label",
          "latitude",
          "longitude",
          "installed_on",
          "replacement_cost",
          "specs",
        ),
      ],
    }),
    command("asset.updateCondition", {
      description: "Oppdaterer tilstanden på et registrert objekt.",
      access: allow.role("technician", "dispatcher", "admin"),
      clients: ["web", "mobile", "admin"],
      input: {
        asset_id: f.ref(Asset),
        condition: Asset.fields.condition,
      },
      output: { asset_id: f.uuid(), condition: f.enum(AssetCondition), version: f.int() },
      target: { entity: Asset, by: "asset_id", check_version: true },
      writes: [write.update(Asset, "condition")],
      emits: [AssetConditionUpdated],
    }),
    command("workOrder.report", {
      description: "Melder inn en ny arbeidsordre (tillatt både innlogget og anonymt).",
      access: allow.public(),
      clients: ["web", "mobile", "public_portal", "admin"],
      input: {
        district_id: WorkOrder.fields.district_id,
        asset_id: WorkOrder.fields.asset_id.optional(),
        category_id: WorkOrder.fields.category_id.optional(),
        title: WorkOrder.fields.title,
        description: WorkOrder.fields.description,
        priority: WorkOrder.fields.priority.optional(),
        is_public: WorkOrder.fields.is_public.optional(),
        public_from: WorkOrder.fields.public_from.optional(),
      },
      output: {
        work_order_id: f.uuid(),
        order_number: f.string(),
        status: f.enum(WorkOrderStatus),
        version: f.int(),
      },
      target: { entity: District, by: "district_id" },
      reads: [Asset],
      writes: [
        write.create(
          WorkOrder,
          "order_number",
          "district_id",
          "asset_id",
          "category_id",
          "reporter_id",
          "title",
          "description",
          "priority",
          "is_public",
          "public_from",
        ),
      ],
      emits: [WorkOrderReported],
    }),
    command("workOrder.triage", {
      description: "AI-triagering eller manuell vurdering via ordrenummer som unik target.field.",
      access: {
        permit: [allow.role("dispatcher", "admin"), allow.actorKind("agent")],
        forbid: forbid.role("citizen"),
      },
      clients: ["web", "admin", "triage_agent"],
      input: {
        order_number: f.string().pattern("WO-[0-9]{6}"),
        priority: WorkOrder.fields.priority,
        category_id: WorkOrder.fields.category_id.optional(),
        hazard_id: WorkOrder.fields.hazard_id.optional(),
        triage_metadata: WorkOrder.fields.triage_metadata.optional(),
      },
      output: {
        work_order_id: f.uuid(),
        status: f.enum(WorkOrderStatus),
        priority: f.enum(Priority),
        version: f.int(),
      },
      errors: { InvalidTransition: 409 },
      target: { entity: WorkOrder, by: "order_number", field: "order_number", check_version: true },
      writes: [
        write.update(
          WorkOrder,
          "status",
          "priority",
          "category_id",
          "hazard_id",
          "triage_metadata",
        ),
      ],
      emits: [WorkOrderStatusChanged],
    }),
    command("workOrder.assign", {
      description: "Tildeler en arbeidsordre til en tekniker og varsler via NotificationPort.",
      access: allow.role("dispatcher", "admin"),
      clients: ["web", "admin"],
      input: {
        work_order_id: f.ref(WorkOrder),
        assignee_id: f.ref(User),
        equipment_id: WorkOrder.fields.equipment_id.optional(),
        estimated_cost: WorkOrder.fields.estimated_cost.optional(),
        due_on: WorkOrder.fields.due_on.optional(),
      },
      output: { work_order_id: f.uuid(), status: f.enum(WorkOrderStatus), version: f.int() },
      errors: { AssigneeInactive: 422, InvalidTransition: 409 },
      target: { entity: WorkOrder, by: "work_order_id", check_version: true },
      reads: [User],
      writes: [
        write.update(
          WorkOrder,
          "assignee_id",
          "equipment_id",
          "estimated_cost",
          "due_on",
          "status",
        ),
      ],
      emits: [WorkOrderAssigned, WorkOrderStatusChanged],
      uses_ports: [NotificationPort],
    }),
    command("workOrder.transition", {
      description: "Flytter en arbeidsordre videre i livssyklusen.",
      access: allow.any(allow.role("dispatcher", "admin"), allow.owner("assignee_id")),
      clients: ["web", "mobile", "admin"],
      input: {
        work_order_id: f.ref(WorkOrder),
        status: WorkOrder.fields.status,
        resolution_summary: WorkOrder.fields.resolution_summary.optional(),
        internal_notes: WorkOrder.fields.internal_notes.optional(),
      },
      output: { work_order_id: f.uuid(), status: f.enum(WorkOrderStatus), version: f.int() },
      errors: { InvalidTransition: 409, ResolutionRequired: 422 },
      target: { entity: WorkOrder, by: "work_order_id", check_version: true },
      writes: [
        write.update(WorkOrder, "status", "resolution_summary", "internal_notes", "is_public"),
      ],
      emits: [WorkOrderStatusChanged],
    }),
    command("workOrder.escalateHidden", {
      description: "Eskalerer en arbeidsordre til urgent selv om innringer ikke kan lese raden.",
      access: allow.role("dispatcher", "admin"),
      clients: ["web", "admin"],
      input: {
        work_order_id: f.ref(WorkOrder),
        reason: f.string().length(3, 300),
      },
      output: { work_order_id: f.uuid(), priority: f.enum(Priority), version: f.int() },
      target: { entity: WorkOrder, by: "work_order_id", check_version: true, allow_hidden: true },
      writes: [write.update(WorkOrder, "priority", "internal_notes")],
    }),
    command("workOrder.delete", {
      description:
        "Sletter en arbeidsordre (cascade på bilder/kommentarer/timer, restrict på faktura).",
      access: allow.role("admin"),
      clients: ["web", "admin"],
      input: { work_order_id: f.ref(WorkOrder) },
      target: { entity: WorkOrder, by: "work_order_id" },
      writes: [write.delete(WorkOrder)],
    }),
    command("workOrder.addPhoto", {
      description: "Legger til et opplastet inspeksjonsbilde på en arbeidsordre.",
      access: allow.any(
        allow.role("technician", "dispatcher", "admin"),
        allow.owner("reporter_id"),
      ),
      clients: ["web", "mobile", "admin"],
      input: {
        work_order_id: f.ref(WorkOrder),
        caption: InspectionPhoto.fields.caption,
        is_sensitive: InspectionPhoto.fields.is_sensitive.optional(),
        image: InspectionPhoto.fields.image,
      },
      output: { photo_id: f.uuid() },
      target: { entity: WorkOrder, by: "work_order_id" },
      writes: [write.create(InspectionPhoto, "work_order_id", "caption", "is_sensitive", "image")],
    }),
    command("workOrder.addComment", {
      description:
        "Legger til kommentar. Kun ansatte kan markere kommentaren som intern (sjekker input.is_internal).",
      access: {
        permit: allow.authenticated(),
        forbid: [
          forbid.all(forbid.role("citizen"), forbid.where(e.eq("input.is_internal", true))),
          forbid.all(forbid.actorKind("agent"), forbid.where(e.eq("input.is_internal", true))),
        ],
      },
      clients: ["web", "mobile", "admin", "triage_agent"],
      input: {
        work_order_id: f.ref(WorkOrder),
        body: WorkOrderComment.fields.body,
        is_internal: WorkOrderComment.fields.is_internal,
      },
      output: { comment_id: f.uuid() },
      target: { entity: WorkOrder, by: "work_order_id" },
      writes: [write.create(WorkOrderComment, "work_order_id", "author_id", "body", "is_internal")],
    }),
    command("timeEntry.log", {
      description: "Loggfører timer og oppdaterer faktisk kostnad på ordren i én transaksjon.",
      access: allow.role("technician", "dispatcher", "admin"),
      clients: ["web", "mobile", "admin"],
      idempotency: "required",
      input: {
        work_order_id: f.ref(WorkOrder),
        work_date: TimeEntry.fields.work_date,
        hours: TimeEntry.fields.hours,
        overtime_factor: TimeEntry.fields.overtime_factor.optional(),
        note: TimeEntry.fields.note.optional(),
      },
      output: {
        time_entry_id: f.uuid(),
        billable_amount: f.decimal(2),
        work_order_actual_cost: f.decimal(2),
      },
      errors: { MissingHourlyRate: 422 },
      target: { entity: WorkOrder, by: "work_order_id" },
      reads: [User],
      writes: [
        write.create(
          TimeEntry,
          "work_order_id",
          "worker_id",
          "work_date",
          "hours",
          "overtime_factor",
          "billable_amount",
          "note",
        ),
        write.update(WorkOrder, "actual_cost"),
      ],
      emits: [TimeLogged],
    }),
    command("invoice.create", {
      description: "Oppretter faktura på en arbeidsordre, med valgfri PDF-kvittering.",
      access: allow.role("finance", "dispatcher", "admin"),
      clients: ["web", "admin", "erp_sync"],
      input: {
        work_order_id: f.ref(WorkOrder),
        invoice_number: Invoice.fields.invoice_number,
        amount: Invoice.fields.amount,
        tax_amount: Invoice.fields.tax_amount.optional(),
        currency: Invoice.fields.currency.optional(),
        receipt_pdf: Invoice.fields.receipt_pdf.optional(),
      },
      output: { invoice_id: f.uuid(), version: f.int() },
      target: { entity: WorkOrder, by: "work_order_id" },
      writes: [
        write.create(
          Invoice,
          "invoice_number",
          "work_order_id",
          "amount",
          "tax_amount",
          "currency",
          "receipt_pdf",
        ),
      ],
    }),
    command("invoice.approve", {
      description: "Godkjenner faktura og kaller PaymentPort for utbetaling.",
      access: allow.role("finance", "admin"),
      clients: ["web", "admin"],
      idempotency: "required",
      input: {
        invoice_id: f.ref(Invoice),
      },
      output: {
        invoice_id: f.uuid(),
        status: f.enum(InvoiceStatus),
        payout_reference: f.string(),
        version: f.int(),
      },
      errors: { InvalidInvoiceState: 409 },
      target: { entity: Invoice, by: "invoice_id", check_version: true },
      writes: [write.update(Invoice, "status", "approved_by_id")],
      emits: [InvoiceApproved],
      uses_ports: [PaymentPort],
    }),
  ],
  extensions: {
    ui: {
      theme: "nordic-ops",
      default_view: "workOrder.board",
      currency_default: "NOK",
      status_colors: {
        reported: "#64748b",
        triaged: "#0284c7",
        assigned: "#7c3aed",
        in_progress: "#d97706",
        completed: "#16a34a",
        cancelled: "#dc2626",
      },
    },
  },
});
