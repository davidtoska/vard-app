import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runTestAuth } from "@srv/cli";
import { describe, expect, it } from "vitest";
import type { ServicePorts } from "../gen/handlers.js";
import { createTestHarness } from "../gen/testing.js";
import type {
  ListDepotsResponse,
  ListDispatchesResponse,
  ListGeofenceAlertsResponse,
  ListIncidentsResponse,
  ListTelemetryResponse,
  ListVehiclesResponse,
} from "../gen/types.js";
import { handlers } from "../src/handlers/index.js";

function createRecordingPorts(insideGeofence = true) {
  const gpsCalls: Array<{
    vin: string;
    latitude: number;
    longitude: number;
    depot_code?: string | null;
  }> = [];
  const smsCalls: Array<{
    incident_code: string;
    severity_label: string;
    message: string;
  }> = [];

  const ports: ServicePorts = {
    GpsTelemetryPort: {
      async verifyGeofence(input) {
        gpsCalls.push(input);
        return {
          inside_geofence: insideGeofence,
          nearest_depot_code: input.depot_code ?? null,
          distance_km: insideGeofence ? 1.2 : 48.7,
        };
      },
    },
    SmsAlertPort: {
      async sendIncidentAlert(input) {
        smsCalls.push(input);
        return {
          delivered: true,
          provider_message_id: `msg_${smsCalls.length}`,
        };
      },
    },
  };

  return { ports, gpsCalls, smsCalls };
}

async function setupFleet(options?: { insideGeofence?: boolean }) {
  const rec = createRecordingPorts(options?.insideGeofence ?? true);
  const harness = await createTestHarness({ handlers, ports: rec.ports });

  const adminUser = await harness.seedUser({
    email: "admin@fleet.test",
    name: "Alice Admin",
    role: "admin",
  });
  const dispatcherUser = await harness.seedUser({
    email: "dispatch@fleet.test",
    name: "Dana Dispatcher",
    role: "dispatcher",
  });
  const driverAUser = await harness.seedUser({
    email: "driver-a@fleet.test",
    name: "Aaron Driver",
    role: "driver",
  });
  const driverBUser = await harness.seedUser({
    email: "driver-b@fleet.test",
    name: "Beth Driver",
    role: "driver",
  });
  const mechanicUser = await harness.seedUser({
    email: "mechanic@fleet.test",
    name: "Max Mechanic",
    role: "mechanic",
  });
  const auditorUser = await harness.seedUser({
    email: "auditor@fleet.test",
    name: "Sam Auditor",
    role: "safety_auditor",
  });
  const serviceUser = await harness.seedUser({
    email: "telematics@fleet.test",
    name: "Telematics Bot",
    role: "driver",
  });
  const agentUser = await harness.seedUser({
    email: "ops-agent@fleet.test",
    name: "Ops Agent",
    role: "driver",
  });

  const admin = harness.asActor({
    id: adminUser.id,
    role: "admin",
    clientId: "dispatch_web",
  });
  const dispatcher = harness.asActor({
    id: dispatcherUser.id,
    role: "dispatcher",
    clientId: "dispatch_web",
  });
  const driverA = harness.asActor({
    id: driverAUser.id,
    role: "driver",
    clientId: "driver_mobile",
  });
  const driverB = harness.asActor({
    id: driverBUser.id,
    role: "driver",
    clientId: "driver_mobile",
  });
  const mechanic = harness.asActor({
    id: mechanicUser.id,
    role: "mechanic",
    clientId: "dispatch_web",
  });
  const auditor = harness.asActor({
    id: auditorUser.id,
    role: "safety_auditor",
    clientId: "dispatch_web",
  });
  const telematics = harness.asActor({
    id: serviceUser.id,
    role: "driver",
    kind: "service",
    authMethod: "api_key",
    clientId: "telematics_service",
  });
  const opsAgent = harness.asActor({
    id: agentUser.id,
    role: "driver",
    kind: "agent",
    authMethod: "api_key",
    clientId: "ops_agent",
  });

  const cargoRefrigerated = await harness.seedOption({
    set_key: "cargo_class",
    key: "refrigerated",
    label: "Refrigerated",
  });
  const cargoArchived = await harness.seedOption({
    set_key: "cargo_class",
    key: "legacy_hazmat",
    label: "Legacy Hazmat",
    active: false,
  });
  const severityHigh = await harness.seedOption({
    set_key: "incident_severity",
    key: "high",
    label: "High Severity",
  });
  const maintBrakes = await harness.seedOption({
    set_key: "maintenance_category",
    key: "brakes",
    label: "Brake Service",
  });

  return {
    harness,
    ...rec,
    users: { adminUser, dispatcherUser, driverAUser, driverBUser, mechanicUser, auditorUser },
    actors: { admin, dispatcher, driverA, driverB, mechanic, auditor, telematics, opsAgent },
    options: { cargoRefrigerated, cargoArchived, severityHigh, maintBrakes },
  };
}

type CmdEnvelope<T> = { data: T; meta: { command: string; invalidates: string[] } };

describe("fleet-dispatch E2E", () => {
  it("supports self-referencing depots with parent_depot and child_depots includes", async () => {
    const { harness, actors } = await setupFleet();
    try {
      const hubRes = await actors.dispatcher.command<
        CmdEnvelope<{ id: string; code: string; parent_depot_id: string | null }>
      >("createDepot", {
        code: "HUB-NW",
        name: "Northwest Hub",
        region: "west",
        latitude: 47.6062,
        longitude: -122.3321,
      });
      expect(hubRes.status).toBe(200);
      expect(hubRes.body.data.parent_depot_id).toBeNull();

      const spokeRes = await actors.dispatcher.command<
        CmdEnvelope<{ id: string; code: string; parent_depot_id: string | null }>
      >("createDepot", {
        code: "SPK-PDX",
        name: "Portland Spoke",
        region: "west",
        parent_depot_id: hubRes.body.data.id,
        latitude: 45.5152,
        longitude: -122.6784,
      });
      expect(spokeRes.status).toBe(200);
      expect(spokeRes.body.data.parent_depot_id).toBe(hubRes.body.data.id);

      const listRes = await actors.admin.view<ListDepotsResponse>("listDepots", {
        params: { region: "west" },
        sort_by: [{ field: "code", dir: "asc" }],
      });
      expect(listRes.status).toBe(200);
      expect(listRes.body.items).toHaveLength(2);

      const hub = listRes.body.items.find((d) => d.code === "HUB-NW")!;
      const spoke = listRes.body.items.find((d) => d.code === "SPK-PDX")!;
      expect(hub.parent_depot).toBeNull();
      expect(hub.child_depots.map((c) => c.code)).toEqual(["SPK-PDX"]);
      expect(spoke.parent_depot?.code).toBe("HUB-NW");

      const prefixRes = await actors.admin.view<ListDepotsResponse>("listDepots", {
        params: { code_prefix: "SPK-" },
      });
      expect(prefixRes.body.items.map((d) => d.code)).toEqual(["SPK-PDX"]);
    } finally {
      await harness.close();
    }
  });

  it("enforces distinct origin_depot_id != destination_depot_id invariant at handler and DB CHECK layers", async () => {
    const { harness, actors, options, users } = await setupFleet();
    try {
      const d1 = await actors.admin.command<CmdEnvelope<{ id: string }>>("createDepot", {
        code: "DEP-A",
        name: "Depot Alpha",
        region: "central",
        latitude: 41.8781,
        longitude: -87.6298,
      });
      expect(d1.status).toBe(200);

      const sameRes = await actors.dispatcher.command<{ code: string }>("createDispatch", {
        shipment_code: "SHP-SAME",
        origin_depot_id: d1.body.data.id,
        destination_depot_id: d1.body.data.id,
        cargo_class_id: options.cargoRefrigerated.id,
        weight_kg: 500,
      });
      expect(sameRes.status).toBe(422);
      expect(sameRes.body.code).toBe("SameDepot");

      // Prove DB CHECK constraint also blocks raw inserts directly
      const now = new Date().toISOString();
      await expect(
        harness.db.execute(
          `INSERT INTO "dispatch" ("id","created_at","updated_at","version","created_by_id","shipment_code","origin_depot_id","destination_depot_id","cargo_class_id","weight_kg","status") VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [
            "01950000-0000-7000-8000-000000000099",
            now,
            now,
            1,
            users.adminUser.id,
            "SHP-RAW",
            d1.body.data.id,
            d1.body.data.id,
            options.cargoRefrigerated.id,
            500,
            "draft",
          ],
        ),
      ).rejects.toThrow(/CHECK constraint failed/);
    } finally {
      await harness.close();
    }
  });

  it("supports target.field natural-key lookups, optimistic locking, and AuthZ-before-lock", async () => {
    const { harness, actors } = await setupFleet();
    try {
      const depot = await actors.admin.command<CmdEnvelope<{ id: string }>>("createDepot", {
        code: "DEP-V1",
        name: "Fleet Yard",
        region: "east",
        latitude: 40.7128,
        longitude: -74.006,
      });
      const veh = await actors.dispatcher.command<
        CmdEnvelope<{ id: string; vin: string; status: string }>
      >("registerVehicle", {
        vin: "1FTFW1E84MFA00001",
        plate_number: "FLT-101",
        model: "Volvo VNL",
        home_depot_id: depot.body.data.id,
        capacity_kg: 18000,
        odometer_km: 12000,
        internal_cost_cents: 9500000,
      });
      expect(veh.status).toBe(200);

      // Update by natural key VIN
      const upd = await actors.mechanic.command<
        CmdEnvelope<{ id: string; vin: string; version: number }>
      >("updateVehicle", {
        vin: "1FTFW1E84MFA00001",
        expected_version: 1,
        odometer_km: 12500,
      });
      expect(upd.status).toBe(200);
      expect(upd.body.data.version).toBe(2);

      // Stale version for authorized caller -> 409 VersionConflict
      const stale = await actors.mechanic.command<{ code: string }>("updateVehicle", {
        vin: "1FTFW1E84MFA00001",
        expected_version: 1,
        odometer_km: 13000,
      });
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe("VersionConflict");

      // Stale version for unauthorized safety_auditor -> 403 Forbidden (NOT 409!)
      const auditorStale = await actors.auditor.command<{ code: string }>("updateVehicle", {
        vin: "1FTFW1E84MFA00001",
        expected_version: 1,
        odometer_km: 13000,
      });
      expect(auditorStale.status).toBe(403);

      // Field-level visibility: driver omits internal_cost_cents, admin & auditor see it
      const driverView = await actors.driverA.view<ListVehiclesResponse>("listVehicles", {});
      expect(driverView.status).toBe(200);
      expect("internal_cost_cents" in driverView.body.items[0]!).toBe(false);

      const auditorView = await actors.auditor.view<ListVehiclesResponse>("listVehicles", {});
      expect(auditorView.status).toBe(200);
      expect(auditorView.body.items[0]!.internal_cost_cents).toBe(9500000);
    } finally {
      await harness.close();
    }
  });

  it("ingests json telemetry via service client, calls GpsTelemetryPort, caches domain errors, and emits outbox events", async () => {
    const { harness, actors, gpsCalls } = await setupFleet({ insideGeofence: false });
    try {
      const depot = await actors.admin.command<CmdEnvelope<{ id: string }>>("createDepot", {
        code: "DEP-GEO",
        name: "Geo Depot",
        region: "south",
        latitude: 30.2672,
        longitude: -97.7431,
      });
      await actors.dispatcher.command("registerVehicle", {
        vin: "1FTFW1E84MFA00002",
        plate_number: "FLT-202",
        model: "Freightliner Cascadia",
        home_depot_id: depot.body.data.id,
        capacity_kg: 20000,
        odometer_km: 5000,
      });

      const snapshot = {
        ecu_temp_c: 88.4,
        tire_pressure_psi: [100, 99, 101, 100],
        diagnostics: { dtc_codes: [], battery_v: 13.8 },
      };

      const ingestRes = await actors.telematics.command<
        CmdEnvelope<{
          reading_id: string;
          vehicle_id: string;
          outside_geofence: boolean;
          alert_id: string | null;
        }>
      >(
        "ingestTelemetry",
        {
          vin: "1FTFW1E84MFA00002",
          recorded_at: "2026-12-28T10:00:00.000Z",
          latitude: 31.1,
          longitude: -98.2,
          speed_kph: 92.5,
          fuel_pct: 64.2,
          odometer_km: 5120,
          snapshot,
          check_depot_code: "DEP-GEO",
        },
        { idempotencyKey: "tel-001" },
      );
      expect(ingestRes.status).toBe(200);
      expect(ingestRes.body.data.outside_geofence).toBe(true);
      expect(ingestRes.body.data.alert_id).toBeTruthy();
      expect(gpsCalls).toHaveLength(1);
      expect(gpsCalls[0]!.vin).toBe("1FTFW1E84MFA00002");

      // Idempotent replay does not call port twice
      const replayRes = await actors.telematics.command(
        "ingestTelemetry",
        {
          vin: "1FTFW1E84MFA00002",
          recorded_at: "2026-12-28T10:00:00.000Z",
          latitude: 31.1,
          longitude: -98.2,
          speed_kph: 92.5,
          fuel_pct: 64.2,
          odometer_km: 5120,
          snapshot,
          check_depot_code: "DEP-GEO",
        },
        { idempotencyKey: "tel-001" },
      );
      expect(replayRes.status).toBe(200);
      expect(replayRes.headers.get("idempotent-replayed")).toBe("true");
      expect(gpsCalls).toHaveLength(1);

      // JSON snapshot round-trips via views
      const telView = await actors.telematics.view<ListTelemetryResponse>("listTelemetry", {});
      expect(telView.status).toBe(200);
      expect(telView.body.items[0]!.snapshot).toEqual(snapshot);

      const vehView = await actors.admin.view<ListVehiclesResponse>("listVehicles", {
        params: { vin_prefix: "1FTFW1E84MFA00002" },
      });
      expect(vehView.body.items[0]!.last_telemetry_snapshot).toEqual(snapshot);

      const alerts = await actors.auditor.view<ListGeofenceAlertsResponse>(
        "listGeofenceAlerts",
        {},
      );
      expect(alerts.body.items).toHaveLength(1);
      expect(alerts.body.items[0]!.depot?.code).toBe("DEP-GEO");

      // cache_domain_errors: true caches OdometerRegression 422 on retry
      const badRes = await actors.telematics.command<{ code: string }>(
        "ingestTelemetry",
        {
          vin: "1FTFW1E84MFA00002",
          recorded_at: "2026-12-28T10:05:00.000Z",
          latitude: 31.1,
          longitude: -98.2,
          speed_kph: 0,
          fuel_pct: 63.9,
          odometer_km: 4000,
          snapshot,
        },
        { idempotencyKey: "tel-bad-001" },
      );
      expect(badRes.status).toBe(422);
      expect(badRes.body.code).toBe("OdometerRegression");

      const badReplay = await actors.telematics.command<{ code: string }>(
        "ingestTelemetry",
        {
          vin: "1FTFW1E84MFA00002",
          recorded_at: "2026-12-28T10:05:00.000Z",
          latitude: 31.1,
          longitude: -98.2,
          speed_kph: 0,
          fuel_pct: 63.9,
          odometer_km: 4000,
          snapshot,
        },
        { idempotencyKey: "tel-bad-001" },
      );
      expect(badReplay.status).toBe(422);
      expect(badReplay.headers.get("idempotent-replayed")).toBe("true");
      expect(badReplay.body.code).toBe("OdometerRegression");

      const outbox = await harness.getOutbox();
      expect(outbox.map((e) => e.event_name)).toContain("TelemetryIngested");
    } finally {
      await harness.close();
    }
  });

  it("enforces choice_sets archiving, Cedar forbid on decommissioned vehicles/cancelled dispatches, BOLA, and SMS port", async () => {
    const { harness, actors, options, users, smsCalls } = await setupFleet();
    try {
      const origin = await actors.admin.command<CmdEnvelope<{ id: string }>>("createDepot", {
        code: "DEP-O",
        name: "Origin Depot",
        region: "west",
        latitude: 34.0522,
        longitude: -118.2437,
      });
      const dest = await actors.admin.command<CmdEnvelope<{ id: string }>>("createDepot", {
        code: "DEP-D",
        name: "Destination Depot",
        region: "west",
        latitude: 37.7749,
        longitude: -122.4194,
      });
      const veh = await actors.dispatcher.command<CmdEnvelope<{ id: string; vin: string }>>(
        "registerVehicle",
        {
          vin: "1FTFW1E84MFA00003",
          plate_number: "FLT-303",
          model: "Kenworth T680",
          home_depot_id: origin.body.data.id,
          capacity_kg: 15000,
        },
      );

      // Archived choice_set option rejected
      const archivedRes = await actors.dispatcher.command<{ code: string }>("createDispatch", {
        shipment_code: "SHP-ARC",
        origin_depot_id: origin.body.data.id,
        destination_depot_id: dest.body.data.id,
        cargo_class_id: options.cargoArchived.id,
        weight_kg: 1000,
      });
      expect(archivedRes.status).toBe(422);
      expect(archivedRes.body.code).toBe("OptionArchived");

      // Valid dispatch created
      const disp = await actors.dispatcher.command<
        CmdEnvelope<{ id: string; shipment_code: string }>
      >("createDispatch", {
        shipment_code: "SHP-100",
        origin_depot_id: origin.body.data.id,
        destination_depot_id: dest.body.data.id,
        cargo_class_id: options.cargoRefrigerated.id,
        weight_kg: 4200,
      });
      expect(disp.status).toBe(200);

      // Assign to driverA
      const assigned = await actors.dispatcher.command<CmdEnvelope<{ status: string }>>(
        "assignDispatch",
        {
          shipment_code: "SHP-100",
          expected_version: 1,
          vehicle_id: veh.body.data.id,
          driver_id: users.driverAUser.id,
        },
        { idempotencyKey: "assign-100" },
      );
      expect(assigned.status).toBe(200);

      // BOLA: driverA sees SHP-100, driverB sees []
      const aView = await actors.driverA.view<ListDispatchesResponse>("listDispatches", {});
      const bView = await actors.driverB.view<ListDispatchesResponse>("listDispatches", {});
      expect(aView.body.items.map((d) => d.shipment_code)).toEqual(["SHP-100"]);
      expect(bView.body.items).toEqual([]);

      // Ops agent cancels dispatch (explicit opt-in agent client!)
      const cancelRes = await actors.opsAgent.command<CmdEnvelope<{ status: string }>>(
        "cancelDispatch",
        {
          shipment_code: "SHP-100",
          expected_version: 2,
          reason: "Weather closure",
        },
        { idempotencyKey: "cancel-100" },
      );
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.status).toBe("cancelled");

      // Cedar forbid: cancelled dispatch cannot be assigned, cancelled again, or completed
      const reAssign = await actors.dispatcher.command(
        "assignDispatch",
        {
          shipment_code: "SHP-100",
          expected_version: 3,
          vehicle_id: veh.body.data.id,
          driver_id: users.driverAUser.id,
        },
        { idempotencyKey: "reassign-100" },
      );
      expect(reAssign.status).toBe(403);

      const reComplete = await actors.driverA.command(
        "completeDispatch",
        { shipment_code: "SHP-100", expected_version: 3 },
        { idempotencyKey: "complete-100" },
      );
      expect(reComplete.status).toBe(403);

      // Report incident with SMS port alert
      const incRes = await actors.driverA.command<CmdEnvelope<{ id: string; alert_sent: boolean }>>(
        "reportIncident",
        {
          incident_code: "INC-001",
          vehicle_id: veh.body.data.id,
          dispatch_id: disp.body.data.id,
          severity_id: options.severityHigh.id,
          title: "Minor fender scrape",
          description: "Bumper scraped loading dock bollard.",
          location_json: { lat: 34.05, lng: -118.24 },
          send_sms_alert: true,
        },
      );
      expect(incRes.status).toBe(200);
      expect(incRes.body.data.alert_sent).toBe(true);
      expect(smsCalls).toHaveLength(1);

      // Field-level visibility on internal_liability_note
      const dispInc = await actors.dispatcher.view<ListIncidentsResponse>("listIncidents", {});
      const audInc = await actors.auditor.view<ListIncidentsResponse>("listIncidents", {});
      expect("internal_liability_note" in dispInc.body.items[0]!).toBe(false);
      expect("internal_liability_note" in audInc.body.items[0]!).toBe(true);

      // Decommission vehicle -> Cedar forbid blocks updateVehicle and ingestTelemetry, handler blocks assignDispatch
      const decomRes = await actors.admin.command<CmdEnvelope<{ status: string }>>(
        "decommissionVehicle",
        {
          vin: "1FTFW1E84MFA00003",
          expected_version: 3,
          reason: "End of service life",
        },
        { idempotencyKey: "decom-303" },
      );
      expect(decomRes.status).toBe(200);
      expect(decomRes.body.data.status).toBe("decommissioned");

      const updDecom = await actors.admin.command("updateVehicle", {
        vin: "1FTFW1E84MFA00003",
        expected_version: 4,
        odometer_km: 99999,
      });
      expect(updDecom.status).toBe(403);

      const telDecom = await actors.telematics.command(
        "ingestTelemetry",
        {
          vin: "1FTFW1E84MFA00003",
          recorded_at: "2026-12-28T11:00:00.000Z",
          latitude: 34.05,
          longitude: -118.24,
          speed_kph: 0,
          fuel_pct: 50,
          odometer_km: 10,
          snapshot: { note: "should be blocked" },
        },
        { idempotencyKey: "tel-decom" },
      );
      expect(telDecom.status).toBe(403);

      // New draft dispatch cannot be assigned to decommissioned vehicle
      const disp2 = await actors.dispatcher.command<CmdEnvelope<{ id: string }>>("createDispatch", {
        shipment_code: "SHP-200",
        origin_depot_id: origin.body.data.id,
        destination_depot_id: dest.body.data.id,
        cargo_class_id: options.cargoRefrigerated.id,
        weight_kg: 1200,
      });
      expect(disp2.status).toBe(200);

      const assignDecom = await actors.dispatcher.command<{ code: string }>(
        "assignDispatch",
        {
          shipment_code: "SHP-200",
          expected_version: 1,
          vehicle_id: veh.body.data.id,
          driver_id: users.driverAUser.id,
        },
        { idempotencyKey: "assign-decom" },
      );
      expect(assignDecom.status).toBe(409);
      expect(assignDecom.body.code).toBe("VehicleDecommissioned");

      // Read-only safety_auditor blocked from writes
      const auditorCreate = await actors.auditor.command("createDepot", {
        code: "DEP-NO",
        name: "Forbidden Depot",
        region: "west",
        latitude: 34.0,
        longitude: -118.0,
      });
      expect(auditorCreate.status).toBe(403);

      const auditorIncident = await actors.auditor.command("reportIncident", {
        incident_code: "INC-AUD",
        vehicle_id: veh.body.data.id,
        severity_id: options.severityHigh.id,
        title: "Should fail",
        description: "Safety auditor is read-only.",
      });
      expect(auditorIncident.status).toBe(403);

      // Archive option after historical dispatch exists: view still resolves archived option label cleanly
      const archiveRes = await actors.admin.options.archive({ id: options.cargoRefrigerated.id });
      expect(archiveRes.status).toBe(200);
      const histView = await actors.admin.view<ListDispatchesResponse>("listDispatches", {});
      const shp100 = histView.body.items.find((d) => d.shipment_code === "SHP-100")!;
      expect(shp100.cargo_class?.label).toBe("Refrigerated");
      expect(shp100.cargo_class?.active).toBe(false);

      // Client isolation: driver_mobile cannot access listTelemetry or createDepot
      const mobileTel = await actors.driverA.view("listTelemetry", {});
      expect(mobileTel.status).toBe(403);

      // Outbox records all emitted events
      const outbox = await harness.getOutbox();
      const eventNames = outbox.map((e) => e.event_name);
      expect(eventNames).toContain("DispatchCreated");
      expect(eventNames).toContain("DispatchAssigned");
      expect(eventNames).toContain("DispatchCancelled");
      expect(eventNames).toContain("IncidentReported");
      expect(eventNames).toContain("VehicleDecommissioned");
    } finally {
      await harness.close();
    }
  });

  it("gives a vehicle and a driver one dispatch at a time, within capacity", async () => {
    const { harness, actors, users, options } = await setupFleet();
    try {
      const run = async (name: string, input: Record<string, unknown>, key?: string) =>
        actors.dispatcher.command<{ code?: string; data: { id: string } }>(name, input, {
          idempotencyKey: key,
        });
      const id = async (name: string, input: Record<string, unknown>) => {
        const res = await actors.admin.command<CmdEnvelope<{ id: string }>>(name, input);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        return res.body.data.id;
      };
      const depot = (code: string) =>
        id("createDepot", {
          code,
          name: code,
          region: "West",
          latitude: 34,
          longitude: -118,
        });
      const [from, to] = [await depot("D1"), await depot("D2")];
      const vehicle = (n: number) =>
        id("registerVehicle", {
          vin: `1HGCM82633A00435${n}`,
          plate_number: `AB-${n}`,
          model: "Van",
          home_depot_id: from,
          capacity_kg: 1000,
        });
      const [v1, v2] = [await vehicle(1), await vehicle(2)];
      for (const [code, kg] of [
        ["SHP-1", 900],
        ["SHP-2", 900],
        ["SHP-3", 50_000],
      ] as const) {
        await id("createDispatch", {
          shipment_code: code,
          origin_depot_id: from,
          destination_depot_id: to,
          cargo_class_id: options.cargoRefrigerated.id,
          weight_kg: kg,
        });
      }
      const assign = async (code: string, version: number, vehicleId: string, driverId: string) => {
        const res = await run(
          "assignDispatch",
          {
            shipment_code: code,
            expected_version: version,
            vehicle_id: vehicleId,
            driver_id: driverId,
          },
          `${code}-${version}-${vehicleId}-${driverId}`,
        );
        return res.body.code ?? res.status;
      };
      const [driverA, driverB] = [users.driverAUser.id, users.driverBUser.id];
      expect(await assign("SHP-1", 1, v1, driverA)).toBe(200);
      expect(await assign("SHP-2", 1, v1, driverB)).toBe("VehicleUnavailable");
      expect(await assign("SHP-2", 1, v2, driverA)).toBe("DriverUnavailable");
      expect(await assign("SHP-2", 1, v2, users.mechanicUser.id)).toBe("DriverNotFound");
      expect(await assign("SHP-3", 1, v2, driverB)).toBe("VehicleOverCapacity");
      // Moving a dispatch releases the vehicle it leaves.
      expect(await assign("SHP-1", 2, v2, driverA)).toBe(200);
      expect(await assign("SHP-2", 1, v1, driverB)).toBe(200);
    } finally {
      await harness.close();
    }
  });

  it("completes maintenance ticket lifecycle and restores vehicle availability", async () => {
    const { harness, actors, options } = await setupFleet();
    try {
      const depot = await actors.admin.command<CmdEnvelope<{ id: string }>>("createDepot", {
        code: "DEP-M1",
        name: "Maintenance Yard",
        region: "midwest",
        latitude: 42.3314,
        longitude: -83.0458,
      });
      const veh = await actors.dispatcher.command<CmdEnvelope<{ id: string }>>("registerVehicle", {
        vin: "1FTFW1E84MFA00004",
        plate_number: "FLT-404",
        model: "Peterbilt 579",
        home_depot_id: depot.body.data.id,
        capacity_kg: 17000,
      });

      const ticket = await actors.mechanic.command<
        CmdEnvelope<{ id: string; ticket_code: string; status: string }>
      >("createMaintenanceTicket", {
        ticket_code: "MNT-001",
        vehicle_id: veh.body.data.id,
        category_id: options.maintBrakes.id,
        summary: "Front brake pad replacement",
        cost_cents: 45000,
      });
      expect(ticket.status).toBe(200);
      expect(ticket.body.data.status).toBe("scheduled");

      const inMaint = await actors.admin.view<ListVehiclesResponse>("listVehicles", {
        params: { vin_prefix: "1FTFW1E84MFA00004" },
      });
      expect(inMaint.body.items[0]!.status).toBe("maintenance");

      const done = await actors.mechanic.command<CmdEnvelope<{ status: string }>>(
        "completeMaintenanceTicket",
        {
          ticket_code: "MNT-001",
          expected_version: 1,
          final_cost_cents: 52000,
        },
        { idempotencyKey: "mnt-done-001" },
      );
      expect(done.status).toBe(200);
      expect(done.body.data.status).toBe("completed");

      const afterMaint = await actors.admin.view<ListVehiclesResponse>("listVehicles", {
        params: { vin_prefix: "1FTFW1E84MFA00004" },
      });
      expect(afterMaint.body.items[0]!.status).toBe("available");

      // Cedar forbid: completed maintenance ticket cannot be completed again
      const reDone = await actors.mechanic.command(
        "completeMaintenanceTicket",
        { ticket_code: "MNT-001", expected_version: 2 },
        { idempotencyKey: "mnt-done-002" },
      );
      expect(reDone.status).toBe(403);

      const outbox = await harness.getOutbox();
      expect(outbox.map((e) => e.event_name)).toContain("MaintenanceCompleted");
    } finally {
      await harness.close();
    }
  });

  it("matches srv.auth-matrix.snap.json via runTestAuth", async () => {
    const specPath = resolve(import.meta.dirname, "../dist/srv.json");
    const snapPath = resolve(import.meta.dirname, "../srv.auth-matrix.snap.json");
    const snap = JSON.parse(readFileSync(snapPath, "utf8")) as {
      format: string;
      matrix: unknown;
    };
    const { result, report } = await runTestAuth(specPath, { snapshot: snapPath });
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(report.matrix).toEqual(snap);
    expect(snap.format).toBe("srv/1-auth-matrix");
  });
});
