import type { TeamDeleteHandler } from "../../../gen/types.ts";

// team.delete: Tickets of the team lose their team.
//   deletes Team
//
// This file is yours. vard-gen wrote it once and never touches it again.
// Who may run the command, the input and the target are already checked when this runs.
// The body below is a draft that stores the input. Check that it is what you want.
export const handler: TeamDeleteHandler = (ctx) => {
  ctx.tx.Team.delete(ctx.target.id);
};
