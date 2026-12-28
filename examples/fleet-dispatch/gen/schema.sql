-- AUTO-GENERATED srv/1 SQLite DDL for Fleet Dispatch (fleet_dispatch v1.0.0)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" INTEGER NOT NULL DEFAULT 1,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  UNIQUE ("set_key", "key")
);

CREATE TABLE IF NOT EXISTS "_srv_idempotency" (
  "actor_id" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "idem_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "response_status" INTEGER,
  "response_body" TEXT,
  "invalidates_json" TEXT,
  "created_at" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);

CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "event_name" TEXT NOT NULL,
  "payload_json" TEXT NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TEXT NOT NULL,
  "processed_at" TEXT
);

CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at");

CREATE TABLE IF NOT EXISTS "user" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "email" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'driver',
  CHECK ("role" IN ('driver', 'dispatcher', 'mechanic', 'safety_auditor', 'admin'))
);

CREATE TABLE IF NOT EXISTS "depot" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "region" TEXT NOT NULL,
  "parent_depot_id" TEXT,
  "active" INTEGER NOT NULL DEFAULT 1,
  "latitude" REAL NOT NULL,
  "longitude" REAL NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("parent_depot_id") REFERENCES "depot"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_depot_created_by_id" ON "depot" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_depot_parent_depot_id" ON "depot" ("parent_depot_id");

CREATE TABLE IF NOT EXISTS "vehicle" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "vin" TEXT NOT NULL UNIQUE,
  "plate_number" TEXT NOT NULL UNIQUE,
  "model" TEXT NOT NULL,
  "home_depot_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'available',
  "odometer_km" INTEGER NOT NULL DEFAULT 0,
  "capacity_kg" INTEGER NOT NULL,
  "last_telemetry_snapshot" TEXT,
  "internal_cost_cents" INTEGER NOT NULL DEFAULT 0,
  CHECK ("status" IN ('available', 'in_transit', 'maintenance', 'decommissioned')),
  CONSTRAINT "chk_vehicle_capacity_positive" CHECK (("capacity_kg" > 0)),
  CONSTRAINT "chk_vehicle_odometer_non_negative" CHECK (("odometer_km" >= 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("home_depot_id") REFERENCES "depot"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_vehicle_created_by_id" ON "vehicle" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_vehicle_home_depot_id" ON "vehicle" ("home_depot_id");

CREATE TABLE IF NOT EXISTS "dispatch" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "shipment_code" TEXT NOT NULL UNIQUE,
  "origin_depot_id" TEXT NOT NULL,
  "destination_depot_id" TEXT NOT NULL,
  "vehicle_id" TEXT,
  "driver_id" TEXT,
  "cargo_class_id" TEXT NOT NULL,
  "weight_kg" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT,
  "scheduled_departure_at" TEXT,
  "delivered_at" TEXT,
  CHECK ("status" IN ('draft', 'assigned', 'in_transit', 'delivered', 'cancelled')),
  CONSTRAINT "chk_dispatch_distinct_depots" CHECK (("origin_depot_id" <> "destination_depot_id")),
  CONSTRAINT "chk_dispatch_weight_positive" CHECK (("weight_kg" > 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("origin_depot_id") REFERENCES "depot"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("destination_depot_id") REFERENCES "depot"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicle"("id") ON DELETE SET NULL,
  FOREIGN KEY ("driver_id") REFERENCES "user"("id") ON DELETE SET NULL,
  FOREIGN KEY ("cargo_class_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_dispatch_created_by_id" ON "dispatch" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_dispatch_origin_depot_id" ON "dispatch" ("origin_depot_id");
CREATE INDEX IF NOT EXISTS "idx_dispatch_destination_depot_id" ON "dispatch" ("destination_depot_id");
CREATE INDEX IF NOT EXISTS "idx_dispatch_vehicle_id" ON "dispatch" ("vehicle_id");
CREATE INDEX IF NOT EXISTS "idx_dispatch_driver_id" ON "dispatch" ("driver_id");
CREATE INDEX IF NOT EXISTS "idx_dispatch_cargo_class_id" ON "dispatch" ("cargo_class_id");

CREATE TABLE IF NOT EXISTS "dispatch_event_log" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "dispatch_id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "metadata_json" TEXT,
  "recorded_by_id" TEXT,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("dispatch_id") REFERENCES "dispatch"("id") ON DELETE CASCADE,
  FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_dispatch_event_log_created_by_id" ON "dispatch_event_log" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_dispatch_event_log_dispatch_id" ON "dispatch_event_log" ("dispatch_id");
CREATE INDEX IF NOT EXISTS "idx_dispatch_event_log_recorded_by_id" ON "dispatch_event_log" ("recorded_by_id");

CREATE TABLE IF NOT EXISTS "driver_profile" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL UNIQUE,
  "license_number" TEXT NOT NULL UNIQUE,
  "home_depot_id" TEXT NOT NULL,
  "duty_status" TEXT NOT NULL DEFAULT 'off_duty',
  "max_payload_kg" INTEGER NOT NULL,
  "certifications_json" TEXT,
  CHECK ("duty_status" IN ('off_duty', 'available', 'on_route')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE,
  FOREIGN KEY ("home_depot_id") REFERENCES "depot"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_driver_profile_created_by_id" ON "driver_profile" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_driver_profile_user_id" ON "driver_profile" ("user_id");
CREATE INDEX IF NOT EXISTS "idx_driver_profile_home_depot_id" ON "driver_profile" ("home_depot_id");

CREATE TABLE IF NOT EXISTS "geofence_alert" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "vehicle_id" TEXT NOT NULL,
  "depot_id" TEXT,
  "alert_type" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "acknowledged" INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicle"("id") ON DELETE CASCADE,
  FOREIGN KEY ("depot_id") REFERENCES "depot"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_geofence_alert_created_by_id" ON "geofence_alert" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_geofence_alert_vehicle_id" ON "geofence_alert" ("vehicle_id");
CREATE INDEX IF NOT EXISTS "idx_geofence_alert_depot_id" ON "geofence_alert" ("depot_id");

CREATE TABLE IF NOT EXISTS "incident_report" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "incident_code" TEXT NOT NULL UNIQUE,
  "vehicle_id" TEXT NOT NULL,
  "dispatch_id" TEXT,
  "reported_by_id" TEXT NOT NULL,
  "severity_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "location_json" TEXT,
  "internal_liability_note" TEXT,
  CHECK ("status" IN ('open', 'investigating', 'resolved')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicle"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("dispatch_id") REFERENCES "dispatch"("id") ON DELETE SET NULL,
  FOREIGN KEY ("reported_by_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("severity_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_incident_report_created_by_id" ON "incident_report" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_incident_report_vehicle_id" ON "incident_report" ("vehicle_id");
CREATE INDEX IF NOT EXISTS "idx_incident_report_dispatch_id" ON "incident_report" ("dispatch_id");
CREATE INDEX IF NOT EXISTS "idx_incident_report_reported_by_id" ON "incident_report" ("reported_by_id");
CREATE INDEX IF NOT EXISTS "idx_incident_report_severity_id" ON "incident_report" ("severity_id");

CREATE TABLE IF NOT EXISTS "maintenance_ticket" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "ticket_code" TEXT NOT NULL UNIQUE,
  "vehicle_id" TEXT NOT NULL,
  "assigned_mechanic_id" TEXT,
  "category_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "summary" TEXT NOT NULL,
  "cost_cents" INTEGER NOT NULL DEFAULT 0,
  "completed_at" TEXT,
  CHECK ("status" IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  CONSTRAINT "chk_maintenance_ticket_cost_non_negative" CHECK (("cost_cents" >= 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicle"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("assigned_mechanic_id") REFERENCES "user"("id") ON DELETE SET NULL,
  FOREIGN KEY ("category_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_maintenance_ticket_created_by_id" ON "maintenance_ticket" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_maintenance_ticket_vehicle_id" ON "maintenance_ticket" ("vehicle_id");
CREATE INDEX IF NOT EXISTS "idx_maintenance_ticket_assigned_mechanic_id" ON "maintenance_ticket" ("assigned_mechanic_id");
CREATE INDEX IF NOT EXISTS "idx_maintenance_ticket_category_id" ON "maintenance_ticket" ("category_id");

CREATE TABLE IF NOT EXISTS "safety_inspection" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "vehicle_id" TEXT NOT NULL,
  "inspector_id" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "findings_json" TEXT,
  "inspected_at" TEXT NOT NULL,
  CHECK ("outcome" IN ('pass', 'fail', 'conditional')),
  CONSTRAINT "chk_safety_inspection_score_range" CHECK ((("score" >= 0) AND ("score" <= 100))),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicle"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("inspector_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_safety_inspection_created_by_id" ON "safety_inspection" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_safety_inspection_vehicle_id" ON "safety_inspection" ("vehicle_id");
CREATE INDEX IF NOT EXISTS "idx_safety_inspection_inspector_id" ON "safety_inspection" ("inspector_id");

CREATE TABLE IF NOT EXISTS "telemetry_reading" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "vehicle_id" TEXT NOT NULL,
  "recorded_at" TEXT NOT NULL,
  "latitude" REAL NOT NULL,
  "longitude" REAL NOT NULL,
  "speed_kph" REAL NOT NULL,
  "fuel_pct" REAL NOT NULL,
  "snapshot" TEXT NOT NULL,
  CONSTRAINT "chk_telemetry_reading_fuel_pct_range" CHECK ((("fuel_pct" >= 0) AND ("fuel_pct" <= 100))),
  CONSTRAINT "chk_telemetry_reading_speed_non_negative" CHECK (("speed_kph" >= 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicle"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_telemetry_reading_created_by_id" ON "telemetry_reading" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_telemetry_reading_vehicle_id" ON "telemetry_reading" ("vehicle_id");
