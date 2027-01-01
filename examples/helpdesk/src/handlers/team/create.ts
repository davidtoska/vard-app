import type { TeamCreateHandler } from "../../../gen/types.ts";

// team.create
//   creates Team (organization_id, name)
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: TeamCreateHandler = (ctx) => {
  const teamRow = ctx.tx.Team.create({
    organization_id: ctx.input.organization_id,
    name: ctx.input.name,
  });
  return {
    team_id: teamRow.id,
  };
};
