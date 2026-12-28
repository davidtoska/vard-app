import type {
  AssignDispatchHandler,
  CancelDispatchHandler,
  CompleteDispatchHandler,
  CreateDispatchHandler,
} from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createDispatch: CreateDispatchHandler = async (input, ctx) => {
  if (input.origin_depot_id === input.destination_depot_id) {
    throw new SrvDomainError(
      "SameDepot",
      422,
      "Origin depot and destination depot must be different.",
    );
  }

  const origin = await ctx.tx.Depot.findById(input.origin_depot_id);
  if (!origin) {
    throw new SrvDomainError(
      "DepotNotFound",
      404,
      `Origin depot "${input.origin_depot_id}" not found.`,
    );
  }

  const destination = await ctx.tx.Depot.findById(input.destination_depot_id);
  if (!destination) {
    throw new SrvDomainError(
      "DepotNotFound",
      404,
      `Destination depot "${input.destination_depot_id}" not found.`,
    );
  }

  const existing = await ctx.tx.Dispatch.findOne({ shipment_code: input.shipment_code });
  if (existing) {
    throw new SrvDomainError(
      "ShipmentCodeExists",
      409,
      `Dispatch with shipment_code "${input.shipment_code}" already exists.`,
    );
  }

  const created = await ctx.tx.Dispatch.insert({
    shipment_code: input.shipment_code,
    origin_depot_id: input.origin_depot_id,
    destination_depot_id: input.destination_depot_id,
    cargo_class_id: input.cargo_class_id,
    weight_kg: input.weight_kg,
    status: "draft",
    notes: input.notes ?? null,
    scheduled_departure_at: input.scheduled_departure_at ?? null,
  });

  await ctx.tx.DispatchEventLog.insert({
    dispatch_id: created.id,
    event_type: "created",
    summary: `Dispatch ${created.shipment_code} created (${origin.code} -> ${destination.code})`,
    metadata_json: { weight_kg: input.weight_kg },
    recorded_by_id: ctx.actor.id,
  });

  await ctx.emit.DispatchCreated({
    dispatch_id: created.id,
    shipment_code: created.shipment_code,
    origin_depot_id: created.origin_depot_id,
    destination_depot_id: created.destination_depot_id,
    cargo_class_id: created.cargo_class_id,
  });

  return {
    id: created.id,
    shipment_code: created.shipment_code,
    status: created.status,
  };
};

export const assignDispatch: AssignDispatchHandler = async (input, ctx) => {
  const dispatch = ctx.target.target;
  const vehicle = await ctx.tx.Vehicle.findByIdForUpdate(input.vehicle_id);
  if (!vehicle) {
    throw new SrvDomainError("VehicleNotFound", 404, `Vehicle "${input.vehicle_id}" not found.`);
  }
  if (vehicle.status === "decommissioned") {
    throw new SrvDomainError(
      "VehicleDecommissioned",
      409,
      `Vehicle "${vehicle.vin}" is decommissioned and cannot be dispatched.`,
    );
  }
  // Re-assigning a dispatch that already uses this vehicle is allowed.
  const sameVehicle = dispatch.vehicle_id === vehicle.id;
  if (!sameVehicle && vehicle.status !== "available") {
    throw new SrvDomainError(
      "VehicleUnavailable",
      409,
      `Vehicle "${vehicle.vin}" is ${vehicle.status}.`,
    );
  }
  if (dispatch.weight_kg > vehicle.capacity_kg) {
    throw new SrvDomainError(
      "VehicleOverCapacity",
      422,
      `Load ${dispatch.weight_kg} kg exceeds capacity ${vehicle.capacity_kg} kg.`,
    );
  }

  const driver = await ctx.tx.User.findById(input.driver_id);
  if (driver?.role !== "driver") {
    throw new SrvDomainError("DriverNotFound", 404, `Driver "${input.driver_id}" not found.`);
  }
  const driverJobs = await ctx.tx.Dispatch.findMany({ driver_id: driver.id, status: "assigned" });
  if (driverJobs.some((d) => d.id !== dispatch.id)) {
    throw new SrvDomainError(
      "DriverUnavailable",
      409,
      `Driver "${driver.id}" already has an assigned dispatch.`,
    );
  }
  // The dispatch moves to another vehicle: release the previous one.
  if (dispatch.vehicle_id && !sameVehicle) {
    const previous = await ctx.tx.Vehicle.findById(dispatch.vehicle_id);
    if (previous && previous.status === "in_transit") {
      await ctx.tx.Vehicle.update(previous.id, { status: "available" });
    }
  }

  const updated = await ctx.tx.Dispatch.update(dispatch.id, {
    vehicle_id: vehicle.id,
    driver_id: driver.id,
    status: "assigned",
  });

  await ctx.tx.Vehicle.update(vehicle.id, { status: "in_transit" });

  await ctx.tx.DispatchEventLog.insert({
    dispatch_id: updated.id,
    event_type: "assigned",
    summary: `Assigned vehicle ${vehicle.vin} and driver ${driver.name}`,
    metadata_json: { vehicle_id: vehicle.id, driver_id: driver.id },
    recorded_by_id: ctx.actor.id,
  });

  await ctx.emit.DispatchAssigned({
    dispatch_id: updated.id,
    shipment_code: updated.shipment_code,
    vehicle_id: vehicle.id,
    driver_id: driver.id,
  });

  return {
    id: updated.id,
    shipment_code: updated.shipment_code,
    status: updated.status,
    vehicle_id: vehicle.id,
    driver_id: driver.id,
  };
};

export const cancelDispatch: CancelDispatchHandler = async (input, ctx) => {
  const dispatch = ctx.target.target;

  const updated = await ctx.tx.Dispatch.update(dispatch.id, {
    status: "cancelled",
  });

  if (dispatch.vehicle_id) {
    const vehicle = await ctx.tx.Vehicle.findById(dispatch.vehicle_id);
    if (vehicle && vehicle.status === "in_transit") {
      await ctx.tx.Vehicle.update(vehicle.id, { status: "available" });
    }
  }

  await ctx.tx.DispatchEventLog.insert({
    dispatch_id: updated.id,
    event_type: "cancelled",
    summary: `Cancelled: ${input.reason}`,
    metadata_json: { reason: input.reason },
    recorded_by_id: ctx.actor.id,
  });

  await ctx.emit.DispatchCancelled({
    dispatch_id: updated.id,
    shipment_code: updated.shipment_code,
    reason: input.reason,
  });

  return {
    id: updated.id,
    shipment_code: updated.shipment_code,
    status: updated.status,
  };
};

export const completeDispatch: CompleteDispatchHandler = async (input, ctx) => {
  const dispatch = ctx.target.target;
  const now = new Date().toISOString();

  const updated = await ctx.tx.Dispatch.update(dispatch.id, {
    status: "delivered",
    delivered_at: now,
    ...(input.delivery_notes ? { notes: input.delivery_notes } : {}),
  });

  if (dispatch.vehicle_id) {
    const vehicle = await ctx.tx.Vehicle.findById(dispatch.vehicle_id);
    if (vehicle && vehicle.status === "in_transit") {
      await ctx.tx.Vehicle.update(vehicle.id, { status: "available" });
    }
  }

  await ctx.tx.DispatchEventLog.insert({
    dispatch_id: updated.id,
    event_type: "delivered",
    summary: input.delivery_notes ?? "Shipment delivered.",
    metadata_json: { delivered_at: now },
    recorded_by_id: ctx.actor.id,
  });

  return {
    id: updated.id,
    shipment_code: updated.shipment_code,
    status: updated.status,
  };
};
