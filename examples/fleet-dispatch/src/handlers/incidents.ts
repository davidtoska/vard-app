import type { ReportIncidentHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const reportIncident: ReportIncidentHandler = async (input, ctx) => {
  const vehicle = await ctx.tx.Vehicle.findById(input.vehicle_id);
  if (!vehicle) {
    throw new SrvDomainError("VehicleNotFound", 404, `Vehicle "${input.vehicle_id}" not found.`);
  }

  if (input.dispatch_id) {
    const dispatch = await ctx.tx.Dispatch.findById(input.dispatch_id);
    if (!dispatch) {
      throw new SrvDomainError(
        "DispatchNotFound",
        404,
        `Dispatch "${input.dispatch_id}" not found.`,
      );
    }
  }

  const reporterId = ctx.actor.id ?? vehicle.created_by_id;

  const created = await ctx.tx.IncidentReport.insert({
    incident_code: input.incident_code,
    vehicle_id: vehicle.id,
    dispatch_id: input.dispatch_id ?? null,
    reported_by_id: reporterId,
    severity_id: input.severity_id,
    status: "open",
    title: input.title,
    description: input.description,
    location_json: input.location_json ?? null,
    internal_liability_note: null,
  });

  let alertSent = false;
  if (input.send_sms_alert) {
    const res = await ctx.ports.SmsAlertPort.sendIncidentAlert({
      incident_code: created.incident_code,
      severity_label: input.severity_id,
      message: `${created.title}: ${created.description}`,
    });
    alertSent = res.delivered;
  }

  await ctx.emit.IncidentReported({
    incident_id: created.id,
    incident_code: created.incident_code,
    vehicle_id: vehicle.id,
    severity_id: created.severity_id,
    alert_sent: alertSent,
  });

  return {
    id: created.id,
    incident_code: created.incident_code,
    status: created.status,
    alert_sent: alertSent,
  };
};
