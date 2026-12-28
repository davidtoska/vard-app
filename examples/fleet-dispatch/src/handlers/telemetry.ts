import type { IngestTelemetryHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const ingestTelemetry: IngestTelemetryHandler = async (input, ctx) => {
  const vehicle = ctx.target.target;

  if (input.odometer_km < vehicle.odometer_km) {
    throw new SrvDomainError(
      "OdometerRegression",
      422,
      `Odometer (${input.odometer_km}) cannot be less than current vehicle reading (${vehicle.odometer_km}).`,
    );
  }

  let outsideGeofence = false;
  let alertId: string | null = null;

  if (input.check_depot_code) {
    const check = await ctx.ports.GpsTelemetryPort.verifyGeofence({
      vin: vehicle.vin,
      latitude: input.latitude,
      longitude: input.longitude,
      depot_code: input.check_depot_code,
    });
    if (!check.inside_geofence) {
      outsideGeofence = true;
      const depot = await ctx.tx.Depot.findOne({ code: input.check_depot_code });
      const alert = await ctx.tx.GeofenceAlert.insert({
        vehicle_id: vehicle.id,
        depot_id: depot?.id ?? null,
        alert_type: "outside_depot_geofence",
        payload: {
          vin: vehicle.vin,
          latitude: input.latitude,
          longitude: input.longitude,
          distance_km: check.distance_km,
          nearest_depot_code: check.nearest_depot_code ?? null,
        },
        acknowledged: false,
      });
      alertId = alert.id;
    }
  }

  const reading = await ctx.tx.TelemetryReading.insert({
    vehicle_id: vehicle.id,
    recorded_at: input.recorded_at,
    latitude: input.latitude,
    longitude: input.longitude,
    speed_kph: input.speed_kph,
    fuel_pct: input.fuel_pct,
    snapshot: input.snapshot,
  });

  await ctx.tx.Vehicle.update(vehicle.id, {
    odometer_km: input.odometer_km,
    last_telemetry_snapshot: input.snapshot,
  });

  await ctx.emit.TelemetryIngested({
    reading_id: reading.id,
    vehicle_id: vehicle.id,
    vin: vehicle.vin,
    outside_geofence: outsideGeofence,
  });

  return {
    reading_id: reading.id,
    vehicle_id: vehicle.id,
    outside_geofence: outsideGeofence,
    alert_id: alertId,
  };
};
