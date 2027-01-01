import type { TicketAssignHandler } from "../../../gen/types.ts";

// ticket.assign: the assignee must be staff of the ticket's organization, and the team must
// belong to it. A team_id that is left out is not changed. null takes the team away.
export const handler: TicketAssignHandler = (ctx) => {
  const ticket = ctx.target;
  const { assignee_id, team_id } = ctx.input;
  if (assignee_id !== null) {
    const staff = ctx.tx.Membership.count({
      organization_id: ticket.organization_id,
      user_id: assignee_id,
      member_role: { in: ["agent", "supervisor"] },
    });
    if (staff === 0) return ctx.fail("AssigneeNotStaff");
  }
  if (team_id !== undefined && team_id !== null) {
    const team = ctx.tx.Team.get(team_id);
    if (!team || team.organization_id !== ticket.organization_id) {
      return ctx.fail("TeamNotInOrganization");
    }
  }
  const row = ctx.tx.Ticket.update(ticket.id, {
    assignee_id,
    ...(team_id !== undefined ? { team_id } : {}),
  });
  return { version: row.version };
};
