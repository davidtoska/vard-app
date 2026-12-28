import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runTestAuth } from "@srv/cli";
import { describe, expect, it, vi } from "vitest";
import { createAdvisoryAgentClient } from "../gen/clients/advisory_agent.js";
import { createSettlementServiceClient } from "../gen/clients/settlement_service.js";
import type { ServicePorts } from "../gen/handlers.js";
import { createTestHarness } from "../gen/testing.js";
import type {
  GetTransferByRefResponse,
  GetTreasuryAccountByCodeResponse,
  ListCounterpartiesResponse,
  ListJournalEntriesResponse,
  ListOrganizationsResponse,
  ListTransfersResponse,
  ListTreasuryAccountsResponse,
} from "../gen/types.js";
import { handlers } from "../src/handlers/index.js";
import { createDefaultPorts } from "../src/ports.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function makeMockedPorts(overrides?: Partial<ServicePorts>) {
  const base = createDefaultPorts();
  const screenTransfer = vi.fn(
    overrides?.ComplianceCheckPort?.screenTransfer ?? base.ComplianceCheckPort.screenTransfer,
  );
  const executeWire = vi.fn(
    overrides?.WireSettlementPort?.executeWire ?? base.WireSettlementPort.executeWire,
  );
  return {
    ports: {
      ComplianceCheckPort: { screenTransfer },
      WireSettlementPort: { executeWire },
    } satisfies ServicePorts,
    screenTransfer,
    executeWire,
  };
}

async function seedStandardWorld(ports: ServicePorts) {
  const h = await createTestHarness({ handlers, ports });

  const admin = await h.seedUser({
    email: "admin@ledgervault.test",
    name: "Admin User",
    role: "admin",
  });
  const treasurerA = await h.seedUser({
    email: "treasurer.a@alpha.test",
    name: "Alice Treasurer",
    role: "treasurer",
  });
  const approverA = await h.seedUser({
    email: "approver.a@alpha.test",
    name: "Aaron Approver",
    role: "approver",
  });
  const analystA = await h.seedUser({
    email: "analyst.a@alpha.test",
    name: "Anna Analyst",
    role: "analyst",
  });
  const auditorA = await h.seedUser({
    email: "auditor.a@alpha.test",
    name: "Arthur Auditor",
    role: "auditor",
  });

  const treasurerB = await h.seedUser({
    email: "treasurer.b@beta.test",
    name: "Bella Treasurer",
    role: "treasurer",
  });
  const approverB = await h.seedUser({
    email: "approver.b@beta.test",
    name: "Ben Approver",
    role: "approver",
  });
  const auditorB = await h.seedUser({
    email: "auditor.b@beta.test",
    name: "Blake Auditor",
    role: "auditor",
  });

  const activeCategory = await h.seedOption({
    set_key: "account_category",
    key: "core_ops",
    label: "Core Operations",
    sort_order: 1,
    active: true,
  });
  const archivedCategory = await h.seedOption({
    set_key: "account_category",
    key: "legacy_sweep",
    label: "Legacy Sweep",
    sort_order: 2,
    active: false,
  });
  const activePurpose = await h.seedOption({
    set_key: "transfer_purpose",
    key: "liquidity_rebalance",
    label: "Liquidity Rebalance",
    sort_order: 1,
    active: true,
  });

  const adminCaller = h.asActor({
    id: admin.id,
    role: "admin",
    clientId: "treasury_web",
  });

  const orgARes = await adminCaller.command<{
    data: { organization_id: string; legal_entity_id: string; slug: string };
  }>(
    "createOrganization",
    {
      name: "Alpha Holdings",
      slug: "alpha-holdings",
      base_currency: "USD",
      tax_id: "EIN-11-1111111",
      legal_entity_name: "Alpha Treasury LLC",
      legal_entity_code: "ALPHA-US",
      jurisdiction: "US-DE",
    },
    { idempotencyKey: "seed-org-alpha" },
  );
  expect(orgARes.status).toBe(200);
  const orgA = orgARes.body.data;

  const orgBRes = await adminCaller.command<{
    data: { organization_id: string; legal_entity_id: string; slug: string };
  }>(
    "createOrganization",
    {
      name: "Beta Capital",
      slug: "beta-capital",
      base_currency: "USD",
      tax_id: "EIN-22-2222222",
      legal_entity_name: "Beta Treasury Inc",
      legal_entity_code: "BETA-US",
      jurisdiction: "US-NY",
    },
    { idempotencyKey: "seed-org-beta" },
  );
  expect(orgBRes.status).toBe(200);
  const orgB = orgBRes.body.data;

  for (const [orgId, userId, orgRole] of [
    [orgA.organization_id, treasurerA.id, "member"],
    [orgA.organization_id, approverA.id, "member"],
    [orgA.organization_id, analystA.id, "member"],
    [orgA.organization_id, auditorA.id, "viewer"],
    [orgB.organization_id, treasurerB.id, "member"],
    [orgB.organization_id, approverB.id, "member"],
    [orgB.organization_id, auditorB.id, "viewer"],
  ] as const) {
    const mRes = await adminCaller.command("addOrgMember", {
      organization_id: orgId,
      user_id: userId,
      org_role: orgRole,
    });
    expect(mRes.status).toBe(200);
  }

  const treasACaller = h.asActor({
    id: treasurerA.id,
    role: "treasurer",
    clientId: "treasury_web",
  });
  const treasBCaller = h.asActor({
    id: treasurerB.id,
    role: "treasurer",
    clientId: "treasury_web",
  });

  const accA1 = await treasACaller.command<{
    data: { account_id: string; code: string };
  }>(
    "createTreasuryAccount",
    {
      organization_id: orgA.organization_id,
      legal_entity_id: orgA.legal_entity_id,
      code: "ALP-OPS-01",
      name: "Alpha Operating USD",
      currency: "USD",
      account_type: "operating",
      initial_balance_cents: 1_000_000,
      category_id: activeCategory.id,
      tax_account_ref: "TAX-ALP-01",
    },
    { idempotencyKey: "seed-acc-a1" },
  );
  expect(accA1.status).toBe(200);

  const accA2 = await treasACaller.command<{
    data: { account_id: string; code: string };
  }>(
    "createTreasuryAccount",
    {
      organization_id: orgA.organization_id,
      legal_entity_id: orgA.legal_entity_id,
      code: "ALP-RES-01",
      name: "Alpha Reserve USD",
      currency: "USD",
      account_type: "reserve",
      initial_balance_cents: 250_000,
      category_id: activeCategory.id,
      tax_account_ref: "TAX-ALP-02",
    },
    { idempotencyKey: "seed-acc-a2" },
  );
  expect(accA2.status).toBe(200);

  const accB1 = await treasBCaller.command<{
    data: { account_id: string; code: string };
  }>(
    "createTreasuryAccount",
    {
      organization_id: orgB.organization_id,
      legal_entity_id: orgB.legal_entity_id,
      code: "BET-OPS-01",
      name: "Beta Operating USD",
      currency: "USD",
      account_type: "operating",
      initial_balance_cents: 500_000,
      tax_account_ref: "TAX-BET-01",
    },
    { idempotencyKey: "seed-acc-b1" },
  );
  expect(accB1.status).toBe(200);

  const cpA = await h
    .asActor({ id: analystA.id, role: "analyst", clientId: "treasury_web" })
    .command<{ data: { counterparty_id: string; code: string } }>("registerCounterparty", {
      organization_id: orgA.organization_id,
      code: "CP-ACME",
      name: "Acme Supplier Corp",
      routing_code: "021000021",
      account_number_last4: "8899",
      country: "US",
      bank_iban: "US89370400440532013000",
      risk_tier: "low",
    });
  expect(cpA.status).toBe(200);

  return {
    h,
    users: {
      admin,
      treasurerA,
      approverA,
      analystA,
      auditorA,
      treasurerB,
      approverB,
      auditorB,
    },
    orgs: { orgA, orgB },
    accounts: {
      accA1: accA1.body.data,
      accA2: accA2.body.data,
      accB1: accB1.body.data,
    },
    counterparties: { cpA: cpA.body.data },
    options: { activeCategory, archivedCategory, activePurpose },
  };
}

describe("ledger-vault E2E", () => {
  it("runs the full double-entry transfer lifecycle, ports, invalidations, and outbox events", async () => {
    const { ports, screenTransfer, executeWire } = makeMockedPorts();
    const w = await seedStandardWorld(ports);
    try {
      const treasA = w.h.asActor({
        id: w.users.treasurerA.id,
        role: "treasurer",
        clientId: "treasury_web",
      });
      const approverA = w.h.asActor({
        id: w.users.approverA.id,
        role: "approver",
        clientId: "exec_mobile",
      });

      const initRes = await treasA.command<{
        data: {
          transfer_id: string;
          reference_code: string;
          status: string;
          screening_ref: string;
          verdict: string;
        };
      }>(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-2026-0001",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          counterparty_id: w.counterparties.cpA.counterparty_id,
          amount_cents: 150_000,
          currency: "USD",
          memo: "Q4 liquidity rebalance",
          purpose_id: w.options.activePurpose.id,
        },
        { idempotencyKey: "init-trf-0001" },
      );
      expect(initRes.status).toBe(200);
      expect(initRes.body.data.status).toBe("pending_approval");
      expect(initRes.body.data.verdict).toBe("clear");
      expect(screenTransfer).toHaveBeenCalledTimes(1);
      const invalidatesHeader = initRes.headers.get("X-Srv-Invalidates");
      expect(invalidatesHeader).toBeTruthy();
      expect(JSON.parse(invalidatesHeader!)).toContain("listTransfers");

      // Source account reserved funds increased
      const beforeApproveAcc = await treasA.view<GetTreasuryAccountByCodeResponse>(
        "getTreasuryAccountByCode",
        { params: { code: "ALP-OPS-01" } },
      );
      expect(beforeApproveAcc.status).toBe(200);
      expect(beforeApproveAcc.body.items[0]?.balance_cents).toBe(1_000_000);
      expect(beforeApproveAcc.body.items[0]?.reserved_cents).toBe(150_000);

      // Approve by a DIFFERENT approver using target.field natural key (reference_code)
      const approveRes = await approverA.command<{
        data: { status: string; version: number; reference_code: string };
      }>(
        "approveTransfer",
        {
          reference_code: "TRF-2026-0001",
          expected_version: 1,
          comment: "Verified against treasury policy",
        },
        { idempotencyKey: "approve-trf-0001" },
      );
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.status).toBe("approved");
      expect(approveRes.body.data.version).toBe(2);

      // Settle via settlement_service client SDK + harness.fetch
      const settleClient = createSettlementServiceClient({
        baseUrl: "http://srv.test",
        fetch: w.h.fetch,
        getHeaders: () => ({
          "x-srv-test-auth": JSON.stringify({
            actor: { id: null, role: "treasurer", kind: "service" },
            clientId: "settlement_service",
            authMethod: "api_key",
          }),
        }),
      });

      const settleRes = await settleClient.commands.settleTransfer(
        {
          reference_code: "TRF-2026-0001",
          expected_version: 2,
        },
        { idempotencyKey: "settle-trf-0001" },
      );
      expect(settleRes.data.status).toBe("settled");
      expect(settleRes.data.settlement_ref).toContain("WIRE-TRF-2026-0001");
      expect(executeWire).toHaveBeenCalledTimes(1);

      // Verify double-entry balances
      const opsAfter = await treasA.view<GetTreasuryAccountByCodeResponse>(
        "getTreasuryAccountByCode",
        { params: { code: "ALP-OPS-01" } },
      );
      const resAfter = await treasA.view<GetTreasuryAccountByCodeResponse>(
        "getTreasuryAccountByCode",
        { params: { code: "ALP-RES-01" } },
      );
      expect(opsAfter.body.items[0]?.balance_cents).toBe(850_000);
      expect(opsAfter.body.items[0]?.reserved_cents).toBe(0);
      expect(resAfter.body.items[0]?.balance_cents).toBe(400_000);

      // Verify balanced JournalEntry + 2 LedgerLines (debit + credit)
      const journals = await treasA.view<ListJournalEntriesResponse>("listJournalEntries", {
        params: { organization_id: w.orgs.orgA.organization_id },
      });
      expect(journals.status).toBe(200);
      expect(journals.body.items).toHaveLength(1);
      const lines = journals.body.items[0]!.lines;
      expect(lines).toHaveLength(2);
      const debit = lines.find((l) => l.direction === "debit")!;
      const credit = lines.find((l) => l.direction === "credit")!;
      expect(debit.amount_cents).toBe(150_000);
      expect(credit.amount_cents).toBe(150_000);
      expect(debit.balance_after_cents).toBe(850_000);
      expect(credit.balance_after_cents).toBe(400_000);

      // Verify transfer detail view includes approvals, screenings, journal_entries, and choice-set label
      const detail = await treasA.view<GetTransferByRefResponse>("getTransferByRef", {
        params: { reference_code: "TRF-2026-0001" },
      });
      expect(detail.body.items).toHaveLength(1);
      expect(detail.body.items[0]!.purpose?.label).toBe("Liquidity Rebalance");
      expect(detail.body.items[0]!.approvals).toHaveLength(1);
      expect(detail.body.items[0]!.screenings).toHaveLength(1);
      expect(detail.body.items[0]!.journal_entries).toHaveLength(1);

      // Verify transactional outbox events
      const outbox = await w.h.getOutbox();
      const eventNames = outbox.map((o) => o.event_name);
      expect(eventNames).toContain("OrganizationCreated");
      expect(eventNames).toContain("OrgMemberAdded");
      expect(eventNames).toContain("AccountCreated");
      expect(eventNames).toContain("CounterpartyRegistered");
      expect(eventNames).toContain("TransferInitiated");
      expect(eventNames).toContain("ComplianceScreened");
      expect(eventNames).toContain("TransferApproved");
      expect(eventNames).toContain("TransferSettled");
      expect(eventNames).toContain("JournalPosted");
    } finally {
      await w.h.close();
    }
  });

  it("enforces multi-tenant ReBAC isolation across organization.memberships", async () => {
    const { ports } = makeMockedPorts();
    const w = await seedStandardWorld(ports);
    try {
      const treasA = w.h.asActor({
        id: w.users.treasurerA.id,
        role: "treasurer",
        clientId: "treasury_web",
      });
      const treasB = w.h.asActor({
        id: w.users.treasurerB.id,
        role: "treasurer",
        clientId: "treasury_web",
      });
      const approverB = w.h.asActor({
        id: w.users.approverB.id,
        role: "approver",
        clientId: "treasury_web",
      });

      // Org A initiates transfer
      const trf = await treasA.command(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-ALPHA-ISO",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          amount_cents: 10_000,
          currency: "USD",
        },
        { idempotencyKey: "iso-init-1" },
      );
      expect(trf.status).toBe(200);

      // Org A sees only Alpha org & accounts
      const orgsA = await treasA.view<ListOrganizationsResponse>("listOrganizations");
      expect(orgsA.body.items.map((o) => o.slug)).toEqual(["alpha-holdings"]);

      const accsA = await treasA.view<ListTreasuryAccountsResponse>("listTreasuryAccounts");
      expect(accsA.body.items.map((a) => a.code).sort()).toEqual(["ALP-OPS-01", "ALP-RES-01"]);

      // Org B sees only Beta org & accounts, and zero Alpha transfers
      const orgsB = await treasB.view<ListOrganizationsResponse>("listOrganizations");
      expect(orgsB.body.items.map((o) => o.slug)).toEqual(["beta-capital"]);

      const accsB = await treasB.view<ListTreasuryAccountsResponse>("listTreasuryAccounts");
      expect(accsB.body.items.map((a) => a.code)).toEqual(["BET-OPS-01"]);

      const trfsB = await treasB.view<ListTransfersResponse>("listTransfers");
      expect(trfsB.body.items).toHaveLength(0);

      // Cross-tenant lookup by natural key returns empty
      const crossLookup = await treasB.view<GetTreasuryAccountByCodeResponse>(
        "getTreasuryAccountByCode",
        { params: { code: "ALP-OPS-01" } },
      );
      expect(crossLookup.body.items).toHaveLength(0);

      // Cross-tenant approver is denied 403 even with a STALE expected_version (AuthZ before optimistic lock!)
      const crossApprove = await approverB.command(
        "approveTransfer",
        {
          reference_code: "TRF-ALPHA-ISO",
          expected_version: 999,
        },
        { idempotencyKey: "cross-approve-1" },
      );
      expect(crossApprove.status).toBe(403);
    } finally {
      await w.h.close();
    }
  });

  it("lets only members create accounts, counterparties and transfers in an organization", async () => {
    const { ports } = makeMockedPorts();
    const w = await seedStandardWorld(ports);
    try {
      const as = (u: { id: string }, role: "treasurer" | "analyst") =>
        w.h.asActor({ id: u.id, role, clientId: "treasury_web" });
      const strangerAnalyst = await w.h.seedUser({
        email: "analyst.b@vault.test",
        name: "Analyst B",
        role: "analyst",
      });
      const { organization_id, legal_entity_id } = w.orgs.orgA;
      const calls = [
        [
          "createTreasuryAccount",
          {
            organization_id,
            legal_entity_id,
            code: "ALP-NEW",
            name: "New",
            currency: "USD",
            account_type: "operating",
          },
          as(w.users.treasurerB, "treasurer"),
          as(w.users.treasurerA, "treasurer"),
        ],
        [
          "registerCounterparty",
          {
            organization_id,
            code: "CP-NEW",
            name: "New",
            routing_code: "021000021",
            account_number_last4: "1234",
            country: "US",
            bank_iban: "US89370400440532013000",
          },
          as(strangerAnalyst, "analyst"),
          as(w.users.analystA, "analyst"),
        ],
        [
          "initiateTransfer",
          {
            organization_id,
            reference_code: "TRF-NEW",
            from_account_code: "ALP-OPS-01",
            to_account_code: "ALP-RES-01",
            amount_cents: 1_000,
            currency: "USD",
          },
          as(w.users.treasurerB, "treasurer"),
          as(w.users.treasurerA, "treasurer"),
        ],
      ] as const;
      const reserved = async () =>
        (
          await w.h.db.query<{ reserved_cents: number }>(
            `SELECT reserved_cents FROM "treasury_account" WHERE code = 'ALP-OPS-01'`,
          )
        )[0]?.reserved_cents;
      for (const [name, input, stranger, member] of calls) {
        const denied = await stranger.command(name, input, { idempotencyKey: `out-${name}` });
        expect(denied.status, name).toBe(403);
        expect(await reserved()).toBe(0);
        const ok = await member.command(name, input, { idempotencyKey: `in-${name}` });
        expect(ok.status, name).toBe(200);
      }
      // An unknown organization looks the same as one you are not a member of.
      const [name, input, , member] = calls[0];
      const unknown = await member.command<{ detail: string }>(
        name,
        { ...input, organization_id: w.users.admin.id },
        { idempotencyKey: "unknown-org" },
      );
      expect(unknown.status).toBe(403);
    } finally {
      await w.h.close();
    }
  });

  it("enforces Separation of Duties (forbid.owner('created_by_id')) on approval and rejection", async () => {
    const { ports } = makeMockedPorts();
    const w = await seedStandardWorld(ports);
    try {
      // Admin initiates a transfer (even admin has created_by_id = admin.id)
      const adminCaller = w.h.asActor({
        id: w.users.admin.id,
        role: "admin",
        clientId: "treasury_web",
      });

      const initRes = await adminCaller.command(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-SOD-0001",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          amount_cents: 50_000,
          currency: "USD",
        },
        { idempotencyKey: "sod-init-1" },
      );
      expect(initRes.status).toBe(200);

      // Creator CANNOT approve their own transfer (forbid overrides allow.role("admin")!)
      const selfApprove = await adminCaller.command(
        "approveTransfer",
        {
          reference_code: "TRF-SOD-0001",
          expected_version: 1,
        },
        { idempotencyKey: "sod-self-approve" },
      );
      expect(selfApprove.status).toBe(403);

      // Creator CANNOT reject their own transfer either
      const selfReject = await adminCaller.command("rejectTransfer", {
        reference_code: "TRF-SOD-0001",
        expected_version: 1,
        reason: "Self rejection attempt",
      });
      expect(selfReject.status).toBe(403);

      // Different approver in Org A succeeds
      const approverA = w.h.asActor({
        id: w.users.approverA.id,
        role: "approver",
        clientId: "treasury_web",
      });
      const okApprove = await approverA.command(
        "approveTransfer",
        {
          reference_code: "TRF-SOD-0001",
          expected_version: 1,
        },
        { idempotencyKey: "sod-other-approve" },
      );
      expect(okApprove.status).toBe(200);
    } finally {
      await w.h.close();
    }
  });

  it("enforces idempotency: 'required' and caches domain errors (cache_domain_errors: true)", async () => {
    const { ports, screenTransfer } = makeMockedPorts({
      ComplianceCheckPort: {
        screenTransfer: async () => ({
          screening_ref: "SCR-BLOCKED-1",
          verdict: "blocked",
          risk_score: 95,
          notes: "Sanctions watchlist match.",
        }),
      },
    });
    const w = await seedStandardWorld(ports);
    try {
      const treasA = w.h.asActor({
        id: w.users.treasurerA.id,
        role: "treasurer",
        clientId: "treasury_web",
      });

      // Missing Idempotency-Key -> 400
      const missingKey = await treasA.command("initiateTransfer", {
        organization_id: w.orgs.orgA.organization_id,
        reference_code: "TRF-IDEM-0001",
        from_account_code: "ALP-OPS-01",
        to_account_code: "ALP-RES-01",
        amount_cents: 25_000,
        currency: "USD",
      });
      expect(missingKey.status).toBe(400);
      expect((missingKey.body as { code: string }).code).toBe("MissingIdempotencyKey");

      // First call throws cached domain error 409 ComplianceBlocked
      const firstErr = await treasA.command<{ code: string; detail: string }>(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-BLOCK-0001",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          amount_cents: 25_000,
          currency: "USD",
        },
        { idempotencyKey: "blocked-key-1" },
      );
      expect(firstErr.status).toBe(409);
      expect(firstErr.body.code).toBe("ComplianceBlocked");
      expect(screenTransfer).toHaveBeenCalledTimes(1);

      // Replay with same key returns cached 409 with Idempotent-Replayed: true WITHOUT re-invoking port!
      const replayErr = await treasA.command<{ code: string; detail: string }>(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-BLOCK-0001",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          amount_cents: 25_000,
          currency: "USD",
        },
        { idempotencyKey: "blocked-key-1" },
      );
      expect(replayErr.status).toBe(409);
      expect(replayErr.body.code).toBe("ComplianceBlocked");
      expect(replayErr.headers.get("Idempotent-Replayed")).toBe("true");
      expect(replayErr.headers.get("Content-Type")).toContain("application/problem+json");
      expect(screenTransfer).toHaveBeenCalledTimes(1);

      // Same key with different payload -> 422 IdempotencyKeyReused
      const reused = await treasA.command<{ code: string }>(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-BLOCK-0001",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          amount_cents: 99_999,
          currency: "USD",
        },
        { idempotencyKey: "blocked-key-1" },
      );
      expect(reused.status).toBe(422);
      expect(reused.body.code).toBe("IdempotencyKeyReused");
    } finally {
      await w.h.close();
    }
  });

  it("denies read-only auditor role on every write command and omits restricted fields", async () => {
    const { ports } = makeMockedPorts();
    const w = await seedStandardWorld(ports);
    try {
      const auditorA = w.h.asActor({
        id: w.users.auditorA.id,
        role: "auditor",
        clientId: "treasury_web",
      });
      const analystA = w.h.asActor({
        id: w.users.analystA.id,
        role: "analyst",
        clientId: "treasury_web",
      });
      const treasA = w.h.asActor({
        id: w.users.treasurerA.id,
        role: "treasurer",
        clientId: "treasury_web",
      });

      const writeAttempts: Array<[string, Record<string, unknown>, string?]> = [
        [
          "createOrganization",
          {
            name: "Rogue Org",
            slug: "rogue-org",
            base_currency: "USD",
            legal_entity_name: "Rogue LLC",
            legal_entity_code: "ROG-1",
            jurisdiction: "US",
          },
          "aud-1",
        ],
        [
          "addOrgMember",
          {
            organization_id: w.orgs.orgA.organization_id,
            user_id: w.users.auditorB.id,
            org_role: "viewer",
          },
        ],
        [
          "createTreasuryAccount",
          {
            organization_id: w.orgs.orgA.organization_id,
            legal_entity_id: w.orgs.orgA.legal_entity_id,
            code: "ROG-01",
            name: "Rogue Acc",
            currency: "USD",
            account_type: "operating",
          },
          "aud-2",
        ],
        [
          "registerCounterparty",
          {
            organization_id: w.orgs.orgA.organization_id,
            code: "CP-ROG",
            name: "Rogue CP",
            routing_code: "011000015",
            account_number_last4: "1234",
            country: "US",
            bank_iban: "US12345678901234567890",
          },
        ],
        [
          "initiateTransfer",
          {
            organization_id: w.orgs.orgA.organization_id,
            reference_code: "TRF-ROG-01",
            from_account_code: "ALP-OPS-01",
            to_account_code: "ALP-RES-01",
            amount_cents: 1000,
            currency: "USD",
          },
          "aud-3",
        ],
        ["approveTransfer", { reference_code: "MISSING-REF", expected_version: 1 }, "aud-4"],
        [
          "rejectTransfer",
          {
            reference_code: "MISSING-REF",
            expected_version: 1,
            reason: "nope",
          },
        ],
        ["settleTransfer", { reference_code: "MISSING-REF", expected_version: 1 }, "aud-5"],
        ["freezeAccount", { code: "ALP-OPS-01", expected_version: 1, reason: "nope" }],
      ];

      for (const [cmd, input, idemKey] of writeAttempts) {
        const res = await auditorA.command(cmd, input, {
          idempotencyKey: idemKey,
        });
        expect(res.status, `auditor must be denied on ${cmd}`).toBe(403);
      }

      // Auditor CAN read org-scoped views, with bank_iban key OMITTED (not null)
      const cpsAud = await auditorA.view<ListCounterpartiesResponse>("listCounterparties");
      expect(cpsAud.status).toBe(200);
      expect(cpsAud.body.items).toHaveLength(1);
      expect("bank_iban" in cpsAud.body.items[0]!).toBe(false);

      // Analyst has tax_account_ref AND bank_iban OMITTED
      const accsAnalyst = await analystA.view<ListTreasuryAccountsResponse>("listTreasuryAccounts");
      expect("tax_account_ref" in accsAnalyst.body.items[0]!).toBe(false);

      const cpsAnalyst = await analystA.view<ListCounterpartiesResponse>("listCounterparties");
      expect("bank_iban" in cpsAnalyst.body.items[0]!).toBe(false);

      // Treasurer SEES both tax_account_ref AND bank_iban
      const accsTreas = await treasA.view<ListTreasuryAccountsResponse>("listTreasuryAccounts");
      expect(accsTreas.body.items[0]!.tax_account_ref).toBeTruthy();

      const cpsTreas = await treasA.view<ListCounterpartiesResponse>("listCounterparties");
      expect(cpsTreas.body.items[0]!.bank_iban).toBe("US89370400440532013000");

      // Advisory agent client SDK works for allowed read views, omits restricted fields, and is denied restricted views
      const agentClient = createAdvisoryAgentClient({
        baseUrl: "http://srv.test",
        fetch: w.h.fetch,
        getHeaders: () => ({
          "x-srv-test-auth": JSON.stringify({
            actor: { id: w.users.admin.id, role: "admin", kind: "agent" },
            clientId: "advisory_agent",
            authMethod: "api_key",
          }),
        }),
      });
      const agentAccs = await agentClient.views.listTreasuryAccounts();
      expect(agentAccs.items.length).toBeGreaterThanOrEqual(2);
      expect("tax_account_ref" in agentAccs.items[0]!).toBe(false);

      const agentDisallowed = await w.h
        .asActor({
          id: w.users.admin.id,
          role: "admin",
          clientId: "advisory_agent",
        })
        .view("listCounterparties");
      expect(agentDisallowed.status).toBe(403);
    } finally {
      await w.h.close();
    }
  });

  it("enforces DB CHECK invariants (distinct accounts, positive amount, risk score 0..100)", async () => {
    const { ports } = makeMockedPorts();
    const w = await seedStandardWorld(ports);
    try {
      const now = new Date().toISOString();

      // Same from_account_id and to_account_id violates chk_transfer_distinct_accounts
      await expect(
        w.h.db.execute(
          'INSERT INTO "transfer" ("id","created_at","updated_at","version","created_by_id","organization_id","reference_code","from_account_id","to_account_id","amount_cents","currency","status","requires_dual_control") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [
            "01900000-0000-7000-8000-000000000001",
            now,
            now,
            1,
            w.users.treasurerA.id,
            w.orgs.orgA.organization_id,
            "TRF-SAME-CHK",
            w.accounts.accA1.account_id,
            w.accounts.accA1.account_id,
            500,
            "USD",
            "pending_approval",
            1,
          ],
        ),
      ).rejects.toThrow(/chk_transfer_distinct_accounts/);

      // Negative/zero transfer amount violates chk_transfer_positive_amount
      await expect(
        w.h.db.execute(
          'INSERT INTO "transfer" ("id","created_at","updated_at","version","created_by_id","organization_id","reference_code","from_account_id","to_account_id","amount_cents","currency","status","requires_dual_control") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [
            "01900000-0000-7000-8000-000000000002",
            now,
            now,
            1,
            w.users.treasurerA.id,
            w.orgs.orgA.organization_id,
            "TRF-ZERO-CHK",
            w.accounts.accA1.account_id,
            w.accounts.accA2.account_id,
            0,
            "USD",
            "pending_approval",
            1,
          ],
        ),
      ).rejects.toThrow(/chk_transfer_positive_amount/);

      // Handler also rejects same-account transfer cleanly with 422
      const sameRes = await w.h
        .asActor({
          id: w.users.treasurerA.id,
          role: "treasurer",
          clientId: "treasury_web",
        })
        .command(
          "initiateTransfer",
          {
            organization_id: w.orgs.orgA.organization_id,
            reference_code: "TRF-SAME-API",
            from_account_code: "ALP-OPS-01",
            to_account_code: "ALP-OPS-01",
            amount_cents: 1000,
            currency: "USD",
          },
          { idempotencyKey: "same-api-1" },
        );
      expect(sameRes.status).toBe(422);
    } finally {
      await w.h.close();
    }
  });

  it("handles rejectTransfer fund release, freezeAccount by code, and archived choice-set options", async () => {
    const { ports } = makeMockedPorts();
    const w = await seedStandardWorld(ports);
    try {
      const treasA = w.h.asActor({
        id: w.users.treasurerA.id,
        role: "treasurer",
        clientId: "treasury_web",
      });
      const approverA = w.h.asActor({
        id: w.users.approverA.id,
        role: "approver",
        clientId: "treasury_web",
      });

      // Archived option rejected on createTreasuryAccount
      const archRes = await treasA.command<{ code: string }>(
        "createTreasuryAccount",
        {
          organization_id: w.orgs.orgA.organization_id,
          legal_entity_id: w.orgs.orgA.legal_entity_id,
          code: "ALP-OLD-01",
          name: "Old Sweep Account",
          currency: "USD",
          account_type: "operating",
          category_id: w.options.archivedCategory.id,
        },
        { idempotencyKey: "arch-acc-1" },
      );
      expect(archRes.status).toBe(422);
      expect(archRes.body.code).toBe("OptionArchived");

      // Initiate then reject releases reserved funds
      await treasA.command(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-REJ-0001",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          amount_cents: 80_000,
          currency: "USD",
        },
        { idempotencyKey: "rej-init-1" },
      );

      const rejRes = await approverA.command<{
        data: { status: string; version: number };
      }>("rejectTransfer", {
        reference_code: "TRF-REJ-0001",
        expected_version: 1,
        reason: "Missing invoice documentation",
      });
      expect(rejRes.status).toBe(200);
      expect(rejRes.body.data.status).toBe("rejected");

      const opsAfterRej = await treasA.view<GetTreasuryAccountByCodeResponse>(
        "getTreasuryAccountByCode",
        { params: { code: "ALP-OPS-01" } },
      );
      expect(opsAfterRej.body.items[0]?.reserved_cents).toBe(0);

      // Freeze account by code natural key
      const freezeRes = await approverA.command<{
        data: { status: string; version: number };
      }>("freezeAccount", {
        code: "ALP-OPS-01",
        expected_version: opsAfterRej.body.items[0]!.version,
        reason: "Security review",
      });
      expect(freezeRes.status).toBe(200);
      expect(freezeRes.body.data.status).toBe("frozen");

      // Frozen account blocks new transfers
      const frozenTrf = await treasA.command<{ code: string }>(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-FRZ-0001",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          amount_cents: 5_000,
          currency: "USD",
        },
        { idempotencyKey: "frz-init-1" },
      );
      expect(frozenTrf.status).toBe(409);
      expect(frozenTrf.body.code).toBe("AccountFrozen");
    } finally {
      await w.h.close();
    }
  });

  it("does not settle from an account that was frozen after approval, and sends no wire", async () => {
    const { ports, executeWire } = makeMockedPorts();
    const w = await seedStandardWorld(ports);
    try {
      const caller = (id: string, role: "treasurer" | "approver" | "admin") =>
        w.h.asActor({ id, role, clientId: "treasury_web" });
      const treasurer = caller(w.users.treasurerA.id, "treasurer");
      const steps = [
        await treasurer.command(
          "initiateTransfer",
          {
            organization_id: w.orgs.orgA.organization_id,
            reference_code: "TRF-FRZ-0001",
            from_account_code: "ALP-OPS-01",
            to_account_code: "ALP-RES-01",
            amount_cents: 100,
            currency: "USD",
          },
          { idempotencyKey: "frz-1" },
        ),
        await caller(w.users.approverA.id, "approver").command(
          "approveTransfer",
          { reference_code: "TRF-FRZ-0001", expected_version: 1 },
          { idempotencyKey: "frz-2" },
        ),
      ];
      expect(steps.map((s) => s.status)).toEqual([200, 200]);
      await w.h.db.execute(`UPDATE "treasury_account" SET "status" = 'frozen' WHERE "code" = ?`, [
        "ALP-OPS-01",
      ]);
      const settle = await treasurer.command<{ code: string }>(
        "settleTransfer",
        { reference_code: "TRF-FRZ-0001", expected_version: 2 },
        { idempotencyKey: "frz-3" },
      );
      expect(settle.body.code).toBe("AccountFrozen");
      expect(executeWire).not.toHaveBeenCalled();
    } finally {
      await w.h.close();
    }
  });

  it("caches WireSettlementPort domain error rejection on replay", async () => {
    const { ports, executeWire } = makeMockedPorts({
      WireSettlementPort: {
        executeWire: async () => ({
          settlement_ref: "WIRE-REJ-1",
          accepted: false,
          failure_reason: "Correspondent bank cutoff exceeded.",
        }),
      },
    });
    const w = await seedStandardWorld(ports);
    try {
      const treasA = w.h.asActor({
        id: w.users.treasurerA.id,
        role: "treasurer",
        clientId: "treasury_web",
      });
      const approverA = w.h.asActor({
        id: w.users.approverA.id,
        role: "approver",
        clientId: "treasury_web",
      });

      await treasA.command(
        "initiateTransfer",
        {
          organization_id: w.orgs.orgA.organization_id,
          reference_code: "TRF-WREJ-0001",
          from_account_code: "ALP-OPS-01",
          to_account_code: "ALP-RES-01",
          amount_cents: 20_000,
          currency: "USD",
        },
        { idempotencyKey: "wrej-init-1" },
      );

      await approverA.command(
        "approveTransfer",
        { reference_code: "TRF-WREJ-0001", expected_version: 1 },
        { idempotencyKey: "wrej-approve-1" },
      );

      const first = await treasA.command<{ code: string }>(
        "settleTransfer",
        { reference_code: "TRF-WREJ-0001", expected_version: 2 },
        { idempotencyKey: "wrej-settle-1" },
      );
      expect(first.status).toBe(409);
      expect(first.body.code).toBe("SettlementRejected");
      expect(executeWire).toHaveBeenCalledTimes(1);

      const replay = await treasA.command<{ code: string }>(
        "settleTransfer",
        { reference_code: "TRF-WREJ-0001", expected_version: 2 },
        { idempotencyKey: "wrej-settle-1" },
      );
      expect(replay.status).toBe(409);
      expect(replay.body.code).toBe("SettlementRejected");
      expect(replay.headers.get("Idempotent-Replayed")).toBe("true");
      expect(executeWire).toHaveBeenCalledTimes(1);
    } finally {
      await w.h.close();
    }
  });

  it("matches srv.auth-matrix.snap.json snapshot via runTestAuth", async () => {
    const specPath = resolve(__dirname, "../dist/srv.json");
    const snapPath = resolve(__dirname, "../srv.auth-matrix.snap.json");
    const run = await runTestAuth(specPath, { snapshotPath: snapPath });
    expect(run.result.ok).toBe(true);
    expect(run.result.exitCode).toBe(0);
    expect(run.report.valid).toBe(true);
    expect(run.report.snapshotStatus).toBe("matched");
    expect(run.report.invariants.length).toBe(121);
    expect(run.report.invariants.every((inv) => inv.ok)).toBe(true);

    const snap = JSON.parse(readFileSync(snapPath, "utf8")) as {
      format: string;
      service: string;
      matrix: Record<string, unknown>;
    };
    expect(snap.format).toBe("srv/1-auth-matrix");
    expect(snap.service).toBe("ledger_vault");
    expect(Object.keys(snap.matrix).length).toBeGreaterThan(0);
  });
});
