import {
  allow,
  choiceSet,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  hasMany,
  port,
  view,
  write,
} from "vard-spec";

// ---------------------------------------------------------------- types

const TicketStatus = enumType("TicketStatus", ["open", "pending", "resolved", "closed"], {
  description: "Where a ticket is in its life.",
});
const MessageKind = enumType("MessageKind", ["reply", "note"], {
  description: "A reply is read by the customer. A note is only for staff.",
});
const Channel = enumType("Channel", ["web", "email", "phone"], {
  description: "How a ticket came in.",
});
const MemberRole = enumType("MemberRole", ["agent", "supervisor", "customer"], {
  description: "What a user is inside one organization.",
});

const category = choiceSet("category", {
  description: "What a ticket is about.",
  clients: ["web", "portal", "assistant"],
  managed_by_roles: ["admin", "supervisor"],
});

// ---------------------------------------------------------------- rules

const STAFF = ["agent", "supervisor"];

/** The caller is a member of the organization at the end of `path`. */
const memberOf = (path: string) =>
  e.exists(`${path}.memberships`, "m", (m) => e.eq(m.user_id, "actor.id"));

/** The caller is an agent or a supervisor in the organization at the end of `path`. */
const staffOf = (path: string) =>
  e.exists(`${path}.memberships`, "m", (m) =>
    e.and(e.eq(m.user_id, "actor.id"), e.in(m.member_role, STAFF)),
  );

// ---------------------------------------------------------------- entities

const User = entity("User", {
  track_creator: false,
  fields: {
    name: f.string().length(1, 120),
    email: f.email().unique(),
  },
  relations: { memberships: hasMany("Membership", "user_id") },
  visibility: {
    row: allow.any(
      allow.self(),
      allow.role("admin"),
      // Everyone who shares an organization with the user.
      allow.where(
        e.exists("row.memberships.organization.memberships", "peer", (peer) =>
          e.eq(peer.user_id, "actor.id"),
        ),
      ),
    ),
    open: ["name"],
    fields: { email: allow.any(allow.self(), allow.role("admin", "supervisor", "agent")) },
  },
});

const Organization = entity("Organization", {
  description: "A customer of the support desk. Everything else belongs to one.",
  fields: {
    name: f.string().length(1, 120),
    slug: f.string().length(2, 40).pattern("[a-z0-9]+(-[a-z0-9]+)*").unique(),
    ticket_prefix: f.string().pattern("[A-Z]{2,5}"),
    ticket_counter: f.int().min(0).default(0),
    reopen_days: f.int().min(0).max(90).default(7),
    notify_email: f.email().nullable(),
  },
  relations: {
    memberships: hasMany("Membership", "organization_id"),
    teams: hasMany("Team", "organization_id"),
    tickets: hasMany("Ticket", "organization_id"),
  },
  visibility: {
    row: allow.any(
      allow.role("admin"),
      allow.where(e.exists("row.memberships", "m", (m) => e.eq(m.user_id, "actor.id"))),
    ),
    open: ["name", "slug", "ticket_prefix", "reopen_days", "version", "created_at"],
    fields: { notify_email: allow.any(allow.role("admin"), allow.where(staffOf("row"))) },
  },
});

const Membership = entity("Membership", {
  description: "A user in an organization, with a role in it.",
  fields: {
    organization_id: f.ref("Organization").onDelete("cascade"),
    user_id: f.ref("User").onDelete("cascade"),
    member_role: f.enum(MemberRole),
  },
  indexes: [{ fields: ["organization_id", "user_id"], unique: true }],
  visibility: {
    row: allow.any(
      allow.role("admin"),
      allow.owner("user_id"),
      allow.where(staffOf("row.organization")),
    ),
    open: ["organization_id", "user_id", "member_role", "created_at"],
  },
});

const Team = entity("Team", {
  fields: {
    organization_id: f.ref("Organization"), // restrict: an organization with teams cannot be deleted
    name: f.string().length(1, 80),
  },
  indexes: [{ fields: ["organization_id", "name"], unique: true }],
  visibility: {
    row: allow.any(allow.role("admin"), allow.where(staffOf("row.organization"))),
    open: ["organization_id", "name"],
  },
});

const SlaPolicy = entity("SlaPolicy", {
  description: "How fast a ticket of a given priority must be answered.",
  fields: {
    organization_id: f.ref("Organization").onDelete("cascade"),
    name: f.string().length(1, 80),
    priority: f.int().min(1).max(5),
    response_minutes: f.int().min(1).max(10080),
  },
  indexes: [{ fields: ["organization_id", "priority"], unique: true }],
  visibility: {
    row: allow.any(allow.role("admin"), allow.where(staffOf("row.organization"))),
    open: ["organization_id", "name", "priority", "response_minutes"],
  },
});

const Ticket = entity("Ticket", {
  fields: {
    organization_id: f.ref("Organization").onDelete("cascade"),
    team_id: f.ref("Team").nullable().onDelete("set_null"),
    requester_id: f.ref("User"),
    assignee_id: f.ref("User").nullable().onDelete("set_null"),
    category_id: f.choice(category).nullable(),
    reference: f.string().pattern("[A-Z]{2,5}-[0-9]{1,9}").unique(),
    title: f.string().length(1, 200),
    channel: f.enum(Channel),
    status: f.enum(TicketStatus).default("open"),
    priority: f.int().min(1).max(5).default(3),
    internal_score: f
      .int()
      .min(0)
      .max(100)
      .nullable()
      .describe("How the desk ranks it. Staff only."),
    hours_spent: f.decimal(2).min("0").max("9999.99").default("0.00"),
    due_at: f.timestamp().nullable(),
    resolved_at: f.timestamp().nullable(),
    reopen_until: f.timestamp().nullable(),
  },
  relations: {
    messages: hasMany("Message", "ticket_id"),
    attachments: hasMany("Attachment", "ticket_id"),
  },
  indexes: [{ fields: ["organization_id", "status"] }],
  invariants: {
    resolved_has_time: e.or(e.in("row.status", ["open", "pending"]), e.notNull("row.resolved_at")),
    due_after_created: e.or(e.isNull("row.due_at"), e.gt("row.due_at", "row.created_at")),
  },
  visibility: {
    row: allow.any(
      allow.role("admin"),
      allow.where(staffOf("row.organization")),
      // The customer who asked, while they are still a member.
      allow.all(allow.owner("requester_id"), allow.where(memberOf("row.organization"))),
    ),
    open: [
      "organization_id",
      "team_id",
      "requester_id",
      "assignee_id",
      "category_id",
      "reference",
      "title",
      "channel",
      "status",
      "priority",
      "due_at",
      "resolved_at",
      "reopen_until",
      "version",
      "created_at",
      "updated_at",
    ],
    fields: {
      internal_score: allow.any(allow.role("admin"), allow.where(staffOf("row.organization"))),
      hours_spent: allow.any(allow.role("admin"), allow.where(staffOf("row.organization"))),
    },
  },
});

const Message = entity("Message", {
  fields: {
    ticket_id: f.ref("Ticket").onDelete("cascade"),
    kind: f.enum(MessageKind),
    body: f.string().length(1, 10000),
  },
  visibility: {
    row: allow.any(
      allow.role("admin"),
      allow.where(staffOf("row.ticket.organization")),
      // A customer reads the replies on their own tickets, never the notes.
      allow.where(
        e.and(
          e.eq("row.kind", "reply"),
          e.exists("row.ticket", "t", (t) =>
            e.and(e.eq(t.requester_id, "actor.id"), memberOf("t.organization")),
          ),
        ),
      ),
    ),
    open: ["ticket_id", "kind", "body", "created_at", "created_by_id"],
  },
});

const Attachment = entity("Attachment", {
  fields: {
    ticket_id: f.ref("Ticket").onDelete("cascade"),
    message_id: f.ref("Message").nullable().onDelete("set_null"),
    internal: f.bool().default(false),
    label: f.string().maxLength(120).nullable(),
    file: f.file({
      accept: ["image/png", "image/jpeg", "application/pdf", "text/plain"],
      max_bytes: 2_000_000,
    }),
  },
  visibility: {
    row: allow.any(
      allow.role("admin"),
      allow.where(staffOf("row.ticket.organization")),
      allow.where(
        e.and(
          e.eq("row.internal", false),
          e.exists("row.ticket", "t", (t) =>
            e.and(e.eq(t.requester_id, "actor.id"), memberOf("t.organization")),
          ),
        ),
      ),
    ),
    open: ["ticket_id", "message_id", "internal", "label", "file", "created_at", "created_by_id"],
  },
});

// ---------------------------------------------------------------- events and ports

const TicketOpened = event("TicketOpened", {
  payload: { ticket_id: f.uuid(), organization_id: f.uuid(), reference: f.string() },
});
const TicketResolved = event("TicketResolved", {
  payload: { ticket_id: f.uuid(), hours_spent: f.decimal(2) },
});
const MessagePosted = event("MessagePosted", {
  payload: { message_id: f.uuid(), ticket_id: f.uuid(), kind: f.enum(MessageKind) },
});
const Mail = port("Mail", {
  description: "Sends e-mail.",
  methods: {
    sendMail: {
      input: { to: f.email(), subject: f.string(), text: f.string() },
      output: { accepted: f.bool() },
    },
  },
});

// ---------------------------------------------------------------- views

const STAFF_AND_AI = ["web", "assistant"];
const EVERYONE = ["web", "portal", "assistant", "mobile"];

const views = [
  view("user.list", {
    from: User,
    clients: ["web"],
    params: { q: f.string().maxLength(80).optional() },
    where: e.given("param.q", e.contains("row.name", "param.q")),
    fields: ["id", "name", "email"],
    sort_by: ["name"],
  }),
  view("organization.list", {
    from: Organization,
    clients: ["web", "portal"],
    params: { q: f.string().maxLength(80).optional() },
    where: e.given("param.q", e.contains("row.name", "param.q")),
    fields: [
      "id",
      "version",
      "name",
      "slug",
      "ticket_prefix",
      "reopen_days",
      "notify_email",
      "created_at",
    ],
    sort_by: ["name", "created_at"],
    count: true,
  }),
  view("organization.get", {
    from: Organization,
    clients: ["web"],
    params: { organization_id: f.ref(Organization) },
    where: e.eq("row.id", "param.organization_id"),
    fields: ["id", "version", "name", "slug", "ticket_prefix", "reopen_days", "notify_email"],
    include: {
      memberships: {
        fields: ["id", "member_role", "user_id"],
        include: { user: { fields: ["name", "email"] } },
        sort_by: [{ field: "created_at", dir: "asc" }],
        limit: 100,
      },
      teams: { fields: ["id", "name"], sort_by: [{ field: "name", dir: "asc" }] },
    },
  }),
  view("membership.list", {
    from: Membership,
    clients: ["web"],
    params: { organization_id: f.ref(Organization), member_role: f.enum(MemberRole).optional() },
    where: [
      e.eq("row.organization_id", "param.organization_id"),
      e.given("param.member_role", e.eq("row.member_role", "param.member_role")),
    ],
    fields: ["id", "organization_id", "user_id", "member_role", "created_at"],
    include: { user: { fields: ["name", "email"] } },
    sort_by: ["created_at", "member_role"],
    count: true,
  }),
  view("team.list", {
    from: Team,
    clients: ["web"],
    params: { organization_id: f.ref(Organization).optional() },
    where: e.given("param.organization_id", e.eq("row.organization_id", "param.organization_id")),
    fields: ["id", "organization_id", "name"],
    include: { organization: { fields: ["name"] } },
    sort_by: ["name"],
  }),
  view("sla.list", {
    from: SlaPolicy,
    clients: ["web"],
    params: { organization_id: f.ref(Organization) },
    where: e.eq("row.organization_id", "param.organization_id"),
    fields: ["id", "name", "priority", "response_minutes"],
    sort_by: ["priority"],
  }),
  view("ticket.inbox", {
    description: "The tickets of the desk, for staff and for the assistant.",
    from: Ticket,
    clients: STAFF_AND_AI,
    params: {
      status: f.enum(TicketStatus).optional(),
      organization_id: f.ref(Organization).optional(),
      assignee_id: f.ref(User).optional(),
      unassigned: f.bool().default(false),
      min_score: f.int().min(0).max(100).optional(),
      min_hours: f.decimal(2).optional(),
      q: f.string().maxLength(80).optional(),
    },
    where: [
      e.given("param.status", e.eq("row.status", "param.status")),
      e.given("param.organization_id", e.eq("row.organization_id", "param.organization_id")),
      e.given("param.assignee_id", e.eq("row.assignee_id", "param.assignee_id")),
      e.or(e.eq("param.unassigned", false), e.isNull("row.assignee_id")),
      e.given("param.min_score", e.gte("row.internal_score", "param.min_score")),
      e.given("param.min_hours", e.gte("row.hours_spent", "param.min_hours")),
      e.given("param.q", e.contains("row.title", "param.q")),
    ],
    fields: [
      "id",
      "version",
      "reference",
      "title",
      "status",
      "priority",
      "internal_score",
      "hours_spent",
      "assignee_id",
      "due_at",
    ],
    include: {
      organization: { fields: ["name"] },
      assignee: { fields: ["name"] },
      category: { fields: ["label", "color"] },
    },
    sort_by: ["priority", "due_at", "created_at", "internal_score", "hours_spent", "title"],
    count: true,
    default_limit: 20,
    max_limit: 50,
  }),
  view("ticket.breached", {
    description: "Tickets that are past their due time and not yet resolved.",
    from: Ticket,
    clients: ["web"],
    where: [e.in("row.status", ["open", "pending"]), e.lt("row.due_at", "request.now")],
    fields: ["id", "reference", "title", "priority", "due_at"],
    include: { assignee: { fields: ["name"] } },
    sort_by: ["due_at"],
    count: true,
  }),
  view("ticket.mine", {
    description: "The tickets a customer has asked about.",
    from: Ticket,
    clients: ["portal", "mobile"],
    params: { status: f.enum(TicketStatus).optional() },
    where: [
      e.eq("row.requester_id", "actor.id"),
      e.given("param.status", e.eq("row.status", "param.status")),
    ],
    fields: [
      "id",
      "version",
      "reference",
      "title",
      "status",
      "priority",
      "reopen_until",
      "created_at",
    ],
    include: { organization: { fields: ["name"] } },
    sort_by: ["created_at", "status"],
    count: true,
  }),
  view("ticket.get", {
    from: Ticket,
    clients: EVERYONE,
    params: { ticket_id: f.ref(Ticket) },
    where: e.eq("row.id", "param.ticket_id"),
    fields: [
      "id",
      "version",
      "organization_id",
      "reference",
      "title",
      "status",
      "priority",
      "internal_score",
      "hours_spent",
      "assignee_id",
      "team_id",
      "due_at",
      "resolved_at",
      "reopen_until",
      "created_at",
      "updated_at",
    ],
    include: {
      organization: { fields: ["name", "reopen_days"] },
      requester: { fields: ["name"] },
      assignee: { fields: ["name"] },
      team: { fields: ["name"] },
      category: { fields: ["key", "label"] },
      messages: {
        fields: ["id", "kind", "body", "created_at"],
        include: { created_by: { fields: ["name"] } },
        sort_by: [{ field: "created_at", dir: "asc" }],
        limit: 200,
      },
      attachments: { fields: ["id", "label", "file", "internal"] },
    },
  }),
  view("message.list", {
    from: Message,
    clients: EVERYONE,
    params: { ticket_id: f.ref(Ticket), kind: f.enum(MessageKind).optional() },
    where: [
      e.eq("row.ticket_id", "param.ticket_id"),
      e.given("param.kind", e.eq("row.kind", "param.kind")),
    ],
    fields: ["id", "ticket_id", "kind", "body", "created_at", "created_by_id"],
    include: { created_by: { fields: ["name"] } },
    sort_by: ["created_at", "kind"],
    count: true,
  }),
  view("attachment.list", {
    from: Attachment,
    clients: ["web", "portal"],
    params: { ticket_id: f.ref(Ticket) },
    where: e.eq("row.ticket_id", "param.ticket_id"),
    fields: ["id", "ticket_id", "message_id", "internal", "label", "file", "created_at"],
    sort_by: ["created_at"],
  }),
];

// ---------------------------------------------------------------- commands

const admin = allow.role("admin");
/** A supervisor of the organization at the end of `path`. */
const supervisorOf = (path: string) =>
  allow.where(
    e.exists(`${path}.memberships`, "m", (m) =>
      e.and(e.eq(m.user_id, "actor.id"), e.eq(m.member_role, "supervisor")),
    ),
  );
const ticketStaff = allow.any(admin, allow.where(staffOf("target.organization")));
const ticketRequester = allow.all(
  allow.owner("requester_id"),
  allow.where(memberOf("target.organization")),
);

const commands = [
  command("organization.create", {
    access: admin,
    idempotency: "required",
    input: {
      name: Organization.fields.name,
      slug: Organization.fields.slug,
      ticket_prefix: Organization.fields.ticket_prefix,
      reopen_days: Organization.fields.reopen_days,
      notify_email: Organization.fields.notify_email,
    },
    output: { organization_id: f.uuid(), version: f.int() },
    writes: [
      write.create(Organization, "name", "slug", "ticket_prefix", "reopen_days", "notify_email"),
    ],
  }),
  command("organization.update", {
    description: "A key that is left out is not changed. notify_email can be set to null.",
    access: admin,
    input: {
      organization_id: f.ref(Organization),
      name: Organization.fields.name.optional(),
      reopen_days: f.int().min(0).max(90).optional(),
      notify_email: f.email().nullable().optional(),
    },
    output: { version: f.int() },
    target: { entity: Organization, by: "organization_id", check_version: true },
    writes: [write.update(Organization, "name", "reopen_days", "notify_email")],
  }),
  command("organization.delete", {
    description: "Deletes the organization with its members, policies and tickets. Teams stop it.",
    access: admin,
    input: { organization_id: f.ref(Organization) },
    target: { entity: Organization, by: "organization_id" },
    writes: [write.delete(Organization)],
  }),
  command("membership.add", {
    access: allow.any(admin, supervisorOf("target")),
    input: {
      organization_id: f.ref(Organization),
      user_id: f.ref(User),
      member_role: f.enum(MemberRole),
    },
    output: { membership_id: f.uuid() },
    target: { entity: Organization, by: "organization_id" },
    writes: [write.create(Membership, "organization_id", "user_id", "member_role")],
  }),
  command("membership.remove", {
    access: allow.any(admin, supervisorOf("target.organization")),
    input: { membership_id: f.ref(Membership) },
    target: { entity: Membership, by: "membership_id" },
    writes: [write.delete(Membership)],
  }),
  command("team.create", {
    access: allow.any(admin, supervisorOf("target")),
    input: { organization_id: f.ref(Organization), name: Team.fields.name },
    output: { team_id: f.uuid() },
    target: { entity: Organization, by: "organization_id" },
    writes: [write.create(Team, "organization_id", "name")],
  }),
  command("team.delete", {
    description: "Tickets of the team lose their team.",
    access: allow.any(admin, supervisorOf("target.organization")),
    input: { team_id: f.ref(Team) },
    target: { entity: Team, by: "team_id" },
    writes: [write.delete(Team)],
  }),
  command("ticket.open", {
    access: allow.any(admin, allow.where(memberOf("target"))),
    clients: ["web", "portal"],
    idempotency: "required",
    input: {
      organization_id: f.ref(Organization),
      title: Ticket.fields.title,
      channel: Ticket.fields.channel,
      body: Message.fields.body,
      priority: Ticket.fields.priority,
      category_id: f.choice(category).optional(),
      due_at: f.timestamp().nullable().optional(),
    },
    output: { ticket_id: f.uuid(), reference: f.string(), due_at: f.timestamp().nullable() },
    target: { entity: Organization, by: "organization_id" },
    reads: [SlaPolicy],
    writes: [
      write.create(
        Ticket,
        "organization_id",
        "requester_id",
        "reference",
        "title",
        "channel",
        "priority",
        "category_id",
        "due_at",
      ),
      write.create(Message, "ticket_id", "kind", "body"),
      write.update(Organization, "ticket_counter"),
    ],
    emits: [TicketOpened],
    uses_ports: [Mail],
  }),
  command("ticket.update", {
    description: "A key that is left out is not changed.",
    access: { permit: ticketStaff, forbid: forbid.where(e.eq("target.status", "closed")) },
    input: {
      ticket_id: f.ref(Ticket),
      title: Ticket.fields.title.optional(),
      priority: f.int().min(1).max(5).optional(),
      due_at: f.timestamp().nullable().optional(),
      category_id: f.choice(category).nullable().optional(),
    },
    output: { version: f.int() },
    target: { entity: Ticket, by: "ticket_id", check_version: true },
    writes: [write.update(Ticket, "title", "priority", "due_at", "category_id")],
  }),
  command("ticket.score", {
    description: "Sets or clears the internal score. The assistant may do this.",
    access: ticketStaff,
    clients: ["web", "assistant"],
    input: { ticket_id: f.ref(Ticket), internal_score: Ticket.fields.internal_score },
    output: { version: f.int() },
    target: { entity: Ticket, by: "ticket_id" },
    writes: [write.update(Ticket, "internal_score")],
  }),
  command("ticket.assign", {
    description: "Supervisors assign anyone. An agent can only take a ticket.",
    access: allow.any(
      admin,
      supervisorOf("target.organization"),
      allow.all(
        allow.where(staffOf("target.organization")),
        allow.where(e.eq("input.assignee_id", "actor.id")),
      ),
    ),
    input: {
      ticket_id: f.ref(Ticket),
      assignee_id: f.ref(User).nullable(),
      team_id: f.ref(Team).nullable().optional(),
    },
    output: { version: f.int() },
    errors: { AssigneeNotStaff: 422, TeamNotInOrganization: 422 },
    target: { entity: Ticket, by: "ticket_id", check_version: true },
    reads: [Membership, Team],
    writes: [write.update(Ticket, "assignee_id", "team_id")],
  }),
  command("ticket.setStatus", {
    access: ticketStaff,
    input: { ticket_id: f.ref(Ticket), status: f.enum(TicketStatus) },
    output: { version: f.int(), status: f.enum(TicketStatus) },
    errors: { InvalidTransition: 409 },
    target: { entity: Ticket, by: "ticket_id", check_version: true },
    reads: [Organization, User],
    writes: [write.update(Ticket, "status", "resolved_at", "reopen_until")],
    emits: [TicketResolved],
    uses_ports: [Mail],
  }),
  command("ticket.reopen", {
    description: "A resolved ticket can be opened again until reopen_until.",
    access: allow.all(
      allow.any(ticketStaff, ticketRequester),
      allow.where(e.eq("target.status", "resolved")),
      allow.where(e.gte("target.reopen_until", "request.now")),
    ),
    clients: ["web", "portal"],
    input: { ticket_id: f.ref(Ticket) },
    output: { version: f.int() },
    target: { entity: Ticket, by: "ticket_id" },
    writes: [write.update(Ticket, "status", "resolved_at", "reopen_until")],
  }),
  command("ticket.logTime", {
    access: { permit: ticketStaff, forbid: forbid.where(e.eq("target.status", "closed")) },
    input: { ticket_id: f.ref(Ticket), hours: f.decimal(2).min("0.01").max("24") },
    output: { version: f.int(), hours_spent: f.decimal(2) },
    target: { entity: Ticket, by: "ticket_id", check_version: true },
    writes: [write.update(Ticket, "hours_spent")],
  }),
  command("ticket.delete", {
    description: "Deletes a closed ticket with its messages and attachments.",
    access: { permit: admin, forbid: forbid.where(e.neq("target.status", "closed")) },
    input: { ticket_id: f.ref(Ticket) },
    target: { entity: Ticket, by: "ticket_id" },
    writes: [write.delete(Ticket)],
  }),
  command("message.post", {
    description: "A reply to the customer, or a note for staff. The assistant writes notes only.",
    access: {
      permit: allow.any(ticketStaff, ticketRequester),
      forbid: [
        forbid.where(e.eq("target.status", "closed")),
        // Only staff write notes.
        forbid.where(
          e.and(
            e.eq("input.kind", "note"),
            e.neq("actor.role", "admin"),
            e.not(staffOf("target.organization")),
          ),
        ),
        forbid.where(e.and(e.eq("actor.kind", "agent"), e.eq("input.kind", "reply"))),
      ],
    },
    clients: EVERYONE,
    input: {
      ticket_id: f.ref(Ticket),
      kind: f.enum(MessageKind).default("reply"),
      body: Message.fields.body,
    },
    output: { message_id: f.uuid() },
    target: { entity: Ticket, by: "ticket_id" },
    reads: [Organization],
    writes: [write.create(Message, "ticket_id", "kind", "body")],
    emits: [MessagePosted],
    uses_ports: [Mail],
  }),
  command("attachment.add", {
    access: {
      permit: allow.any(ticketStaff, ticketRequester),
      forbid: forbid.where(
        e.and(
          e.eq("input.internal", true),
          e.not(staffOf("target.organization")),
          e.neq("actor.role", "admin"),
        ),
      ),
    },
    clients: ["web", "portal"],
    input: {
      ticket_id: f.ref(Ticket),
      file: Attachment.fields.file,
      label: Attachment.fields.label.optional(),
      internal: Attachment.fields.internal,
    },
    output: { attachment_id: f.uuid() },
    target: { entity: Ticket, by: "ticket_id" },
    writes: [write.create(Attachment, "ticket_id", "file", "label", "internal")],
  }),
  command("attachment.remove", {
    description: "Staff remove any attachment. Others remove their own.",
    access: allow.any(admin, allow.where(staffOf("target.ticket.organization")), allow.owner()),
    clients: ["web", "portal"],
    input: { attachment_id: f.ref(Attachment) },
    target: { entity: Attachment, by: "attachment_id" },
    writes: [write.delete(Attachment)],
  }),
];

// ---------------------------------------------------------------- the service

export default defineService({
  service: {
    id: "helpdesk",
    name: "Helpdesk",
    version: "1.0.0",
    description: "A support desk for several organizations.",
  },
  clients: {
    web: { label: "Staff web", auth: "session", actor_kind: "user", default_exposed: true },
    portal: { label: "Customer portal", auth: "session", actor_kind: "user" },
    assistant: { label: "AI assistant", auth: "bearer", actor_kind: "agent" },
    mobile: { label: "Customer app", auth: "bearer", actor_kind: "user" },
  },
  roles: ["agent", "supervisor", "customer", "admin"],
  types: [TicketStatus, MessageKind, MemberRole, Channel],
  choice_sets: [category],
  entities: [User, Organization, Membership, Team, SlaPolicy, Ticket, Message, Attachment],
  views,
  commands,
  events: [TicketOpened, TicketResolved, MessagePosted],
  ports: [Mail],
});
