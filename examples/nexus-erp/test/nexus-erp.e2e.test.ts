import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTestAuth } from "@srv/cli";
import type { SrvSpec } from "@srv/format";
import { generateDDL } from "@srv/sql";
import { describe, expect, it } from "vitest";
import { createCopilotAgentClient } from "../gen/clients/copilot_agent.js";
import { createErpWebClient } from "../gen/clients/erp_web.js";
import { createFieldMobileClient } from "../gen/clients/field_mobile.js";
import { createIntegrationWorkerClient } from "../gen/clients/integration_worker.js";
import { createPartnerPortalClient } from "../gen/clients/partner_portal.js";
import { createTestHarness } from "../gen/testing.js";
import type { AuthResult } from "../gen/types.js";
import { nexusHandlers } from "../src/handlers/index.js";
import { createDefaultPorts } from "../src/ports.js";

function actorFetch(
  harness: Awaited<ReturnType<typeof createTestHarness>>,
  auth: AuthResult,
): typeof fetch {
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const headers = new Headers(req.headers);
    headers.set("x-srv-test-auth", JSON.stringify(auth));
    return harness.fetch(new Request(req, { headers }));
  };
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");

async function seedWorld() {
  const harness = await createTestHarness({
    handlers: nexusHandlers,
    ports: createDefaultPorts(),
  });
  const now = "2026-01-01T10:00:00.000Z";
  const db = harness.db;

  const users = [
    ["u-admin", "admin@nexus.test", "Ada Admin", "sys_admin"],
    ["u-hr", "hr@nexus.test", "Hilde HR", "hr_manager"],
    ["u-finance", "fin@nexus.test", "Finn Finance", "finance_controller"],
    ["u-sales", "sales@nexus.test", "Siri Sales", "sales_rep"],
    ["u-warehouse", "wh@nexus.test", "Walter Warehouse", "warehouse_ops"],
    ["u-employee", "emp@nexus.test", "Emil Employee", "employee"],
    ["u-outsider", "out@nexus.test", "Olav Outsider", "employee"],
    ["u-worker", "worker@nexus.test", "Worker Bot", "finance_controller"],
    ["u-copilot", "copilot@nexus.test", "Copilot Agent", "sales_rep"],
  ];
  for (const [id, email, name, role] of users) {
    await db.execute(
      `INSERT INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
      [id, now, now, email, name, role],
    );
  }

  // Choice set option
  await db.execute(
    `INSERT INTO "_srv_options" (id, set_key, key, label, color, sort_order, active, created_at, updated_at) VALUES (?, 'job_grade', 'l5', 'Senior', '#2563eb', 1, 1, ?, ?)`,
    ["opt-grade-l5", now, now],
  );

  // Two tenants: t-1 (primary) and t-2 (isolated)
  await db.execute(
    `INSERT INTO "tenant" (id, created_at, updated_at, version, created_by_id, slug, name, plan_tier, country_code, is_active) VALUES (?, ?, ?, 1, 'u-admin', 'acme-no', 'Acme Norway', 'enterprise', 'NO', 1)`,
    ["t-1", now, now],
  );
  await db.execute(
    `INSERT INTO "tenant" (id, created_at, updated_at, version, created_by_id, slug, name, plan_tier, country_code, is_active) VALUES (?, ?, ?, 1, 'u-admin', 'other-co', 'Other Co', 'starter', 'NO', 1)`,
    ["t-2", now, now],
  );

  // Memberships in t-1
  for (const [idx, uid, role] of [
    [1, "u-admin", "owner"],
    [2, "u-hr", "admin"],
    [3, "u-finance", "admin"],
    [4, "u-sales", "member"],
    [5, "u-warehouse", "member"],
    [6, "u-employee", "member"],
    [7, "u-worker", "admin"],
    [8, "u-copilot", "member"],
  ] as const) {
    await db.execute(
      `INSERT INTO "tenant_membership" (id, created_at, updated_at, version, created_by_id, tenant_id, user_id, role, is_primary) VALUES (?, ?, ?, 1, 'u-admin', 't-1', ?, ?, 1)`,
      [`tm-${idx}`, now, now, uid, role],
    );
  }
  // Outsider belongs only to t-2
  await db.execute(
    `INSERT INTO "tenant_membership" (id, created_at, updated_at, version, created_by_id, tenant_id, user_id, role, is_primary) VALUES ('tm-out', ?, ?, 1, 'u-admin', 't-2', 'u-outsider', 'owner', 1)`,
    [now, now],
  );

  // Org hierarchy in t-1
  await db.execute(
    `INSERT INTO "subsidiary" (id, created_at, updated_at, version, created_by_id, tenant_id, code, name, currency_code, country_code) VALUES ('sub-1', ?, ?, 1, 'u-admin', 't-1', 'NO-01', 'Acme Oslo AS', 'NOK', 'NO')`,
    [now, now],
  );
  await db.execute(
    `INSERT INTO "department" (id, created_at, updated_at, version, created_by_id, tenant_id, subsidiary_id, code, name) VALUES ('dept-eng', ?, ?, 1, 'u-admin', 't-1', 'sub-1', 'ENG', 'Engineering')`,
    [now, now],
  );
  await db.execute(
    `INSERT INTO "position" (id, created_at, updated_at, version, created_by_id, tenant_id, department_id, title, job_grade_id, min_salary_cents, max_salary_cents) VALUES ('pos-swe', ?, ?, 1, 'u-hr', 't-1', 'dept-eng', 'Staff Engineer', 'opt-grade-l5', 60000000, 120000000)`,
    [now, now],
  );

  // Warehouse + FiscalYear + LedgerAccounts + Vendor
  await db.execute(
    `INSERT INTO "warehouse" (id, created_at, updated_at, version, created_by_id, tenant_id, code, name, city) VALUES ('wh-oslo', ?, ?, 1, 'u-warehouse', 't-1', 'OSL', 'Oslo Hub', 'Oslo')`,
    [now, now],
  );
  await db.execute(
    `INSERT INTO "fiscal_year" (id, created_at, updated_at, version, created_by_id, tenant_id, code, start_at, end_at, is_closed) VALUES ('fy-2026', ?, ?, 1, 'u-finance', 't-1', 'FY2026', '2026-01-01T00:00:00.000Z', '2026-12-31T23:59:59.000Z', 0)`,
    [now, now],
  );
  await db.execute(
    `INSERT INTO "ledger_account" (id, created_at, updated_at, version, created_by_id, tenant_id, account_number, name, account_type, is_active) VALUES ('acct-cash', ?, ?, 1, 'u-finance', 't-1', '1920', 'Bank', 'asset', 1)`,
    [now, now],
  );
  await db.execute(
    `INSERT INTO "ledger_account" (id, created_at, updated_at, version, created_by_id, tenant_id, account_number, name, account_type, is_active) VALUES ('acct-rev', ?, ?, 1, 'u-finance', 't-1', '3000', 'Sales Revenue', 'revenue', 1)`,
    [now, now],
  );
  await db.execute(
    `INSERT INTO "vendor" (id, created_at, updated_at, version, created_by_id, tenant_id, code, name, contact_email, bank_iban, is_active) VALUES ('v-1', ?, ?, 1, 'u-finance', 't-1', 'VEND-1', 'Nordic Supply AS', 'ap@nordic.test', 'NO9386011117947', 1)`,
    [now, now],
  );
  await db.execute(
    `INSERT INTO "vendor_contract" (id, created_at, updated_at, version, created_by_id, tenant_id, vendor_id, contract_code, start_at, end_at, negotiated_rebate_bps) VALUES ('vc-1', ?, ?, 1, 'u-finance', 't-1', 'v-1', 'VC-2026', '2026-01-01T00:00:00.000Z', '2026-12-31T00:00:00.000Z', 350)`,
    [now, now],
  );
  await db.execute(
    `INSERT INTO "project" (id, created_at, updated_at, version, created_by_id, tenant_id, department_id, code, name, budget_cents, is_active) VALUES ('proj-1', ?, ?, 1, 'u-admin', 't-1', 'dept-eng', 'NX-1', 'Nexus Core', 500000000, 1)`,
    [now, now],
  );

  return harness;
}

describe("Nexus ERP (52-entity srv/1 scale verification)", () => {
  it("matches full 52-entity scale structure and auth-matrix snapshot", async () => {
    const spec = JSON.parse(readFileSync(join(rootDir, "dist/srv.json"), "utf8")) as SrvSpec;
    expect(spec.format).toBe("srv/1");
    expect(Object.keys(spec.entities).length).toBe(52);
    expect(spec.auth.roles.length).toBe(6);
    expect(Object.keys(spec.clients).length).toBe(5);
    expect(Object.keys(spec.types ?? {}).length).toBe(10);
    expect(Object.keys(spec.choice_sets ?? {}).length).toBe(8);
    expect(Object.keys(spec.views).length).toBe(30);
    expect(Object.keys(spec.commands).length).toBe(20);
    expect(Object.keys(spec.events ?? {}).length).toBe(10);
    expect(Object.keys(spec.ports ?? {}).length).toBe(4);

    const t0 = performance.now();
    const { result, report } = await runTestAuth(join(rootDir, "dist/srv.json"), {
      snapshotPath: join(rootDir, "srv.auth-matrix.snap.json"),
    });
    const elapsedMs = performance.now() - t0;
    expect(result.ok).toBe(true);
    expect(report?.valid).toBe(true);
    expect(report?.snapshotStatus).toBe("matched");
    expect(report?.invariants.length).toBeGreaterThanOrEqual(450);
    expect(elapsedMs).toBeLessThan(10000);
  });

  it("runs cross-module ERP flows across all 8 domains and 5 clients", async () => {
    const harness = await seedWorld();
    const asAdmin = actorFetch(harness, {
      actor: { id: "u-admin", role: "sys_admin", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });
    const asHr = actorFetch(harness, {
      actor: { id: "u-hr", role: "hr_manager", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });
    const asFinance = actorFetch(harness, {
      actor: { id: "u-finance", role: "finance_controller", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });
    const asSales = actorFetch(harness, {
      actor: { id: "u-sales", role: "sales_rep", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });
    const asSalesMobile = actorFetch(harness, {
      actor: { id: "u-sales", role: "sales_rep", kind: "user" },
      clientId: "field_mobile",
      authMethod: "bearer",
    });
    const asWarehouse = actorFetch(harness, {
      actor: { id: "u-warehouse", role: "warehouse_ops", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });
    const asWorker = actorFetch(harness, {
      actor: { id: "u-worker", role: "finance_controller", kind: "service" },
      clientId: "integration_worker",
      authMethod: "api_key",
    });
    const asCopilot = actorFetch(harness, {
      actor: { id: "u-copilot", role: "sales_rep", kind: "agent" },
      clientId: "copilot_agent",
      authMethod: "api_key",
    });
    const asEmployee = actorFetch(harness, {
      actor: { id: "u-employee", role: "employee", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });
    const asOutsider = actorFetch(harness, {
      actor: { id: "u-outsider", role: "employee", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });

    const webAdmin = createErpWebClient({ baseUrl: "http://nexus.local", fetch: asAdmin });
    const webHr = createErpWebClient({ baseUrl: "http://nexus.local", fetch: asHr });
    const webFinance = createErpWebClient({
      baseUrl: "http://nexus.local",
      fetch: asFinance,
    });
    const webSales = createErpWebClient({ baseUrl: "http://nexus.local", fetch: asSales });
    const mobileSales = createFieldMobileClient({
      baseUrl: "http://nexus.local",
      fetch: asSalesMobile,
    });
    const webWarehouse = createErpWebClient({
      baseUrl: "http://nexus.local",
      fetch: asWarehouse,
    });
    const workerClient = createIntegrationWorkerClient({
      baseUrl: "http://nexus.local",
      fetch: asWorker,
    });
    const copilotClient = createCopilotAgentClient({
      baseUrl: "http://nexus.local",
      fetch: asCopilot,
    });
    const webEmp = createErpWebClient({ baseUrl: "http://nexus.local", fetch: asEmployee });
    const webOutsider = createErpWebClient({
      baseUrl: "http://nexus.local",
      fetch: asOutsider,
    });
    const anonClient = createPartnerPortalClient({
      baseUrl: "http://nexus.local",
      fetch: harness.fetch,
    });

    // Org: create department via tenant target
    const dept = await webAdmin.commands.createDepartment({
      tenant_id: "t-1",
      subsidiary_id: "sub-1",
      code: "OPS",
      name: "Operations",
    });
    expect(dept.data.department_id).toBeTruthy();

    // HR: hire employee + payroll run + idempotency replay
    const hired = await webHr.commands.hireEmployee(
      {
        tenant_id: "t-1",
        user_id: "u-employee",
        department_id: "dept-eng",
        position_id: "pos-swe",
        employee_code: "EMP-001",
        base_salary_cents: 90000000,
        tax_id_last4: "4242",
      },
      { idempotencyKey: "hire-emp-001" },
    );
    const hiredReplay = await webHr.commands.hireEmployee(
      {
        tenant_id: "t-1",
        user_id: "u-employee",
        department_id: "dept-eng",
        position_id: "pos-swe",
        employee_code: "EMP-001",
        base_salary_cents: 90000000,
        tax_id_last4: "4242",
      },
      { idempotencyKey: "hire-emp-001" },
    );
    expect(hiredReplay.data.employee_id).toBe(hired.data.employee_id);

    const payroll = await webHr.commands.runPayroll(
      { tenant_id: "t-1", subsidiary_id: "sub-1", period_code: "2026-01" },
      { idempotencyKey: "payroll-2026-01" },
    );
    expect(payroll.data.payslip_count).toBe(1);

    // Leave request + Separation of Duties forbid
    const empLeave = await webEmp.commands.submitLeaveRequest({
      tenant_id: "t-1",
      employee_id: hired.data.employee_id,
      start_at: "2026-07-01T08:00:00.000Z",
      end_at: "2026-07-05T17:00:00.000Z",
      reason: "Summer holiday",
    });
    const hrLeave = await webHr.commands.submitLeaveRequest({
      tenant_id: "t-1",
      employee_id: hired.data.employee_id,
      start_at: "2026-08-01T08:00:00.000Z",
      end_at: "2026-08-03T17:00:00.000Z",
      reason: "Self leave",
    });
    // HR trying to approve own leave request MUST fail (SoD forbid.owner("created_by_id"))
    await expect(
      webHr.commands.approveLeaveRequest({
        leave_request_id: hrLeave.data.leave_request_id,
        expected_version: 1,
      }),
    ).rejects.toMatchObject({ problem: { status: 403 } });
    // HR approving employee's leave request succeeds
    const approvedLeave = await webHr.commands.approveLeaveRequest({
      leave_request_id: empLeave.data.leave_request_id,
      expected_version: 1,
    });
    expect(approvedLeave.data.status).toBe("approved");

    // Product + Anonymous Partner Portal view
    const prod = await webWarehouse.commands.createProduct({
      tenant_id: "t-1",
      sku: "NX-WIDGET-01",
      name: "Industrial Sensor",
      unit_price_cents: 10000,
      unit_cost_cents: 4000,
    });
    // Guarded CTE enforces entity.visibility.row (tenant membership) even on allow.public() views:
    // anonymous partner_portal cannot bypass tenant isolation (0 rows), while tenant member sees it without unit_cost_cents.
    const pubCatalogAnon = await anonClient.views.publicCatalogPreview();
    expect(pubCatalogAnon.items.length).toBe(0);
    const pubCatalogMember = await webWarehouse.views.publicCatalogPreview();
    expect(pubCatalogMember.items.length).toBe(1);
    expect(pubCatalogMember.items[0]?.sku).toBe("NX-WIDGET-01");
    expect("unit_cost_cents" in pubCatalogMember.items[0]!).toBe(false);

    // Inventory adjustment: finance_controller worker is denied (403); warehouse_ops succeeds
    await expect(
      workerClient.commands.adjustInventory(
        {
          tenant_id: "t-1",
          warehouse_id: "wh-oslo",
          product_id: prod.data.product_id,
          movement_type: "inbound",
          quantity: 25,
        },
        { idempotencyKey: "inv-in-denied" },
      ),
    ).rejects.toMatchObject({ problem: { status: 403 } });
    const stock = await webWarehouse.commands.adjustInventory(
      {
        tenant_id: "t-1",
        warehouse_id: "wh-oslo",
        product_id: prod.data.product_id,
        movement_type: "inbound",
        quantity: 25,
      },
      { idempotencyKey: "inv-in-1" },
    );
    expect(stock.data.on_hand_qty).toBe(25);

    // CRM & Sales across web, mobile, copilot agent
    const cust = await mobileSales.commands.createCustomer({
      tenant_id: "t-1",
      code: "CUST-1",
      name: "Fjord Tech AS",
      credit_limit_cents: 5000000,
    });
    const order = await copilotClient.commands.createSalesOrder({
      tenant_id: "t-1",
      customer_id: cust.data.customer_id,
      product_id: prod.data.product_id,
      quantity: 3,
      order_number: "SO-1001",
    });
    expect(order.data.total_cents).toBe(37500); // 30000 + 25% NO tax
    const confirmed = await webSales.commands.confirmSalesOrder(
      { sales_order_id: order.data.sales_order_id, expected_version: 1 },
      { idempotencyKey: "confirm-so-1001" },
    );
    expect(confirmed.data.tracking_code).toBe("TRK-OSL-SO-1001");

    // Optimistic locking conflict (expected_version 1 when now 2)
    await expect(
      webSales.commands.confirmSalesOrder(
        { sales_order_id: order.data.sales_order_id, expected_version: 1 },
        { idempotencyKey: "confirm-so-1001-stale" },
      ),
    ).rejects.toMatchObject({ problem: { status: 409 } });

    // Procurement + SoD forbid on PO approval
    const po = await webFinance.commands.createPurchaseOrder({
      tenant_id: "t-1",
      vendor_id: "v-1",
      po_number: "PO-500",
      total_cents: 120000,
    });
    await expect(
      webFinance.commands.approvePurchaseOrder(
        { purchase_order_id: po.data.purchase_order_id, expected_version: 1 },
        { idempotencyKey: "approve-po-self" },
      ),
    ).rejects.toMatchObject({ problem: { status: 403 } });
    const approvedPo = await webAdmin.commands.approvePurchaseOrder(
      { purchase_order_id: po.data.purchase_order_id, expected_version: 1 },
      { idempotencyKey: "approve-po-admin" },
    );
    expect(approvedPo.data.status).toBe("confirmed");

    // Finance: GL journal + invoice + payment
    const je = await workerClient.commands.postJournalEntry(
      {
        tenant_id: "t-1",
        fiscal_year_id: "fy-2026",
        debit_account_id: "acct-cash",
        credit_account_id: "acct-rev",
        entry_number: "JE-001",
        description: "Order revenue",
        amount_cents: 37500,
      },
      { idempotencyKey: "je-001" },
    );
    expect(je.data.status).toBe("approved");
    const inv = await webFinance.commands.issueCustomerInvoice({
      tenant_id: "t-1",
      customer_id: cust.data.customer_id,
      invoice_number: "INV-001",
      total_cents: 37500,
      due_at: "2026-02-01T00:00:00.000Z",
    });
    const pay = await workerClient.commands.recordPayment(
      {
        tenant_id: "t-1",
        customer_invoice_id: inv.data.invoice_id,
        amount_cents: 37500,
        reference_code: "PAY-001",
      },
      { idempotencyKey: "pay-001" },
    );
    expect(pay.data.transaction_id).toBe("tx_PAY-001");

    // Expenses + Support Ticket + Internal Comment filtering
    const exp = await webEmp.commands.submitExpenseReport({
      tenant_id: "t-1",
      employee_id: hired.data.employee_id,
      title: "Bergen trip",
      amount_cents: 250000,
      description: "Train ticket",
    });
    expect(exp.data.total_cents).toBe(250000);
    await webEmp.commands.openSupportTicket({
      tenant_id: "t-1",
      ticket_number: "SUP-1",
      subject: "Need badge",
      initial_comment: "Public question",
      is_internal: false,
    });
    const intTicket = await webSales.commands.openSupportTicket({
      tenant_id: "t-1",
      ticket_number: "SUP-2",
      subject: "VIP escalation",
      initial_comment: "Internal sales note",
      is_internal: true,
    });
    const resolved = await copilotClient.commands.resolveSupportTicket({
      ticket_id: intTicket.data.ticket_id,
      expected_version: 1,
    });
    expect(resolved.data.status).toBe("resolved");

    // Employee sees public comment on SUP-1, NOT internal comment on SUP-2
    const empTickets = await webEmp.views.supportTickets({ params: { tenant_id: "t-1" } });
    const sup1 = empTickets.items.find((t) => t.ticket_number === "SUP-1");
    const sup2 = empTickets.items.find((t) => t.ticket_number === "SUP-2");
    expect(sup1?.comments?.length).toBe(1);
    expect(sup2?.comments?.length).toBe(0);

    // Multi-hop ReBAC tenant isolation: outsider in t-2 sees 0 rows in t-1
    const outsiderProds = await webOutsider.views.productCatalog({
      params: { tenant_id: "t-1" },
    });
    expect(outsiderProds.items.length).toBe(0);

    // 5-module field redaction checks for regular sales rep / employee
    const empDirSales = await webSales.views.employeeDirectory({ params: { tenant_id: "t-1" } });
    expect(empDirSales.items.length).toBe(1);
    expect("base_salary_cents" in empDirSales.items[0]!).toBe(false);
    expect("tax_id_last4" in empDirSales.items[0]!).toBe(false);

    const empDirHr = await webHr.views.employeeDirectory({ params: { tenant_id: "t-1" } });
    expect(empDirHr.items[0]?.base_salary_cents).toBe(90000000);

    const prodSales = await webSales.views.productCatalog({ params: { tenant_id: "t-1" } });
    expect("unit_cost_cents" in prodSales.items[0]!).toBe(false);
    const prodWh = await webWarehouse.views.productCatalog({ params: { tenant_id: "t-1" } });
    expect(prodWh.items[0]?.unit_cost_cents).toBe(4000);

    const vendorSales = await webSales.views.vendorDirectory({ params: { tenant_id: "t-1" } });
    expect("bank_iban" in vendorSales.items[0]!).toBe(false);
    expect("negotiated_rebate_bps" in vendorSales.items[0]!.contracts![0]!).toBe(false);
    const vendorFin = await webFinance.views.vendorDirectory({ params: { tenant_id: "t-1" } });
    expect(vendorFin.items[0]?.bank_iban).toBe("NO9386011117947");
    expect(vendorFin.items[0]?.contracts?.[0]?.negotiated_rebate_bps).toBe(350);

    const projSales = await webSales.views.projectBoard({ params: { tenant_id: "t-1" } });
    expect("budget_cents" in projSales.items[0]!).toBe(false);
    const projFin = await webFinance.views.projectBoard({ params: { tenant_id: "t-1" } });
    expect(projFin.items[0]?.budget_cents).toBe(500000000);

    // Depth-3 nested include (tenantOrgTree)
    const tree = await webAdmin.views.tenantOrgTree({ params: { tenant_id: "t-1" } });
    expect(tree.items.length).toBe(1);
    expect(tree.items[0]?.subsidiaries?.[0]?.departments?.length).toBe(2);
    expect(
      tree.items[0]?.subsidiaries?.[0]?.departments?.find((d) => d.code === "ENG")?.employees
        ?.length,
    ).toBe(1);

    // Outbox events persisted atomically
    const outbox = await harness.db.query<{ event_name: string }>(
      `SELECT event_name FROM "_srv_outbox" ORDER BY event_name`,
    );
    const names = outbox.map((r) => r.event_name);
    expect(names).toContain("EmployeeHired");
    expect(names).toContain("PayrollCompleted");
    expect(names).toContain("LeaveApproved");
    expect(names).toContain("StockAdjusted");
    expect(names).toContain("SalesOrderConfirmed");
    expect(names).toContain("PurchaseOrderApproved");
    expect(names).toContain("JournalPosted");
    expect(names).toContain("PaymentRecorded");
    expect(names).toContain("TicketResolved");
  });

  it("counts a global role only inside the tenants the actor is a member of", async () => {
    const harness = await seedWorld();
    try {
      const now = "2026-01-01T10:00:00.000Z";
      const roles = ["hr_manager", "finance_controller", "sales_rep", "warehouse_ops"] as const;
      type Role = (typeof roles)[number];
      // One user per role who is only a member of t-2, and one who is only a member of t-1.
      for (const role of roles) {
        for (const tenant of ["t-1", "t-2"]) {
          const id = `${tenant}-${role}`;
          await harness.db.execute(
            `INSERT INTO "user" (id, created_at, updated_at, version, email, name, role) VALUES (?, ?, ?, 1, ?, ?, ?)`,
            [id, now, now, `${id}@nexus.test`, id, role],
          );
          await harness.db.execute(
            `INSERT INTO "tenant_membership" (id, created_at, updated_at, version, created_by_id, tenant_id, user_id, role, is_primary) VALUES (?, ?, ?, 1, 'u-admin', ?, ?, 'member', 1)`,
            [`tm-${id}`, now, now, tenant, id],
          );
        }
      }
      const as = (id: string, role: string) =>
        harness.asActor({ id, role: role as Role, clientId: "erp_web" });
      const member = (role: Role) => as(`t-1-${role}`, role);
      const stranger = (role: Role) => as(`t-2-${role}`, role);

      let n = 0;
      type Input = Record<string, unknown>;
      const both = async (role: Role, name: string, input: Input) => {
        const key = () => ({ idempotencyKey: `tenant-${++n}` });
        const denied = await stranger(role).command(name, input, key());
        expect(denied.status, `${name} by a stranger`).toBe(403);
        const ok = await member(role).command<{ data: Record<string, string> }>(name, input, key());
        expect(ok.status, `${name} by a member: ${JSON.stringify(ok.body)}`).toBe(200);
        return ok.body.data;
      };

      const t = { tenant_id: "t-1" };
      const { employee_id } = await both("hr_manager", "hireEmployee", {
        ...t,
        user_id: "u-employee",
        department_id: "dept-eng",
        position_id: "pos-swe",
        employee_code: "E-77",
        base_salary_cents: 60_000_000,
      });
      const leave = await both("sales_rep", "submitLeaveRequest", {
        ...t,
        employee_id,
        start_at: "2026-07-01T00:00:00.000Z",
        end_at: "2026-07-10T00:00:00.000Z",
      });
      await both("hr_manager", "approveLeaveRequest", {
        leave_request_id: leave.leave_request_id,
        expected_version: 1,
      });
      await both("finance_controller", "runPayroll", {
        ...t,
        subsidiary_id: "sub-1",
        period_code: "2026-01",
      });
      const { customer_id } = await both("sales_rep", "createCustomer", {
        ...t,
        code: "C-77",
        name: "Customer",
      });
      const { product_id } = await both("warehouse_ops", "createProduct", {
        ...t,
        sku: "SKU-77",
        name: "Product",
        unit_price_cents: 100,
        unit_cost_cents: 50,
      });
      const { sales_order_id } = await both("sales_rep", "createSalesOrder", {
        ...t,
        customer_id,
        product_id,
        quantity: 1,
        order_number: "SO-77",
      });
      await both("warehouse_ops", "confirmSalesOrder", { sales_order_id, expected_version: 1 });
      await both("warehouse_ops", "adjustInventory", {
        ...t,
        warehouse_id: "wh-oslo",
        product_id,
        movement_type: "inbound",
        quantity: 5,
      });
      const { purchase_order_id } = await both("warehouse_ops", "createPurchaseOrder", {
        ...t,
        vendor_id: "v-1",
        po_number: "PO-77",
        total_cents: 100,
      });
      await both("finance_controller", "approvePurchaseOrder", {
        purchase_order_id,
        expected_version: 1,
      });
      const entry = {
        fiscal_year_id: "fy-2026",
        debit_account_id: "acct-cash",
        credit_account_id: "acct-rev",
        description: "Entry",
        amount_cents: 100,
      };
      await both("finance_controller", "postJournalEntry", {
        ...t,
        ...entry,
        entry_number: "JE-77",
      });
      const { invoice_id } = await both("finance_controller", "issueCustomerInvoice", {
        ...t,
        customer_id,
        invoice_number: "INV-77",
        total_cents: 100,
        due_at: "2026-02-01T00:00:00.000Z",
      });
      const payment = {
        customer_invoice_id: invoice_id,
        amount_cents: 100,
        reference_code: "PAY-77",
      };
      await both("finance_controller", "recordPayment", { ...t, ...payment });
      await both("sales_rep", "submitExpenseReport", {
        ...t,
        employee_id,
        title: "Travel",
        amount_cents: 100,
        description: "Train",
      });
      const { ticket_id } = await both("sales_rep", "openSupportTicket", {
        ...t,
        ticket_number: "T-77",
        subject: "Help",
        initial_comment: "Hello",
      });
      await both("sales_rep", "resolveSupportTicket", { ticket_id, expected_version: 1 });

      // sys_admin is global, but may not mix rows from two tenants.
      const admin = as("u-admin", "sys_admin");
      const mixed = await admin.command<{ code: string }>(
        "recordPayment",
        { tenant_id: "t-2", ...payment },
        { idempotencyKey: "mixed-1" },
      );
      expect([mixed.status, mixed.body.code]).toEqual([404, "InvoiceNotFound"]);
      await harness.db.execute(
        `INSERT INTO "fiscal_year" (id, created_at, updated_at, version, created_by_id, tenant_id, code, start_at, end_at, is_closed) VALUES ('fy-t2', ?, ?, 1, 'u-admin', 't-2', 'FY2026', ?, ?, 0)`,
        [now, now, now, "2026-12-31T00:00:00.000Z"],
      );
      const foreignAccounts = await stranger("finance_controller").command<{ code: string }>(
        "postJournalEntry",
        { ...entry, tenant_id: "t-2", fiscal_year_id: "fy-t2", entry_number: "JE-78" },
        { idempotencyKey: "mixed-2" },
      );
      expect([foreignAccounts.status, foreignAccounts.body.code]).toEqual([404, "AccountNotFound"]);

      const rows = async (caller: ReturnType<typeof as>, view: string, params?: Input) => {
        const res = await caller.view<{ items: unknown[] }>(view, params ? { params } : {});
        expect(res.status, view).toBe(200);
        return res.body.items.length;
      };
      for (const view of ["auditLogs", "payrollRuns", "journalEntries"]) {
        expect(await rows(stranger("finance_controller"), view, t), view).toBe(0);
        expect(await rows(member("finance_controller"), view, t), view).toBeGreaterThan(0);
      }
      // myPayslips shows your own payslips, also when you run payroll.
      expect(await rows(member("hr_manager"), "myPayslips")).toBe(0);
      expect(await rows(as("u-employee", "employee"), "myPayslips")).toBe(1);
    } finally {
      await harness.close();
    }
  });

  it("enforces on_not_found: forbid, extra_where stripping, DB UNIQUE/CHECK mapping, and ROW_NUMBER bounded includes", async () => {
    const harness = await seedWorld();
    const asAdmin = actorFetch(harness, {
      actor: { id: "u-admin", role: "sys_admin", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });
    const asHr = actorFetch(harness, {
      actor: { id: "u-hr", role: "hr_manager", kind: "user" },
      clientId: "erp_web",
      authMethod: "session",
    });
    const webAdmin = createErpWebClient({ baseUrl: "http://nexus.local", fetch: asAdmin });

    // on_not_found: "forbid" returns 403 instead of 404 (no existence oracle)
    const missingRes = await asHr("http://nexus.local/v1/commands/approveLeaveRequest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        leave_request_id: "00000000-0000-7000-8000-000000000999",
        expected_version: 1,
      }),
    });
    expect(missingRes.status).toBe(403);

    // HTTP extra_where injection is stripped
    const evilView = await asAdmin("http://nexus.local/v1/views/myTenants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ extra_where: "1=1 OR 1=1" }),
    });
    expect(evilView.status).toBe(200);

    // HTTP-level mapDbError: duplicate department (tenant_id, code) hits SQLite UNIQUE -> 409 UniqueConflict
    await webAdmin.commands.createDepartment({
      tenant_id: "t-1",
      subsidiary_id: "sub-1",
      code: "OPS",
      name: "Operations",
    });
    await expect(
      webAdmin.commands.createDepartment({
        tenant_id: "t-1",
        subsidiary_id: "sub-1",
        code: "OPS",
        name: "Operations Duplicate",
      }),
    ).rejects.toMatchObject({ problem: { status: 409, code: "UniqueConflict" } });

    // UNIQUE constraint enforced directly in SQLite
    await expect(
      harness.db.execute(
        `INSERT INTO "tenant" (id, created_at, updated_at, version, created_by_id, slug, name, plan_tier, country_code, is_active) VALUES ('t-dup', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 1, 'u-admin', 'acme-no', 'Dup', 'starter', 'NO', 1)`,
      ),
    ).rejects.toThrow(/UNIQUE/i);

    // CHECK constraint enforced directly in SQLite (salary band order)
    await expect(
      harness.db.execute(
        `INSERT INTO "position" (id, created_at, updated_at, version, created_by_id, tenant_id, department_id, title, min_salary_cents, max_salary_cents) VALUES ('pos-bad', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 1, 'u-hr', 't-1', 'dept-eng', 'Bad Band', 900000, 100000)`,
      ),
    ).rejects.toThrow(/CHECK/i);

    // ROW_NUMBER() bounded has_many include: seed 15 departments under sub-1, tenantOrgTree limits to 10
    for (let i = 1; i <= 15; i++) {
      await harness.db.execute(
        `INSERT INTO "department" (id, created_at, updated_at, version, created_by_id, tenant_id, subsidiary_id, code, name) VALUES (?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 1, 'u-admin', 't-1', 'sub-1', ?, ?)`,
        [`dept-bulk-${i}`, `BLK${i}`, `Bulk Dept ${i}`],
      );
    }
    const tree = await webAdmin.views.tenantOrgTree({ params: { tenant_id: "t-1" } });
    expect(tree.items[0]?.subsidiaries?.[0]?.departments?.length).toBe(10);
  });

  it("validates generated OpenAPI 3.1, MCP scoping, and PostgreSQL 18 DDL at 52-entity scale", () => {
    const spec = JSON.parse(readFileSync(join(rootDir, "dist/srv.json"), "utf8")) as SrvSpec;
    const openapi = JSON.parse(
      readFileSync(join(rootDir, "gen/contracts/openapi.json"), "utf8"),
    ) as { openapi: string; paths: Record<string, unknown> };
    expect(openapi.openapi).toMatch(/^3\.1/);
    expect(Object.keys(openapi.paths).length).toBeGreaterThanOrEqual(50);

    const mcp = JSON.parse(readFileSync(join(rootDir, "gen/contracts/mcp.json"), "utf8")) as {
      tools: Array<{ name: string }>;
    };
    const toolNames = mcp.tools.map((t) => t.name);
    // copilot_agent only opted into 6 views + 3 commands
    expect(toolNames).toContain("employeeDirectory");
    expect(toolNames).toContain("createSalesOrder");
    expect(toolNames).toContain("openSupportTicket");
    expect(toolNames).toContain("resolveSupportTicket");
    expect(toolNames).not.toContain("runPayroll");
    expect(toolNames).not.toContain("journalEntries");
    expect(toolNames).not.toContain("payrollRuns");

    const pgDdl = generateDDL(spec, "postgres");
    expect(pgDdl).toContain("DEFAULT uuidv7()");
    expect(pgDdl).toContain("uidx_");
    expect(pgDdl).toContain("ON DELETE CASCADE");
    expect(pgDdl).toContain("ON DELETE RESTRICT");
    expect(pgDdl).toContain("ON DELETE SET NULL");
    expect(pgDdl).toContain("chk_position_salary_band_order");
    expect(pgDdl).toContain("chk_inventory_stock_on_hand_gte_reserved");
    expect(pgDdl).toContain(
      `CHECK ("role" IN ('employee', 'sales_rep', 'warehouse_ops', 'finance_controller', 'hr_manager', 'sys_admin'))`,
    );
  });
});
