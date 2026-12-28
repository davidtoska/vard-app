import type {
  CompleteMaintenanceTicketHandler,
  CreateMaintenanceTicketHandler,
} from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createMaintenanceTicket: CreateMaintenanceTicketHandler = async (input, ctx) => {
  const vehicle = await ctx.tx.Vehicle.findById(input.vehicle_id);
  if (!vehicle) {
    throw new SrvDomainError("VehicleNotFound", 404, `Vehicle "${input.vehicle_id}" not found.`);
  }
  if (vehicle.status === "decommissioned") {
    throw new SrvDomainError(
      "VehicleDecommissioned",
      409,
      `Vehicle "${vehicle.vin}" is decommissioned and cannot accept maintenance tickets.`,
    );
  }

  const created = await ctx.tx.MaintenanceTicket.insert({
    ticket_code: input.ticket_code,
    vehicle_id: vehicle.id,
    category_id: input.category_id,
    assigned_mechanic_id: input.assigned_mechanic_id ?? null,
    status: "scheduled",
    summary: input.summary,
    cost_cents: input.cost_cents ?? 0,
    completed_at: null,
  });

  if (vehicle.status === "available") {
    await ctx.tx.Vehicle.update(vehicle.id, { status: "maintenance" });
  }

  return {
    id: created.id,
    ticket_code: created.ticket_code,
    status: created.status,
  };
};

export const completeMaintenanceTicket: CompleteMaintenanceTicketHandler = async (input, ctx) => {
  const ticket = ctx.target.target;
  const now = new Date().toISOString();

  const updated = await ctx.tx.MaintenanceTicket.update(ticket.id, {
    status: "completed",
    completed_at: now,
    ...(input.final_cost_cents != null ? { cost_cents: input.final_cost_cents } : {}),
  });

  const vehicle = await ctx.tx.Vehicle.findById(ticket.vehicle_id);
  if (vehicle && vehicle.status === "maintenance") {
    await ctx.tx.Vehicle.update(vehicle.id, { status: "available" });
  }

  await ctx.emit.MaintenanceCompleted({
    ticket_id: updated.id,
    ticket_code: updated.ticket_code,
    vehicle_id: ticket.vehicle_id,
  });

  return {
    id: updated.id,
    ticket_code: updated.ticket_code,
    status: updated.status,
  };
};
