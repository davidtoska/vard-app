import type {
  DecommissionVehicleHandler,
  RegisterVehicleHandler,
  UpdateVehicleHandler,
} from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const registerVehicle: RegisterVehicleHandler = async (input, ctx) => {
  const depot = await ctx.tx.Depot.findById(input.home_depot_id);
  if (!depot) {
    throw new SrvDomainError(
      "DepotNotFound",
      404,
      `Home depot "${input.home_depot_id}" not found.`,
    );
  }

  const byVin = await ctx.tx.Vehicle.findOne({ vin: input.vin });
  if (byVin) {
    throw new SrvDomainError(
      "VehicleAlreadyExists",
      409,
      `Vehicle with VIN "${input.vin}" already exists.`,
    );
  }

  const byPlate = await ctx.tx.Vehicle.findOne({ plate_number: input.plate_number });
  if (byPlate) {
    throw new SrvDomainError(
      "VehicleAlreadyExists",
      409,
      `Vehicle with plate "${input.plate_number}" already exists.`,
    );
  }

  const created = await ctx.tx.Vehicle.insert({
    vin: input.vin,
    plate_number: input.plate_number,
    model: input.model,
    home_depot_id: input.home_depot_id,
    status: "available",
    capacity_kg: input.capacity_kg,
    odometer_km: input.odometer_km ?? 0,
    internal_cost_cents: input.internal_cost_cents ?? 0,
  });

  return {
    id: created.id,
    vin: created.vin,
    status: created.status,
  };
};

export const updateVehicle: UpdateVehicleHandler = async (input, ctx) => {
  const vehicle = ctx.target.target;

  if (input.home_depot_id) {
    const depot = await ctx.tx.Depot.findById(input.home_depot_id);
    if (!depot) {
      throw new SrvDomainError(
        "DepotNotFound",
        404,
        `Home depot "${input.home_depot_id}" not found.`,
      );
    }
  }

  const patch: Parameters<typeof ctx.tx.Vehicle.update>[1] = {};
  if (input.model != null) patch.model = input.model;
  if (input.home_depot_id != null) patch.home_depot_id = input.home_depot_id;
  if (input.odometer_km != null) patch.odometer_km = input.odometer_km;

  const updated = await ctx.tx.Vehicle.update(vehicle.id, patch);

  return {
    id: updated.id,
    vin: updated.vin,
    version: updated.version,
  };
};

export const decommissionVehicle: DecommissionVehicleHandler = async (input, ctx) => {
  const vehicle = ctx.target.target;
  const updated = await ctx.tx.Vehicle.update(vehicle.id, {
    status: "decommissioned",
  });

  await ctx.emit.VehicleDecommissioned({
    vehicle_id: updated.id,
    vin: updated.vin,
    reason: input.reason,
  });

  return {
    id: updated.id,
    vin: updated.vin,
    status: updated.status,
  };
};
