import {
  allow,
  command,
  defineService,
  e,
  entity,
  enumType,
  event,
  f,
  forbid,
  port,
  rel,
  view,
} from "@srv/spec";

const memberOfOrg = e.exists("organization.memberships", "m", (m) =>
  e.eq(m.user_id!, e.var("actor.id")),
);

const orgAccessRow = {
  permit: [allow.role("admin"), allow.actorKind("service"), allow.where(memberOfOrg)],
  forbid: [],
};

const orgMemberOfSelf = e.exists("memberships", "m", (m) => e.eq(m.user_id!, e.var("actor.id")));

const writeDenyRoles = [forbid.role("auditor"), forbid.actorKind("agent")];

/** Used by commands that create something inside an organization. */
const orgTarget = {
  name: "organization",
  entity: "Organization",
  by: "organization_id",
  on_not_found: "forbid",
  not_found_error: "OrgNotFound",
} as const;

const OrgStatus = enumType("OrgStatus", ["active", "suspended"]);
const OrgRole = enumType("OrgRole", ["owner", "member", "viewer"]);
const KycStatus = enumType("KycStatus", ["pending", "verified", "restricted"]);
const Currency = enumType("Currency", ["USD", "EUR", "GBP", "CHF"]);
const AccountType = enumType("AccountType", ["operating", "reserve", "escrow", "settlement"]);
const AccountStatus = enumType("AccountStatus", ["active", "frozen", "closed"]);
const RiskTier = enumType("RiskTier", ["low", "medium", "high"]);
const TransferStatus = enumType("TransferStatus", [
  "draft",
  "pending_approval",
  "approved",
  "rejected",
  "settled",
  "cancelled",
]);
const EntryDirection = enumType("EntryDirection", ["debit", "credit"]);
const ScreeningVerdict = enumType("ScreeningVerdict", ["clear", "review", "blocked"]);
const ApprovalDecision = enumType("ApprovalDecision", ["approved", "rejected"]);

export default defineService({
  service: {
    id: "ledger_vault",
    name: "LedgerVault Multi-Tenant Treasury",
    version: "1.0.0",
  },

  auth: {
    roles: ["auditor", "analyst", "treasurer", "approver", "admin"],
    default_role: "auditor",
  },

  clients: {
    treasury_web: {
      label: "Treasury Web Console",
      auth: "session",
      actor_kind: "user",
      default_exposed: true,
    },
    exec_mobile: {
      label: "Executive Mobile App",
      auth: "bearer",
      actor_kind: "user",
      default_exposed: true,
    },
    settlement_service: {
      label: "Settlement Worker Service",
      auth: "api_key",
      actor_kind: "service",
      default_exposed: false,
    },
    advisory_agent: {
      label: "Treasury Advisory AI Agent",
      auth: "api_key",
      actor_kind: "agent",
      default_exposed: false,
    },
  },

  types: [
    OrgStatus,
    OrgRole,
    KycStatus,
    Currency,
    AccountType,
    AccountStatus,
    RiskTier,
    TransferStatus,
    EntryDirection,
    ScreeningVerdict,
    ApprovalDecision,
  ],

  entities: [
    entity("Organization", {
      fields: {
        name: f.string().length(2, 120),
        slug: f.string().length(2, 64).unique(),
        base_currency: f.ref("Currency"),
        status: f.ref("OrgStatus").default("active"),
        tax_id: f.string().length(0, 64).nullable(),
      },
      relations: {
        memberships: rel.hasMany("OrgMembership", "organization_id"),
        legal_entities: rel.hasMany("LegalEntity", "organization_id"),
        accounts: rel.hasMany("TreasuryAccount", "organization_id"),
        transfers: rel.hasMany("Transfer", "organization_id"),
      },
      visibility: {
        row: {
          permit: [allow.role("admin"), allow.actorKind("service"), allow.where(orgMemberOfSelf)],
          forbid: [],
        },
        fields: {
          tax_id: {
            permit: [allow.role("admin", "treasurer", "auditor")],
            forbid: [forbid.actorKind("agent")],
          },
        },
      },
    }),

    entity("OrgMembership", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        user_id: f.ref("User").onDelete("cascade"),
        org_role: f.ref("OrgRole").default("member"),
      },
      indexes: [{ fields: ["organization_id", "user_id"], unique: true }],
      visibility: {
        row: {
          permit: [allow.role("admin"), allow.owner("user_id"), allow.where(memberOfOrg)],
          forbid: [],
        },
      },
    }),

    entity("LegalEntity", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        name: f.string().length(2, 120),
        code: f.string().length(2, 32).unique(),
        jurisdiction: f.string().length(2, 16),
        kyc_status: f.ref("KycStatus").default("pending"),
      },
      visibility: {
        row: orgAccessRow,
      },
    }),

    entity("TreasuryAccount", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        legal_entity_id: f.ref("LegalEntity").onDelete("restrict"),
        code: f.string().length(3, 32).unique(),
        name: f.string().length(2, 120),
        currency: f.ref("Currency"),
        account_type: f.ref("AccountType"),
        balance_cents: f.int().default(0),
        reserved_cents: f.int().default(0),
        daily_limit_cents: f.int().default(10000000),
        category_id: f
          .choice("account_category", {
            managed_by_roles: ["treasurer", "admin"],
          })
          .nullable(),
        status: f.ref("AccountStatus").default("active"),
        tax_account_ref: f.string().length(0, 64).nullable(),
      },
      relations: {
        ledger_lines: rel.hasMany("LedgerLine", "account_id"),
      },
      invariants: {
        non_negative_balance: e.gte(e.var("row.balance_cents"), 0),
        non_negative_reserved: e.gte(e.var("row.reserved_cents"), 0),
        positive_daily_limit: e.gt(e.var("row.daily_limit_cents"), 0),
      },
      visibility: {
        row: orgAccessRow,
        fields: {
          tax_account_ref: {
            permit: [allow.role("admin", "treasurer", "auditor")],
            forbid: [forbid.role("analyst"), forbid.actorKind("agent")],
          },
        },
      },
    }),

    entity("Counterparty", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        code: f.string().length(3, 32).unique(),
        name: f.string().length(2, 120),
        routing_code: f.string().length(3, 32),
        account_number_last4: f.string().length(4, 4),
        country: f.string().length(2, 2),
        bank_iban: f.string().length(8, 40),
        risk_tier: f.ref("RiskTier").default("low"),
        verified: f.bool().default(false),
        category_id: f
          .choice("counterparty_category", {
            managed_by_roles: ["analyst", "treasurer", "admin"],
          })
          .nullable(),
      },
      visibility: {
        row: orgAccessRow,
        fields: {
          bank_iban: {
            permit: [allow.role("admin", "treasurer", "approver")],
            forbid: [forbid.role("analyst"), forbid.role("auditor"), forbid.actorKind("agent")],
          },
        },
      },
    }),

    entity("Transfer", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        reference_code: f.string().length(4, 48).unique(),
        from_account_id: f.ref("TreasuryAccount").onDelete("restrict"),
        to_account_id: f.ref("TreasuryAccount").onDelete("restrict"),
        counterparty_id: f.ref("Counterparty").nullable().onDelete("set_null"),
        amount_cents: f.int(),
        currency: f.ref("Currency"),
        memo: f.string().length(0, 500).nullable(),
        purpose_id: f
          .choice("transfer_purpose", {
            managed_by_roles: ["treasurer", "approver", "admin"],
          })
          .nullable(),
        status: f.ref("TransferStatus").default("pending_approval"),
        requires_dual_control: f.bool().default(true),
        compliance_ref: f.string().length(0, 64).nullable(),
        settlement_ref: f.string().length(0, 64).nullable(),
        approved_by_id: f.ref("User").nullable().onDelete("set_null"),
        approved_at: f.timestamp().nullable(),
        settled_at: f.timestamp().nullable(),
        rejected_reason: f.string().length(0, 500).nullable(),
      },
      relations: {
        approvals: rel.hasMany("ApprovalRecord", "transfer_id"),
        screenings: rel.hasMany("ComplianceScreening", "transfer_id"),
        journal_entries: rel.hasMany("JournalEntry", "transfer_id"),
      },
      invariants: {
        distinct_accounts: e.neq(e.var("row.from_account_id"), e.var("row.to_account_id")),
        positive_amount: e.gt(e.var("row.amount_cents"), 0),
      },
      visibility: {
        row: orgAccessRow,
      },
    }),

    entity("JournalEntry", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        transfer_id: f.ref("Transfer").onDelete("restrict"),
        entry_ref: f.string().length(4, 48).unique(),
        description: f.string().length(2, 250),
        posted_at: f.timestamp(),
      },
      relations: {
        lines: rel.hasMany("LedgerLine", "journal_entry_id"),
      },
      visibility: {
        row: orgAccessRow,
      },
    }),

    entity("LedgerLine", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        journal_entry_id: f.ref("JournalEntry").onDelete("cascade"),
        account_id: f.ref("TreasuryAccount").onDelete("restrict"),
        direction: f.ref("EntryDirection"),
        amount_cents: f.int(),
        currency: f.ref("Currency"),
        balance_after_cents: f.int(),
      },
      invariants: {
        positive_line_amount: e.gt(e.var("row.amount_cents"), 0),
      },
      visibility: {
        row: orgAccessRow,
      },
    }),

    entity("ComplianceScreening", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        transfer_id: f.ref("Transfer").onDelete("cascade"),
        screening_ref: f.string().length(4, 64).unique(),
        verdict: f.ref("ScreeningVerdict"),
        risk_score: f.int().min(0).max(100),
        notes: f.string().length(0, 500).nullable(),
      },
      invariants: {
        valid_risk_score: e.and(
          e.gte(e.var("row.risk_score"), 0),
          e.lte(e.var("row.risk_score"), 100),
        ),
      },
      visibility: {
        row: orgAccessRow,
      },
    }),

    entity("ApprovalRecord", {
      fields: {
        organization_id: f.ref("Organization").onDelete("cascade"),
        transfer_id: f.ref("Transfer").onDelete("cascade"),
        approver_id: f.ref("User").onDelete("restrict"),
        decision: f.ref("ApprovalDecision"),
        comment: f.string().length(0, 500).nullable(),
        decided_at: f.timestamp(),
      },
      visibility: {
        row: orgAccessRow,
      },
    }),
  ],

  ports: [
    port("ComplianceCheckPort", {
      methods: {
        screenTransfer: {
          input: {
            reference_code: f.string(),
            organization_id: f.uuid(),
            from_account_code: f.string(),
            to_account_code: f.string(),
            amount_cents: f.int(),
            currency: f.ref("Currency"),
            counterparty_code: f.string().optional().nullable(),
          },
          output: {
            screening_ref: f.string(),
            verdict: f.ref("ScreeningVerdict"),
            risk_score: f.int().min(0).max(100),
            notes: f.string().optional().nullable(),
          },
        },
      },
    }),
    port("WireSettlementPort", {
      methods: {
        executeWire: {
          input: {
            reference_code: f.string(),
            from_account_code: f.string(),
            to_account_code: f.string(),
            amount_cents: f.int(),
            currency: f.ref("Currency"),
            compliance_ref: f.string().optional().nullable(),
          },
          output: {
            settlement_ref: f.string(),
            accepted: f.bool(),
            failure_reason: f.string().optional().nullable(),
          },
        },
      },
    }),
  ],

  events: [
    event("OrganizationCreated", {
      payload: {
        organization_id: f.uuid(),
        slug: f.string(),
        name: f.string(),
      },
    }),
    event("OrgMemberAdded", {
      payload: {
        organization_id: f.uuid(),
        user_id: f.uuid(),
        org_role: f.ref("OrgRole"),
      },
    }),
    event("AccountCreated", {
      payload: {
        account_id: f.uuid(),
        organization_id: f.uuid(),
        code: f.string(),
        currency: f.ref("Currency"),
      },
    }),
    event("AccountFrozen", {
      payload: {
        account_id: f.uuid(),
        organization_id: f.uuid(),
        code: f.string(),
        reason: f.string().optional().nullable(),
      },
    }),
    event("CounterpartyRegistered", {
      payload: {
        counterparty_id: f.uuid(),
        organization_id: f.uuid(),
        code: f.string(),
        risk_tier: f.ref("RiskTier"),
      },
    }),
    event("TransferInitiated", {
      payload: {
        transfer_id: f.uuid(),
        organization_id: f.uuid(),
        reference_code: f.string(),
        amount_cents: f.int(),
        currency: f.ref("Currency"),
      },
    }),
    event("ComplianceScreened", {
      payload: {
        transfer_id: f.uuid(),
        screening_ref: f.string(),
        verdict: f.ref("ScreeningVerdict"),
        risk_score: f.int().min(0).max(100),
      },
    }),
    event("TransferApproved", {
      payload: {
        transfer_id: f.uuid(),
        organization_id: f.uuid(),
        reference_code: f.string(),
        approver_id: f.uuid(),
      },
    }),
    event("TransferRejected", {
      payload: {
        transfer_id: f.uuid(),
        organization_id: f.uuid(),
        reference_code: f.string(),
        approver_id: f.uuid(),
        reason: f.string(),
      },
    }),
    event("TransferSettled", {
      payload: {
        transfer_id: f.uuid(),
        organization_id: f.uuid(),
        reference_code: f.string(),
        settlement_ref: f.string(),
        amount_cents: f.int(),
        currency: f.ref("Currency"),
      },
    }),
    event("JournalPosted", {
      payload: {
        journal_entry_id: f.uuid(),
        transfer_id: f.uuid(),
        entry_ref: f.string(),
      },
    }),
  ],

  views: [
    view("listOrganizations", {
      from: "Organization",
      clients: ["treasury_web", "exec_mobile"],
      access: {
        permit: [allow.authenticated()],
        forbid: [],
      },
      fields: ["id", "name", "slug", "base_currency", "status", "tax_id", "created_at"],
      params: {
        status: f.ref("OrgStatus").optional(),
        search: f.string().optional(),
      },
      where: [
        { field: "status", op: "eq", param: "status", optional: true },
        { field: "name", op: "contains", param: "search", optional: true },
      ],
      include: {
        legal_entities: {
          fields: ["id", "name", "code", "jurisdiction", "kyc_status"],
          limit: 20,
          sort_by: [{ field: "code", dir: "asc" }],
        },
      },
      sort_by: ["name", "slug", "created_at"],
    }),

    view("listTreasuryAccounts", {
      from: "TreasuryAccount",
      clients: ["treasury_web", "exec_mobile", "settlement_service", "advisory_agent"],
      access: {
        permit: [allow.authenticated()],
        forbid: [],
      },
      fields: [
        "id",
        "organization_id",
        "legal_entity_id",
        "code",
        "name",
        "currency",
        "account_type",
        "balance_cents",
        "reserved_cents",
        "daily_limit_cents",
        "category_id",
        "status",
        "tax_account_ref",
        "version",
        "created_at",
      ],
      params: {
        organization_id: f.uuid().optional(),
        currency: f.ref("Currency").optional(),
        currencies: f.array(f.ref("Currency")).optional(),
        status: f.ref("AccountStatus").optional(),
        code_prefix: f.string().optional(),
        search: f.string().optional(),
      },
      where: [
        { field: "organization_id", op: "eq", param: "organization_id", optional: true },
        { field: "currency", op: "eq", param: "currency", optional: true },
        { field: "currency", op: "in", param: "currencies", optional: true },
        { field: "status", op: "eq", param: "status", optional: true },
        { field: "code", op: "starts_with", param: "code_prefix", optional: true },
        { field: "name", op: "contains", param: "search", optional: true },
      ],
      include: {
        legal_entity: {
          fields: ["id", "name", "code", "jurisdiction", "kyc_status"],
        },
        category: {
          fields: ["id", "label"],
        },
      },
      sort_by: ["code", "balance_cents", "created_at"],
    }),

    view("getTreasuryAccountByCode", {
      from: "TreasuryAccount",
      clients: ["treasury_web", "exec_mobile", "settlement_service", "advisory_agent"],
      access: {
        permit: [allow.authenticated()],
        forbid: [],
      },
      fields: [
        "id",
        "organization_id",
        "legal_entity_id",
        "code",
        "name",
        "currency",
        "account_type",
        "balance_cents",
        "reserved_cents",
        "daily_limit_cents",
        "category_id",
        "status",
        "tax_account_ref",
        "version",
        "created_at",
      ],
      params: {
        code: f.string(),
      },
      where: [{ field: "code", op: "eq", param: "code" }],
      include: {
        legal_entity: {
          fields: ["id", "name", "code", "jurisdiction", "kyc_status"],
        },
        category: {
          fields: ["id", "label"],
        },
        ledger_lines: {
          fields: [
            "id",
            "journal_entry_id",
            "direction",
            "amount_cents",
            "currency",
            "balance_after_cents",
            "created_at",
          ],
          limit: 25,
          sort_by: [{ field: "created_at", dir: "desc" }],
        },
      },
      sort_by: ["code"],
    }),

    view("listCounterparties", {
      from: "Counterparty",
      clients: ["treasury_web", "exec_mobile"],
      access: {
        permit: [allow.role("auditor", "analyst", "treasurer", "approver", "admin")],
        forbid: [forbid.actorKind("agent")],
      },
      fields: [
        "id",
        "organization_id",
        "code",
        "name",
        "routing_code",
        "account_number_last4",
        "country",
        "bank_iban",
        "risk_tier",
        "verified",
        "category_id",
        "created_at",
      ],
      params: {
        organization_id: f.uuid().optional(),
        risk_tier: f.ref("RiskTier").optional(),
        verified: f.bool().optional(),
        search: f.string().optional(),
      },
      where: [
        { field: "organization_id", op: "eq", param: "organization_id", optional: true },
        { field: "risk_tier", op: "eq", param: "risk_tier", optional: true },
        { field: "verified", op: "eq", param: "verified", optional: true },
        { field: "name", op: "contains", param: "search", optional: true },
      ],
      include: {
        category: {
          fields: ["id", "label"],
        },
      },
      sort_by: ["code", "name", "created_at"],
    }),

    view("listTransfers", {
      from: "Transfer",
      clients: ["treasury_web", "exec_mobile", "settlement_service", "advisory_agent"],
      access: {
        permit: [allow.authenticated()],
        forbid: [],
      },
      fields: [
        "id",
        "organization_id",
        "reference_code",
        "from_account_id",
        "to_account_id",
        "counterparty_id",
        "amount_cents",
        "currency",
        "memo",
        "purpose_id",
        "status",
        "requires_dual_control",
        "compliance_ref",
        "settlement_ref",
        "approved_by_id",
        "approved_at",
        "settled_at",
        "rejected_reason",
        "created_by_id",
        "version",
        "created_at",
      ],
      params: {
        organization_id: f.uuid().optional(),
        status: f.ref("TransferStatus").optional(),
        statuses: f.array(f.ref("TransferStatus")).optional(),
        currency: f.ref("Currency").optional(),
        reference_prefix: f.string().optional(),
      },
      where: [
        { field: "organization_id", op: "eq", param: "organization_id", optional: true },
        { field: "status", op: "eq", param: "status", optional: true },
        { field: "status", op: "in", param: "statuses", optional: true },
        { field: "currency", op: "eq", param: "currency", optional: true },
        { field: "reference_code", op: "starts_with", param: "reference_prefix", optional: true },
      ],
      include: {
        from_account: {
          fields: ["id", "code", "name", "currency", "status"],
        },
        to_account: {
          fields: ["id", "code", "name", "currency", "status"],
        },
        counterparty: {
          fields: ["id", "code", "name", "risk_tier"],
        },
        purpose: {
          fields: ["id", "label"],
        },
        approvals: {
          fields: ["id", "approver_id", "decision", "comment", "decided_at"],
          limit: 10,
          sort_by: [{ field: "decided_at", dir: "asc" }],
        },
        screenings: {
          fields: ["id", "screening_ref", "verdict", "risk_score", "notes"],
          limit: 10,
          sort_by: [{ field: "created_at", dir: "desc" }],
        },
      },
      sort_by: ["amount_cents", "created_at", "settled_at"],
    }),

    view("getTransferByRef", {
      from: "Transfer",
      clients: ["treasury_web", "exec_mobile", "settlement_service", "advisory_agent"],
      access: {
        permit: [allow.authenticated()],
        forbid: [],
      },
      fields: [
        "id",
        "organization_id",
        "reference_code",
        "from_account_id",
        "to_account_id",
        "counterparty_id",
        "amount_cents",
        "currency",
        "memo",
        "purpose_id",
        "status",
        "requires_dual_control",
        "compliance_ref",
        "settlement_ref",
        "approved_by_id",
        "approved_at",
        "settled_at",
        "rejected_reason",
        "created_by_id",
        "version",
        "created_at",
      ],
      params: {
        reference_code: f.string(),
      },
      where: [{ field: "reference_code", op: "eq", param: "reference_code" }],
      include: {
        from_account: {
          fields: ["id", "code", "name", "currency", "status"],
        },
        to_account: {
          fields: ["id", "code", "name", "currency", "status"],
        },
        counterparty: {
          fields: ["id", "code", "name", "risk_tier"],
        },
        purpose: {
          fields: ["id", "label"],
        },
        approvals: {
          fields: ["id", "approver_id", "decision", "comment", "decided_at"],
          limit: 20,
          sort_by: [{ field: "decided_at", dir: "asc" }],
        },
        screenings: {
          fields: ["id", "screening_ref", "verdict", "risk_score", "notes"],
          limit: 10,
          sort_by: [{ field: "created_at", dir: "desc" }],
        },
        journal_entries: {
          fields: ["id", "entry_ref", "description", "posted_at"],
          limit: 5,
          sort_by: [{ field: "posted_at", dir: "desc" }],
        },
      },
      sort_by: ["reference_code"],
    }),

    view("listJournalEntries", {
      from: "JournalEntry",
      clients: ["treasury_web", "exec_mobile", "settlement_service"],
      access: {
        permit: [
          allow.role("auditor", "analyst", "treasurer", "approver", "admin"),
          allow.actorKind("service"),
        ],
        forbid: [forbid.actorKind("agent")],
      },
      fields: [
        "id",
        "organization_id",
        "transfer_id",
        "entry_ref",
        "description",
        "posted_at",
        "created_at",
      ],
      params: {
        organization_id: f.uuid().optional(),
        transfer_id: f.uuid().optional(),
      },
      where: [
        { field: "organization_id", op: "eq", param: "organization_id", optional: true },
        { field: "transfer_id", op: "eq", param: "transfer_id", optional: true },
      ],
      include: {
        transfer: {
          fields: ["id", "reference_code", "amount_cents", "currency", "status"],
        },
        lines: {
          fields: [
            "id",
            "account_id",
            "direction",
            "amount_cents",
            "currency",
            "balance_after_cents",
          ],
          limit: 10,
          sort_by: [{ field: "direction", dir: "asc" }],
        },
      },
      sort_by: ["posted_at", "entry_ref"],
    }),
  ],

  commands: [
    command("createOrganization", {
      clients: ["treasury_web"],
      access: {
        permit: [allow.role("admin")],
        forbid: writeDenyRoles,
      },
      idempotency: "required",
      reads: [],
      writes: ["Organization", "OrgMembership", "LegalEntity"],
      emits: ["OrganizationCreated"],
      errors: {
        DuplicateOrgSlug: 409,
      },
      input: {
        name: f.string().length(2, 120),
        slug: f.string().length(2, 64),
        base_currency: f.ref("Currency"),
        tax_id: f.string().length(0, 64).optional().nullable(),
        legal_entity_name: f.string().length(2, 120),
        legal_entity_code: f.string().length(2, 32),
        jurisdiction: f.string().length(2, 16),
      },
      output: {
        organization_id: f.uuid(),
        legal_entity_id: f.uuid(),
        slug: f.string(),
      },
    }),

    command("addOrgMember", {
      clients: ["treasury_web"],
      access: {
        permit: [allow.role("admin")],
        forbid: writeDenyRoles,
      },
      reads: ["Organization", "User"],
      writes: ["OrgMembership"],
      emits: ["OrgMemberAdded"],
      errors: {
        OrgNotFound: 404,
        UserNotFound: 404,
        AlreadyMember: 409,
      },
      input: {
        organization_id: f.uuid(),
        user_id: f.uuid(),
        org_role: f.ref("OrgRole").default("member"),
      },
      output: {
        membership_id: f.uuid(),
        organization_id: f.uuid(),
        user_id: f.uuid(),
        org_role: f.ref("OrgRole"),
      },
    }),

    command("createTreasuryAccount", {
      clients: ["treasury_web"],
      target: orgTarget,
      access: {
        permit: [
          allow.role("admin"),
          allow.all(allow.role("treasurer"), allow.where(orgMemberOfSelf)),
        ],
        forbid: writeDenyRoles,
      },
      idempotency: "required",
      reads: ["Organization", "LegalEntity"],
      writes: ["TreasuryAccount"],
      emits: ["AccountCreated"],
      errors: {
        OrgNotFound: 404,
        LegalEntityNotFound: 404,
        DuplicateAccountCode: 409,
      },
      input: {
        organization_id: f.uuid(),
        legal_entity_id: f.uuid(),
        code: f.string().length(3, 32),
        name: f.string().length(2, 120),
        currency: f.ref("Currency"),
        account_type: f.ref("AccountType"),
        initial_balance_cents: f.int().min(0).default(0),
        daily_limit_cents: f.int().min(1).default(10000000),
        category_id: f
          .choice("account_category", {
            managed_by_roles: ["treasurer", "admin"],
          })
          .optional()
          .nullable(),
        tax_account_ref: f.string().length(0, 64).optional().nullable(),
      },
      output: {
        account_id: f.uuid(),
        code: f.string(),
        balance_cents: f.int(),
        currency: f.ref("Currency"),
      },
    }),

    command("registerCounterparty", {
      clients: ["treasury_web"],
      target: orgTarget,
      access: {
        permit: [
          allow.role("admin"),
          allow.all(allow.role("analyst", "treasurer"), allow.where(orgMemberOfSelf)),
        ],
        forbid: writeDenyRoles,
      },
      reads: ["Organization"],
      writes: ["Counterparty"],
      emits: ["CounterpartyRegistered"],
      errors: {
        OrgNotFound: 404,
        DuplicateCounterpartyCode: 409,
      },
      input: {
        organization_id: f.uuid(),
        code: f.string().length(3, 32),
        name: f.string().length(2, 120),
        routing_code: f.string().length(3, 32),
        account_number_last4: f.string().length(4, 4),
        country: f.string().length(2, 2),
        bank_iban: f.string().length(8, 40),
        risk_tier: f.ref("RiskTier").default("low"),
        category_id: f
          .choice("counterparty_category", {
            managed_by_roles: ["analyst", "treasurer", "admin"],
          })
          .optional()
          .nullable(),
      },
      output: {
        counterparty_id: f.uuid(),
        code: f.string(),
      },
    }),

    command("initiateTransfer", {
      clients: ["treasury_web", "exec_mobile"],
      target: orgTarget,
      access: {
        permit: [
          allow.role("admin"),
          allow.all(allow.role("treasurer"), allow.where(orgMemberOfSelf)),
        ],
        forbid: writeDenyRoles,
      },
      idempotency: "required",
      cache_domain_errors: true,
      reads: ["Organization", "Counterparty"],
      writes: ["Transfer", "ComplianceScreening", "TreasuryAccount"],
      emits: ["TransferInitiated", "ComplianceScreened"],
      uses_ports: ["ComplianceCheckPort"],
      errors: {
        OrgNotFound: 404,
        AccountNotFound: 404,
        SameAccountTransfer: 422,
        CurrencyMismatch: 422,
        AccountFrozen: 409,
        InsufficientFunds: 409,
        ComplianceBlocked: 409,
        CounterpartyNotFound: 404,
      },
      input: {
        organization_id: f.uuid(),
        reference_code: f.string().length(4, 48),
        from_account_code: f.string().length(3, 32),
        to_account_code: f.string().length(3, 32),
        counterparty_id: f.uuid().optional().nullable(),
        amount_cents: f.int().min(1),
        currency: f.ref("Currency"),
        memo: f.string().length(0, 500).optional().nullable(),
        purpose_id: f
          .choice("transfer_purpose", {
            managed_by_roles: ["treasurer", "approver", "admin"],
          })
          .optional()
          .nullable(),
      },
      output: {
        transfer_id: f.uuid(),
        reference_code: f.string(),
        status: f.ref("TransferStatus"),
        screening_ref: f.string(),
        verdict: f.ref("ScreeningVerdict"),
      },
    }),

    command("approveTransfer", {
      clients: ["treasury_web", "exec_mobile"],
      target: {
        name: "transfer",
        entity: "Transfer",
        by: "reference_code",
        field: "reference_code",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        on_not_found: "forbid",
        not_found_error: "TransferNotFound",
        conflict_error: "TransferVersionConflict",
      },
      access: {
        permit: [allow.all(allow.role("approver"), allow.where(memberOfOrg)), allow.role("admin")],
        forbid: [...writeDenyRoles, forbid.owner("created_by_id")],
      },
      idempotency: "required",
      cache_domain_errors: true,
      reads: ["Organization"],
      writes: ["Transfer", "ApprovalRecord"],
      emits: ["TransferApproved"],
      errors: {
        TransferNotFound: 404,
        TransferVersionConflict: 409,
        InvalidTransferState: 409,
      },
      input: {
        reference_code: f.string().length(4, 48),
        expected_version: f.int().min(1),
        comment: f.string().length(0, 500).optional().nullable(),
      },
      output: {
        transfer_id: f.uuid(),
        reference_code: f.string(),
        status: f.ref("TransferStatus"),
        version: f.int(),
      },
    }),

    command("rejectTransfer", {
      clients: ["treasury_web", "exec_mobile"],
      target: {
        name: "transfer",
        entity: "Transfer",
        by: "reference_code",
        field: "reference_code",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        on_not_found: "forbid",
        not_found_error: "TransferNotFound",
        conflict_error: "TransferVersionConflict",
      },
      access: {
        permit: [allow.all(allow.role("approver"), allow.where(memberOfOrg)), allow.role("admin")],
        forbid: [...writeDenyRoles, forbid.owner("created_by_id")],
      },
      reads: ["Organization"],
      writes: ["Transfer", "ApprovalRecord", "TreasuryAccount"],
      emits: ["TransferRejected"],
      errors: {
        TransferNotFound: 404,
        TransferVersionConflict: 409,
        InvalidTransferState: 409,
      },
      input: {
        reference_code: f.string().length(4, 48),
        expected_version: f.int().min(1),
        reason: f.string().length(2, 500),
      },
      output: {
        transfer_id: f.uuid(),
        reference_code: f.string(),
        status: f.ref("TransferStatus"),
        version: f.int(),
      },
    }),

    command("settleTransfer", {
      clients: ["treasury_web", "settlement_service"],
      target: {
        name: "transfer",
        entity: "Transfer",
        by: "reference_code",
        field: "reference_code",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        on_not_found: "forbid",
        not_found_error: "TransferNotFound",
        conflict_error: "TransferVersionConflict",
      },
      access: {
        permit: [
          allow.actorKind("service"),
          allow.all(allow.role("treasurer"), allow.where(memberOfOrg)),
          allow.role("admin"),
        ],
        forbid: writeDenyRoles,
      },
      idempotency: "required",
      cache_domain_errors: true,
      reads: ["Organization"],
      writes: ["Transfer", "TreasuryAccount", "JournalEntry", "LedgerLine"],
      emits: ["TransferSettled", "JournalPosted"],
      uses_ports: ["WireSettlementPort"],
      errors: {
        TransferNotFound: 404,
        TransferVersionConflict: 409,
        InvalidTransferState: 409,
        AccountFrozen: 409,
        SettlementRejected: 409,
      },
      input: {
        reference_code: f.string().length(4, 48),
        expected_version: f.int().min(1),
      },
      output: {
        transfer_id: f.uuid(),
        reference_code: f.string(),
        status: f.ref("TransferStatus"),
        settlement_ref: f.string(),
        journal_entry_id: f.uuid(),
        version: f.int(),
      },
    }),

    command("freezeAccount", {
      clients: ["treasury_web", "exec_mobile"],
      target: {
        name: "account",
        entity: "TreasuryAccount",
        by: "code",
        field: "code",
        lock: "for_update",
        optimistic_lock_param: "expected_version",
        on_not_found: "forbid",
        not_found_error: "AccountNotFound",
        conflict_error: "AccountVersionConflict",
      },
      access: {
        permit: [
          allow.all(allow.role("treasurer", "approver"), allow.where(memberOfOrg)),
          allow.role("admin"),
        ],
        forbid: writeDenyRoles,
      },
      reads: ["Organization"],
      writes: ["TreasuryAccount"],
      emits: ["AccountFrozen"],
      errors: {
        AccountNotFound: 404,
        AccountVersionConflict: 409,
        AccountAlreadyClosed: 409,
      },
      input: {
        code: f.string().length(3, 32),
        expected_version: f.int().min(1),
        reason: f.string().length(0, 500).optional().nullable(),
      },
      output: {
        account_id: f.uuid(),
        code: f.string(),
        status: f.ref("AccountStatus"),
        version: f.int(),
      },
    }),
  ],
});
