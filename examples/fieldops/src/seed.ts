import type { createApp } from "../gen/app.ts";
import { insertRow } from "../gen/runtime/runtime.ts";
import { uuidv7 } from "../gen/runtime/util.ts";
import type { ClientName, Role } from "../gen/types.ts";

export interface DemoActor {
  key: string;
  label: string;
  description: string;
  client: ClientName;
  id: string | null;
  role: Role | null;
}

// Liten gyldig 1x1 PNG som demobilde.
const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

// Liten gyldig PDF-kvittering som demo-vedlegg.
const SAMPLE_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
  "utf8",
);

export function seedDemoDatabase(app: ReturnType<typeof createApp>): DemoActor[] {
  const rt = app.runtime;
  const db = rt.db;
  const existingUsers = rt.all(`SELECT * FROM "User" ORDER BY "email"`);
  if (existingUsers.length > 0) {
    const byEmail = new Map(existingUsers.map((u) => [u.email as string, u]));
    return buildActors(
      byEmail.get("kari@fieldops.no")?.id,
      byEmail.get("ola@fieldops.no")?.id,
      byEmail.get("sara@fieldops.no")?.id,
      byEmail.get("per@fieldops.no")?.id,
      byEmail.get("innbygger@example.no")?.id,
    );
  }

  const now = rt.now();
  const sys = { actor: { id: null, role: null, kind: "seed" }, client: "seed", now };
  const put = (entity: string, values: Record<string, unknown>) =>
    insertRow(rt, sys, entity, values);

  const option = (set: string, key: string, label: string, color: string, sort: number) => {
    const id = uuidv7();
    db.prepare(
      `INSERT INTO "_vard_options" ("id", "set_name", "key", "label", "color", "sort_order", "active") VALUES (?, ?, ?, ?, ?, ?, 1)`,
    ).run(id, set, key, label, color, sort);
    return id;
  };

  const file = (content: Buffer, filename: string, contentType: string) => {
    const id = uuidv7();
    db.prepare(
      `INSERT INTO "_vard_files" ("id", "content", "filename", "content_type", "size", "attached", "created_at") VALUES (?, ?, ?, ?, ?, 0, ?)`,
    ).run(id, content, filename, contentType, content.length, now);
    return id;
  };

  // Brukere
  const admin = put("User", {
    name: "Kari Adminsen",
    email: "kari@fieldops.no",
    phone: "+47 911 00 001",
    badge_code: "AD-0001",
    hourly_rate: "980.00",
  });
  const dispatcher = put("User", {
    name: "Sara Driftsleder",
    email: "sara@fieldops.no",
    phone: "+47 922 00 002",
    badge_code: "DL-0102",
    hourly_rate: "820.00",
  });
  const tech = put("User", {
    name: "Ola Tekniker",
    email: "ola@fieldops.no",
    phone: "+47 933 00 003",
    badge_code: "TK-0205",
    hourly_rate: "650.00",
  });
  const finance = put("User", {
    name: "Per Økonomi",
    email: "per@fieldops.no",
    phone: "+47 944 00 004",
    badge_code: "OK-0301",
    hourly_rate: "790.00",
  });
  const citizen = put("User", {
    name: "Line Innbygger",
    email: "innbygger@example.no",
    phone: "+47 955 00 005",
  });

  // Valgsett
  const catHole = option("issue_category", "pothole", "Hull i veibanen", "#e11d48", 1);
  const catLight = option("issue_category", "dark_lamp", "Mørkt gatelys", "#f59e0b", 2);
  const catWater = option("issue_category", "water_leak", "Vannlekkasje", "#0284c7", 3);
  const catTree = option("issue_category", "fallen_tree", "Veltet tre", "#16a34a", 4);

  const eqLift = option("equipment_type", "lift_truck", "Liftbil", "#6366f1", 1);
  const eqExcavator = option("equipment_type", "excavator", "Minigraver", "#0f766e", 2);
  const eqAsphalt = option("equipment_type", "asphalt_roller", "Asfaltvals", "#475569", 3);

  const hazTraffic = option("safety_hazard", "heavy_traffic", "Tung trafikk", "#dc2626", 1);
  const hazVoltage = option("safety_hazard", "high_voltage", "Høyspent", "#b45309", 2);
  const hazFlood = option("safety_hazard", "flood_risk", "Flomfare", "#0369a1", 3);

  // Driftsområder
  const sentrum = put("District", {
    code: "OSL-01",
    name: "Sentrum Vest",
    restricted: false,
    annual_budget: "12500000.00",
  });
  const havn = put("District", {
    code: "OSL-02",
    name: "Havn og Kai",
    restricted: false,
    annual_budget: "8900000.00",
  });
  const anlegg = put("District", {
    code: "OSL-99",
    name: "Skjermet Vannverk",
    restricted: true,
    annual_budget: "21400000.00",
  });

  // Medlemskap (Sara og Ola har tilgang til Sentrum og Havn, men IKKE Skjermet Vannverk)
  put("DistrictMember", { district_id: sentrum.id, user_id: dispatcher.id, can_dispatch: true });
  put("DistrictMember", { district_id: havn.id, user_id: dispatcher.id, can_dispatch: true });
  put("DistrictMember", { district_id: sentrum.id, user_id: tech.id, can_dispatch: false });

  // Objekter
  const aRoad = put("Asset", {
    asset_code: "VEI-1001",
    district_id: sentrum.id,
    kind: "road",
    condition: "poor",
    label: "Storgata ved kryss 4",
    latitude: 59.9139,
    longitude: 10.7522,
    installed_on: "2014-06-12",
    replacement_cost: "4500000.00",
    specs: { surface: "asphalt", lanes: 2, load_class: "BK10" },
  });
  const aLamp = put("Asset", {
    asset_code: "LYS-2042",
    district_id: havn.id,
    kind: "streetlight",
    condition: "fair",
    label: "Kai-promenaden stolpe 14",
    latitude: 59.9075,
    longitude: 10.7351,
    installed_on: "2019-09-01",
    replacement_cost: "42000.00",
    specs: { watt: 85, led: true, pole_height_m: 8 },
  });
  const aWater = put("Asset", {
    asset_code: "VAN-9001",
    district_id: anlegg.id,
    kind: "water_main",
    condition: "critical",
    label: "Hovedledning Nordkammer B",
    latitude: 59.9412,
    longitude: 10.781,
    installed_on: "1998-03-20",
    replacement_cost: "18500000.00",
    specs: { diameter_mm: 600, material: "ductile_iron" },
  });

  // Arbeidsordrer
  const wo1 = put("WorkOrder", {
    order_number: "WO-000001",
    district_id: sentrum.id,
    asset_id: aRoad.id,
    category_id: catHole,
    equipment_id: eqAsphalt,
    hazard_id: hazTraffic,
    reporter_id: citizen.id,
    assignee_id: tech.id,
    title: "Stort hull i asfalten ved busslomme",
    description: "Ca 40 cm dypt hull som skaper farlige situasjoner for syklister og busser.",
    status: "in_progress",
    priority: "high",
    is_public: true,
    public_from: "2026-01-01T00:00:00.000Z",
    due_on: "2027-01-10",
    estimated_cost: "18500.00",
    actual_cost: "2925.00",
    internal_notes: "Krever sperring av høyre felt mellom kl 09 og 14.",
    triage_metadata: { model: "field-triage-v2", confidence: 0.96, suggested_team: "Asfalt lag A" },
  });
  const wo2 = put("WorkOrder", {
    order_number: "WO-000002",
    district_id: havn.id,
    asset_id: aLamp.id,
    category_id: catLight,
    equipment_id: eqLift,
    hazard_id: hazVoltage,
    reporter_id: citizen.id,
    title: "Gatelys blinker og slukker ved kveld",
    description: "Stolpe 14 mot sjøsiden mangler stabil drift etter kl 18.",
    status: "reported",
    priority: "medium",
    is_public: true,
    public_from: "2026-01-01T00:00:00.000Z",
    due_on: "2027-01-22",
    estimated_cost: "4800.00",
  });
  const wo3 = put("WorkOrder", {
    order_number: "WO-000003",
    district_id: anlegg.id,
    asset_id: aWater.id,
    category_id: catWater,
    equipment_id: eqExcavator,
    hazard_id: hazFlood,
    reporter_id: admin.id,
    title: "Trykkfall på hovedventil i sikkerhetssone",
    description: "Sensor melder 18% trykkfall i Nordkammer B. Kun klarert personell.",
    status: "reported",
    priority: "urgent",
    is_public: false,
    estimated_cost: "94000.00",
    internal_notes: "Skjermet sak — ikke synlig i publikumsportal eller for eksterne driftsledere.",
  });
  const wo4 = put("WorkOrder", {
    order_number: "WO-000004",
    district_id: sentrum.id,
    category_id: catTree,
    title: "Fjerning av vindfall i Slottsparken",
    description: "Nedblåst bjørk over gangsti, ryddet og flishugget.",
    status: "completed",
    priority: "low",
    is_public: true,
    public_from: "2026-01-01T00:00:00.000Z",
    resolution_summary: "Treet ble kappet opp og fjernet innen tre timer. Gangsti er åpen.",
    estimated_cost: "6200.00",
    actual_cost: "5400.00",
  });

  // Bilder (et vanlig + et sensitivt)
  put("InspectionPhoto", {
    work_order_id: wo1.id,
    caption: "Oversiktsbilde av asfaltskade",
    is_sensitive: false,
    image: file(SAMPLE_PNG, "asfalt.png", "image/png"),
  });
  put("InspectionPhoto", {
    work_order_id: wo3.id,
    caption: "Ventilkammer skjemapunkt (sensitiv)",
    is_sensitive: true,
    image: file(SAMPLE_PNG, "ventil-nord.png", "image/png"),
  });

  // Kommentarer (offentlig og intern)
  put("WorkOrderComment", {
    work_order_id: wo1.id,
    author_id: citizen.id,
    body: "Har sett biler slå nedi her tre ganger i dag.",
    is_internal: false,
  });
  put("WorkOrderComment", {
    work_order_id: wo1.id,
    author_id: dispatcher.id,
    body: "INTERNT: Avventer varselskilt fra lageret før utrykning.",
    is_internal: true,
  });

  // Timeregistrering og faktura
  put("TimeEntry", {
    work_order_id: wo1.id,
    worker_id: tech.id,
    work_date: "2026-12-29",
    hours: "3.00",
    overtime_factor: "1.5000",
    billable_amount: "2925.00",
    note: "Midlertidig sikring og merking av felt.",
  });
  put("Invoice", {
    invoice_number: "INV-000101",
    work_order_id: wo4.id,
    status: "submitted",
    amount: "5400.00",
    tax_amount: "1350.00",
    currency: "NOK",
    receipt_pdf: file(SAMPLE_PDF, "kvittering-101.pdf", "application/pdf"),
  });

  // Skap en demoreferanse for å unngå ubrukte variabler
  void wo2;

  return buildActors(admin.id, tech.id, dispatcher.id, finance.id, citizen.id);
}

function buildActors(
  adminId: string,
  techId: string,
  dispatcherId: string,
  financeId: string,
  citizenId: string,
): DemoActor[] {
  return [
    {
      key: "anon",
      label: "Anonym innbygger",
      description: "public_portal · ingen innlogging",
      client: "public_portal",
      id: null,
      role: null,
    },
    {
      key: "citizen",
      label: "Line Innbygger",
      description: "web · citizen (ser kun egne & offentlige)",
      client: "web",
      id: citizenId,
      role: "citizen",
    },
    {
      key: "tech",
      label: "Ola Tekniker",
      description: "mobile · technician (Sentrum Vest)",
      client: "mobile",
      id: techId,
      role: "technician",
    },
    {
      key: "dispatcher",
      label: "Sara Driftsleder",
      description: "web · dispatcher (Sentrum + Havn)",
      client: "web",
      id: dispatcherId,
      role: "dispatcher",
    },
    {
      key: "finance",
      label: "Per Økonomi",
      description: "web · finance (ser budsjett & fakturabeløp)",
      client: "web",
      id: financeId,
      role: "finance",
    },
    {
      key: "agent",
      label: "AI Triage Agent",
      description: "triage_agent · agent (begrenset klient)",
      client: "triage_agent",
      id: adminId,
      role: "dispatcher",
    },
    {
      key: "admin",
      label: "Kari Adminsen",
      description: "admin · admin (full tilgang)",
      client: "admin",
      id: adminId,
      role: "admin",
    },
  ];
}
