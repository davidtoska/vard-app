# Tilbakemelding på vard-format og vard-spec v0.1.1

Denne rapporten oppsummerer erfaringene fra å bygge om `vard-gen` til **Hono 5 + SQLite + React 19 (Vite)** på toppen av de publiserte GitHub-pakkene `vard-format#v0.1.1` og `vard-spec#v0.1.1`, og å implementere den store eksempelappen [`examples/fieldops`](../examples/fieldops/service.vard.ts) (6 klienter, 5 roller, 5 enums, 3 valgsett, 9 entiteter, 6 events, 2 ports, 10 views, 15 commands, filopplasting/-nedlasting, flerhopps-ABAC, desimalregning, invarianter og idempotens).

Ingenting er endret i eller pushet til `vard-format` eller `vard-spec`.

## Hva som fungerte veldig bra

- **133/133 HTTP-samsvarstester passerer over Hono 5 + SQLite.** Overgangen fra `node:http` til Hono (`@hono/node-server`) krevde bare å eksponere `bodyLimit(method, path)` i `runtime/app.ts` slik at Hono kan begrense body-strømmen per rute før den sendes videre.
- **Sikkerhetsmodellen fanget faktiske feil under testskriving.** I `examples/fieldops/test/app.test.ts` stoppet `WorkOrder.visibility.row` både `triage_agent` og `technician` fra å røre ordrer i områder de ikke hadde eksplisitt tilgang til (`404 NotFound`), helt uten at handlerne trengte sikkerhetslogikk.
- **Invalideringslisten (`invalidates`) i kommandoresponser** passet perfekt inn i `VardProvider` / `useVardView` / `useVardCommand` i `gen/react.tsx`: en fullstendig React-klient får automatisk oppdatering av alle påvirkede views uten ekstra konfigurasjon.
- **Eksplisitte `writes` (`create`, `update`, `delete`) og feltpolicyer** gjorde det mulig å skille tydelig mellom roller (`dispatcher` vs `finance` vs `citizen` vs `triage_agent`), inkludert å skjule beløp på fakturaer og årsbudsjett på driftsområder, og samtidig la `dispatcher` eskalere skjulte ordrer via `allow_hidden: true`.
- **Flerhopps-`exists`, `request.now`-tidsstyring, `decimal`, I-Regexp (`pattern`), `choice_set`, `file` (upload/download + `cascade`/`restrict`) og `extensions`** virket alle sømløst på første forsøk mot `vard-format#v0.1.1`.
- **TypeScript 7.1.2 (`strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, `verbatimModuleSyntax`)** kompilerte både generert backend-kode, React-hooks og hele `fieldops`-appen uten konflikter.

## Konkrete funn og friksjon før 1.0.0

### 1. Falsk positiv `NULLABLE_IN_FORBID` når et input-felt har `default`
- **Hvor:** `node_modules/vard-format/src/rules.js:374`
- **Hva som skjedde:** I `workOrder.addComment` gjenbrukte vi `WorkOrderComment.fields.is_internal.optional()` (som har `default: false`). Selv om steg 3 i kjøringsmodellen fyller inn `default: false` før steg 6 (`access`), ga `vard-format` to advarsler:
  > `NULLABLE_IN_FORBID /commands/workOrder.addComment/access/forbid/0/args/1/left: "input.is_internal" can be null.`
- **Rotårsak:** Regelen sjekker `field?.nullable || field?.optional`, uten å utelukke `field?.default !== undefined` (når feltet ikke er `nullable`).
- **Midlertidig løsning i `fieldops`:** Vi fjernet `.optional()` fra `is_internal` i kommandoinput (siden `default: false` allerede tillater å utelate nøkkelen).
- **Anbefaling før 1.0.0:** Endre sjekken i `vard-format/src/rules.js` til å ta hensyn til `default` når `nullable` er falsk.

### 2. `docs/` mangler i `files` på npm/GitHub-pakkene
- **Hvor:** `node_modules/vard-format/package.json` (`"files": ["src", "schema", "spec", "conformance", "CHANGELOG.md"]`) og `node_modules/vard-spec/package.json` (`"files": ["dist"]`).
- **Konsekvens:** Lenkene i README-ene i begge pakkene til `docs/introduction.md`, `docs/implementing.md`, `docs/guide.md`, `docs/diff.md` osv. finnes ikke lokalt når pakkene er installert fra GitHub.
- **Anbefaling:** Inkluder `docs` i `"files"` (ev. behold bare `README.md` + `spec/` som autoritative og merk eksterne lenker tydelig).

### 3. `vard-spec` mangler stram typing på `RelatedRow` og `include`
- **Hvor:** `node_modules/vard-spec/dist/conditions.d.ts:32` (`export type RelatedRow = Record<string, any>`) og `node_modules/vard-spec/dist/builders.d.ts:61–70` (`IncludeInput.fields: string[]`).
- **Konsekvens:** Feilstavede felt i `e.exists(..., (m) => e.eq(m.typo, ...))` eller `include: { ... }` fanges først ved `vard build`, ikke i editoren mens man skriver `service.vard.ts`.
- **Merk:** `vard build` fanget alt deterministisk under bygging, men bedre TypeScript-typer ville forbedret utvikleropplevelsen kraftig i større apper som `fieldops`.

### 4. `/options/{set}/create` og `/options/{set}/update` returnerer ikke `invalidates`
- **Hvor:** `vard-format/spec/4-http.md` (seksjon `Options`).
- **Konsekvens:** I en React-app som viser `workOrder.board` med `include: { category: ... }`, vil endring av en opsjons `label` eller `color` ikke returnere hvilke views som bør hentes på nytt. I `gen/react.tsx` la vi til en egen `invalidateOptions(set)`-mekanisme for selve valgsett-listene, men views som inkluderer opsjonen må enten vite hvilke views som refererer til valgsettet (fra `serviceMeta`) eller refetche manuelt.
- **Anbefaling:** Vurder om `/options/{set}/create` og `/options/{set}/update` bør inkludere `invalidates: [...]` på samme måte som kommandoer (kan også legges til i `1.1.0` uten brudd).

### 5. `GET /files/{Entity}/{id}/{field}` i nettlesere med header-basert auth
- **Hvor:** `vard-format/spec/4-http.md` (seksjon `Files`).
- **Konsekvens:** Standard `<img>`- og `<a href>`-elementer i nettleseren kan ikke sende custom `Authorization` / `Bearer` / `Vard-Dev-Actor`-headere. I `fieldops` løste vi dette med komponenten `AuthenticatedImage` som henter filen via `client.files.download(...)` og lager en `URL.createObjectURL(blob)`.
- **Anbefaling:** Dokumenter dette eksplisitt i implementeringsguiden (og vurder kortvarige signerte nedlastings-URL-er/redirects eller cookie-sesjoner for `<img>`-bruk i `1.x`).

### 6. Ergonomisk merknad om `ctx.fail` i genererte TypeScript-typer
- I `gen/types.ts` er `ctx.fail` en metode på et interface (`fail(code, detail?): never`), ikke en frittstående funksjon eller `throw`. TypeScript 7 krever da `return ctx.fail(...)` (eller `throw`) for å snevre inn typen etter `if (!worker) ...`. Det fungerer fint, og vi bør vurdere å oppdatere `draft`/dokumentasjon til å anbefale `return ctx.fail(...)`.

## Innspill til de 4 åpne spørsmålene i `vard-format/CHANGELOG.md`

Basert på erfaringene i `fieldops`:

1. **Grenser på lagrede data (`ConstraintViolation`):** *Behold som i 0.1.1.* I `fieldops` ga invariantene (`completed_has_summary`, `assigned_has_assignee`, `cancelled_not_public`, `approved_has_approver`) og desimalgrensene stor trygghet når flere handlere skrev til `WorkOrder` og `Invoice`. Migreringsproblemstillingen bør løses i migreringsverktøy, ikke ved å svekke runtime-garantien.
2. **Opplastingsadresse (`/files/{command}/{input}`):** *Behold den faste adressen i standarden.* Den gjorde det mulig å lage én generisk `client.files.upload(...)` og `useVardUpload(command, input)` som virker likt for alle genererte apper.
3. **`create` lister felt eksplisitt:** *Behold absolutt.* I `fieldops` var det svært verdifullt å kunne skille mellom `order_number` (satt av handler, ikke i input) og `actual_cost` (kun oppdatert av `timeEntry.log`, aldri av `workOrder.report`).
4. **`actor_claims` (f.eks. aktiv organisasjon):** *Kan vente til 1.1*, men merk hvor mye enklere multi-tenant-/område-regler ville blitt. I `fieldops` løste vi dette med `DistrictMember` + `e.exists("row.district.members", ...)`, som fungerer i `0.1.1`, men krever en ekstra join per spørring. For ekte SaaS-multi-tenancy blir `actor_claims` et naturlig første tillegg etter 1.0.0.
