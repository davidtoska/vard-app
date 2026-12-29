# Ideer og veikart rundt `srv/1`

- **Dato:** 29. desember 2026
- **Status:** Idébank og veikart (ikke implementert)
- **Hovedinnsikt:** Selve `srv/1`-formatet (`srv-1.schema.json` / `dist/srv.json`) er stabilt og modent. Nesten all ny verdi fremover — live-invalidering, frontend-hooks, gjenbrukbare feature-pakker, visuell spec-editor og flere mål-språk — kan bygges **rundt** formatet uten å endre det.

---

## Relaterte forslag i `docs/`

- [FORSLAG-VIEW-ENDEPUNKTER.md](FORSLAG-VIEW-ENDEPUNKTER.md) — Live-invalidering over SSE (`GET /v1/invalidations`) koblet på `derived.invalidation_map`, og batch-endepunkt (`POST /v1/views/_batch`).
- [FORSLAG-FRONTEND-SDK.md](FORSLAG-FRONTEND-SDK.md) — Reaktive data-hooks (React + TanStack Query), `SrvProvider` med automatisk invalidering, skjemavalidering fra `command.input`, `choice_sets`-hooks og `GET /v1/me` capabilities.
- [FORSLAG-AGGREGERINGER.md](FORSLAG-AGGREGERINGER.md) — Deklarative aggregerings-views (`group_by` + `count`/`sum`/`avg`/`min`/`max`) i Guarded CTE med vern mot feltsynlighets-sidekanaler.

---

## 1. Gjenbrukbare feature-pakker (`composeService` + `@srv/feature-auth`)

### Idé
Lag et enkelt mønster for å pakke sammen komplette, gjenbrukbare backend-features (datamodell + views + kommandoer + events + ferdige handlere) som kan flettes rett inn i enhver `srv/1`-app:

- **Spec-siden (`spec/service.spec.ts`):** En feature er en TypeScript-funksjon som tar inn konfigurasjon (f.eks. mål-entitet, klienter, `readAccess`/`writeAccess`, valgfri `prefix`) og returnerer `{ entities, views, commands, events, choice_sets }`. En liten hjelpefunksjon (`composeService`) kan flette inn flere features rent og melde fra tidlig ved navnekollisjoner.
- **Handler-siden (`src/server.ts`):** Featuren eksporterer ferdige handlere skrevet mot minimale, strukturelle repo-kontrakter, slik at `...feature.handlers` kan spres rett inn i `createServer({ handlers: { ... } })` — med full `tsc`-sjekk mot appens genererte `CommandHandlers`, og med mulighet til å overstyre enkelthandlere.

### Første referanse-feature: `@srv/feature-auth`
Auth er både det første som trengs før produksjon (`src/auth.ts`) og det sterkeste eksempelet på mønsteret:
- **Entiteter:** `Session` (`user_id`, `token_hash`, `expires_at`, `revoked_at`, `client_id`), `ApiKey` (`user_id`, `key_prefix`, `key_hash`, `client_id`, `revoked_at`) og utvidelse av `User` (`password_hash` / `external_sub`, alltid skjult i feltsynlighet).
- **Views & kommandoer:** `mySessions`, `myApiKeys`, `login` (`allow.public()`), `logout`, `revokeSession`, `createApiKey` (returnerer rå nøkkel én gang, lagrer kun hash), `revokeApiKey`.
- **Authenticator:** Eksporterer `auth.createAuthenticator(db)` direkte til `createServer({ authenticate })`.
- **Sikkerhetsgevinst:** `srv test-auth` verifiserer automatisk at hemmeligheter (`password_hash`, `token_hash`, `key_hash`) aldri lekkes i noe view, og `srv diff` fanger hvis sensitiv funksjonalitet eksponeres til feil klientprofil.

### Designregler for feature-pakker
1. Aldri hardkod tilgangspolicyer — la appen sende inn tenant-/tilgangsregler.
2. Støtt `prefix` / navnerom når samme feature kan brukes på flere entiteter i samme app (f.eks. kommentarer på både `Task` og `Invoice`).
3. Test hver feature isolert med `createTestHarness` mot en minimal referanse-spec.

---

## 2. `srv studio` og fase-låst AI-arbeidsflyt

### Lokal HTML/TS-editor (`srv studio`)
Siden `@srv/format` (`validateSpec` og `diffSpecs`) er avhengighetsfri TypeScript som kjører rett i nettleseren (~2 ms selv på 52 entiteter), kan `srv studio` tilby et lokalt web-UI for å designe og godkjenne spec-er:

- **Design for hånd i faner:**
  1. Klienter & roller (med tydelig varsel ved `agent` / `anonymous`).
  2. `choice_sets` & entiteter (dropdowns for `ref` og `choice`, direkte markering av feltsynlighet).
  3. Views (avkryssing av felter og `include`-relasjoner, sortering/filtre og tilgangsregler).
  4. Kommandoer (`target`, `reads`/`writes`, `input`/`output`, `emits` + live visning av `invalidation_map`).
  5. Enkel modus for 90 % av policyene + avansert uttrykksboks for komplekse `where`/`exists`/`forbid`-regler.
- **Visuell sikkerhets-review:** Live `validateSpec()`, sikkerhetsdiff (`diffSpecs` mot `git HEAD`) og visuelt rutenett for tilgangsmatrisen (`srv test-auth`).
- **Toveis tekstfil:** Kan importere eksisterende `dist/srv.json` og eksportere både kanonisk `dist/srv.json` og lesbar `spec/service.spec.ts`.

### Fase-låst AI-arbeidsflyt (2-runders mønster)
For AI-agenter fungerer **grovkornet fase-låsing** best (raskere enn ett felt av gangen, mye tryggere enn alt i ett jafs):

1. **Runde 1 (Spec & sikkerhet):** AI leser `AGENTS.md` + `docs/AUTHORING-GUIDE.md`, skriver kun `spec/service.spec.ts`, kjører `srv build`, `srv check --json` og `srv test-auth`, og **stopper** for menneskelig godkjenning av tilgangsmatrisen (gjerne vist i `srv studio` eller som tabell).
2. **Runde 2 (Generering, handlere & tester):** Etter godkjenning kjører AI `srv gen`, implementerer handlerne i `src/handlers/`, skriver E2E-tester med `createTestHarness` — inkludert *negative* tester for feil rolle, cross-tenant/BOLA, skjulte felter og `agent`-klient — og verifiserer med `pnpm check`.

Valgfri utvidelse senere: en lokal `srv` MCP-server som lar AI sende inn én fase om gangen rett inn i `srv studio` for godkjenning før neste steg.

---

## 3. Veikart: Skille standard (`v1.0.0`) fra kodegenerering

Når formatet er publisert på npm og stabilt, gir det høyere fart å la standarden være «kjedelig og låst» mens generatorene itererer raskt separat.

### Før `v1.0.0`-tag og oppsplitting
Se også [forslaget til publisering av versjon 1](#8-forslag-publisering-av-versjon-1), som dekker navn, pakking og versjonsregler.

1. **Fiks lokal Windows-test:** `symlinkSync(..., ..., "junction")` i `packages/srv-cli/test/cli.test.ts` slik at `pnpm check` er 100 % grønn på både Linux og Windows.
2. **Bygg én ekte applikasjon ende-til-ende** (med ekte frontend og autentisering) som siste realitetssjekk av spec og runtime.
3. **Lag en liten conformance-testpakke:** Gylne `srv.json`-fixtures med forventede validerings-, diff- og kjøretidsresultater som enhver `srv/1`-generator (uavhengig av språk) kan testes mot.

### Oppdeling i repoer
Besluttet i [del 12](#12-besluttet-oppdeling-i-repoer): formatet får sitt eget repo, og spec-pakken ligger utenfor.

- **Format-repo (stabilt, sjelden endret):** Spesifikasjonen, JSON-skjemaet, validatoren og conformance-testene — publisert og låst som `v1.0.0`.
- **Spec-repo:** `@srv/spec`, med egne versjoner.
- **Generator- og økosystem-repoer (rask iterasjon på toppen av `@srv/format@1.x`):**
  - TypeScript-referanse (`@srv/codegen`, `@srv/sql`, `@srv/cli`)
  - Frontend-generatorer (f.eks. React + TanStack Query-hooks)
  - Gjenbrukbare feature-pakker (startende med `@srv/feature-auth`)
  - `srv studio` (lokal web-editor + interaktiv lekeplass i `docs/index.html`)
  - Eventuelle nye mål-språk (Go som mest aktuelle nr. 2 for én statisk produksjonsbinær)

---

## 4. Produksjonsklare `ports` og integrasjonsnøkler

I dag fungerer `ports` godt som en typet, capability-sandboxed mock-/DI-grense (enkelt å bytte mellom dummy-, test- og produksjonsports på ett sted i `src/server.ts`), men trenger noen få tillegg for å bli skikkelig produksjonsklare for e-post, SMS, betaling og AI-tjenester:

### Forbedringer i generatoren (uten å endre `srv/1`-formatet)
- **Send med kall-kontekst til port-metoder:** Valgfritt andre argument `meta: { idempotencyKey?: string; signal: AbortSignal; actor: Actor; client: string }` slik at porter faktisk kan håndheve idempotens mot eksterne API-er, respektere timeouts og slå opp per-tenant konfigurasjon.
- **Oppstarts- og kjøretidssjekker:** Valider ved `createServer(...)` at alle deklarerte porter faktisk er sendt inn, og emit `portDef.description` / `mdef.description` som JSDoc i `gen/handlers.ts`.
- **Transaksjonsregel:** Bruk synkrone `ctx.ports` kun for raske oppslag med kort timeout (siden `ctx.ports` kjører inne i DB-transaksjonen). Asynkrone sideeffekter som e-post og SMS bør gå via `ctx.emit` → `_srv_outbox` → `relayOutbox`.

### Konfigurasjon og nøkkel-grensesnitt (utvikling + produksjon)
- **Valgfri `config`-deklarasjon på `PortDef` (før `v1.0.0`-frys):** `config?: Record<string, { secret?: boolean; required?: boolean; description?: string }>` slik at `srv studio` og oppstartsjekker automatisk vet hvilke API-nøkler appen trenger.
- **Lokal utvikling (`srv studio`):** Panel for integrasjonsnøkler (e-post, SMS, AI) som viser status (*Mangler / Klar*), har en «Test tilkobling»-knapp, og lagrer lokalt til `.env` (aldri i git eller `srv.json`).
- **Produksjon (hodeløs `@srv/feature-integrations`):** Kryptert lagring i DB (AES-256-GCM med master-nøkkel fra `SRV_SECRETS_KEY`), *write-only* feltsynlighet verifisert av `srv test-auth` (UI ser bare `configured`, `key_hint` og `testIntegration`), koblet direkte mot `ctx.ports`.

---

## 5. Posisjonering og lanseringsplan (veien til adopsjon)

### Posisjonering
Ikke selg prosjektet som «enda en backend-DSL», men som **sikkerhets- og kontraktslaget for AI-bygde backends**:
- Én liten, menneskelesbar spec som kompileres deterministisk til sikker SQL (Guarded CTE), 10-stegs kommandopipeline, klient-SDK-er og MCP.
- Automatiske sikkerhetsnett (`test-auth` og `diff --fail-on-security-review`) som fanger AI-feil og utilsiktede tilgangsutvidelser før produksjon.

### 4 konkrete steg for å få fart på adopsjonen
1. **5-minutters aha-opplevelse via npm (`v1.0.0`):** Publiser standardpakkene slik at nye brukere kan starte en fungerende app med én `npx`-kommando og se rad-/feltsikkerhet og tilgangsmatrise live på under 2 minutter.
2. **Én 2-minutters sikkerhetsdemo (video + interaktiv side):** Vis en AI som bygger en multi-tenant app — og hvordan `diff` og `test-auth` på 2 sekunder stopper AI-en når den forsøker å lekke et skjult felt eller åpne en kommando for en AI-agent.
3. **Lukk de to største produksjonsspørsmålene:** Lever `@srv/feature-auth` (ferdig innlogging/sesjoner/API-nøkler) og `srv migrate gen` (SQL-migreringer utledet fra `srv diff`).
4. **Én ekte, synlig referanseapp:** Bygg og kjør én ekte app på standarden, med åpen spec som bevis på at alt holder i praksis.

---

## 6. Filopplasting (`f.file(...)` og `StoragePort`)

### Anbefalt mønster: `f.file(...)` etter samme modell som `f.choice(...)`
I stedet for rå BLOB-er i databasen eller tunge multipart-streams gjennom JSON-routeren kan filopplasting støttes rent via presigned URLs og en systemtabell `_srv_files`:

- **Authoring-DSL (`@srv/spec`):** `attachment_id: f.file({ accept: ["application/pdf", "image/png"], max_bytes: 10_000_000 }).optional()` (avgrenset formatutvidelse før `v1.0.0`-frys; kan alternativt lages uten formatendring som vanlig entitet + `@srv/feature-files`).
- **Systemtabell `_srv_files`:** Lagrer metadata (`id`, `storage_key`, `filename`, `content_type`, `size_bytes`, `status: "pending" | "ready"`, `created_by_id`, `created_at`).
- **Standard-pakke (`@srv/storage` / `StoragePort`):** Én felles standardkontrakt (`createUploadUrl`, `createDownloadUrl`, `headObject`, `deleteObject`) med ferdige, utbyttbare adaptere:
  - **Harddisk** (`createLocalDiskStorage`) for lokal utvikling og enkel self-hosting (f.eks. sammen med SQLite).
  - **Skytjenester:** S3-kompatibel adapter (AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces) samt adaptere for GCS / Azure Blob.
  - **In-memory** (`createMemoryStorage`) for raske E2E-tester uten mocks i `createTestHarness`.
  - Byttes på én linje i `src/server.ts` uten å røre spec eller handlere.
- **Sikkerhet:** Opplasting validerer rolle/tenant, MIME-type (`accept`) og maks størrelse (`max_bytes`). Nedlasting går via rad- og feltpolicyen på entiteten som eier filen, verifisert av `srv test-auth`.
- **Opprydding:** Forlatte `pending`-filer og slettede filer ryddes opp via `purgeSystemTables` / `_srv_outbox`.

---

## 7. Vurderte formatutvidelser før `v1.0.0`-frys (og multi-tenant / Vipps)

Nesten alle ideer rundt økosystemet — inkludert multi-tenant med avdelinger (`@srv/feature-orgs`), Vipps/OIDC-innlogging (`@srv/feature-auth-vipps`), `@srv/storage`, `@srv/migrate`, `@srv/feature-audit`, `@srv/feature-webhooks`, `@srv/feature-approvals`, SSE-invalidering, batching, React-hooks og `srv studio` — kan bygges **uten endringer i `srv/1`-formatet**.

Kun **4 avgrensede formatutvidelser** bør vurderes før endelig `v1.0.0`-frys (rangert):

1. **`auth.actor_claims` (f.eks. `actor.tenant_id`) — høyest prioritet for multi-tenant:**
   - I dag støtter `ExprIR` kun `actor.id`, `actor.role` og `actor.kind`.
   - Med valgfrie typede `actor_claims` kan `src/auth.ts` sette aktiv `tenant_id` (fra sesjon/Vipps-innlogging), slik at radpolicyer kan bruke `row.org_id = actor.tenant_id` direkte — raskere enn `EXISTS` per rad, og ren isolasjon når en bruker er medlem av flere organisasjoner.
2. **`f.file(...)` på `FieldDef` (som `f.choice(...)`):**
   - Valgfri `file?: { accept?: string[]; max_bytes?: number }` slik at filer, MIME-validering og maks størrelse er førsteklasses i alle generatorer og i `srv studio`.
3. **Valgfri `config` på `PortDef`:**
   - `config?: Record<string, { secret?: boolean; required?: boolean; description?: string }>` slik at `srv studio` og oppstartsjekker automatisk kjenner hvilke API-nøkler (Vipps, Resend, S3, OpenAI) appen trenger.
4. **Deklarative aggregeringer (`group_by` + `aggregates`):**
   - Se [FORSLAG-AGGREGERINGER.md](FORSLAG-AGGREGERINGER.md). 100 % additivt — kan trygt vente til `srv/1.1` hvis `v1.0.0` skal holdes helt stram.

### Notater om multi-tenant, avdelinger og Vipps (0 formatendringer)
- **Avdelinger i samme tenant:** Modelleres med `Department` + `DepartmentMembership` og `exists(...)`-policyer (for dype underavdelingstrær brukes closure-tabell `DepartmentAncestor` eller `path`-prefiks, uten behov for rekursiv SQL).
- **Vipps-innlogging (`@srv/feature-auth-vipps`):** Bygges som en generell OIDC + PKCE-modul med Vipps-preset (`api.vipps.no` / `apitest.vipps.no`), koblet til stabil Vipps `sub` i `AuthIdentity` + `Session` med `HttpOnly`-cookie og lokal fake-innlogging for dev/test.

---

## 8. Forslag: publisering av versjon 1

- **Status:** Forslag (ikke vedtatt, ikke implementert)
- **Vurdert:** 29. desember 2026, mot commit `93540b7`

**Konklusjon:** Koden er nesten klar, men pakkingen, navnet og reglene for formatet er det ikke. Forslaget er å publisere `1.0.0-rc.1` først, bygge én ekte app på den og deretter gi ut `1.0.0`.

### Det som holder
- `pnpm check` er grønn, og de 209 testene passerer på Node 22, 24 og 26 (Linux).
- Med PostgreSQL 16 og en erstatning for `uuidv7()` passerer 238 tester. CI er satt opp med PostgreSQL 18 og er grønn på `main`.
- En ny app installert fra pakkefilene (`pnpm pack`) lot seg bygge og kjøre, men først etter at `package.json` var rettet for hånd.
- `openapi.json` for alle sju eksemplene er gyldig ifølge en uavhengig validator.

### Må løses før første publisering
1. **Navn:** Scopet `@srv` er opptatt på npm, uten synlige offentlige pakker. Pakkene kan ikke hete `@srv/...` med mindre vi eier det.
2. **`srv init` fra npm:** Kommandoen skriver `link:`-stier til mapper som ikke finnes i en npm-installasjon (`@srv/srv-format`). `npm install` feiler, og med pnpm finnes ikke `srv`-kommandoen. Bruk vanlige versjonsnumre når CLI-en ikke kjører fra dette repoet.
3. **Lisens:** Repoet er offentlig, men har ingen lisens. Uten den har andre i praksis ikke lov til å bruke koden.
4. **Pakkemetadata:** Alle fem pakkene er `private: true` og mangler README, `license` og `repository`. Alle unntatt `@srv/format` mangler `files` og tar med testfiler.
5. **Domenet `srv-dsl.dev`:** Står i `$id` i skjemaet og i `type` i alle feilsvar. Vi fikk ikke kontakt med domenet, så eierskapet må avklares eller adressen byttes.

### Må avgjøres før formatet låses
Hva formatet skal inneholde når det låses, står i [del 9](#9-forslag-opprydding-i-formatet-før-frysing).

- **Regel for utvidelser:** Validatoren avviser i dag både ukjente felt og `format: "srv/1.1"`. Forslag: `format` står uendret gjennom hele 1.x, nye versjoner legger bare til valgfrie felt, og eldre verktøy fortsetter å avvise felt de ikke kjenner. Av kandidatene i [del 7](#7-vurderte-formatutvidelser-før-v100-frys-og-multi-tenant--vipps) er filer besluttet for versjon 1 ([del 13](#13-besluttet-filer-og-flere-datatyper-i-versjon-1)). De tre andre kan vente til 1.1, med mindre den ekte appen viser at `actor_claims` trengs før.
- **Når låsingen skjer:** `SRV-1-SPEC.md` del 8 sier at første npm-publisering låser formatet. Endre det til `1.0.0`, ellers låser en rc det.
- **Vern av skjemaet:** Testen som låste skjemafilen er fjernet. Den bør tilbake ved `1.0.0`.

### Navnebytte til Vard (under vurdering)
Et bytte må skje før publisering. Navnet sitter også i formatet (`srv/1`), `_srv_*`-tabellene, `X-Srv-Invalidates` og CLI-en.

- **Ledig:** npm-pakken `vard`. npm kan avvise navn som ligner på andre, så det er ikke sikkert før vi publiserer.
- **Opptatt:** scopet `@vard` på npm, og `vard` på PyPI.
- **Forvekslingsfare:** `@andersmyrmel/vard` (vern mot prompt injection i LLM-apper) ligger nær vår posisjonering. `@vard-app/sdk` finnes også, og Vard er et kjent norsk verft. Sjekk varemerket først.
- **Anbefaling hvis vi velger Vard:** Én pakke med `vard/spec`, `vard/sql` og så videre. Da trengs ikke scopet, brukerne får én avhengighet, og `npx vard init` virker. Dette passer ikke med [oppdelingen i del 12](#12-besluttet-oppdeling-i-repoer), der format og spec er egne pakker. Med den trengs to navn, for eksempel `vard-format` og `vard-spec`, som begge er ledige på npm.

### Bør med i `1.0.0`, men stopper ikke en rc
- **Kjente hull i `srv test-auth`:** Den dekker ikke felt i inkluderte relasjoner, kommandoregler som bruker `input.*`, eller den genererte routeren. Tett hullene eller skriv dem tydelig ut, siden sikkerhet er salgsargumentet.
- **Sikkerhetsrettinger:** Routeren kopieres inn i hver app, så brukerne må generere på nytt for å få en retting. Beskriv det i `SECURITY.md` og en endringslogg.
- **CI:** Kjører bare Linux med Node 22. Legg til Windows og nyere Node-versjoner, og fiks Windows-testen fra del 3.
- **GitHub-beskrivelsen:** Sier fortsatt «Frozen».

Innlogging, migreringer, `srv studio`, React-hooks og ytelse på store tabeller kan vente til etter `1.0.0`.

### Rekkefølge
1. Velg navn, lisens og domene.
2. Bytt navn, og rett pakkingen og `init`.
3. Skriv versjonsreglene og publiser `1.0.0-rc.1` under npm-taggen `next`.
4. Bygg den ekte appen, med testdata først.
5. Lås skjemaet og gi ut `1.0.0`.

---

## 9. Forslag: opprydding i formatet før frysing

- **Status:** Forslag (ikke implementert). Synlighetsmodellen er besluttet, og det samme er [skrivevern per felt](#10-skrivevern-per-felt-og-felles-konformitetstester). Resten er ikke vedtatt.
- **Vurdert:** 29. desember 2026, mot branchen `claude/admiring-knuth-jclu02` (`73a0492`)

**Mål:** Et format som kan stå uendret lenge. Regelen er: er vi i tvil, tar vi det ut. Et valgfritt felt kan legges til senere, men ikke fjernes etter frysing. Rundt 20 av omtrent 140 felt i skjemaet kan ut, og `srv.json` blir da omtrent en femdel mindre. Tallene under er fra de sju eksemplene.

### Besluttet: ny synlighetsmodell i versjon 1
Bare `entity.visibility` bestemmer hvem som kan lese data. Views har ingen egne tilgangsregler, og felt er skjult til de åpnes. Modellen ligger i `claude/admiring-knuth-jclu02` og er ikke flettet.

- **Før fletting:** Et menneske må godkjenne nye tilgangsmatriser for `campus-lms`, `marketplace-hub` og `taskhub`. 13 kommandoceller blir strengere, 15 visningsceller går fra «nektet» til tom liste, og ingen celle viser flere rader eller felt.
- **Etter fletting:** `feat/srv-studio` må tilpasses. De to branchene bygger ikke sammen.

### Ta ut
| Hva | Hvorfor |
|---|---|
| **Gjentakelser:** `table`, `belongs_to`-relasjoner, indekser for fremmednøkler, `choice_sets.*.key`, `kind` på enum-typer, `references.field` og `loaded.<navn>` (samme som `target`) | Kan alltid utledes. Alle 354 `belongs_to`-relasjoner og 109 tabellnavn følger regelen. `on_delete` flyttes til feltet |
| **Systemfelt:** `id`, `created_at`, `updated_at`, `version` og merkene `primary`, `generated`, `system` og `optimistic_lock` | Helt like på alle 109 entiteter. Standarden sier at de alltid finnes. `created_by_id` kan velges bort og trenger ett flagg på entiteten |
| **Beregnede data:** `derived` | Verktøyene regner det ut, og da kan det ikke bli utdatert |
| **Driftsvalg:** `idempotency_ttl_seconds` og `cache_domain_errors` | Hører hjemme i serveren. Den første er aldri brukt, den andre i 6 av 74 kommandoer |
| **Historikk:** `renamed_from` og `deprecated` | Aldri brukt. Navnebytter hører hjemme i migreringer. `srv diff` må få en annen måte å godkjenne sletting av felt på |
| **Varianter for kommandomål:** `lock`, `on_not_found`, `not_found_error`, `conflict_error` og `optimistic_lock_param` | Én fast oppførsel, faste feilnavn og ett valg for versjonskontroll. Alle 27 bruker allerede `expected_version` |
| **Skrivehjelp:** `default_exposed` og `handler_notes` | Hører hjemme i `@srv/spec`. Valglister trenger da en egen klientliste. `handler_notes` er ny, så avgjør den særskilt |
| **Ubrukt:** `query_limits` på entiteter | Aldri brukt. Views har sin egen |

**Ulempe:** Den som leser `srv.json`, må kjenne standarden for å vite at for eksempel `id` og `version` finnes.

### Én måte å filtrere på
Views har i dag to måter: en kortform (`field`, `op`, `param`, `optional`) og fulle uttrykk. Forslaget er å beholde bare uttrykkene i formatet, og la kortformen leve i `@srv/spec`. Generatoren dropper et valgfritt filter når verdien mangler, slik at det ikke havner i SQL-en som «tomt eller lik verdien» og hindrer bruk av indeks. Det er en implementasjonsdetalj som ikke påvirker formatet, men indeksbruken bør kontrolleres.

### Behold
Tilgangsregler, åpne felt, klientlister, `reads` og `writes` (med ny form, se del 10), hendelser, porter og beskrivelser. Dette er selve kontrakten, og det et menneske faktisk ser gjennom.

### Det som gjør at formatet varer
1. **Ett felt for utvidelser:** Verktøy som `srv studio` kan legge egne data der. Innholdet kan aldri påvirke tilgang eller oppførsel.
2. **Fast regel for 1.x:** Bare nye valgfrie felt. Ukjente felt utenfor utvidelsesfeltet avvises alltid.
3. **Vent med resten:** Aggregeringer, `actor_claims` og `config` på porter kan komme i 1.1. Filer og flere datatyper er med fra starten, se [del 13](#13-besluttet-filer-og-flere-datatyper-i-versjon-1).
4. **Prøv før frysing:** Bygg én ekte app på rc-en, og frys først når den er ferdig uten at formatet måtte endres.

---

## 10. Skrivevern per felt og felles konformitetstester

- **Status:** Skrivevern per felt er besluttet for versjon 1. Konformitetstestene er en idé. Ingenting er implementert.
- **Må på plass før frysing:** Skrivevernet endrer formen på `writes` i formatet, og det kan ikke gjøres i 1.x.

### Problemet
Å se et felt skal ikke gi lov til å endre det. En ansatt kan se sin egen lønn, men bare HR skal kunne endre den.

I dag er det bare kommandoer som kan endre data, `access` bestemmer hvem som kan kjøre dem, og felt som ikke er deklarert i `input`, avvises. Men `writes` oppgir bare hvilke **entiteter** en kommando skriver til, ikke hvilke felt. En handler med `writes: [Employee]` kan derfor endre lønnen uten at det synes i spec-en, `srv diff` eller tilgangsmatrisen. Det betyr mest når en AI skriver handlerne.

### Besluttet: `writes` per felt
Dette er besluttet: en kommando oppgir hvilke felt den kan endre, og alt annet avvises. Detaljene under er forslag.

- **Kommandoen oppgir feltene:** For hver entitet står det om kommandoen kan opprette rader, hvilke felt den kan endre, og om den kan slette. `updateMyProfile` kan endre `phone` og `address`, mens `changeSalary` kan endre `base_salary_cents` og bare kjøres av HR.
- **To sperrer:** Typene til handleren tillater bare de oppgitte feltene, og `ctx.tx` avviser andre felt når appen kjører. Sletting er av til den er oppgitt. Ingen av eksemplene sletter rader i dag.
- **Synlig for den som godkjenner:** `srv diff` ber om sikkerhetsgjennomgang når en kommando får skrive et nytt felt. Tilgangsmatrisen viser per felt hvilke roller som kan endre det, og gjennom hvilken kommando.
- **Mindre å skrive:** `@srv/spec` kan foreslå feltene ut fra `input`, men `srv.json` viser alltid hele listen.

**Avgrensning i versjon 1:** Skriveretten står bare på kommandoen. En egen regel på feltet, for eksempel at bare HR kan endre lønn uansett kommando, er en ekstra sperre, men gir to steder å lese. Den kan komme i 1.1 uten å bryte formatet.

### Felles konformitetstester
Formatet er et mellomspråk: spec-en gir alltid samme format, og ulike generatorer (TypeScript, Go, Prisma, Drizzle) lager kode fra det. Da må alle tolke det likt. Dette utdyper testpakken i [del 3](#3-veikart-skille-standard-v100-fra-kodegenerering).

- **Svart boks over HTTP:** Hvert tilfelle har et format, startdata og forespørsler. Testen sjekker statuskode, hvilke rader og felt som kommer tilbake, og hva som er lagret etterpå. Den bryr seg ikke om hvilket språk appen er skrevet i.
- **Tre nivåer:** Hvem som kan kjøre hver kommando, hvilke rader hver rolle ser, og hvilke felt hver rolle ser. Med skrivevern kommer et fjerde: hvilke felt hver rolle kan endre.
- **Handlere:** De er skrevet for hånd og finnes ikke i formatet, så testpakken må beskrive hva kommandoene i testtilfellene skal gjøre.
- **Fasit:** Matrisen beregnes fra formatet og godkjennes av et menneske. Deretter er det bare endringene som må ses gjennom.
- **Første testtilfelle:** En ansatt ser sin egen lønn, prøver å endre den og blir avvist. Lønnen i databasen er uendret.

---

## 11. Forslag: gruppering av kommandoer og handlere

- **Status:** Forslag (ikke implementert)
- **Bør avgjøres før frysing:** Å bytte navn på kommandoer senere bryter alle klienter.

I dag ligger alle kommandoer i én flat liste med verbet først, for eksempel `createCustomer`, `createDepartment` og `hireEmployee`. Alfabetisk sortering samler da alle `create…`, ikke alt som gjelder kunder. `nexus-erp` har 20 kommandoer i samme liste.

### Navn med gruppen først
Kommandoer kan få navn på formen `gruppe.handling`: `task.create`, `task.assign`, `employee.hire`. Da sorteres og grupperes listen av seg selv.

- **Anbefalt, ikke påkrevd:** `createTask` er fortsatt gyldig, og `srv check` klager ikke. Dokumentasjonen og eksemplene bruker grupper. Det skal være lett å skrive en spec.
- **Formatet er fortsatt flatt:** Navnet er bare en nøkkel, eventuelt med ett punktum. Det trengs ingen nestede grupper.
- **Gruppen er som regel entiteten:** 65 av 74 kommandoer i eksemplene har allerede et entitetsnavn i navnet. Resten, som `runPayroll`, får en gruppe som passer (`payroll.run`). `srv check` krever ikke at gruppen er en entitet.
- **Handlere følger samme inndeling:** `src/handlers/task/create.ts`, og i `createServer` grupperes de som `task: { create, assign }`.
- **Klientene leses likt:** `client.task.create(...)` i de genererte SDK-ene.
- **Samme regel for views:** For eksempel `task.list` og `employee.directory`, så alt om én entitet står samlet i dokumentasjon og `srv studio`.

### Må avklares
- **Navneregelen:** Validatoren krever i dag camelCase uten punktum for kommandoer og views. Den må tillate ett punktum.
- **Verktøynavn for AI:** Noen AI-verktøy tillater ikke punktum i navn. MCP-manifestet kan skrive `task_create`, som er entydig fordi navnene ellers ikke har understrek.
- **Genererte typer:** `task.create` blir `TaskCreateInput`. Validatoren må stoppe navn som gir samme type, for eksempel `task.create` sammen med `taskCreate`.

### Feilmelding på dårlige nøkkelnavn
Valgfri gruppering betyr ikke at alt er lov. Mellomrom, æøå og spesialtegn i nøkkelnavn skal gi en feil som forklarer hva som er galt og foreslår et navn som virker. Slik er det i dag:

| Navn på | I dag |
|---|---|
| Entiteter, felt, kommandoer, views, klienter, typer, hendelser og porter | Feil, men uten forslag til nytt navn |
| Feilkoder og invarianter | Bare advarsel |
| **Roller og enum-verdier** | **Slipper gjennom uten beskjed** |

- **Roller og enum-verdier:** Bør gi feil. Strengere regler bryter gamle spec-er, så dette må inn før frysing.
- **Feilkoder og invarianter:** Mellomrom og spesialtegn bør gi feil. Avvik i bare stor eller liten bokstav kan fortsatt være en advarsel.
- **Bedre meldinger:** «`my name` kan ikke ha mellomrom. Mente du `myName`?»
- **Tekst til mennesker:** Etiketter og beskrivelser kan inneholde hva som helst.

---

## 12. Besluttet: oppdeling i repoer

- **Status:** Oppdelingen er besluttet, og det samme er å starte format-repoet på nytt. Repoet er ikke opprettet ennå.

Formatet fryses, spec-en gjør det ikke. Derfor får de hvert sitt repo og hver sin versjon. Spec-en er sukker oppå formatet og kan få nye konvensjoner uten at formatet endres.

### Format-repoet
Bare det som definerer kontrakten:

1. **JSON-skjemaet**, med navnereglene.
2. **Spesifikasjonen**, en kort tekst om hva hvert felt betyr, særlig lese- og skrivereglene.
3. **Konformitetstestene** over HTTP, med tilgangsmatrisene som fasit.
4. **Referansevalidatoren** i ren JavaScript uten avhengigheter. Den kjører både i nettleseren og i Node.
5. **Noen få eksempler.**
6. **Endringslogg, reglene for 1.x og lisens.**

### Utenfor
- **Spec-pakken:** Eget repo med egne versjoner. Kan komme samtidig med formatet.
- **Generatorene, CLI-en og `srv studio`:** Egne repoer som bygger på formatet.

### Det nye repoet starter på nytt
I stedet for å rydde i dagens kode starter format-repoet tomt og tar bare inn det vi trenger. Dagens repo blir stående som referanse, og ingenting slettes der.

- **Tas med fra starten:** ny synlighetsmodell, `writes` per felt, filer og datatypene i del 13, oppryddingen i del 9 og navnereglene i del 11.
- **Gjenbrukes:** validatorregler, testtilfeller og lærdommen i `LESSONS-LEARNED.md`.
- **Tas ikke med:** forslag som kan vente til 1.1, evalueringen og generert kode.
- **Navn og lisens:** Repoet heter `vard-format` og får MIT-lisens.
- **Versjon:** Start på `0.1.0`. Alt kan endres til `1.0.0`, som er frysingen.

---

## 13. Besluttet: filer og flere datatyper i versjon 1

- **Status:** Besluttet at filer og flere datatyper skal med i versjon 1. Utformingen under er et forslag.

### Filer
Apper trenger opplasting av bilder, PDF-er og andre filer. Et filfelt er en egen felttype, og filen følger reglene til raden og feltet den hører til. Dette erstatter den åpne vurderingen i [del 6](#6-filopplasting-ffile-og-storageport), som fortsatt beskriver lagring og adaptere.

**I formatet**, fordi alle generatorer og klienter må håndheve det likt:
- **Tillatte filtyper:** For eksempel `image/jpeg`, `image/png` og `application/pdf`. Listen må oppgis. «Alle typer» er mulig, men må skrives ut.
- **Største størrelse:** I byte, og må oppgis.
- **Metadata:** Filnavn, type og størrelse kan leses av den som kan lese feltet.

**Utenfor formatet**, fordi det varierer mellom apper: hvor filen lagres, hvordan den lastes opp, miniatyrbilder, viruskontroll og opprydding.

**Regler for tilgang:**
1. **Lesing:** Den som ikke kan se filfeltet, kan ikke laste ned filen, heller ikke med en gammel eller gjettet adresse. Nedlastingslenker må ha kort levetid.
2. **Skriving:** En fil kan bare knyttes til en rad gjennom en kommando som har filfeltet i `writes`.
3. **Eierskap før tilknytning:** En opplastet fil som ikke er knyttet til noe, kan bare brukes av den som lastet den opp. Ellers kan noen knytte til seg andres fil og lese den.
4. **Innholdet teller:** Typen kontrolleres mot innholdet, ikke mot filnavnet eller det klienten oppgir.
5. **Flere filer på samme rad:** Modelleres som egne rader, for eksempel `CasePhoto`, slik at hver fil kan ha egne regler.

### Datatyper
I dag finnes `uuid`, `string`, `int`, `float`, `bool`, `timestamp`, `email` og `json`. Forslag til nye:

- **`date`:** En dato uten klokkeslett og tidssone, som en fødselsdato eller en forfallsdato. `clinic-care` lagrer fødselsdato som tekst i dag.
- **`decimal`:** Nøyaktige desimaltall med fast antall desimaler, sendt som tekst i JSON. For beløp, satser og timer, der `float` gir avrundingsfeil.

**Beløp:** Eksemplene har 49 felt som slutter på `_cents` og lagres som heltall. Det er fortsatt trygt. En egen beløpstype foreslås ikke, siden valuta og avrunding varierer mellom apper.

### Konformitetstester
- En bruker uten tilgang til filfeltet får ikke lastet ned filen.
- En bruker kan ikke knytte til seg en fil som noen andre har lastet opp.
- En for stor fil, og en fil med feil innhold bak riktig filnavn, blir avvist.
- En dato er den samme uansett hvilken tidssone serveren kjører i.
