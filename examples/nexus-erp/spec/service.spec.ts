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

// ============================================================================
// Helper Policy Constructors
// ============================================================================
const inTenant = (alias = "tm") =>
  e.exists("tenant.memberships", alias, () => e.eq(e.col(alias, "user_id"), "actor.id"));

const tenantReadOrAdmin = (alias = "tm") =>
  allow.any(allow.role("sys_admin"), allow.where(inTenant(alias)));

/** A global role only counts inside the tenants the actor is a member of. sys_admin is global. */
const tenantRoleRead = (...roles: string[]) =>
  allow.any(allow.role("sys_admin"), allow.all(allow.role(...roles), allow.where(inTenant())));

/** For commands whose target is the tenant itself. */
const memberOfTargetTenant = (alias = "tm") =>
  allow.any(
    allow.role("sys_admin"),
    allow.where(e.exists("memberships", alias, () => e.eq(e.col(alias, "user_id"), "actor.id"))),
  );

const directTenantRoleOrAdmin = (roles: string[], alias = "tm") =>
  allow.any(
    allow.role("sys_admin"),
    allow.where(
      e.exists("memberships", alias, () =>
        e.and(e.eq(e.col(alias, "user_id"), "actor.id"), e.in(e.col(alias, "role"), roles)),
      ),
    ),
  );

// ============================================================================
// 10 Static Enums
// ============================================================================
const PlanTier = enumType("PlanTier", ["starter", "growth", "enterprise"]);
const TenantRole = enumType("TenantRole", ["owner", "admin", "member", "auditor"]);
const EmploymentStatus = enumType("EmploymentStatus", [
  "active",
  "on_leave",
  "probation",
  "terminated",
]);
const ApprovalStatus = enumType("ApprovalStatus", [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "cancelled",
]);
const LeadStatus = enumType("LeadStatus", ["new", "contacted", "qualified", "disqualified"]);
const OrderStatus = enumType("OrderStatus", [
  "draft",
  "confirmed",
  "fulfilled",
  "invoiced",
  "cancelled",
]);
const MovementType = enumType("MovementType", ["inbound", "outbound", "transfer", "adjustment"]);
const AccountType = enumType("AccountType", ["asset", "liability", "equity", "revenue", "expense"]);
const EntryDirection = enumType("EntryDirection", ["debit", "credit"]);
const TicketStatus = enumType("TicketStatus", [
  "open",
  "in_progress",
  "waiting",
  "resolved",
  "closed",
]);

// ============================================================================
// Module 1: Org & Core (built-in User + 6 entities = 7)
// ============================================================================
const Tenant = entity("Tenant", {
  fields: {
    slug: f.string().unique().pattern("^[a-z0-9-]+$").length(2, 64),
    name: f.string().length(2, 120),
    plan_tier: f.ref(PlanTier).default("starter"),
    country_code: f.string().length(2, 2).default("NO"),
    is_active: f.bool().default(true),
  },
  relations: {
    memberships: rel.hasMany("TenantMembership", "tenant_id"),
    subsidiaries: rel.hasMany("Subsidiary", "tenant_id"),
    departments: rel.hasMany("Department", "tenant_id"),
  },
  visibility: {
    row: allow.any(
      allow.role("sys_admin"),
      allow.where(e.exists("memberships", "tm", () => e.eq(e.col("tm", "user_id"), "actor.id"))),
    ),
  },
});

const TenantMembership = entity("TenantMembership", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    user_id: f.ref("User").onDelete("cascade"),
    role: f.ref(TenantRole).default("member"),
    is_primary: f.bool().default(false),
  },
  indexes: [{ fields: ["tenant_id", "user_id"], unique: true }],
  visibility: {
    row: allow.any(allow.role("sys_admin"), allow.owner("user_id"), allow.where(inTenant("tm"))),
  },
});

const Subsidiary = entity("Subsidiary", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    code: f.string().length(2, 20),
    name: f.string().length(2, 120),
    currency_code: f.string().length(3, 3).default("NOK"),
    country_code: f.string().length(2, 2).default("NO"),
  },
  relations: {
    departments: rel.hasMany("Department", "subsidiary_id"),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const Department = entity("Department", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    subsidiary_id: f.ref(Subsidiary).onDelete("cascade"),
    parent_department_id: f.ref("Department").optional().onDelete("set_null"),
    code: f.string().length(2, 32),
    name: f.string().length(2, 120),
  },
  relations: {
    children: rel.hasMany("Department", "parent_department_id"),
    employees: rel.hasMany("Employee", "department_id"),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const CostCenter = entity("CostCenter", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    department_id: f.ref(Department).onDelete("cascade"),
    code: f.string().length(2, 32),
    name: f.string().length(2, 120),
    annual_budget_cents: f.int().min(0).default(0),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: {
    row: tenantReadOrAdmin(),
    fields: {
      annual_budget_cents: allow.role("finance_controller", "sys_admin"),
    },
  },
});

const AuditLog = entity("AuditLog", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    actor_user_id: f.ref("User").optional().onDelete("set_null"),
    action: f.string().length(2, 80),
    resource_type: f.string().length(2, 80),
    resource_id: f.string().length(1, 120),
    payload_json: f.json().optional(),
  },
  visibility: {
    row: tenantRoleRead("finance_controller", "hr_manager"),
  },
});

// ============================================================================
// Module 2: HR & Payroll (7 entities -> 14)
// ============================================================================
const Position = entity("Position", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    department_id: f.ref(Department).onDelete("cascade"),
    title: f.string().length(2, 120),
    job_grade_id: f
      .choice("job_grade", { managed_by_roles: ["hr_manager", "sys_admin"] })
      .optional(),
    min_salary_cents: f.int().min(0),
    max_salary_cents: f.int().min(0),
  },
  invariants: {
    salary_band_order: e.gte("row.max_salary_cents", "row.min_salary_cents"),
  },
  visibility: {
    row: tenantReadOrAdmin(),
    fields: {
      min_salary_cents: allow.role("hr_manager", "finance_controller", "sys_admin"),
      max_salary_cents: allow.role("hr_manager", "finance_controller", "sys_admin"),
    },
  },
});

const Employee = entity("Employee", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    user_id: f.ref("User").onDelete("restrict"),
    department_id: f.ref(Department).onDelete("restrict"),
    position_id: f.ref(Position).onDelete("restrict"),
    manager_id: f.ref("Employee").optional().onDelete("set_null"),
    employee_code: f.string().length(2, 32),
    status: f.ref(EmploymentStatus).default("active"),
    hired_at: f.timestamp(),
    base_salary_cents: f.int().min(0),
    tax_id_last4: f.string().length(4, 4).optional(),
  },
  relations: {
    direct_reports: rel.hasMany("Employee", "manager_id"),
    contracts: rel.hasMany("EmploymentContract", "employee_id"),
    leaves: rel.hasMany("LeaveRequest", "employee_id"),
    payslips: rel.hasMany("Payslip", "employee_id"),
  },
  indexes: [{ fields: ["tenant_id", "employee_code"], unique: true }],
  visibility: {
    row: tenantReadOrAdmin(),
    fields: {
      base_salary_cents: allow.any(allow.owner("user_id"), allow.role("hr_manager", "sys_admin")),
      tax_id_last4: allow.any(allow.owner("user_id"), allow.role("hr_manager", "sys_admin")),
    },
  },
});

const EmploymentContract = entity("EmploymentContract", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    employee_id: f.ref(Employee).onDelete("cascade"),
    contract_ref: f.string().length(2, 64),
    start_at: f.timestamp(),
    end_at: f.timestamp().optional(),
    weekly_hours: f.float().min(1).max(60).default(37.5),
    is_current: f.bool().default(true),
  },
  invariants: {
    valid_contract_window: e.or(e.isNull("row.end_at"), e.gt("row.end_at", "row.start_at")),
  },
  visibility: {
    row: allow.any(
      tenantRoleRead("hr_manager"),
      allow.where(e.exists("employee", "emp", () => e.eq(e.col("emp", "user_id"), "actor.id"))),
    ),
  },
});

const LeaveRequest = entity("LeaveRequest", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    employee_id: f.ref(Employee).onDelete("cascade"),
    leave_type_id: f
      .choice("leave_type", { managed_by_roles: ["hr_manager", "sys_admin"] })
      .optional(),
    start_at: f.timestamp(),
    end_at: f.timestamp(),
    status: f.ref(ApprovalStatus).default("draft"),
    reason: f.string().length(0, 500).optional(),
    approved_by_id: f.ref("User").optional().onDelete("set_null"),
  },
  invariants: {
    leave_window_order: e.gt("row.end_at", "row.start_at"),
  },
  visibility: {
    row: tenantReadOrAdmin(),
    fields: {
      reason: allow.any(
        allow.role("hr_manager", "sys_admin"),
        allow.where(e.exists("employee", "emp", () => e.eq(e.col("emp", "user_id"), "actor.id"))),
      ),
    },
  },
});

const Timesheet = entity("Timesheet", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    employee_id: f.ref(Employee).onDelete("cascade"),
    period_start: f.timestamp(),
    period_end: f.timestamp(),
    total_hours: f.float().min(0).default(0),
    status: f.ref(ApprovalStatus).default("draft"),
  },
  invariants: {
    period_order: e.gt("row.period_end", "row.period_start"),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const PayrollRun = entity("PayrollRun", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    subsidiary_id: f.ref(Subsidiary).onDelete("restrict"),
    period_code: f.string().length(4, 16),
    status: f.ref(ApprovalStatus).default("draft"),
    total_gross_cents: f.int().min(0).default(0),
    total_net_cents: f.int().min(0).default(0),
  },
  relations: {
    payslips: rel.hasMany("Payslip", "payroll_run_id"),
  },
  invariants: {
    payroll_gross_gte_net: e.gte("row.total_gross_cents", "row.total_net_cents"),
  },
  indexes: [{ fields: ["tenant_id", "period_code"], unique: true }],
  visibility: {
    row: tenantRoleRead("hr_manager", "finance_controller"),
  },
});

const Payslip = entity("Payslip", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    payroll_run_id: f.ref(PayrollRun).onDelete("cascade"),
    employee_id: f.ref(Employee).onDelete("restrict"),
    gross_cents: f.int().min(0),
    tax_cents: f.int().min(0).default(0),
    net_cents: f.int().min(0),
  },
  invariants: {
    gross_gte_net: e.gte("row.gross_cents", "row.net_cents"),
  },
  indexes: [{ fields: ["payroll_run_id", "employee_id"], unique: true }],
  visibility: {
    row: allow.any(
      tenantRoleRead("hr_manager", "finance_controller"),
      allow.where(e.exists("employee", "emp", () => e.eq(e.col("emp", "user_id"), "actor.id"))),
    ),
  },
});

// ============================================================================
// Module 3: CRM & Sales (7 entities -> 21)
// ============================================================================
const Customer = entity("Customer", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    code: f.string().length(2, 32),
    name: f.string().length(2, 160),
    account_owner_id: f.ref("User").optional().onDelete("set_null"),
    credit_limit_cents: f.int().min(0).default(0),
    is_active: f.bool().default(true),
  },
  relations: {
    contacts: rel.hasMany("CustomerContact", "customer_id"),
    opportunities: rel.hasMany("Opportunity", "customer_id"),
    sales_orders: rel.hasMany("SalesOrder", "customer_id"),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const CustomerContact = entity("CustomerContact", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    customer_id: f.ref(Customer).onDelete("cascade"),
    full_name: f.string().length(2, 120),
    email: f.email().optional(),
    phone: f.string().length(0, 40).optional(),
    is_primary: f.bool().default(false),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const Lead = entity("Lead", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    owner_id: f.ref("User").optional().onDelete("set_null"),
    source_id: f.choice("lead_source", { managed_by_roles: ["sales_rep", "sys_admin"] }).optional(),
    company_name: f.string().length(2, 160),
    contact_email: f.email().optional(),
    status: f.ref(LeadStatus).default("new"),
    estimated_value_cents: f.int().min(0).default(0),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const Opportunity = entity("Opportunity", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    customer_id: f.ref(Customer).onDelete("cascade"),
    owner_id: f.ref("User").optional().onDelete("set_null"),
    title: f.string().length(2, 160),
    stage: f.ref(LeadStatus).default("contacted"),
    amount_cents: f.int().min(0).default(0),
    probability_pct: f.int().min(0).max(100).default(50),
  },
  relations: {
    quotes: rel.hasMany("Quote", "opportunity_id"),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const Quote = entity("Quote", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    opportunity_id: f.ref(Opportunity).onDelete("cascade"),
    quote_number: f.string().length(2, 48),
    status: f.ref(ApprovalStatus).default("draft"),
    subtotal_cents: f.int().min(0).default(0),
    discount_cents: f.int().min(0).default(0),
    expires_at: f.timestamp().optional(),
  },
  invariants: {
    discount_within_subtotal: e.gte("row.subtotal_cents", "row.discount_cents"),
  },
  indexes: [{ fields: ["tenant_id", "quote_number"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const SalesOrder = entity("SalesOrder", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    customer_id: f.ref(Customer).onDelete("restrict"),
    quote_id: f.ref(Quote).optional().onDelete("set_null"),
    order_number: f.string().length(2, 48),
    status: f.ref(OrderStatus).default("draft"),
    total_cents: f.int().min(0).default(0),
    currency_code: f.string().length(3, 3).default("NOK"),
  },
  relations: {
    lines: rel.hasMany("SalesOrderLine", "sales_order_id"),
  },
  indexes: [{ fields: ["tenant_id", "order_number"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const SalesOrderLine = entity("SalesOrderLine", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    sales_order_id: f.ref(SalesOrder).onDelete("cascade"),
    product_id: f.ref("Product").onDelete("restrict"),
    quantity: f.int().min(1),
    unit_price_cents: f.int().min(0),
    line_total_cents: f.int().min(0),
  },
  visibility: { row: tenantReadOrAdmin() },
});

// ============================================================================
// Module 4: Catalog & Inventory (7 entities -> 28)
// ============================================================================
const ProductCategory = entity("ProductCategory", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    parent_category_id: f.ref("ProductCategory").optional().onDelete("set_null"),
    code: f.string().length(2, 32),
    name: f.string().length(2, 120),
  },
  relations: {
    subcategories: rel.hasMany("ProductCategory", "parent_category_id"),
    products: rel.hasMany("Product", "category_id"),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const Product = entity("Product", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    category_id: f.ref(ProductCategory).optional().onDelete("set_null"),
    sku: f.string().length(2, 64),
    name: f.string().length(2, 160),
    unit_price_cents: f.int().min(0),
    unit_cost_cents: f.int().min(0),
    is_active: f.bool().default(true),
  },
  indexes: [{ fields: ["tenant_id", "sku"], unique: true }],
  visibility: {
    row: tenantReadOrAdmin(),
    fields: {
      unit_cost_cents: allow.role("finance_controller", "warehouse_ops", "sys_admin"),
    },
  },
});

const Warehouse = entity("Warehouse", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    region_id: f
      .choice("warehouse_region", { managed_by_roles: ["warehouse_ops", "sys_admin"] })
      .optional(),
    code: f.string().length(2, 32),
    name: f.string().length(2, 120),
    city: f.string().length(1, 80).default("Oslo"),
  },
  relations: {
    bins: rel.hasMany("BinLocation", "warehouse_id"),
    stocks: rel.hasMany("InventoryStock", "warehouse_id"),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const BinLocation = entity("BinLocation", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    warehouse_id: f.ref(Warehouse).onDelete("cascade"),
    code: f.string().length(1, 32),
    aisle: f.string().length(1, 16),
    capacity_units: f.int().min(0).default(1000),
  },
  indexes: [{ fields: ["warehouse_id", "code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const InventoryStock = entity("InventoryStock", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    warehouse_id: f.ref(Warehouse).onDelete("cascade"),
    product_id: f.ref(Product).onDelete("restrict"),
    on_hand_qty: f.int().min(0).default(0),
    reserved_qty: f.int().min(0).default(0),
  },
  invariants: {
    on_hand_gte_reserved: e.gte("row.on_hand_qty", "row.reserved_qty"),
  },
  indexes: [{ fields: ["warehouse_id", "product_id"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const StockMovement = entity("StockMovement", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    warehouse_id: f.ref(Warehouse).onDelete("restrict"),
    product_id: f.ref(Product).onDelete("restrict"),
    movement_type: f.ref(MovementType),
    quantity: f.int().min(1),
    reference_code: f.string().length(0, 64).optional(),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const InventoryAudit = entity("InventoryAudit", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    warehouse_id: f.ref(Warehouse).onDelete("restrict"),
    auditor_id: f.ref("User").onDelete("restrict"),
    audit_code: f.string().length(2, 48),
    status: f.ref(ApprovalStatus).default("draft"),
    discrepancy_count: f.int().min(0).default(0),
  },
  indexes: [{ fields: ["tenant_id", "audit_code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

// ============================================================================
// Module 5: Procurement (6 entities -> 34)
// ============================================================================
const Vendor = entity("Vendor", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    code: f.string().length(2, 32),
    name: f.string().length(2, 160),
    contact_email: f.email().optional(),
    bank_iban: f.string().length(8, 34).optional(),
    is_active: f.bool().default(true),
  },
  relations: {
    contracts: rel.hasMany("VendorContract", "vendor_id"),
    purchase_orders: rel.hasMany("PurchaseOrder", "vendor_id"),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: {
    row: tenantReadOrAdmin(),
    fields: {
      bank_iban: allow.role("finance_controller", "sys_admin"),
    },
  },
});

const VendorContract = entity("VendorContract", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    vendor_id: f.ref(Vendor).onDelete("cascade"),
    contract_code: f.string().length(2, 48),
    start_at: f.timestamp(),
    end_at: f.timestamp(),
    negotiated_rebate_bps: f.int().min(0).max(10000).default(0),
  },
  invariants: {
    contract_period_order: e.gt("row.end_at", "row.start_at"),
  },
  indexes: [{ fields: ["tenant_id", "contract_code"], unique: true }],
  visibility: {
    row: tenantReadOrAdmin(),
    fields: {
      negotiated_rebate_bps: allow.role("finance_controller", "sys_admin"),
    },
  },
});

const PurchaseRequisition = entity("PurchaseRequisition", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    requester_id: f.ref("User").onDelete("restrict"),
    department_id: f.ref(Department).onDelete("restrict"),
    title: f.string().length(2, 160),
    estimated_cents: f.int().min(0).default(0),
    status: f.ref(ApprovalStatus).default("draft"),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const PurchaseOrder = entity("PurchaseOrder", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    vendor_id: f.ref(Vendor).onDelete("restrict"),
    requisition_id: f.ref(PurchaseRequisition).optional().onDelete("set_null"),
    po_number: f.string().length(2, 48),
    status: f.ref(OrderStatus).default("draft"),
    total_cents: f.int().min(0).default(0),
    approved_by_id: f.ref("User").optional().onDelete("set_null"),
  },
  relations: {
    lines: rel.hasMany("PurchaseOrderLine", "purchase_order_id"),
    receipts: rel.hasMany("GoodsReceipt", "purchase_order_id"),
  },
  indexes: [{ fields: ["tenant_id", "po_number"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const PurchaseOrderLine = entity("PurchaseOrderLine", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    purchase_order_id: f.ref(PurchaseOrder).onDelete("cascade"),
    product_id: f.ref(Product).onDelete("restrict"),
    quantity: f.int().min(1),
    unit_cost_cents: f.int().min(0),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const GoodsReceipt = entity("GoodsReceipt", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    purchase_order_id: f.ref(PurchaseOrder).onDelete("restrict"),
    warehouse_id: f.ref(Warehouse).onDelete("restrict"),
    received_by_id: f.ref("User").onDelete("restrict"),
    receipt_code: f.string().length(2, 48),
    received_at: f.timestamp(),
  },
  indexes: [{ fields: ["tenant_id", "receipt_code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

// ============================================================================
// Module 6: Finance & GL (7 entities -> 41)
// ============================================================================
const FiscalYear = entity("FiscalYear", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    code: f.string().length(4, 16),
    start_at: f.timestamp(),
    end_at: f.timestamp(),
    is_closed: f.bool().default(false),
  },
  invariants: {
    fiscal_year_order: e.gt("row.end_at", "row.start_at"),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const LedgerAccount = entity("LedgerAccount", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    account_number: f.string().length(2, 24),
    name: f.string().length(2, 120),
    account_type: f.ref(AccountType),
    is_active: f.bool().default(true),
  },
  indexes: [{ fields: ["tenant_id", "account_number"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const JournalEntry = entity("JournalEntry", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    fiscal_year_id: f.ref(FiscalYear).onDelete("restrict"),
    entry_number: f.string().length(2, 48),
    description: f.string().length(1, 240),
    status: f.ref(ApprovalStatus).default("draft"),
    posted_at: f.timestamp().optional(),
  },
  relations: {
    lines: rel.hasMany("JournalLine", "journal_entry_id"),
  },
  indexes: [{ fields: ["tenant_id", "entry_number"], unique: true }],
  visibility: {
    row: tenantRoleRead("finance_controller"),
  },
});

const JournalLine = entity("JournalLine", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    journal_entry_id: f.ref(JournalEntry).onDelete("cascade"),
    account_id: f.ref(LedgerAccount).onDelete("restrict"),
    direction: f.ref(EntryDirection),
    amount_cents: f.int().min(1),
    memo: f.string().length(0, 200).optional(),
  },
  visibility: {
    row: tenantRoleRead("finance_controller"),
  },
});

const CustomerInvoice = entity("CustomerInvoice", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    customer_id: f.ref(Customer).onDelete("restrict"),
    sales_order_id: f.ref(SalesOrder).optional().onDelete("set_null"),
    invoice_number: f.string().length(2, 48),
    total_cents: f.int().min(0),
    due_at: f.timestamp(),
    is_paid: f.bool().default(false),
  },
  indexes: [{ fields: ["tenant_id", "invoice_number"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const VendorBill = entity("VendorBill", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    vendor_id: f.ref(Vendor).onDelete("restrict"),
    purchase_order_id: f.ref(PurchaseOrder).optional().onDelete("set_null"),
    bill_number: f.string().length(2, 48),
    total_cents: f.int().min(0),
    status: f.ref(ApprovalStatus).default("draft"),
    due_at: f.timestamp(),
  },
  indexes: [{ fields: ["tenant_id", "bill_number"], unique: true }],
  visibility: { row: tenantRoleRead("finance_controller") },
});

const Payment = entity("Payment", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    customer_invoice_id: f.ref(CustomerInvoice).optional().onDelete("set_null"),
    vendor_bill_id: f.ref(VendorBill).optional().onDelete("set_null"),
    amount_cents: f.int().min(1),
    reference_code: f.string().length(2, 80),
    paid_at: f.timestamp(),
  },
  indexes: [{ fields: ["tenant_id", "reference_code"], unique: true }],
  visibility: { row: tenantRoleRead("finance_controller") },
});

// ============================================================================
// Module 7: Projects & Expenses (6 entities -> 47)
// ============================================================================
const Project = entity("Project", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    department_id: f.ref(Department).optional().onDelete("set_null"),
    customer_id: f.ref(Customer).optional().onDelete("set_null"),
    code: f.string().length(2, 32),
    name: f.string().length(2, 160),
    budget_cents: f.int().min(0).default(0),
    is_active: f.bool().default(true),
  },
  relations: {
    milestones: rel.hasMany("ProjectMilestone", "project_id"),
    tasks: rel.hasMany("ProjectTask", "project_id"),
  },
  indexes: [{ fields: ["tenant_id", "code"], unique: true }],
  visibility: {
    row: tenantReadOrAdmin(),
    fields: {
      budget_cents: allow.role("finance_controller", "sys_admin"),
    },
  },
});

const ProjectMilestone = entity("ProjectMilestone", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    project_id: f.ref(Project).onDelete("cascade"),
    title: f.string().length(2, 140),
    due_at: f.timestamp(),
    is_completed: f.bool().default(false),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const ProjectTask = entity("ProjectTask", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    project_id: f.ref(Project).onDelete("cascade"),
    milestone_id: f.ref(ProjectMilestone).optional().onDelete("set_null"),
    assignee_id: f.ref("User").optional().onDelete("set_null"),
    priority_id: f.choice("task_priority", { managed_by_roles: ["sys_admin"] }).optional(),
    title: f.string().length(1, 200),
    is_done: f.bool().default(false),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const TimeEntry = entity("TimeEntry", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    project_task_id: f.ref(ProjectTask).onDelete("cascade"),
    user_id: f.ref("User").onDelete("restrict"),
    hours: f.float().min(0.25).max(24),
    note: f.string().length(0, 240).optional(),
    logged_at: f.timestamp(),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const ExpenseReport = entity("ExpenseReport", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    employee_id: f.ref(Employee).onDelete("restrict"),
    title: f.string().length(2, 160),
    status: f.ref(ApprovalStatus).default("draft"),
    total_cents: f.int().min(0).default(0),
    approved_by_id: f.ref("User").optional().onDelete("set_null"),
  },
  relations: {
    items: rel.hasMany("ExpenseItem", "expense_report_id"),
  },
  visibility: { row: tenantReadOrAdmin() },
});

const ExpenseItem = entity("ExpenseItem", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    expense_report_id: f.ref(ExpenseReport).onDelete("cascade"),
    category_id: f
      .choice("expense_category", { managed_by_roles: ["finance_controller", "sys_admin"] })
      .optional(),
    description: f.string().length(1, 200),
    amount_cents: f.int().min(1),
    spent_at: f.timestamp(),
  },
  visibility: { row: tenantReadOrAdmin() },
});

// ============================================================================
// Module 8: Support, Assets & Compliance (5 entities -> 52)
// ============================================================================
const SupportTicket = entity("SupportTicket", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    customer_id: f.ref(Customer).optional().onDelete("set_null"),
    category_id: f.choice("ticket_category", { managed_by_roles: ["sys_admin"] }).optional(),
    assignee_id: f.ref("User").optional().onDelete("set_null"),
    ticket_number: f.string().length(2, 48),
    subject: f.string().length(2, 200),
    status: f.ref(TicketStatus).default("open"),
  },
  relations: {
    comments: rel.hasMany("TicketComment", "ticket_id"),
  },
  indexes: [{ fields: ["tenant_id", "ticket_number"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const TicketComment = entity("TicketComment", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    ticket_id: f.ref(SupportTicket).onDelete("cascade"),
    author_id: f.ref("User").onDelete("restrict"),
    body: f.string().length(1, 2000),
    is_internal: f.bool().default(false),
  },
  visibility: {
    row: {
      permit: tenantReadOrAdmin(),
      forbid: forbid.all(allow.role("employee"), forbid.where(e.eq("row.is_internal", true))),
    },
  },
});

const Asset = entity("Asset", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    department_id: f.ref(Department).optional().onDelete("set_null"),
    assigned_employee_id: f.ref(Employee).optional().onDelete("set_null"),
    asset_tag: f.string().length(2, 48),
    name: f.string().length(2, 160),
    purchase_value_cents: f.int().min(0).default(0),
  },
  indexes: [{ fields: ["tenant_id", "asset_tag"], unique: true }],
  visibility: { row: tenantReadOrAdmin() },
});

const ComplianceControl = entity("ComplianceControl", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    framework_id: f.choice("compliance_framework", { managed_by_roles: ["sys_admin"] }).optional(),
    control_code: f.string().length(2, 48),
    title: f.string().length(2, 160),
    owner_id: f.ref("User").optional().onDelete("set_null"),
    is_passing: f.bool().default(true),
  },
  relations: {
    findings: rel.hasMany("ComplianceFinding", "control_id"),
  },
  indexes: [{ fields: ["tenant_id", "control_code"], unique: true }],
  visibility: { row: tenantRoleRead("finance_controller", "hr_manager") },
});

const ComplianceFinding = entity("ComplianceFinding", {
  fields: {
    tenant_id: f.ref(Tenant).onDelete("cascade"),
    control_id: f.ref(ComplianceControl).onDelete("cascade"),
    summary: f.string().length(2, 240),
    severity: f.string().length(2, 24).default("medium"),
    is_resolved: f.bool().default(false),
  },
  visibility: { row: tenantRoleRead("finance_controller", "hr_manager") },
});

// ============================================================================
// 4 External Ports
// ============================================================================
const PaymentGatewayPort = port("PaymentGatewayPort", {
  methods: {
    charge: {
      input: { reference: f.string(), amount_cents: f.int(), currency_code: f.string() },
      output: { transaction_id: f.string(), accepted: f.bool() },
    },
  },
});

const TaxEnginePort = port("TaxEnginePort", {
  methods: {
    calculateTax: {
      input: { subtotal_cents: f.int(), country_code: f.string() },
      output: { tax_cents: f.int(), rate_bps: f.int() },
    },
  },
});

const ShippingCarrierPort = port("ShippingCarrierPort", {
  methods: {
    createShipment: {
      input: { order_number: f.string(), warehouse_code: f.string() },
      output: { tracking_code: f.string() },
    },
  },
});

const NotificationPort = port("NotificationPort", {
  methods: {
    sendEmail: {
      input: { to: f.email(), subject: f.string(), body: f.string() },
      output: { delivered: f.bool() },
    },
  },
});

// ============================================================================
// 10 Domain Events
// ============================================================================
const TenantCreated = event("TenantCreated", {
  payload: { tenant_id: f.uuid(), slug: f.string() },
});
const EmployeeHired = event("EmployeeHired", {
  payload: { employee_id: f.uuid(), tenant_id: f.uuid() },
});
const LeaveApproved = event("LeaveApproved", {
  payload: { leave_request_id: f.uuid(), approved_by_id: f.uuid() },
});
const PayrollCompleted = event("PayrollCompleted", {
  payload: { payroll_run_id: f.uuid(), total_gross_cents: f.int() },
});
const SalesOrderConfirmed = event("SalesOrderConfirmed", {
  payload: { sales_order_id: f.uuid(), total_cents: f.int() },
});
const StockAdjusted = event("StockAdjusted", {
  payload: { warehouse_id: f.uuid(), product_id: f.uuid(), quantity: f.int() },
});
const PurchaseOrderApproved = event("PurchaseOrderApproved", {
  payload: { purchase_order_id: f.uuid(), approved_by_id: f.uuid() },
});
const JournalPosted = event("JournalPosted", {
  payload: { journal_entry_id: f.uuid(), tenant_id: f.uuid() },
});
const PaymentRecorded = event("PaymentRecorded", {
  payload: { payment_id: f.uuid(), amount_cents: f.int() },
});
const TicketResolved = event("TicketResolved", {
  payload: { ticket_id: f.uuid(), tenant_id: f.uuid() },
});

// ============================================================================
// 30 Views
// ============================================================================
const views = [
  // Org & Core (5)
  view("publicCatalogPreview", {
    from: Product,
    access: allow.public(),
    clients: ["partner_portal", "erp_web", "field_mobile"],
    fields: ["id", "sku", "name", "unit_price_cents", "is_active"],
    row_scope: allow.where(e.eq("row.is_active", true)),
    sort_by: ["sku", "id"],
  }),
  view("myTenants", {
    from: Tenant,
    access: allow.authenticated(),
    fields: ["id", "slug", "name", "plan_tier", "country_code", "is_active", "version"],
    include: {
      subsidiaries: { fields: ["id", "code", "name", "currency_code"], limit: 10 },
    },
    sort_by: ["name", "id"],
  }),
  view("tenantOrgTree", {
    from: Tenant,
    access: allow.authenticated(),
    query_limits: { max_depth: 3 },
    params: { tenant_id: f.uuid() },
    where: [{ field: "id", op: "eq", param: "tenant_id" }],
    fields: ["id", "slug", "name", "plan_tier"],
    include: {
      subsidiaries: {
        fields: ["id", "code", "name"],
        limit: 10,
        include: {
          departments: {
            fields: ["id", "code", "name"],
            limit: 10,
            include: {
              employees: { fields: ["id", "employee_code", "status"], limit: 20 },
            },
          },
        },
      },
    },
  }),
  view("tenantDepartments", {
    from: Department,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "tenant_id", "subsidiary_id", "parent_department_id", "code", "name"],
    include: {
      children: { fields: ["id", "code", "name"], limit: 10 },
      employees: { fields: ["id", "employee_code", "status"], limit: 20 },
    },
    sort_by: ["code", "id"],
  }),
  view("auditLogs", {
    from: AuditLog,
    access: allow.role("sys_admin", "finance_controller", "hr_manager"),
    clients: ["erp_web", "integration_worker"],
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "action", "resource_type", "resource_id", "actor_user_id", "created_at"],
    sort_by: ["created_at", "id"],
  }),

  // HR & Payroll (5)
  view("employeeDirectory", {
    from: Employee,
    access: allow.authenticated(),
    clients: ["erp_web", "field_mobile", "copilot_agent"],
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: [
      "id",
      "employee_code",
      "department_id",
      "position_id",
      "status",
      "base_salary_cents",
      "tax_id_last4",
      "version",
    ],
    include: {
      user: { fields: ["id", "name", "email"] },
      position: { fields: ["id", "title", "min_salary_cents", "max_salary_cents"] },
    },
    sort_by: ["employee_code", "id"],
  }),
  view("departmentPositions", {
    from: Position,
    access: allow.authenticated(),
    params: { department_id: f.uuid() },
    where: [{ field: "department_id", op: "eq", param: "department_id" }],
    fields: ["id", "title", "job_grade_id", "min_salary_cents", "max_salary_cents"],
    include: {
      job_grade: { fields: ["id", "key", "label", "active"] },
    },
  }),
  view("myLeaveRequests", {
    from: LeaveRequest,
    access: allow.authenticated(),
    fields: ["id", "employee_id", "start_at", "end_at", "status", "reason", "version"],
    include: {
      leave_type: { fields: ["id", "key", "label"] },
    },
  }),
  view("payrollRuns", {
    from: PayrollRun,
    access: allow.role("hr_manager", "finance_controller", "sys_admin"),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "period_code", "status", "total_gross_cents", "total_net_cents", "version"],
    include: {
      payslips: {
        fields: ["id", "employee_id", "gross_cents", "tax_cents", "net_cents"],
        limit: 50,
      },
    },
  }),
  view("myPayslips", {
    from: Payslip,
    access: allow.authenticated(),
    row_scope: allow.where(
      e.exists("employee", "me", () => e.eq(e.col("me", "user_id"), "actor.id")),
    ),
    fields: ["id", "payroll_run_id", "employee_id", "gross_cents", "tax_cents", "net_cents"],
  }),

  // CRM & Sales (5)
  view("customerList", {
    from: Customer,
    access: allow.authenticated(),
    clients: ["erp_web", "field_mobile", "copilot_agent"],
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "code", "name", "credit_limit_cents", "is_active", "version"],
    include: {
      contacts: { fields: ["id", "full_name", "email", "is_primary"], limit: 10 },
    },
    sort_by: ["name", "id"],
  }),
  view("salesPipeline", {
    from: Opportunity,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "customer_id", "title", "stage", "amount_cents", "probability_pct"],
    include: {
      quotes: {
        fields: ["id", "quote_number", "status", "subtotal_cents", "discount_cents"],
        limit: 5,
      },
    },
  }),
  view("leadBoard", {
    from: Lead,
    access: allow.authenticated(),
    params: { status: f.ref(LeadStatus).optional() },
    where: [{ field: "status", op: "eq", param: "status", optional: true }],
    fields: ["id", "company_name", "contact_email", "status", "estimated_value_cents"],
    include: {
      source: { fields: ["id", "key", "label"] },
    },
  }),
  view("salesOrders", {
    from: SalesOrder,
    access: allow.authenticated(),
    clients: ["erp_web", "field_mobile", "integration_worker", "copilot_agent"],
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: [
      "id",
      "order_number",
      "customer_id",
      "status",
      "total_cents",
      "currency_code",
      "version",
    ],
    include: {
      lines: {
        fields: ["id", "product_id", "quantity", "unit_price_cents", "line_total_cents"],
        limit: 50,
      },
    },
  }),
  view("customerQuotes", {
    from: Quote,
    access: allow.authenticated(),
    params: { opportunity_id: f.uuid() },
    where: [{ field: "opportunity_id", op: "eq", param: "opportunity_id" }],
    fields: ["id", "quote_number", "status", "subtotal_cents", "discount_cents", "expires_at"],
  }),

  // Catalog & Inventory (4)
  view("productCatalog", {
    from: Product,
    access: allow.authenticated(),
    clients: ["erp_web", "field_mobile", "integration_worker", "copilot_agent"],
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "sku", "name", "unit_price_cents", "unit_cost_cents", "is_active"],
    include: {
      category: { fields: ["id", "code", "name"] },
    },
    sort_by: ["sku", "id"],
  }),
  view("warehouseOverview", {
    from: Warehouse,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "code", "name", "city", "region_id"],
    include: {
      bins: { fields: ["id", "code", "aisle", "capacity_units"], limit: 20 },
      stocks: { fields: ["id", "product_id", "on_hand_qty", "reserved_qty"], limit: 50 },
    },
  }),
  view("stockLevels", {
    from: InventoryStock,
    access: allow.authenticated(),
    clients: ["erp_web", "field_mobile", "integration_worker", "copilot_agent"],
    params: { warehouse_id: f.uuid() },
    where: [{ field: "warehouse_id", op: "eq", param: "warehouse_id" }],
    fields: ["id", "warehouse_id", "product_id", "on_hand_qty", "reserved_qty", "version"],
  }),
  view("stockMovements", {
    from: StockMovement,
    access: allow.authenticated(),
    params: { warehouse_id: f.uuid() },
    where: [{ field: "warehouse_id", op: "eq", param: "warehouse_id" }],
    fields: [
      "id",
      "warehouse_id",
      "product_id",
      "movement_type",
      "quantity",
      "reference_code",
      "created_at",
    ],
  }),

  // Procurement (3)
  view("vendorDirectory", {
    from: Vendor,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "code", "name", "contact_email", "bank_iban", "is_active"],
    include: {
      contracts: {
        fields: ["id", "contract_code", "start_at", "end_at", "negotiated_rebate_bps"],
        limit: 10,
      },
    },
  }),
  view("purchaseOrders", {
    from: PurchaseOrder,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "po_number", "vendor_id", "status", "total_cents", "approved_by_id", "version"],
    include: {
      lines: { fields: ["id", "product_id", "quantity", "unit_cost_cents"], limit: 50 },
      receipts: { fields: ["id", "receipt_code", "warehouse_id", "received_at"], limit: 10 },
    },
  }),
  view("openRequisitions", {
    from: PurchaseRequisition,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "title", "requester_id", "department_id", "estimated_cents", "status"],
  }),

  // Finance & GL (3)
  view("journalEntries", {
    from: JournalEntry,
    access: allow.role("finance_controller", "sys_admin"),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "entry_number", "description", "status", "posted_at", "version"],
    include: {
      lines: { fields: ["id", "account_id", "direction", "amount_cents", "memo"], limit: 50 },
    },
  }),
  view("customerInvoices", {
    from: CustomerInvoice,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "invoice_number", "customer_id", "total_cents", "due_at", "is_paid"],
  }),
  view("vendorBills", {
    from: VendorBill,
    access: allow.role("finance_controller", "sys_admin"),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "bill_number", "vendor_id", "total_cents", "status", "due_at"],
  }),

  // Projects & Expenses (2)
  view("projectBoard", {
    from: Project,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "code", "name", "budget_cents", "is_active"],
    include: {
      milestones: { fields: ["id", "title", "due_at", "is_completed"], limit: 10 },
      tasks: { fields: ["id", "title", "assignee_id", "is_done"], limit: 50 },
    },
  }),
  view("expenseReports", {
    from: ExpenseReport,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "employee_id", "title", "status", "total_cents", "approved_by_id", "version"],
    include: {
      items: { fields: ["id", "description", "amount_cents", "spent_at"], limit: 30 },
    },
  }),

  // Support, Assets & Compliance (3)
  view("supportTickets", {
    from: SupportTicket,
    access: allow.authenticated(),
    clients: ["erp_web", "field_mobile", "copilot_agent"],
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "ticket_number", "subject", "status", "assignee_id", "version"],
    include: {
      comments: { fields: ["id", "author_id", "body", "is_internal", "created_at"], limit: 30 },
    },
  }),
  view("assetRegister", {
    from: Asset,
    access: allow.authenticated(),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: [
      "id",
      "asset_tag",
      "name",
      "department_id",
      "assigned_employee_id",
      "purchase_value_cents",
    ],
  }),
  view("complianceOverview", {
    from: ComplianceControl,
    access: allow.role("sys_admin", "finance_controller", "hr_manager"),
    params: { tenant_id: f.uuid() },
    where: [{ field: "tenant_id", op: "eq", param: "tenant_id" }],
    fields: ["id", "control_code", "title", "is_passing", "framework_id"],
    include: {
      findings: { fields: ["id", "summary", "severity", "is_resolved"], limit: 20 },
    },
  }),
];

// ============================================================================
// 20 Commands
// ============================================================================
const tenantTarget = {
  name: "tenant",
  entity: Tenant,
  by: "tenant_id",
  on_not_found: "forbid",
  not_found_error: "TenantNotFound",
} as const;

const commands = [
  // Org & Core (3)
  command("createTenant", {
    access: allow.role("sys_admin"),
    clients: ["erp_web"],
    idempotency: "required",
    input: {
      slug: f.string().pattern("^[a-z0-9-]+$").length(2, 64),
      name: f.string().length(2, 120),
      plan_tier: f.ref(PlanTier).default("starter"),
      country_code: f.string().length(2, 2).default("NO"),
    },
    output: { tenant_id: f.uuid(), slug: f.string() },
    errors: { SlugTaken: 409 },
    writes: [Tenant, TenantMembership, AuditLog],
    emits: [TenantCreated],
  }),
  command("addTenantMember", {
    access: directTenantRoleOrAdmin(["owner", "admin"]),
    clients: ["erp_web"],
    input: {
      tenant_id: f.uuid(),
      user_id: f.uuid(),
      role: f.ref(TenantRole).default("member"),
    },
    output: { membership_id: f.uuid() },
    errors: { TenantNotFound: 404, UserNotFound: 404, AlreadyMember: 409 },
    target: {
      name: "tenant",
      entity: Tenant,
      by: "tenant_id",
      on_not_found: "forbid",
      not_found_error: "TenantNotFound",
    },
    reads: [Tenant, "User"],
    writes: [TenantMembership],
  }),
  command("createDepartment", {
    access: directTenantRoleOrAdmin(["owner", "admin"]),
    clients: ["erp_web"],
    input: {
      tenant_id: f.uuid(),
      subsidiary_id: f.uuid(),
      code: f.string().length(2, 32),
      name: f.string().length(2, 120),
    },
    output: { department_id: f.uuid() },
    errors: { TenantNotFound: 404, SubsidiaryNotFound: 404 },
    target: {
      name: "tenant",
      entity: Tenant,
      by: "tenant_id",
      on_not_found: "forbid",
      not_found_error: "TenantNotFound",
    },
    reads: [Subsidiary],
    writes: [Department],
  }),

  // HR & Payroll (4)
  command("hireEmployee", {
    access: allow.all(allow.role("hr_manager", "sys_admin"), memberOfTargetTenant()),
    target: tenantTarget,
    clients: ["erp_web"],
    idempotency: "required",
    input: {
      tenant_id: f.uuid(),
      user_id: f.uuid(),
      department_id: f.uuid(),
      position_id: f.uuid(),
      employee_code: f.string().length(2, 32),
      base_salary_cents: f.int().min(0),
      tax_id_last4: f.string().length(4, 4).optional(),
    },
    output: { employee_id: f.uuid() },
    errors: {
      TenantNotFound: 404,
      PositionNotFound: 404,
      DepartmentNotFound: 404,
      SalaryOutOfBand: 422,
    },
    reads: [Position, Department, "User"],
    writes: [Employee, AuditLog],
    emits: [EmployeeHired],
    uses_ports: [NotificationPort],
  }),
  command("submitLeaveRequest", {
    access: memberOfTargetTenant(),
    target: tenantTarget,
    clients: ["erp_web", "field_mobile"],
    input: {
      tenant_id: f.uuid(),
      employee_id: f.uuid(),
      start_at: f.timestamp(),
      end_at: f.timestamp(),
      reason: f.string().length(0, 500).optional(),
    },
    output: { leave_request_id: f.uuid(), status: f.ref(ApprovalStatus) },
    errors: { TenantNotFound: 404, EmployeeNotFound: 404, InvalidLeaveWindow: 422 },
    reads: [Employee],
    writes: [LeaveRequest],
  }),
  command("approveLeaveRequest", {
    access: {
      permit: allow.all(allow.role("hr_manager", "sys_admin"), tenantReadOrAdmin()),
      forbid: forbid.owner("created_by_id"), // Separation of Duties!
    },
    clients: ["erp_web"],
    input: { leave_request_id: f.uuid(), expected_version: f.int() },
    output: { leave_request_id: f.uuid(), status: f.ref(ApprovalStatus), version: f.int() },
    errors: { LeaveNotFound: 404, InvalidState: 409, VersionConflict: 409 },
    target: {
      name: "leave_request",
      entity: LeaveRequest,
      by: "leave_request_id",
      on_not_found: "forbid",
      optimistic_lock_param: "expected_version",
      not_found_error: "LeaveNotFound",
      conflict_error: "VersionConflict",
    },
    writes: [LeaveRequest, AuditLog],
    emits: [LeaveApproved],
    uses_ports: [NotificationPort],
  }),
  command("runPayroll", {
    access: allow.all(
      allow.role("hr_manager", "finance_controller", "sys_admin"),
      memberOfTargetTenant(),
    ),
    target: tenantTarget,
    clients: ["erp_web"],
    idempotency: "required",
    input: {
      tenant_id: f.uuid(),
      subsidiary_id: f.uuid(),
      period_code: f.string().length(4, 16),
    },
    output: { payroll_run_id: f.uuid(), payslip_count: f.int(), total_gross_cents: f.int() },
    errors: { TenantNotFound: 404, SubsidiaryNotFound: 404, AlreadyRun: 409 },
    reads: [Employee, Subsidiary],
    writes: [PayrollRun, Payslip, AuditLog],
    emits: [PayrollCompleted],
    uses_ports: [TaxEnginePort],
  }),

  // CRM & Sales (3)
  command("createCustomer", {
    access: allow.all(
      allow.role("sales_rep", "finance_controller", "sys_admin"),
      memberOfTargetTenant(),
    ),
    target: tenantTarget,
    clients: ["erp_web", "field_mobile"],
    input: {
      tenant_id: f.uuid(),
      code: f.string().length(2, 32),
      name: f.string().length(2, 160),
      credit_limit_cents: f.int().min(0).default(0),
    },
    output: { customer_id: f.uuid() },
    errors: { TenantNotFound: 404, CustomerCodeTaken: 409 },
    writes: [Customer],
  }),
  command("createSalesOrder", {
    access: allow.all(allow.role("sales_rep", "sys_admin"), memberOfTargetTenant()),
    target: tenantTarget,
    clients: ["erp_web", "field_mobile", "copilot_agent"],
    idempotency: "optional",
    input: {
      tenant_id: f.uuid(),
      customer_id: f.uuid(),
      product_id: f.uuid(),
      quantity: f.int().min(1),
      order_number: f.string().length(2, 48),
    },
    output: { sales_order_id: f.uuid(), total_cents: f.int(), status: f.ref(OrderStatus) },
    errors: { TenantNotFound: 404, CustomerNotFound: 404, ProductNotFound: 404 },
    reads: [Customer, Product],
    writes: [SalesOrder, SalesOrderLine],
    uses_ports: [TaxEnginePort],
  }),
  command("confirmSalesOrder", {
    access: allow.all(allow.role("sales_rep", "warehouse_ops", "sys_admin"), tenantReadOrAdmin()),
    clients: ["erp_web"],
    idempotency: "required",
    input: { sales_order_id: f.uuid(), expected_version: f.int() },
    output: { sales_order_id: f.uuid(), status: f.ref(OrderStatus), tracking_code: f.string() },
    errors: { OrderNotFound: 404, InvalidState: 409, VersionConflict: 409 },
    target: {
      name: "sales_order",
      entity: SalesOrder,
      by: "sales_order_id",
      optimistic_lock_param: "expected_version",
      not_found_error: "OrderNotFound",
      conflict_error: "VersionConflict",
    },
    reads: [Warehouse],
    writes: [SalesOrder],
    emits: [SalesOrderConfirmed],
    uses_ports: [ShippingCarrierPort],
  }),

  // Inventory (2)
  command("createProduct", {
    access: allow.all(allow.role("warehouse_ops", "sys_admin"), memberOfTargetTenant()),
    target: tenantTarget,
    clients: ["erp_web"],
    input: {
      tenant_id: f.uuid(),
      sku: f.string().length(2, 64),
      name: f.string().length(2, 160),
      unit_price_cents: f.int().min(0),
      unit_cost_cents: f.int().min(0),
    },
    output: { product_id: f.uuid() },
    errors: { TenantNotFound: 404, SkuTaken: 409 },
    writes: [Product],
  }),
  command("adjustInventory", {
    access: allow.all(allow.role("warehouse_ops", "sys_admin"), memberOfTargetTenant()),
    target: tenantTarget,
    clients: ["erp_web", "field_mobile", "integration_worker"],
    idempotency: "required",
    input: {
      tenant_id: f.uuid(),
      warehouse_id: f.uuid(),
      product_id: f.uuid(),
      movement_type: f.ref(MovementType),
      quantity: f.int().min(1),
      reference_code: f.string().length(0, 64).optional(),
    },
    output: { stock_id: f.uuid(), on_hand_qty: f.int() },
    errors: {
      TenantNotFound: 404,
      WarehouseNotFound: 404,
      ProductNotFound: 404,
      InsufficientStock: 422,
    },
    reads: [Warehouse, Product, InventoryStock],
    writes: [InventoryStock, StockMovement],
    emits: [StockAdjusted],
  }),

  // Procurement (2)
  command("createPurchaseOrder", {
    access: allow.all(
      allow.role("warehouse_ops", "finance_controller", "sys_admin"),
      memberOfTargetTenant(),
    ),
    target: tenantTarget,
    clients: ["erp_web"],
    input: {
      tenant_id: f.uuid(),
      vendor_id: f.uuid(),
      po_number: f.string().length(2, 48),
      total_cents: f.int().min(0),
    },
    output: { purchase_order_id: f.uuid(), status: f.ref(OrderStatus) },
    errors: { TenantNotFound: 404, VendorNotFound: 404 },
    reads: [Vendor],
    writes: [PurchaseOrder],
  }),
  command("approvePurchaseOrder", {
    access: {
      permit: allow.all(allow.role("finance_controller", "sys_admin"), tenantReadOrAdmin()),
      forbid: forbid.owner("created_by_id"), // Separation of Duties!
    },
    clients: ["erp_web"],
    idempotency: "required",
    input: { purchase_order_id: f.uuid(), expected_version: f.int() },
    output: { purchase_order_id: f.uuid(), status: f.ref(OrderStatus), version: f.int() },
    errors: { PoNotFound: 404, InvalidState: 409, VersionConflict: 409 },
    target: {
      name: "purchase_order",
      entity: PurchaseOrder,
      by: "purchase_order_id",
      on_not_found: "forbid",
      optimistic_lock_param: "expected_version",
      not_found_error: "PoNotFound",
      conflict_error: "VersionConflict",
    },
    writes: [PurchaseOrder, AuditLog],
    emits: [PurchaseOrderApproved],
  }),

  // Finance & GL (3)
  command("postJournalEntry", {
    access: allow.all(allow.role("finance_controller", "sys_admin"), memberOfTargetTenant()),
    target: tenantTarget,
    clients: ["erp_web", "integration_worker"],
    idempotency: "required",
    input: {
      tenant_id: f.uuid(),
      fiscal_year_id: f.uuid(),
      debit_account_id: f.uuid(),
      credit_account_id: f.uuid(),
      entry_number: f.string().length(2, 48),
      description: f.string().length(1, 240),
      amount_cents: f.int().min(1),
    },
    output: { journal_entry_id: f.uuid(), status: f.ref(ApprovalStatus) },
    errors: { TenantNotFound: 404, FiscalYearClosed: 422, AccountNotFound: 404 },
    reads: [FiscalYear, LedgerAccount],
    writes: [JournalEntry, JournalLine, AuditLog],
    emits: [JournalPosted],
  }),
  command("issueCustomerInvoice", {
    access: allow.all(
      allow.role("finance_controller", "sales_rep", "sys_admin"),
      memberOfTargetTenant(),
    ),
    target: tenantTarget,
    clients: ["erp_web"],
    input: {
      tenant_id: f.uuid(),
      customer_id: f.uuid(),
      invoice_number: f.string().length(2, 48),
      total_cents: f.int().min(0),
      due_at: f.timestamp(),
    },
    output: { invoice_id: f.uuid() },
    errors: { TenantNotFound: 404, CustomerNotFound: 404 },
    reads: [Customer],
    writes: [CustomerInvoice],
  }),
  command("recordPayment", {
    access: allow.all(allow.role("finance_controller", "sys_admin"), tenantReadOrAdmin()),
    clients: ["erp_web", "integration_worker"],
    idempotency: "required",
    input: {
      tenant_id: f.uuid(),
      customer_invoice_id: f.uuid(),
      amount_cents: f.int().min(1),
      reference_code: f.string().length(2, 80),
      currency_code: f.string().length(3, 3).default("NOK"),
    },
    output: { payment_id: f.uuid(), transaction_id: f.string() },
    errors: { InvoiceNotFound: 404, PaymentDeclined: 422 },
    target: {
      name: "invoice",
      entity: CustomerInvoice,
      by: "customer_invoice_id",
      not_found_error: "InvoiceNotFound",
    },
    writes: [Payment, CustomerInvoice, AuditLog],
    emits: [PaymentRecorded],
    uses_ports: [PaymentGatewayPort],
  }),

  // Projects & Expenses (1)
  command("submitExpenseReport", {
    access: memberOfTargetTenant(),
    target: tenantTarget,
    clients: ["erp_web", "field_mobile"],
    input: {
      tenant_id: f.uuid(),
      employee_id: f.uuid(),
      title: f.string().length(2, 160),
      amount_cents: f.int().min(1),
      description: f.string().length(1, 200),
    },
    output: { expense_report_id: f.uuid(), total_cents: f.int() },
    errors: { TenantNotFound: 404, EmployeeNotFound: 404 },
    reads: [Employee],
    writes: [ExpenseReport, ExpenseItem],
  }),

  // Support (2)
  command("openSupportTicket", {
    access: memberOfTargetTenant(),
    target: tenantTarget,
    clients: ["erp_web", "field_mobile", "copilot_agent"],
    input: {
      tenant_id: f.uuid(),
      ticket_number: f.string().length(2, 48),
      subject: f.string().length(2, 200),
      initial_comment: f.string().length(1, 2000),
      is_internal: f.bool().default(false),
    },
    output: { ticket_id: f.uuid(), status: f.ref(TicketStatus) },
    errors: { TenantNotFound: 404, TicketNumberTaken: 409 },
    writes: [SupportTicket, TicketComment],
  }),
  command("resolveSupportTicket", {
    access: allow.all(
      allow.role("sales_rep", "warehouse_ops", "finance_controller", "hr_manager", "sys_admin"),
      tenantReadOrAdmin(),
    ),
    clients: ["erp_web", "copilot_agent"],
    input: { ticket_id: f.uuid(), expected_version: f.int() },
    output: { ticket_id: f.uuid(), status: f.ref(TicketStatus), version: f.int() },
    errors: { TicketNotFound: 404, VersionConflict: 409 },
    target: {
      name: "ticket",
      entity: SupportTicket,
      by: "ticket_id",
      optimistic_lock_param: "expected_version",
      not_found_error: "TicketNotFound",
      conflict_error: "VersionConflict",
    },
    writes: [SupportTicket],
    emits: [TicketResolved],
  }),
];

// ============================================================================
// Service Definition (52 entities, 6 roles, 5 clients, 30 views, 20 commands)
// ============================================================================
export default defineService({
  service: { id: "nexus.erp", name: "Nexus ERP", version: "1.0.0" },
  clients: {
    erp_web: {
      label: "ERP Web Console",
      auth: "session",
      actor_kind: "user",
      default_exposed: true,
    },
    field_mobile: {
      label: "Field Mobile App",
      auth: "bearer",
      actor_kind: "user",
      default_exposed: true,
    },
    partner_portal: {
      label: "Partner Portal",
      auth: "none",
      actor_kind: "anonymous",
      default_exposed: false,
    },
    integration_worker: {
      label: "ERP Integration Worker",
      auth: "api_key",
      actor_kind: "service",
      default_exposed: false,
    },
    copilot_agent: {
      label: "AI Copilot Agent",
      auth: "api_key",
      actor_kind: "agent",
      default_exposed: false,
    },
  },
  auth: {
    roles: [
      "employee",
      "sales_rep",
      "warehouse_ops",
      "finance_controller",
      "hr_manager",
      "sys_admin",
    ],
    default_role: "employee",
  },
  user_entity: {
    fields: {
      display_title: f.string().length(0, 80).optional(),
    },
    visibility: {
      row: allow.authenticated(),
      fields: {
        email: allow.any(allow.self(), allow.role("hr_manager", "sys_admin")),
      },
    },
  },
  types: [
    PlanTier,
    TenantRole,
    EmploymentStatus,
    ApprovalStatus,
    LeadStatus,
    OrderStatus,
    MovementType,
    AccountType,
    EntryDirection,
    TicketStatus,
  ],
  entities: [
    // Org & Core (6 + built-in User = 7)
    Tenant,
    TenantMembership,
    Subsidiary,
    Department,
    CostCenter,
    AuditLog,
    // HR & Payroll (7 -> 14)
    Position,
    Employee,
    EmploymentContract,
    LeaveRequest,
    Timesheet,
    PayrollRun,
    Payslip,
    // CRM & Sales (7 -> 21)
    Customer,
    CustomerContact,
    Lead,
    Opportunity,
    Quote,
    SalesOrder,
    SalesOrderLine,
    // Catalog & Inventory (7 -> 28)
    ProductCategory,
    Product,
    Warehouse,
    BinLocation,
    InventoryStock,
    StockMovement,
    InventoryAudit,
    // Procurement (6 -> 34)
    Vendor,
    VendorContract,
    PurchaseRequisition,
    PurchaseOrder,
    PurchaseOrderLine,
    GoodsReceipt,
    // Finance & GL (7 -> 41)
    FiscalYear,
    LedgerAccount,
    JournalEntry,
    JournalLine,
    CustomerInvoice,
    VendorBill,
    Payment,
    // Projects & Expenses (6 -> 47)
    Project,
    ProjectMilestone,
    ProjectTask,
    TimeEntry,
    ExpenseReport,
    ExpenseItem,
    // Support, Assets & Compliance (5 -> 52)
    SupportTicket,
    TicketComment,
    Asset,
    ComplianceControl,
    ComplianceFinding,
  ],
  views,
  commands,
  events: [
    TenantCreated,
    EmployeeHired,
    LeaveApproved,
    PayrollCompleted,
    SalesOrderConfirmed,
    StockAdjusted,
    PurchaseOrderApproved,
    JournalPosted,
    PaymentRecorded,
    TicketResolved,
  ],
  ports: [PaymentGatewayPort, TaxEnginePort, ShippingCarrierPort, NotificationPort],
});
