import { field, fixed, group, interfaceFor, link, output, param, screen } from "vard-ui-spec";
import { type Service, service } from "./service.ts";

const ui = interfaceFor<Service>(service);

const users = ui.options("user.list", { value: "id", label: "name" });

export default ui.define({
  interface: {
    id: "helpdesk_web",
    name: "Helpdesk",
    version: "1.0.0",
    description: "The desk as staff see it.",
  },
  client: "web",
  languages: ["en", "nb"],
  start: "inbox",
  navigation: [
    { screen: "inbox", label: { en: "Inbox", nb: "Innboks" }, icon: "mail" },
    { screen: "breached", label: { en: "Overdue", nb: "Over fristen" }, icon: "warning" },
    { screen: "new_ticket", label: { en: "New ticket", nb: "Ny sak" }, icon: "add" },
    {
      screen: "organizations",
      label: { en: "Organizations", nb: "Organisasjoner" },
      icon: "users",
    },
  ],
  enums: {
    TicketStatus: {
      open: { en: "Open", nb: "Åpen" },
      pending: { en: "Waiting", nb: "Venter" },
      resolved: { en: "Resolved", nb: "Løst" },
      closed: { en: "Closed", nb: "Lukket" },
    },
    MessageKind: {
      reply: { en: "Reply", nb: "Svar" },
      note: { en: "Internal note", nb: "Internt notat" },
    },
    MemberRole: {
      agent: "Agent",
      supervisor: "Supervisor",
      customer: { en: "Customer", nb: "Kunde" },
    },
    Channel: {
      web: "Web",
      email: { en: "E-mail", nb: "E-post" },
      phone: { en: "Phone", nb: "Telefon" },
    },
  },
  screens: [
    screen("inbox", {
      title: { en: "Inbox", nb: "Innboks" },
      show: ui.list("ticket.inbox", {
        filters: ["status", "unassigned", "q", "min_score"],
        columns: [
          "reference",
          "title",
          "status",
          "priority",
          { field: "internal_score", label: { en: "Score", nb: "Poeng" } },
          { field: "organization.name", label: { en: "Organization", nb: "Organisasjon" } },
          { field: "assignee.name", label: { en: "Assignee", nb: "Tildelt" } },
          { field: "category.label", label: { en: "Category", nb: "Kategori" } },
          { field: "due_at", label: { en: "Due", nb: "Frist" } },
        ],
        sort: [{ field: "priority", dir: "asc" }, "due_at"],
        density: "compact",
        open: { screen: "ticket", params: { ticket_id: field("id") } },
        rowActions: [
          ui.action("ticket.setStatus", {
            label: { en: "Wait", nb: "Vent" },
            icon: "time",
            values: {
              ticket_id: field("id"),
              expected_version: field("version"),
              status: fixed("pending"),
            },
          }),
        ],
        empty: { en: "No tickets here.", nb: "Ingen saker her." },
      }),
    }),

    screen("breached", {
      title: { en: "Past their due time", nb: "Over fristen" },
      show: ui.list("ticket.breached", {
        columns: [
          "reference",
          "title",
          "priority",
          "due_at",
          { field: "assignee.name", label: "Assignee" },
        ],
        sort: ["due_at"],
        open: { screen: "ticket", params: { ticket_id: field("id") } },
        empty: { en: "Nothing is late.", nb: "Ingenting er forsinket." },
      }),
    }),

    screen("new_ticket", {
      title: { en: "New ticket", nb: "Ny sak" },
      show: ui.form("ticket.open", {
        fields: [
          {
            input: "organization_id",
            label: { en: "Organization", nb: "Organisasjon" },
            options: ui.options("organization.list", { value: "id", label: "name" }),
          },
          "title",
          "channel",
          { input: "body", label: { en: "What is it about?", nb: "Hva gjelder det?" } },
          "priority",
          { input: "category_id", label: { en: "Category", nb: "Kategori" } },
          {
            input: "due_at",
            label: { en: "Due", nb: "Frist" },
            help: {
              en: "Leave it empty to use the policy of the organization.",
              nb: "La den stå tom for å bruke organisasjonens regel.",
            },
          },
        ],
        submit: { en: "Open ticket", nb: "Opprett sak" },
        emphasis: "primary",
        after: { screen: "ticket", params: { ticket_id: output("ticket_id") } },
      }),
    }),

    screen("ticket", {
      title: { en: "Ticket", nb: "Sak" },
      params: { ticket_id: "uuid" },
      show: group(
        [
          group(
            [
              ui.detail("ticket.get", {
                params: { ticket_id: param("ticket_id") },
                fields: [
                  "reference",
                  "title",
                  "status",
                  "priority",
                  { field: "internal_score", label: { en: "Score", nb: "Poeng" } },
                  { field: "hours_spent", label: { en: "Hours", nb: "Timer" } },
                  { field: "organization.name", label: { en: "Organization", nb: "Organisasjon" } },
                  { field: "requester.name", label: { en: "Requester", nb: "Innmelder" } },
                  { field: "assignee.name", label: { en: "Assignee", nb: "Tildelt" } },
                  { field: "team.name", label: "Team" },
                  { field: "category.label", label: { en: "Category", nb: "Kategori" } },
                  { field: "due_at", label: { en: "Due", nb: "Frist" } },
                  "resolved_at",
                  "reopen_until",
                  "created_at",
                ],
                actions: [
                  ui.form("ticket.update", {
                    title: { en: "Change", nb: "Endre" },
                    fields: [
                      { input: "title", initial: field("title") },
                      { input: "priority", initial: field("priority") },
                      { input: "due_at", initial: field("due_at") },
                      "category_id",
                    ],
                    values: { ticket_id: field("id"), expected_version: field("version") },
                    submit: { en: "Save", nb: "Lagre" },
                  }),
                  ui.form("ticket.assign", {
                    title: { en: "Assign", nb: "Tildel" },
                    fields: [
                      { input: "assignee_id", initial: field("assignee_id"), options: users },
                      {
                        input: "team_id",
                        initial: field("team_id"),
                        options: ui.options("team.list", {
                          value: "id",
                          label: "name",
                          params: { organization_id: field("organization_id") },
                        }),
                      },
                    ],
                    values: { ticket_id: field("id"), expected_version: field("version") },
                  }),
                  ui.form("ticket.logTime", {
                    title: { en: "Log time", nb: "Før timer" },
                    fields: [{ input: "hours", label: { en: "Hours", nb: "Timer" } }],
                    values: { ticket_id: field("id"), expected_version: field("version") },
                  }),
                  ui.form("ticket.score", {
                    fields: [{ input: "internal_score", initial: field("internal_score") }],
                    values: { ticket_id: field("id") },
                  }),
                  ui.action("ticket.setStatus", {
                    label: { en: "Resolve", nb: "Løs" },
                    icon: "check",
                    values: {
                      ticket_id: field("id"),
                      expected_version: field("version"),
                      status: fixed("resolved"),
                    },
                    confirm: {
                      en: "Resolve this ticket? The requester gets an e-mail.",
                      nb: "Løse denne saken? Innmelderen får en e-post.",
                    },
                    emphasis: "primary",
                  }),
                  ui.action("ticket.setStatus", {
                    label: { en: "Close", nb: "Lukk" },
                    icon: "lock",
                    values: {
                      ticket_id: field("id"),
                      expected_version: field("version"),
                      status: fixed("closed"),
                    },
                    confirm: {
                      en: "Close this ticket? It cannot be opened again.",
                      nb: "Lukke denne saken? Den kan ikke åpnes igjen.",
                    },
                  }),
                  ui.action("ticket.reopen", {
                    label: { en: "Reopen", nb: "Åpne igjen" },
                    icon: "refresh",
                    values: { ticket_id: field("id") },
                  }),
                  ui.action("ticket.delete", {
                    label: { en: "Delete", nb: "Slett" },
                    icon: "delete",
                    values: { ticket_id: field("id") },
                    confirm: {
                      en: "Delete this ticket with its messages and attachments?",
                      nb: "Slette denne saken med meldinger og vedlegg?",
                    },
                    emphasis: "danger",
                    after: "back",
                  }),
                  link(
                    { en: "The organization", nb: "Organisasjonen" },
                    {
                      screen: "organization",
                      params: { organization_id: field("organization_id") },
                    },
                    { icon: "forward" },
                  ),
                ],
                missing: { en: "This ticket is gone.", nb: "Denne saken finnes ikke." },
              }),
            ],
            { title: { en: "Ticket", nb: "Sak" } },
          ),
          group(
            [
              ui.list("message.list", {
                params: { ticket_id: param("ticket_id") },
                filters: ["kind"],
                columns: [
                  { field: "created_at", label: { en: "When", nb: "Når" } },
                  { field: "created_by.name", label: { en: "From", nb: "Fra" } },
                  "kind",
                  { field: "body", label: { en: "Message", nb: "Melding" } },
                ],
                sort: ["created_at"],
                layout: "cards",
                empty: { en: "No messages yet.", nb: "Ingen meldinger ennå." },
              }),
              ui.form("message.post", {
                title: { en: "Answer", nb: "Svar" },
                fields: ["kind", { input: "body", label: { en: "Message", nb: "Melding" } }],
                values: { ticket_id: param("ticket_id") },
                submit: { en: "Send", nb: "Send" },
                emphasis: "primary",
              }),
            ],
            { title: { en: "Messages", nb: "Meldinger" } },
          ),
          group(
            [
              ui.list("attachment.list", {
                params: { ticket_id: param("ticket_id") },
                columns: ["file", "label", "internal", "created_at"],
                sort: [{ field: "created_at", dir: "desc" }],
                rowActions: [
                  ui.action("attachment.remove", {
                    label: { en: "Remove", nb: "Fjern" },
                    icon: "delete",
                    values: { attachment_id: field("id") },
                    confirm: { en: "Remove this file?", nb: "Fjerne denne filen?" },
                    emphasis: "danger",
                  }),
                ],
                empty: { en: "No files.", nb: "Ingen filer." },
              }),
              ui.form("attachment.add", {
                title: { en: "Add a file", nb: "Legg til en fil" },
                fields: [
                  "file",
                  "label",
                  {
                    input: "internal",
                    help: { en: "The customer does not see it.", nb: "Kunden ser den ikke." },
                  },
                ],
                values: { ticket_id: param("ticket_id") },
                submit: { en: "Upload", nb: "Last opp" },
              }),
            ],
            { title: { en: "Files", nb: "Filer" } },
          ),
        ],
        { layout: "tabs" },
      ),
    }),

    screen("organizations", {
      title: { en: "Organizations", nb: "Organisasjoner" },
      show: group([
        ui.list("organization.list", {
          filters: ["q"],
          columns: ["name", "slug", "ticket_prefix", "reopen_days", "notify_email", "created_at"],
          sort: ["name"],
          open: { screen: "organization", params: { organization_id: field("id") } },
          empty: { en: "You are a member of no organization.", nb: "Du er ikke medlem av noen." },
        }),
        ui.form("organization.create", {
          title: { en: "New organization", nb: "Ny organisasjon" },
          fields: [
            "name",
            { input: "slug", help: "a-z, 0-9 and -" },
            {
              input: "ticket_prefix",
              help: { en: "Two to five capital letters.", nb: "To til fem store bokstaver." },
            },
            "reopen_days",
            "notify_email",
          ],
          after: { screen: "organization", params: { organization_id: output("organization_id") } },
        }),
      ]),
    }),

    screen("organization", {
      title: { en: "Organization", nb: "Organisasjon" },
      params: { organization_id: "uuid" },
      show: group(
        [
          group(
            [
              ui.detail("organization.get", {
                params: { organization_id: param("organization_id") },
                fields: ["name", "slug", "ticket_prefix", "reopen_days", "notify_email"],
                actions: [
                  ui.form("organization.update", {
                    fields: [
                      { input: "name", initial: field("name") },
                      { input: "reopen_days", initial: field("reopen_days") },
                      { input: "notify_email", initial: field("notify_email") },
                    ],
                    values: { organization_id: field("id"), expected_version: field("version") },
                  }),
                  ui.action("organization.delete", {
                    label: { en: "Delete", nb: "Slett" },
                    icon: "delete",
                    values: { organization_id: field("id") },
                    confirm: {
                      en: "Delete the organization with every ticket in it?",
                      nb: "Slette organisasjonen med alle sakene i den?",
                    },
                    emphasis: "danger",
                    after: { screen: "organizations" },
                  }),
                ],
              }),
              ui.list("ticket.inbox", {
                id: "organization_tickets",
                params: { organization_id: param("organization_id") },
                filters: ["status"],
                columns: ["reference", "title", "status", "priority"],
                sort: [{ field: "created_at", dir: "desc" }],
                open: { screen: "ticket", params: { ticket_id: field("id") } },
              }),
            ],
            { title: { en: "About", nb: "Om" } },
          ),
          group(
            [
              ui.list("membership.list", {
                params: { organization_id: param("organization_id") },
                filters: ["member_role"],
                columns: [
                  { field: "user.name", label: { en: "Name", nb: "Navn" } },
                  { field: "user.email", label: { en: "E-mail", nb: "E-post" } },
                  { field: "member_role", label: { en: "Role", nb: "Rolle" } },
                ],
                sort: ["member_role"],
                rowActions: [
                  ui.action("membership.remove", {
                    label: { en: "Remove", nb: "Fjern" },
                    values: { membership_id: field("id") },
                    confirm: { en: "Remove this member?", nb: "Fjerne dette medlemmet?" },
                    emphasis: "danger",
                  }),
                ],
              }),
              ui.form("membership.add", {
                title: { en: "Add a member", nb: "Legg til et medlem" },
                fields: [
                  { input: "user_id", label: { en: "User", nb: "Bruker" }, options: users },
                  "member_role",
                ],
                values: { organization_id: param("organization_id") },
              }),
            ],
            { title: { en: "Members", nb: "Medlemmer" } },
          ),
          group(
            [
              ui.list("team.list", {
                params: { organization_id: param("organization_id") },
                columns: ["name"],
                sort: ["name"],
                rowActions: [
                  ui.action("team.delete", {
                    label: { en: "Delete", nb: "Slett" },
                    values: { team_id: field("id") },
                    confirm: {
                      en: "Delete this team? Its tickets lose their team.",
                      nb: "Slette dette teamet? Sakene mister teamet sitt.",
                    },
                  }),
                ],
              }),
              ui.form("team.create", {
                fields: ["name"],
                values: { organization_id: param("organization_id") },
              }),
              ui.list("sla.list", {
                params: { organization_id: param("organization_id") },
                columns: ["name", "priority", "response_minutes"],
                sort: ["priority"],
                empty: { en: "No policies.", nb: "Ingen regler." },
              }),
            ],
            { title: { en: "Teams and policies", nb: "Team og regler" } },
          ),
        ],
        { layout: "tabs" },
      ),
    }),
  ],
});
