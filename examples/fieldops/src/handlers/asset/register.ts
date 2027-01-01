import type { AssetRegisterHandler } from "../../../gen/types.ts";

// asset.register: Registrerer et nytt infrastrukturobjekt i et område.
//   creates Asset (asset_code, district_id, kind, condition, label, latitude, longitude, installed_on, replacement_cost, specs)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: AssetRegisterHandler = (ctx) => {
  const assetRow = ctx.tx.Asset.create({
    asset_code: ctx.input.asset_code,
    district_id: ctx.input.district_id,
    kind: ctx.input.kind,
    condition: ctx.input.condition,
    label: ctx.input.label,
    latitude: ctx.input.latitude,
    longitude: ctx.input.longitude,
    installed_on: ctx.input.installed_on,
    replacement_cost: ctx.input.replacement_cost,
    specs: ctx.input.specs,
  });
  return {
    asset_id: assetRow.id,
    version: assetRow.version,
  };
};
