// Written by vard-ui types from the service "helpdesk" 1.0.0, for the client "web". Do not edit.
export const service = { id: "helpdesk", version: "1.0.0" } as const;

export type Service = {
  clients: "web";
  views: {
    "user.list": { params: "q"; fields: "id" | "name" | "email"; sort: "name"; relations: {} };
    "organization.list": { params: "q"; fields: "id" | "version" | "name" | "slug" | "ticket_prefix" | "reopen_days" | "notify_email" | "created_at"; sort: "name" | "created_at"; relations: {} };
    "organization.get": { params: "organization_id"; fields: "id" | "version" | "name" | "slug" | "ticket_prefix" | "reopen_days" | "notify_email"; sort: never; relations: { "memberships": "id" | "member_role" | "user_id" | "user.name" | "user.email"; "teams": "id" | "name" } };
    "membership.list": { params: "organization_id" | "member_role"; fields: "id" | "organization_id" | "user_id" | "member_role" | "created_at" | "user.name" | "user.email"; sort: "created_at" | "member_role"; relations: {} };
    "team.list": { params: "organization_id"; fields: "id" | "organization_id" | "name" | "organization.name"; sort: "name"; relations: {} };
    "sla.list": { params: "organization_id"; fields: "id" | "name" | "priority" | "response_minutes"; sort: "priority"; relations: {} };
    "ticket.inbox": { params: "status" | "organization_id" | "assignee_id" | "unassigned" | "min_score" | "min_hours" | "q"; fields: "id" | "version" | "reference" | "title" | "status" | "priority" | "internal_score" | "hours_spent" | "assignee_id" | "due_at" | "organization.name" | "assignee.name" | "category.label" | "category.color"; sort: "priority" | "due_at" | "created_at" | "internal_score" | "hours_spent" | "title"; relations: {} };
    "ticket.breached": { params: never; fields: "id" | "reference" | "title" | "priority" | "due_at" | "assignee.name"; sort: "due_at"; relations: {} };
    "ticket.get": { params: "ticket_id"; fields: "id" | "version" | "organization_id" | "reference" | "title" | "status" | "priority" | "internal_score" | "hours_spent" | "assignee_id" | "team_id" | "due_at" | "resolved_at" | "reopen_until" | "created_at" | "updated_at" | "organization.name" | "organization.reopen_days" | "requester.name" | "assignee.name" | "team.name" | "category.key" | "category.label"; sort: never; relations: { "messages": "id" | "kind" | "body" | "created_at" | "created_by.name"; "attachments": "id" | "label" | "file" | "internal" } };
    "message.list": { params: "ticket_id" | "kind"; fields: "id" | "ticket_id" | "kind" | "body" | "created_at" | "created_by_id" | "created_by.name"; sort: "created_at" | "kind"; relations: {} };
    "attachment.list": { params: "ticket_id"; fields: "id" | "ticket_id" | "message_id" | "internal" | "label" | "file" | "created_at"; sort: "created_at"; relations: {} };
  };
  commands: {
    "organization.create": { input: "name" | "slug" | "ticket_prefix" | "reopen_days" | "notify_email"; output: "organization_id" | "version" };
    "organization.update": { input: "organization_id" | "name" | "reopen_days" | "notify_email" | "expected_version"; output: "version" };
    "organization.delete": { input: "organization_id"; output: never };
    "membership.add": { input: "organization_id" | "user_id" | "member_role"; output: "membership_id" };
    "membership.remove": { input: "membership_id"; output: never };
    "team.create": { input: "organization_id" | "name"; output: "team_id" };
    "team.delete": { input: "team_id"; output: never };
    "ticket.open": { input: "organization_id" | "title" | "channel" | "body" | "priority" | "category_id" | "due_at"; output: "ticket_id" | "reference" | "due_at" };
    "ticket.update": { input: "ticket_id" | "title" | "priority" | "due_at" | "category_id" | "expected_version"; output: "version" };
    "ticket.score": { input: "ticket_id" | "internal_score"; output: "version" };
    "ticket.assign": { input: "ticket_id" | "assignee_id" | "team_id" | "expected_version"; output: "version" };
    "ticket.setStatus": { input: "ticket_id" | "status" | "expected_version"; output: "version" | "status" };
    "ticket.reopen": { input: "ticket_id"; output: "version" };
    "ticket.logTime": { input: "ticket_id" | "hours" | "expected_version"; output: "version" | "hours_spent" };
    "ticket.delete": { input: "ticket_id"; output: never };
    "message.post": { input: "ticket_id" | "kind" | "body"; output: "message_id" };
    "attachment.add": { input: "ticket_id" | "file" | "label" | "internal"; output: "attachment_id" };
    "attachment.remove": { input: "attachment_id"; output: never };
  };
  enums: {
    "TicketStatus": "open" | "pending" | "resolved" | "closed";
    "MessageKind": "reply" | "note";
    "MemberRole": "agent" | "supervisor" | "customer";
    "Channel": "web" | "email" | "phone";
  };
};
