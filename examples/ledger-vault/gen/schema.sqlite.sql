-- AUTO-GENERATED srv/1 SQLite DDL for LedgerVault Multi-Tenant Treasury (ledger_vault v1.0.0)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" INTEGER NOT NULL DEFAULT 1,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  UNIQUE ("set_key", "key")
);

CREATE TABLE IF NOT EXISTS "_srv_idempotency" (
  "actor_id" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "idem_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "response_status" INTEGER,
  "response_body" TEXT,
  "invalidates_json" TEXT,
  "created_at" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);

CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "event_name" TEXT NOT NULL,
  "payload_json" TEXT NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TEXT NOT NULL,
  "processed_at" TEXT
);

CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at");

CREATE TABLE IF NOT EXISTS "user" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "email" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'auditor',
  CHECK ("role" IN ('auditor', 'analyst', 'treasurer', 'approver', 'admin'))
);

CREATE TABLE IF NOT EXISTS "organization" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "base_currency" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "tax_id" TEXT,
  CHECK ("base_currency" IN ('USD', 'EUR', 'GBP', 'CHF')),
  CHECK ("status" IN ('active', 'suspended')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id")
);

CREATE INDEX IF NOT EXISTS "idx_organization_created_by_id" ON "organization" ("created_by_id");

CREATE TABLE IF NOT EXISTS "legal_entity" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "jurisdiction" TEXT NOT NULL,
  "kyc_status" TEXT NOT NULL DEFAULT 'pending',
  CHECK ("kyc_status" IN ('pending', 'verified', 'restricted')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_legal_entity_created_by_id" ON "legal_entity" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_legal_entity_organization_id" ON "legal_entity" ("organization_id");

CREATE TABLE IF NOT EXISTS "treasury_account" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "legal_entity_id" TEXT NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "account_type" TEXT NOT NULL,
  "balance_cents" INTEGER NOT NULL DEFAULT 0,
  "reserved_cents" INTEGER NOT NULL DEFAULT 0,
  "daily_limit_cents" INTEGER NOT NULL DEFAULT 10000000,
  "category_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "tax_account_ref" TEXT,
  CHECK ("currency" IN ('USD', 'EUR', 'GBP', 'CHF')),
  CHECK ("account_type" IN ('operating', 'reserve', 'escrow', 'settlement')),
  CHECK ("status" IN ('active', 'frozen', 'closed')),
  CONSTRAINT "chk_treasury_account_non_negative_balance" CHECK (("balance_cents" >= 0)),
  CONSTRAINT "chk_treasury_account_non_negative_reserved" CHECK (("reserved_cents" >= 0)),
  CONSTRAINT "chk_treasury_account_positive_daily_limit" CHECK (("daily_limit_cents" > 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
  FOREIGN KEY ("legal_entity_id") REFERENCES "legal_entity"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("category_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_treasury_account_created_by_id" ON "treasury_account" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_treasury_account_organization_id" ON "treasury_account" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_treasury_account_legal_entity_id" ON "treasury_account" ("legal_entity_id");
CREATE INDEX IF NOT EXISTS "idx_treasury_account_category_id" ON "treasury_account" ("category_id");

CREATE TABLE IF NOT EXISTS "counterparty" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "routing_code" TEXT NOT NULL,
  "account_number_last4" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "bank_iban" TEXT NOT NULL,
  "risk_tier" TEXT NOT NULL DEFAULT 'low',
  "verified" INTEGER NOT NULL DEFAULT 0,
  "category_id" TEXT,
  CHECK ("risk_tier" IN ('low', 'medium', 'high')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
  FOREIGN KEY ("category_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_counterparty_created_by_id" ON "counterparty" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_counterparty_organization_id" ON "counterparty" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_counterparty_category_id" ON "counterparty" ("category_id");

CREATE TABLE IF NOT EXISTS "transfer" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "reference_code" TEXT NOT NULL UNIQUE,
  "from_account_id" TEXT NOT NULL,
  "to_account_id" TEXT NOT NULL,
  "counterparty_id" TEXT,
  "amount_cents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "memo" TEXT,
  "purpose_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending_approval',
  "requires_dual_control" INTEGER NOT NULL DEFAULT 1,
  "compliance_ref" TEXT,
  "settlement_ref" TEXT,
  "approved_by_id" TEXT,
  "approved_at" TEXT,
  "settled_at" TEXT,
  "rejected_reason" TEXT,
  CHECK ("currency" IN ('USD', 'EUR', 'GBP', 'CHF')),
  CHECK ("status" IN ('draft', 'pending_approval', 'approved', 'rejected', 'settled', 'cancelled')),
  CONSTRAINT "chk_transfer_distinct_accounts" CHECK (("from_account_id" <> "to_account_id")),
  CONSTRAINT "chk_transfer_positive_amount" CHECK (("amount_cents" > 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
  FOREIGN KEY ("from_account_id") REFERENCES "treasury_account"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("to_account_id") REFERENCES "treasury_account"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("counterparty_id") REFERENCES "counterparty"("id") ON DELETE SET NULL,
  FOREIGN KEY ("purpose_id") REFERENCES "_srv_options"("id"),
  FOREIGN KEY ("approved_by_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_transfer_created_by_id" ON "transfer" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_transfer_organization_id" ON "transfer" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_transfer_from_account_id" ON "transfer" ("from_account_id");
CREATE INDEX IF NOT EXISTS "idx_transfer_to_account_id" ON "transfer" ("to_account_id");
CREATE INDEX IF NOT EXISTS "idx_transfer_counterparty_id" ON "transfer" ("counterparty_id");
CREATE INDEX IF NOT EXISTS "idx_transfer_purpose_id" ON "transfer" ("purpose_id");
CREATE INDEX IF NOT EXISTS "idx_transfer_approved_by_id" ON "transfer" ("approved_by_id");

CREATE TABLE IF NOT EXISTS "approval_record" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "transfer_id" TEXT NOT NULL,
  "approver_id" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "comment" TEXT,
  "decided_at" TEXT NOT NULL,
  CHECK ("decision" IN ('approved', 'rejected')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
  FOREIGN KEY ("transfer_id") REFERENCES "transfer"("id") ON DELETE CASCADE,
  FOREIGN KEY ("approver_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_approval_record_created_by_id" ON "approval_record" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_approval_record_organization_id" ON "approval_record" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_approval_record_transfer_id" ON "approval_record" ("transfer_id");
CREATE INDEX IF NOT EXISTS "idx_approval_record_approver_id" ON "approval_record" ("approver_id");

CREATE TABLE IF NOT EXISTS "compliance_screening" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "transfer_id" TEXT NOT NULL,
  "screening_ref" TEXT NOT NULL UNIQUE,
  "verdict" TEXT NOT NULL,
  "risk_score" INTEGER NOT NULL,
  "notes" TEXT,
  CHECK ("verdict" IN ('clear', 'review', 'blocked')),
  CONSTRAINT "chk_compliance_screening_valid_risk_score" CHECK ((("risk_score" >= 0) AND ("risk_score" <= 100))),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
  FOREIGN KEY ("transfer_id") REFERENCES "transfer"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_compliance_screening_created_by_id" ON "compliance_screening" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_compliance_screening_organization_id" ON "compliance_screening" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_compliance_screening_transfer_id" ON "compliance_screening" ("transfer_id");

CREATE TABLE IF NOT EXISTS "journal_entry" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "transfer_id" TEXT NOT NULL,
  "entry_ref" TEXT NOT NULL UNIQUE,
  "description" TEXT NOT NULL,
  "posted_at" TEXT NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
  FOREIGN KEY ("transfer_id") REFERENCES "transfer"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_journal_entry_created_by_id" ON "journal_entry" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_journal_entry_organization_id" ON "journal_entry" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_journal_entry_transfer_id" ON "journal_entry" ("transfer_id");

CREATE TABLE IF NOT EXISTS "ledger_line" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "journal_entry_id" TEXT NOT NULL,
  "account_id" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "amount_cents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "balance_after_cents" INTEGER NOT NULL,
  CHECK ("direction" IN ('debit', 'credit')),
  CHECK ("currency" IN ('USD', 'EUR', 'GBP', 'CHF')),
  CONSTRAINT "chk_ledger_line_positive_line_amount" CHECK (("amount_cents" > 0)),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entry"("id") ON DELETE CASCADE,
  FOREIGN KEY ("account_id") REFERENCES "treasury_account"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_ledger_line_created_by_id" ON "ledger_line" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_ledger_line_organization_id" ON "ledger_line" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_ledger_line_journal_entry_id" ON "ledger_line" ("journal_entry_id");
CREATE INDEX IF NOT EXISTS "idx_ledger_line_account_id" ON "ledger_line" ("account_id");

CREATE TABLE IF NOT EXISTS "org_membership" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "org_role" TEXT NOT NULL DEFAULT 'member',
  CHECK ("org_role" IN ('owner', 'member', 'viewer')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE,
  FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_org_membership_created_by_id" ON "org_membership" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_org_membership_organization_id" ON "org_membership" ("organization_id");
CREATE INDEX IF NOT EXISTS "idx_org_membership_user_id" ON "org_membership" ("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_org_membership_organization_id_user_id" ON "org_membership" ("organization_id", "user_id");
