# Forslag: Utvidelser for view-endepunkter (SSE-invalidering og batching)

- **Dato:** 29. desember 2026
- **Status:** Forslag (ikke implementert)
- **Endrer det frosne `srv/1`-formatet?** Nei. Alle forslagene under kan implementeres i `@srv/codegen` og `@srv/sql` uten endringer i `srv-1.schema.json` eller `dist/srv.json`.

---

## Bakgrunn

I dag genererer `@srv/codegen` automatisk `POST /v1/views/<viewNavn>` for hvert view i `gen/router.ts`, sammen med typede klient-SDK-er (`gen/clients/*.ts`), OpenAPI 3.1 og MCP-kontrakter.

Denne grunnmuren har flere sterke egenskaper som bør beholdes:
- Typede parametere i JSON-body uten URL-lengdebegrensning eller query-string-parsing.
- Ingen sensitive filterverdier i serverlogger eller nettleserhistorikk.
- All lesetilgang går gjennom én felles Guarded CTE-motor med rad- og feltsikkerhet.

Samtidig har `srv/1` allerede regnet ut `derived.invalidation_map` (inkludert `include`-relasjoner og `exists`-avhengigheter) og bygget inn `onInvalidate(viewNames)` i klient-SDK-ene. Det åpner for to høyverdi-utvidelser uten å bryte arkitekturen.

---

## Prioritet 1 (anbefalt): Live-invalidering over SSE (`GET /v1/invalidations`)

### Idé
Eksponer en generert Server-Sent Events-strøm som varsler tilkoblede klienter når en kommando har kjørt og invalidert ett eller flere views, basert direkte på `derived.invalidation_map`.

Når en forfatter deklarerer `writes: [Task]` på en kommando, vil alle åpne klienter som viser berørte views automatisk få signal om å hente oppdaterte data — uten manuell pub/sub-kode i handlerne.

### Sikkerhetsmodell
- **Ingen data i strømmen:** SSE-hendelsen sender bare en liste med view-navn (f.eks. `{"invalidates":["projectTasks","myAssignedTasks"]}`), aldri rader eller feltverdier.
- **Autentisert og klientfiltrert:** Endepunktet kjører samme `authenticate(req)` som resten av routeren og filtrerer hendelser til kun de view-ene klientprofilen har lov til å kalle.
- **Re-fetch gjennom vanlig sikkerhetssti:** Klienten henter oppdaterte data via vanlig `POST /v1/views/<navn>`, slik at all rad- og feltsikkerhet (Guarded CTE) håndheves uendret.
- **Ingen lekkasje av skjulte entiteter:** En aktør som ikke har tilgang til en rad, vil bare få et ufarlig re-fetch-signal og fortsatt se kun sine egne tillatte rader.

### Skisse til grensesnitt

**Server (`gen/router.ts`):**
- `GET /v1/invalidations` (valgfritt `?views=projectTasks,myAssignedTasks` for å begrense strømmen).
- Sender `Content-Type: text/event-stream`, `Cache-Control: no-store`, periodisk heartbeat (`: ping\n\n`) og hendelser på formen:
  ```text
  event: invalidate
  data: {"views":["projectTasks","myAssignedTasks"]}
  ```
- Etter vellykket commit i kommandopipelinen (steg 9/10) publiseres `invalidates` til en enkel in-process event-bus (standard for én prosess / SQLite).
- `ServerConfig` kan senere ta en valgfri `invalidationBus`-adapter (f.eks. PostgreSQL `LISTEN/NOTIFY`) for flernode-drift.

**Klient-SDK (`gen/clients/*.ts`):**
- Legg til en valgfri `subscribeInvalidations(opts?: { views?: ViewName[]; signal?: AbortSignal })`-metode på den genererte klienten som kobler SSE-hendelser rett inn i `config.onInvalidate`.

### Avgrensninger og ting å passe på
- `serveNode` (`packages/srv-sql/src/node-http.ts`) må håndtere langvarige responser uten å time ut åpne SSE-tilkoblinger, og rydde opp lyttere ved `req.signal` / `close`.
- Maks antall samtidige SSE-tilkoblinger og enkel backoff ved reconnect bør være standard.

---

## Prioritet 2: Batch-endepunkt (`POST /v1/views/_batch`)

### Idé
En dashboard- eller detaljside trenger ofte 3–6 views samtidig ved oppstart. Et generert batch-endepunkt lar klienten hente flere views i én HTTP-forespørsel uten å endre sikkerhetsmodellen.

### Skisse til grensesnitt

**Request:**
```json
{
  "requests": [
    { "view": "myAssignedTasks", "body": { "limit": 20 } },
    { "view": "projectTasks", "body": { "params": { "project_id": "p-1" }, "limit": 50 } }
  ]
}
```

**Response:**
```json
{
  "results": [
    { "view": "myAssignedTasks", "status": 200, "body": { "data": [], "page": {} } },
    { "view": "projectTasks", "status": 200, "body": { "data": [], "page": {} } }
  ]
}
```

### Sikkerhet og rammer
- Autentisering kjøres én gang for hele forespørselen.
- Hvert delkall kjøres gjennom nøyaktig samme klient-allowlist, inputvalidering og `executeView()` som et vanlig view-kall.
- Feil i ett delkall returnerer standard `ProblemDetails` for det elementet uten å lekke interne detaljer.
- Hard øvre grense på antall delkall per batch (f.eks. maks 20, konfigurerbart i `ServerConfig`) for å hindre ressursmisbruk.

---

## Vurderte alternativer (lavere prioritet)

### 1. `GET /v1/views/<navn>?...` ved siden av `POST`
- **Fordeler:** Lett å teste rett i nettleser/curl; åpner for HTTP-caching (`ETag`, `Cache-Control: private` / `public`).
- **Ulemper:** Krever streng streng-til-type-parsing av query-parametere (`int`, `bool`, arrays for `in`), øker risikoen for at sensitive filtre havner i URL-logger, og gir to måter å kalle samme view på.
- **Konklusjon:** Bør kun vurderes hvis det oppstår konkret behov for CDN-/HTTP-caching på `allow.public()`-views.

### 2. Tynne REST-aliaser (f.eks. `GET /api/projects/:project_id/tasks`)
- **Fordeler:** Kjent konvensjon for eksterne tredjepartskonsumenter som ikke bruker genererte SDK-er.
- **Ulemper:** Krever ekstra ruting-konfigurasjon (eventuelt ny metadata i spec) og bryter den enhetlige `/v1/views/*`-modellen.
- **Konklusjon:** Ikke prioritert så lenge genererte SDK-er og OpenAPI/MCP dekker klientbehovet.

---

## Foreslått gjennomføringsrekkefølge

1. **Fase 1 — `POST /v1/views/_batch`:** Liten og isolert endring i `packages/srv-codegen` (`emit-router.ts`, `emit-clients.ts`, `emit-openapi.ts`) + tester i `packages/srv-codegen/test/` og minst én eksempelapp.
2. **Fase 2 — `GET /v1/invalidations` (SSE):** In-process event-bus i `emit-router.ts`, SSE-støtte i `packages/srv-sql/src/node-http.ts`, `subscribeInvalidations()` i `emit-clients.ts`, og ende-til-ende-test gjennom `createServer` / `serveNode`.
3. **Fase 3 (ved behov for flernode-drift):** Valgfri PostgreSQL `LISTEN/NOTIFY`-adapter for `invalidationBus` i `@srv/sql`.
