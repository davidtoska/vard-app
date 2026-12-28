import type { CreateDepotHandler } from "../../gen/handlers.js";
import { SrvDomainError } from "../../gen/types.js";

export const createDepot: CreateDepotHandler = async (input, ctx) => {
  const existing = await ctx.tx.Depot.findOne({ code: input.code });
  if (existing) {
    throw new SrvDomainError(
      "DepotCodeExists",
      409,
      `Depot with code "${input.code}" already exists.`,
    );
  }

  if (input.parent_depot_id) {
    const parent = await ctx.tx.Depot.findById(input.parent_depot_id);
    if (!parent) {
      throw new SrvDomainError(
        "ParentDepotNotFound",
        404,
        `Parent depot "${input.parent_depot_id}" not found.`,
      );
    }
  }

  const created = await ctx.tx.Depot.insert({
    code: input.code,
    name: input.name,
    region: input.region,
    parent_depot_id: input.parent_depot_id ?? null,
    active: true,
    latitude: input.latitude,
    longitude: input.longitude,
  });

  return {
    id: created.id,
    code: created.code,
    parent_depot_id: created.parent_depot_id,
  };
};
