import type { AssetUpdateConditionHandler } from "../../../gen/types.ts";

export const handler: AssetUpdateConditionHandler = (ctx) => {
  const updated = ctx.tx.Asset.update(ctx.target.id, {
    condition: ctx.input.condition,
  });
  ctx.emit("AssetConditionUpdated", {
    asset_id: updated.id,
    condition: updated.condition,
  });
  return {
    asset_id: updated.id,
    condition: updated.condition,
    version: updated.version,
  };
};
