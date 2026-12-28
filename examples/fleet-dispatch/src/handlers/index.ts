import type { CommandHandlers } from "../../gen/handlers.js";
import { createDepot } from "./depots.js";
import { assignDispatch, cancelDispatch, completeDispatch, createDispatch } from "./dispatches.js";
import { reportIncident } from "./incidents.js";
import { completeMaintenanceTicket, createMaintenanceTicket } from "./maintenance.js";
import { ingestTelemetry } from "./telemetry.js";
import { decommissionVehicle, registerVehicle, updateVehicle } from "./vehicles.js";

export const handlers: CommandHandlers = {
  assignDispatch,
  cancelDispatch,
  completeDispatch,
  completeMaintenanceTicket,
  createDepot,
  createDispatch,
  createMaintenanceTicket,
  decommissionVehicle,
  ingestTelemetry,
  registerVehicle,
  reportIncident,
  updateVehicle,
};
