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

const VehicleStatus = enumType("VehicleStatus", [
  "available",
  "in_transit",
  "maintenance",
  "decommissioned",
]);
const DispatchStatus = enumType("DispatchStatus", [
  "draft",
  "assigned",
  "in_transit",
  "delivered",
  "cancelled",
]);
const IncidentStatus = enumType("IncidentStatus", ["open", "investigating", "resolved"]);
const MaintenanceStatus = enumType("MaintenanceStatus", [
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
]);
const InspectionOutcome = enumType("InspectionOutcome", ["pass", "fail", "conditional"]);
const DriverDutyStatus = enumType("DriverDutyStatus", ["off_duty", "available", "on_route"]);

export default defineService({
  service: {
    id: "fleet_dispatch",
    name: "Fleet Dispatch",
    version: "1.0.0",
  },

  clients: {
    dispatch_web: {
      label: "Dispatch Web Console",
      auth: "session",
      actor_kind: "user",
      default_exposed: true,
    },
    driver_mobile: {
      label: "Driver Mobile App",
      auth: "bearer",
      actor_kind: "user",
      default_exposed: true,
    },
    telematics_service: {
      label: "Telematics Ingestion Service",
      auth: "api_key",
      actor_kind: "service",
      default_exposed: false,
    },
    ops_agent: {
      label: "Operations AI Agent",
      auth: "api_key",
      actor_kind: "agent",
      default_exposed: false,
    },
  },

  auth: {
    roles: ["driver", "dispatcher", "mechanic", "safety_auditor", "admin"],
    default_role: "driver",
  },

  types: [
    VehicleStatus,
    DispatchStatus,
    IncidentStatus,
    MaintenanceStatus,
    InspectionOutcome,
    DriverDutyStatus,
  ],

  entities: [
    entity("Depot", {
      fields: {
        code: f.string().unique().length(2, 32),
        name: f.string().length(2, 120),
        region: f.string().length(2, 64),
        parent_depot_id: f.ref("Depot").onDelete("set_null").nullable(),
        active: f.bool().default(true),
        latitude: f.float().min(-90).max(90),
        longitude: f.float().min(-180).max(180),
      },
      relations: {
        child_depots: rel.hasMany("Depot", "parent_depot_id"),
        vehicles: rel.hasMany("Vehicle", "home_depot_id"),
        outbound_dispatches: rel.hasMany("Dispatch", "origin_depot_id"),
        inbound_dispatches: rel.hasMany("Dispatch", "destination_depot_id"),
      },
      visibility: {
        row: allow.authenticated(),
      },
    }),

    entity("DriverProfile", {
      fields: {
        user_id: f.ref("User").onDelete("cascade").unique(),
        license_number: f.string().unique().length(4, 64),
        home_depot_id: f.ref("Depot").onDelete("restrict"),
        duty_status: f.ref("DriverDutyStatus").default("off_duty"),
        max_payload_kg: f.int().min(100),
        certifications_json: f.json().nullable(),
      },
      visibility: {
        row: allow.any(allow.role("admin", "dispatcher", "safety_auditor"), allow.owner("user_id")),
      },
    }),

    entity("Vehicle", {
      fields: {
        vin: f.string().unique().length(5, 32),
        plate_number: f.string().unique().length(2, 24),
        model: f.string().length(2, 120),
        home_depot_id: f.ref("Depot").onDelete("restrict"),
        status: f.ref("VehicleStatus").default("available"),
        odometer_km: f.int().min(0).default(0),
        capacity_kg: f.int().min(1),
        last_telemetry_snapshot: f.json().nullable(),
        internal_cost_cents: f.int().min(0).default(0),
      },
      relations: {
        telemetry_readings: rel.hasMany("TelemetryReading", "vehicle_id"),
        maintenance_tickets: rel.hasMany("MaintenanceTicket", "vehicle_id"),
        incidents: rel.hasMany("IncidentReport", "vehicle_id"),
      },
      invariants: {
        odometer_non_negative: e.gte(e.var("row.odometer_km"), e.lit(0)),
        capacity_positive: e.gt(e.var("row.capacity_kg"), e.lit(0)),
      },
      visibility: {
        row: allow.any(allow.authenticated(), allow.actorKind("service", "agent")),
        fields: {
          internal_cost_cents: allow.role("admin", "dispatcher", "mechanic", "safety_auditor"),
        },
      },
    }),

    entity("Dispatch", {
      fields: {
        shipment_code: f.string().unique().length(3, 40),
        origin_depot_id: f.ref("Depot").onDelete("restrict"),
        destination_depot_id: f.ref("Depot").onDelete("restrict"),
        vehicle_id: f.ref("Vehicle").onDelete("set_null").nullable(),
        driver_id: f.ref("User").onDelete("set_null").nullable(),
        cargo_class_id: f.choice("cargo_class"),
        weight_kg: f.int().min(1),
        status: f.ref("DispatchStatus").default("draft"),
        notes: f.string().length(0, 1000).nullable(),
        scheduled_departure_at: f.timestamp().nullable(),
        delivered_at: f.timestamp().nullable(),
      },
      relations: {
        events: rel.hasMany("DispatchEventLog", "dispatch_id"),
        incidents: rel.hasMany("IncidentReport", "dispatch_id"),
      },
      invariants: {
        distinct_depots: e.neq(e.var("row.origin_depot_id"), e.var("row.destination_depot_id")),
        weight_positive: e.gt(e.var("row.weight_kg"), e.lit(0)),
      },
      visibility: {
        row: allow.any(
          allow.role("admin", "dispatcher", "safety_auditor", "mechanic"),
          allow.actorKind("service", "agent"),
          allow.owner("driver_id"),
          allow.owner("created_by_id"),
        ),
      },
    }),

    entity("DispatchEventLog", {
      fields: {
        dispatch_id: f.ref("Dispatch").onDelete("cascade"),
        event_type: f.string().length(1, 64),
        summary: f.string().length(1, 500),
        metadata_json: f.json().nullable(),
        recorded_by_id: f.ref("User").onDelete("set_null").nullable(),
      },
      visibility: {
        row: allow.any(
          allow.role("admin", "dispatcher", "safety_auditor"),
          allow.actorKind("service", "agent"),
          allow.where(e.exists("dispatch", "d", e.eq(e.var("d.driver_id"), e.var("actor.id")))),
        ),
      },
    }),

    entity("TelemetryReading", {
      fields: {
        vehicle_id: f.ref("Vehicle").onDelete("cascade"),
        recorded_at: f.timestamp(),
        latitude: f.float().min(-90).max(90),
        longitude: f.float().min(-180).max(180),
        speed_kph: f.float().min(0),
        fuel_pct: f.float().min(0).max(100),
        snapshot: f.json(),
      },
      invariants: {
        speed_non_negative: e.gte(e.var("row.speed_kph"), e.lit(0)),
        fuel_pct_range: e.and(
          e.gte(e.var("row.fuel_pct"), e.lit(0)),
          e.lte(e.var("row.fuel_pct"), e.lit(100)),
        ),
      },
      visibility: {
        row: allow.any(
          allow.role("admin", "dispatcher", "mechanic", "safety_auditor"),
          allow.actorKind("service", "agent"),
        ),
      },
    }),

    entity("IncidentReport", {
      fields: {
        incident_code: f.string().unique().length(3, 40),
        vehicle_id: f.ref("Vehicle").onDelete("restrict"),
        dispatch_id: f.ref("Dispatch").onDelete("set_null").nullable(),
        reported_by_id: f.ref("User").onDelete("restrict"),
        severity_id: f.choice("incident_severity"),
        status: f.ref("IncidentStatus").default("open"),
        title: f.string().length(3, 160),
        description: f.string().length(3, 2000),
        location_json: f.json().nullable(),
        internal_liability_note: f.string().length(0, 2000).nullable(),
      },
      visibility: {
        row: allow.any(
          allow.role("admin", "dispatcher", "mechanic", "safety_auditor"),
          allow.actorKind("agent"),
          allow.owner("reported_by_id"),
        ),
        fields: {
          internal_liability_note: allow.role("admin", "safety_auditor"),
        },
      },
    }),

    entity("MaintenanceTicket", {
      fields: {
        ticket_code: f.string().unique().length(3, 40),
        vehicle_id: f.ref("Vehicle").onDelete("restrict"),
        assigned_mechanic_id: f.ref("User").onDelete("set_null").nullable(),
        category_id: f.choice("maintenance_category"),
        status: f.ref("MaintenanceStatus").default("scheduled"),
        summary: f.string().length(3, 500),
        cost_cents: f.int().min(0).default(0),
        completed_at: f.timestamp().nullable(),
      },
      invariants: {
        cost_non_negative: e.gte(e.var("row.cost_cents"), e.lit(0)),
      },
      visibility: {
        row: allow.any(
          allow.role("admin", "dispatcher", "mechanic", "safety_auditor"),
          allow.actorKind("agent"),
        ),
        fields: {
          cost_cents: allow.role("admin", "mechanic", "safety_auditor"),
        },
      },
    }),

    entity("SafetyInspection", {
      fields: {
        vehicle_id: f.ref("Vehicle").onDelete("restrict"),
        inspector_id: f.ref("User").onDelete("restrict"),
        outcome: f.ref("InspectionOutcome"),
        score: f.int().min(0).max(100),
        findings_json: f.json().nullable(),
        inspected_at: f.timestamp(),
      },
      invariants: {
        score_range: e.and(
          e.gte(e.var("row.score"), e.lit(0)),
          e.lte(e.var("row.score"), e.lit(100)),
        ),
      },
      visibility: {
        row: allow.role("admin", "dispatcher", "mechanic", "safety_auditor"),
      },
    }),

    entity("GeofenceAlert", {
      fields: {
        vehicle_id: f.ref("Vehicle").onDelete("cascade"),
        depot_id: f.ref("Depot").onDelete("set_null").nullable(),
        alert_type: f.string().length(2, 64),
        payload: f.json(),
        acknowledged: f.bool().default(false),
      },
      visibility: {
        row: allow.any(
          allow.role("admin", "dispatcher", "safety_auditor"),
          allow.actorKind("service", "agent"),
        ),
      },
    }),
  ],

  ports: [
    port("GpsTelemetryPort", {
      methods: {
        verifyGeofence: {
          input: {
            vin: f.string(),
            latitude: f.float(),
            longitude: f.float(),
            depot_code: f.string().optional(),
          },
          output: {
            inside_geofence: f.bool(),
            nearest_depot_code: f.string().nullable(),
            distance_km: f.float(),
          },
        },
      },
    }),
    port("SmsAlertPort", {
      methods: {
        sendIncidentAlert: {
          input: {
            incident_code: f.string(),
            severity_label: f.string(),
            message: f.string(),
          },
          output: {
            delivered: f.bool(),
            provider_message_id: f.string(),
          },
        },
      },
    }),
  ],

  events: [
    event("DispatchCreated", {
      payload: {
        dispatch_id: f.uuid(),
        shipment_code: f.string(),
        origin_depot_id: f.uuid(),
        destination_depot_id: f.uuid(),
        cargo_class_id: f.uuid(),
      },
    }),
    event("DispatchAssigned", {
      payload: {
        dispatch_id: f.uuid(),
        shipment_code: f.string(),
        vehicle_id: f.uuid(),
        driver_id: f.uuid(),
      },
    }),
    event("DispatchCancelled", {
      payload: {
        dispatch_id: f.uuid(),
        shipment_code: f.string(),
        reason: f.string(),
      },
    }),
    event("TelemetryIngested", {
      payload: {
        reading_id: f.uuid(),
        vehicle_id: f.uuid(),
        vin: f.string(),
        outside_geofence: f.bool(),
      },
    }),
    event("IncidentReported", {
      payload: {
        incident_id: f.uuid(),
        incident_code: f.string(),
        vehicle_id: f.uuid(),
        severity_id: f.uuid(),
        alert_sent: f.bool(),
      },
    }),
    event("VehicleDecommissioned", {
      payload: {
        vehicle_id: f.uuid(),
        vin: f.string(),
        reason: f.string(),
      },
    }),
    event("MaintenanceCompleted", {
      payload: {
        ticket_id: f.uuid(),
        ticket_code: f.string(),
        vehicle_id: f.uuid(),
      },
    }),
  ],

  views: [
    view("listDepots", {
      from: "Depot",
      clients: ["dispatch_web", "driver_mobile", "telematics_service", "ops_agent"],
      access: allow.any(allow.authenticated(), allow.actorKind("service", "agent")),
      fields: [
        "id",
        "code",
        "name",
        "region",
        "parent_depot_id",
        "active",
        "latitude",
        "longitude",
        "created_at",
      ],
      params: {
        region: f.string().optional(),
        active: f.bool().optional(),
        code_prefix: f.string().optional(),
        search: f.string().optional(),
      },
      where: [
        { field: "region", op: "eq", param: "region", optional: true },
        { field: "active", op: "eq", param: "active", optional: true },
        { field: "code", op: "starts_with", param: "code_prefix", optional: true },
        { field: "name", op: "contains", param: "search", optional: true },
      ],
      include: {
        parent_depot: { fields: ["id", "code", "name", "region"] },
        child_depots: {
          fields: ["id", "code", "name", "region", "active"],
          limit: 25,
          sort_by: [{ field: "code", dir: "asc" }],
        },
      },
      sort_by: ["code", "name", "region", "created_at"],
    }),

    view("listVehicles", {
      from: "Vehicle",
      clients: ["dispatch_web", "driver_mobile", "telematics_service", "ops_agent"],
      access: allow.any(allow.authenticated(), allow.actorKind("service", "agent")),
      fields: [
        "id",
        "vin",
        "plate_number",
        "model",
        "home_depot_id",
        "status",
        "odometer_km",
        "capacity_kg",
        "last_telemetry_snapshot",
        "internal_cost_cents",
        "version",
        "created_at",
      ],
      params: {
        status: f.ref("VehicleStatus").optional(),
        home_depot_id: f.uuid().optional(),
        vin_prefix: f.string().optional(),
        model_search: f.string().optional(),
      },
      where: [
        { field: "status", op: "eq", param: "status", optional: true },
        { field: "home_depot_id", op: "eq", param: "home_depot_id", optional: true },
        { field: "vin", op: "starts_with", param: "vin_prefix", optional: true },
        { field: "model", op: "contains", param: "model_search", optional: true },
      ],
      include: {
        home_depot: { fields: ["id", "code", "name", "region"] },
        maintenance_tickets: {
          fields: ["id", "ticket_code", "status", "summary", "created_at"],
          limit: 10,
          sort_by: [{ field: "created_at", dir: "desc" }],
        },
      },
      sort_by: ["vin", "plate_number", "odometer_km", "status", "created_at"],
    }),

    view("listDispatches", {
      from: "Dispatch",
      clients: ["dispatch_web", "driver_mobile", "telematics_service", "ops_agent"],
      access: allow.any(allow.authenticated(), allow.actorKind("service", "agent")),
      fields: [
        "id",
        "shipment_code",
        "origin_depot_id",
        "destination_depot_id",
        "vehicle_id",
        "driver_id",
        "cargo_class_id",
        "weight_kg",
        "status",
        "notes",
        "scheduled_departure_at",
        "delivered_at",
        "version",
        "created_at",
      ],
      params: {
        status: f.ref("DispatchStatus").optional(),
        cargo_class_id: f.uuid().optional(),
        origin_depot_id: f.uuid().optional(),
        destination_depot_id: f.uuid().optional(),
        shipment_search: f.string().optional(),
      },
      where: [
        { field: "status", op: "eq", param: "status", optional: true },
        { field: "cargo_class_id", op: "eq", param: "cargo_class_id", optional: true },
        { field: "origin_depot_id", op: "eq", param: "origin_depot_id", optional: true },
        { field: "destination_depot_id", op: "eq", param: "destination_depot_id", optional: true },
        { field: "shipment_code", op: "contains", param: "shipment_search", optional: true },
      ],
      include: {
        origin_depot: { fields: ["id", "code", "name", "region"] },
        destination_depot: { fields: ["id", "code", "name", "region"] },
        vehicle: { fields: ["id", "vin", "plate_number", "model", "status"] },
        driver: { fields: ["id", "name", "role"] },
        cargo_class: { fields: ["id", "label", "active"] },
        events: {
          fields: ["id", "event_type", "summary", "metadata_json", "created_at"],
          limit: 20,
          sort_by: [{ field: "created_at", dir: "asc" }],
        },
      },
      sort_by: ["shipment_code", "status", "scheduled_departure_at", "created_at"],
    }),

    view("listTelemetry", {
      from: "TelemetryReading",
      clients: ["dispatch_web", "telematics_service", "ops_agent"],
      access: allow.any(
        allow.role("admin", "dispatcher", "mechanic", "safety_auditor"),
        allow.actorKind("service", "agent"),
      ),
      fields: [
        "id",
        "vehicle_id",
        "recorded_at",
        "latitude",
        "longitude",
        "speed_kph",
        "fuel_pct",
        "snapshot",
        "created_at",
      ],
      params: {
        vehicle_id: f.uuid().optional(),
      },
      where: [{ field: "vehicle_id", op: "eq", param: "vehicle_id", optional: true }],
      include: {
        vehicle: { fields: ["id", "vin", "plate_number", "status"] },
      },
      sort_by: ["recorded_at", "speed_kph", "fuel_pct", "created_at"],
    }),

    view("listIncidents", {
      from: "IncidentReport",
      clients: ["dispatch_web", "driver_mobile", "ops_agent"],
      access: allow.any(allow.authenticated(), allow.actorKind("agent")),
      fields: [
        "id",
        "incident_code",
        "vehicle_id",
        "dispatch_id",
        "reported_by_id",
        "severity_id",
        "status",
        "title",
        "description",
        "location_json",
        "internal_liability_note",
        "created_at",
      ],
      params: {
        status: f.ref("IncidentStatus").optional(),
        severity_id: f.uuid().optional(),
        vehicle_id: f.uuid().optional(),
      },
      where: [
        { field: "status", op: "eq", param: "status", optional: true },
        { field: "severity_id", op: "eq", param: "severity_id", optional: true },
        { field: "vehicle_id", op: "eq", param: "vehicle_id", optional: true },
      ],
      include: {
        vehicle: { fields: ["id", "vin", "plate_number", "status"] },
        dispatch: { fields: ["id", "shipment_code", "status"] },
        severity: { fields: ["id", "label", "active"] },
        reported_by: { fields: ["id", "name", "role"] },
      },
      sort_by: ["incident_code", "status", "created_at"],
    }),

    view("listMaintenanceTickets", {
      from: "MaintenanceTicket",
      clients: ["dispatch_web", "ops_agent"],
      access: allow.any(
        allow.role("admin", "dispatcher", "mechanic", "safety_auditor"),
        allow.actorKind("agent"),
      ),
      fields: [
        "id",
        "ticket_code",
        "vehicle_id",
        "assigned_mechanic_id",
        "category_id",
        "status",
        "summary",
        "cost_cents",
        "completed_at",
        "version",
        "created_at",
      ],
      params: {
        status: f.ref("MaintenanceStatus").optional(),
        vehicle_id: f.uuid().optional(),
        category_id: f.uuid().optional(),
      },
      where: [
        { field: "status", op: "eq", param: "status", optional: true },
        { field: "vehicle_id", op: "eq", param: "vehicle_id", optional: true },
        { field: "category_id", op: "eq", param: "category_id", optional: true },
      ],
      include: {
        vehicle: { fields: ["id", "vin", "plate_number", "status"] },
        category: { fields: ["id", "label", "active"] },
        assigned_mechanic: { fields: ["id", "name", "role"] },
      },
      sort_by: ["ticket_code", "status", "created_at"],
    }),

    view("listSafetyInspections", {
      from: "SafetyInspection",
      clients: ["dispatch_web"],
      access: allow.role("admin", "dispatcher", "mechanic", "safety_auditor"),
      fields: [
        "id",
        "vehicle_id",
        "inspector_id",
        "outcome",
        "score",
        "findings_json",
        "inspected_at",
        "created_at",
      ],
      params: {
        vehicle_id: f.uuid().optional(),
        outcome: f.ref("InspectionOutcome").optional(),
      },
      where: [
        { field: "vehicle_id", op: "eq", param: "vehicle_id", optional: true },
        { field: "outcome", op: "eq", param: "outcome", optional: true },
      ],
      include: {
        vehicle: { fields: ["id", "vin", "plate_number", "status"] },
        inspector: { fields: ["id", "name", "role"] },
      },
      sort_by: ["inspected_at", "score", "created_at"],
    }),

    view("listGeofenceAlerts", {
      from: "GeofenceAlert",
      clients: ["dispatch_web", "telematics_service", "ops_agent"],
      access: allow.any(
        allow.role("admin", "dispatcher", "safety_auditor"),
        allow.actorKind("service", "agent"),
      ),
      fields: [
        "id",
        "vehicle_id",
        "depot_id",
        "alert_type",
        "payload",
        "acknowledged",
        "created_at",
      ],
      params: {
        vehicle_id: f.uuid().optional(),
        acknowledged: f.bool().optional(),
      },
      where: [
        { field: "vehicle_id", op: "eq", param: "vehicle_id", optional: true },
        { field: "acknowledged", op: "eq", param: "acknowledged", optional: true },
      ],
      include: {
        vehicle: { fields: ["id", "vin", "plate_number", "status"] },
        depot: { fields: ["id", "code", "name", "region"] },
      },
      sort_by: ["created_at", "alert_type"],
    }),
  ],

  commands: [
    command("createDepot", {
      clients: ["dispatch_web"],
      idempotency: "optional",
      access: {
        permit: [allow.role("admin", "dispatcher")],
        forbid: [forbid.role("safety_auditor")],
      },
      reads: ["Depot"],
      writes: ["Depot"],
      errors: {
        DepotCodeExists: 409,
        ParentDepotNotFound: 404,
      },
      input: {
        code: f.string().length(2, 32),
        name: f.string().length(2, 120),
        region: f.string().length(2, 64),
        parent_depot_id: f.uuid().optional().nullable(),
        latitude: f.float().min(-90).max(90),
        longitude: f.float().min(-180).max(180),
      },
      output: {
        id: f.uuid(),
        code: f.string(),
        parent_depot_id: f.uuid().nullable(),
      },
    }),

    command("registerVehicle", {
      clients: ["dispatch_web"],
      idempotency: "optional",
      access: {
        permit: [allow.role("admin", "dispatcher")],
        forbid: [forbid.role("safety_auditor")],
      },
      reads: ["Depot", "Vehicle"],
      writes: ["Vehicle"],
      errors: {
        DepotNotFound: 404,
        VehicleAlreadyExists: 409,
      },
      input: {
        vin: f.string().length(5, 32),
        plate_number: f.string().length(2, 24),
        model: f.string().length(2, 120),
        home_depot_id: f.uuid(),
        capacity_kg: f.int().min(1),
        odometer_km: f.int().min(0).default(0),
        internal_cost_cents: f.int().min(0).default(0),
      },
      output: {
        id: f.uuid(),
        vin: f.string(),
        status: f.ref("VehicleStatus"),
      },
    }),

    command("updateVehicle", {
      clients: ["dispatch_web"],
      idempotency: "optional",
      target: {
        name: "target",
        entity: "Vehicle",
        field: "vin",
        by: "vin",
        optimistic_lock_param: "expected_version",
        not_found_error: "VehicleNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.role("admin", "dispatcher", "mechanic")],
        forbid: [
          forbid.role("safety_auditor"),
          forbid.where(e.eq(e.var("target.status"), e.lit("decommissioned"))),
        ],
      },
      reads: ["Vehicle", "Depot"],
      writes: ["Vehicle"],
      errors: {
        VehicleNotFound: 404,
        VersionConflict: 409,
        DepotNotFound: 404,
      },
      input: {
        vin: f.string(),
        expected_version: f.int(),
        model: f.string().length(2, 120).optional(),
        home_depot_id: f.uuid().optional(),
        odometer_km: f.int().min(0).optional(),
      },
      output: {
        id: f.uuid(),
        vin: f.string(),
        version: f.int(),
      },
    }),

    command("decommissionVehicle", {
      clients: ["dispatch_web"],
      idempotency: "required",
      target: {
        name: "target",
        entity: "Vehicle",
        field: "vin",
        by: "vin",
        optimistic_lock_param: "expected_version",
        not_found_error: "VehicleNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.role("admin")],
        forbid: [
          forbid.role("safety_auditor"),
          forbid.where(e.eq(e.var("target.status"), e.lit("decommissioned"))),
        ],
      },
      reads: ["Vehicle"],
      writes: ["Vehicle"],
      emits: ["VehicleDecommissioned"],
      errors: {
        VehicleNotFound: 404,
        VersionConflict: 409,
      },
      input: {
        vin: f.string(),
        expected_version: f.int(),
        reason: f.string().length(3, 500),
      },
      output: {
        id: f.uuid(),
        vin: f.string(),
        status: f.ref("VehicleStatus"),
      },
    }),

    command("createDispatch", {
      clients: ["dispatch_web"],
      idempotency: "optional",
      access: {
        permit: [allow.role("admin", "dispatcher")],
        forbid: [forbid.role("safety_auditor")],
      },
      reads: ["Depot", "Dispatch"],
      writes: ["Dispatch", "DispatchEventLog"],
      emits: ["DispatchCreated"],
      errors: {
        DepotNotFound: 404,
        SameDepot: 422,
        ShipmentCodeExists: 409,
      },
      input: {
        shipment_code: f.string().length(3, 40),
        origin_depot_id: f.uuid(),
        destination_depot_id: f.uuid(),
        cargo_class_id: f.choice("cargo_class"),
        weight_kg: f.int().min(1),
        notes: f.string().length(0, 1000).optional().nullable(),
        scheduled_departure_at: f.timestamp().optional().nullable(),
      },
      output: {
        id: f.uuid(),
        shipment_code: f.string(),
        status: f.ref("DispatchStatus"),
      },
    }),

    command("assignDispatch", {
      clients: ["dispatch_web"],
      idempotency: "required",
      target: {
        name: "target",
        entity: "Dispatch",
        field: "shipment_code",
        by: "shipment_code",
        optimistic_lock_param: "expected_version",
        not_found_error: "DispatchNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.role("admin", "dispatcher")],
        forbid: [
          forbid.role("safety_auditor"),
          forbid.where(e.eq(e.var("target.status"), e.lit("cancelled"))),
          forbid.where(e.eq(e.var("target.status"), e.lit("delivered"))),
        ],
      },
      reads: ["Dispatch", "Vehicle", "User"],
      writes: ["Dispatch", "Vehicle", "DispatchEventLog"],
      emits: ["DispatchAssigned"],
      errors: {
        DispatchNotFound: 404,
        VersionConflict: 409,
        VehicleNotFound: 404,
        VehicleDecommissioned: 409,
        VehicleUnavailable: 409,
        VehicleOverCapacity: 422,
        DriverNotFound: 404,
        DriverUnavailable: 409,
      },
      input: {
        shipment_code: f.string(),
        expected_version: f.int(),
        vehicle_id: f.uuid(),
        driver_id: f.uuid(),
      },
      output: {
        id: f.uuid(),
        shipment_code: f.string(),
        status: f.ref("DispatchStatus"),
        vehicle_id: f.uuid(),
        driver_id: f.uuid(),
      },
    }),

    command("cancelDispatch", {
      clients: ["dispatch_web", "ops_agent"],
      idempotency: "required",
      target: {
        name: "target",
        entity: "Dispatch",
        field: "shipment_code",
        by: "shipment_code",
        optimistic_lock_param: "expected_version",
        not_found_error: "DispatchNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.role("admin", "dispatcher"), allow.actorKind("agent")],
        forbid: [
          forbid.role("safety_auditor"),
          forbid.where(e.eq(e.var("target.status"), e.lit("cancelled"))),
          forbid.where(e.eq(e.var("target.status"), e.lit("delivered"))),
        ],
      },
      reads: ["Dispatch", "Vehicle"],
      writes: ["Dispatch", "Vehicle", "DispatchEventLog"],
      emits: ["DispatchCancelled"],
      errors: {
        DispatchNotFound: 404,
        VersionConflict: 409,
      },
      input: {
        shipment_code: f.string(),
        expected_version: f.int(),
        reason: f.string().length(3, 500),
      },
      output: {
        id: f.uuid(),
        shipment_code: f.string(),
        status: f.ref("DispatchStatus"),
      },
    }),

    command("completeDispatch", {
      clients: ["dispatch_web", "driver_mobile"],
      idempotency: "required",
      target: {
        name: "target",
        entity: "Dispatch",
        field: "shipment_code",
        by: "shipment_code",
        optimistic_lock_param: "expected_version",
        not_found_error: "DispatchNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [
          allow.role("admin", "dispatcher"),
          allow.where(e.eq(e.var("target.driver_id"), e.var("actor.id"))),
        ],
        forbid: [
          forbid.role("safety_auditor"),
          forbid.where(e.eq(e.var("target.status"), e.lit("cancelled"))),
          forbid.where(e.eq(e.var("target.status"), e.lit("delivered"))),
        ],
      },
      reads: ["Dispatch", "Vehicle"],
      writes: ["Dispatch", "Vehicle", "DispatchEventLog"],
      errors: {
        DispatchNotFound: 404,
        VersionConflict: 409,
      },
      input: {
        shipment_code: f.string(),
        expected_version: f.int(),
        delivery_notes: f.string().length(0, 500).optional(),
      },
      output: {
        id: f.uuid(),
        shipment_code: f.string(),
        status: f.ref("DispatchStatus"),
      },
    }),

    command("ingestTelemetry", {
      clients: ["telematics_service", "dispatch_web"],
      idempotency: "required",
      cache_domain_errors: true,
      target: {
        name: "target",
        entity: "Vehicle",
        field: "vin",
        by: "vin",
        not_found_error: "VehicleNotFound",
      },
      access: {
        permit: [allow.actorKind("service"), allow.role("admin", "dispatcher")],
        forbid: [
          forbid.role("safety_auditor"),
          forbid.where(e.eq(e.var("target.status"), e.lit("decommissioned"))),
        ],
      },
      reads: ["Vehicle", "Depot"],
      writes: ["TelemetryReading", "Vehicle", "GeofenceAlert"],
      emits: ["TelemetryIngested"],
      uses_ports: ["GpsTelemetryPort"],
      errors: {
        VehicleNotFound: 404,
        OdometerRegression: 422,
      },
      input: {
        vin: f.string(),
        recorded_at: f.timestamp(),
        latitude: f.float().min(-90).max(90),
        longitude: f.float().min(-180).max(180),
        speed_kph: f.float().min(0),
        fuel_pct: f.float().min(0).max(100),
        odometer_km: f.int().min(0),
        snapshot: f.json(),
        check_depot_code: f.string().optional(),
      },
      output: {
        reading_id: f.uuid(),
        vehicle_id: f.uuid(),
        outside_geofence: f.bool(),
        alert_id: f.uuid().nullable(),
      },
    }),

    command("reportIncident", {
      clients: ["dispatch_web", "driver_mobile", "ops_agent"],
      idempotency: "optional",
      access: {
        permit: [allow.role("driver", "dispatcher", "mechanic", "admin"), allow.actorKind("agent")],
        forbid: [forbid.role("safety_auditor")],
      },
      reads: ["Vehicle", "Dispatch", "IncidentReport"],
      writes: ["IncidentReport"],
      emits: ["IncidentReported"],
      uses_ports: ["SmsAlertPort"],
      errors: {
        VehicleNotFound: 404,
        DispatchNotFound: 404,
      },
      input: {
        incident_code: f.string().length(3, 40),
        vehicle_id: f.uuid(),
        dispatch_id: f.uuid().optional().nullable(),
        severity_id: f.choice("incident_severity"),
        title: f.string().length(3, 160),
        description: f.string().length(3, 2000),
        location_json: f.json().optional().nullable(),
        send_sms_alert: f.bool().default(false),
      },
      output: {
        id: f.uuid(),
        incident_code: f.string(),
        status: f.ref("IncidentStatus"),
        alert_sent: f.bool(),
      },
    }),

    command("createMaintenanceTicket", {
      clients: ["dispatch_web"],
      idempotency: "optional",
      access: {
        permit: [allow.role("admin", "dispatcher", "mechanic")],
        forbid: [forbid.role("safety_auditor")],
      },
      reads: ["Vehicle", "MaintenanceTicket"],
      writes: ["MaintenanceTicket", "Vehicle"],
      errors: {
        VehicleNotFound: 404,
        VehicleDecommissioned: 409,
      },
      input: {
        ticket_code: f.string().length(3, 40),
        vehicle_id: f.uuid(),
        category_id: f.choice("maintenance_category"),
        assigned_mechanic_id: f.uuid().optional().nullable(),
        summary: f.string().length(3, 500),
        cost_cents: f.int().min(0).default(0),
      },
      output: {
        id: f.uuid(),
        ticket_code: f.string(),
        status: f.ref("MaintenanceStatus"),
      },
    }),

    command("completeMaintenanceTicket", {
      clients: ["dispatch_web"],
      idempotency: "required",
      target: {
        name: "target",
        entity: "MaintenanceTicket",
        field: "ticket_code",
        by: "ticket_code",
        optimistic_lock_param: "expected_version",
        not_found_error: "TicketNotFound",
        conflict_error: "VersionConflict",
      },
      access: {
        permit: [allow.role("mechanic", "admin")],
        forbid: [
          forbid.role("safety_auditor"),
          forbid.where(e.eq(e.var("target.status"), e.lit("completed"))),
          forbid.where(e.eq(e.var("target.status"), e.lit("cancelled"))),
        ],
      },
      reads: ["MaintenanceTicket", "Vehicle"],
      writes: ["MaintenanceTicket", "Vehicle"],
      emits: ["MaintenanceCompleted"],
      errors: {
        TicketNotFound: 404,
        VersionConflict: 409,
      },
      input: {
        ticket_code: f.string(),
        expected_version: f.int(),
        final_cost_cents: f.int().min(0).optional(),
      },
      output: {
        id: f.uuid(),
        ticket_code: f.string(),
        status: f.ref("MaintenanceStatus"),
      },
    }),
  ],
});
