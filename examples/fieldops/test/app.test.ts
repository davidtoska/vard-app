import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "../gen/client.ts";
import { createTestApp } from "../gen/testing.ts";
import { createLocalPorts } from "../src/ports.ts";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "utf8");

function setup(now = "2026-12-30T10:00:00.000Z") {
  const { ports, alerts, payouts } = createLocalPorts();
  const t = createTestApp({ ports, now: () => now });
  const adminUser = t.seed("User", {
    name: "Kari Admin",
    email: "kari@fieldops.no",
    badge_code: "AD-0001",
    hourly_rate: "980.00",
  });
  const dispatcherUser = t.seed("User", {
    name: "Sara Dispatch",
    email: "sara@fieldops.no",
    badge_code: "DL-0102",
    hourly_rate: "820.00",
  });
  const techUser = t.seed("User", {
    name: "Ola Tech",
    email: "ola@fieldops.no",
    badge_code: "TK-0205",
    hourly_rate: "650.00",
  });
  const financeUser = t.seed("User", {
    name: "Per Finance",
    email: "per@fieldops.no",
    badge_code: "OK-0301",
    hourly_rate: "790.00",
  });
  const citizenUser = t.seed("User", {
    name: "Line Citizen",
    email: "line@example.no",
  });
  const agentUser = t.seed("User", {
    name: "Triage Bot",
    email: "triage@fieldops.no",
    badge_code: "AI-0009",
  });
  const inactiveUser = t.seed("User", {
    name: "Inaktiv",
    email: "old@fieldops.no",
    is_active: false,
  });

  const openDistrict = t.seed("District", {
    code: "OSL-01",
    name: "Sentrum Vest",
    restricted: false,
    annual_budget: "12500000.00",
  });
  const secretDistrict = t.seed("District", {
    code: "OSL-99",
    name: "Skjermet Vannverk",
    restricted: true,
    annual_budget: "21400000.00",
  });

  t.seed("DistrictMember", {
    district_id: openDistrict.id,
    user_id: dispatcherUser.id,
    can_dispatch: true,
  });
  t.seed("DistrictMember", {
    district_id: openDistrict.id,
    user_id: techUser.id,
    can_dispatch: false,
  });
  t.seed("DistrictMember", {
    district_id: openDistrict.id,
    user_id: agentUser.id,
    can_dispatch: false,
  });

  const catHole = t.option("issue_category", "pothole", "Hull i vei");
  const catOld = t.option("issue_category", "legacy_cat", "Utdatert", false);
  const eqLift = t.option("equipment_type", "lift_truck", "Liftbil");
  const hazVoltage = t.option("safety_hazard", "high_voltage", "Høyspent");

  return {
    t,
    alerts,
    payouts,
    users: {
      adminUser,
      dispatcherUser,
      techUser,
      financeUser,
      citizenUser,
      agentUser,
      inactiveUser,
    },
    districts: { openDistrict, secretDistrict },
    options: { catHole, catOld, eqLift, hazVoltage },
    anon: t.as(null),
    citizen: t.as({ id: citizenUser.id, role: "citizen", client: "web" }),
    tech: t.as({ id: techUser.id, role: "technician", client: "mobile" }),
    dispatcher: t.as({ id: dispatcherUser.id, role: "dispatcher", client: "web" }),
    finance: t.as({ id: financeUser.id, role: "finance", client: "web" }),
    agent: t.as({ id: agentUser.id, role: "dispatcher", client: "triage_agent" }),
    admin: t.as({ id: adminUser.id, role: "admin", client: "admin" }),
    erp: t.as({ id: adminUser.id, role: "finance", client: "erp_sync" }),
  };
}

test("anonymous reporting, publicFeed, and time-gated public_from", async () => {
  const s = setup("2026-12-30T10:00:00.000Z");

  // Anonym innmelding i åpent område fungerer.
  const openReport = await s.anon.command("workOrder.report", {
    district_id: s.districts.openDistrict.id,
    category_id: s.options.catHole,
    title: "Hull i Storgata",
    description: "Farlig for syklister",
    is_public: true,
    public_from: "2026-12-30T09:00:00.000Z",
  });
  assert.ok(openReport.ok);
  assert.equal(openReport.data.order_number, "WO-000001");

  // Fremtidig public_from er skjult for anonym bruker nå.
  const futureReport = await s.admin.command("workOrder.report", {
    district_id: s.districts.openDistrict.id,
    title: "Planlagt stengning",
    description: "Publiseres senere",
    is_public: true,
    public_from: "2027-01-15T12:00:00.000Z",
  });
  assert.ok(futureReport.ok);

  // Skjermet område kan ikke rapporteres til anonymt -> 404 NotFound (avslører ikke eksistens).
  const blocked = await s.anon.command("workOrder.report", {
    district_id: s.districts.secretDistrict.id,
    title: "Hemmelig sak",
    description: "Skal stoppes",
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 404);

  const feed = await s.anon.view("workOrder.publicFeed");
  assert.ok(feed.ok);
  assert.deepEqual(
    feed.items.map((i) => i.title),
    ["Hull i Storgata"],
  );
  // Anonym klient får ikke kalle workOrder.board.
  const boardDenied = await s.anon.view("workOrder.board");
  assert.equal(boardDenied.ok, false);
  assert.equal(boardDenied.code, "Unauthorized");

  s.t.close();
});

test("multi-hop ABAC, field visibility, agent forbid rules, and allow_hidden escalation", async () => {
  const s = setup();
  const secretOrder = await s.admin.command("workOrder.report", {
    district_id: s.districts.secretDistrict.id,
    title: "Trykkfall Nordkammer",
    description: "Kritisk feil i skjermet sone",
    is_public: false,
  });
  assert.ok(secretOrder.ok);

  // Dispatcher er ikke medlem av skjermet sone og ser ikke ordren eller området.
  const dispDistricts = await s.dispatcher.view("district.list");
  assert.ok(dispDistricts.ok);
  assert.deepEqual(
    dispDistricts.items.map((d) => d.code),
    ["OSL-01"],
  );
  assert.equal(Object.hasOwn(dispDistricts.items[0]!, "annual_budget"), false);

  const finDistricts = await s.finance.view("district.list", {
    sort_by: [{ field: "code", dir: "asc" }],
  });
  assert.ok(finDistricts.ok);
  assert.equal(finDistricts.items.length, 2);
  assert.equal(finDistricts.items[0]?.annual_budget, "12500000.00");
  assert.equal(finDistricts.items[1]?.annual_budget, "21400000.00");

  // Agent får aldri se annual_budget selv med dispatcher/admin-rolle.
  const agentDistricts = await s.agent.view("district.list");
  assert.ok(agentDistricts.ok);
  assert.equal(Object.hasOwn(agentDistricts.items[0]!, "annual_budget"), false);

  // Dispatcher kan likevel eskalere den skjulte ordren via allow_hidden: true!
  const escalated = await s.dispatcher.command("workOrder.escalateHidden", {
    work_order_id: secretOrder.data.work_order_id,
    reason: "Hastealarm fra driftssentral",
    expected_version: 1,
  });
  assert.ok(escalated.ok);
  assert.equal(escalated.data.priority, "urgent");
  assert.equal(escalated.data.version, 2);

  s.t.close();
});

test("AI triage via custom unique target.field (order_number), assign with port, and transition invariants", async () => {
  const s = setup();
  const created = await s.citizen.command("workOrder.report", {
    district_id: s.districts.openDistrict.id,
    title: "Defekt gatelys",
    description: "Stolpe 14 er mørk",
    is_public: false,
  });
  assert.ok(created.ok);

  // Agent triagerer via order_number (ikke id).
  const triaged = await s.agent.command("workOrder.triage", {
    order_number: created.data.order_number,
    priority: "high",
    hazard_id: s.options.hazVoltage,
    triage_metadata: { confidence: 0.94, model: "triage-v2" },
    expected_version: 1,
  });
  assert.ok(triaged.ok);
  assert.equal(triaged.data.status, "triaged");

  // Inaktiv tekniker avvises med custom error.
  const badAssign = await s.dispatcher.command("workOrder.assign", {
    work_order_id: created.data.work_order_id,
    assignee_id: s.users.inactiveUser.id,
    expected_version: 2,
  });
  assert.equal(badAssign.ok, false);
  assert.equal(badAssign.code, "AssigneeInactive");

  // Tildeling til Ola kaller NotificationPort og sender events.
  const assigned = await s.dispatcher.command("workOrder.assign", {
    work_order_id: created.data.work_order_id,
    assignee_id: s.users.techUser.id,
    equipment_id: s.options.eqLift,
    estimated_cost: "9500.00",
    due_on: "2027-01-10",
    expected_version: 2,
  });
  assert.ok(assigned.ok);
  assert.equal(s.alerts.length, 1);
  assert.equal(s.alerts[0]?.recipient_id, s.users.techUser.id);

  // Agent skal nå ikke lenger se en ikke-offentlig ordre som er i status "assigned".
  const agentBoard = await s.agent.view("workOrder.board");
  assert.ok(agentBoard.ok);
  assert.equal(agentBoard.items.length, 0);

  // Tekniker ser estimert kostnad på egen ordre, men innbygger ser den ikke.
  const techQueue = await s.tech.view("workOrder.myQueue");
  assert.ok(techQueue.ok);
  assert.equal(techQueue.items.length, 1);

  const citizenBoard = await s.citizen.view("workOrder.board");
  assert.ok(citizenBoard.ok);
  assert.equal(Object.hasOwn(citizenBoard.items[0]!, "estimated_cost"), false);
  // Filtrering på skjult felt avslører ingenting for innbygger.
  const citizenFilter = await s.citizen.view("workOrder.board", {
    params: { min_estimated_cost: "1.00" },
  });
  assert.ok(citizenFilter.ok);
  assert.equal(citizenFilter.items.length, 0);

  // Kan ikke hoppe direkte til completed, og completed krever oppsummering.
  const badJump = await s.tech.command("workOrder.transition", {
    work_order_id: created.data.work_order_id,
    status: "completed",
    expected_version: 3,
  });
  assert.equal(badJump.ok, false);
  assert.equal(badJump.code, "InvalidTransition");

  const started = await s.tech.command("workOrder.transition", {
    work_order_id: created.data.work_order_id,
    status: "in_progress",
    expected_version: 3,
  });
  assert.ok(started.ok);

  const noSummary = await s.tech.command("workOrder.transition", {
    work_order_id: created.data.work_order_id,
    status: "completed",
    expected_version: 4,
  });
  assert.equal(noSummary.ok, false);
  assert.equal(noSummary.code, "ResolutionRequired");

  const done = await s.tech.command("workOrder.transition", {
    work_order_id: created.data.work_order_id,
    status: "completed",
    resolution_summary: "Byttet sikring og pære.",
    expected_version: 4,
  });
  assert.ok(done.ok);
  assert.equal(done.data.status, "completed");

  s.t.close();
});

test("exact decimal time logging with required idempotency and multi-entity update", async () => {
  const s = setup();
  const created = await s.admin.command("workOrder.report", {
    district_id: s.districts.openDistrict.id,
    title: "Asfaltlapping",
    description: "To hull",
  });
  assert.ok(created.ok);

  // Uten Idempotency-Key -> 400 MissingIdempotencyKey.
  const missingKey = await s.tech.command("timeEntry.log", {
    work_order_id: created.data.work_order_id,
    work_date: "2026-12-30",
    hours: "2.50",
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.code, "MissingIdempotencyKey");

  // 2.50 t * 650.00 kr * 1.5000 = 2437.50 kr eksakt.
  const logged = await s.tech.command(
    "timeEntry.log",
    {
      work_order_id: created.data.work_order_id,
      work_date: "2026-12-30",
      hours: "2.50",
      overtime_factor: "1.5000",
      note: "Kveldsarbeid",
    },
    { idempotencyKey: "time-key-1" },
  );
  assert.ok(logged.ok);
  assert.equal(logged.data.billable_amount, "2437.50");
  assert.equal(logged.data.work_order_actual_cost, "2437.50");

  // Replay gir samme svar uten å legge til dobbel kostnad.
  const replay = await s.tech.command(
    "timeEntry.log",
    {
      work_order_id: created.data.work_order_id,
      work_date: "2026-12-30",
      hours: "2.50",
      overtime_factor: "1.5000",
      note: "Kveldsarbeid",
    },
    { idempotencyKey: "time-key-1" },
  );
  assert.ok(replay.ok);
  assert.equal(replay.data.time_entry_id, logged.data.time_entry_id);

  // Ny registrering uten overtid: 1.00 * 650.00 = 650.00 -> total 3087.50.
  const logged2 = await s.tech.command(
    "timeEntry.log",
    {
      work_order_id: created.data.work_order_id,
      work_date: "2026-12-30",
      hours: "1.00",
    },
    { idempotencyKey: "time-key-2" },
  );
  assert.ok(logged2.ok);
  assert.equal(logged2.data.work_order_actual_cost, "3087.50");

  s.t.close();
});

test("comments enforce input.is_internal in access policy and filter internal rows", async () => {
  const s = setup();
  const wo = await s.citizen.command("workOrder.report", {
    district_id: s.districts.openDistrict.id,
    title: "Søppel overfullt",
    description: "Parkeringsplassen",
    is_public: true,
  });
  assert.ok(wo.ok);

  // Innbygger kan poste offentlig kommentar (også ved å utelate is_internal pga default: false).
  const pub = await s.citizen.command("workOrder.addComment", {
    work_order_id: wo.data.work_order_id,
    body: "Fortsatt fullt i dag",
  });
  assert.ok(pub.ok);

  // Innbygger nektes intern kommentar.
  const denied = await s.citizen.command("workOrder.addComment", {
    work_order_id: wo.data.work_order_id,
    body: "Prøver intern",
    is_internal: true,
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, "Forbidden");

  // Driftsleder poster intern kommentar som skjules for innbygger.
  const internal = await s.dispatcher.command("workOrder.addComment", {
    work_order_id: wo.data.work_order_id,
    body: "Kun for internt bruk",
    is_internal: true,
  });
  assert.ok(internal.ok);

  const citizenDetail = await s.citizen.view("workOrder.detail", {
    params: { work_order_id: wo.data.work_order_id },
  });
  assert.ok(citizenDetail.ok);
  assert.equal(citizenDetail.items[0]?.comments.length, 1);

  const dispDetail = await s.dispatcher.view("workOrder.detail", {
    params: { work_order_id: wo.data.work_order_id },
  });
  assert.ok(dispDetail.ok);
  assert.equal(dispDetail.items[0]?.comments.length, 2);

  s.t.close();
});

test("file uploads, field-protected downloads, cascade delete, and invoice restrict", async () => {
  const s = setup();
  const wo = await s.citizen.command("workOrder.report", {
    district_id: s.districts.openDistrict.id,
    title: "Skadet skilt",
    description: "Bøyd stolpe",
    is_public: true,
  });
  assert.ok(wo.ok);

  // Last opp sensitivt bilde som driftsleder.
  const up = await s.dispatcher.upload(
    "workOrder.addPhoto",
    "image",
    PNG,
    "skilt.png",
    "image/png",
  );
  assert.ok(up.ok);
  const photo = await s.dispatcher.command("workOrder.addPhoto", {
    work_order_id: wo.data.work_order_id,
    caption: "Sensitivt nærbilde",
    is_sensitive: true,
    image: up.file,
  });
  assert.ok(photo.ok);

  // Driftsleder kan laste ned bildet; en annen innbygger kan ikke.
  const okDownload = await s.dispatcher.download("InspectionPhoto", photo.data.photo_id, "image");
  assert.ok(okDownload.ok);
  assert.equal(okDownload.headers["x-content-type-options"], "nosniff");

  // Reporter kan se sitt eget ordrebilde, men en fremmed innbygger får 404.
  const stranger = s.t.seed("User", { name: "Fremmed", email: "fremmed@example.no" });
  const strangerDownload = await s.t
    .as({ id: stranger.id, role: "citizen", client: "web" })
    .download("InspectionPhoto", photo.data.photo_id, "image");
  assert.equal(strangerDownload.ok, false);
  assert.equal(strangerDownload.status, 404);

  // Opprett faktura med PDF-kvittering.
  const pdfUp = await s.finance.upload(
    "invoice.create",
    "receipt_pdf",
    PDF,
    "faktura.pdf",
    "application/pdf",
  );
  assert.ok(pdfUp.ok);
  const inv = await s.finance.command("invoice.create", {
    work_order_id: wo.data.work_order_id,
    invoice_number: "INV-000501",
    amount: "4000.00",
    tax_amount: "1000.00",
    receipt_pdf: pdfUp.file,
  });
  assert.ok(inv.ok);

  // Dispatcher ser faktura uten beløpsfelt.
  const dispLedger = await s.dispatcher.view("invoice.ledger");
  assert.ok(dispLedger.ok);
  assert.equal(Object.hasOwn(dispLedger.items[0]!, "amount"), false);

  // Godkjenning kaller PaymentPort.
  const approved = await s.finance.command(
    "invoice.approve",
    { invoice_id: inv.data.invoice_id, expected_version: 1 },
    { idempotencyKey: "inv-501" },
  );
  assert.ok(approved.ok);
  assert.equal(s.payouts.length, 1);
  assert.equal(s.payouts[0]?.amount, "5000.00");

  // Sletting av ordre med faktura blokkeres av on_delete: restrict.
  const blockedDelete = await s.admin.command("workOrder.delete", {
    work_order_id: wo.data.work_order_id,
  });
  assert.equal(blockedDelete.ok, false);
  assert.equal(blockedDelete.code, "ReferenceViolation");

  // Sletting av en ordre uten faktura kaskaderer bort bildet og sletter filen.
  const wo2 = await s.admin.command("workOrder.report", {
    district_id: s.districts.openDistrict.id,
    title: "Midlertidig ordre",
    description: "Skal slettes",
  });
  assert.ok(wo2.ok);
  const up2 = await s.admin.upload("workOrder.addPhoto", "image", PNG, "temp.png", "image/png");
  assert.ok(up2.ok);
  const photo2 = await s.admin.command("workOrder.addPhoto", {
    work_order_id: wo2.data.work_order_id,
    caption: "Slettes",
    image: up2.file,
  });
  assert.ok(photo2.ok);
  const deleted = await s.admin.command("workOrder.delete", {
    work_order_id: wo2.data.work_order_id,
  });
  assert.ok(deleted.ok);
  const gone = await s.admin.download("InspectionPhoto", photo2.data.photo_id, "image");
  assert.equal(gone.ok, false);
  assert.equal(gone.status, 404);

  s.t.close();
});

test("choice set CRUD, archived rejection, and typed client over Hono fetch", async () => {
  const s = setup();

  // Arkivert opsjon avvises.
  const rejected = await s.citizen.command("workOrder.report", {
    district_id: s.districts.openDistrict.id,
    category_id: s.options.catOld,
    title: "Gammel kategori",
    description: "Skal feile",
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, "OptionArchived");

  // Dispatcher oppretter nytt valg og arkiverer det via /options.
  const created = await s.dispatcher.options.create("issue_category", {
    key: "ice_patch",
    label: "Glatt føre",
    color: "#38bdf8",
    sort_order: 10,
  });
  assert.ok(created.ok);
  assert.equal(created.data.key, "ice_patch");

  // Citizen får 403 på å se arkiverte opsjoner.
  const forbidden = await s.citizen.options.list("issue_category", { include_archived: true });
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.code, "Forbidden");

  // Typed browser client fungerer direkte mot app.hono.fetch.
  const client = createClient({
    url: "http://fieldops.local",
    fetch: async (input, init) => s.t.app.hono.fetch(new Request(input, init)),
    headers: () => ({
      "x-test-actor": JSON.stringify({
        id: s.users.adminUser.id,
        role: "admin",
        client: "admin",
      }),
    }),
  });
  const list = await client.options.list("issue_category", { include_archived: true });
  assert.ok(list.items.some((i) => i.key === "ice_patch"));
  const districts = await client.view("district.list", { count: true });
  assert.equal(districts.page_info.total, 2);

  s.t.close();
});
