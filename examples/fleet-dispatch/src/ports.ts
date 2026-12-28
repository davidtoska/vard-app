import { generateUuidV7 } from "@srv/sql";
import type { ServicePorts } from "../gen/handlers.js";

/**
 * Default in-process port implementations for local dev / standalone server startup.
 * Tests inject recording adapters through createTestHarness({ handlers, ports }).
 */
export function createDefaultPorts(): ServicePorts {
  return {
    GpsTelemetryPort: {
      async verifyGeofence(input) {
        const distanceKm =
          input.depot_code === "OUT_OF_ZONE"
            ? 42.5
            : Math.round((Math.abs(input.latitude % 1) + Math.abs(input.longitude % 1)) * 10) / 10;
        const inside = distanceKm <= 10;
        return {
          inside_geofence: inside,
          nearest_depot_code: input.depot_code ?? null,
          distance_km: distanceKm,
        };
      },
    },
    SmsAlertPort: {
      async sendIncidentAlert(_input) {
        return {
          delivered: true,
          provider_message_id: `sms_${generateUuidV7()}`,
        };
      },
    },
  };
}
