import type { DistrictCreateHandler } from "../../../gen/types.ts";

// district.create: Oppretter et nytt driftsområde.
//   creates District (code, name, restricted, annual_budget)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: DistrictCreateHandler = (ctx) => {
  const districtRow = ctx.tx.District.create({
    code: ctx.input.code,
    name: ctx.input.name,
    restricted: ctx.input.restricted,
    annual_budget: ctx.input.annual_budget,
  });
  return {
    district_id: districtRow.id,
  };
};
