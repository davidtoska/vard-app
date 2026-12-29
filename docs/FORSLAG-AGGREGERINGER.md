# Forslag: Deklarative aggregeringer i views (`group_by` og `aggregates`)

- **Dato:** 29. desember 2026
- **Status:** Forslag (ikke implementert)
- **Endrer `srv.json`-formatet?** **Ja** — legger til valgfrie, bakoverkompatible felter (`group_by` og `aggregates`, samt eventuelt `include_total`) på `views`. Alle eksisterende `srv/1`-spesifikasjoner forblir gyldige. Foreslås enten som et avgrenset tillegg før endelig `v1.0.0`-lås eller i `srv/1.1`.

---

## Bakgrunn og mål

`srv/1`-views dekker i dag liste- og detaljoppslag med Guarded CTE, `include` og keyset-paginering. For dashboards, oppsummeringskort og tabeller med totaltall mangler deklarative aggregeringer (`count`, `sum`, `avg`, `min`, `max` og `group_by`).

Målet er å støtte enkle, sikre aggregerings-views direkte i Guarded CTE-motoren — uten å åpne for vilkårlige ad-hoc-spørringer eller lekke feltbeskyttede data.

### Bevisst avgrensning
- **Med i forslaget:**
  - Deklarative aggregerings-views med `group_by` og `aggregates` (`count`, `sum`, `avg`, `min`, `max`), vanlig `access`, `clients`, `where`, `params` og `sort_by`.
  - Valgfri `total_count` (opt-in) på vanlige views.
- **Utenfor omfang:** `HAVING`, vindusfunksjoner og komplekse BI-joins.

---

## Skisse til DSL (`@srv/spec`) og `srv.json`

### Authoring-DSL (`@srv/spec`)
```ts
const taskSummary = view("taskSummary", {
  from: Task,
  access: allow.authenticated(),
  clients: ["web", "admin"],
  params: {
    project_id: f.uuid().optional(),
  },
  group_by: ["status"],
  aggregates: {
    task_count: agg.count(),
    total_cost_cents: agg.sum("internal_cost_cents"),
    avg_cost_cents: agg.avg("internal_cost_cents"),
  },
  sort_by: ["status", "task_count"],
});
```

### Kanonisk `srv.json`
```json
{
  "from": "Task",
  "access": { "...": "..." },
  "clients": ["web", "admin"],
  "params": { "project_id": { "type": "uuid", "optional": true } },
  "group_by": ["status"],
  "aggregates": {
    "task_count": { "fn": "count" },
    "total_cost_cents": { "fn": "sum", "field": "internal_cost_cents" },
    "avg_cost_cents": { "fn": "avg", "field": "internal_cost_cents" }
  },
  "sort_by": ["status", "task_count"]
}
```

- Et aggregerings-view er gjensidig utelukkende med `fields` og `include` (rent skille mellom rad-views og aggregerings-views).
- Uten `group_by` returnerer viewet én oppsummeringsrad for alle synlige rader.

---

## SQL-kompilering og sikkerhetsmodell (Guarded CTE)

Aggregeringer kompileres som ett ekstra steg oppå dagens Guarded CTE, slik at radpolicy alltid evalueres først:

```sql
WITH visible AS (
  SELECT
    "status",
    CASE WHEN <field_vis(internal_cost_cents)> THEN "internal_cost_cents" ELSE NULL END AS "internal_cost_cents",
    CASE WHEN <field_vis(internal_cost_cents)> THEN 1 ELSE 0 END AS "__vis_internal_cost_cents"
  FROM "task"
  WHERE <row_policy> AND <view.where> AND <params>
)
SELECT
  "status",
  COUNT(*) AS "task_count",
  SUM("internal_cost_cents") AS "total_cost_cents",
  AVG("internal_cost_cents") AS "avg_cost_cents",
  MAX("__vis_internal_cost_cents") AS "__vis_any_internal_cost_cents"
FROM visible
GROUP BY "status"
ORDER BY "status" ASC
```

### Sikkerhetsgarantier mot sidekanaler
1. **Radpolicy først:** `COUNT(*)` og alle aggregater ser kun rader som har bestått entitetens radpolicy (`visible`-CTE-en).
2. **Ingen lekkasje av feltbeskyttede kolonner i `sum`/`avg`/`min`/`max`/`count(field)`:**
   - Feltet maskeres til `NULL` i `visible`-CTE-en når feltpolicyen er usann, så skjulte verdier aldri inngår i beregningen.
   - Hvis `__vis_any_<field> = 0` (aktøren har ikke innsyn i feltet på noen av radene i gruppen), utelates aggregatnøkkelen fra JSON-objektet — samme *omission vs `null`*-prinsipp som i vanlige views.
3. **Ingen lekkasje via `group_by`:**
   - `validateSpec()` avviser felt med betinget feltpolicy i `group_by` (så man ikke kan gruppere på og dermed utlede verdien av et skjult felt).
4. **Automatisk invalidering:** `derived.invalidation_map` fungerer uendret, siden den allerede avledes fra `view.from` og eventuelle `exists`-entiteter i radpolicyen.

---

## Valideringsregler (`validateSpec` og `diffSpecs`)

- `aggregates` må ha minst ett aggregat når `group_by` er satt (eller viewet mangler `fields`).
- `sum` og `avg` tillates bare på numeriske felttyper (`int`, `bigint`, `decimal`/`float`).
- `min` og `max` tillates bare på ordnbare felttyper (tall, `timestamp`, `date`, `string`).
- `count` tillater valgfritt `field`; uten `field` teller den rader (`COUNT(*)`).
- `group_by`-felter må finnes på `view.from` og kan ikke ha en feltpolicy som skjuler dem.
- `sort_by` kan bare referere til felter i `group_by` eller nøkler i `aggregates`.
- `diffSpecs`: nytt aggregat over et felt behandles sikkerhetsmessig på linje med et nytt view-felt (krever security review hvis feltet tidligere ikke var eksponert i viewet).

---

## Berørte pakker og verifisering

1. **`packages/srv-format`:** Utvid `srv-1.schema.json`, `types.ts`, `validate.ts` og `diff.ts`.
2. **`packages/srv-spec`:** Legg til `agg.count()`, `agg.sum()`, `agg.avg()`, `agg.min()`, `agg.max()` og desugaring i `desugar.ts`.
3. **`packages/srv-sql`:** Utvid Guarded CTE-kompilatoren for både SQLite og PostgreSQL 18 (pass på returtyper: `COUNT`/`SUM` returnerer streng for `bigint` i `pg`, må konverteres konsistent).
4. **`packages/srv-codegen`:** Generer eksakte responstyper (`emit-types.ts`), klientkall (`emit-clients.ts`), OpenAPI- og MCP-skjema.
5. **`packages/srv-cli` (`srv test-auth`) og tester:** Legg til negative tester både på SQLite og PostgreSQL som beviser at skjulte felt aldri lekker via `sum`, `avg`, `min`, `max` eller `group_by`.
