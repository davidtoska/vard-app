-- AUTO-GENERATED srv/1 PostgreSQL 18 DDL for Nexus ERP (nexus.erp v1.0.0)

CREATE TABLE IF NOT EXISTS "_srv_options" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "set_key" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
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
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("actor_id", "command", "idem_key")
);

CREATE TABLE IF NOT EXISTS "_srv_outbox" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "event_name" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "actor_id" TEXT,
  "command" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "processed_at" TIMESTAMPTZ(3)
);

CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at");

CREATE TABLE IF NOT EXISTS "user" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "email" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'employee',
  "display_title" TEXT,
  CHECK ("role" IN ('employee', 'sales_rep', 'warehouse_ops', 'finance_controller', 'hr_manager', 'sys_admin'))
);

CREATE TABLE IF NOT EXISTS "tenant" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "plan_tier" TEXT NOT NULL DEFAULT 'starter',
  "country_code" TEXT NOT NULL DEFAULT 'NO',
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK ("plan_tier" IN ('starter', 'growth', 'enterprise')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id")
);

CREATE INDEX IF NOT EXISTS "idx_tenant_created_by_id" ON "tenant" ("created_by_id");

CREATE TABLE IF NOT EXISTS "subsidiary" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "currency_code" TEXT NOT NULL DEFAULT 'NOK',
  "country_code" TEXT NOT NULL DEFAULT 'NO',
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_subsidiary_created_by_id" ON "subsidiary" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_subsidiary_tenant_id" ON "subsidiary" ("tenant_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_subsidiary_tenant_id_code" ON "subsidiary" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "department" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "subsidiary_id" UUID NOT NULL,
  "parent_department_id" UUID,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("subsidiary_id") REFERENCES "subsidiary"("id") ON DELETE CASCADE,
  FOREIGN KEY ("parent_department_id") REFERENCES "department"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_department_created_by_id" ON "department" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_department_tenant_id" ON "department" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_department_subsidiary_id" ON "department" ("subsidiary_id");
CREATE INDEX IF NOT EXISTS "idx_department_parent_department_id" ON "department" ("parent_department_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_department_tenant_id_code" ON "department" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "position" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "department_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "job_grade_id" UUID,
  "min_salary_cents" BIGINT NOT NULL,
  "max_salary_cents" BIGINT NOT NULL,
  CONSTRAINT "chk_position_salary_band_order" CHECK (("max_salary_cents" >= "min_salary_cents")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE CASCADE,
  FOREIGN KEY ("job_grade_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_position_created_by_id" ON "position" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_position_tenant_id" ON "position" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_position_department_id" ON "position" ("department_id");
CREATE INDEX IF NOT EXISTS "idx_position_job_grade_id" ON "position" ("job_grade_id");

CREATE TABLE IF NOT EXISTS "employee" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "department_id" UUID NOT NULL,
  "position_id" UUID NOT NULL,
  "manager_id" UUID,
  "employee_code" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "hired_at" TIMESTAMPTZ(3) NOT NULL,
  "base_salary_cents" BIGINT NOT NULL,
  "tax_id_last4" TEXT,
  CHECK ("status" IN ('active', 'on_leave', 'probation', 'terminated')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("position_id") REFERENCES "position"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("manager_id") REFERENCES "employee"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_employee_created_by_id" ON "employee" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_employee_tenant_id" ON "employee" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_employee_user_id" ON "employee" ("user_id");
CREATE INDEX IF NOT EXISTS "idx_employee_department_id" ON "employee" ("department_id");
CREATE INDEX IF NOT EXISTS "idx_employee_position_id" ON "employee" ("position_id");
CREATE INDEX IF NOT EXISTS "idx_employee_manager_id" ON "employee" ("manager_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_employee_tenant_id_employee_code" ON "employee" ("tenant_id", "employee_code");

CREATE TABLE IF NOT EXISTS "asset" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "department_id" UUID,
  "assigned_employee_id" UUID,
  "asset_tag" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "purchase_value_cents" BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE SET NULL,
  FOREIGN KEY ("assigned_employee_id") REFERENCES "employee"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_asset_created_by_id" ON "asset" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_asset_tenant_id" ON "asset" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_asset_department_id" ON "asset" ("department_id");
CREATE INDEX IF NOT EXISTS "idx_asset_assigned_employee_id" ON "asset" ("assigned_employee_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_asset_tenant_id_asset_tag" ON "asset" ("tenant_id", "asset_tag");

CREATE TABLE IF NOT EXISTS "audit_log" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "actor_user_id" UUID,
  "action" TEXT NOT NULL,
  "resource_type" TEXT NOT NULL,
  "resource_id" TEXT NOT NULL,
  "payload_json" JSONB,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_audit_log_created_by_id" ON "audit_log" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_audit_log_tenant_id" ON "audit_log" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_audit_log_actor_user_id" ON "audit_log" ("actor_user_id");

CREATE TABLE IF NOT EXISTS "warehouse" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "region_id" UUID,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "city" TEXT NOT NULL DEFAULT 'Oslo',
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("region_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_warehouse_created_by_id" ON "warehouse" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_warehouse_tenant_id" ON "warehouse" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_warehouse_region_id" ON "warehouse" ("region_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_warehouse_tenant_id_code" ON "warehouse" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "bin_location" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "aisle" TEXT NOT NULL,
  "capacity_units" BIGINT NOT NULL DEFAULT 1000,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouse"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_bin_location_created_by_id" ON "bin_location" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_bin_location_tenant_id" ON "bin_location" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_bin_location_warehouse_id" ON "bin_location" ("warehouse_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_bin_location_warehouse_id_code" ON "bin_location" ("warehouse_id", "code");

CREATE TABLE IF NOT EXISTS "compliance_control" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "framework_id" UUID,
  "control_code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "owner_id" UUID,
  "is_passing" BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("framework_id") REFERENCES "_srv_options"("id"),
  FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_compliance_control_created_by_id" ON "compliance_control" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_compliance_control_tenant_id" ON "compliance_control" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_compliance_control_framework_id" ON "compliance_control" ("framework_id");
CREATE INDEX IF NOT EXISTS "idx_compliance_control_owner_id" ON "compliance_control" ("owner_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_compliance_control_tenant_id_control_code" ON "compliance_control" ("tenant_id", "control_code");

CREATE TABLE IF NOT EXISTS "compliance_finding" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "control_id" UUID NOT NULL,
  "summary" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'medium',
  "is_resolved" BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("control_id") REFERENCES "compliance_control"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_compliance_finding_created_by_id" ON "compliance_finding" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_compliance_finding_tenant_id" ON "compliance_finding" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_compliance_finding_control_id" ON "compliance_finding" ("control_id");

CREATE TABLE IF NOT EXISTS "cost_center" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "department_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "annual_budget_cents" BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_cost_center_created_by_id" ON "cost_center" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_cost_center_tenant_id" ON "cost_center" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_cost_center_department_id" ON "cost_center" ("department_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_cost_center_tenant_id_code" ON "cost_center" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "customer" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "account_owner_id" UUID,
  "credit_limit_cents" BIGINT NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("account_owner_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_customer_created_by_id" ON "customer" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_customer_tenant_id" ON "customer" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_customer_account_owner_id" ON "customer" ("account_owner_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_customer_tenant_id_code" ON "customer" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "customer_contact" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "full_name" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "is_primary" BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_customer_contact_created_by_id" ON "customer_contact" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_customer_contact_tenant_id" ON "customer_contact" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_customer_contact_customer_id" ON "customer_contact" ("customer_id");

CREATE TABLE IF NOT EXISTS "opportunity" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "owner_id" UUID,
  "title" TEXT NOT NULL,
  "stage" TEXT NOT NULL DEFAULT 'contacted',
  "amount_cents" BIGINT NOT NULL DEFAULT 0,
  "probability_pct" BIGINT NOT NULL DEFAULT 50,
  CHECK ("stage" IN ('new', 'contacted', 'qualified', 'disqualified')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE,
  FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_opportunity_created_by_id" ON "opportunity" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_opportunity_tenant_id" ON "opportunity" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_opportunity_customer_id" ON "opportunity" ("customer_id");
CREATE INDEX IF NOT EXISTS "idx_opportunity_owner_id" ON "opportunity" ("owner_id");

CREATE TABLE IF NOT EXISTS "quote" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "opportunity_id" UUID NOT NULL,
  "quote_number" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "subtotal_cents" BIGINT NOT NULL DEFAULT 0,
  "discount_cents" BIGINT NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMPTZ(3),
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT "chk_quote_discount_within_subtotal" CHECK (("subtotal_cents" >= "discount_cents")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("opportunity_id") REFERENCES "opportunity"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_quote_created_by_id" ON "quote" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_quote_tenant_id" ON "quote" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_quote_opportunity_id" ON "quote" ("opportunity_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_quote_tenant_id_quote_number" ON "quote" ("tenant_id", "quote_number");

CREATE TABLE IF NOT EXISTS "sales_order" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "quote_id" UUID,
  "order_number" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "total_cents" BIGINT NOT NULL DEFAULT 0,
  "currency_code" TEXT NOT NULL DEFAULT 'NOK',
  CHECK ("status" IN ('draft', 'confirmed', 'fulfilled', 'invoiced', 'cancelled')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("quote_id") REFERENCES "quote"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_sales_order_created_by_id" ON "sales_order" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_sales_order_tenant_id" ON "sales_order" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_sales_order_customer_id" ON "sales_order" ("customer_id");
CREATE INDEX IF NOT EXISTS "idx_sales_order_quote_id" ON "sales_order" ("quote_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_sales_order_tenant_id_order_number" ON "sales_order" ("tenant_id", "order_number");

CREATE TABLE IF NOT EXISTS "customer_invoice" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "sales_order_id" UUID,
  "invoice_number" TEXT NOT NULL,
  "total_cents" BIGINT NOT NULL,
  "due_at" TIMESTAMPTZ(3) NOT NULL,
  "is_paid" BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("sales_order_id") REFERENCES "sales_order"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_customer_invoice_created_by_id" ON "customer_invoice" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_customer_invoice_tenant_id" ON "customer_invoice" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_customer_invoice_customer_id" ON "customer_invoice" ("customer_id");
CREATE INDEX IF NOT EXISTS "idx_customer_invoice_sales_order_id" ON "customer_invoice" ("sales_order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_customer_invoice_tenant_id_invoice_number" ON "customer_invoice" ("tenant_id", "invoice_number");

CREATE TABLE IF NOT EXISTS "employment_contract" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "contract_ref" TEXT NOT NULL,
  "start_at" TIMESTAMPTZ(3) NOT NULL,
  "end_at" TIMESTAMPTZ(3),
  "weekly_hours" DOUBLE PRECISION NOT NULL DEFAULT 37.5,
  "is_current" BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT "chk_employment_contract_valid_contract_window" CHECK ((("end_at" IS NULL) OR ("end_at" > "start_at"))),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_employment_contract_created_by_id" ON "employment_contract" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_employment_contract_tenant_id" ON "employment_contract" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_employment_contract_employee_id" ON "employment_contract" ("employee_id");

CREATE TABLE IF NOT EXISTS "expense_report" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "total_cents" BIGINT NOT NULL DEFAULT 0,
  "approved_by_id" UUID,
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("approved_by_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_expense_report_created_by_id" ON "expense_report" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_expense_report_tenant_id" ON "expense_report" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_expense_report_employee_id" ON "expense_report" ("employee_id");
CREATE INDEX IF NOT EXISTS "idx_expense_report_approved_by_id" ON "expense_report" ("approved_by_id");

CREATE TABLE IF NOT EXISTS "expense_item" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "expense_report_id" UUID NOT NULL,
  "category_id" UUID,
  "description" TEXT NOT NULL,
  "amount_cents" BIGINT NOT NULL,
  "spent_at" TIMESTAMPTZ(3) NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("expense_report_id") REFERENCES "expense_report"("id") ON DELETE CASCADE,
  FOREIGN KEY ("category_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_expense_item_created_by_id" ON "expense_item" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_expense_item_tenant_id" ON "expense_item" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_expense_item_expense_report_id" ON "expense_item" ("expense_report_id");
CREATE INDEX IF NOT EXISTS "idx_expense_item_category_id" ON "expense_item" ("category_id");

CREATE TABLE IF NOT EXISTS "fiscal_year" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "start_at" TIMESTAMPTZ(3) NOT NULL,
  "end_at" TIMESTAMPTZ(3) NOT NULL,
  "is_closed" BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT "chk_fiscal_year_fiscal_year_order" CHECK (("end_at" > "start_at")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_fiscal_year_created_by_id" ON "fiscal_year" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_fiscal_year_tenant_id" ON "fiscal_year" ("tenant_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_fiscal_year_tenant_id_code" ON "fiscal_year" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "vendor" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "contact_email" TEXT,
  "bank_iban" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_vendor_created_by_id" ON "vendor" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_vendor_tenant_id" ON "vendor" ("tenant_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_vendor_tenant_id_code" ON "vendor" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "purchase_requisition" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "requester_id" UUID NOT NULL,
  "department_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "estimated_cents" BIGINT NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("requester_id") REFERENCES "user"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_purchase_requisition_created_by_id" ON "purchase_requisition" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_requisition_tenant_id" ON "purchase_requisition" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_requisition_requester_id" ON "purchase_requisition" ("requester_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_requisition_department_id" ON "purchase_requisition" ("department_id");

CREATE TABLE IF NOT EXISTS "purchase_order" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "requisition_id" UUID,
  "po_number" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "total_cents" BIGINT NOT NULL DEFAULT 0,
  "approved_by_id" UUID,
  CHECK ("status" IN ('draft', 'confirmed', 'fulfilled', 'invoiced', 'cancelled')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("vendor_id") REFERENCES "vendor"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("requisition_id") REFERENCES "purchase_requisition"("id") ON DELETE SET NULL,
  FOREIGN KEY ("approved_by_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_purchase_order_created_by_id" ON "purchase_order" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_order_tenant_id" ON "purchase_order" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_order_vendor_id" ON "purchase_order" ("vendor_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_order_requisition_id" ON "purchase_order" ("requisition_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_order_approved_by_id" ON "purchase_order" ("approved_by_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_purchase_order_tenant_id_po_number" ON "purchase_order" ("tenant_id", "po_number");

CREATE TABLE IF NOT EXISTS "goods_receipt" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "purchase_order_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "received_by_id" UUID NOT NULL,
  "receipt_code" TEXT NOT NULL,
  "received_at" TIMESTAMPTZ(3) NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouse"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("received_by_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_goods_receipt_created_by_id" ON "goods_receipt" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_goods_receipt_tenant_id" ON "goods_receipt" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_goods_receipt_purchase_order_id" ON "goods_receipt" ("purchase_order_id");
CREATE INDEX IF NOT EXISTS "idx_goods_receipt_warehouse_id" ON "goods_receipt" ("warehouse_id");
CREATE INDEX IF NOT EXISTS "idx_goods_receipt_received_by_id" ON "goods_receipt" ("received_by_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_goods_receipt_tenant_id_receipt_code" ON "goods_receipt" ("tenant_id", "receipt_code");

CREATE TABLE IF NOT EXISTS "inventory_audit" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "auditor_id" UUID NOT NULL,
  "audit_code" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "discrepancy_count" BIGINT NOT NULL DEFAULT 0,
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouse"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("auditor_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_inventory_audit_created_by_id" ON "inventory_audit" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_inventory_audit_tenant_id" ON "inventory_audit" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_inventory_audit_warehouse_id" ON "inventory_audit" ("warehouse_id");
CREATE INDEX IF NOT EXISTS "idx_inventory_audit_auditor_id" ON "inventory_audit" ("auditor_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_inventory_audit_tenant_id_audit_code" ON "inventory_audit" ("tenant_id", "audit_code");

CREATE TABLE IF NOT EXISTS "product_category" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "parent_category_id" UUID,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("parent_category_id") REFERENCES "product_category"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_product_category_created_by_id" ON "product_category" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_product_category_tenant_id" ON "product_category" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_product_category_parent_category_id" ON "product_category" ("parent_category_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_product_category_tenant_id_code" ON "product_category" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "product" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "category_id" UUID,
  "sku" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "unit_price_cents" BIGINT NOT NULL,
  "unit_cost_cents" BIGINT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("category_id") REFERENCES "product_category"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_product_created_by_id" ON "product" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_product_tenant_id" ON "product" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_product_category_id" ON "product" ("category_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_product_tenant_id_sku" ON "product" ("tenant_id", "sku");

CREATE TABLE IF NOT EXISTS "inventory_stock" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "on_hand_qty" BIGINT NOT NULL DEFAULT 0,
  "reserved_qty" BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT "chk_inventory_stock_on_hand_gte_reserved" CHECK (("on_hand_qty" >= "reserved_qty")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouse"("id") ON DELETE CASCADE,
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_inventory_stock_created_by_id" ON "inventory_stock" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_inventory_stock_tenant_id" ON "inventory_stock" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_inventory_stock_warehouse_id" ON "inventory_stock" ("warehouse_id");
CREATE INDEX IF NOT EXISTS "idx_inventory_stock_product_id" ON "inventory_stock" ("product_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_inventory_stock_warehouse_id_product_id" ON "inventory_stock" ("warehouse_id", "product_id");

CREATE TABLE IF NOT EXISTS "journal_entry" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "fiscal_year_id" UUID NOT NULL,
  "entry_number" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "posted_at" TIMESTAMPTZ(3),
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("fiscal_year_id") REFERENCES "fiscal_year"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_journal_entry_created_by_id" ON "journal_entry" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_journal_entry_tenant_id" ON "journal_entry" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_journal_entry_fiscal_year_id" ON "journal_entry" ("fiscal_year_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_journal_entry_tenant_id_entry_number" ON "journal_entry" ("tenant_id", "entry_number");

CREATE TABLE IF NOT EXISTS "ledger_account" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "account_number" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "account_type" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK ("account_type" IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_ledger_account_created_by_id" ON "ledger_account" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_ledger_account_tenant_id" ON "ledger_account" ("tenant_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_ledger_account_tenant_id_account_number" ON "ledger_account" ("tenant_id", "account_number");

CREATE TABLE IF NOT EXISTS "journal_line" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "journal_entry_id" UUID NOT NULL,
  "account_id" UUID NOT NULL,
  "direction" TEXT NOT NULL,
  "amount_cents" BIGINT NOT NULL,
  "memo" TEXT,
  CHECK ("direction" IN ('debit', 'credit')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entry"("id") ON DELETE CASCADE,
  FOREIGN KEY ("account_id") REFERENCES "ledger_account"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_journal_line_created_by_id" ON "journal_line" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_journal_line_tenant_id" ON "journal_line" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_journal_line_journal_entry_id" ON "journal_line" ("journal_entry_id");
CREATE INDEX IF NOT EXISTS "idx_journal_line_account_id" ON "journal_line" ("account_id");

CREATE TABLE IF NOT EXISTS "lead" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "owner_id" UUID,
  "source_id" UUID,
  "company_name" TEXT NOT NULL,
  "contact_email" TEXT,
  "status" TEXT NOT NULL DEFAULT 'new',
  "estimated_value_cents" BIGINT NOT NULL DEFAULT 0,
  CHECK ("status" IN ('new', 'contacted', 'qualified', 'disqualified')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE SET NULL,
  FOREIGN KEY ("source_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_lead_created_by_id" ON "lead" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_lead_tenant_id" ON "lead" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_lead_owner_id" ON "lead" ("owner_id");
CREATE INDEX IF NOT EXISTS "idx_lead_source_id" ON "lead" ("source_id");

CREATE TABLE IF NOT EXISTS "leave_request" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "leave_type_id" UUID,
  "start_at" TIMESTAMPTZ(3) NOT NULL,
  "end_at" TIMESTAMPTZ(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "reason" TEXT,
  "approved_by_id" UUID,
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT "chk_leave_request_leave_window_order" CHECK (("end_at" > "start_at")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE CASCADE,
  FOREIGN KEY ("leave_type_id") REFERENCES "_srv_options"("id"),
  FOREIGN KEY ("approved_by_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_leave_request_created_by_id" ON "leave_request" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_leave_request_tenant_id" ON "leave_request" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_leave_request_employee_id" ON "leave_request" ("employee_id");
CREATE INDEX IF NOT EXISTS "idx_leave_request_leave_type_id" ON "leave_request" ("leave_type_id");
CREATE INDEX IF NOT EXISTS "idx_leave_request_approved_by_id" ON "leave_request" ("approved_by_id");

CREATE TABLE IF NOT EXISTS "vendor_bill" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "purchase_order_id" UUID,
  "bill_number" TEXT NOT NULL,
  "total_cents" BIGINT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "due_at" TIMESTAMPTZ(3) NOT NULL,
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("vendor_id") REFERENCES "vendor"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_vendor_bill_created_by_id" ON "vendor_bill" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_vendor_bill_tenant_id" ON "vendor_bill" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_vendor_bill_vendor_id" ON "vendor_bill" ("vendor_id");
CREATE INDEX IF NOT EXISTS "idx_vendor_bill_purchase_order_id" ON "vendor_bill" ("purchase_order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_vendor_bill_tenant_id_bill_number" ON "vendor_bill" ("tenant_id", "bill_number");

CREATE TABLE IF NOT EXISTS "payment" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_invoice_id" UUID,
  "vendor_bill_id" UUID,
  "amount_cents" BIGINT NOT NULL,
  "reference_code" TEXT NOT NULL,
  "paid_at" TIMESTAMPTZ(3) NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("customer_invoice_id") REFERENCES "customer_invoice"("id") ON DELETE SET NULL,
  FOREIGN KEY ("vendor_bill_id") REFERENCES "vendor_bill"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_payment_created_by_id" ON "payment" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_payment_tenant_id" ON "payment" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_payment_customer_invoice_id" ON "payment" ("customer_invoice_id");
CREATE INDEX IF NOT EXISTS "idx_payment_vendor_bill_id" ON "payment" ("vendor_bill_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_payment_tenant_id_reference_code" ON "payment" ("tenant_id", "reference_code");

CREATE TABLE IF NOT EXISTS "payroll_run" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "subsidiary_id" UUID NOT NULL,
  "period_code" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "total_gross_cents" BIGINT NOT NULL DEFAULT 0,
  "total_net_cents" BIGINT NOT NULL DEFAULT 0,
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT "chk_payroll_run_payroll_gross_gte_net" CHECK (("total_gross_cents" >= "total_net_cents")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("subsidiary_id") REFERENCES "subsidiary"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_payroll_run_created_by_id" ON "payroll_run" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_payroll_run_tenant_id" ON "payroll_run" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_payroll_run_subsidiary_id" ON "payroll_run" ("subsidiary_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_payroll_run_tenant_id_period_code" ON "payroll_run" ("tenant_id", "period_code");

CREATE TABLE IF NOT EXISTS "payslip" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "payroll_run_id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "gross_cents" BIGINT NOT NULL,
  "tax_cents" BIGINT NOT NULL DEFAULT 0,
  "net_cents" BIGINT NOT NULL,
  CONSTRAINT "chk_payslip_gross_gte_net" CHECK (("gross_cents" >= "net_cents")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_run"("id") ON DELETE CASCADE,
  FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_payslip_created_by_id" ON "payslip" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_payslip_tenant_id" ON "payslip" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_payslip_payroll_run_id" ON "payslip" ("payroll_run_id");
CREATE INDEX IF NOT EXISTS "idx_payslip_employee_id" ON "payslip" ("employee_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_payslip_payroll_run_id_employee_id" ON "payslip" ("payroll_run_id", "employee_id");

CREATE TABLE IF NOT EXISTS "project" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "department_id" UUID,
  "customer_id" UUID,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "budget_cents" BIGINT NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE SET NULL,
  FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_project_created_by_id" ON "project" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_project_tenant_id" ON "project" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_project_department_id" ON "project" ("department_id");
CREATE INDEX IF NOT EXISTS "idx_project_customer_id" ON "project" ("customer_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_project_tenant_id_code" ON "project" ("tenant_id", "code");

CREATE TABLE IF NOT EXISTS "project_milestone" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "due_at" TIMESTAMPTZ(3) NOT NULL,
  "is_completed" BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_project_milestone_created_by_id" ON "project_milestone" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_project_milestone_tenant_id" ON "project_milestone" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_project_milestone_project_id" ON "project_milestone" ("project_id");

CREATE TABLE IF NOT EXISTS "project_task" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "milestone_id" UUID,
  "assignee_id" UUID,
  "priority_id" UUID,
  "title" TEXT NOT NULL,
  "is_done" BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE,
  FOREIGN KEY ("milestone_id") REFERENCES "project_milestone"("id") ON DELETE SET NULL,
  FOREIGN KEY ("assignee_id") REFERENCES "user"("id") ON DELETE SET NULL,
  FOREIGN KEY ("priority_id") REFERENCES "_srv_options"("id")
);

CREATE INDEX IF NOT EXISTS "idx_project_task_created_by_id" ON "project_task" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_project_task_tenant_id" ON "project_task" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_project_task_project_id" ON "project_task" ("project_id");
CREATE INDEX IF NOT EXISTS "idx_project_task_milestone_id" ON "project_task" ("milestone_id");
CREATE INDEX IF NOT EXISTS "idx_project_task_assignee_id" ON "project_task" ("assignee_id");
CREATE INDEX IF NOT EXISTS "idx_project_task_priority_id" ON "project_task" ("priority_id");

CREATE TABLE IF NOT EXISTS "purchase_order_line" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "purchase_order_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "quantity" BIGINT NOT NULL,
  "unit_cost_cents" BIGINT NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE CASCADE,
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_purchase_order_line_created_by_id" ON "purchase_order_line" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_order_line_tenant_id" ON "purchase_order_line" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_order_line_purchase_order_id" ON "purchase_order_line" ("purchase_order_id");
CREATE INDEX IF NOT EXISTS "idx_purchase_order_line_product_id" ON "purchase_order_line" ("product_id");

CREATE TABLE IF NOT EXISTS "sales_order_line" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "sales_order_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "quantity" BIGINT NOT NULL,
  "unit_price_cents" BIGINT NOT NULL,
  "line_total_cents" BIGINT NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("sales_order_id") REFERENCES "sales_order"("id") ON DELETE CASCADE,
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_sales_order_line_created_by_id" ON "sales_order_line" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_sales_order_line_tenant_id" ON "sales_order_line" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_sales_order_line_sales_order_id" ON "sales_order_line" ("sales_order_id");
CREATE INDEX IF NOT EXISTS "idx_sales_order_line_product_id" ON "sales_order_line" ("product_id");

CREATE TABLE IF NOT EXISTS "stock_movement" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "warehouse_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "movement_type" TEXT NOT NULL,
  "quantity" BIGINT NOT NULL,
  "reference_code" TEXT,
  CHECK ("movement_type" IN ('inbound', 'outbound', 'transfer', 'adjustment')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouse"("id") ON DELETE RESTRICT,
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_stock_movement_created_by_id" ON "stock_movement" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_stock_movement_tenant_id" ON "stock_movement" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_stock_movement_warehouse_id" ON "stock_movement" ("warehouse_id");
CREATE INDEX IF NOT EXISTS "idx_stock_movement_product_id" ON "stock_movement" ("product_id");

CREATE TABLE IF NOT EXISTS "support_ticket" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_id" UUID,
  "category_id" UUID,
  "assignee_id" UUID,
  "ticket_number" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  CHECK ("status" IN ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE SET NULL,
  FOREIGN KEY ("category_id") REFERENCES "_srv_options"("id"),
  FOREIGN KEY ("assignee_id") REFERENCES "user"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "idx_support_ticket_created_by_id" ON "support_ticket" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_support_ticket_tenant_id" ON "support_ticket" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_support_ticket_customer_id" ON "support_ticket" ("customer_id");
CREATE INDEX IF NOT EXISTS "idx_support_ticket_category_id" ON "support_ticket" ("category_id");
CREATE INDEX IF NOT EXISTS "idx_support_ticket_assignee_id" ON "support_ticket" ("assignee_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_support_ticket_tenant_id_ticket_number" ON "support_ticket" ("tenant_id", "ticket_number");

CREATE TABLE IF NOT EXISTS "tenant_membership" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'member',
  "is_primary" BOOLEAN NOT NULL DEFAULT FALSE,
  CHECK ("role" IN ('owner', 'admin', 'member', 'auditor')),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_tenant_membership_created_by_id" ON "tenant_membership" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_tenant_membership_tenant_id" ON "tenant_membership" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_tenant_membership_user_id" ON "tenant_membership" ("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_tenant_membership_tenant_id_user_id" ON "tenant_membership" ("tenant_id", "user_id");

CREATE TABLE IF NOT EXISTS "ticket_comment" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "author_id" UUID NOT NULL,
  "body" TEXT NOT NULL,
  "is_internal" BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("ticket_id") REFERENCES "support_ticket"("id") ON DELETE CASCADE,
  FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_ticket_comment_created_by_id" ON "ticket_comment" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_ticket_comment_tenant_id" ON "ticket_comment" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_ticket_comment_ticket_id" ON "ticket_comment" ("ticket_id");
CREATE INDEX IF NOT EXISTS "idx_ticket_comment_author_id" ON "ticket_comment" ("author_id");

CREATE TABLE IF NOT EXISTS "time_entry" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "project_task_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "hours" DOUBLE PRECISION NOT NULL,
  "note" TEXT,
  "logged_at" TIMESTAMPTZ(3) NOT NULL,
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("project_task_id") REFERENCES "project_task"("id") ON DELETE CASCADE,
  FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS "idx_time_entry_created_by_id" ON "time_entry" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_time_entry_tenant_id" ON "time_entry" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_time_entry_project_task_id" ON "time_entry" ("project_task_id");
CREATE INDEX IF NOT EXISTS "idx_time_entry_user_id" ON "time_entry" ("user_id");

CREATE TABLE IF NOT EXISTS "timesheet" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "period_start" TIMESTAMPTZ(3) NOT NULL,
  "period_end" TIMESTAMPTZ(3) NOT NULL,
  "total_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT "chk_timesheet_period_order" CHECK (("period_end" > "period_start")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("employee_id") REFERENCES "employee"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_timesheet_created_by_id" ON "timesheet" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_timesheet_tenant_id" ON "timesheet" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_timesheet_employee_id" ON "timesheet" ("employee_id");

CREATE TABLE IF NOT EXISTS "vendor_contract" (
  "id" UUID PRIMARY KEY DEFAULT uuidv7(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "version" BIGINT NOT NULL DEFAULT 1,
  "created_by_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "contract_code" TEXT NOT NULL,
  "start_at" TIMESTAMPTZ(3) NOT NULL,
  "end_at" TIMESTAMPTZ(3) NOT NULL,
  "negotiated_rebate_bps" BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT "chk_vendor_contract_contract_period_order" CHECK (("end_at" > "start_at")),
  FOREIGN KEY ("created_by_id") REFERENCES "user"("id"),
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE,
  FOREIGN KEY ("vendor_id") REFERENCES "vendor"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_vendor_contract_created_by_id" ON "vendor_contract" ("created_by_id");
CREATE INDEX IF NOT EXISTS "idx_vendor_contract_tenant_id" ON "vendor_contract" ("tenant_id");
CREATE INDEX IF NOT EXISTS "idx_vendor_contract_vendor_id" ON "vendor_contract" ("vendor_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uidx_vendor_contract_tenant_id_contract_code" ON "vendor_contract" ("tenant_id", "contract_code");
