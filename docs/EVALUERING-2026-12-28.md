# Evaluering av srv/1 backend-DSL: funn og forslag til endringer

> **Status:** Evalueringen gjelder koden før pull request 1. De viktigste funnene er rettet der, så kodehenvisninger og linjenumre stemmer ikke lenger med `main`.

- **Dato:** 28. desember 2026
- **Vurdert commit:** `b28f710` (`main` på evalueringstidspunktet)
- **Omfang:** de fem pakkene under `packages/`, de sju eksempelappene under `examples/`, dokumentasjonen og verktøykjeden
- **Innhold:** 166 funn fra gjennomgangen, og det verifiseringen og to eksperimenter fant i tillegg, samlet i 167 rotårsaker. Hver rotårsak har et konkret forslag til endring

## Innhold

1. [Sammendrag](#sammendrag)
2. [Slik leser du dokumentet](#slik-leser-du-dokumentet)
3. [De viktigste tiltakene](#de-viktigste-tiltakene)
4. [Det som holder](#det-som-holder)
5. [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens)
6. [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth)
7. [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt)
8. [Policy-semantikk og DSL](#policy-semantikk-og-dsl)
9. [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode)
10. [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag)
11. [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering)
12. [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene)
13. [Eksempelappene](#eksempelappene)
14. [Ytelse og skalering](#ytelse-og-skalering)
15. [Dokumentasjon og utvikleropplevelse](#dokumentasjon-og-utvikleropplevelse)
16. [Ikke dekket og ikke verifisert](#ikke-dekket-og-ikke-verifisert)
17. [Vedlegg A: Alle funn](#vedlegg-a-alle-funn)
18. [Vedlegg B: Karakterer per område](#vedlegg-b-karakterer-per-område)

## Sammendrag

Ideen og arkitekturen er gode, og sikkerhetskjernen i lesestien holdt mot alle angrepsforsøk. Det som ligger rundt kjernen, holder prototypekvalitet. Det gjelder særlig SQLite-adapteren under overlappende forespørsler, sikkerhetsnettene `srv diff` og `srv test-auth`, PostgreSQL-støtten (som ingen test kjører) og dokumentasjonen, som lover mer enn koden holder. Prosjektet bør ikke brukes med ekte persondata før de fem første tiltakene under [De viktigste tiltakene](#de-viktigste-tiltakene) er gjennomført.

Tallene bak vurderingen:

- Gjennomgangen ga 166 funn fordelt på ni områder. 157 av dem ble etterprøvd uavhengig: 151 ble bekreftet, 5 ble vurdert som overdrevet og nedjustert, 1 er tilsiktet design, og ingen ble motbevist. De 9 siste er lave funn som ikke ble etterprøvd.
- De 167 rotårsakene fordeler seg slik etter verifiseringen: 1 kritisk, 25 høy, 85 middels, 56 lav. 121 av dem samler de 166 funnene. De 46 andre kommer fra ytelseseksperimentet, kontrollen av dokumentasjonen og observasjoner som verifiseringen gjorde underveis.
- For 90 av rotårsakene er forslaget prøvd ut i en kopi av repoet, blant dem den kritiske og 24 av de 25 høye. Disse har en linje merket **Utprøvd** som sier hva som ble endret, og hva reproduksjonen og testene viste. Flere forslag ble rettet underveis fordi første utgave ikke virket eller brøt en eksisterende test.
- Påstandene i dokumentasjonen ble kontrollert 122 ganger til sammen, og flere av kontrollene gjaldt samme setning. 44 ganger holdt påstanden, 64 ganger holdt den delvis, 13 ganger var den usann, og 1 gang lot den seg ikke etterprøve. De 13 gjelder 7 ulike setninger.
- Et eksperiment der en ny app ble bygget kun ut fra dokumentasjonen ga 7 av 10 for utvikleropplevelse. Et ytelseseksperiment med 1 000 til 1 million rader ga 6 av 10.

Alt som er kjørt, er kjørt i kopier av repoet. Ingen filer i repoet er endret av evalueringen, bortsett fra at dette dokumentet er lagt til.

## Slik leser du dokumentet

Hvert område har sitt eget kapittel. Innenfor et område er funnene samlet etter rotårsak, slik at én kodeendring svarer til én oppføring. Rotårsakene har en ID med områdets forbokstaver og et løpenummer, for eksempel [TX-1](#tx-1). De opprinnelige funnene har ID-er på formen `sql-1` og `runtime-3`; [Vedlegg A](#vedlegg-a-alle-funn) viser hvilket funn som hører til hvilken rotårsak.

Feltene i en oppføring:

- **Alvorlighet.** *Kritisk* betyr datatap eller sikkerhetsbrudd ved bruk slik dokumentasjonen legger opp til. *Høy* betyr en sikkerhets- eller korrekthetsfeil som krever en bestemt, men realistisk forutsetning, eller et sikkerhetsnett som svikter i det det er laget for. *Middels* betyr en feil med begrenset konsekvens eller en enkel omvei. *Lav* betyr pirk, vedlikehold og utvikleropplevelse. Der verifiseringen justerte alvorligheten, er det den justerte som står.
- **Omfang.** S er under en time, M er noen timer, L er en dag eller mer.
- **Endrer formatet.** «Ja» betyr at endringen påvirker hva som er en gyldig `srv.json`, altså det formatet som er erklært frosset. Der det finnes et alternativ som ikke rører formatet, står det i forslaget.
- **Status.** Sier om funnet er bekreftet ved uavhengig verifisering, nedjustert, tilsiktet design, ikke verifisert, eller observert i et av eksperimentene.
- **Utprøvd.** Står bare der forslaget faktisk er prøvd i en kopi av repoet, eller der en kritisk eller høy rotårsak ikke lot seg prøve.

Lave funn står i tabellen «Mindre funn» til slutt i hvert kapittel.

Diff-blokkene i forslagene er hentet fra endringer som faktisk ble kjørt. De er laget mot commit `b28f710`, og innenfor ett kapittel er noen av dem lagt oppå hverandre; da står det i teksten. Endringer fra ulike kapitler er prøvd hver for seg, så to forslag som berører samme funksjon, må flettes for hånd. De viktigste overlappene står under «Ikke dekket og ikke verifisert».

To regler fra `AGENTS.md` gjelder for mange av forslagene. Alt under `examples/*/gen/` er generert, så endringen gjøres i generatoren under `packages/srv-codegen/` og eksemplene regenereres med `srv gen`. Og når en endring flytter på det `srv test-auth` skriver ut, skal et menneske se gjennom forskjellen i matrisen før snapshotene oppdateres.

## De viktigste tiltakene

Disse fem bør gjøres først, i denne rekkefølgen:

1. **Sett transaksjonene i SQLite-adapteren i kø** ([TX-1](#tx-1)). Dette er den eneste kritiske rotårsaken: overlappende forespørsler deler i dag én transaksjon, så skrivinger som er bekreftet med 200, kan bli rullet tilbake.
2. **Rett de to feilene som gir feil svar på tilgangsspørsmål.** `srv diff` kaller en slettet policy for en innstramming ([GUARD-1](#guard-1)), og evaluatoren i minne regner `NULL = NULL` som sant, slik at en eiersjekk kan omgås ([POL-1](#pol-1)).
3. **Steng de to enkleste måtene å ødelegge noe på.** `srv gen --out` sletter målmappen uten kontroll ([CLI-1](#cli-1)), og routeren kaster i stedet for å svare på en ugyldig URL, slik at eksempelserveren stopper ([HTTP-1](#http-1)).
4. **Sett opp CI** som kjører arbeidsflyten fra `AGENTS.md`, sjekker at `gen/` er i takt med spesifikasjonen, og kjører testene mot PostgreSQL ([PROC-1](#proc-1), [PG-5](#pg-5)). I dag håndheves ingenting automatisk.
5. **Rett dokumentasjonen, og ta stilling til om formatet virkelig er frosset.** Påstandene om håndheving og om testen som vokter formatet, stemmer ikke ([DOC-1](#doc-1), [PROC-4](#proc-4)), og validatoren og JSON-skjemaet beskriver i dag to ulike formater ([FMT-1](#fmt-1)).

Når disse er gjort, er de neste kandidatene resten av de høye rotårsakene i tabellen under. Ytelsestiltakene ([PERF-1](#perf-1) til [PERF-4](#perf-4)) kan vente til datamengden krever dem, og alle kan gjøres uten å endre formatet.

Tabellen under viser alle rotårsaker med alvorlighet kritisk eller høy.

| Rotårsak | Alvorlighet | Omfang | Hva | Tiltak | Utprøvd |
|---|---|---|---|---|---|
| [TX-1](#tx-1) | kritisk | M | SQLite-adapteren lar overlappende forespørsler dele transaksjon, så 200-svar rulles tilbake | Serialiser `createSqliteAdapter` med en Promise-kø og skill ekte nesting fra samtidighet med `AsyncLocalStorage`, slik at bare én transaksjon er åpen om gangen og views og nøkkelreservasjoner venter på den. | ja |
| [TX-2](#tx-2) | høy | S | Versjonssjekken er ikke atomisk på PostgreSQL: to skrivere med samme versjon får begge 200 | La `optimistic_lock_param` medføre `FOR UPDATE` på PostgreSQL i steg 7 i `emit-router.ts`, og kartlegg SQLSTATE 40001 og 40P01 til kommandoens `conflict_error` i stedet for 500. | ja |
| [GUARD-1](#guard-1) | høy | S | `srv diff` merker sletting av `row_scope` eller en feltpolicy som innstramming | Behandle en manglende policyblokk eksplisitt i `diffPolicies`: fjernet blokk gir `POLICY_WIDENED` med krav om gjennomgang, ny blokk gir `POLICY_TIGHTENED`, og fjernede felt hoppes over i feltpolicy-løkken. | ja |
| [HTTP-1](#http-1) | høy | S | `fetch()` i generert router kan avvise i stedet for å svare, og serverprosessen dør | Pakk ruteren i en `fetch`-innpakning med `try/catch` som alltid returnerer en `Response`, og slå opp view-, kommando-, klient- og valgsettnavn med egen-nøkkel-sjekk (`own()`) i `emit-router.ts` og `emit-views.ts`. | ja |
| [HTTP-2](#http-2) | høy | S | `on_not_found: "forbid"` skjuler ikke om målet finnes: 403-teksten er forskjellig | Bruk én felles `forbidden()`-fabrikk i kommandogrenen i `emit-router.ts` både når målet mangler og når tilgang nektes, slik at de to 403-svarene er byte-identiske. | ja |
| [HTTP-4](#http-4) | høy | S | Heltall over 2^53 - 1 godtas og gjør views som leser raden ubrukelige | Bytt `Number.isInteger` med `Number.isSafeInteger` i `validateScalarValue` og legg `assertSafeInts()` foran `insert` og `update` i `makeReadWriteRepo`. | ja |
| [PG-2](#pg-2) | høy | S | Keyset-paginering på PostgreSQL går i løkke eller mister rader ved mikrosekund-tidsstempler | Bruk `TIMESTAMPTZ(3)` for `timestamp`-kolonner og systemtabellene i PostgreSQL-DDL-en, slik at lagrede verdier har samme presisjon som cursoren. | ja |
| [CLI-1](#cli-1) | høy | S | `srv gen --out` og `srv dev --gen` sletter målmappen rekursivt uten kontroll | La `writeGeneratedFiles` nekte å slette en mappe som verken mangler, er tom eller er et tidligere `srv gen`-resultat, og fang feilen i `runGen` og `runDev`. | ja |
| [CLI-2](#cli-2) | høy | S | Utdata over 64 KiB kuttes når stdout er en pipe, med exit-kode 0 | Erstatt alle `process.exit()`-kall i `bin.ts` med en `finish`-funksjon som skriver meldingen og setter `process.exitCode`. | ja |
| [TX-3](#tx-3) | høy | M | `ctx.tx` mangler radlås: ledger-vault mister saldoendringer på PostgreSQL | Gi `ReadWriteRepo` `findByIdForUpdate` og versjonssjekket `update`, lås kontoradene i ledger-vault-handlerne i fast rekkefølge, og kall wire-porten etter at hovedboken er skrevet. | ja |
| [GUARD-3](#guard-3) | høy | M | Matrisen i `srv test-auth` ser ikke `include` og ikke view uten syntetiske rader | Kjør hvert view med ett parametersett per syntetisk rad, legg inn rader for literaler i `permit`, feltpolicyer og `row_scope`, og registrer `includes` (rader og felt) i view-cellen; alle sju snapshotene må oppdateres etter menneskelig gjennomgang. | ja |
| [GUARD-4](#guard-4) | høy | M | 84 % av «invariant checks» i `srv test-auth` er konstanter som ikke kan feile | Fjern de konstante `client-isolation`-invariantene, legg `anonymous_access` og listen over invarianter i snapshotet, og behold to reelle `unauthenticated-deny`-sjekker (NULL-eier for kommandoer, SQL mot minneevaluering for view). | ja |
| [PROC-1](#proc-1) | høy | M | Ingen CI og ingen avvikssjekk; testene kjører mot innsjekket `gen/`, som kan være utdatert | Legg til `scripts/verify-gen.mjs` (avvikssjekk og «regenerer alt»), `scripts/security-diff.mjs` mot en git-ref, rotskriptene `gen:all`, `verify:gen` og utvidet `check`, og en CI-arbeidsflyt som kjører dem. | ja |
| [PROC-2](#proc-2) | høy | M | Sikkerhetsgarantiene i `@srv/sql` har ingen test som feiler når de fjernes | Legg til `packages/srv-sql/test/security-invariants.test.ts` med én test per garanti (default-deny, `belongs_to`-radpolicy, anonym aktør, LIKE-escaping, `max_limit`, rollback, PostgreSQL-adapteren med falsk pool). | ja |
| [PROC-3](#proc-3) | høy | M | Steg i den genererte routeren kan fjernes uten at noen test eller `srv test-auth` feiler | Legg til `packages/srv-codegen/test/pipeline.test.ts` som genererer kode fra en liten spec og kjører ett negativt tilfelle per pipeline-steg gjennom `createTestHarness`. | ja |
| [POL-1](#pol-1) | høy | M | Minne-evaluatoren regner `NULL = NULL` som sant, så `allow.owner()` kan omgås | Gjør `evalExpr` i `packages/srv-sql/src/expr.ts` treverdi som SQL, slik at en sammenligning med NULL er ukjent og ukjent nekter både i `permit` og `forbid`. | ja |
| [POL-2](#pol-2) | høy | M | Eksplisitt `entity("User")` forkaster `user_entity` og standardvernet av `email` uten varsel | La `desugarService` kaste når eksplisitt `User` kombineres med `user_entity`, gi eksplisitt `User` standardpolicyen for `email`, og la `user_entity` ta `relations`, `indexes` og `invariants`. | ja |
| [HTTP-3](#http-3) | høy | M | Tidsstempler lagres slik de kom, så sortering og filtre blir feil på SQLite | Krev RFC 3339 med sone i den genererte valideringen og gjør alle tidsstempler om til `toISOString()`-form i kommandoinput, view-parametre, repoenes skrivegrense og `coerceSqliteParam`. | ja |
| [PG-1](#pg-1) | høy | M | PostgreSQL-DDL kan ikke lastes når spesifikasjonen har en fremmednøkkelsyklus | La `generateDDL` skrive fremmednøkler som peker fremover, som `ALTER TABLE ... ADD CONSTRAINT` i en `DO`-blokk etter alle tabellene på PostgreSQL. | ja |
| [APP-1](#app-1) | høy | M | nexus-erp: 9 tenant-eide entiteter og 17 av 20 kommandoer sjekker bare global rolle | Kombiner rolle med tenant-medlemskap i de 10 radpolicyene, gi de 12 kommandoene uten target `Tenant` som target med medlemskapssjekk, legg medlemskap på de 5 med target, og sjekk `tenant_id` i `recordPayment`. | ja |
| [APP-2](#app-2) | høy | M | ledger-vault: tre opprettelseskommandoer sjekker ikke medlemskap i organisasjonen | Gjør `Organization` til target for `createTreasuryAccount`, `registerCounterparty` og `initiateTransfer`, krev `orgMemberOfSelf` i rollegrenen, og oppdater det hardkodede invariantantallet i e2e-testen fra 117 til 121. | ja |
| [PERF-1](#perf-1) | høy | M | Ingen indeks dekker filter pluss sortering; hver side sorterer alle rader bak filteret | Avled sammensatte indekser (påkrevde likhetsfiltre, sorteringskolonne, id) per view og (fremmednøkkel, sortering, id) per has_many-include i generateDDL, og regenerer eksemplene. | ja |
| [PERF-2](#perf-2) | høy | M | Cursor-predikatet `(col > ? OR col IS NULL)` hindrer indeksoppslag; dype sider blir lineære | Skriv cursoren som radverdisammenligning for NOT NULL-nøkler, la knuteløseren id følge sorteringsretningen og dropp NULLS LAST for kolonner som ikke kan være NULL. | ja |
| [PERF-3](#perf-3) | høy | M | `has_many`-include rangerer alle barn; grensen per forelder begrenser ikke arbeidet | Erstatt ROW_NUMBER()-setningen i resolveIncludes med topp-N per forelder (json_each på SQLite, LATERAL på PostgreSQL) og bruk indeksen fra [PERF-1](#perf-1). | ja |
| [GUARD-2](#guard-2) | høy | L | `srv diff` leser bare en kort liste attributter; resten kan endres uten utslag | Legg en generell stisammenligning sist i `diffSpecs` som rapporterer alt uten egen regel som `UNCLASSIFIED_CHANGE` med krav om gjennomgang, og legg deretter til spesifikke regler for `default_role`, `where`, `include`, `idempotency`, `target`, tabellnavn og omdøpte operasjoner. | ja |
| [PERF-4](#perf-4) | høy | L | Radpolicy med `exists` over medlemskap evalueres per rad, ikke fra aktørens medlemskap | Slå opp aktørens tenant én gang per forespørsel og kompiler exists til likhet på fremmednøkkelen (eller konstant usann), og dropp mellomtabellen i EXISTS ellers. | nei |

## Det som holder

Dette er egenskaper som ble angrepet eller målt, og som holdt.

**Sikkerhet i lesestien**

- Ingen fant SQL-injeksjon. Alle verdier bindes som parametere, og identifikatorer går gjennom en hviteliste (`quoteIdent`) som feiler lukket.
- Feltsynlighet holdt også mot forsøk på å lese skjulte felt indirekte gjennom filter, sortering, forfalsket cursor og includes, både på SQLite og på ekte PostgreSQL.
- Ingen omgåelse av innlogging eller klientprofil på views og kommandoer i rundt 300 fiendtlige forespørsler.
- Autorisasjon kjører før sjekken av optimistisk lås, slik spesifikasjonen sier, så en uautorisert bruker kan ikke lese versjonsnumre ut av feilmeldingene.
- Der en radpolicy eller feltpolicy er skrevet, håndheves den. 23 av 30 views i `nexus-erp` ga null rader fra andre tenants, også gjennom nestede includes.
- Handlerne får bare de repositoriene kommandoen har deklarert, og det håndheves ved kjøring, ikke bare i typene.
- Feilsvarene følger ett format og lekker ingen interne detaljer.

**Kode og verktøy**

- `pnpm -r build`, `pnpm typecheck`, `pnpm lint` og `pnpm test` er grønne: 88 tester på rundt 2 sekunder, uten mocks og uten ustabile tester.
- Generatoren er deterministisk. Å regenerere alle sju eksemplene fra en ren kopi gir byte for byte det som er sjekket inn, også under seks ulike språkinnstillinger.
- Null tredjeparts avhengigheter ved kjøring. Pakkene er på rundt 10 500 linjer streng TypeScript uten `any` og uten `ts-ignore`.
- Validatoren er grundig og rask: 2 ms for `nexus-erp` med 52 entiteter, strukturerte diagnoser med forslag ved skrivefeil, og ingen krasj på skjemagyldig input i rundt 28 000 mutasjoner.
- OpenAPI-kontraktene er gyldig OpenAPI 3.1 og stemte med 518 ekte svar fra routeren. De genererte DTO-typene stemmer med det routeren faktisk returnerer.
- Klient-SDK-ene inneholder nøyaktig det hver klient har lov til, og har ingen avhengigheter.
- Testsuiten fanger alle de sentrale sikkerhetsfeilene når de plantes med vilje: 50 av 71 håndplukkede mutanter totalt, og alle som gjelder radpolicy, forbid, `row_scope` og feltmaskering.
- Den genererte appen kjører uendret på ekte PostgreSQL når den først blir prøvd, selv om ingen test i repoet gjør det.

**Utvikleropplevelse og ytelse**

- En ny app ble bygget kun ut fra dokumentasjonen. Spesifikasjonen på 351 linjer gikk gjennom `srv build` og `srv check` på første forsøk, handlerne typesjekket første gang, og de 27 første testene var grønne første gang.
- `dist/srv.json` er lesbar nok til at man kan kontrollere hva en policy faktisk ble til.
- En side med 50 rader tar 0,3 til 2,4 ms fra 1 000 til 1 million rader, med policyer og to includes. Rolle påvirker ikke kostnaden målbart.
- En app med 52 entiteter starter på rundt 30 ms og bruker 59 MB minne i ro.

## Samtidighet, transaksjoner og idempotens

Så lenge forespørsler ikke overlapper, holder transaksjonsmodellen: en domenefeil ruller tilbake både rader og outbox, PostgreSQL-adapteren gir hver transaksjon sin egen klient, og `lock: "for_update"` ga 200, 409 og 409 for tre samtidige `approveTransfer`. Med handlerne og portene slik de er sjekket inn, overlapper heller ikke HTTP-forespørsler mot SQLite: 2 939 kommandoer mot taskhub ga ingen `SAVEPOINT` og ingen avvik. Det som ikke holder, er SQLite-adapteren så snart en handler eller port venter på ekte I/O ([TX-1](#tx-1)). Da deler forespørsler transaksjon, og skrivinger som er bekreftet med 200, går tapt. På PostgreSQL gir to hull tapte oppdateringer uten feilmelding: versjonssjekken er ikke atomisk uten radlås ([TX-2](#tx-2)), og `ctx.tx` kan ikke låse andre rader enn kommandoens `target` ([TX-3](#tx-3)).

<a name="tx-1"></a>

### TX-1: SQLite-adapteren lar overlappende forespørsler dele transaksjon, så 200-svar rulles tilbake

- **Alvorlighet:** kritisk · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-1`, `runtime-1`, `blackbox-1`, `examples-2`
- **Sted:** `packages/srv-sql/src/adapter.ts:77-105` (og `:56-75`), `packages/srv-codegen/src/emit-router.ts:627-635` og `:698`

**Hva er galt.** `createSqliteAdapter` har én tilkobling og én felles teller, `txDepth`. Når `transaction()` kalles mens en annen transaksjon står og venter på et `await`, blir det nye kallet et `SAVEPOINT sp_1` inne i den andres `BEGIN IMMEDIATE`. Den første forespørselens `COMMIT` eller `ROLLBACK` avgjør dermed hva som skjer med den andres skrivinger. Kall utenfor transaksjon, som views (`db.query`) og reservasjonen av idempotensnøkkelen i steg 5 (`db.execute`), kjører også inne i den åpne transaksjonen. Resultatet er 200-svar der raden senere forsvinner, 500-svar der raden likevel er lagret, views som viser rader som aldri blir committet, og nye forsøk med samme `Idempotency-Key` som enten lager duplikater eller spiller av et 200-svar for en rad som ikke finnes. Feilen går på tvers av tenants.

**Når det slår til.** Bare med SQLite-adapteren, og bare når en ny transaksjon eller spørring starter mens en annen transaksjon er suspendert. Det skjer i to tilfeller: (1) en handler eller port venter på ekte I/O inne i transaksjonen; timer, `fs.readFile` og `fetch` ga alle feilen med bare to overlappende forespørsler. (2) Flere kall i samme prosess i samme tick, for eksempel `Promise.all` på `createTestHarness` eller `server.fetch`, også med uendrede handlere. Det skjer ikke over HTTP med handlerne og portene slik de er sjekket inn, fordi alle `await` i transaksjonsvinduet der løses som mikrotasker. PostgreSQL-adapteren er ikke berørt (`adapter.ts:146-160`). Ingen dokumentasjon begrenser SQLite-adapteren til utvikling: `README.md:33` lister de to adapterne side om side, `AGENTS.md` foreskriver `--dialect sqlite`, og ingen eksempelapp bruker `createPostgresAdapter`.

**Bevis.**
- Adapternivå: A (treg, feiler) overlapper B (rask, lykkes). A avvises, B returnerer normalt, og tabellen er tom etterpå. Omvendt rekkefølge (A rask og vellykket, B treg og feiler): B avvises med `no such savepoint: sp_1`, og begge radene ligger i tabellen.
- `createTestHarness` med uendrede taskhub-handlere: `Promise.all` av 20 gyldige `createTask` ga 1 × 200 og 19 × 500, men 20 rader i `task` og 20 i `_srv_outbox`. Et par der den ene får 422 `AssigneeNotFound` og den andre 200, etterlot ingen rader. Den dokumenterte testharnessen kan altså ikke brukes til samtidighetstester.
- Ekte HTTP mot taskhub der `createTask` venter 5 ms: 12 samtidige forespørsler (hver fjerde ugyldig) ga 1 × 422 og 11 × 500. Ni rader ble lagret, ingen av dem bekreftet med 200. Nye forsøk med samme nøkler kjørte alle ni på nytt, slik at 9 logiske forespørsler ga 18 rader.
- Ekte HTTP mot uendret ledger-vault med en port som venter 5 ms: tenant B fikk 200 for en overføring og leste den tilbake gjennom et view. Da tenant A fikk 409 `ComplianceBlocked`, var Bs overføring, outbox-hendelse og idempotensrad borte. Fem samtidige `settleTransfer` ga 1 × 200 og 4 × 500, og `WireSettlementPort.executeWire` ble kalt 5 ganger for én overføring (med porten uten ventetid: 1 × 200 og 4 × 409, ett kall). Med 60 samtidige `initiateTransfer` ble 45 rader lagret, og kontoens `reserved_cents` var 2 058 mot 16 450 i ventende overføringer.
- Kontroll: uendret taskhub over HTTP, 2 939 kommandoer med 500 samtidige sockets, keep-alive, pipelining og 4 klientprosesser. Ingen `SAVEPOINT` ble kjørt, og hvert 200-svar hadde sin rad.

Minimal reproduksjon: lagre som `packages/srv-sql/overlap.mjs`, kjør `pnpm -r build` og deretter `node packages/srv-sql/overlap.mjs`.

```js
import { setTimeout as sleep } from "node:timers/promises";
import { createSqliteAdapter } from "./dist/index.js";

const db = createSqliteAdapter(":memory:");
await db.exec("CREATE TABLE t (name TEXT);");
const a = db.transaction(async (tx) => {             // A: treg, feiler
  await tx.execute("INSERT INTO t VALUES ('A')");
  await sleep(20);
  throw new Error("A feiler");
});
const b = db.transaction(async (tx) => {             // B: rask, lykkes
  await tx.execute("INSERT INTO t VALUES ('B')");
  return "B ok";
});
console.log((await Promise.allSettled([a, b])).map((r) => r.status)); // rejected, fulfilled
console.log(await db.query("SELECT name FROM t"));   // forventet [{ name: "B" }], faktisk []
```

**Forslag til endring.**
1. I `createSqliteAdapter` (`packages/srv-sql/src/adapter.ts:77-105`): fjern `txDepth`. Legg inn en kø i form av en `Promise`-kjede (`tail`), slik at en `transaction()` på toppnivå først kjører `BEGIN IMMEDIATE` når forrige jobb er ferdig. Flytt `BEGIN IMMEDIATE` ut av `try`, slik at en feil der ikke utløser `ROLLBACK` uten åpen transaksjon.
2. La adapterens egne `query`, `execute` og `exec` gå gjennom samme kø. Da venter views og reservasjonen av idempotensnøkkelen til den åpne transaksjonen er ferdig, i stedet for å kjøre inne i den. `tx`-objektet som gis til `fn`, kaller fortsatt `runQuery` og `runExecute` direkte.
3. Skill ekte nesting fra samtidighet med `AsyncLocalStorage` fra `node:async_hooks` (innebygd, ingen ny avhengighet). Kall som kommer fra den løpende transaksjonens asynkrone kontekst, går rett gjennom, og en nestet `transaction()` derfra bruker `SAVEPOINT` med dybden lagret i transaksjonens eget objekt. Uten dette ville et `db.query` inne i en transaksjon vente på seg selv.
4. Dokumenter i `README.md:33` og i `docs/AUTHORING-GUIDE.md` avsnitt 6 at SQLite-adapteren kjører én transaksjon om gangen: en handler som venter på en treg port, holder alle andre forespørsler, også views, til den er ferdig. Apper med trege porter bør bruke PostgreSQL-adapteren eller flytte portkallet ut av transaksjonen via outbox.
5. Ingen regenerering trengs: `gen/testing.ts` og eksempelappene importerer `createSqliteAdapter` fra `@srv/sql`.

```ts
// packages/srv-sql/src/adapter.ts, øverst
import { AsyncLocalStorage } from "node:async_hooks";

// i createSqliteAdapter: erstatter linje 77-105 (`let txDepth` til og med `transaction`)
type TxScope = { depth: number; done: boolean };
const scope = new AsyncLocalStorage<TxScope>();
let tail: Promise<unknown> = Promise.resolve();
const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
  const run = tail.then(job);
  tail = run.catch(() => {});
  return run;
};
const current = (): TxScope | undefined => {
  const s = scope.getStore();
  return s && !s.done ? s : undefined;
};
// Kall fra den løpende transaksjonen går rett gjennom; alt annet venter på tur.
const serial = <T>(job: () => Promise<T>): Promise<T> => (current() ? job() : enqueue(job));
const tx: DbExecutor = { dialect: "sqlite", query: runQuery, execute: runExecute, exec: runExec };

return {
  dialect: "sqlite",
  query: (sql, params) => serial(() => runQuery(sql, params)),
  execute: (sql, params) => serial(() => runExecute(sql, params)),
  exec: (sql) => serial(() => runExec(sql)),
  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const outer = current();
    if (outer) {
      const savepoint = `sp_${++outer.depth}`;
      db.exec(`SAVEPOINT ${savepoint};`);
      try {
        const result = await fn(tx);
        db.exec(`RELEASE SAVEPOINT ${savepoint};`);
        return result;
      } catch (err) {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepoint};`);
        db.exec(`RELEASE SAVEPOINT ${savepoint};`);
        throw err;
      } finally {
        outer.depth--;
      }
    }
    return enqueue(async () => {
      const s: TxScope = { depth: 0, done: false };
      db.exec("BEGIN IMMEDIATE;");
      try {
        const result = await scope.run(s, () => fn(tx));
        db.exec("COMMIT;");
        return result;
      } catch (err) {
        db.exec("ROLLBACK;");
        throw err;
      } finally {
        s.done = true;
      }
    });
  },
  // close() som i dag
};
```

**Regresjonstest.** Ny fil `packages/srv-sql/test/adapter.test.ts`: (a) to overlappende `db.transaction` der den trege feiler og den raske lykkes, og omvendt; forvent at bare raden fra den vellykkede finnes. (b) `db.query` startet mens en transaksjon venter på en timer, skal ikke se den ucommittede raden. (c) En nestet `db.transaction` som kaster, ruller bare tilbake sin egen skriving. I `examples/taskhub/test/taskhub.e2e.test.ts`: `createTestHarness` med en `createTask` som venter på `setTimeout` før den kaller den ekte handleren, og `Promise.all` av 20 kall der hvert fjerde har ukjent `assignee_id`. Forvent at antall 200-svar er lik antall rader i `task` og i `_srv_outbox`, og at et nytt kall med samme `Idempotency-Key` som et 200-svar gir `Idempotent-Replayed: true` med en `task_id` som finnes i tabellen.

**Utprøvd.** Ja, i en kopi av repoet: `createSqliteAdapter` endret til koden over; reproduksjonen over gir `[{ name: "B" }]`, begge rekkefølgene på adapternivå etterlater bare raden fra den vellykkede transaksjonen, `Promise.all` av 20 `createTask` på testharnessen gir 20 × 200 med 20 rader, og 12 samtidige HTTP-forespørsler med 5 ms venting i `createTask` gir 9 × 200 og 3 × 422 med 9 rader og ingen duplikater; 88 av 88 tester grønne og `pnpm typecheck` uten feil, og regresjonstestene (a), (b) og taskhub-testen er røde mot dagens adapter og grønne med endringen.

<a name="tx-2"></a>

### TX-2: Versjonssjekken er ikke atomisk på PostgreSQL: to skrivere med samme versjon får begge 200

- **Alvorlighet:** høy · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-4`; se også `sql-5`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:732-733`, `:793-808` og `:284-312`; `packages/srv-format/src/validate.ts:1921-1960`

**Hva er galt.** Steg 9 sammenligner `targetRow.version` med `input[optimistic_lock_param]` i JavaScript, på raden som ble lest i steg 7. `update()` i repoet sender `UPDATE ... WHERE "id" = ?` uten versjonspredikat og uten å sjekke `changes`. Uten `lock: "for_update"` leses raden uten lås, så to transaksjoner som har lest samme versjon, passerer begge sjekken og skriver begge. Begge klientene får 200, og den ene endringen er overskrevet. `lock` er valgfri, `srv check` gir ingen advarsel, og `docs/AUTHORING-GUIDE.md:96-97` viser bare de to nøklene sammen uten å si at den ene trenger den andre.

**Når det slår til.** PostgreSQL-adapteren på standard isolasjonsnivå (READ COMMITTED), `target` har `optimistic_lock_param` uten `lock: "for_update"`, og to forespørsler overlapper mellom lesingen av `target` og `COMMIT`. Det trengs ingen kunstig forsinkelse. Ti kommandoer i eksempelappene er satt opp slik: alle 6 med optimistisk lås i fleet-dispatch (blant annet `assignDispatch`, `completeDispatch` og `updateVehicle`) og alle 4 i nexus-erp (`approveLeaveRequest`, `approvePurchaseOrder`, `confirmSalesOrder`, `resolveSupportTicket`). På SQLite serialiserer `BEGIN IMMEDIATE` skriverne, så der slår det bare til sammen med [TX-1](#tx-1). Med REPEATABLE READ på databasen er kappløpet lukket, men taperen får 500 fordi SQLSTATE 40001 ikke er kartlagt i `mapDbError`.

**Bevis.** PostgreSQL 16.16 gjennom `createPostgresAdapter` og den genererte fleet-dispatch-routeren med uendrede handlere. To samtidige `updateVehicle` med `expected_version = 1` ga 200 til begge i 29 av 30 runder; svarene oppga versjon 2 og 3, og raden endte på versjon 3. Ti samtidige skrivere med samme versjon ga 5 × 200 og 5 × 409, med sluttversjon 6. Sekvensielt virker sjekken (200, deretter 409). Kontroll med `lock: "for_update"`, tre samtidige `approveTransfer` i ledger-vault: 200, 409, 409. `srv check` på fleet-dispatch og nexus-erp: 0 feil, 0 advarsler. Med REPEATABLE READ: 200 og 500 `InternalError` i 19 av 20 runder. Reproduksjon krever en PostgreSQL-server: kjør `examples/fleet-dispatch/gen/schema.postgres.sql`, gi `createServer` en `createPostgresAdapter(new pg.Pool(...))`, og send to samtidige `updateVehicle` med samme `expected_version`. På PostgreSQL 16 må funksjonen `uuidv7()` opprettes først, fordi den genererte DDL-en forutsetter PostgreSQL 18.

**Forslag til endring.**
1. I `emitRouter` (`packages/srv-codegen/src/emit-router.ts:732-733`): la `optimistic_lock_param` medføre radlås på PostgreSQL. Den andre transaksjonens `SELECT ... FOR UPDATE` venter da til den første har committet, leser den nye versjonen, og steg 9 gir 409. Formatet endres ikke.
2. I `catch`-blokken for kommandoer (`emit-router.ts:912-917`), før `mapDbError`: kartlegg SQLSTATE `40001` (serialiseringsfeil) og `40P01` (vranglås) til kommandoens `target.conflict_error` med status fra `cmdDef.errors`, eller til 409 `ConcurrentUpdate` når kommandoen ikke har `conflict_error`. I dag blir de 500.
3. Oppdater `docs/SRV-1-SPEC.md:156` (steg 7) og `docs/AUTHORING-GUIDE.md:214`: `FOR UPDATE` brukes også når `optimistic_lock_param` er satt.
4. Regenerer alle eksemplene med `srv gen`.

```diff
--- a/packages/srv-codegen/src/emit-router.ts
+++ b/packages/srv-codegen/src/emit-router.ts
@@ -730,6 +730,7 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
             targetEntity = SRV_SPEC.entities[cmdDef.target.entity]!;
             const targetField = cmdDef.target.field ?? "id";
-            const lockSql =
-              tx.dialect === "postgres" && cmdDef.target.lock === "for_update" ? " FOR UPDATE" : "";
+            const needsRowLock =
+              cmdDef.target.lock === "for_update" || cmdDef.target.optimistic_lock_param !== undefined;
+            const lockSql = tx.dialect === "postgres" && needsRowLock ? " FOR UPDATE" : "";
             const tCol = new ParamCollector(tx.dialect);
             const targetRows = await tx.query<Record<string, unknown>>(
@@ -913,4 +914,13 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
           return problemResponse(err.httpStatus, err.code, err.message, err.fieldErrors);
         }
+        const sqlState = (err as { code?: unknown } | null)?.code;
+        if (sqlState === "40001" || sqlState === "40P01") {
+          const code = cmdDef.target?.conflict_error ?? "ConcurrentUpdate";
+          return problemResponse(
+            cmdDef.errors[code] ?? 409,
+            code,
+            "Concurrent update detected. Retry the request.",
+          );
+        }
         const mapped = mapDbError(err);
         if (mapped) return mapped;
```

Alternativ uten endret låseatferd: en advarsel i `validateSpec` ved `validate.ts:1953`, ved siden av `OPTIMISTIC_LOCK_WITHOUT_WRITE`, når `optimistic_lock_param` er satt uten `lock: "for_update"`, og `lock: "for_update"` lagt til i de 10 kommandoene i `examples/fleet-dispatch/spec/service.spec.ts` og `examples/nexus-erp/spec/service.spec.ts`. Da står hullet åpent for den som overser advarselen.

**Regresjonstest.** I `examples/fleet-dispatch/test/fleet-dispatch.e2e.test.ts`: kall `createServer` fra `gen/router.ts` med en falsk `DbAdapter` som har `dialect: "postgres"`, lagrer all SQL og returnerer tomme svar. Send `updateVehicle` (svaret blir 404 `VehicleNotFound`, det er uten betydning) og forvent at spørringen mot `"vehicle"` slutter med `FOR UPDATE`. Mot dagens router er spørringen `SELECT * FROM "vehicle" WHERE "vin" = $1 LIMIT 1`, uten lås. Selve kappløpet hører hjemme i en PostgreSQL-integrasjonstest, som repoet ikke har i dag (se `sql-5`): to samtidige `updateVehicle` med samme versjon skal gi én 200 og én 409.

**Utprøvd.** Ja, i en kopi av repoet: emitteren endret som i diffen og alle sju eksemplene regenerert; mot PostgreSQL 16.16 ga to samtidige `updateVehicle` med samme versjon 200 til begge i 0 av 30 runder (29 av 30 før endringen), ti samtidige skrivere ga 1 × 200 og 9 × 409, og med REPEATABLE READ ga 20 av 20 runder 200 og 409 `VersionConflict`; 88 av 88 tester grønne, og `srv test-auth` matcher snapshotene i alle sju eksemplene.

<a name="tx-3"></a>

### TX-3: `ctx.tx` mangler radlås: ledger-vault mister saldoendringer på PostgreSQL

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `examples-3`; se også `runtime-4`, `sql-5`, `examples-16`
- **Sted:** `packages/srv-codegen/src/emit-handlers.ts:43-47`, `packages/srv-codegen/src/emit-router.ts:239-318`, `examples/ledger-vault/src/handlers/settleTransfer.ts:14-45`, `examples/ledger-vault/src/handlers/initiateTransfer.ts:51-124`

**Hva er galt.** Handlerne leser en kontorad, regner ut ny saldo i JavaScript og skriver den tilbake. Bare kommandoens ene `target` kan låses. `ReadWriteRepo` har `insert`, `update` og `delete`, men ingen radlås, ingen versjonssjekket oppdatering og ingen atomisk økning, og `AGENTS.md` forbyr rå SQL i handlere. På PostgreSQL overskriver derfor samtidige kommandoer som endrer samme rad utenfor `target`, hverandre. I `settleTransfer` kalles dessuten `WireSettlementPort.executeWire` før saldoene oppdateres og hovedboken skrives, så en databasefeil etterpå ruller tilbake hovedboken etter at betalingen er sendt, og et nytt forsøk sender den en gang til.

**Når det slår til.** En app med dette mønsteret kjørt på PostgreSQL via `createPostgresAdapter`, og to kommandoer som leser og skriver samme rad overlapper. Ingen forsinkelse trengs. ledger-vault selv kobler SQLite i `src/server.ts`; der serialiseres forespørslene og saldoene blir riktige, inntil en port venter på ekte I/O. Da gir [TX-1](#tx-1) samme tap. Samme les-endre-skriv-mønster finnes i `examples/marketplace-hub/src/handlers/placeOrder.ts:24-34` (`stock_qty`) og `examples/nexus-erp/src/handlers/adjustInventory.ts:13-34` (`on_hand_qty`). Den dobbelte betalingen krever ingen samtidighet og skjer også på SQLite: det holder at en skriving etter portkallet feiler.

**Bevis.** PostgreSQL 16.16, uendret ledger-vault, standardportene uten forsinkelse. Før oppgjør hadde kildekontoen saldo 100 000 og reservert 50 000, med fem godkjente overføringer på 10 000 hver. Fem samtidige `settleTransfer` på de fem overføringene ga 5 × 200 og fem wire-kall på til sammen 50 000. Etterpå hadde kildekontoen saldo 80 000 og reservert 30 000, og målkontoen saldo 30 000: 50 000 er sendt, men bare 20 000 er trukket fra kildekontoen. Tallene varierer med timingen; i den opprinnelige kjøringen ble bare 10 000 trukket. To samtidige `initiateTransfer` på 80 000 mot en saldo på 100 000 ble begge godtatt i 10 av 10 runder. Ved oppgjør fikk den andre 422 `InvariantViolation`, men `executeWire` var kalt for begge med 80 000 hver, og overføringen sto fortsatt som `approved`. Rekkefølgen i `settleTransfer` ble også prøvd på SQLite gjennom testharnessen: da `JournalEntry.insert` feilet med 409 `UniqueConflict` etter at wire-porten hadde godtatt, ble idempotensreservasjonen fjernet, og et nytt forsøk med samme `Idempotency-Key` ga 200 og et nytt wire-kall. Ett oppgjør ga altså to kall til `executeWire`. Reproduksjon av saldotapet krever en PostgreSQL-server.

**Forslag til endring.**
1. Rammeverket: gi `ReadWriteRepo` (`packages/srv-codegen/src/emit-handlers.ts:43-47`) to nye medlemmer, implementert i `makeReadWriteRepo` (`packages/srv-codegen/src/emit-router.ts:239-318`), som i diffen under. `findByIdForUpdate(id)` er som `findById`, men med `FOR UPDATE` når `tx.dialect === "postgres"`; på SQLite holder transaksjonen allerede skrivelåsen. `update(id, patch, opts?)` med `opts.expectedVersion` legger feltet med `optimistic_lock` til i `WHERE` og kaster 409 `VersionConflict` når ingen rad ble endret.
2. `examples/ledger-vault/src/handlers/settleTransfer.ts`: erstatt `findById` på linje 14-15 med `findByIdForUpdate` på begge kontoene i stigende `id`-rekkefølge (fast rekkefølge hindrer vranglås). Flytt portkallet og `SettlementRejected`-sjekken (linje 20-35) ned til rett før `ctx.tx.Transfer.update` på linje 83, altså etter saldooppdateringene, `JournalEntry.insert` og de to `LedgerLine.insert`. Da kommer `CHECK`- og `UNIQUE`-feil før betalingen sendes. Helt trygt blir det først når wire-kallet gjøres av en outbox-forbruker, og den finnes ikke i dag ([TX-9](#tx-9), se også `examples-16`).
3. `examples/ledger-vault/src/handlers/initiateTransfer.ts`: les kildekontoen på nytt med `findByIdForUpdate(fromAccount.id)` før tilgjengelig saldo regnes ut på linje 51, og bruk den låste raden både der og i `update` på linje 122-124.
4. Gjør det samme for `Product` i `placeOrder.ts` og `InventoryStock` i `adjustInventory.ts`.
5. Oppdater `docs/SRV-1-SPEC.md:159` (steg 10 lister repo-metodene) og `docs/AUTHORING-GUIDE.md` avsnitt 6, og regenerer alle eksemplene med `srv gen`.

```diff
--- a/packages/srv-codegen/src/emit-handlers.ts
+++ b/packages/srv-codegen/src/emit-handlers.ts
@@ -42,6 +42,7 @@ export interface ReadRepo<Row> {
 
 export interface ReadWriteRepo<Row> extends ReadRepo<Row> {
+  findByIdForUpdate(id: string): Promise<Row | null>;
   insert(data: Partial<Row>): Promise<Row>;
-  update(id: string, patch: Partial<Row>): Promise<Row>;
+  update(id: string, patch: Partial<Row>, opts?: { expectedVersion?: number }): Promise<Row>;
   delete(id: string): Promise<void>;
 }
--- a/packages/srv-codegen/src/emit-router.ts
+++ b/packages/srv-codegen/src/emit-router.ts
@@ -248,4 +248,13 @@ function makeReadWriteRepo(
   return {
     ...read,
+    async findByIdForUpdate(id: string) {
+      const col = new ParamCollector(tx.dialect);
+      const lockSql = tx.dialect === "postgres" ? " FOR UPDATE" : "";
+      const rows = await tx.query<Record<string, unknown>>(
+        \`SELECT * FROM \${tbl} WHERE "id" = \${col.add(id)} LIMIT 1\${lockSql}\`,
+        col.values,
+      );
+      return rows[0] ? convertRow(rows[0], entity, tx.dialect) : null;
+    },
     async insert(data: Partial<Record<string, unknown>>) {
       const now = new Date().toISOString();
@@ -282,5 +291,9 @@ function makeReadWriteRepo(
       return convertRow(row, entity, tx.dialect);
     },
-    async update(id: string, patch: Partial<Record<string, unknown>>) {
+    async update(
+      id: string,
+      patch: Partial<Record<string, unknown>>,
+      opts?: { expectedVersion?: number },
+    ) {
       const updates: Record<string, unknown> = { ...patch };
       if ("updated_at" in entity.fields && updates.updated_at === undefined) {
@@ -305,6 +318,17 @@ function makeReadWriteRepo(
       }
       const setSql = setParts.join(", ");
-      const idPh = collector.add(id);
-      await tx.execute(\`UPDATE \${tbl} SET \${setSql} WHERE "id" = \${idPh}\`, collector.values);
+      let whereSql = \`"id" = \${collector.add(id)}\`;
+      if (opts?.expectedVersion !== undefined) {
+        if (!optLockField) throw new Error(\`Entity "\${entityName}" has no optimistic_lock field.\`);
+        whereSql += \` AND \${quoteIdent(optLockField)} = \${collector.add(opts.expectedVersion)}\`;
+      }
+      const res = await tx.execute(\`UPDATE \${tbl} SET \${setSql} WHERE \${whereSql}\`, collector.values);
+      if (res.changes === 0 && opts?.expectedVersion !== undefined) {
+        throw new SrvDomainError(
+          "VersionConflict",
+          409,
+          \`"\${entityName}" row "\${id}" was changed by another request.\`,
+        );
+      }
       const updated = await read.findById(id);
       if (!updated) throw new Error(\`Updated row "\${id}" not found in "\${entityName}".\`);
```

Ingen sjekk i rammeverket fanger dette i dag: `srv check` ser ikke handlerkode, og testene kjører bare SQLite med én forespørsel om gangen. En PostgreSQL-integrasjonstest med samtidige kommandoer ville fanget det.

**Regresjonstest.** I `examples/ledger-vault/test/ledger-vault.e2e.test.ts` på SQLite: en handler som kaller `update(id, patch, { expectedVersion })` med feil versjon, skal gi 409 `VersionConflict` og la raden stå urørt. Samme fil: legg inn en `journal_entry` med den `entry_ref` som `settleTransfer` vil lage (`JE-<reference_code>`), kall `settleTransfer` med en port som teller kall, og forvent 409 `UniqueConflict` og null kall til `executeWire`. Med en falsk `DbAdapter` som har `dialect: "postgres"`: `findByIdForUpdate` skal sende SQL som slutter med `FOR UPDATE`. I en PostgreSQL-integrasjonstest: fem samtidige `settleTransfer` fra samme konto; forvent at kildekontoens saldo er redusert med summen av de oppgjorte overføringene, og at antall wire-kall er lik antall 200-svar.

**Utprøvd.** Ja, i en kopi av repoet: diffen over lagt inn, eksemplene regenerert, og `settleTransfer` og `initiateTransfer` endret som i punkt 2 og 3; mot PostgreSQL 16.16 ga fem samtidige `settleTransfer` saldo 50 000 på begge kontoene og reservert 0 i 3 av 3 kjøringer (før endringen 80 000 på kildekontoen og 20 000 på målkontoen), to samtidige `initiateTransfer` på 80 000 ble begge godtatt i 0 av 10 runder (10 av 10 før), og tilfellet med `UniqueConflict` ga null wire-kall ved feilen og ett etter nytt forsøk; 88 av 88 tester grønne. Punkt 4 er ikke prøvd.

<a name="tx-4"></a>

### TX-4: Idempotens-TTL virker ikke på PostgreSQL: utløpte nøkler blir aldri frigitt

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-5`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:643`, `packages/srv-sql/src/ddl.ts:251-252`

**Hva er galt.** Utløp testes med `String(existing.expires_at ?? "") <= nowIso`. På PostgreSQL er kolonnen `TIMESTAMPTZ`, og `pg`-driveren returnerer et `Date`-objekt. `String(date)` begynner med en ukedag ("Tue Dec 29 2026 ..."), og en bokstav sorteres alltid etter sifferet en ISO-streng begynner med. Sammenligningen er derfor alltid usann, og grenen som sletter den utløpte raden og reserverer nøkkelen på nytt, kjøres aldri. `idempotency_ttl_seconds` har dermed ingen virkning: fullførte nøkler spilles av for alltid, og en `in_progress`-rad etter en krasj ([TX-5](#tx-5)) gir 409 for alltid. Det bryter med `docs/SRV-1-SPEC.md:151` og punkt 1.4 i `docs/LESSONS-LEARNED.md`.

**Når det slår til.** PostgreSQL-adapteren med standard typeparsere i `pg`. SQLite lagrer ISO-tekst og frigir riktig. Virkningen er avgrenset: gamle svar spilles av, og en fastlåst nøkkel må byttes ut med en ny.

**Bevis.** PostgreSQL 16.16 med uendret taskhub-router: driveren returnerte `expires_at` som `Date`. Samme nøkkel etter at raden var utløpt for en time siden, ga 200 som avspilling av det gamle svaret, og det var fortsatt bare én oppgave. Utløpt nøkkel med annen payload ga 422 `IdempotencyKeyReused`. En `in_progress`-rad utløpt for en time siden ga 409 `IdempotencyConflict`. Samme scenario på SQLite: kommandoen kjøres på nytt (to oppgaver), og den utløpte `in_progress`-raden gir 200.

**Forslag til endring.**
1. I `emitRouter` (`packages/srv-codegen/src/emit-router.ts`): legg til en hjelpefunksjon etter `sha256` (linje 73-75) og bruk den på linje 643. `DELETE`-setningen på linje 646 sammenligner allerede i SQL og kan stå.
2. Regenerer alle eksemplene med `srv gen`.

```diff
--- a/packages/srv-codegen/src/emit-router.ts
+++ b/packages/srv-codegen/src/emit-router.ts
@@ -75,4 +75,8 @@ function sha256(input: string): string {
 }
 
+function toEpochMs(v: unknown): number {
+  return v instanceof Date ? v.getTime() : Date.parse(String(v ?? ""));
+}
+
 function parseIdempotencyKey(header: string | null): string | null {
   if (!header) return null;
@@ -641,5 +645,5 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
             );
             let existing = existingRows[0];
-            if (existing && String(existing.expires_at ?? "") <= nowIso) {
+            if (existing && toEpochMs(existing.expires_at) <= now.getTime()) {
               const delExpCol = new ParamCollector(db.dialect);
               await db.execute(
```

**Regresjonstest.** Testen trenger ikke PostgreSQL. I `examples/taskhub/test/taskhub.e2e.test.ts`: pakk inn `createSqliteAdapter` slik at `query()` gjør `expires_at` i resultatradene om til `Date`, slik `pg` gjør, og gi adapteren til `createServer` fra `gen/router.ts`. Kjør `createTask` med en nøkkel, sett `expires_at` tilbake i tid, og kjør samme kall igjen. Forvent at svaret mangler `Idempotent-Replayed`, og at `task` har to rader.

**Utprøvd.** Ja, i en kopi av repoet: diffen over lagt inn og eksemplene regenerert; mot PostgreSQL 16.16 ga samme nøkkel etter utløp 200 uten avspilling og to oppgaver, en utløpt `in_progress`-rad ga 200, og ingen utløpte rader sto igjen; testoppsettet over ga avspilling og én rad mot dagens router og ny kjøring og to rader med endringen; 88 av 88 tester grønne.

<a name="tx-5"></a>

### TX-5: Krasj mellom nøkkelreservasjon og COMMIT blokkerer idempotensnøkkelen i hele TTL-en

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-6`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:620-695` og `:883-911`, `docs/API-DESIGN-RATIONALE.md:67`

**Hva er galt.** Steg 5 committer en `in_progress`-rad før transaksjonen starter, med `expires_at` lik hele TTL-en for avspilling (86 400 sekunder som standard). Bare `catch`-blokken i samme prosess fjerner raden igjen. Dør prosessen mens handleren kjører (deploy, minnemangel, krasj), får hvert nytt forsøk med samme nøkkel 409 `IdempotencyConflict` med teksten "Retry with the same key", og det kan ikke lykkes før `expires_at`. Det finnes ingen leietid (lease), eier-ID eller opprydding ved oppstart. `docs/API-DESIGN-RATIONALE.md:67` lover likevel "exactly-once effects across retries and crashes".

**Når det slår til.** Prosessen dør etter reservasjonen i steg 5 og før `COMMIT`, uansett dialekt. Selve forretningstransaksjonen rulles rent tilbake; bare nøkkelen blokkeres, i 24 timer som standard og for alltid på PostgreSQL ([TX-4](#tx-4)). Har en port allerede utført en ekstern sideeffekt, vil et forsøk med ny nøkkel gjenta den.

**Bevis.** Uendret ledger-vault på en fildatabase der porten henger: serveren ble drept med SIGKILL midt i handleren og startet på nytt mot samme fil. To forsøk med samme nøkkel ga begge 409 `IdempotencyConflict`. Idempotensraden hadde `status = in_progress`, `created_at` 2026-12-28T15:53:49.884Z og `expires_at` 2026-12-29T15:53:49.884Z. Ingen overføringsrad var lagret.

**Forslag til endring.**
1. Gi reservasjonen kort leietid. I steg 5 (`emit-router.ts:622-633`) skriver `INSERT` `expires_at = now + min(ttlSec, leietid)`, der leietiden er `config.idempotencyLeaseSeconds ?? 60`, et nytt valgfritt felt i `ServerConfig` (`emit-router.ts:25-29`). Grenen for utløpte rader (linje 643-658) overtar da reservasjonen fra en død prosess etter høyst ett minutt.
2. Forleng til full TTL ved fullføring: begge `UPDATE ... SET "status" = 'completed'` (linje 867 og 897) setter også `"expires_at"` til `now + ttlSec`. `nowIso` og `expiresAt` er i dag lokale i `if`-blokken i steg 5; lagre dem i to variabler deklarert ved siden av `claimedKey` (linje 566), i skissen kalt `claimStamp` og `completedExpiresAt`.
3. Hindre at en overtatt reservasjon fullføres to ganger: legg `AND "status" = 'in_progress' AND "created_at" = <reservasjonens nowIso>` til i de to `UPDATE`-setningene, og `AND "created_at" = ...` i `DELETE` på linje 906. I transaksjonen (linje 867) kastes `SrvDomainError("IdempotencyConflict", 409, ...)` når `changes !== 1`, slik at den som mistet reservasjonen, ruller tilbake.
4. Rett `docs/API-DESIGN-RATIONALE.md:67`: garantien gjelder effekter i databasen; sideeffekter gjennom porter er minst-én-gang, både ved krasj og når transaksjonen feiler etter portkallet ([TX-3](#tx-3)). Beskriv leietiden i `docs/SRV-1-SPEC.md:150-154`.
5. Regenerer alle eksemplene med `srv gen`.

```ts
// steg 5, etter `const expiresAt = ...` (linje 625)
const leaseSec = Math.min(ttlSec, config.idempotencyLeaseSeconds ?? 60);
const leaseExpiresAt = new Date(now.getTime() + leaseSec * 1000).toISOString();
// tryClaim (linje 630): bind leaseExpiresAt i stedet for expiresAt
// etter `claimedKey = idemKey;` (linje 694):
claimStamp = nowIso;
completedExpiresAt = expiresAt;

// fullføring i transaksjonen (linje 866-869). completeSql er dagens SQL-tekst med to tillegg:
//   SET ..., "invalidates_json" = ..., "expires_at" = ${updCol.add(completedExpiresAt)}
//   WHERE ... AND "idem_key" = ... AND "status" = 'in_progress' AND "created_at" = ${updCol.add(claimStamp)}
const done = await tx.execute(completeSql, updCol.values);
if (done.changes !== 1) {
  throw new SrvDomainError("IdempotencyConflict", 409, "The idempotency claim expired and was taken over by a retry.");
}
```

Kallene til `updCol.add(...)` må stå i samme rekkefølge som i SQL-teksten, fordi SQLite bruker posisjonelle `?`. Leietiden må være lengre enn den tregeste handleren. Er den for kort, kan et nytt forsøk starte parallelt på PostgreSQL; punkt 3 sørger for at bare ett av dem committer, men portkall kan da skje to ganger.

Reservasjonen blir stående som egen commit utenfor transaksjonen. I ytelseseksperimentet kostet den commiten 0,643 ms per kommando mot en databasefil med adapterens standardinnstillinger (539 kommandoer/s med `Idempotency-Key` mot 874 uten) og 0,046 ms med WAL og `synchronous=NORMAL`. Å flytte reservasjonen inn i transaksjonen ville fjerne både kostnaden og den fastlåste nøkkelen, men da ville et samtidig forsøk med samme nøkkel på PostgreSQL vente på den første transaksjonen i stedet for å få 409 straks, `cache_domain_errors` måtte lagre svaret med en ny `INSERT` etter `ROLLBACK`, og rekkefølgen mellom steg 5 og 6 i `docs/SRV-1-SPEC.md` ville endres. Leietiden løser krasjtilfellet uten disse endringene.

**Regresjonstest.** I `examples/taskhub/test/taskhub.e2e.test.ts` med `createTestHarness`: (a) en `createTask`-handler som leser `_srv_idempotency` via `harness.db` mens den kjører; forvent at `expires_at` minus `created_at` er høyst 60 sekunder der, og 86 400 sekunder etter fullføring. (b) Kjør en kommando, sett raden tilbake til `in_progress` med `expires_at` ett minutt tilbake i tid (simulert krasj), og kall igjen med samme nøkkel og payload; forvent 200 uten `Idempotent-Replayed`. (c) En handler som endrer reservasjonens `created_at` via `harness.db` før den returnerer; forvent 409 `IdempotencyConflict` og ingen rad i `task`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 til 3 lagt inn i emitteren og eksemplene regenerert; på SQLite ga (a) 60 sekunder under kjøring og 86 400 etter fullføring, (b) 200 uten avspilling og (c) 409 uten ny rad, og avspilling og `IdempotencyKeyReused` virket som før; på PostgreSQL 16.16 med 0,1 sekunders leietid og en handler som venter 300 ms fikk det første forsøket 409 `IdempotencyConflict` og det nye forsøket 200, med én rad i `task` og to handlerkall; 88 av 88 tester grønne.

<a name="tx-6"></a>

### TX-6: Ingen test dekker rollback etter skriving, frigivelse av idempotensnøkkel eller NOT NULL i DDL

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `guardrails-11`; se også `sql-12`, `guardrails-8`
- **Sted:** `packages/srv-sql/src/adapter.ts:99`, `packages/srv-codegen/src/emit-router.ts:906`, `packages/srv-sql/src/ddl.ts:330-332`, `examples/taskhub/test/taskhub.e2e.test.ts:201-212`

**Hva er galt.** Tre bevisst innførte feil passerer alle 88 tester: SQLite-adapteren kjører `COMMIT` i stedet for `ROLLBACK` når transaksjonsfunksjonen kaster, `in_progress`-raden slettes ikke etter et mislykket forsøk, og `NOT NULL` utelates for påkrevde kolonner. Dokumentasjonen lover at kommando og outbox er atomiske, men ingen test lar en handler feile etter at den har skrevet. Taskhub-testen med "rollback" i navnet avvises av handlerens egen `AlreadyArchived`-sjekk før noe er skrevet, så den passerer enten transaksjonen ruller tilbake eller ikke.

**Når det slår til.** Dette er en egenskap ved testsuiten, uten forutsetninger under kjøring. Konsekvensen er at en regresjon i rollback-stien, der [TX-1](#tx-1) ligger, ikke oppdages. Den utelatte `NOT NULL` betyr minst i praksis, fordi routeren fortsatt validerer påkrevde inputfelt.

**Bevis.** Utgangspunktet er 88 av 88 tester grønne. Med `COMMIT` i stedet for `ROLLBACK`: 88 av 88. En handler som setter inn en oppgave, sender en hendelse og deretter kaster, ga da status 500 med én rad igjen i `task` og én i `_srv_outbox`; uendret kode gir 500 og ingen rader. Uten frigivelse av nøkkelen: 88 av 88, selv om emitteren og alle 7 genererte routere var endret; et nytt forsøk ga da `IdempotencyConflict` med en `in_progress`-rad stående igjen, mot `VersionConflict` og ingen rad med uendret kode. Uten `NOT NULL`: 88 av 88, med 29 endrede filer.

**Forslag til endring.**
1. Ny fil `packages/srv-sql/test/adapter.test.ts`: `createSqliteAdapter(":memory:")`, én tabell, en `db.transaction` som setter inn en rad og kaster. Forvent at løftet avvises og at tabellen er tom; en vellykket transaksjon skal etterlate én rad.
2. I `examples/taskhub/test/taskhub.e2e.test.ts`: `createTestHarness` med en `createTask` som kaller den ekte handleren (som skriver `Task` og `TaskCreated`) og deretter kaster `new Error("boom")` så lenge et flagg er satt. Første kall med nøkkel `k1`: forvent 500 og ingen rader i `task`, `_srv_outbox` eller `_srv_idempotency`. Slå av flagget og kall igjen med `k1`: forvent 200 uten `Idempotent-Replayed`, én rad i `task` og én i `_srv_outbox`.
3. I `packages/srv-sql/test/sql.test.ts`: bruk `seedDb(createTaskHubSpec())` og forvent at en `INSERT INTO "task"` med `title` lik `NULL` avvises med `NOT NULL constraint failed`, og at `generateDDL(spec, "postgres")` inneholder `"title" TEXT NOT NULL`.

**Regresjonstest.** Forslaget er testene. Kontroller dem ved å gjeninnføre hver av de tre feilene: bytt `ROLLBACK` med `COMMIT` i `adapter.ts:99`, fjern `DELETE` i `emit-router.ts:903-909` (og regenerer), og fjern `NOT NULL` i `ddl.ts:330-332`. Hver endring skal gi minst én rød test.

**Utprøvd.** Ja, i en kopi av repoet: de tre testene skrevet som beskrevet, sammen med regresjonstestene for [TX-1](#tx-1) og [TX-7](#tx-7) (8 nye tester i alt); 96 av 96 grønne i kopien med endringene fra [TX-1](#tx-1) til [TX-5](#tx-5) og [TX-7](#tx-7), og hver av de tre gjeninnførte feilene ga røde tester (henholdsvis 4, 1 og 1).

<a name="tx-7"></a>

### TX-7: SQLite-adapteren mangler WAL og `busy_timeout`: en ekstra tilkobling gir 500 på skriving

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Observert under verifiseringen
- **Funn:** —
- **Sted:** `packages/srv-sql/src/adapter.ts:52-54`, `packages/srv-codegen/src/emit-router.ts:118-132`

**Hva er galt.** `createSqliteAdapter` setter bare `PRAGMA foreign_keys = ON`. Databasen går dermed i standard journalmodus uten ventetid på låser. Holder en annen tilkobling en lesetransaksjon på samme fil, feiler skrivingen straks med `database is locked`, og routeren svarer 500 `InternalError`. En backup- eller rapportjobb, `sqlite3` på kommandolinjen eller en ekstra prosess gir altså 500 på skriving så lenge den leser.

**Når det slår til.** Bare fildatabaser med mer enn én tilkobling. Aldri med `:memory:`, og aldri når serverprosessen er alene om filen.

**Bevis.** Under verifiseringen svarte uendret taskhub-server 500 `InternalError` på `createTask` mens en annen tilkobling holdt en lesetransaksjon på databasefilen, og 200 igjen da leseren lukket. Målt på adapternivå med en transaksjon som gjør én `INSERT` mens en annen tilkobling holder `BEGIN; SELECT` åpen: dagens adapter feiler straks med `database is locked`, med bare `PRAGMA busy_timeout = 2000` feiler den etter 2 003 ms, og med `PRAGMA journal_mode = WAL` lykkes den straks.

**Forslag til endring.**
1. Gi `createSqliteAdapter` (`packages/srv-sql/src/adapter.ts:52-54`) en valgfri andre parameter `options: SqliteAdapterOptions = {}` med `journalMode?: "wal" | "delete"` og `busyTimeoutMs?: number`, og eksporter typen fra `packages/srv-sql/src/index.ts`. Rett etter `PRAGMA foreign_keys = ON;`: kjør `PRAGMA journal_mode = WAL;` når `filename !== ":memory:"` og `journalMode` ikke er `"delete"`, og `PRAGMA busy_timeout` med `busyTimeoutMs ?? 2000`. WAL lar lesere og skriveren arbeide samtidig; `busy_timeout` dekker to prosesser som skriver.
2. `node:sqlite` er synkron, så ventetiden i `busy_timeout` blokkerer hele hendelsesløkken. Hold standardverdien kort. Kapittelet «Ytelse og skalering» foreslår de samme pragmaene av ytelseshensyn, med `synchronous` som et tredje valg og 5 000 ms som standard ventetid; gjør de to endringene samlet og velg én standardverdi.
3. I `mapDbError` (`packages/srv-codegen/src/emit-router.ts:118-132`): kartlegg meldinger som inneholder `database is locked` til 503 `DatabaseBusy` i stedet for 500, slik at klienten vet at forsøket kan gjentas. Regenerer alle eksemplene med `srv gen`.
4. Dokumenter i `docs/AUTHORING-GUIDE.md` avsnitt 7 at WAL lager `-wal`- og `-shm`-filer ved siden av databasen og ikke virker på nettverksfilsystemer, og legg `*.db-wal` og `*.db-shm` til i `.gitignore` (i dag dekkes bare `*.sqlite-wal` og `*.sqlite-shm`).

**Regresjonstest.** I `packages/srv-sql/test/adapter.test.ts`: opprett en fildatabase i en katalog fra `mkdtempSync`, åpne en ekstra `DatabaseSync` som kjører `BEGIN; SELECT ...` og lar transaksjonen stå åpen, og forvent at `db.transaction` med en `INSERT` lykkes.

**Utprøvd.** Ja, i en kopi av repoet: pragmaene og alternativene i punkt 1 og kartleggingen i punkt 3 lagt inn og eksemplene regenerert; skrivingen lykkes mens en annen tilkobling holder en lesetransaksjon, og regresjonstesten er rød mot dagens adapter og grønn med endringen; 88 av 88 tester grønne.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="tx-8"></a>TX-8 | `runtime-17`, `blackbox-16` | Alle aktører uten `id` deler nøkkelrom for idempotens (`actor.id ?? "anonymous"`, `packages/srv-codegen/src/emit-router.ts:618`): to anonyme besøkende med samme nøkkel og samme payload får samme lagrede svar, og med ulik payload får den andre 422 `IdempotencyKeyReused` uten at noe opprettes. Innloggede aktører er riktig atskilt. | Dokumenter i `docs/SRV-1-SPEC.md:150` at anonyme nøkler må være tilfeldige (UUID), og gi `AuthResult` i `packages/srv-codegen/src/emit-types.ts:70` et valgfritt `idempotencyScope` som `emit-router.ts:618` bruker som `anon:<scope>` i stedet for `"anonymous"` når `authenticate` selv returnerer den anonyme aktøren med for eksempel en sesjons-ID; regenerer alle eksemplene med `srv gen`. | S |
| <a name="tx-9"></a>TX-9 | `runtime-18`; se også `examples-16` | `_srv_idempotency` og `_srv_outbox` vokser uten grense: utløpte nøkler slettes bare når samme nøkkel brukes igjen, ingenting leser outboxen eller setter `processed_at`, og dokumentasjonen sier ikke at opprydding og videresending er appens ansvar. Etter 60 kommandoer lå det 60 idempotensrader (50 utløpte) og 60 ubehandlede outbox-rader. | Legg en eksportert oppryddingsfunksjon i `packages/srv-sql` som sletter rader i `_srv_idempotency` med `expires_at <= now`, legg indekser på `_srv_idempotency("expires_at")` og `_srv_outbox("processed_at")` til i `generateDDL` (`packages/srv-sql/src/ddl.ts:242-304`), og beskriv opprydding og outbox-forbruker i `docs/AUTHORING-GUIDE.md` avsnitt 6; regenerer alle eksemplene med `srv gen`; skisse og målinger for oppryddingen står i kapittelet «Ytelse og skalering», og outbox-forbrukeren i «Eksempelappene». | S |

## Sikkerhetsnettene: srv diff og srv test-auth

Begge verktøyene gjør det de sier for endringene de faktisk sammenligner: utvidet `permit`, fjernet `forbid`, `allow.public()`, nye klienter på en operasjon og nye roller i `managed_by_roles` gir exit 1 med `--fail-on-security-review`, og `srv test-auth` fanger slettet `row_scope`, slettet feltpolicy på felt et view velger direkte, nye basisfelt, endret `default_role` og omdøpte operasjoner med videre policy. Svakhetene ligger i det de ikke ser: `srv diff` merker sletting av en hel begrensende policyblokk som innstramming ([GUARD-1](#guard-1)) og leser bare en kort liste attributter ([GUARD-2](#guard-2)), og matrisen i `srv test-auth` registrerer verken `include` eller view som ikke gir syntetiske rader ([GUARD-3](#guard-3)). [GUARD-1](#guard-1) og [GUARD-2](#guard-2) betyr mest, fordi `srv diff --fail-on-security-review` er leddet som skal sende tilgangsendringer til et menneske; sletting av feltpolicyen på `User.email` passerer begge verktøyene uten varsel i alle sju eksempelappene. Ingen av funnene er hull en angriper kan nå i kjørende kode. De er falske negative (og i [GUARD-5](#guard-5) og [GUARD-10](#guard-10) falske positive) i kontrollen av spesifikasjonsendringer, og de forutsetter at noen med skrivetilgang til `spec/` gjør endringen.

<a name="guard-1"></a>

### GUARD-1: `srv diff` merker sletting av `row_scope` eller en feltpolicy som innstramming

- **Alvorlighet:** høy · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-1`, `guardrails-5`
- **Sted:** `packages/srv-format/src/diff.ts:14-60`, `packages/srv-format/src/diff.ts:310-321`, `packages/srv-format/src/diff.ts:488`

**Hva er galt.** `diffPolicies` behandler en manglende `PolicyBlock` som tomme `permit`- og `forbid`-mengder (`oldPol?.permit ?? []`). Når en hel `view.row_scope` eller `entity.visibility.fields.<felt>` slettes, ser det derfor ut som «fjernet permit», og endringen rapporteres som `POLICY_TIGHTENED` uten `securityReviewRequired`. På disse to stedene betyr en manglende blokk det motsatte: ingen ekstra radbegrensning, og feltet er synlig for alle som kan lese raden. `srv diff --fail-on-security-review` gir exit 0 mens flere rader eller felt blir synlige, og notatteksten sier «Policy is stricter». `README.md:41` lover obligatorisk godkjenning av `POLICY_WIDENED`, og `docs/API-DESIGN-RATIONALE.md:130` sier at slike utvidelser stopper CI.

**Når det slår til.** Når noen med skrivetilgang til `spec/` (utvikler eller kodeagent) sletter en hel `row_scope` eller feltpolicy som bare har `permit`-uttrykk. Det samme skjer når en spesifikasjon går fra innebygd `User` til en eksplisitt `entity("User")` uten feltpolicy på `email`, og ved skrivefeilen `row_scop:` i `view()`: `srv build` og `srv check` passerer uten advarsler, og bare `tsc` protesterer (TS2561). Har blokken også `forbid`-uttrykk, slår `removedForbid` til og endringen flagges. Svekkelse inne i en eksisterende blokk flagges også. `srv test-auth` fanger slettingen bare når feltet eller raden observeres av et view som gir syntetiske rader (se [GUARD-3](#guard-3)).

**Bevis.** Kjørt mot taskhub med CLI-en og med generert app før og etter endringen. Slettet `myAssignedTasks.row_scope`: rollen `member` via klienten `mobile` får `[t1, t4]` før og `[t1, t2, t3, t4]` etter. Slettet feltpolicy på `Task.internal_cost_cents`: rollen `viewer` ser 50 000 og 999 900 der feltet før var utelatt. Slettet feltpolicy på `User.email`: `member` ser `admin@acme.test` gjennom `assignee`. I alle tre tilfellene skriver `srv diff` én linje `[COMPAT] POLICY_TIGHTENED` og gir exit 0. `srv test-auth` mot opprinnelig snapshot feiler for de to første, men svarer `Snapshot matched` for `User.email`. De sju eksempelspesifikasjonene har 46 slike blokker; slettes de én om gangen, er spesifikasjonen gyldig hver gang, 11 flagges og 35 merkes bare `POLICY_TIGHTENED`. Reproduksjon (forutsetter `pnpm -r build`):

```sh
cd examples/taskhub && T=$(mktemp -d)
node -e 'const fs=require("fs");const s=JSON.parse(fs.readFileSync("dist/srv.json","utf8"));delete s.views.myAssignedTasks.row_scope;fs.writeFileSync(process.argv[1],JSON.stringify(s))' "$T/new.srv.json"
node ../../packages/srv-cli/dist/bin.js diff dist/srv.json "$T/new.srv.json" --fail-on-security-review; echo "exit=$?"
# [COMPAT] POLICY_TIGHTENED view.myAssignedTasks.row_scope ... exit=0
```

**Forslag til endring.**
1. I `diffPolicies` (`packages/srv-format/src/diff.ts:14`): behandle fravær eksplisitt før mengdene bygges. Bare `ViewDef.row_scope` og `EntityVisibility.fields` er valgfrie i `packages/srv-format/src/types.ts`, så `undefined` kan bare komme fra disse to stedene. Blokk fjernet gir `POLICY_WIDENED` med `securityReviewRequired: true`; blokk lagt til gir `POLICY_TIGHTENED`.
2. I løkken over feltpolicyer (`diff.ts:314`): hopp over felt som er fjernet fra entiteten. Uten dette gir sletting av et beskyttet felt (som må ta feltpolicyen med seg) en `POLICY_WIDENED`.
3. Samme endring retter speilbildet av feilen: i dag merkes en ny `row_scope` eller en ny feltpolicy som `POLICY_WIDENED` («grants broader access»), fordi den ser ut som «ny permit».
4. Ingen ny endringstype trengs, så listene over typer som krever godkjenning (`AGENTS.md:13`, `README.md:41`) gjelder uendret.

```diff
--- a/packages/srv-format/src/diff.ts
+++ b/packages/srv-format/src/diff.ts
@@ -18,6 +18,27 @@ function diffPolicies(
   contractChanges: ContractChange[],
 ) {
   if (!oldPol && !newPol) return;
+  // An absent block only occurs at the optional sites (view.row_scope and
+  // entity.visibility.fields.<field>), where absent means "no restriction".
+  if (!oldPol || !newPol) {
+    contractChanges.push(
+      newPol
+        ? {
+            kind: "POLICY_TIGHTENED",
+            target,
+            breaking: false,
+            note: "Restricting policy block was added. May block existing flows safely.",
+          }
+        : {
+            kind: "POLICY_WIDENED",
+            target,
+            breaking: false,
+            securityReviewRequired: true,
+            note: "Restricting policy block was removed; rows or fields it hid are now visible. Requires security review.",
+          },
+    );
+    return;
+  }
   const oldPermit = new Set((oldPol?.permit ?? []).map(canonicalExpr));
   const newPermit = new Set((newPol?.permit ?? []).map(canonicalExpr));
   const oldForbid = new Set((oldPol?.forbid ?? []).map(canonicalExpr));
@@ -312,6 +333,8 @@ export function diffSpecs(oldSpec: SrvSpec, newSpec: SrvSpec): SpecDiff {
       ...Object.keys(newEnt.visibility.fields ?? {}),
     ]);
     for (const fname of visFieldNames) {
+      // A dropped field takes its policy with it; that is not a widening.
+      if (!(fname in newFields) && !renamedSources.has(fname)) continue;
       diffPolicies(
         `entity.${entityName}.visibility.fields.${fname}`,
         oldEnt.visibility.fields?.[fname],
```

**Regresjonstest.** `packages/srv-format/test/format.test.ts`, i `describe("@srv/format diffSpecs")`: ta `baseSpec()`, gi den gamle spesifikasjonen `views.listItems.row_scope` (`row.owner_id == actor.id`) og `entities.Item.visibility.fields.title` (`actor.role == "admin"`), begge uten `forbid`, og la den nye mangle dem. Krev `diff.hasSecurityReviewChanges === true` og at hvert av de to målene har nøyaktig én oppføring, `POLICY_WIDENED`. Snu gammel og ny og krev bare `POLICY_TIGHTENED` og `hasSecurityReviewChanges === false`. I `packages/srv-cli/test/cli.test.ts` (testen på linje 130): gi `v1.views.listNotes` en `row_scope`, fjern den i `v2`, og krev `exitCode === 1` fra `runDiff(v1Path, v2Path, { failOnSecurityReview: true })`.

**Utprøvd.** Ja, i en kopi av repoet: endringen i diff-blokken over; reproduksjonen gir `[SEC-REVIEW] POLICY_WIDENED view.myAssignedTasks.row_scope` og exit 1, alle 46 slettingene flagges (11 før), og sletting av et felt sammen med feltpolicyen gir ingen `POLICY_WIDENED`; 88 av 88 tester grønne uten endringer, og regresjonstesten i `format.test.ts` feiler mot opprinnelig `diff.ts` og består etter endringen.

<a name="guard-2"></a>

### GUARD-2: `srv diff` leser bare en kort liste attributter; resten kan endres uten utslag

- **Alvorlighet:** høy · **Omfang:** L · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-2`, `guardrails-6`, `format-9`
- **Sted:** `packages/srv-format/src/diff.ts:76-148` (klienter og choice sets; `auth` leses aldri), `packages/srv-format/src/diff.ts:290-301` (felt: bare `type`), `packages/srv-format/src/diff.ts:324-337` (relasjoner: bare `on_delete`), `packages/srv-format/src/diff.ts:361-489` (view), `packages/srv-format/src/diff.ts:497-617` (kommandoer)

**Hva er galt.** `diffSpecs` er bygd som en positivliste: hver regel sammenligner én navngitt egenskap, og det som ikke har en regel, gir ingen linje i rapporten. Disse endringene gir derfor `Contract changes (0)` og exit 0: påkrevd `view.where`-ledd fjernet eller gjort valgfritt, nye felt i et view, nye eller utvidede `include`, endret `auth.default_role`, nytt choice set, utvidet `writes` eller `reads`, nye oppføringer i `errors`, ny `target` på en kommando, `idempotency` senket, `optimistic_lock_param` fjernet, `lock` fra `for_update` til `none`, `on_not_found` fjernet, løsnede `constraints`, hevet `max_limit`, klient-`auth` fra `session` til `api_key`, omdøpt tabell, endret `nullable` eller `unique` og fremmednøkkel pekt om. Nye view og kommandoer sjekkes bare for bokstavelig `{"lit": true}` og agentklient, så å slette `adminTaskAudit` og legge til `taskAudit` med videre tilgang rapporteres som `VIEW_REMOVED` og `VIEW_ADDED` uten krav om gjennomgang. Endret `view.from` gir bare `VIEW_FIELD_REMOVED` og `POLICY_TIGHTENED`.

**Når det slår til.** Ved spesifikasjonsendringer av typene over, gjort av noen med skrivetilgang. Rekkevidden er begrenset på tre måter. Nye felt og `include` filtreres fortsatt av målentitetens rad- og feltpolicyer. `view.where` er et spørringsfilter og ikke en autorisasjonsregel etter `docs/SRV-1-SPEC.md`, men nexus-erp bruker `where` som eneste tenant-avgrensning for flere entiteter (se `examples-1`). Og `srv test-auth` fanger noen av tilfellene: nye basisfelt, endret `view.from`, endret `default_role` og omdøpte operasjoner, men ikke fjernet `where`, nye `include` eller nytt choice set. Omdøpt entitet gir `DROP_ENTITY` og stopper på sperren for destruktive endringer, men uten krav om sikkerhetsgjennomgang. Funnet om de tre endringene som passerer alle ledd, ble nedjustert fra høy til middels fordi eksponeringen der er begrenset av entitetens egne policyer; rotårsaken beholder høy på grunn av `default_role`, omdøpte operasjoner og `where`.

**Bevis.** Mot taskhub; alle variantene passerer `srv check`, og alle gir exit 0 med `--fail-on-security-review`.
- Påkrevd `where`-ledd fjernet: `projectTasks(project_id=<ukjent>)` gir `[]` før og `[t1, t2, t3, t4]` etter; `Contract changes (0)`; `Snapshot matched`.
- `include` av `created_by` i et view agentklienten har: agenten får `{"id":"u-admin","name":"Ada Admin"}`; 0 endringer; `Snapshot matched`.
- `default_role` til `admin`: 0 endringer; DDL blir `"role" TEXT NOT NULL DEFAULT 'admin'`.
- View omdøpt med videre policy: `member` via `web` får 200 og 4 rader fra `taskAudit` (før: 403 på `adminTaskAudit`). Kommando omdøpt på samme måte: `member` via `mobile` arkiverer adminens oppgave med 200.
- Nytt choice set styrt av `viewer`: `options.create` gir 201 (før: 404); 0 endringer; `Snapshot matched`.
- `optimistic_lock_param` fjernet: `archiveTask` med `expected_version=99` gir 200 (før: 409). `idempotency` fra `required` til `none`: `archiveTask` uten `Idempotency-Key` gir 200 (før: 400).
- Tabell fra `task` til `tasks`: DDL blir `CREATE TABLE IF NOT EXISTS "tasks"`, og eksisterende rader blir liggende i `task`.
- `createTask.writes` utvidet med `Project` og `User`, og `include` lagt til i `myAssignedTasks` (taskhub) og `listInvoices` (clinic-care): 0 endringer, `Snapshot matched`, bygging, typesjekk og lint uten feil, 88 av 88 tester grønne. Handlerens `ctx.tx` har deretter insert, update og delete på `Project` og `User`.
- I andre eksempelapper: tre nye oppføringer i `errors` på `assignDispatch` (fleet-dispatch), og `reads: ["OrderItem"]` pluss `Product` i `writes` på `transitionOrderStatus` (marketplace-hub), gir begge `Contract changes (0)` og exit 0.

I den første gjennomgangen ble 44 svekkende endringer prøvd mot taskhub: 16 ble flagget og 28 ikke, hvorav om lag 15 gjelder tilgang og om lag 13 andre sikkerhetsegenskaper og databaseform. Reproduksjon med tre av endringene samtidig (forutsetter `pnpm -r build`):

```sh
cd examples/taskhub && T=$(mktemp -d)
node -e 'const fs=require("fs");const s=JSON.parse(fs.readFileSync("dist/srv.json","utf8"));s.auth.default_role="admin";s.entities.User.fields.role.default="admin";s.views.projectTasks.where.shift();s.commands.archiveTask.idempotency="none";fs.writeFileSync(process.argv[1],JSON.stringify(s))' "$T/new.srv.json"
node ../../packages/srv-cli/dist/bin.js diff dist/srv.json "$T/new.srv.json" --fail-on-security-review; echo "exit=$?"
# Database changes (0): / Contract changes (0): / exit=0
```

**Forslag til endring.**
1. Snu standarden i `diffSpecs`: legg til en generell sammenligning sist i funksjonen som finner alle stier der de to spesifikasjonene er ulike, og rapporter hver sti som ingen spesifikk regel dekker, som en ny `ContractChange` med `kind: "UNCLASSIFIED_CHANGE"`, stien som `target` og `securityReviewRequired: true`. Legg typen til i unionen i `packages/srv-format/src/types.ts:269-301`. Ukjente endringer går da til gjennomgang i stedet for å forsvinne.
2. Hold to lister med regulære uttrykk ved siden av (koden under er den som ble prøvd): `CLASSIFIED` for stier en spesifikk regel dekker i begge retninger, og `BENIGN` for stier uten betydning for tilgang eller data. `views.<v>.fields`, `include`, `sort_by`, `commands.<c>.idempotency` og `clients.<id>.auth` står ikke i `CLASSIFIED`, fordi dagens regler bare ser én retning. Inntil steg 3 er gjort, går derfor også vanlige endringer som et nytt felt i et view, og ren omrokkering av `auth.roles`, til gjennomgang.
3. Legg til spesifikke regler for det funnene viser, og flytt stien til `CLASSIFIED` for hver regel:
   - `auth.default_role` endret: `DEFAULT_ROLE_CHANGED`, krever gjennomgang.
   - Nytt choice set (`diff.ts:135` hopper over dem i dag): `CHOICE_SET_ROLES_WIDENED` med alle rollene i `field`.
   - `views.<v>.from` endret: `VIEW_FROM_CHANGED`, krever gjennomgang og er `breaking`.
   - Påkrevd `where`-ledd fjernet, gjort `optional` eller endret: `VIEW_FILTER_WEAKENED`, krever gjennomgang.
   - Felt lagt til i `views.<v>.fields`, og relasjon eller felt lagt til i `include` (rekursivt): `VIEW_FIELD_ADDED` og `VIEW_INCLUDE_ADDED`; krever gjennomgang når viewet har en klient med `actor_kind: "agent"` eller `auth: "none"`, etter samme prinsipp som `AGENT_EXPOSED`.
   - `idempotency` senket (`diff.ts:607` ser bare økning): `IDEMPOTENCY_WEAKENED`. `target.optimistic_lock_param` fjernet, `target.lock` fra `for_update` til `none`, `target.on_not_found` endret eller `target` lagt til eller fjernet: `TARGET_SAFETY_WEAKENED`. Navn lagt til i `writes` eller `uses_ports`: `COMMAND_CAPABILITY_WIDENED`. Alle krever gjennomgang.
   - `entities.<E>.table` endret: ny `DbChange` `RENAME_TABLE` med `destructive: true` (se `sql-13`). `nullable` fra sann til usann, `unique` lagt til eller `references` endret: `CHANGE_FIELD_CONSTRAINT` med `destructive: true`. Legg typene til i `DbChange` (`types.ts:253-267`).
   - `default_exposed` fra usann til sann for en klient som ikke er agent (`diff.ts:117-130` ser bare agentklienter): `AUTH_METHOD_WEAKENED`, hvis `default_exposed` får betydning ved kjøring (se forslaget om options-endepunktene i seksjonen «Generert router, inputvalidering og HTTP-lag»).
   - Løsnede `constraints` på input, hevet `query_limits`, klient-`auth` endret til noe annet enn `none`, fjernet invariant, endret `errors` eller `reads`: vanlige oppføringer uten krav om gjennomgang, slik at de i det minste står i rapporten.
4. View og kommandoer som legges til i samme diff som en operasjon på samme entitet fjernes (`VIEW_REMOVED` og `VIEW_ADDED` med samme `from`; `COMMAND_REMOVED` og `COMMAND_ADDED` med samme `target.entity`): sett `securityReviewRequired: true` på den nye og legg `access` og `row_scope` i `note`.
5. Endre listene over typer som krever godkjenning (`AGENTS.md:13`, `README.md:41`, `docs/API-DESIGN-RATIONALE.md:130`, `examples/taskhub/AGENTS.md:7` og `STARTER_AGENTS_MD` i `packages/srv-cli/src/commands.ts:102`) til «alle endringer merket `[SEC-REVIEW]`», slik at listen ikke må vedlikeholdes for hver ny type. Endringstypene er ikke en del av `srv.json`, så formatet er uendret.

```ts
// Paths for which a specific rule reports every access-relevant change.
const CLASSIFIED: RegExp[] = [
  /^clients\.[^.]+\.actor_kind$/,
  /^choice_sets\.[^.]+\.managed_by_roles$/,
  /^types\.[^.]+\.values$/,
  /^entities\.[^.]+$/,
  /^entities\.[^.]+\.fields\.[^.]+$/,
  /^entities\.[^.]+\.fields\.[^.]+\.(type|renamed_from|deprecated)$/,
  /^entities\.[^.]+\.visibility\./,
  /^entities\.[^.]+\.relations\.[^.]+\.on_delete$/,
  /^entities\.[^.]+\.invariants(\.|$)/,
  /^views\.[^.]+$/,
  /^views\.[^.]+\.clients$/,
  /^views\.[^.]+\.params\.[^.]+$/,
  /^views\.[^.]+\.(access|row_scope)(\.|$)/,
  /^commands\.[^.]+$/,
  /^commands\.[^.]+\.clients$/,
  /^commands\.[^.]+\.(input|output)\.[^.]+$/,
  /^commands\.[^.]+\.access\./,
];
// Paths with no bearing on access or stored data.
const BENIGN: RegExp[] = [/^service\./, /^clients\.[^.]+\.label$/, /^derived(\.|$)/];

function changedPaths(a: unknown, b: unknown, path: string, out: string[]): string[] {
  if (canonicalExpr(a) === canonicalExpr(b)) return out;
  const isObj = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === "object" && !Array.isArray(v);
  if (isObj(a) && isObj(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      changedPaths(a[key], b[key], path ? `${path}.${key}` : key, out);
    }
  } else {
    out.push(path); // e.g. "views.projectTasks.where", "auth.default_role", "entities.Task.table"
  }
  return out;
}

// Sist i diffSpecs, før return: for hver sti fra changedPaths(oldSpec, newSpec, "", [])
// som verken treffer CLASSIFIED eller BENIGN, legges én UNCLASSIFIED_CHANGE til
// (target: stien, breaking: false, securityReviewRequired: true).
```

**Regresjonstest.** `packages/srv-format/test/format.test.ts`: (a) en tabelltest med én mutasjon av `baseSpec()` per punkt i steg 3 og forventet `kind`, `securityReviewRequired` og `destructive`; (b) en totalitetstest som går rekursivt gjennom alle bladstier i `baseSpec()`, endrer verdien på hver og krever at `diffSpecs` enten gir minst én endring eller at stien står i `BENIGN`. Test (b) er den som hindrer at en attributt igjen kan endres uten utslag.

**Utprøvd.** Ja, i en kopi av repoet (oppå [GUARD-1](#guard-1)): bare samlesjekken i steg 1–2, altså koden over og én ny type i `types.ts`; reproduksjonen gir fire `UNCLASSIFIED_CHANGE` (`auth.default_role`, `entities.User.fields.role.default`, `views.projectTasks.where`, `commands.archiveTask.idempotency`) og exit 1, og av 62 gyldige endringsvarianter fra verifiseringen flagges 55 (25 med uendret kode), der de eneste svekkelsene som står igjen, er omdøpt view og kommando med videre policy (steg 4) og fjernet invariant; alle tester grønne uten endringer (de 88 opprinnelige og regresjonstesten fra [GUARD-1](#guard-1)). Reglene i steg 3–5 er ikke prøvd.

<a name="guard-3"></a>

### GUARD-3: Matrisen i `srv test-auth` ser ikke `include` og ikke view uten syntetiske rader

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `guardrails-3`; se også `guardrails-6`
- **Sted:** `packages/srv-cli/src/test-auth.ts:690-732` (`buildViewParams`), `packages/srv-cli/src/test-auth.ts:820-838` (view-cellen), `packages/srv-cli/src/test-auth.ts:122-169` og `:609` (ekstra rader bare fra `forbid` i entitetens radpolicy)

**Hva er galt.** En view-celle i matrisen inneholder antall rader og hvilke basisfelt som var synlige eller utelatt i radene som kom tilbake. `include` registreres ikke. Et view med påkrevd parameter mot en kolonne som ikke er fremmednøkkel (oppslag på `id` eller kode) får en syntetisk verdi som ikke treffer noen rad, og et view med `row_scope` på en enum-verdi ingen syntetisk rad har, gir heller ingen rader; for slike view observeres ingen felt. En tilgangsendring som bare berører disse feltene, gir `Snapshot matched`. `README.md:40` sier at verktøyet «Locks permissions against `srv.auth-matrix.snap.json`»; for disse feltene gjør det ikke det.

**Når det slår til.** Når feltet bare nås gjennom `include`, eller gjennom et view som ikke gir syntetiske rader. I de innsjekkede snapshotene har 360 av 776 tillatte view-celler `rows: 0`, og 7 av 70 view gir aldri en rad for noen aktør: clinic-care `getEncounter` og `getPatient`, ledger-vault `getTransferByRef` og `getTreasuryAccountByCode`, marketplace-hub `publicCatalog`, campus-lms `courseWaitlist` og nexus-erp `tenantOrgTree`. Av 40 felt med feltpolicy observeres 14 aldri (blant dem `Encounter.clinical_notes`, `Encounter.diagnosis`, `Dispute.internal_triage_note` og `User.email` i alle sju appene), og bare 20 ses både synlig og utelatt. `srv diff` fanger noen av de samme endringene, for eksempel sletting av policyen på `clinical_notes` fordi den blokken har `forbid`, men ikke `User.email` ([GUARD-1](#guard-1)) og ikke nye `include` ([GUARD-2](#guard-2)).

**Bevis.** clinic-care: sletting av feltpolicyen på `Encounter.clinical_notes` gir `srv test-auth: 140 invariant check(s), 0 failure(s).` og `Snapshot matched`. I generert app går `getEncounter` for rollen `billing` via `clinic_web` fra utelatt `clinical_notes` til `clinical_notes=NOTES-secret`. Snapshot-cellen for `getEncounter` er `{"allowed":true,"rows":0,"visible_fields":[],"omitted_fields":[]}` for alle aktører. Nye `include` (taskhub `myAssignedTasks` med `project` og `assignee{id,name,email}`, clinic-care `listInvoices` med `encounter`) gir også `Snapshot matched`. Det samme gjelder rader som nås gjennom `include`: da radpolicyen på innebygd `User` ble gjort offentlig i `packages/srv-spec/src/desugar.ts:245` under verifiseringen av et annet funn (se `spec-9`), besto alle 88 tester, og `srv test-auth` feilet ikke for noen av de sju eksemplene. Reproduksjon der begge verktøyene slipper endringen gjennom (forutsetter `pnpm -r build`):

```sh
cd examples/taskhub && T=$(mktemp -d)
node -e 'const fs=require("fs");const s=JSON.parse(fs.readFileSync("dist/srv.json","utf8"));delete s.entities.User.visibility.fields.email;fs.writeFileSync(process.argv[1],JSON.stringify(s))' "$T/new.srv.json"
node ../../packages/srv-cli/dist/bin.js test-auth "$T/new.srv.json" --snapshot srv.auth-matrix.snap.json
# srv test-auth: 28 invariant check(s), 0 failure(s). / Snapshot matched
```

**Forslag til endring.**
1. Lag `buildViewParamSets(viewName)` ved siden av `buildViewParams` (`test-auth.ts:690`). Når viewet har et påkrevd `where`-ledd med `op: "eq"` mot et felt uten `references`, returnerer den ett parametersett per syntetisk rad i `vdef.from`, med verdien hentet fra radens felt i stedet for fra `synthFieldValue`. I view-løkken (`:812-818`) kjøres `executeViewQuery` én gang per sett, og radene slås sammen på `id`. Sidekanalsjekken (`:855-865`) må bruke parametersettet som ga raden `_b`.
2. Gjør `collectForbidEnumValues` (`:122`) om til `collectRowLiterals(exprs, entity)` som tar en liste uttrykk. Behold dagens `_forbid_`-rader (`:609`), og legg til rader med nøkkel `${ent.table}_lit_${fname}_${val}` for strengliteraler i `permit` i entitetens radpolicy, i alle feltpolicyene og i `row_scope` i alle view med `from` lik entiteten. Da finnes det en rad med `status: "active"` for `publicCatalog` og en med `status: "waitlisted"` for `courseWaitlist`.
3. Utvid `ViewMatrixEntry` (`:32-40`) med `includes`: per relasjon i `vdef.include` et objekt med `rows`, `visible_fields`, `omitted_fields` og eventuelt nestede `includes`. Fyll det rekursivt fra de nestede objektene og listene i `res.items`, med `include.fields` som fasit, på samme måte som `:826-831` gjør for basisfeltene. Radantallet gjør at endret radsynlighet på målentiteten også gir avvik.
4. Legg et felt `coverage_gaps: string[]` i snapshotet og skriv det ut: view som er tillatt for minst én aktør, men aldri gir en rad, og felt med feltpolicy som minst ett view velger (direkte eller gjennom `include`), men som aldri observeres. En ny blindsone gir da snapshot-avvik og går til et menneske. En invariant som feiler hardt, er dårligere egnet: et view som syntetiske data ikke kan treffe (for eksempel `row_scope` på et tallintervall), ville gitt exit 1 uten at utvikleren kan rette det.
5. Stegene endrer alle sju snapshotene. I utprøvingen endret 658 av 1 194 view-celler seg (550 fikk bare `includes`, 108 fikk også nytt radantall eller nye feltlister) og ingen av de 1 220 kommandocellene; snapshotene vokste fra 183 573 til 345 307 byte som JSON uten innrykk. `AGENTS.md` krever at et menneske ser gjennom matrise-diffen før `--update-snapshot`; legg steg 1–2 og steg 3 i hver sin commit slik at diffene kan leses hver for seg. `examples/ledger-vault/test/ledger-vault.e2e.test.ts:1035` låser antall invarianter til 117 og må endres (126 etter steg 1–3, fordi flere view gir rader å sjekke).

```ts
const buildViewParamSets = (viewName: string): Array<Record<string, unknown>> => {
  const vdef = spec.views[viewName]!;
  const fromEnt = spec.entities[vdef.from]!;
  const base = buildViewParams(viewName);
  const keyed = (vdef.where ?? []).filter(
    (w) => !w.optional && w.op === "eq" && !fromEnt.fields[w.field]?.references,
  );
  const rows = [...(seededRows.get(vdef.from)?.values() ?? [])].filter((row) =>
    keyed.every((w) => row[w.field] !== null && row[w.field] !== undefined),
  );
  if (keyed.length === 0 || rows.length === 0) return [base];
  return rows.map((row) => {
    const set = { ...base };
    for (const w of keyed) set[w.param] = row[w.field];
    return set;
  });
};
```

**Regresjonstest.** `packages/srv-cli/test/cli.test.ts`: utvid spesifikasjonen i testen på linje 182 med et view `getDoc` (påkrevd parameter `id`, `where: [{ field: "id", op: "eq", param: "id" }]`, felt `id` og `secret_score`), legg relasjonen `created_by` til på `Doc` og ta den med som `include` med `id` og `email` i viewet `docs`, og gi `User.email` en feltpolicy. Krev at cellen for `getDoc` har `rows > 0`, at `secret_score` finnes i `visible_fields` for én aktør og i `omitted_fields` for en annen, at sletting av feltpolicyen på `User.email` gir `snapshotStatus === "mismatch"`, og at et view med `row_scope` som ingen syntetisk rad oppfyller, står i `coverage_gaps`.

**Utprøvd.** Ja, i en kopi av repoet: steg 1–3 (om lag 100 linjer i `test-auth.ts`); alle 70 view gir rader, celler med `rows: 0` går fra 360 til 289, felt med feltpolicy som aldri observeres, går fra 14 til 6 (ingen av de 6 velges av noe view), og sletting av feltpolicyen på `User.email` og på `Encounter.clinical_notes` og de to nye `include`-variantene gir alle `Snapshot mismatch`; etter oppdatering av de sju snapshotene og tallet i ledger-vault-testen er alle tester grønne (de 88 opprinnelige og regresjonstesten fra [GUARD-1](#guard-1)). Steg 4 er ikke prøvd.

<a name="guard-4"></a>

### GUARD-4: 84 % av «invariant checks» i `srv test-auth` er konstanter som ikke kan feile

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `guardrails-2`; se også `guardrails-1`
- **Sted:** `packages/srv-cli/src/test-auth.ts:793-800` og `:899-906` (`client-isolation`), `packages/srv-cli/src/test-auth.ts:735-757` (`unauthenticated-deny`), `packages/srv-cli/src/test-auth.ts:351-357` (`policyPermitsAnonymous`), `packages/srv-cli/src/test-auth.ts:1017-1019` (oppsummeringslinjen)

**Hva er galt.** Hver `client-isolation`-invariant legges inn med `ok: true` som literal. Den gjentar at klienten ikke står i `clients`-listen, og ingenting kjøres. `unauthenticated-deny` er enten en konstant `ok: true` (når spesifikasjonen ikke har en klient med `auth: "none"`), eller den evaluerer på nytt en policy som `policyPermitsAnonymous` nettopp har evaluert til usann med samme evaluator; view som slipper anonyme inn, hoppes over i stedet for å rapporteres. Kommandoer får aldri en slik invariant, og SQL-kompileringen av radpolicyer for en anonym aktør prøves ikke. Oppsummeringen «477 invariant check(s), 0 failure(s)» sier derfor lite, og `docs/API-DESIGN-RATIONALE.md:129` hevder at klientisolasjon og avvisning av uautentiserte «are tested directly against real SQLite SQL».

**Når det slår til.** Alltid. Dette er en svakhet i hva verktøyet forsikrer, ikke et hull i kjørende kode: klientlisten håndheves av generert router, som `srv test-auth` ikke kjører ([GUARD-6](#guard-6)). I taskhub har `allow.public()` på et view ingen effekt ved kjøring, fordi appen ikke har en klient med `auth: "none"`, og `srv diff` flagger endringen med `PUBLIC_ACCESS_ADDED`.

**Bevis.** `srv test-auth --json` på de sju uendrede eksempelappene gir 1 197 invarianter: 972 `client-isolation` og 33 konstante `unauthenticated-deny` (til sammen 1 005, det vil si 84,0 %), 34 selvrefererende `unauthenticated-deny`, 55 `side-channel-oracle`, 78 `null-vs-omission` og 25 `bola-cross-owner`. I clinic-care er 132 av 140 konstanter; i nexus-erp er 438 av 477 `client-isolation` og bare 10 reelle. Alle de 67 `unauthenticated-deny`-oppføringene gjelder view. Når radpolicyen på `Task` og begge viewene i taskhub endres til `allow.public()`, går tallet fra 28 til 26 uten feil og med `Snapshot matched`: de to sjekkene faller bort. I utviklereksperimentet falt tallet på samme måte fra 30 til 29 uten melding da en feltpolicy ble fjernet. Når klientliste-sjekkene fjernes fra generert router og generert view-kode, rapporteres fortsatt 28 sjekker og 0 feil. En mutant i `packages/srv-sql/src/expr.ts` der `tryFoldNullCmp` folder `actor.id != null` til sann for en anonym aktør, gir ingen feil i noen av de sju eksemplene. Tallene kan gjenskapes ved å kjøre `srv test-auth dist/srv.json --json` i hver eksempelapp med utdata til fil og telle `invariants` per `kind`; gjennom et rør kuttes utdata ved 65 536 byte (se `cli-hygiene-2`).

**Forslag til endring.**
1. Fjern de to `invariants.push({ kind: "client-isolation", ok: true, ... })` (`test-auth.ts:794-799` og `:900-905`) og typen fra unionen i `AuthTestInvariant` (`:50-55`). Cellen `"DENIED:ClientNotAllowed"` blir stående i matrisen; det er den som gjør at en endret klientliste gir snapshot-avvik.
2. Erstatt lag A (`:734-757`) med en registrering i snapshotet: nytt felt `anonymous_access: { views: Record<string, boolean>; commands: Record<string, boolean> }` i `AuthMatrixSnapshot` (`:61-71`). For view brukes `policyPermitsAnonymous(vdef.access)`; for kommandoer `evalCommandAccess` med den anonyme aktøren mot hver syntetiske målrad. Utvid `diffSnapshots` (`:451-485`) til å sammenligne feltet. `allow.public()` på en eksisterende operasjon gir da et snapshot-avvik i stedet for at sjekker forsvinner.
3. Behold to reelle invarianter under `unauthenticated-deny`. For kommandoer med `target` og en klient med `auth: "none"`: feil når den anonyme aktøren slipper inn på raden `_a_null`, men ikke på `_a`. Det er signaturen på at en eiersammenligning treffer `NULL = NULL` (se `sql-2`). For hvert view som velger `id`, og der entitetens radpolicy ikke har `exists`: kjør `executeViewQuery` med den anonyme aktøren, og feil når SQL returnerer en syntetisk rad som `evaluatePolicyInMemory(fromEnt.visibility.row, { actor, row })` nekter.
4. Legg listen over invarianter (`kind` og `target`, sortert) i snapshotet som `invariants: string[]`, og la `diffSnapshots` skrive `REMOVED invariant <kind> <target>` for dem som mangler. En sjekk som faller bort fordi en policy er fjernet, vises da som avvik.
5. `diffSnapshots` (`:457-459`) skriver bare `ADDED matrix.<aktør>` for en ny aktør. Skriv også ut cellene som ikke er `DENIED`, slik at en ny anonym klient viser hva den når.
6. Etter steg 1–2 står 158 av de 1 197 invariantene igjen (55 + 78 + 25), pluss de nye fra steg 3, og oppsummeringslinjen teller bare sjekker som kan feile. Oppdater testene som låser de gamle tallene: `examples/campus-lms/test/campus-lms.e2e.test.ts:720` (minst 100), `examples/ledger-vault/test/ledger-vault.e2e.test.ts:1035` (nøyaktig 117) og `examples/nexus-erp/test/nexus-erp.e2e.test.ts:166` (minst 450).
7. Rett `docs/API-DESIGN-RATIONALE.md:129` og `README.md:40`: klientisolasjon registreres i matrisen ut fra spesifikasjonen og håndheves av generert router; den testes ikke av `srv test-auth`.
8. Ingen celler i matrisen endres. Steg 2 og 4 gir alle sju snapshotene to nye felt, og `AGENTS.md` krever at et menneske ser gjennom diffen før `--update-snapshot`.

**Regresjonstest.** `packages/srv-cli/test/cli.test.ts`, med spesifikasjonen fra testen på linje 182: krev at ingen invariant har `kind === "client-isolation"`, og at ingen `detail` begynner med «Denied (no anonymous client». Ta snapshot, endre `views.docs.access` til `{ permit: [{ lit: true }], forbid: [] }` og krev `snapshotStatus === "mismatch"` med en linje som nevner `anonymous_access.views.docs`. Legg til en klient med `auth: "none"` og `actor_kind: "anonymous"` på `deleteDoc`, gi `Doc` et nullbart felt `assignee_id` til `User`, sett `permit` til `target.assignee_id == actor.id`, og krev en feilet `unauthenticated-deny` for `command.deleteDoc` og `exitCode === 1`.

**Utprøvd.** Ja, i en kopi av repoet (oppå [GUARD-3](#guard-3)): steg 1–5 (om lag 110 linjer i `test-auth.ts`); `allow.public()` på radpolicyen og begge viewene i taskhub gir `Snapshot mismatch` med `CHANGED anonymous_access.views.projectTasks: false -> true`, en spesifikasjon med anonym klient og nullbar eierkolonne går fra 0 til 2 feilede invarianter og exit 1, med `tryFoldNullCmp` endret til å gi sann for `!= null` feiler 4 av 7 eksempler (ingen uten SQL-sjekken i steg 3), og en slettet feltpolicy gir `REMOVED invariant`-linjer; de sju eksemplene har til sammen 220 invarianter, de tre testene i steg 6 måtte endres, og deretter er alle tester grønne.

<a name="guard-5"></a>

### GUARD-5: `srv diff` sammenligner policyer som tekst; også innstramminger krever gjennomgang

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-10`, `guardrails-13`, `spec-14`, `cli-hygiene-18`
- **Sted:** `packages/srv-format/src/diff.ts:10-12` (`canonicalExpr`), `packages/srv-format/src/diff.ts:21-58`, `packages/srv-spec/src/policy.ts:86-99` og `:114-123`, `packages/srv-cli/src/commands.ts:304-309`

**Hva er galt.** `canonicalExpr` er ren `JSON.stringify`, og `diffPolicies` tar mengdedifferansen av hele toppnivåuttrykk. Enhver endring inne i et uttrykk teller som ett fjernet og ett nytt `permit` og rapporteres som både `POLICY_TIGHTENED` («Policy is stricter») og `POLICY_WIDENED` med krav om gjennomgang, uansett retning. Det gjelder også endringer uten betydning: omrokkering av `or`-argumenter, av rollelisten i `allow.role(...)` eller av nøklene i en JSON-node. Desugareren i `@srv/spec` sorterer `clients` og `reads`, men skriver rollelister og argumentene til `allow.any` og `allow.all` i forfatterens rekkefølge, så en nøytral omrokkering i DSL-en endrer `dist/srv.json`. Rapporten viser verken gammelt eller nytt uttrykk, heller ikke med `--json`, så den som skal godkjenne, får to motstridende linjer og ingen detaljer.

**Når det slår til.** Ved enhver redigering eller omrokkering inne i et eksisterende `permit`- eller `forbid`-uttrykk. En endring som bare legger til en `forbid`, merkes riktig som bare `POLICY_TIGHTENED`. Feilen er på den sikre siden (ekstra gjennomgang) og gir ingen eksponering alene. Kostnaden er støy: sammen med [GUARD-1](#guard-1) kan merkelappene ikke stoles på i noen retning, og en sperre som slår til på hver refaktorering, blir fort slått av.

**Bevis.** Mot taskhub gir alle disse paret `POLICY_TIGHTENED` og `POLICY_WIDENED` og exit 1 med `--fail-on-security-review`: en gren fjernet fra `allow.any`, et `and`-ledd lagt til i en `permit`, `or`-argumenter i omvendt rekkefølge, nøklene i én node i omvendt rekkefølge, rollelisten i omvendt rekkefølge, en `forbid` gjort videre, og `createTask` endret fra `role in [member, admin]` til `role == admin`. Bygd fra DSL-en gir `allow.role("member","admin")` endret til `allow.role("admin","member")` samme par på `command.createTask.access` og exit 1. Utvidelse fra `role == admin` til `role in [admin, member, viewer]` på `adminTaskAudit` gir også begge linjene, og `allow.public()` på `createTask` gir `POLICY_TIGHTENED` ved siden av `PUBLIC_ACCESS_ADDED`. Kontrollen med identisk spesifikasjon gir ingen endringer og exit 0. Omrokkering av `clients`, `reads`, `errors` og `auth.roles` i DSL-en gir ingen diff-oppføring, men `dist/srv.json` blir ikke byte-identisk (8 endrede linjer). Da tenant-avgrensningen i nexus-erp ble strammet inn i en kopi, ga `srv diff` 56 endringer (29 `POLICY_WIDENED`, 27 `POLICY_TIGHTENED`) og exit 1; en innstramming av `Submission` i campus-lms ga 10 endringer, 5 av hver.

**Forslag til endring.**
1. `canonicalExpr` (`diff.ts:10`): normaliser før `JSON.stringify`. Sorter objektnøkler, flat ut nestede `and` og `or` med samme operator, fjern like argumenter og sorter resten, og sorter literal-listen i `in`.
2. `diffPolicies`: erstatt de fire mengdedifferansene med et retningsbevis. Ny policy er «ikke videre» når hvert nytt `permit` impliserer `or` av de gamle og hvert gammelt `forbid` impliserer `or` av de nye; «ikke smalere» er det samme med gammel og ny byttet. Begge sanne: ingen oppføring. Bare «ikke videre»: `POLICY_TIGHTENED`. Ellers én `POLICY_WIDENED` (eller `PUBLIC_ACCESS_ADDED` som i dag) med `securityReviewRequired: true`. Når retningen ikke kan bevises, går endringen altså fortsatt til gjennomgang, men med én linje i stedet for to motstridende.
3. `implies(a, b)` trenger fem regler (skissen under). Ukjente former gir `false`.
4. Legg gammel og ny normalisert policy i `note` (som `runDiff` allerede skriver ut, `packages/srv-cli/src/commands.ts:304-309`), eller i nye valgfrie felt `before` og `after` på `ContractChange` (`packages/srv-format/src/types.ts:269-308`).
5. Valgfritt, i `ruleToExpr` (`packages/srv-spec/src/policy.ts:95-99`, `:109-113`, `:118` og `:123`): sorter rolle- og `kinds`-listen, og sorter `or`- og `and`-argumentene på `JSON.stringify`. Det endrer ikke hva som er gyldig `srv.json`, men `dist/srv.json` for eksisterende apper endres én gang; med steg 1 på plass gir det ingen utslag i `srv diff`.

```ts
type E = Record<string, any>; // normaliserte uttrykk

function literalSet(e: E): { left: string; values: unknown[] } | null {
  if ((e.op !== "eq" && e.op !== "in") || !("var" in (e.left ?? {})) || !("lit" in (e.right ?? {}))) return null;
  const values = e.op === "eq" ? [e.right.lit] : e.right.lit;
  return Array.isArray(values) && !values.includes(null) ? { left: e.left.var, values } : null;
}

// Tilstrekkelig, ikke nødvendig: ukjente former gir false, og endringen går til gjennomgang.
function implies(a: E, b: E): boolean {
  if (JSON.stringify(a) === JSON.stringify(b)) return true;
  if (b.lit === true || a.lit === false) return true;
  if (a.op === "or") return a.args.every((x: E) => implies(x, b));
  if (b.op === "and") return b.args.every((y: E) => implies(a, y));
  if (a.op === "and" && a.args.some((x: E) => implies(x, b))) return true;
  if (b.op === "or" && b.args.some((y: E) => implies(a, y))) return true;
  const sa = literalSet(a);
  const sb = literalSet(b);
  return Boolean(sa && sb && sa.left === sb.left && sa.values.every((v) => sb.values.includes(v)));
}

const coveredBy = (exprs: E[], by: E[]) => exprs.every((e) => implies(e, { op: "or", args: by }));
// i diffPolicies, etter normalisering av de fire listene:
const notWider = coveredBy(newPermit, oldPermit) && coveredBy(oldForbid, newForbid);
const notNarrower = coveredBy(oldPermit, newPermit) && coveredBy(newForbid, oldForbid);
```

**Regresjonstest.** `packages/srv-format/test/format.test.ts`: en tabelltest på `commands.updateItem.access` i `baseSpec()`. (i) Omrokkering av `or`-argumenter, av nøkler i en node og av en rolleliste gir ingen policy-oppføringer. (ii) Ekstra `and`-ledd, fjernet `or`-gren og `in [member, admin]` endret til `eq admin` gir bare `POLICY_TIGHTENED` og `hasSecurityReviewChanges === false`. (iii) `eq admin` endret til `in [admin, member]`, ny `permit`, fjernet `forbid` og bytte av eierfelt fra `target.owner_id` til `target.created_by_id` gir nøyaktig én `POLICY_WIDENED` med `securityReviewRequired`, og `note` inneholder gammel og ny policy. Hvis steg 5 gjøres: en test i `packages/srv-spec/test/spec.test.ts` som krever at `allow.role("member", "admin")` og `allow.role("admin", "member")` gir identisk uttrykk.

**Utprøvd.** Ja, i en kopi av repoet (oppå [GUARD-1](#guard-1)): steg 1–4 med skissen over (om lag 100 linjer i `diff.ts`, gammel og ny policy i `note`); de fem omrokkeringene gir ingen oppføring, de fire innstrammingene gir bare `POLICY_TIGHTENED`, rolleutvidelse, bytte av eierfelt, utvidet `exists` og fjernet `forbid` gir én `POLICY_WIDENED` hver, og `allow.public()` gir bare `PUBLIC_ACCESS_ADDED`; alle tester grønne uten endringer. Steg 5 er ikke prøvd.

<a name="guard-6"></a>

### GUARD-6: `srv test-auth` kjører aldri generert router eller generert view-kode

- **Alvorlighet:** middels · **Omfang:** L · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `guardrails-1`; se også `guardrails-2`, `cli-hygiene-13`, `guardrails-8`, `emitters-8`
- **Sted:** `packages/srv-cli/src/test-auth.ts:3-23` (importerer bare `@srv/format` og `@srv/sql`), `packages/srv-cli/src/test-auth.ts:804-806` og `:910-929`; sjekkene som ikke dekkes: `packages/srv-codegen/src/emit-router.ts:570-590` og `:775-791`, `packages/srv-codegen/src/emit-views.ts:198-205` og `:257-263`

**Hva er galt.** `srv test-auth` legger inn sine egne rader i en SQLite-database i minnet og kaller `executeViewQuery`, `evaluatePolicyInMemory` og `compilePolicy` direkte. Den laster aldri `gen/router.ts`, `gen/views.ts`, handlerne eller `src/auth.ts`. Regresjoner i 10-stegs-pipelinen (autentisering, klientliste, `view.access`, autorisasjonssteget) er derfor usynlige for verktøyet. Matrisen beskriver hva `@srv/sql` gjør med spesifikasjonen, ikke hva appen svarer, og fordi fasiten er samme evaluator som kjøretiden bruker, låser snapshotet det koden gjør i dag.

**Når det slår til.** Ved feil eller håndredigering i `emit-router.ts`, `emit-views.ts` eller `gen/*`. Feil inne i `@srv/sql` dekkes av verktøyet. Alvorligheten er justert ned fordi dokumentasjonen peker på `createTestHarness` som testen av pipelinen (`README.md:43`), `AGENTS.md` krever `pnpm test` i tillegg, og de testene feilet i forsøket under.

**Bevis.** I en kopi av repoet ble fire sjekker erstattet med `if (false)` i emitterne: autorisasjonssteget og klientlisten for kommandoer, og klientlisten og `view.access` for view. `@srv/codegen` ble bygd på nytt og taskhub regenerert. `srv test-auth` mot innsjekket snapshot ga `28 invariant check(s), 0 failure(s).` og `Snapshot matched`, exit 0. I samme app fikk `member` via `web` 200 med alle radene fra `adminTaskAudit` (uendret kode: 403 `ClientNotAllowed`), og `member` via `mobile` arkiverte adminens oppgave med 200 (uendret kode: 403). `vitest` i samme kopi ga 3 feilede og 85 beståtte av 88, så atferdstestene fanger dette. Den første gjennomgangen rapporterte at `srv test-auth` oppdaget 0 av 21 ikke-ekvivalente mutanter i router og view-pipeline; det tallet er ikke kontrollert utover de fire sjekkene over.

**Forslag til endring.**
1. Kort sikt: rett `README.md:40` og `docs/API-DESIGN-RATIONALE.md:129` slik at det står at `srv test-auth` evaluerer spesifikasjonen gjennom `@srv/sql` og ikke kjører generert kode, og at pipelinen dekkes av tester med `createTestHarness`.
2. Flytt innleggingen av syntetiske rader (`test-auth.ts:511-687`) til en eksportert funksjon `seedAuthFixtures(db, spec)` i samme fil, og eksporter den fra `packages/srv-cli/src/index.ts`. `runTestAuth` kaller den som før.
3. Legg til en eksportert `runRouterAuthMatrix(specJsonPath, { fetch, db })` i `@srv/cli`. Den legger inn radene med `seedAuthFixtures`, beregner matrisen som i dag og sender deretter én forespørsel per celle gjennom `fetch` med headeren `x-srv-test-auth` (samme `AuthResult`-JSON som `makeHeaders` i `gen/testing.ts` lager). Forventning per celle: `"DENIED:ClientNotAllowed"` gir 403 med `code: "ClientNotAllowed"`; `"DENIED:Forbidden"` for et view gir 403 med `code: "Forbidden"`; et tillatt view gir 200 med samme antall rader og samme nøkler som cellen; en forespørsel uten header gir 401 når operasjonen ikke har en klient med `auth: "none"`. Kommandoer sjekkes bare for `ClientNotAllowed` og 401, fordi et tillatt kall ville kjørt handleren. Funksjonen returnerer en liste `mismatches`.
4. Kall den fra testene i eksempelappene (fem av sju importerer allerede `runTestAuth` fra `@srv/cli`; marketplace-hub bruker CLI-en, og clinic-care har ingen snapshot-test): opprett `createTestHarness({ handlers })`, kall `runRouterAuthMatrix(specPath, { fetch: harness.fetch, db: harness.db })` og krev `mismatches` tom. Beskriv mønsteret i `docs/AUTHORING-GUIDE.md` ved siden av avsnittet om `x-srv-test-auth` (linje 244).
5. Sjekken hører hjemme i appens `vitest`-suite og ikke i CLI-en: filene i `gen/` importerer hverandre med `.js`-endelser (`./router.js`), som Node ikke løser til `.ts` når CLI-en importerer TypeScript direkte (se `cli-hygiene-11`). Ingen snapshot endres.

**Regresjonstest.** `packages/srv-cli/test/cli.test.ts`: kall `runRouterAuthMatrix` med spesifikasjonen fra testen på linje 182 og en `fetch` som alltid svarer 200 med `{ "items": [] }`; krev ett avvik per `DENIED`-celle. `examples/taskhub/test/taskhub.e2e.test.ts`: den nye testen fra steg 4 skal gi tom `mismatches`. Kontroller at den biter ved å gjenta de fire `if (false)`-endringene fra beviset og se at testen feiler.

<a name="guard-7"></a>

### GUARD-7: Kommandocellene i matrisen skiller ikke eierfelt, måltilstand, `NULL` eller `input`

- **Alvorlighet:** middels · **Omfang:** L · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `guardrails-4`
- **Sted:** `packages/srv-cli/src/test-auth.ts:209` og `:228` (alle fremmednøkler til `User` får samme bruker), `packages/srv-cli/src/test-auth.ts:122-169` og `:609` (ekstra rader bare for strengverdier i `forbid` i entitetens radpolicy), `packages/srv-cli/src/test-auth.ts:915-937` (kommandoer evalueres mot radene `_a` og `_b`), `packages/srv-cli/src/test-auth.ts:433` og `:446` (`input: {}`)

**Hva er galt.** `synthFieldValue` setter alle fremmednøkler til `User` på en rad til samme eier, så `owner("a_id")` og `owner("b_id")` gir samme resultat. Kommandoer evalueres bare mot radene `_a` og `_b`, aldri mot `_a_null` (`:605`), og alltid med tom `input`. Bool-felt med standardverdi er like på begge radene, og aktørene for andre roller enn `default_role` eier ingen rader, så en `forbid` på måltilstand eller på «den som opprettet raden» blir aldri utløst. Cellen slår i tillegg sammen «bare egen rad» og «bare andres rad» til `"ALLOWED:own_target"` (`:931-937`), og «egen rad» er alltid `_a`, også for rolleaktører som ikke eier den. Matrisen kan derfor ikke se bytte av eierfelt, fjerning av slike `forbid` (heller ikke når de uttrykker arbeidsdeling mellom oppretter og godkjenner), tilgang som avhenger av `NULL` i en kolonne, eller policyer på `input`.

**Når det slår til.** Ved policyendringer som bare bytter hvilket `User`-felt som er eier, eller som fjerner en `forbid` på måltilstand eller oppretter i en kommando. Alle de seks prøvde endringene ble flagget av `srv diff --fail-on-security-review` (exit 1, `POLICY_WIDENED`), så arbeidsflyten som helhet slipper dem ikke gjennom uten varsel; derfor middels. En policy som `input.participant_id == actor.id` vises som `DENIED:Forbidden` for en rolle som faktisk kan kalle kommandoen.

**Bevis.** Seks gyldige endringer ga alle `Snapshot matched` og exit 0 mot opprinnelig snapshot: feltpolicy fra `owner(assignee_id)` til `owner(created_by_id)` (taskhub), `archiveTask` fra `owner()` til `owner("assignee_id")` (taskhub), radpolicy på `Patient` fra `owner(user_id)` til `owner(primary_doctor_id)` (clinic-care), utvidet `exists` på `Appointment` (clinic-care), fjernet `forbid` på `target.is_locked` i `updateClinicalNote` (clinic-care) og fjernet `forbid` på `target.created_by_id == actor.id` i `approveTransfer` (ledger-vault, `117 invariant check(s), 0 failure(s).`). I generert taskhub-app går `archiveTask` på en oppgave opprettet av admin og tildelt `member` fra 403 til 200. Det innsjekkede ledger-vault-snapshotet har `approveTransfer` som `DENIED:Forbidden` for rollen `approver` i begge klientene som har kommandoen. I verifiseringen av policyfunnene skrev `srv test-auth` `DENIED:Forbidden` for en anonym klient som kjøretiden slapp gjennom med 200 på en rad der eierkolonnen er `NULL` (se `sql-2`), og i utviklereksperimentet sto `signUp` med policy på `input.participant_id` som `DENIED:Forbidden`.

**Forslag til endring.**
1. Der radene defineres (`test-auth.ts:597-619`): når entiteten har mer enn ett felt med `references.entity === "User"`, legg til én rad per slikt felt med nøkkel `${ent.table}_own_${fname}`, eier `userBId` og `overrides: { [fname]: userAId }`. Bruker A står da i nøyaktig ett eierfelt på hver av disse radene.
2. Gi `collectRowLiterals` ([GUARD-3](#guard-3), steg 2) en prefiksparameter og støtte for boolske literaler, kall den med prefikset `target.` på `permit` og `forbid` i `access` for hver kommando med `target`, og legg til én rad per par av felt og verdi på målentiteten.
3. I kommandoløkken (`:915-937`): evaluer hver rolle mot alle de syntetiske radene på målentiteten, også `_a_null`, med tre identiteter som deler rollen: bruker A, bruker B og en bruker som ikke eier noe (rollens egen bruker; for `default_role` en ny `_test_user_c`). `RuntimeActor` er bare `{ id, role, kind }`, så bruker A og B kan gis hvilken som helst rolle uten nye rader. Behold `"DENIED:Forbidden"` og `"ALLOWED:any_target"` når ingen eller alle kombinasjonene slipper gjennom; ellers skriv cellen som et objekt med radnøklene per identitet. Det fjerner også sammenslåingen i `:935-937`.
4. I `evalCommandAccess` (`:416-449`): samle sammenligninger mellom `input.<felt>` og `actor.id` i kommandoens `access`, og evaluer også med `input[felt] = actor.id`. Cellen regnes som tillatt når én av de to evalueringene slipper gjennom.
5. I view-cellen (`:833-838`): legg til `row_keys` (sorterte `id`-verdier når viewet velger `id`) og, for felt med feltpolicy, hvilke radnøkler feltet var utelatt på. Bytte av eierfelt i rad- og feltpolicyer gir da avvik selv om antallet rader er likt.
6. Utvidet `exists` gjennom en annen entitets eierfelt dekkes ikke av dette, fordi barnerader bare peker på første foreldrerad (se [GUARD-9](#guard-9), steg 2). Si i `README.md:40` at slike endringer er `srv diff` sitt ansvar.
7. Alle snapshotene endres. `AGENTS.md` krever at et menneske ser gjennom matrise-diffen før `--update-snapshot`.

**Regresjonstest.** `packages/srv-cli/test/cli.test.ts`: en spesifikasjon med `Doc` som har `created_by_id` og `approver_id` (begge til `User`) og `is_locked` (bool, standard `false`), og en kommando `closeDoc` med `permit` `target.created_by_id == actor.id` og `forbid` `target.is_locked == true`. Ta snapshot, og krev `snapshotStatus === "mismatch"` med `closeDoc` i `snapshotDiffs` for hver av tre varianter: eierfeltet byttet til `approver_id`; `forbid` på `is_locked` fjernet; og en variant der `permit` er `actor.role == "admin"` med `forbid` `target.created_by_id == actor.id`, og `forbid` fjernes. En fjerde kommando med `permit` `input.owner_id == actor.id` skal stå som tillatt for `member`.

<a name="guard-8"></a>

### GUARD-8: Sikkerhetsnettene selv er for dårlig testet: ingen test får en invariant til å feile

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `guardrails-9`; se også `format-14`
- **Sted:** `packages/srv-cli/src/test-auth.ts:1002` og `:986-988`, `packages/srv-format/src/diff.ts:39`, `:310-321` og `:488`, `packages/srv-format/src/validate.ts:1366-1371`, `packages/srv-cli/test/cli.test.ts:182-301`

**Hva er galt.** Seks kodeendringer som slår av oppførsel i `srv test-auth`, `srv diff` og validatoren, overlever hele testsuiten. Ingen test produserer en feilet invariant, så kontrakten «feilet invariant gir exit 1» er uprøvd. Det samme gjelder manglende snapshot-fil, diff av feltpolicyer, diff av `view.row_scope`, regelen «fjernet `forbid` er en utvidelse» og diagnosen `UNKNOWN_VISIBILITY_FIELD`. Dette forklarer hvorfor [GUARD-1](#guard-1) ikke ble oppdaget: ingen test sletter en policy på de to valgfrie stedene.

**Når det slår til.** Gjelder repoets egen testsuite slik den er sjekket inn (`packages/*/test`, `examples/*/test`). Det er en dekningssvakhet i verktøyene og ikke en kjøretidsfeil; derfor middels.

**Bevis.** For hver endring: fersk kopi av repoet, én kildeendring, ny bygging av `@srv/format` og `@srv/cli`, full `vitest`-kjøring. Alle seks ga 88 av 88 grønne: `ok = snapshotOk` i `test-auth.ts:1002` (feilede invarianter ignoreres), manglende snapshot setter ikke lenger `snapshotOk = false`, `if (addedPermit)` i `diff.ts:39` (fjernet `forbid` teller ikke), feltpolicyer diffes ikke, `diffPolicies`-kallet for `row_scope` slettet, og `UNKNOWN_VISIBILITY_FIELD`-sjekken slått av. Positiv kontroll: med hele `POLICY_WIDENED`-grenen slått av feiler 2 av 88 tester.

**Forslag til endring.**
1. `packages/srv-cli/test/cli.test.ts`: en test der en invariant feiler. Ta spesifikasjonen fra testen på linje 182 og sett `commands.deleteDoc.access.permit` til ett uttrykk: `or` av `target.created_by_id == actor.id` og `actor.role == "member"`. `policyHasOwnerCheck` finner eiersjekken, `policyHasBlanketRolePermit` ser bare på toppnivå, og bruker B slipper inn på bruker A sin rad. Samme mønster satt inn i `archiveTask` i taskhub gir `28 invariant check(s), 2 failure(s).` og exit 1 med dagens kode. Krev `result.ok === false`, `exitCode === 1`, `report.valid === false` og en invariant med `kind === "bola-cross-owner"` og `ok === false`. Gjøres [GUARD-10](#guard-10) først, feiler ikke dette mønsteret lenger; bruk da spesifikasjonen med anonym klient og nullbar eierkolonne fra regresjonstesten i [GUARD-4](#guard-4).
2. Samme fil: `runTestAuth(specPath, { snapshotPath })` med en sti som ikke finnes skal gi `exitCode === 1` og `snapshotStatus === "missing"`.
3. `packages/srv-format/test/format.test.ts`: en tabelltest over policysted og endring. Sted: `entity.visibility.row`, `entity.visibility.fields.<felt>`, `view.access`, `view.row_scope`, `command.access`. Endring: ny `permit`, fjernet `forbid`, og for de to valgfrie stedene hele blokken slettet. Hver rad krever `hasSecurityReviewChanges === true` og riktig `target`. Radene med slettet blokk forutsetter [GUARD-1](#guard-1).
4. Samme fil: en feltpolicy på et felt som ikke finnes, skal gi `UNKNOWN_VISIBILITY_FIELD` og `valid === false`.

**Regresjonstest.** Testene i steg 1–4 er regresjonstestene. Kontroller dem ved å gjenta de seks kodeendringene fra beviset én om gangen; hver skal nå felle minst én test.

<a name="guard-9"></a>

### GUARD-9: Snapshotet er ingen fasit: lekkasjen i nexus-erp er sjekket inn som godkjent grunnlinje

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `examples-14`; se også `examples-1`, `blackbox-2`
- **Sted:** `examples/nexus-erp/srv.auth-matrix.snap.json` (aktøren `erp_web:hr_manager`), `examples/ledger-vault/srv.auth-matrix.snap.json` (aktøren `treasury_web:treasurer`), `examples/nexus-erp/test/nexus-erp.e2e.test.ts:485-489`, `packages/srv-cli/src/test-auth.ts:228-234`

**Hva er galt.** `srv test-auth` er en regresjonsdetektor: den låser det spesifikasjonen sier i dag og vurderer ikke om det er riktig. I nexus-erp viser snapshotet at en syntetisk `hr_manager` uten medlemskap i noen tenant får lønnskjøringer og revisjonslogg, og den tilstanden er sjekket inn som godkjent. Ingenting i matrisen skiller tilsiktet fra utilsiktet synlighet. Eksempeltestene er grønne fordi de tester mekanismene generatoren leverer (klientliste, idempotens, optimistisk lås, utelatte felt, `forbid` på låste tilstander), ikke domeneinvarianter eller fiendtlig bruk på tvers av tenants.

**Når det slår til.** Gjelder eksempelappene og testene deres, ikke rammeverket. Snapshotet gjengir spesifikasjonen korrekt: 8 tenant-eide entiteter i nexus-erp har en radpolicy som bare ser på rolle, og tenant kommer bare inn som en `view.where`-parameter klienten selv oppgir. Den syntetiske `hr_manager` mangler medlemskap fordi verktøyet bare setter bruker A og B inn i fremmednøkler til `User`. Av samme grunn mister matrisen de positive cellene når medlemskapssjekker legges inn: rolleaktørene er aldri medlem av noe, så en regresjon som gjør medlemskapsleddet alltid usant, ville ikke endre matrisen.

**Bevis.** Snapshotet for `erp_web:hr_manager`: `payrollRuns` har `"allowed":true,"rows":1`, `auditLogs` har `rows: 3`, `employeeDirectory` har `rows: 0`. I nexus-erp har 132 tillatte view-celler rader og 219 ingen. I ledger-vault har `treasury_web:treasurer` 0 rader i alle sju view og `DENIED:Forbidden` på alle kommandoer med `target`, men `createTreasuryAccount`, `initiateTransfer` og `registerCounterparty` står som `ALLOWED`. Med medlemskapssjekker lagt inn i kopier av spesifikasjonene ga nexus-erp (9 entiteter, 17 kommandoer) 501 sjekker, 0 feil og 104 endrede celler, der roller uten medlemskap går til `DENIED:Forbidden` eller 0 rader og bare `sys_admin` beholder `ALLOWED:any_target`; ledger-vault (de tre opprettelseskommandoene) ga 121 sjekker, 0 feil og 9 endrede celler. Per e2e-fil (linjer, `it`, `expect`, `Promise.all`): taskhub 501, 8, 84, 0; nexus-erp 649, 4, 85, 0; clinic-care 867, 7, 111, 0; ledger-vault 1 047, 9, 109, 0; marketplace-hub 896, 8, 101, 0; campus-lms 723, 6, 96, 0; fleet-dispatch 783, 7, 88, 0. Ingen av filene inneholder `concurren`, `race`, `parallel` eller `interleav`. nexus-erp har 4 `it`-blokker for 30 view og 20 kommandoer, og den eneste isolasjonstesten bruker en utenforstående `employee` mot `productCatalog`.

**Forslag til endring.**
1. Rammeverkssjekken som ville fanget dette: en ny advarsel `ROW_POLICY_NOT_SCOPED` i `validateSpec`, rett etter `validatePolicy`-kallet for `visibility.row` (`packages/srv-format/src/validate.ts:1363`). Den utløses når `permit` i entitetens radpolicy verken refererer `row.*` eller inneholder `exists`, og entiteten samtidig har en fremmednøkkel til en annen entitet enn `User` hvis radpolicy gjør det. En advarsel endrer ikke hva som er gyldig. Regelen kjørt som skript mot de sju eksempelspesifikasjonene treffer 14 entiteter: de 8 i nexus-erp (`AuditLog`, `ComplianceControl`, `ComplianceFinding`, `JournalEntry`, `JournalLine`, `Payment`, `PayrollRun`, `VendorBill`), 3 i campus-lms, 2 i marketplace-hub og `Task` i taskhub (se `examples-11`).
2. `srv test-auth`: legg til en fjerde rad `${ent.table}_x` per entitet som eies av bruker B og peker på `_x`-radene til foreldreentitetene (`synthFieldValue`, `test-auth.ts:230-234`, velger i dag første foreldrerad med mindre entiteten har sammensatte unike indekser). Radene `_x` danner da en egen graf, for eksempel en tenant der bruker A ikke er medlem, og matrisen kan vise om en aktør ser rader derfra. Å flytte `_b` dit i stedet er mindre arbeid, men da faller `side-channel-oracle`-sjekker bort, fordi de bare kjøres for aktører som ser `_b` (`test-auth.ts:848-852`).
3. Gi hver rolle en identitet med medlemskap: kjør view-cellene også med bruker A som identitet for hver rolle (bruker A står i fremmednøklene til `User` på alle `_a`-rader, også i medlemskapstabeller), slik [GUARD-7](#guard-7), steg 3, gjør for kommandoer. Sammen med steg 2 viser matrisen da både at et medlem ser sin tenant, og at det ikke ser `_x`-grafen.
4. Spesifikasjonsendringen i nexus-erp hører til `examples-1`: radpolicyen på de 8 entitetene må kombinere rollen med medlemskap, for eksempel `allow.any(allow.role("sys_admin"), allow.all(allow.role("hr_manager", "finance_controller"), allow.where(inTenant())))` for `PayrollRun`, med hjelperen `inTenant()` som allerede finnes i `examples/nexus-erp/spec/service.spec.ts:18-19`. Snapshotet oppdateres etterpå, etter at et menneske har sett gjennom matrise-diffen slik `AGENTS.md` krever.
5. Negative tenant-tester i hver eksempelapp: to tenants, og én test som går gjennom alle view og kommandoer som en bruker uten medlemskap og krever 0 rader eller 403.

**Regresjonstest.** `packages/srv-format/test/format.test.ts`: `baseSpec()` utvidet med en entitet `Note` med `item_id` til `Item` og radpolicy `actor.role == "admin"`, mens `Item` får radpolicy `row.owner_id == actor.id`; krev en advarsel med `code === "ROW_POLICY_NOT_SCOPED"` på `entities.Note.visibility.row` og fortsatt `valid === true`. `examples/nexus-erp/test/nexus-erp.e2e.test.ts` (forutsetter steg 4): en test der en `hr_manager` med medlemskap bare i tenant `t-2` kaller `payrollRuns` og `auditLogs` med `tenant_id: "t-1"` og skal få 0 rader.

<a name="guard-10"></a>

### GUARD-10: `bola-cross-owner` feiler på korrekte policyer med en gren som ikke er eiersjekk

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Observert under verifiseringen
- **Funn:** –
- **Sted:** `packages/srv-cli/src/test-auth.ts:359-394` (`policyHasOwnerCheck`), `packages/srv-cli/src/test-auth.ts:396-414` (`policyHasBlanketRolePermit`), `packages/srv-cli/src/test-auth.ts:939-960`

**Hva er galt.** Invarianten `bola-cross-owner` kjøres for hver kommando med `target` der `permit` et eller annet sted inneholder en sammenligning mellom en målkolonne og `actor.id`, og den feiler når bruker B slipper inn på bruker A sin rad. Policyen kan slippe bruker B inn med rette gjennom en annen gren i samme uttrykk, for eksempel `target.is_private == false`. Unntaket gjelder bare når et eget toppnivåuttrykk i `permit` er et rent rollekrav som `default_role` oppfyller. En korrekt policy gir da exit 1, verktøyet har ingen måte å merke resultatet som tilsiktet på, og arbeidsflyten i `AGENTS.md` stopper til policyen er skrevet om.

**Når det slår til.** Når en `permit` kombinerer en eiersjekk med en gren som ikke er eiersjekk, inne i samme `and`- eller `or`-uttrykk, og den syntetiske raden `_a` oppfyller den andre grenen. Ikke når regelen skrives som `forbid`, og ikke når den andre grenen er et rollekrav på toppnivå. For en policy der `permit` er eiersjekk eller `exists` gjennom en relasjon til `User`, ble det også observert en feilet invariant selv om kjøretiden svarte 403; årsaken er ikke undersøkt, men barneradene til bruker B peker på første foreldrerad (`test-auth.ts:230-234`), så bruker B kan være knyttet til bruker A sin rad i de syntetiske dataene. Forslaget under retter ikke det tilfellet.

**Bevis.** taskhub med `createTask.access` satt til `and` av `actor.role in [member, admin]` og `or` av `target.is_private == false`, `target.created_by_id == actor.id` og `actor.role == admin`: `srv check` gir 0 feil og 0 advarsler, og `srv test-auth` gir `31 invariant check(s), 3 failure(s).` (`bola-cross-owner` for `admin:member`, `mobile:member` og `web:member`) og exit 1. Samme regel skrevet som `forbid` gir 28 sjekker og 0 feil.

**Forslag til endring.**
1. Gi `evalCommandAccess` (`test-auth.ts:416-449`) en valgfri siste parameter `access: PolicyBlock = spec.commands[cmdName]!.access`, og bruk den på de tre stedene funksjonen i dag leser `cmd.access`.
2. Legg til `withoutOwnerChecks(policy)` (skissen under): policyen slik den leses for en som ikke er eier, der hver `eq` mellom en kolonne og `actor.id` er byttet ut med `{ lit: false }`.
3. I BOLA-sjekken (`:951-959`): når bruker B slipper inn på bruker A sin rad, evaluer en gang til med `withoutOwnerChecks(cdef.access)`. Slipper bruker B inn også da, kommer tilgangen fra en annen gren, og invarianten er `ok` med en `detail` som sier det. Feil bare når den andre evalueringen nekter, altså når bruker B har passert en eiersammenligning.
4. To følger: endret `default_role` til en rolle med egen rollegren (for eksempel `admin` i taskhub) gir ikke lenger feilede BOLA-invarianter, bare snapshot-avvik; og mønsteret i [GUARD-8](#guard-8), steg 1, feiler ikke lenger. Matrisecellen (`ALLOWED:own_target` eller `ALLOWED:any_target`) viser fortsatt om en kommando er åpen for andre enn eieren. Ingen snapshot endres.

```ts
function withoutOwnerChecks(policy: PolicyBlock): PolicyBlock {
  const isOwnerEq = (l: ExprIR, r: ExprIR): boolean =>
    "var" in l && "var" in r && r.var === "actor.id" && !l.var.startsWith("actor.");
  const strip = (node: ExprIR): ExprIR => {
    if ("lit" in node || "var" in node) return node;
    switch (node.op) {
      case "and":
      case "or":
        return { ...node, args: node.args.map(strip) };
      case "not":
      case "is_null":
        return { ...node, arg: strip(node.arg) };
      case "exists":
        return { ...node, where: strip(node.where) };
      default:
        return node.op === "eq" && (isOwnerEq(node.left, node.right) || isOwnerEq(node.right, node.left))
          ? { lit: false }
          : node;
    }
  };
  return { permit: policy.permit.map(strip), forbid: policy.forbid };
}

// i BOLA-sjekken
const viaOtherBranch =
  userBAllowedOnA &&
  (await evalCommandAccess(db, spec, cname, userBActor, ownRow, withoutOwnerChecks(cdef.access)));
const bola = userBAllowedOnA && !viaOtherBranch;
```

**Regresjonstest.** `packages/srv-cli/test/cli.test.ts`, med spesifikasjonen fra testen på linje 182: gi `Doc` feltet `is_private` (bool, standard `false`) og sett `commands.deleteDoc.access.permit` til ett `or`-uttrykk av `target.is_private == false` og `target.created_by_id == actor.id`. Krev `result.ok === true` og en `bola-cross-owner`-invariant med `ok === true`. Kontroller at sjekken fortsatt biter ved å la `eq` mot `actor.id` alltid gi sann i `evalExpr` (`packages/srv-sql/src/expr.ts:411-412`) i en kopi; da skal `srv test-auth` feile for taskhub.

**Utprøvd.** Ja, i en kopi av repoet: steg 1–3 (om lag 50 linjer i `test-auth.ts`); policyen fra beviset gir 0 feilede invarianter og exit 0, alle sju eksemplene gir `Snapshot matched` uten oppdatering, og med `eq` mot `actor.id` gjort alltid sann i evaluatoren feiler `archiveTask` i taskhub med 2 BOLA-invarianter; alle tester grønne uten endringer.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="guard-11"></a>GUARD-11 | `guardrails-12` | Snapshotene er store (nexus-erp 3 520 linjer, 10 734 linjer til sammen), og `--update-snapshot` skriver `JSON.stringify(snapshot, null, 2)` som biome vil formatere om, slik at `pnpm lint` feiler etterpå (3 filer, 515 innsatte og 81 slettede linjer for uendrede spesifikasjoner). Nedjustert fra middels til lav fordi godkjenningen skjer på celle-diffen `srv test-auth` skriver ut (11 linjer for en slettet `row_scope` i taskhub), ikke på git-diffen av filen, og sammenligningen gjøres på tolket JSON. | Erstatt `JSON.stringify(snapshot, null, 2)` i `packages/srv-cli/src/test-auth.ts:981` med en egen `renderSnapshot()` som skriver én celle per linje (om lag 1 000 cellelinjer for nexus-erp, 20 aktører ganger 50 operasjoner), legg `"!**/*.snap.json"` til `files.includes` i `biome.json`, og skriv de sju filene om én gang i samme commit etter å ha bekreftet `Snapshot matched`. [GUARD-3](#guard-3) øker størrelsen, så gjør denne først. | S |
| <a name="guard-12"></a>GUARD-12 | – (se også `cli-hygiene-18`, `cli-hygiene-6`) | `srv diff` gir exit 1 både for krav om sikkerhetsgjennomgang, destruktiv databaseendring, bruksfeil og krasj, og rapporten skrives til stderr når sperren slår til, så `srv diff --json > fil` gir en tom fil nettopp da. | La `runDiff` (`packages/srv-cli/src/commands.ts:279-314`) returnere egne koder (2 for destruktiv endring, 3 for sikkerhetsgjennomgang, 1 forblir verktøyfeil), skriv alltid rapporten til stdout i `packages/srv-cli/src/bin.ts:74`, legg til `--base <git-ref>` som henter gammel `dist/srv.json` med `git show`, og oppdater forventet kode i `packages/srv-cli/test/cli.test.ts:119` og `:178`. | M |
| <a name="guard-13"></a>GUARD-13 | – (se også `spec-9`) | Matrisen har ingen celler for `/v1/system/options/*`: hvem som kan administrere et choice set (`managed_by_roles`), står ikke i snapshotet, og heller ikke kommandoenes `idempotency`. Da standardverdiene i `packages/srv-spec/src/desugar.ts:152` (roller, fra `["admin"]` til alle) og `:460` (`idempotency`, fra `optional` til `none`) ble endret under verifiseringen av et annet funn, besto alle 88 tester, og `srv test-auth` feilet ikke for noen av de sju eksemplene. | Legg `choice_sets: Record<string, string[]>` (sorterte `managed_by_roles` per sett) i `AuthMatrixSnapshot` (`packages/srv-cli/src/test-auth.ts:61-71`) og sammenlign feltet i `diffSnapshots`; `idempotency` hører til `srv diff` ([GUARD-2](#guard-2), steg 3). Alle sju snapshotene får et nytt felt, og `AGENTS.md` krever at et menneske ser gjennom diffen før `--update-snapshot`. | S |

## Tester, CI og arbeidsflyt

De 88 testene fanger de sentrale kontrollene: en nøytralisert radpolicy gir 16 feilende tester og får `srv test-auth` til å feile for alle sju eksempelappene; fjerning av `forbid`-håndtering, `row_scope` eller feltmaskering blir oppdaget, og det samme gjelder autorisasjonen i steg 8 og klient-allowlisten når eksemplene er regenerert. Innsjekket `gen/` og `dist/srv.json` er byte-identiske med en ny regenerering ved denne commiten, og `srv diff --fail-on-security-review` gir exit 1 på `PUBLIC_ACCESS_ADDED` og `AGENT_EXPOSED` når noen faktisk kjører den. Svakheten er at ingenting kjører arbeidsflyten: det finnes ingen CI, ingen hook og ingen avvikssjekk mellom spec, `dist/srv.json` og `gen/`, og testene kjører mot innsjekket generert kode ([PROC-1](#proc-1)). Under dette ligger at flere dokumenterte garantier i `@srv/sql` og i den genererte routeren ikke har noen test som feiler når de fjernes ([PROC-2](#proc-2) og [PROC-3](#proc-3)); det er vist med mutanter, det vil si små feil som er lagt inn i kildekoden med vilje for å se om en test oppdager dem. De fleste funnene her er latente: de er ikke feil i kjørende kode ved denne commiten, men de avgjør om neste regresjon blir oppdaget.

<a name="proc-1"></a>

### PROC-1: Ingen CI og ingen avvikssjekk; testene kjører mot innsjekket `gen/`, som kan være utdatert

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-3`, `guardrails-10`; se også `cli-hygiene-15`, `emitters-8`
- **Sted:** `package.json:16`, `vitest.config.ts:5`, `AGENTS.md:6-26`, `README.md:42`, `docs/API-DESIGN-RATIONALE.md:130-131`

**Hva er galt.** Arbeidsflyten i `AGENTS.md` (spec, `srv build`, `srv check`, `srv diff`, `srv gen`, `srv test-auth`, test) er bare tekst. Repoet har ingen `.github/`, ingen hooks og ingen `core.hooksPath`, og rotskriptet `check` er `pnpm typecheck && pnpm lint && pnpm test`: uten `srv diff`, uten `srv test-auth` som CLI og uten kontroll av at `dist/srv.json` og `gen/` svarer til spec og emittere. Eksempeltestene importerer innsjekket `../gen/*` og leser innsjekket `dist/srv.json`; ingen test importerer en `spec/service.spec.ts`, og det finnes ikke noe skript som regenererer alle sju eksemplene. Det er sjekket inn 99 genererte filer med 107 739 linjer og 34 068 linjer `dist/srv.json`, av 186 555 sporede linjer i alt. Samtidig sier `README.md:42` at arbeidsflyten «Enforces» rekkefølgen, og `docs/API-DESIGN-RATIONALE.md:130-131` at sikkerhetsutvidende endringer «fail CI until explicitly reviewed».

**Når det slår til.** Når en utvikler eller agent endrer en emitter uten å regenerere eksemplene, håndredigerer en fil under `gen/`, endrer en spec uten å bygge, eller hopper over `srv diff` og `srv test-auth`. Når stegene i `AGENTS.md` kjøres for hånd, fanger `srv diff` og `srv test-auth` spec-endringene, og ved denne commiten er det ingen avvik. Den halvdelen som gjelder en spec som ikke er bygget på nytt, er alene lav, fordi den gamle genererte koden fortsatt er den som kjører; det alvorlige er at en regresjon i en emitter er usynlig for alle verifiseringskommandoene. `guardrails-10` ble løftet fra middels til høy fordi dokumentasjonen påstår en håndheving som ikke finnes.

**Bevis.** Fire forsøk i en kopi av repoet:

- Autorisasjonssjekken i steg 8 ble satt ut av spill i emitteren (`packages/srv-codegen/src/emit-router.ts:784`), pakkene ble bygget, eksemplene ikke regenerert: bygg, typesjekk og lint ga exit 0, 88 av 88 tester bestod, `pnpm check` ga exit 0, og `srv test-auth` feilet for 0 av 7 eksempler. Etter regenerering av de sju eksemplene: 14 feilet, 74 bestod.
- De tre `ActorKindNotAllowed`-sjekkene ble slettet for hånd i `examples/taskhub/gen/router.ts`: bygg, typesjekk, lint og `srv check` ga exit 0, 88 tester bestod, og `srv test-auth` meldte «Snapshot matched».
- `createTask` i taskhub-specen ble endret fra `allow.role("member", "admin")` til `allow.public()` uten ny bygging: typesjekk og lint ga exit 0, 88 tester bestod, `srv test-auth` feilet for 0 av 7. Etter `srv build` skriver `srv diff --fail-on-security-review` `[SEC-REVIEW] PUBLIC_ACCESS_ADDED command.createTask.access` og gir exit 1.
- `prescribeMedication` i clinic-care ble eksponert for klienten `triage_agent`, bygget og generert: `pnpm check` ga exit 0. Bare `srv test-auth` (exit 1) og `srv diff` (`[SEC-REVIEW] AGENT_EXPOSED`, exit 1) reagerte, og ingen av dem er med i `pnpm check`.

Det første forsøket kan gjentas slik (bash); den siste kommandoen gir `Tests 88 passed (88)` og exit 0:

```sh
sed -i 's/          if (!allowed) {/          if (false) {/' packages/srv-codegen/src/emit-router.ts
pnpm -r build
pnpm check        # rydd opp etterpå: git checkout packages && pnpm -r build
```

**Forslag til endring.**
1. Legg til `scripts/verify-gen.mjs` (hele filen står under), som kjøres etter at pakkene er bygget. Uten flagg bygger det hver eksempelspec med `runBuild` til en midlertidig fil, sammenligner den med innsjekket `dist/srv.json`, kjører `generateAll(spec, { dialect: "sqlite" })` i minnet og sammenligner hver fil med `gen/`, også filer som bare finnes på den ene siden. Med `--write` skriver det `dist/srv.json` og kjører `runGen`, altså «regenerer alt». Alle eksemplene bruker `--dialect sqlite` i `srv:gen` i dag; får et eksempel en annen dialekt, må skriptet lese den fra eksempelet.
2. Endre rotskriptene i `package.json`: `"gen:all": "pnpm --filter \"./packages/*\" build && node scripts/verify-gen.mjs --write"`, `"verify:gen": "node scripts/verify-gen.mjs"` og `"check": "pnpm --filter \"./packages/*\" build && pnpm verify:gen && pnpm typecheck && pnpm lint && pnpm test"`. Byggesteget først løser også den delen av `cli-hygiene-15` som gjelder `pnpm check`.
3. Legg til `scripts/security-diff.mjs`, som gir `srv diff` det sammenligningsgrunnlaget den mangler i dag: for hvert eksempel hentes `dist/srv.json` fra en git-ref med `git show <ref>:examples/<navn>/dist/srv.json` til en midlertidig fil, og `runDiff(oldPath, newPath, { failOnSecurityReview: true })` fra `packages/srv-cli/dist/index.js` kjøres mot filen i arbeidskopien. Skriptet skriver `result.message` når det er endringer, og gir exit 1 hvis en `result.ok` er `false`; det skjer også ved destruktive databaseendringer, fordi `runDiff` stopper på dem uten `allowDestructive`. Standard-ref er `origin/main`.
4. Legg til `.github/workflows/ci.yml` (repoet ligger på GitHub) som kjører på `pull_request` og på `push` til `main`: checkout med `fetch-depth: 0`, Node 22, `corepack enable` (pnpm-versjonen står i `packageManager`), `pnpm install --frozen-lockfile`, `pnpm check`, og på pull requests `node scripts/security-diff.mjs origin/${{ github.base_ref }}` som eget steg. Steget må komme etter `pnpm check`, fordi det sammenligner innsjekket `dist/srv.json` og derfor forutsetter at avvikssjekken har bestått. La det hoppes over når pull requesten har en etikett som bare mennesker setter (for eksempel `security-reviewed`); det er den eksplisitte godkjenningen `AGENTS.md` krever. Arbeidsflytfilen er ikke prøvd og må kontrolleres i en pull request.
5. Når [PROC-5](#proc-5) er gjort, sammenligner testene til alle sju eksemplene snapshotet av auth-matrisen, slik at `pnpm test` dekker `srv test-auth` uten et eget CLI-steg.
6. Rett teksten slik at den beskriver det som faktisk håndheves: `AGENTS.md` steg 2 og 6 (pek på `pnpm gen:all` og `pnpm check`, og si at en endring i en emitter krever `pnpm gen:all`), `README.md:42` og `docs/API-DESIGN-RATIONALE.md:130-131`.

Hele `scripts/verify-gen.mjs`:

```js
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBuild, runGen } from "../packages/srv-cli/dist/index.js";
import { generateAll } from "../packages/srv-codegen/dist/index.js";

const root = join(import.meta.dirname, "..");
const write = process.argv.includes("--write");
const tmp = mkdtempSync(join(tmpdir(), "srv-verify-"));
const read = (file) => readFileSync(file, "utf8");
const problems = [];
for (const name of readdirSync(join(root, "examples")).sort()) {
  const dir = join(root, "examples", name);
  const committed = join(dir, "dist/srv.json");
  const built = write ? committed : join(tmp, `${name}.json`);
  const { result, spec } = await runBuild(join(dir, "spec/service.spec.ts"), built);
  if (!spec) problems.push(`${name}: ${result.message}`);
  else if (write) runGen(committed, join(dir, "gen"), "sqlite");
  else {
    if (read(built) !== read(committed)) problems.push(`${name}: dist/srv.json er utdatert`);
    const fresh = generateAll(spec, { dialect: "sqlite" });
    const onDisk = readdirSync(join(dir, "gen"), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(join(dir, "gen").length + 1).replaceAll("\\", "/"));
    for (const rel of new Set([...fresh.keys(), ...onDisk])) {
      const same = onDisk.includes(rel) && fresh.get(rel) === read(join(dir, "gen", rel));
      if (!same) problems.push(`${name}: gen/${rel} avviker fra det emitterne gir nå`);
    }
  }
}
rmSync(tmp, { recursive: true, force: true });
if (problems.length > 0) console.error(`${problems.join("\n")}\nKjør \`pnpm gen:all\` og se gjennom diffen.`);
process.exitCode = problems.length > 0 ? 1 : 0;
```

**Regresjonstest.** Avvikssjekken er selv testen, og den kjøres av `pnpm check` og i CI. For at også `pnpm test` alene skal oppdage en utdatert `dist/srv.json`, legg til en test i `packages/srv-cli/test/cli.test.ts` som kjører `runBuild` for `examples/taskhub/spec/service.spec.ts` til en midlertidig fil og krever at innholdet er likt innsjekket `examples/taskhub/dist/srv.json`.

**Utprøvd.** Ja, i en kopi av repoet: la til `scripts/verify-gen.mjs` (som over) og `scripts/security-diff.mjs`, endret de tre rotskriptene og la til `runBuild`-testen; på uendret repo gir `pnpm verify:gen` exit 0 og `pnpm gen:all` ingen endrede filer, mens avvikssjekken gir exit 1 med én linje per avvik i de tre første forsøkene under «Bevis» (for emitter-endringen `gen/router.ts` i alle sju eksemplene, slik at `pnpm check` gir exit 1), og `node scripts/security-diff.mjs HEAD` gir exit 1 med `[SEC-REVIEW] PUBLIC_ACCESS_ADDED command.createTask.access` for taskhub-endringen og `[SEC-REVIEW] AGENT_EXPOSED command.prescribeMedication.triage_agent` for clinic-care-endringen; de 88 eksisterende testene er grønne, og `runBuild`-testen består og feiler når taskhub-specen endres uten ny bygging.

<a name="proc-2"></a>

### PROC-2: Sikkerhetsgarantiene i `@srv/sql` har ingen test som feiler når de fjernes

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `guardrails-7`, `sql-12`; se også `sql-5`, `examples-15`, `guardrails-11`
- **Sted:** `packages/srv-sql/test/sql.test.ts:335-529`, `packages/srv-sql/src/expr.ts:104-127`, `packages/srv-sql/src/expr.ts:326-340`, `packages/srv-sql/src/expr.ts:461-467`, `packages/srv-sql/src/guarded-cte.ts:264`, `packages/srv-sql/src/guarded-cte.ts:598-611`, `packages/srv-sql/src/adapter.ts:84-105`, `packages/srv-sql/src/adapter.ts:127-162`

**Hva er galt.** `packages/srv-sql/test/sql.test.ts` har 7 tester med 46 `expect`, og den siste (`:335`) samler sju temaer i én test. Av 27 målrettede mutanter (små feil lagt inn i kildekoden med vilje) i `packages/srv-sql/src` overlever 16 alle de 88 testene, og omtrent sju av dem er sikkerhetsrelevante. Disse regresjonene gir ingen feilende test: tom `permit` gir tilgang i stedet for avslag (både i `compilePolicy` og i `evaluatePolicyInMemory`), radpolicyen til målet for en `belongs_to`-include faller bort, en anonym aktør slipper gjennom `allow.authenticated()`, `%` og `_` i `contains` og `starts_with` blir jokertegn, `max_limit` håndheves ikke, og SQLite-adapteren gjør `COMMIT` i stedet for `ROLLBACK` når callbacken kaster. `srv test-auth` oppdager heller ingen av dem. Dokumentasjonen lover nettopp disse garantiene: `docs/SRV-1-SPEC.md:175` fryser «Cedar default-deny policy semantics», `docs/SRV-1-SPEC.md:136` sier at `belongs_to`-includes håndhever målets radpolicy, `README.md:33` framhever LIKE-escaping, og `docs/LESSONS-LEARNED.md:87` sier at negative tester bekrefter at default-deny holder. Ingen SQL kjøres mot PostgreSQL noe sted, selv om `docs/LESSONS-LEARNED.md:84` sier at begge dialekter alltid skal testes; tre av de overlevende mutantene berører bare PostgreSQL-stien og kan ikke felles av en suite som bare kjører SQLite.

**Når det slår til.** Bare ved en regresjon i `packages/srv-sql`; det er ingen kjørende feil ved denne commiten. Funnet er uavhengig av regenerering, fordi eksemplene importerer `@srv/sql` fra `dist`. Det gjelder ikke `forbid`-håndtering, `row_scope` på view, feltmaskering eller radpolicy på barn i `has_many`: de mutantene blir felt. Av de 16 overlevende er fire forsvar i dybden som `validateSpec` eller generert `executeView` dupliserer, og to er uten sikkerhetsbetydning. `sql-12` ble løftet fra middels til høy fordi det har samme rotårsak som `guardrails-7`.

**Bevis.** For hver mutant ble pakken bygget og alle 88 tester samt `srv test-auth` for de sju eksemplene kjørt; alt bestod. Målrettede kontrollkjøringer viste at mutantene endrer oppførsel: tom `permit` på en radpolicy ga 1 rad i stedet for 0 og gjorde et felt med tom feltpolicy synlig på tre rader; en privat forelder ble returnert gjennom `belongs_to` til en bruker som ikke eier den (objekt i stedet for `null`); anonym aktør fikk 5 rader i stedet for 0; søk på `100%` ga både `100% done` og `100 percent`; et view med `max_limit: 3` ga 5 rader; en rad skrevet i en transaksjon som kastet, ble stående. Kontrollmutanten (radpolicy utvidet med `OR 1=1`) ga 16 feilet og 72 bestått, og `srv test-auth` feilet for 7 av 7. Årsaken til hullet: de sju eksemplene har 299 policyblokker og ingen med tom `permit`; LIKE-testene (`sql.test.ts:446` og marketplace-hub-testen) har ingen rad som bare et uescapet mønster ville truffet; dekningsmålingen viser at `adapter.ts:128-162` og `dialect.ts:7` aldri kjøres.

Default-deny-tilfellet kan gjentas slik (bash); den siste kommandoen gir `Tests 88 passed (88)`:

```sh
sed -i 's/if (policy.permit.length === 0) return false;/if (policy.permit.length === 0) return true;/' packages/srv-sql/src/expr.ts
pnpm -r build
pnpm test         # rydd opp etterpå: git checkout packages && pnpm -r build
```

**Forslag til endring.**
1. Legg til `packages/srv-sql/test/security-invariants.test.ts` med én `it` per garanti. Bygg fixturen slik `sql.test.ts` gjør (`desugarService`, `generateDDL(spec, "sqlite")`, `createSqliteAdapter(":memory:")`), og sørg for at hver test har minst én rad som skal holdes utenfor. Tilfellene:
   - `compilePolicy({ permit: [], forbid: [] }, …)` er `"(1 = 0)"`, og `evaluatePolicyInMemory` gir `false` for samme blokk.
   - En entitet med `visibility.row = { permit: [], forbid: [] }` gir null rader gjennom `executeViewQuery`, og et felt med tom feltpolicy mangler som nøkkel i hver rad.
   - En `belongs_to`-include er `null` for en aktør som ikke ser forelderen, og et objekt for eieren.
   - Aktøren `{ id: null, role: "anonymous", kind: "anonymous" }` får null rader under `allow.authenticated()`.
   - `contains` og `starts_with` med søkeverdiene `100%` og `a_b`, med `100 percent` og `axb` som rader i tabellen.
   - `limit: 1000` mot et view med `query_limits: { default_limit: 2, max_limit: 3 }` gir 3 rader og `has_more: true`.
   - `db.transaction` som sletter rader og deretter kaster, etterlater radene urørt.
   - `createPostgresAdapter` med en falsk `PgPoolLike` som logger spørringene (skissen under).
   - `compileExpr` for `contains` med `new ParamCollector("postgres")` gir `("_t"."title" ILIKE $1 ESCAPE '\')` med parameteren `%50\%\_x%`.
2. Del `it`-blokken i `sql.test.ts:335` i én test per tema neste gang filen endres, slik at en feil peker på én garanti.
3. De tre sjekkene av feltpolicy på fremmednøkkelen ved include (`guarded-cte.ts:524-527`, `:550-553` og `:639-645`) gjør ingen forskjell så lenge CTE-en selv setter en skjult kolonne til `NULL` (`guarded-cte.ts:136-138`): en test med feltpolicyen `allow.role("admin")` på fremmednøkkelen består både med og uten sjekkene. Behold dem som forsvar i dybden; de kan ikke festes med en test gjennom `executeViewQuery`.
4. Seks av de overlevende mutantene er ikke dekket av filen: `quoteIdent` uten validering, sorteringslisten i kompilatoren, ukjent felt i `extra_where`, `max_depth` for include, versjonssifferet i `generateUuidV7` og `id` som siste sorteringsnøkkel i cursoren. Den første festes med én linje i samme fil, `expect(() => quoteIdent('a"b')).toThrow("Unsafe SQL identifier")`; de andre trenger egne tilfeller og kan tas når koden rundt dem endres.
5. Ekte kjøring mot en PostgreSQL-server hører til `sql-5` og `examples-15`. Den falske poolen dekker bare transaksjonsprotokollen og SQL-teksten.

```ts
it("postgres adapter wraps the callback in BEGIN/COMMIT and rolls back on error", async () => {
  const log: string[] = [];
  const client = {
    query: async (text: string) => {
      log.push(text);
      return { rows: [], rowCount: 0 };
    },
    release: () => log.push("release"),
  };
  const pg = createPostgresAdapter({ query: client.query, connect: async () => client });
  await pg.transaction(async (tx) => {
    await tx.execute("UPDATE x");
  });
  expect(log).toEqual(["BEGIN", "UPDATE x", "COMMIT", "release"]);
  log.length = 0;
  await expect(
    pg.transaction(async () => {
      throw new Error("boom");
    }),
  ).rejects.toThrow("boom");
  expect(log).toEqual(["BEGIN", "ROLLBACK", "release"]);
});
```

**Regresjonstest.** Filen i punkt 1 er regresjonstesten: hvert tilfelle skal feile når garantien det fester, fjernes.

**Utprøvd.** Ja, i en kopi av repoet: la til `packages/srv-sql/test/security-invariants.test.ts` med de ni tilfellene; alle ni består på uendret kode, og hver av ti mutanter gir minst ett feilende tilfelle mens `sql.test.ts` fortsatt består (tom `permit` i SQL og i minnet, radpolicy på `belongs_to` erstattet med sann, `escapeLikePattern` som returnerer inndata, fjernet `max_limit`-grense, anonym aktør i `tryFoldNullCmp`, `ROLLBACK` byttet med `COMMIT` i SQLite-adapteren og i PostgreSQL-adapteren, fjernet `BEGIN` i PostgreSQL-adapteren, og `ILIKE` byttet med `LIKE`); 97 av 97 tester grønne (de 88 eksisterende og de ni nye).

<a name="proc-3"></a>

### PROC-3: Steg i den genererte routeren kan fjernes uten at noen test eller `srv test-auth` feiler

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `guardrails-8`, `cli-hygiene-13`; se også `guardrails-1`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:340-345`, `:374`, `:423`, `:452`, `:521-526`, `:575-580`, `:611`, `:618`, `:643`, `:814-816`; `packages/srv-codegen/src/emit-views.ts:214`; `packages/srv-codegen/test/codegen.test.ts:275`; `packages/srv-cli/src/test-auth.ts:12-23`

**Hva er galt.** `docs/SRV-1-SPEC.md:146-159` lister stegene i kommando-pipelinen som garantier. Disse sjekkene kan likevel slettes fra emitteren, med full regenerering av alle sju eksemplene, uten at en eneste av de 88 testene eller `srv test-auth` reagerer: at autentiseringsmetoden stemmer med klienten (steg 1), at aktørtypen stemmer med klienten, validering av kommando-input (steg 4), validering av view-parametere, at idempotensnøkkelen er knyttet til aktøren (steg 5), at entiteter som ikke står i `writes`, får et skrivebeskyttet repo (steg 10), rollekravet på oppdatering og omsortering av options, sperren mot at anonyme aktører skriver options, og gjenbruk av en utløpt idempotensnøkkel. Pakkens egne to tester feller 1 av 21 mutanter (feil lagt inn med vilje) i routeren, og bare fordi `codegen.test.ts:275` sammenligner posisjonen til to kommentartekster. `srv test-auth` evaluerer policyer direkte gjennom `@srv/sql` og laster aldri `gen/router.ts`.

**Når det slår til.** Bare ved en regresjon i `emit-router.ts` eller `emit-views.ts`, og da også etter full regenerering. Steg 2 (klient-allowlist), steg 8 (autorisasjon) og `view.access` er dekket når eksemplene er regenerert: kontrollmutantene ga 14 og 1 feilende tester. To av de undersøkte sjekkene veier mindre: sperren mot anonyme option-skrivinger gjør bare forskjell hvis appens `authenticate` returnerer en aktør med `kind: "anonymous"` og en rolle som forvalter choice-settet (403 ble da til 201), og gjenbruk av en utløpt nøkkel er en protokollsjekk, ikke en sikkerhetssjekk. `cli-hygiene-13` ble løftet fra middels til høy fordi det har samme rotårsak som `guardrails-8`.

**Bevis.** Hver mutant ble bygget, de sju eksemplene regenerert (sju endrede `gen/router.ts`), og bygg, typesjekk, alle tester og `srv test-auth` kjørt: 88 bestod, og `srv test-auth` feilet for 0 av 7. Kontrollkjøringer mot taskhub viste virkningen: feil autentiseringsmetode ga 200 i stedet for 401 på view, kommando og options-liste; feil aktørtype ga 200 i stedet for 403; for lang verdi og feil type i kommando-input ga 200 i stedet for 422, og en ugyldig rad ble lagret; ugyldig enum-verdi i en view-parameter ga 200, og manglende parameter ga 500, i stedet for 422; et medlem som gjenbrukte en administrators idempotensnøkkel, fikk 200 med `Idempotent-Replayed: true` og administratorens resultat i stedet for 403; repoet for en entitet utenfor `writes` fikk `insert`, `update` og `delete`; et medlem kunne endre etiketten på en option og bytte rekkefølgen (200 i stedet for 403). Dekningsmålingen stemmer med dette: i alle sju `gen/router.ts` kjøres `return`-setningene for «Client authentication method mismatch», `ActorKindNotAllowed` og «Input validation failed» null ganger. Merk at mutantene må være rene slettinger: en variant som sammenligner med en umulig literal, gir `TS2367` i eksemplenes typesjekk og ser dermed felt ut uten at noen test har reagert.

Idempotens-tilfellet kan gjentas slik (bash); den siste kommandoen gir `Tests 88 passed (88)`:

```sh
sed -i 's/actorIdForKey = auth.actor.id ?? "anonymous";/actorIdForKey = "anonymous";/' packages/srv-codegen/src/emit-router.ts
pnpm -r build && for d in examples/*/; do (cd "$d" && pnpm srv:gen); done
pnpm test         # rydd opp etterpå: git checkout packages examples && pnpm -r build
```

**Forslag til endring.**
1. Legg til `packages/srv-codegen/test/pipeline.test.ts` som genererer kode fra en liten spec og kjører den gjennom `createTestHarness`, uavhengig av eksemplene. I `beforeAll`: `writeGeneratedFiles(fixtureSpec(), join(import.meta.dirname, ".fixture/gen"), { dialect: "sqlite" })` og deretter dynamisk `import` av `gen/testing.ts` derfra. Katalogen må ligge inne i pakken, ellers finner ikke de genererte filene `@srv/sql` og `@srv/format`. Slett den i `afterAll`, og legg `packages/srv-codegen/test/.fixture/` i `.gitignore`.
2. Fixturen (bygget med `defineService` og `desugarService` fra `@srv/spec`): klientene `web` (`session`, `user`, `default_exposed`), `bot` (`api_key`, `agent`) og `pub` (`none`, `anonymous`); rollene `member` og `admin`; entitetene `Project` og `Note` med `title: f.string().length(1, 20)`, et enum-felt og et valgfritt `f.choice("note_category", { managed_by_roles: ["admin"] })`; et view `notes` med en påkrevd enum-parameter; kommandoene `createNote` (`allow.authenticated()`, `reads: [Project]`, `writes: [Note]`) og `purgeNotes` (`allow.role("admin")`).
3. Én `it` per steg:
   - Steg 1: `harness.asActor({ ...member, authMethod: "bearer" })` får 401 på både view og kommando.
   - Aktørtype: `harness.asActor({ ...member, kind: "agent" })` på klienten `web` får 403.
   - Steg 4: for lang `title`, feil type og manglende påkrevd felt gir 422 hver, og `SELECT COUNT(*)` på `note` er fortsatt 0.
   - View-parametere: ugyldig enum-verdi, feil type og manglende parameter gir 422 hver.
   - Steg 5: administratoren kjører `purgeNotes` med en nøkkel og får 200; medlemmet får 403 med samme nøkkel, uten `Idempotent-Replayed`.
   - Utløpt nøkkel: sett `expires_at` i `_srv_idempotency` til en tid i fortiden med `harness.db.execute`; neste kall med samme nøkkel gir 200, ingen `Idempotent-Replayed` og en ny `note_id`.
   - Options: `options.update` og `options.reorder` som medlem gir 403, og `options.create` fra en aktør med `id: null` og rollen `admin` på klienten `pub` gir 403; tabellen `_srv_options` er uendret.
   - Steg 10: handleren for `createNote` lagrer `Object.keys(ctx.tx.Project).sort()`, og testen krever `["count", "exists", "findById", "findMany", "findOne"]`.
4. At `srv test-auth` ikke kjører den genererte routeren, er et eget funn (`guardrails-1`).

```ts
const FIXTURE_DIR = join(import.meta.dirname, ".fixture");

beforeAll(async () => {
  writeGeneratedFiles(fixtureSpec(), join(FIXTURE_DIR, "gen"), { dialect: "sqlite" });
  const { createTestHarness } = await import(join(FIXTURE_DIR, "gen/testing.ts"));
  harness = await createTestHarness({
    handlers: {
      createNote: async (input: any, ctx: any) => {
        projectRepoKeys = Object.keys(ctx.tx.Project).sort();
        const row = await ctx.tx.Note.insert(input);
        return { note_id: row.id };
      },
      purgeNotes: async () => ({ purged: 0 }),
    },
  });
  // seedUser for admin og member, og én rad i "project"
});
afterAll(async () => {
  await harness?.close();
  rmSync(FIXTURE_DIR, { recursive: true, force: true });
});

it("step 1: wrong auth method for the client gives 401 on views and commands", async () => {
  const caller = harness.asActor({ ...member, authMethod: "bearer" });
  expect((await caller.view("notes", { params: { kind: "memo" } })).status).toBe(401);
  expect((await caller.command("createNote", good())).status).toBe(401);
});
```

**Regresjonstest.** Filen i punkt 1 er regresjonstesten. Den genererer koden selv, så den fanger en regresjon i emitteren uten at eksemplene må regenereres.

**Utprøvd.** Ja, i en kopi av repoet: la til `packages/srv-codegen/test/pipeline.test.ts` med fixturen og de åtte tilfellene over, og `.fixture/` i `.gitignore`; alle åtte består på uendret kode, og ni mutanter i emitteren (én per sjekk som er listet under «Hva er galt») gir hver nøyaktig ett feilende tilfelle, mens `codegen.test.ts` består for alle ni; 105 av 105 tester grønne (88 eksisterende, ni fra [PROC-2](#proc-2) og åtte nye), og lint og typesjekk gir exit 0.

<a name="proc-4"></a>

### PROC-4: Format Freeze Lock-testen vokter ikke skjemaet; validatoren ble strammet inn etterpå

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-14`, `format-13`; se også `format-5`
- **Sted:** `packages/srv-format/test/format.test.ts:288-348`, `docs/SRV-1-SPEC.md:177-181`, `packages/srv-format/srv-1.schema.json`

**Hva er galt.** `docs/SRV-1-SPEC.md:181` sier at enhver endring i `srv-1.schema.json` eller kjernekonstantene voktes av Format Freeze Lock-testen. Testen fester bare `format`-konstanten, `additionalProperties` på roten, fire enum-lister og at fire egenskaper finnes, i tillegg til `SCALAR_TYPES` og versjonskonstantene. Skjemafilen leses ikke av noen fil under `packages/*/src`; `validateSpec` er håndskrevet og kan endres uavhengig av den. Det har også skjedd: `validate.ts` ble endret med 931 linjer lagt til og 65 fjernet i commit `8f4d940`, etter frysecommiten `352834d`. Antall feilkoder gikk fra 106 til 136 og advarsler fra 4 til 12, og seks dokumenter som var gyldige ved frysingen, er ugyldige nå.

**Når det slår til.** Skjemadelen gjelder alltid, for enhver endring utenfor de ti tingene testen fester; følgen er tapt kompatibilitet, ikke en sikkerhetsfeil. Validatordelen betyr bare noe hvis det finnes dokumenter skrevet mot den første validatoren: de to commitene er fra samme dag, uten tag eller utgivelse mellom. `docs/SRV-1-SPEC.md:178-179` sier ikke om «gyldig» betyr skjemaet eller `validateSpec`, så det er uavklart om innstrammingen er «additional CLI diagnostics» (tillatt) eller bryter «existing valid `srv/1` documents» (krever `srv/2`).

**Bevis.** Skjemaet ble redusert fra 32 til 9 `$defs`, med tømt `required` på roten, en ny toppnøkkel, `PolicyBlock` erstattet og `access` og `row_scope` slettet fra `ViewDef`: bygg, typesjekk og lint ga exit 0, og 88 tester bestod. Kontroll: å legge `"mtls"` til `ClientDef.auth.enum` feller testen. Seks varianter av taskhubs `srv.json` ble validert med validatoren fra frysecommiten og med dagens. Alle seks var gyldige ved frysingen og gir nå feil: feilstatus 200 på en kommando (`INVALID_ERROR_STATUS`), strengstandard på et `int`-felt (`INVALID_DEFAULT_TYPE`), `min` og `max` på et strengfelt (`INCOMPATIBLE_FIELD_CONSTRAINT`), en `bool`-kolonne sammenlignet med 1 (`TYPE_MISMATCH`), `sort_by` på et `json`-felt (`UNSORTABLE_FIELD_TYPE`) og include i tre nivåer (`INCLUDE_DEPTH_EXCEEDS_MAX_DEPTH`).

**Forslag til endring.**
1. I testen `enforces frozen srv/1 structural lock and constants` (`format.test.ts:288`): legg til en SHA-256 av skjemaet i kanonisk form og sammenlign med en konstant (diffen under; `schema` er variabelen testen allerede leser inn på linje 302). Kanonisk form betyr at objektnøkler sorteres rekursivt og tabeller beholder rekkefølgen, slik at ren omformatering ikke slår ut. En skjemaendring krever da at konstanten endres i samme commit, og det er synlig i gjennomgangen.
2. Rett `docs/SRV-1-SPEC.md:181` slik at setningen stemmer med testen, og legg til én setning under «Evolution Rules» som avgjør hva et gyldig `srv/1`-dokument er. Anbefalt: gyldig betyr at `validateSpec` ikke gir feil; en ny feilkode etter første tag er en formatendring, mens nye advarsler er tillatt.
3. Sett en git-tag på commiten der formatet regnes som fryst, slik at «etter frysingen» har en entydig referanse. Innfør senere innstramminger som `warn(...)` i `packages/srv-format/src/validate.ts`, ikke som `err(...)`.
4. Samsvar mellom skjemaet og `validateSpec` (kjøre skjemaet mot eksemplenes `srv.json`) er et eget funn (`format-5`).

```diff
--- a/packages/srv-format/test/format.test.ts
+++ b/packages/srv-format/test/format.test.ts
@@ -1,3 +1,4 @@
+import { createHash } from "node:crypto";
 import { readFileSync } from "node:fs";
 import { dirname, join } from "node:path";
 import { fileURLToPath } from "node:url";
@@ -13,6 +14,18 @@ import {
 
 const __dirname = dirname(fileURLToPath(import.meta.url));
 
+// Keys sorted recursively, arrays kept in order: reformatting the schema does not change the hash.
+const canonical = (v: unknown): unknown =>
+  Array.isArray(v)
+    ? v.map(canonical)
+    : v && typeof v === "object"
+      ? Object.fromEntries(
+          Object.keys(v)
+            .sort()
+            .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
+        )
+      : v;
+
 function baseSpec(): SrvSpec {
   return {
     format: "srv/1",
@@ -345,6 +358,12 @@ describe("@srv/format diffSpecs", () => {
     expect(schema.$defs.ViewIncludeDef.properties.limit).toBeDefined();
     expect(schema.$defs.ViewIncludeDef.properties.sort_by).toBeDefined();
     expect(schema.$defs.CommandTargetDef.properties.field).toBeDefined();
+    // Any semantic change to the schema must update this hash in the same commit.
+    expect(
+      createHash("sha256")
+        .update(JSON.stringify(canonical(schema)))
+        .digest("hex"),
+    ).toBe("d1cee7cfe5f20ec8c488e74266fcda471c8b27cd7297050b838d8327312c1332");
   });
 
   it("validates array restrictions, has_many FKs, target.field uniqueness, string/in ops, and invariant exists bans", () => {
```

**Regresjonstest.** Hash-sammenligningen i punkt 1 er testen. Verdien i diffen er regnet ut for skjemaet ved denne commiten.

**Utprøvd.** Ja, i en kopi av repoet: la diffen over inn i `format.test.ts`; testen består på uendret skjema og feiler når `$defs.ViewDef.properties.row_scope` slettes fra `srv-1.schema.json`; 19 av 19 tester i `@srv/format` grønne, og lint gir exit 0.

<a name="proc-5"></a>

### PROC-5: `--update-snapshot` skriver uten å vise diffen, og clinic-care sammenligner ikke snapshotet

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** –; se også `guardrails-10`, `guardrails-12`
- **Sted:** `packages/srv-cli/src/test-auth.ts:977-1000`, `packages/srv-cli/src/test-auth.ts:1023-1036`, `examples/clinic-care/test/clinic-care.e2e.test.ts:846-866`

**Hva er galt.** `AGENTS.md` forbyr `srv test-auth --update-snapshot` før et menneske har sett diffen i auth-matrisen, men verktøyet støtter ikke regelen. Med `--update-snapshot` skriver `runTestAuth` filen ubetinget (`test-auth.ts:982-985`): uten å lese den gamle, uten å skrive ut hva som endret seg, og også når invarianter feiler. Den som godkjenner, må altså selv finne diffen med `git diff` i en stor JSON-fil. I tillegg er clinic-care den eneste eksempelappen der ingen test sammenligner snapshotet med det `srv test-auth` beregner: testen i `clinic-care.e2e.test.ts:846-866` krever bare at filen kan leses og har minst én nøkkel. Dette er skilt ut fra `guardrails-10` fordi det rettes i verktøyet, ikke i CI; alvorligheten er satt til middels fordi det forutsetter at noen kjører `--update-snapshot`.

**Når det slår til.** Når noen kjører `--update-snapshot` for å få en rød sjekk grønn; den nye matrisen er da godkjent uten at endringen er vist. For clinic-care går enhver endring i auth-matrisen gjennom `pnpm test`, og fanges bare hvis `srv test-auth` kjøres for hånd. De seks andre eksemplene sammenligner snapshotet i sin egen test (fleet-dispatch med feil opsjonsnavn, se [PROC-9](#proc-9)).

**Bevis.** I clinic-care, med `prescribeMedication` eksponert for `triage_agent`: `pnpm check` ga exit 0, `srv test-auth` ga exit 1, og `srv test-auth --update-snapshot` skrev «Snapshot updated» og ga exit 0. I en egen prøve med en spec som gir to feilende `bola-cross-owner`-invarianter og fire endrede matriseceller, ga vanlig kjøring exit 1, status `mismatch` og fire `CHANGED`-linjer. Med `--update-snapshot` var exit fortsatt 1 på grunn av invariantene, men filen ble overskrevet, status ble `updated`, og `CHANGED`-linjene ble ikke skrevet ut.

**Forslag til endring.**
1. I `runTestAuth` (`packages/srv-cli/src/test-auth.ts:977-1000`): les det eksisterende snapshotet først, regn ut `diffSnapshots(expected, snapshot)` før forgreningen, og legg resultatet i `report.snapshotDiffs`. Når `opts.updateSnapshot` er satt og `failedInvariants.length > 0`, skal filen ikke skrives; sett `report.snapshotStatus = "refused"` og `snapshotOk = false` (skissen under). Fordi den gamle filen nå alltid leses, gir en snapshot-fil med ugyldig JSON en feil også med `--update-snapshot`; i dag blir den overskrevet.
2. Legg `"refused"` til unionen for `snapshotStatus` i `AuthTestReport` (`test-auth.ts:77`).
3. I tekstutskriften (`test-auth.ts:1023-1036`): skriv linjene i `report.snapshotDiffs` rett etter «Snapshot updated: …», og skriv «Snapshot NOT updated: fix the failing invariant(s) first.» for `refused`.
4. I `examples/clinic-care/test/clinic-care.e2e.test.ts`: legg til en test som kaller `runTestAuth(SPEC_PATH, { snapshotPath: SNAP_PATH })` fra `@srv/cli` (allerede en avhengighet i eksempelet) og krever `report?.snapshotStatus` lik `"matched"` og `result.exitCode` lik 0.
5. Endringen berører bare utskriften og statusen ved `--update-snapshot`, ikke matrisen, så ingen snapshot må oppdateres.

```ts
let snapshotOk = true;
if (opts.snapshotPath) {
  const absSnap = resolve(opts.snapshotPath);
  const expected = existsSync(absSnap)
    ? (JSON.parse(readFileSync(absSnap, "utf8")) as AuthMatrixSnapshot)
    : null;
  const diffs = expected ? diffSnapshots(expected, snapshot) : [];
  if (diffs.length > 0) report.snapshotDiffs = diffs;
  if (opts.updateSnapshot && failedInvariants.length > 0) {
    report.snapshotStatus = "refused";
    snapshotOk = false;
  } else if (opts.updateSnapshot) {
    mkdirSync(dirname(absSnap), { recursive: true });
    writeFileSync(absSnap, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    report.snapshotStatus = "updated";
  } else if (!expected) {
    report.snapshotStatus = "missing";
    snapshotOk = false;
  } else {
    report.snapshotStatus = diffs.length > 0 ? "mismatch" : "matched";
    snapshotOk = diffs.length === 0;
  }
}
```

**Regresjonstest.** Utvid testen `test-auth runs invariants, writes snapshot, passes match, and fails on drift` i `packages/srv-cli/test/cli.test.ts:182-302`. Lag en kopi av specen der den andre `permit`-regelen på `commands.deleteDoc.access` er byttet til `actor.kind == "user"` (gir feilende `bola-cross-owner`), kjør med `updateSnapshot: true`, og krev status `refused` og uendret filinnhold. Kjør deretter den eksisterende `widenedPath` med `updateSnapshot: true`, og krev status `updated`, at `snapshotDiffs` nevner `deleteDoc`, og at `result.message` inneholder `CHANGED matrix.`.

**Utprøvd.** Ja, i en kopi av repoet: endret `runTestAuth` som i skissen og punkt 2 og 3, utvidet testen i `cli.test.ts` og la til clinic-care-testen i punkt 4; den utvidede testen består med endringen og feiler på dagens kode med `expected 'updated' to be 'refused'`, og clinic-care-testen feiler med `expected 'mismatch' to be 'matched'` når én celle i snapshotet endres for hånd; alle testene grønne (106 av 106 sammen med testfilene fra [PROC-2](#proc-2) og [PROC-3](#proc-3)), ingen snapshot måtte oppdateres, og lint og typesjekk gir exit 0.

<a name="proc-6"></a>

### PROC-6: OpenAPI, MCP, typer og PostgreSQL-DDL fra emitterne har ingen tester som fanger feil

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `emitters-8`; se også `cli-hygiene-3`
- **Sted:** `packages/srv-codegen/test/codegen.test.ts:133-322`, `packages/srv-codegen/src/emit-openapi.ts:139-150`, `:216-218`, `:318`; `packages/srv-codegen/src/emit-mcp.ts:16-19`, `:62-76`; `packages/srv-codegen/src/util.ts:38-91`; `packages/srv-codegen/src/generate.ts:28-30`; `packages/srv-codegen/src/emit-types.ts:183-188`

**Hva er galt.** `codegen.test.ts` har 2 tester med 60 `expect`, og 32 av dem er `toContain` eller `toMatch` på generert tekst. Av 26 håndskrevne mutanter (énlinjes feil lagt inn med vilje) i emitterne overlever 19 alle de 88 testene når eksemplene ikke regenereres; det er [PROC-1](#proc-1). Etter regenerering og typesjekk av alle sju eksemplene overlever fortsatt 9, og åtte av dem gjelder kontrakter og typer som ingen test kontrollerer innholdet i: i OpenAPI blir felt med feltpolicy merket påkrevd, `next_cursor` mister `null`, og `Idempotency-Key` blir aldri påkrevd; i MCP faller `required`-listen bort; i JSON-skjemaet blir `int` til `number`, og nullbare skalarer mister `null`; TypeScript-typen for en `belongs_to`-include mister `| null`; `schema.postgres.sql` får SQLite-DDL. Den niende er at validering av påkrevde felt i generert kode kan slås av. En ekstern klient generert fra kontraktene blir da feil uten at noe i repoet merker det.

**Når det slår til.** Ved en regresjon i `emit-openapi.ts`, `emit-mcp.ts`, `fieldToJsonSchema` i `util.ts`, `emit-types.ts` eller `generate.ts`. Feilen merkes først av den som bruker kontraktsfilene eller PostgreSQL-skjemaet. De ti andre mutantene felles av testene eller typesjekken når eksemplene er regenerert.

**Bevis.** Uten regenerering: 19 overlever og 7 felles, og én av de sju er en kompileringsfeil i mutanten. Eksempler på forskjellen regenerering gjør: slettet klient-allowlist i `executeView` ga 88 bestått uten regenerering og 2 feilet etter; slettet `view.access`-sjekk ga 4 feilet etter; et testharness som ikke laster DDL, ga 36 feilet etter. Etter regenerering består de 9 nevnte både testene, `srv test-auth`, bygg og typesjekk. `examples/taskhub/test/taskhub.e2e.test.ts:340-394` genererer riktignok til en midlertidig katalog, men bare for å vise at en bevisst ødelagt spec ikke kompilerer.

**Forslag til endring.**
1. Legg til `packages/srv-codegen/test/contracts.test.ts`. Bygg en liten spec med `desugarService` (en entitet med et `int`-felt, et nullbart strengfelt, et felt med feltpolicy og en `belongs_to`-relasjon; et view som inkluderer relasjonen; en kommando med `idempotency: "required"`), kall `generateAll(spec, { dialect: "sqlite" })` én gang, og kontroller parset JSON i stedet for tekst (skissen under).
2. Kontroller i samme fil at `files.get("schema.postgres.sql")` er lik `generateDDL(spec, "postgres")`, at `schema.sqlite.sql` er lik `generateDDL(spec, "sqlite")`, og at de to er ulike.
3. Validering av påkrevde felt dekkes av pipeline-testen i [PROC-3](#proc-3) (manglende påkrevd felt gir 422).

```ts
const files = generateAll(spec, { dialect: "sqlite" });
const openapi = JSON.parse(files.get("contracts/openapi.json")!);
const mcp = JSON.parse(files.get("contracts/mcp.json")!);
const view200 =
  openapi.paths["/v1/views/items"].post.responses["200"].content["application/json"].schema;
const item = view200.properties.items.items;
const cmd = openapi.paths["/v1/commands/addItem"].post;

it("OpenAPI: field-policy fields are not required, includes are nullable", () => {
  expect(item.required).toEqual(["id", "name", "qty", "note", "owner"]); // ikke "secret"
  expect(item.properties.owner.anyOf[1]).toEqual({ type: "null" });
  expect(view200.properties.page_info.properties.next_cursor.type).toEqual(["string", "null"]);
});

it("OpenAPI: scalar mapping keeps integer and null", () => {
  expect(item.properties.qty.type).toBe("integer");
  expect(item.properties.note.type).toEqual(["string", "null"]);
});

it("OpenAPI and MCP: required inputs and the Idempotency-Key header", () => {
  expect(cmd.parameters).toEqual([
    { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string" } },
  ]);
  expect(cmd.requestBody.content["application/json"].schema.required).toEqual(["name", "qty"]);
  const tool = mcp.tools.find((t: { name: string }) => t.name === "addItem");
  expect(tool.inputSchema.required).toEqual(["name", "qty"]);
});

it("types.ts: a belongs_to include is typed nullable", () => {
  expect(files.get("types.ts")).toMatch(/owner: \{[^}]*\} \| null;/s);
});
```

**Regresjonstest.** Filen i punkt 1 og 2 er regresjonstesten.

**Utprøvd.** Ja, i en kopi av repoet: la til `packages/srv-codegen/test/contracts.test.ts` med de fem tilfellene (de fire i skissen og DDL-sammenligningen i punkt 2); alle fem består på uendret kode, og av ni mutanter som svarer til de ni overlevende, gir åtte ett feilende tilfelle i filen, mens den niende (validering av påkrevde felt) gir to feilende tilfeller i pipeline-testen fra [PROC-3](#proc-3); `codegen.test.ts` består for alle ni.

<a name="proc-7"></a>

### PROC-7: `@srv/format`-testene dekker 46 av 148 diagnosekoder og ikke retningen i `srv diff`

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-14`; se også `guardrails-9`, `format-6`, `format-1`, `guardrails-5`
- **Sted:** `packages/srv-format/test/format.test.ts:1-631`, `packages/srv-format/src/validate.ts`, `packages/srv-format/src/diff.ts:76-624`

**Hva er galt.** `format.test.ts` har 19 tester, de fleste store tilfeller som kontrollerer at et sett koder er til stede. Av 148 diagnosekoder i `validate.ts` (136 feil og 12 advarsler) er 46 nevnt i en test, altså 31 %. Av 37 endringstyper i `diffSpecs` er 16 nevnt i `format.test.ts` og 17 i en eller annen test. `POLICY_WIDENED`, en av de fem typene `AGENTS.md` krever menneskelig godkjenning for, er aldri kontrollert ved navn. Ingen test krever at noe ikke skal flagges for sikkerhetsgjennomgang; de to negative kontrollene som finnes (`format.test.ts:187` og `:210`), gjelder `hasDestructiveDbChanges`. Ingen test gir `validateSpec` noe annet enn et objekt.

**Når det slår til.** Når noen endrer `validate.ts` eller `diff.ts`. Funnet selv viser ingen feil i `validateSpec` eller `diffSpecs`; de konkrete feilene i diffen står i `format-1` og `guardrails-5`, og unntak ved misdannet input i `format-6`.

**Bevis.** Dekning for `format.test.ts` over `packages/srv-format/src`: setninger 71,11 %, grener 63,68 %, linjer 71,2 %; `validate.ts` 69,3 % av linjene og `diff.ts` 78,8 %. Blant kodene uten test: `INVALID_ROOT`, `MISSING_REQUIRED_KEY`, `UNKNOWN_TOP_LEVEL_KEY`, `UNKNOWN_TYPE`, `UNKNOWN_REF_ENTITY`, `VAR_OUT_OF_SCOPE`, `UNKNOWN_VIEW_FIELD`, `UNKNOWN_EXPR_OP`, `INVALID_POLICY` og `MISSING_VISIBILITY`. To mutanter (feil lagt inn med vilje) i `diff.ts` overlever alle 88 tester og `srv test-auth` for alle sju eksemplene: at en fjernet `forbid` ikke lenger regnes som utvidelse (`POLICY_WIDENED` med sikkerhetsgjennomgang ble til ingen endring), og at `view.row_scope` ikke lenger sammenlignes (`PUBLIC_ACCESS_ADDED` på `view.notes.row_scope` forsvant).

**Forslag til endring.**
1. I `format.test.ts`: legg til en tabell `CASES` med én minimal endring av `baseSpec()` per diagnosekode, kjørt med `it.each`, som krever at koden er blant feilene eller advarslene fra `validateSpec` (skissen under). Begynn med de ti kodene over.
2. Legg til en fullstendighetstest som leser `src/validate.ts`, henter alle koder med `/\b(?:err|warn)\(\s*"([A-Z0-9_]+)"/g` (148 i dag) og krever at antallet uten tilfelle ikke overstiger et tall som bare senkes. En ny kode uten test feller da suiten.
3. Legg til en diff-matrise: en tabell med navn, endring fra gammel til ny spec, forventede `kind`-verdier og forventet `hasSecurityReviewChanges`. Minst disse fire radene, som ved denne commiten gir de oppgitte resultatene mot taskhubs `srv.json`: ingen endring gir ingen `contractChanges` og `false`; en fjernet `forbid` gir `POLICY_WIDENED` og `true`; en ny `forbid` gir `POLICY_TIGHTENED` og `false`; `row_scope` på et view satt til offentlig gir `PUBLIC_ACCESS_ADDED` (sammen med `POLICY_TIGHTENED`) og `true`. Legg til samme fullstendighetstest for `kind: "…"` i `diff.ts` (37 i dag).
4. Legg til en test som gir `validateSpec` verdiene `null`, `[]`, `"x"` og `42` og krever `INVALID_ROOT` uten unntak; det er oppførselen ved denne commiten.

```ts
const CASES: Record<string, (spec: any) => unknown> = {
  INVALID_ROOT: () => null,
  UNKNOWN_TOP_LEVEL_KEY: (s) => {
    s.workflows = {};
  },
  MISSING_REQUIRED_KEY: (s) => {
    delete s.views;
  },
  UNKNOWN_TYPE: (s) => {
    s.entities.Item.fields.title.type = "strng";
  },
};

describe("diagnostics table", () => {
  it.each(Object.entries(CASES))("%s", (code, mutate) => {
    const spec = baseSpec();
    const replaced = mutate(spec);
    const res = validateSpec(replaced === undefined ? spec : replaced);
    expect([...res.errors, ...res.warnings].map((d) => d.code)).toContain(code);
  });

  it("every diagnostic code has a case or is on the shrinking list", () => {
    const src = readFileSync(join(__dirname, "../src/validate.ts"), "utf8");
    const codes = new Set(
      [...src.matchAll(/\b(?:err|warn)\(\s*"([A-Z0-9_]+)"/g)].map((m) => m[1]!),
    );
    const uncovered = [...codes].filter((c) => !(c in CASES));
    expect(uncovered.length).toBeLessThanOrEqual(144); // senkes for hvert nytt tilfelle; målet er 0
  });
});
```

**Regresjonstest.** Tabellen, fullstendighetstesten og diff-matrisen er regresjonstestene.

**Utprøvd.** Ja, i en kopi av repoet: la skissen inn nederst i `format.test.ts`; de fire tilfellene og fullstendighetstesten består (24 av 24 tester i `@srv/format`), og regulæruttrykket finner 148 koder, hvorav 144 mangler tilfelle. De fire radene i punkt 3 og de fire rotverdiene i punkt 4 er kjørt som skript mot `diffSpecs` og `validateSpec` og gir resultatene som står der; selve diff-matrisen og de øvrige tilfellene i tabellen er ikke skrevet.

<a name="proc-8"></a>

### PROC-8: DSL-ens sikre standardvalg (`forbid`, `User`, choice-sett, idempotens) er ikke testet

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-9`
- **Sted:** `packages/srv-spec/test/spec.test.ts:196-402`, `packages/srv-spec/src/policy.ts:42-65`, `packages/srv-spec/src/policy.ts:155-161`, `packages/srv-spec/src/desugar.ts:152`, `:230-245`, `:273`, `:460`; `packages/srv-spec/src/expr.ts:38-106`

**Hva er galt.** `spec.test.ts` har 6 tester. Av 26 mutanter (feil lagt inn med vilje) i `packages/srv-spec/src` overlever 19 pakkens egne tester, og 13 overlever hele suiten når eksemplene ikke bygges på nytt. Når hele arbeidsflyten kjøres (`srv build`, `srv gen`, alle tester og `srv test-auth` for de sju eksemplene), består fortsatt 6: en enkeltstående `forbid`-regel blir til en `permit`; standardforvalterne av et choice-sett blir alle roller; `e.not` returnerer argumentet uendret; radsynligheten til den innebygde `User` blir offentlig (12 filer endres ved regenerering); standard idempotens blir `none` (23 filer endres); og overstyringer av feltsynlighet i `user_entity` ignoreres. Dette er DSL-ens sikre standardvalg (blant annet konvensjon 3, 5 og 6 i `AGENTS.md`). Ingen test importerer en eksempelspec eller kaller `runBuild`, typeflaten til DSL-en har ingen `@ts-expect-error`-tester, og determinismetesten (`spec.test.ts:245-249`) sammenligner to kall til samme builder.

**Når det slår til.** Ved en regresjon i `desugar.ts`, `policy.ts` eller `expr.ts`. Ti av de 13 endrer `dist/srv.json` og fanges av avvikssjekken i [PROC-1](#proc-1) når den finnes; tre endrer ingen eksempelfil, fordi ingen eksempelapp bruker det berørte. Konvensjon 7 (utelatt `clients`) er testet. Alvorligheten er middels fordi en regresjon i desugaringen vises i `dist/srv.json`, som kan sammenlignes.

**Bevis.** Tallene over. Kontrollkjøringer viste virkningen: `forbid.role("viewer")` som radpolicy ga `{ permit: [], forbid: [role == viewer] }` på uendret kode og `{ permit: [role == viewer], forbid: [] }` på mutanten; en anonym aktør som skulle få `null` for forfatteren, fikk `{ id: "u1", name: "Private Person" }`; `permit: [not(draft == true)]` ble til `[draft == true]`. Dekning for pakkens egne tester: linjer 81,35 %, grener 73,21 %.

**Forslag til endring.**
1. Legg til `packages/srv-spec/test/policy-table.test.ts` med en tabell over `desugarPolicy(input, ctx)` som krever nøyaktig `PolicyBlock` med `toEqual`, én rad per builder i `allow` og `forbid` (`policy.ts:42-65`). Se skissen.
2. I samme fil: nøyaktig IR for `e.not(x)` (`{ op: "not", arg: x }`) og `e.exists(relation, alias, callback)` med `where`, og etter hvert for funksjonene som aldri kalles i testene i dag (`e.lit`, `e.var`, `e.col`, `e.neq`, `e.lt`, `e.lte`, `e.gt`, `e.in`, `e.and`, `e.existsFrom`).
3. I samme fil: `desugarService` på en minimal tjeneste, med krav til standardene: `entities.User.visibility.row` er `actor.id != null`; `visibility.fields.email` er «seg selv eller `admin`»; en overstyring i `user_entity.visibility.fields` beholdes; `choice_sets.<nøkkel>.managed_by_roles` er `["admin"]` når ingenting er oppgitt; `commands.<navn>.idempotency` er `"optional"`; `created_by_id` finnes som standard og mangler med `track_creator: false`.
4. Typeflaten: legg tre `@ts-expect-error`-linjer i en funksjon som aldri kalles, i samme testfil: `forbid.role(["viewer"])`, `allow.actorKind("robot")` og `allow.any(forbid.role("viewer"))`. De kontrolleres først når testfilene typesjekkes ([PROC-9](#proc-9)).
5. Testen i [PROC-1](#proc-1) som sammenligner `runBuild` med innsjekket `dist/srv.json`, gir den sammenligningen mot en fasit som determinismetesten ikke gir.

```ts
const role = (r: string) => ({ op: "eq", left: { var: "actor.role" }, right: { lit: r } });
const owner = (prefix: string) => ({
  op: "eq",
  left: { var: `${prefix}.created_by_id` },
  right: { var: "actor.id" },
});
const authenticated = { op: "neq", left: { var: "actor.id" }, right: { lit: null } };

const block = (permit: unknown[], forbid: unknown[] = []) => ({ permit, forbid });

const cases: Array<[string, PolicyInput, PolicyContext, unknown]> = [
  ["bare forbid stays a forbid", forbid.role("viewer"), "entity", block([], [role("viewer")])],
  ["allow.owner() default field", allow.owner(), "entity", block([owner("row")])],
  ["allow.owner() on a command", allow.owner(), "command", block([owner("target")])],
  ["allow.authenticated()", allow.authenticated(), "view_access", block([authenticated])],
];

describe("desugarPolicy: exact ExprIR per builder", () => {
  it.each(cases)("%s", (_name, input, ctx, expected) => {
    expect(desugarPolicy(input, ctx)).toEqual(expected as PolicyBlock);
  });

  it("e.not wraps its argument", () => {
    const draft = e.eq("row.draft", true);
    expect(e.not(draft)).toEqual({ op: "not", arg: draft });
  });
});
```

**Regresjonstest.** Filen i punkt 1 til 3 er regresjonstesten.

**Utprøvd.** Ja, i en kopi av repoet: la til `packages/srv-spec/test/policy-table.test.ts` med sju tilfeller (de fem i skissen, der `e.not`-tilfellet også krever nøyaktig IR for `e.exists` med `where`, og to for standardvalgene i punkt 3); alle sju består på uendret kode, og ni mutanter som `spec.test.ts` slipper gjennom, gir hver minst ett feilende tilfelle: de seks som overlever hele arbeidsflyten, og i tillegg feil standardfelt i `allow.owner()`, `e.exists` uten `where` og ignorert `track_creator: false`. De tre linjene i punkt 4 gir alle `TS2345` når de typesjekkes uten `@ts-expect-error`.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="proc-9"></a>PROC-9 | `guardrails-14` | Alle `tsconfig.json` utelater `test/**`, så `pnpm typecheck` ser aldri testkoden; en typesjekk av testfilene gir 11 feil i fire eksempeltester, blant dem `runTestAuth(specPath, { snapshot: snapPath })` i `examples/fleet-dispatch/test/fleet-dispatch.e2e.test.ts:777`, der opsjonen heter `snapshotPath` (testen sammenligner likevel hele matrisen med `toEqual`, så snapshotet er dekket). | Legg til `tsconfig.test.json` i roten (`extends: "./tsconfig.base.json"`, `noEmit: true`, `include` med `packages/*/test/**/*.ts` og `examples/*/test/**/*.ts`), kjør `tsc -p tsconfig.test.json` som siste ledd i rotskriptet `typecheck`, rett opsjonsnavnet på linje 777, og rett de ti andre feilene (ni `TS18048` der `report` kan være `undefined` i campus-lms, ledger-vault og fleet-dispatch, og én `TS7022` i `examples/marketplace-hub/test/marketplace-hub.e2e.test.ts:411`). | S |
| <a name="proc-10"></a>PROC-10 | `cli-hygiene-19` | Pakketestene er få og brede (format 19, sql 7, spec 6, cli 5, codegen 2, mot 49 i eksemplene) og dekker alene 75,9 % av linjene og 64,5 % av grenene; `runBuild` (`packages/srv-cli/src/commands.ts:147-210`) og `runDev` (`:341-376`) har ingen test, `bin.ts` kjøres bare én gang som barneprosess av marketplace-hub-testen, og `createPostgresAdapter` (`packages/srv-sql/src/adapter.ts:128-162`) kjøres aldri. | Legg i `packages/srv-cli/test/cli.test.ts` til en `runBuild`-test (taskhub-specen til en midlertidig fil er lik innsjekket `dist/srv.json`, og en manglende spec gir `exitCode` 1 med «Spec file not found») og en test som starter `dist/bin.js` med en ukjent kommando og krever exit 1 og `Unknown command` på stderr; adapteren dekkes av [PROC-2](#proc-2), og de brede testene deles når de likevel endres. | M |

## Policy-semantikk og DSL

I SQL-stien holder policyene det de lover: eiersjekker er NULL-sikre (`kolonne = NULL` er aldri sant), standardkolonnen for `allow.owner()` er `created_by_id`, som er NOT NULL, anonym tilgang krever at en `auth: "none"`-klient er listet på operasjonen (ellers 401), `view.where` kjøres mot den beskyttede CTE-en `"_guarded"`, og sorteringsverdier med feltpolicy nulles i cursoren. Det som ikke holder, er at samme `PolicyBlock` har to evaluatorer med ulik NULL-håndtering: minne-evaluatoren, som brukes for `command.access` uten `exists` og for `view.access`, feiler åpent ([POL-1](#pol-1)), mens SQL-kompilatoren skjuler rader for alle ([POL-3](#pol-3)). I tillegg godtar forfatter-DSL-en flere feilskrivinger uten diagnostikk; den alvorligste er at en eksplisitt `entity("User")` mister standardvernet av `email` ([POL-2](#pol-2)). En statisk gjennomgang av de sju eksempelappene fant ingen av de sårbare formene bak [POL-1](#pol-1), [POL-2](#pol-2), [POL-3](#pol-3), [POL-6](#pol-6) og [POL-7](#pol-7), så dette er latente feil i rammeverket og ikke åpne hull i eksemplene. Unntaket er [POL-5](#pol-5), som kan utnyttes i taskhub slik appen er sjekket inn.

<a name="pol-1"></a>

### POL-1: Minne-evaluatoren regner `NULL = NULL` som sant, så `allow.owner()` kan omgås

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-2`
- **Sted:** `packages/srv-sql/src/expr.ts:411-414` (`eq`/`neq`), `:439-443` (`in`) og `:461-467` (`evaluatePolicyInMemory`); kalt fra `packages/srv-codegen/src/emit-router.ts:775-782` og `packages/srv-codegen/src/emit-views.ts:257-260`

**Hva er galt.** `evalExpr` sammenligner med `===` og `!==`. Når både kolonnen og verdien den sammenlignes med er `null`, blir `eq` sann, mens SQL-kompilatoren gir `"kolonne" = NULL`, som aldri er sant. Den genererte routeren bruker minne-evaluatoren for alle `command.access`-policyer uten `exists`, så en aktør med `id: null` regnes som eier av alle rader der eierkolonnen er NULL. Det samme gjelder enhver sammenligning mellom en nullbar kolonne og en valgfri inputverdi, for eksempel et delingstoken. Prosjektet har selv slått fast at minne-evaluatoren skal følge SQL for NULL, men bare rettet det for `lt`/`lte`/`gt`/`gte` (`docs/LESSONS-LEARNED.md:43-45`).

**Når det slår til.** Alle tre må være oppfylt: (1) policyen evalueres i minnet, altså `command.access` uten `exists`; (2) kolonnen det sammenlignes med, er nullbar, og raden har NULL; (3) den andre siden er også `null`. Det siste skjer når `actor.id` er `null` (kommandoen lister en `auth: "none"`-klient, eller appens `authenticate()` returnerer en tjeneste- eller agentaktør uten id), eller når policyen sammenligner med et valgfritt inputfelt som kalleren utelater. Det slår ikke til for `allow.owner()` uten argument (`created_by_id` er NOT NULL), for kommandoer uten anonym klient når det er `actor.id` som sammenlignes (401), for policyer med `exists` (SQL-stien, 403) eller for `allow.all(allow.authenticated(), allow.owner(x))`. Ingen av de sju eksempelappene har kombinasjonen; `completeDispatch` i fleet-dispatch har en eierregel på en nullbar kolonne, men lister ingen anonym klient. Varianten med tjenesteaktør uten id krever en feil i appen, siden `docs/AUTHORING-GUIDE.md:234` sier at slike aktører må ha en id. `view.access` evalueres også i minnet, men uten rad; der er bare sammenligninger mellom `actor.*` og `param.*` berørt.

**Bevis.** Verifiseringen bygde en spesifikasjon med en kommando som lukker en sak (`access: allow.any(allow.owner("assignee_id"), allow.role("admin"))`, klientene `web` og en `auth: "none"`-klient) gjennom `srv build`, `srv check`, `srv gen` og den genererte testharnessen. Anonym kaller mot en sak tildelt en annen bruker ga 403. Innlogget medlem som ikke er tildelt, mot en utildelt sak, ga 403. Anonym kaller mot en utildelt sak ga 200, og saken ble lukket. Tjenesteaktør med `id: null` ga 200, med `id: "svc-1"` 403. Samme eierregel kombinert med en `exists` (SQL-stien) ga 403. `srv check` avsluttet med kode 0 og bare advarselen `ANON_CLIENT_DENIED_BY_POLICY`, som påstår det motsatte av det som skjer. `srv test-auth` skrev `DENIED:Forbidden` for den anonyme klienten, fordi den evaluerer kommandotilgang bare mot rader der eieren er satt. I en differensialtest der samme policy ble evaluert begge veier, avvek 7 av 11 NULL-tilfeller.

Varianten uten anonym aktør: med `allow.any(allow.owner(), allow.where(e.eq("target.share_token", "input.token")))`, nullbar `share_token` og valgfritt `token` fikk en innlogget ikke-eier 200 på alle rader der `share_token` er NULL, ved å utelate tokenet, og 403 med feil token. `srv build` og `srv check` ga 0 advarsler.

Minimal reproduksjon (kjør `pnpm -r build`, lagre som `repro.mjs` i rotmappen og kjør `node repro.mjs`):

```js
import { evaluatePolicyInMemory } from "./packages/srv-sql/dist/index.js";
import { allow, desugarPolicy } from "./packages/srv-spec/dist/index.js";

const access = desugarPolicy(allow.any(allow.owner("assignee_id"), allow.role("admin")), "command");
const anon = { id: null, role: "anonymous", kind: "anonymous" };
const check = (row) =>
  evaluatePolicyInMemory(access, { actor: anon, input: {}, target: { name: "ticket", row } });
console.log(check({ id: "t1", assignee_id: "u1" })); // false
console.log(check({ id: "t2", assignee_id: null })); // true: anonym aktør regnes som eier
```

**Forslag til endring.** Gjør minne-evaluatoren treverdi, slik SQL er: en sammenligning der en operand er NULL, er ukjent, `and`, `or` og `not` fører ukjent videre, og ukjent nekter både i `permit` og i `forbid`. Da svarer den som `compilePolicy` gjør i dag.
1. `evalExpr` i `packages/srv-sql/src/expr.ts:397-459`: endre returtypen til `boolean | null`, og la `and`, `or` og `not` regne med ukjent som i skissen under.
2. `eq` og `neq`: behold betydningen av sammenligning mot literalen `null` (`allow.authenticated()` er `neq(actor.id, null)`) ved å bruke `isNullLit` (linje 51-53), slik `tryFoldNullCmp` gjør i SQL-stien. Returner ellers `null` når en operand er `null` eller `undefined`. Bytt `return false` med `return null` i `lt`/`lte`/`gt`/`gte` (linje 418, 424, 430 og 436), og legg samme sjekk inn i `in` (venstre operand), `contains` og `starts_with`. `undefined` behandles da som NULL overalt; i dag gir `allow.authenticated()` `true` når `actor.id` er `undefined`.
3. `evaluatePolicyInMemory` (linje 461-467): krev at minst ett `permit` er `true`, og at hvert `forbid` er `false`.
4. Ikke nøy deg med å la `eq`, `neq` og `in` returnere `false` ved NULL uten å innføre ukjent. Den varianten lukker omgåelsen, men `forbid.where(e.neq(kolonne, x))` over en NULL-kolonne går da fra å nekte til å tillate i kommandostien, og 4 av de 11 NULL-tilfellene avviker fortsatt fra SQL.
5. Ikke legg en null-vakt inn i `ruleToExpr` for `allow.owner()` (`packages/srv-spec/src/policy.ts:79-85`). Det ville endre `dist/srv.json` for alle spesifikasjoner med eierregler og gi utslag i `srv diff` på hver av dem; endringen i evaluatoren er nok.
6. `gen/router.ts` importerer `evaluatePolicyInMemory` fra `@srv/sql`, så `pnpm -r build` er nok; eksemplene trenger ikke regenereres. `srv test-auth` bruker samme evaluator (`packages/srv-cli/src/test-auth.ts:351-357` og `:444-448`), så kjør den for alle sju eksemplene. Endrer en snapshot seg, krever AGENTS.md at et menneske ser gjennom matrise-diffen før den oppdateres.

```ts
const isNil = (v: unknown): boolean => v === null || v === undefined;

// i evalExpr, som nå returnerer boolean | null (null = ukjent):
case "and": {
  const vals = node.args.map((a) => evalExpr(a, ctx));
  return vals.includes(false) ? false : vals.includes(null) ? null : true;
}
case "or": {
  const vals = node.args.map((a) => evalExpr(a, ctx));
  return vals.includes(true) ? true : vals.includes(null) ? null : false;
}
case "not": {
  const v = evalExpr(node.arg, ctx);
  return v === null ? null : !v;
}
case "eq":
case "neq": {
  const neg = node.op === "neq";
  if (isNullLit(node.left) || isNullLit(node.right)) {
    return isNil(evalOperand(isNullLit(node.left) ? node.right : node.left, ctx)) !== neg;
  }
  const lv = evalOperand(node.left, ctx);
  const rv = evalOperand(node.right, ctx);
  if (isNil(lv) || isNil(rv)) return null;
  return (lv === rv) !== neg;
}

// i evaluatePolicyInMemory, etter sjekken av tom permit:
if (!policy.permit.some((p) => evalExpr(p, ctx) === true)) return false;
return policy.forbid.every((f) => evalExpr(f, ctx) === false);
```

Endringen strammer bare inn: med `actor.id` lik en streng eller `null` gikk ingen av 16 704 prøvde evalueringer fra nekt til tillat. Unntaket er en aktør der `actor.id` er `undefined`: `eq(actor.id, null)` blir da sann, som for `null`. En kommando med `forbid.owner(<nullbar kolonne>)`, `neq` eller `not` over en NULL-verdi nekter etterpå, slik viewene allerede gjør; [POL-3](#pol-3) tar stilling til om den regelen skal bestå.

**Regresjonstest.** `packages/srv-sql/test/sql.test.ts`: en differensialtest som evaluerer samme `PolicyBlock` med `evaluatePolicyInMemory` og med `compilePolicy` mot en SQLite-tabell i minnet (alias `"_tgt"`, slik routeren gjør), over rader med og uten NULL, `actor.id` lik `null` og en streng, og `input.token` utelatt og satt. Policyene skal minst dekke `allow.owner("assignee_id")`, `eq(target.share_token, input.token)`, `neq`, `in`, `not(eq(...))`, `forbid.owner("assignee_id")` og `forbid.where(e.neq(...))`. Testen skal kreve at minnet aldri tillater det SQL nekter, og likt svar for `eq`, `neq`, `in` og ordningsoperatorene mot kolonner. Den skal også kreve `false` for `allow.authenticated()` når `actor.id` er `undefined`. Filen har i dag bare én påstand om NULL i minne-evaluatoren (linje 519-525, for `lt`).

**Utprøvd.** Ja, i en kopi av repoet: `evalExpr` og `evaluatePolicyInMemory` endret som i punkt 1–3 (37 linjer inn, 18 ut); anonym kaller, tjenesteaktør uten id og utelatt token gir alle 403, differensialtesten avviker i 0 av 11 tilfeller mot 7 før, og i en uttømmende sammenligning over 16 704 evalueringer faller tilfellene der minnet tillater det SQL nekter, fra 3 288 til 0 (711 avviker motsatt vei, se [POL-3](#pol-3) punkt 3); 88 av 88 tester grønne, og alle sju `srv test-auth`-snapshotene er uendret.

<a name="pol-2"></a>

### POL-2: Eksplisitt `entity("User")` forkaster `user_entity` og standardvernet av `email` uten varsel

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-1`; se også `format-1`, `guardrails-5`
- **Sted:** `packages/srv-spec/src/desugar.ts:178-252`, `packages/srv-spec/src/builders.ts:128-134`, `docs/SRV-1-SPEC.md:53-54`, `README.md:50`

**Hva er galt.** `desugarService` leser `def.user_entity` bare når `entities` ikke inneholder en entitet som heter `User`. Deklarerer utvikleren `entity("User", ...)`, blir alle felt og policyer under `user_entity` forkastet uten feil eller advarsel, og standardpolicyen for `email` (kun en selv eller admin) blir ikke lagt på. `user_entity` tar bare `fields` og `visibility`, så en eksplisitt `User` er eneste måte å gi `User` en `rel.hasMany`, en indeks eller en invariant. Den som gjør det, eksponerer `email` for alle som kan lese raden, også når det står en `email`-policy under `user_entity`.

**Når det slår til.** Bare når `entities` inneholder en entitet med navnet `User`. Ingen av de sju eksempelappene gjør det, og med den innebygde `User` holder vernet. En utvikler som deklarerer `User` eksplisitt og selv skriver `visibility.fields.email`, beholder vernet; feilen er at `user_entity` forsvinner stille, og at standarden ikke gjelder.

**Bevis.** Verifiseringen bygde to spesifikasjoner gjennom `srv build`, `srv check`, `srv gen`, `tsc` og testharnessen. Med innebygd `User` og `user_entity` (feltet `phone`, feltpolicyer for `phone` og `email`) har `User` feltene `id, created_at, updated_at, version, email, name, role, phone` og feltpolicyer for `email` og `phone`, og et vanlig medlem ser en annen bruker uten `email`. Med eksplisitt `entity("User", { email, name, role, relations: { posts: rel.hasMany("Post", "author_id") } })` og samme `user_entity` avsluttet `srv build` med 0, `srv check` meldte 0 feil og 0 advarsler, og `tsc` avsluttet med 0. `User` manglet da `phone` og hadde ingen feltpolicyer, og medlemmet så `email` for begge brukerne. `srv diff --fail-on-security-review` fra den første til den andre avsluttet med 0 og merket endringen `POLICY_TIGHTENED entity.User.visibility.fields.email`.

Minimal reproduksjon (kjør `pnpm -r build`, lagre som `repro.mjs` i rotmappen og kjør `node repro.mjs`):

```js
import { allow, defineService, desugarService, entity, f } from "./packages/srv-spec/dist/index.js";
import { validateSpec } from "./packages/srv-format/dist/index.js";

const User = entity("User", {
  fields: { email: f.email().unique(), name: f.string(), role: f.string().default("member") },
  visibility: { row: allow.authenticated() },
});
const spec = desugarService(defineService({
  service: { id: "demo.user", name: "demo", version: "1.0.0" },
  clients: { web: { label: "Web", auth: "session", actor_kind: "user", default_exposed: true } },
  auth: { roles: ["admin", "member"], default_role: "member" },
  user_entity: { fields: { phone: f.string().optional() }, visibility: { fields: { email: allow.self() } } },
  entities: [User], views: [], commands: [],
}));
const r = validateSpec(spec);
console.log(r.valid, r.warnings.length, Object.keys(spec.entities.User.fields).join(","), spec.entities.User.visibility.fields);
// true 0 id,created_at,updated_at,version,email,name,role undefined
```

**Forslag til endring.**
1. I `desugarService` (`packages/srv-spec/src/desugar.ts:178`): kast en feil når `hasExplicitUser` er sann og `def.user_entity` er satt.
2. I entitetsløkken (etter linje 354): gi en eksplisitt `User` med feltet `email` og uten egen feltpolicy samme standard som den innebygde får i linje 230-233. En utvikler som vil vise `email` til alle innloggede, skriver da `visibility.fields.email: allow.authenticated()` eksplisitt.
3. Fjern behovet for en eksplisitt `User`: utvid `user_entity` i `ServiceDefinition` (`packages/srv-spec/src/builders.ts:128-134`) med `relations`, `indexes` og `invariants` av samme type som i `EntityInput` (linje 34-36), og les dem i grenen for innebygd `User` (linje 190-251) slik løkken for vanlige entiteter gjør i linje 333-347 og 366-368. Dette er et tillegg i DSL-en; `srv.json` har allerede plass til relasjoner, indekser og invarianter på `User`.
4. Rett `docs/SRV-1-SPEC.md:53-54` og `README.md:50`: en eksplisitt `User` erstatter den innebygde helt, og `user_entity` kan da ikke brukes.

```diff
--- a/packages/srv-spec/src/builders.ts
+++ b/packages/srv-spec/src/builders.ts
@@ -128,4 +128,7 @@ export interface ServiceDefinition {
   user_entity?: {
     fields?: Record<string, FieldBuilder>;
+    relations?: Record<string, HasManyRelationInput>;
+    indexes?: Array<{ fields: string[]; unique?: boolean }>;
+    invariants?: Record<string, ExprIR>;
     visibility?: {
       row?: PolicyInput;
--- a/packages/srv-spec/src/desugar.ts
+++ b/packages/srv-spec/src/desugar.ts
@@ -177,4 +177,9 @@ export function desugarService(def: ServiceDefinition | SrvSpec): SrvSpec {
   // Check if User is explicitly defined; otherwise synthesize built-in User entity
   const hasExplicitUser = def.entities.some((e) => e.name === "User");
+  if (hasExplicitUser && def.user_entity) {
+    throw new Error(
+      'user_entity is ignored when entities contains an explicit entity("User"). Move its fields and visibility into entity("User", ...).',
+    );
+  }
   if (!hasExplicitUser) {
     const userFields: Record<string, FieldDef> = {
@@ -227,4 +232,15 @@ export function desugarService(def: ServiceDefinition | SrvSpec): SrvSpec {
     }
 
+    for (const [rname, rinput] of Object.entries(def.user_entity?.relations ?? {})) {
+      userRelations[rname] = {
+        kind: "has_many",
+        target: entityName(rinput.target),
+        foreign_key: rinput.foreignKey,
+      };
+    }
+    for (const idx of def.user_entity?.indexes ?? []) {
+      userIndexes.push({ fields: [...idx.fields], ...(idx.unique ? { unique: true } : {}) });
+    }
+
     const userFieldVis: Record<string, ReturnType<typeof desugarPolicy>> = {
       email: desugarPolicy(
@@ -249,4 +265,7 @@ export function desugarService(def: ServiceDefinition | SrvSpec): SrvSpec {
     if (Object.keys(userRelations).length > 0) builtInUser.relations = sortKeys(userRelations);
     if (userIndexes.length > 0) builtInUser.indexes = userIndexes;
+    if (def.user_entity?.invariants && Object.keys(def.user_entity.invariants).length > 0) {
+      builtInUser.invariants = sortKeys(def.user_entity.invariants);
+    }
     entities.User = builtInUser;
   }
@@ -353,4 +372,7 @@ export function desugarService(def: ServiceDefinition | SrvSpec): SrvSpec {
       }
     }
+    if (ent.name === "User" && fields.email && !visFields.email) {
+      visFields.email = desugarPolicy(allow.any(allow.self(), allow.role("admin")), "entity");
+    }
 
     const entityDef: EntityDef = {
```

Punkt 2 strammer inn det `srv build` gir for en spesifikasjon som i dag har en eksplisitt `User` uten `email`-policy. `srv diff --fail-on-security-review` merker likevel den endringen `POLICY_WIDENED entity.User.visibility.fields.email` og avslutter med 1; det er samme feilmerking som i `format-1` og `guardrails-5`, og må godkjennes manuelt til den er rettet.

**Regresjonstest.** `packages/srv-spec/test/spec.test.ts`: (a) eksplisitt `User` sammen med `user_entity` skal kaste; (b) eksplisitt `User` med `email` og uten feltpolicy skal gi `entities.User.visibility.fields.email` lik standardpolicyen; (c) `user_entity.relations` med `rel.hasMany("Post", "author_id")` skal gi `entities.User.relations.posts` med `kind: "has_many"` og beholde `email`-policyen.

**Utprøvd.** Ja, i en kopi av repoet: diffen over lagt inn (25 nye linjer); eksplisitt `User` sammen med `user_entity` stopper `srv build` med feilmeldingen, eksplisitt `User` alene får standardpolicyen og medlemmet ser den andre brukeren uten `email`, og `user_entity.relations` gir en fungerende `has_many` på den innebygde `User` med `email`-policyen i behold; 88 av 88 tester grønne, og `srv build` gir uendret `dist/srv.json` for alle sju eksemplene.

<a name="pol-3"></a>

### POL-3: `forbid`, `neq` og `not` over en NULL-kolonne skjuler rader og felt for alle i SQL-stien

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `sql-3`, `spec-2`
- **Sted:** `packages/srv-sql/src/expr.ts:326-344` (`compilePolicy`), `:186-187` (`not`) og `:129-168` (`tryFoldRuntimeCmp`), `docs/SRV-1-SPEC.md:100-105`

**Hva er galt.** `compilePolicy` gir `(permit AND NOT forbid)` med SQLs treverdilogikk. Når et `forbid`-uttrykk leser en kolonne som er NULL, blir uttrykket ukjent, `NOT` av ukjent er ukjent, og raden filtreres bort selv om forbudet ikke traff. Det samme skjer for `neq` og `not(...)` i `permit`, og for feltpolicyer, der feltet da utelates. Minne-evaluatoren svarer motsatt for samme `PolicyBlock`, så et view skjuler rader som kommandostien tillater. Dokumentasjonen lover `allowed <=> (OR permit) AND NOT (OR forbid)` og omtaler NULL bare for `lt`/`lte`/`gt`/`gte`. `spec-2` ble meldt som høy og nedjustert til middels fordi virkningen er at rader og felt skjules, ikke at noe lekker, og fordi en eksplisitt null-vakt omgår problemet.

**Når det slår til.** Bare i SQL-stien (radpolicy og feltpolicy på entiteter, `view.row_scope` og `command.access` med `exists`), og bare når et `forbid`-uttrykk, en `neq` eller en `not(...)` leser en nullbar kolonne som er NULL. Typisk form er `forbid.owner("reviewer_id")` på en valgfri fremmednøkkel. Eksempelet «Separation of Duties» i `docs/AUTHORING-GUIDE.md:82-85` er ikke berørt, fordi det er en `command.access` uten `exists` på en kolonne som ikke er nullbar. En statisk gjennomgang fant 0 berørte policyer i de sju eksempelappene.

**Bevis.** `Doc` med radpolicy `{ permit: allow.authenticated(), forbid: forbid.owner("reviewer_id") }` og en feltpolicy med `forbid.where(e.eq("row.archived", true))` på feltet `secret`; `srv check` ga 0 feil og 0 advarsler. Bruker u1 fikk bare dokumentet der `reviewer_id` er u2, og `secret` var utelatt fordi `archived` var NULL. Bruker u2 fikk bare dokumentet der `reviewer_id` er u1. Dokumentet med `reviewer_id` lik NULL ble ikke returnert til noen. Med samme blokk som `command.access` fikk både u1 og u2 200 mot det dokumentet. To view med `allow.where(e.not(e.eq("row.tag", "secret")))` og `allow.where(e.neq("row.tag", "secret"))` returnerte bare raden med tag `public`; raden uten tag falt bort. Kompilert SQL for kommandovarianten: `((1 = 1) AND NOT ("_tgt"."assignee_id" = ?))`. I differensialtesten avvek 7 av 11 NULL-tilfeller. Med null-vakten `forbid.where(e.and(e.not(e.isNull(col)), e.eq(col, "actor.id")))` ble NULL-raden returnert.

**Forslag til endring.** Etter [POL-1](#pol-1) svarer de to evaluatorene likt: begge nekter når et `forbid`, en `neq` eller en `not` blir ukjent, så kommandoene nekter der viewene skjuler. Det som gjenstår, er at regelen er udokumentert og kommer uten diagnostikk.
1. Dokumenter regelen under «Cedar Default-Deny Evaluation» i `docs/SRV-1-SPEC.md:100-107`, og erstatt setningen om `lt`/`lte`/`gt`/`gte` i linje 95: en sammenligning der en operand er NULL, er ukjent, og en rad slipper gjennom bare når `permit` er sann og hvert `forbid` er usant. Vis null-vakten over for den som vil at NULL ikke skal nekte.
2. Advarsel i `validatePolicy` (`packages/srv-format/src/validate.ts:1169-1195`): gi `NULLABLE_FIELD_IN_NEGATION` når et `forbid`-uttrykk, en `neq` eller argumentet til en `not` leser et felt med `nullable: true`, og samme uttrykk ikke har en `is_null` på feltet. Slå opp feltet gjennom `scope.baseEntity`, `scope.target.entity` og `scope.aliases`, slik `inferExprType` gjør i linje 886-911. Teksten skal si at raden skjules for alle når kolonnen er NULL, og vise null-vakten.
3. `tryFoldRuntimeCmp` (linje 129-168): ikke fold når kjøretidsverdien er `null` eller `undefined`, slik at den generelle grenen skriver `NULL = ?` og resultatet blir ukjent som for kolonner (diffen under). I dag foldes `neq(param.x, "a")` til sann når parameteren mangler, og `eq(actor.id, "x")` i et `forbid` til usann for en anonym aktør. Endringen strammer inn: en `row_scope` med `neq(param.x, "a")` gir ingen rader når parameteren er utelatt. Ingen policy i de sju eksempelappene sammenligner `param.*`, `input.*` eller `actor.id` med en annen literal enn `null`.

```diff
--- a/packages/srv-sql/src/expr.ts
+++ b/packages/srv-sql/src/expr.ts
@@ -147,3 +147,3 @@ function tryFoldRuntimeCmp(
     const rt = getRuntimeValue(root, rest, ctx);
-    if (!rt.found) return null;
+    if (!rt.found || rt.value === null || rt.value === undefined) return null;
     if (op === "eq") return rt.value === litVal ? "(1 = 1)" : "(1 = 0)";
@@ -154,3 +154,3 @@ function tryFoldRuntimeCmp(
     const rt = getRuntimeValue(root, rest, ctx);
-    if (!rt.found) return null;
+    if (!rt.found || rt.value === null || rt.value === undefined) return null;
     if ("lit" in right && Array.isArray(right.lit)) {
```

Alternativ som endrer semantikken: la et ukjent `forbid` og en ukjent `not` regnes som ikke oppfylt, slik at `forbid.owner(<nullbar kolonne>)` virker uten null-vakt. I `compilePolicy` (linje 343) returneres `(${permitSql} AND (${forbidSql}) IS NOT TRUE)`, og i grenen `not` (linje 187) `((${compileExpr(node.arg, ctx)}) IS NOT TRUE)`. Minne-evaluatoren fra [POL-1](#pol-1) følger med to linjer: `not` returnerer `evalExpr(node.arg, ctx) !== true`, og `evaluatePolicyInMemory` returnerer `!policy.forbid.some((f) => evalExpr(f, ctx) === true)`. Invarianter kompileres av `compileInvariantCheck` i `packages/srv-sql/src/ddl.ts:46` og berøres ikke. Alternativet har to kostnader. `forbid.where(e.neq(kolonne, x))` over en NULL-kolonne går fra å nekte til å tillate i begge evaluatorer, og `not(eq(...))` og `neq(...)` svarer ulikt for NULL. Dessuten sier `docs/SRV-1-SPEC.md:179` at endret policy-evaluering krever `srv/2`. Det kan forsvares som feilretting mot formelen i linje 104, men det er eierens avgjørelse. Hvis alternativet velges, bør advarselen i punkt 2 i stedet gjelde `forbid` med `neq` over nullbare felt.

Punkt 3 og alternativet kan endre radtall i `srv test-auth`-matrisen for spesifikasjoner med slike policyer. De sju eksemplene har ingen, men kjør `srv test-auth` på alle. Endrer en snapshot seg, krever AGENTS.md at et menneske ser gjennom matrise-diffen før den oppdateres.

**Regresjonstest.** `packages/srv-format/test/format.test.ts`: `forbid.owner("reviewer_id")` på et felt med `nullable: true` skal gi `NULLABLE_FIELD_IN_NEGATION`, samme regel med null-vakt og `forbid.owner()` på `created_by_id` skal ikke. `packages/srv-sql/test/sql.test.ts`: differensialtesten fra [POL-1](#pol-1), utvidet med `neq(input.token, "a")` og `forbid` med `eq(actor.id, "x")` for utelatt token og anonym aktør, med krav om likt svar fra de to evaluatorene. Hvis alternativet velges: raden med `reviewer_id` lik NULL skal være synlig for begge brukerne, og raden uten tag skal være synlig med `not(eq(...))` og usynlig med `neq(...)`.

**Utprøvd.** Ja, i en kopi av repoet, oppå [POL-1](#pol-1): punkt 3 lagt inn; forskjellene mellom evaluatorene faller fra 711 til 64 av 16 704 evalueringer (alle 64 er `contains` og `starts_with` med NULL som søkestreng, som SQL-stien leser som tom streng), 88 av 88 tester grønne. Alternativet med `IS NOT TRUE` er også prøvd: dokumentet uten `reviewer_id` blir synlig for begge brukerne, `secret` vises der `archived` er NULL, 88 av 88 tester grønne og alle sju snapshotene uendret. SQL-formene (`NULL = $1` og `IS NOT TRUE`) er kontrollert med håndskrevne spørringer mot PostgreSQL 16; selve adapteren er ikke kjørt mot PostgreSQL.

<a name="pol-4"></a>

### POL-4: Boolske posisjoner i ExprIR typesjekkes ikke, og de to evaluatorene svarer ulikt

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-11`; se også `format-5`
- **Sted:** `packages/srv-format/src/validate.ts:961-1021`, `packages/srv-format/src/validate.ts:1169-1195`, `packages/srv-format/srv-1.schema.json:163-173`, `packages/srv-sql/src/expr.ts:171-178` og `:398-399`

**Hva er galt.** `validateExpr` sjekker bare nodeform og variabelskop. En oppføring i `permit` eller `forbid`, et argument til `and`/`or` eller operanden til `not` kan derfor være en vilkårlig literal eller kolonne, og både `validateSpec` og JSON-skjemaet godtar det. De to evaluatorene tolker slike noder ulikt: minne-evaluatoren bruker `Boolean(...)`, så `e.lit("false")` er sann, mens SQLite leser teksten som tallet 0. På `command.access` og `view.access` betyr en feiltypet `permit` dermed at alle slipper gjennom. `e.lit` og `e.var` returnerer `ExprIR`, så `tsc` stopper det ikke.

**Når det slår til.** Når en literal som ikke er boolsk, eller en kolonne, brukes som hel predikat eller som operand til `and`, `or` eller `not`. Det kan skrives både med den typede DSL-en og i håndskrevet `srv.json`. `e.not(e.var("row.deleted_at"))` er en nærliggende skrivemåte for en som tenker JavaScript. Kjørt på SQLite; PostgreSQL er ikke kjørt.

**Bevis.** Hvert tilfelle gikk gjennom `srv build` (0), `srv check` (0 feil, 0 advarsler) og `tsc` (0), og samme blokk ble brukt som radpolicy (SQL-stien) og som `command.access` (minne-evaluatoren) over to rader, t1 og t2:
- `allow.where(e.lit("no"))`: ingen rader i SQL, begge tillatt i minnet.
- `allow.where(e.lit("false"))`: ingen rader i SQL, begge tillatt i minnet.
- `allow.where(e.var("row.title"))`: bare t2 i SQL (tittelen «7 dwarfs» leses som tallet 7), begge i minnet.
- `allow.where(e.not(e.var("row.deleted_at")))`: ingen rader i SQL, t1 i minnet.
- `allow.where(e.and(e.lit(1), e.lit("x")))`: ingen rader i SQL, begge i minnet.

`eq` mellom en strengkolonne og en array-literal ble også godtatt og traff aldri i noen av evaluatorene. To delpåstander i funnet ble ikke kjørt på nytt ved verifiseringen: at en invariant med `contains` og en kolonne på høyre side får `srv gen` til å kaste (kastet står i `packages/srv-sql/src/ddl.ts:102`), og kjøringen mot JSON-skjemaet (skjemaets `ExprIR` lister `ExprLit` og `ExprVar` som gyldige alternativer).

**Forslag til endring.** Formatnøytralt først:
1. `packages/srv-format/src/validate.ts`: legg til en hjelper `checkPredicate(expr, scope, path)` ved siden av `validateExpr` (linje 961). Den bruker `inferExprType` (linje 864) og gir advarselen `NON_BOOLEAN_PREDICATE` når noden er en literal som ikke er `true` eller `false`, eller en variabel med kjent type som ikke er `bool`. Kall den for hver oppføring i `permit` og `forbid` i `validatePolicy` (linje 1184-1186 og 1191-1193), for argumentene til `and`/`or` (linje 1010-1012), for operanden til `not` (linje 1020, ikke for `is_null`), for `exists.where` (linje 1158-1162) og for invarianter (linje 1338).
2. Samme fil, grenen for `eq`/`neq` og ordningsoperatorene (linje 1063-1100): gi advarselen `ARRAY_OPERAND_IN_COMPARISON` når `inferExprType` gir `array: true` for en operand. Det fanger også `forbid.role(["viewer"])` fra [POL-8](#pol-8) i håndskrevet `srv.json`.
3. `packages/srv-sql/src/expr.ts`: gjør begge evaluatorene strenge for de samme nodene. I `evalExpr` (linje 398-399): `if ("lit" in node) return node.lit === true;`, og for en variabel `const v = evalOperand(node, ctx); return v === true || v === 1;`. I `compileExpr` (linje 171-175): returner `(1 = 0)` for enhver literal som ikke er `true`, og for en bar variabel som er en kjøretidsverdi (`actor.*`, `param.*`, `input.*`) `(1 = 1)` bare når verdien er `true`. `compileOperand` håndterer literaler i operandposisjon selv, så disse grenene nås bare i predikatposisjon. En feiltypet literal nekter da i begge stier i stedet for å åpne i den ene; en bar kolonne som ikke er `bool`, nekter i minnet og fanges ellers av advarselen i punkt 1.
4. Invarianter (linje 1329-1350): gi advarselen `INVARIANT_NEEDS_STRING_LITERAL` når `contains` eller `starts_with` har noe annet enn en strengliteral til høyre, slik at feilen kommer fra `srv check` og ikke som et kast i `srv gen`.

Den rene løsningen er å gjøre punkt 1, 2 og 4 til feil og stramme `ExprIR` i `srv-1.schema.json` tilsvarende. Det endrer hva som er gyldig `srv.json`, og formatet er erklært frosset, så det bør tas som en egen beslutning. Advarslene over er tillatt innenfor `srv/1` («additional CLI diagnostics», `docs/SRV-1-SPEC.md:178`).

**Regresjonstest.** `packages/srv-format/test/format.test.ts`: de fem policyene over skal gi `NON_BOOLEAN_PREDICATE`, `eq(actor.role, ["viewer"])` skal gi `ARRAY_OPERAND_IN_COMPARISON`, og `e.eq("row.is_private", false)` og en bar `{ var: "row.is_private" }` på et `bool`-felt skal ikke gi advarsel. `packages/srv-sql/test/sql.test.ts`: `{ permit: [{ lit: "no" }] }`, `{ lit: "false" }` og `and(lit 1, lit "x")` skal gi `false` fra `evaluatePolicyInMemory` og ingen rader gjennom `compilePolicy`.

<a name="pol-5"></a>

### POL-5: Target lastes uten radpolicy: taskhub-medlemmer kan opprette oppgaver i private prosjekter

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-10`; se også `blackbox-6`, `examples-11`, `blackbox-15`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:726-751`, `examples/taskhub/spec/service.spec.ts:24-26` og `:126-148`

**Hva er galt.** Steg 7 i kommando-pipelinen laster target med en ren `SELECT * ... WHERE <felt> = ?`, uten entitetens radpolicy. En kommando som bare er beskyttet av en rollepolicy, godtar derfor enhver eksisterende target-id, også for rader kalleren ikke kan se i noe view. Dokumentasjonen lover ikke at radpolicyen gjelder target (`docs/SRV-1-SPEC.md:156`), så rammeverket oppfører seg som beskrevet, men fellen er umerket, og referanseappen går selv i den. `createTask` i taskhub har `access: allow.role("member", "admin")` og target `Project`, så ethvert medlem kan opprette oppgaver i en annen brukers private prosjekt. Svaret 200 mot 404 `ProjectNotFound` røper dessuten om en prosjekt-id finnes.

**Når det slår til.** For enhver kommando med target der `command.access` ikke selv begrenser `target.*`, mens target-entiteten har en radpolicy som avhenger av raden. Kalleren må kjenne target-id-en. Den verifiserte, utnyttbare forekomsten er `createTask` i taskhub. Regelen i punkt 1 under, kjørt som skript over de sju innsjekkede `dist/srv.json`, finner sju kommandoer med samme form i fire andre eksempelapper (campus-lms 2, clinic-care 1, marketplace-hub 1, nexus-erp 3); de er ikke verifisert som utnyttbare, og noen er med hensikt bare rollestyrt.

**Bevis.** Mot taskhub slik den er sjekket inn, kompilert og kjørt gjennom den genererte testharnessen: et prosjekt har `is_private = 1` og eies av en annen bruker, og kalleren har rollen `member` og klienten `web`. `createTask` mot det private prosjektet ga 200 med ny `task_id` og `version: 1`. Mot en prosjekt-id som ikke finnes, ga den 404 `ProjectNotFound`. Eierens `projectTasks` for prosjektet viste deretter den innskutte oppgaven, og raden lå i databasen. `srv test-auth` fanger det ikke, fordi BOLA-sjekken der bare dekker eierbaserte policyer.

**Forslag til endring.**
1. Advarsel i `validateSpec` (`packages/srv-format/src/validate.ts`, rett etter `validatePolicy(cdef.access, ...)` i linje 1964-1976): når kommandoen har target, `cdef.access` verken inneholder en variabel som starter med `target.` eller `loaded.` eller en `exists`, og target-entitetens `visibility.row` inneholder en `row.*`-variabel eller en `exists`, gi `TARGET_ROW_POLICY_NOT_APPLIED`. Teksten skal si at target lastes uten radpolicy, og at `access` selv må begrense `target.*`. Lag en liten hjelper ved siden av `exprContainsExists` (linje 94-107) som går gjennom et uttrykk og tester variabelnavn. Advarselen slår også ut for de sju kommandoene i de andre eksemplene; de må vurderes én for én.
2. Rett taskhub i `examples/taskhub/spec/service.spec.ts:127`:

   ```ts
   access: {
     permit: allow.role("member", "admin"),
     // Same rule as Project.visibility.row: private projects only for their owner or an admin.
     forbid: forbid.all(
       forbid.where(e.eq("target.is_private", true)),
       forbid.where(e.neq("target.created_by_id", "actor.id")),
       forbid.where(e.neq("actor.role", "admin")),
     ),
   },
   ```

   Forbudet treffer når prosjektet er privat og kalleren verken er eier eller admin, altså samme regel som `Project.visibility.row` (linje 25). Bygg og regenerer taskhub med `srv build` og `srv gen`. `srv diff` melder bare `POLICY_TIGHTENED command.createTask.access`, og `srv test-auth` går gjennom med uendret snapshot. Den nærliggende skrivemåten `allow.all(allow.role("member", "admin"), allow.any(allow.where(e.eq("target.is_private", false)), allow.owner(), allow.role("admin")))` gir samme tilgang, men bør unngås: `srv test-auth` feiler da med 3 `bola-cross-owner` av 31 sjekker (`admin:member`, `mobile:member` og `web:member`), fordi `policyHasOwnerCheck` (`packages/srv-cli/src/test-auth.ts:359-394`) regner enhver `permit` med `target.created_by_id == actor.id` som eierstyrt selv om testprosjektet er åpent, og `srv diff --fail-on-security-review` merker endringen `POLICY_WIDENED` og avslutter med 1.
3. Dokumenter i `docs/SRV-1-SPEC.md:156` (steg 7) og i `docs/AUTHORING-GUIDE.md` (del 6, «Commands, Events & Ports») at `entity.visibility.row` ikke gjelder target, og vis mønsteret over.
4. Valgfritt: en tilsvarende advarsel for kommandoer uten target som tar en forelder-id i `input`. Regel: `access` har verken `target.*`, `loaded.*` eller `exists`, og et `uuid`-felt i `input` har samme navn som en fremmednøkkel på en entitet i `writes`, der forelderentiteten (ikke `User`) har en radpolicy med `row.*` eller `exists`. Prøvd som skript over de sju innsjekkede `dist/srv.json` slår regelen ut for 35 kommandoer (nexus-erp 13, clinic-care 6, marketplace-hub 6, campus-lms 4, ledger-vault 4, fleet-dispatch 1, taskhub 1). Med rettelsene som er foreslått for eksempelappene, gjenstår 17, som er rollestyrt med hensikt eller må vurderes én for én, så regelen egner seg bare som advarsel.

Å legge radpolicyen på selve target-lastingen i `packages/srv-codegen/src/emit-router.ts:735-738` ville lukke fellen for alle kommandoer, men endrer pipelinen som `docs/SRV-1-SPEC.md:175` erklærer frosset, og hører derfor til en eventuell `srv/2`.

**Regresjonstest.** `examples/taskhub/test/taskhub.e2e.test.ts`: sett inn et privat prosjekt eid av bruker A (testen setter allerede inn prosjekter direkte, linje 416-419), kall `createTask` som medlem B og forvent 403, kall som A og forvent 200. `packages/srv-format/test/format.test.ts`: en rollebasert kommando med target på en entitet med `row.*` i radpolicyen skal gi `TARGET_ROW_POLICY_NOT_APPLIED`, og samme kommando med `allow.owner()` skal ikke.

**Utprøvd.** Ja, i en kopi av repoet: `forbid`-formen i punkt 2 lagt inn i taskhub-spesifikasjonen, deretter `srv build` og `srv gen`; medlem mot en annens private prosjekt gir 403, eier og admin 200, og medlem mot et åpent prosjekt 200; `srv check` 0 advarsler, `srv test-auth` 28 sjekker uten feil og uendret snapshot, 88 av 88 tester grønne. `allow.all`-varianten ga de 3 feilene som er nevnt. Advarselen i punkt 1 er prøvd som skript, ikke lagt inn i `validateSpec`.

<a name="pol-6"></a>

### POL-6: `view.row_scope` kan sammenligne beskyttede kolonner med parametre uten advarsel

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-9`
- **Sted:** `packages/srv-sql/src/guarded-cte.ts:150-162` og `:294-305`, `packages/srv-format/src/validate.ts:1619-1632`, `docs/SRV-1-SPEC.md:132`

**Hva er galt.** Vernet mot sidekanaler gjelder `view.where`, `extra_where` og cursor-predikater, som kjøres mot `"_guarded"`. `view.row_scope` kompileres derimot mot basistabellen `"_t"` inne i CTE-en og kan referere til `param.*`. Et view der `row_scope` sammenligner en kolonne med feltpolicy med en klientparameter, eller bruker `exists` mot en entitet kalleren ikke kan lese, blir et orakel for den eksakte verdien. `validateSpec` gir verken feil eller advarsel.

**Når det slår til.** Bare når utvikleren skriver en `row_scope` som sammenligner `param.*` med en beskyttet kolonne, eller med en kolonne nådd gjennom `exists`. Parameterfiltre i `view.where` er ikke berørt. Ingen av de sju eksempelappene bruker `param.*` i `row_scope`. Mønsteret er likevel nærliggende, fordi `view.where` bare støtter filtre på enkeltfelt kombinert med AND, så et søk over flere kolonner må skrives som `row_scope`.

**Bevis.** `Account.ssn` har feltpolicy eier-eller-admin, og `Tx` har radpolicyen `allow.role("admin")`. To view ble lagt til: ett med `row_scope: allow.where(e.startsWith("row.ssn", "param.q"))` og ett med `row_scope: allow.where(e.exists("txs", "t", e.gte(e.col("t", "amount"), "param.min")))`. `srv build` avsluttet med 0, `srv check` ga 0 feil og 0 advarsler, og `srv test-auth` avsluttet med 0. En vanlig bruker fikk raden uten nøkkelen `ssn`, men gjenvant verdien «111-22-3333» tegn for tegn gjennom det første viewet. Samme forsøk gjennom `view.where` ga ingenting. Brukeren fant også beløpet 4711 på en `Tx`-rad som bare admin kan lese, ved binærsøk gjennom det andre viewet.

**Forslag til endring.**
1. Advarsel i `validateSpec` (`packages/srv-format/src/validate.ts:1619-1632`, etter `validatePolicy` for `row_scope`): gå gjennom `vdef.row_scope.permit` og `.forbid`. Gi `ROW_SCOPE_PARAM_ON_PROTECTED_FIELD` når en sammenligning har `param.*` på den ene siden og `row.<felt>` på den andre, der `<felt>` har en oppføring i `fromEntity.visibility.fields`. Gi `ROW_SCOPE_PARAM_IN_EXISTS` når et `exists`-uttrykk inneholder en `param.*`-variabel. Teksten skal si at `row_scope` evalueres på basistabellen før feltpolicyene, og at parameterfiltre hører hjemme i `view.where`.
2. Valgfri herding i kompilatoren for det første tilfellet: gi `ExprCompileContext` (`packages/srv-sql/src/expr.ts:17-29`) et valgfritt felt `columnGuard?: (field: string) => string | null`, bruk det i `compileOperand` for `row.*` (linje 83-86), og la `buildRowScopeSql` i `packages/srv-sql/src/guarded-cte.ts:294-305` sende inn en funksjon som returnerer `CASE WHEN <feltpolicy> THEN "_t"."felt" ELSE NULL END` for felt med feltpolicy. Parameteren sammenlignes da med den maskerte verdien, slik `view.where` gjør. Feltpolicyen må kompileres med samme `collector` på det stedet kolonnen skrives ut; ellers kommer `?`-parametrene i feil rekkefølge på SQLite. `exists`-tilfellet løses ikke av dette; der er advarselen tiltaket.
3. Presiser i `docs/SRV-1-SPEC.md:132` at sidekanalvernet ikke gjelder `row_scope`.

**Regresjonstest.** `packages/srv-format/test/format.test.ts`: de to viewene over skal gi hver sin advarsel, og `row_scope: allow.owner("assignee_id")` (som i taskhub) skal ikke gi noen. Hvis punkt 2 gjøres: `packages/srv-sql/test/sql.test.ts`, ved siden av testen for sidekanal-orakelet (linje 241), med et view der `row_scope` bruker `starts_with` mot et beskyttet felt, og krav om 0 rader for en bruker som ikke får se feltet.

<a name="pol-7"></a>

### POL-7: Pagineringscursoren røper verdier i sorteringskolonner som viewet ikke projiserer

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-10`
- **Sted:** `packages/srv-sql/src/guarded-cte.ts:47-63` og `:691-698`, `packages/srv-format/src/validate.ts:1726-1744`, `docs/SRV-1-SPEC.md:133-134`

**Hva er galt.** `view.sort_by` kan liste kolonner som ikke står i `view.fields`, og `validateSpec` godtar det uten advarsel. `next_cursor` er base64url-kodet JSON uten signatur eller kryptering og inneholder sorteringsverdiene for siste rad. En klient som blar med `limit: 1`, får dermed den eksakte verdien av en kolonne viewet ikke projiserer, for alle rader unntatt den siste. Cursoren er heller ikke bundet til viewet eller sorteringen den ble utstedt for, og en forfalsket cursor godtas.

**Når det slår til.** Når `view.sort_by` inneholder en kolonne som ikke er i `view.fields` og ikke har feltpolicy, og kalleren har tilgang til viewet. Kolonner med feltpolicy lekker ikke; der står `null` i cursoren. Ingen deklarert policy omgås, siden en kolonne uten feltpolicy i prinsippet er lesbar, og det plasserer funnet i nedre del av middels. Prosjektet behandler likevel uprojiserte kolonner som noe viewet skjuler (`docs/SRV-1-SPEC.md:133`, og `adminTaskAudit` i taskhub). Ingen view i de sju eksempelappene sorterer på en uprojisert kolonne.

**Bevis.** Et view `leads` med `fields: ["id", "title"]` og `sort_by: ["internal_score", "id"]`; `srv check` ga 0 feil og 0 advarsler. Blaing med `limit: 1`, synkende, som vanlig medlem ga cursor-innholdet `{"s":[9731],"id":"a1"}` og deretter `{"s":[4410],"id":"a2"}`; siste rad ga `null`. Sortering på det feltpolicy-beskyttede `ssn` ga `{"s":[null],"id":"a1"}`. En cursor utstedt av et annet view, sortert på `title`, ble godtatt på `leads` sortert på `internal_score` (200, 0 rader). En forfalsket cursor `{s:[5000]}` med stigende sortering ga 200 og id-ene til radene med `internal_score` over 5 000.

**Forslag til endring.**
1. Advarsel i `validateSpec` (`packages/srv-format/src/validate.ts:1726-1744`): for hvert felt i `vdef.sort_by` som ikke er i `vdef.fields` og ikke har feltpolicy på `fromEntity`, gi `SORT_FIELD_NOT_PROJECTED` med beskjed om at verdien blir synlig i `next_cursor`. Utvikleren kan da projisere feltet, gi det en feltpolicy eller ta det ut av `sort_by`.
2. Bind cursoren til view og sortering i `packages/srv-sql/src/guarded-cte.ts`: utvid `CursorPayload` (linje 47-50) med de valgfrie feltene `v` (viewnavnet) og `o` (sorteringen som `felt:retning`, skjøtt sammen med komma), sett dem i `executeViewQuery` (linje 694-697), og kast `new Error("Invalid pagination cursor.")` i `compileViewQuery` rett etter `decodeCursor` (linje 308) når de ikke stemmer med `viewName` og `sortFields` (beregnet i linje 267-277). Meldingen inneholder «cursor», så den genererte view-koden gjør den til 422 (`packages/srv-codegen/src/emit-views.ts:281-285`); emitteren trenger ingen endring. Bindingen stopper gjenbruk på tvers av view og sortering, ikke forfalskning: den som lager cursoren selv, kan sette `v` og `o` riktig. Cursorer utstedt før endringen avvises med 422.
3. Skriv i `docs/SRV-1-SPEC.md:134` at cursoren ikke er ugjennomsiktig, og at den inneholder sorteringsverdiene.

En kryptert cursor (AES-256-GCM med `node:crypto`, ingen ny avhengighet) fjerner også muligheten for forfalskning, men krever en hemmelighet som må konfigureres og deles mellom prosesser. Med advarselen i punkt 1 er det ikke nødvendig for å lukke lekkasjen.

**Regresjonstest.** `packages/srv-format/test/format.test.ts`: et view med et `sort_by`-felt utenfor `fields` skal gi `SORT_FIELD_NOT_PROJECTED`, og et view der alle sorteringsfelt er projisert, skal ikke. `packages/srv-sql/test/sql.test.ts`, ved testen for keyset-paginering (linje 284): en cursor fra én sortering brukt med en annen skal kaste «Invalid pagination cursor.», og det samme skal en cursor fra et annet view.

**Utprøvd.** Ja, i en kopi av repoet: punkt 2 lagt inn (11 nye linjer i `guarded-cte.ts`); en cursor fra et annet view og en cursor uten `v` og `o` gir 422, og blaing i samme view virker som før; 88 av 88 tester grønne. Punkt 1 er ikke prøvd.

<a name="pol-8"></a>

### POL-8: Policy-byggerne godtar array og tomme argumentlister, og resultatet feiler åpent

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-10`, `spec-15`
- **Sted:** `packages/srv-spec/src/policy.ts:42-62` og `:86-123`

**Hva er galt.** Byggerne i `allow` og `forbid` sjekker ikke argumentene sine under kjøring. `forbid.role(["viewer"])`, med en array i stedet for separate argumenter, blir til `eq(actor.role, ["viewer"])`, som `validateSpec` godtar og som aldri er sant: forbudet er stille slått av. `allow.all()` uten regler blir til `{ lit: true }`, altså åpen tilgang, og kan ikke skilles fra `allow.public()` i `srv.json`. `allow.role()` og `forbid.role()` uten roller gir `in []`, som aldri treffer.

**Når det slår til.** Array-varianten rammer spesifikasjoner som ikke typesjekkes før bruk: en ren JavaScript-spesifikasjon, eller en TypeScript-spesifikasjon der `tsc` hoppes over (`srv build`, `srv check`, `srv gen` og `srv dev` typesjekker ikke). Med `tsc` i løkken, som AGENTS.md steg 6 krever, avvises kallet med TS2345. Varianten uten argumenter oppstår i praksis bare når en beregnet, tom regelliste spres inn (`allow.all(...rules)`). Anonym tilgang krever i tillegg at en `auth: "none"`-klient er listet på operasjonen; ellers blir resultatet at enhver innlogget slipper gjennom. `spec-15` alene er vurdert som lav.

**Bevis.** Samme kilde ble bygget som `.mjs` og som `.ts`: `srv build` avsluttet med 0 og `srv check` ga 0 feil og 0 advarsler i begge, og bare `tsc` meldte TS2345 på `.ts`-filen. `Doc.row.forbid` ble `[{"op":"eq","left":{"var":"actor.role"},"right":{"lit":["viewer"]}}]`. En bruker med rollen `viewer` fikk 200 og 1 rad fra viewet som skulle forby rollen, mens et view med `allow.role(["admin", "member"])` ga 0 rader for alle roller. For den tomme varianten ga `const rules = []; allow.all(...rules)` som radpolicy og `view.access`, med en `auth: "none"`-klient på viewet, `{"permit":[{"lit":true}],"forbid":[]}` og 0 advarsler, og en anonym kaller fikk 200 med raden. `allow.any()` uten regler nekter alle, og `forbid.all()` uten regler forbyr alle.

**Forslag til endring.**
1. I `packages/srv-spec/src/policy.ts:42-62`: la `allow.role`, `forbid.role`, `allow.actorKind` og `forbid.actorKind` kalle `requireStrings` (under) før de returnerer regelen, slik at de kaster når listen er tom eller et element ikke er en streng.
2. Samme sted: la `allow.all`, `allow.any`, `forbid.all` og `forbid.any` kalle `requireRules`, slik at de kaster når de kalles uten regler. Åpen tilgang skal bare kunne uttrykkes med `allow.public()`.
3. Håndskrevet `srv.json` dekkes av advarselen `ARRAY_OPERAND_IN_COMPARISON` i [POL-4](#pol-4).

```ts
function requireStrings(fn: string, values: unknown[]): void {
  if (values.length === 0 || values.some((v) => typeof v !== "string")) {
    throw new Error(
      `${fn}() expects one or more strings as separate arguments, e.g. ${fn}("admin", "member").`,
    );
  }
}
function requireRules(fn: string, rules: unknown[]): void {
  if (rules.length === 0) {
    const hint = fn === "allow.all" ? " Use allow.public() for public access." : "";
    throw new Error(`${fn}() needs at least one rule.${hint}`);
  }
}
```

`srv.json`-formatet er uendret, men en spesifikasjon som i dag bygger med slike kall, slutter å bygge. Grenene for tom liste i `ruleToExpr` (linje 116 og 121) kan stå.

**Regresjonstest.** `packages/srv-spec/test/spec.test.ts`, ved siden av testen som avviser nestet `forbid.*` (linje 381): `forbid.role(["viewer"] as never)`, `allow.role()`, `allow.all()` og `forbid.any()` skal kaste, og `allow.role("admin")` og `allow.all(allow.authenticated())` skal ikke.

**Utprøvd.** Ja, i en kopi av repoet: sjekkene lagt inn i de åtte byggerne; de fire kallene i regresjonstesten kaster og de to gyldige gjør det ikke; 88 av 88 tester grønne, og alle sju eksemplene bygger med uendret `dist/srv.json`.

<a name="pol-9"></a>

### POL-9: Egne felt med navn som `version` eller `created_at` erstatter systemfeltene stille

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-3`
- **Sted:** `packages/srv-spec/src/desugar.ts:255-260` og `:290-330`, `packages/srv-spec/src/desugar.ts:180-188` og `:225`, `packages/srv-codegen/src/emit-router.ts:261`

**Hva er galt.** `desugarService` legger først inn systemfeltene og tilordner deretter hvert forfatterfelt med `fields[fname] = fdef` uten å sjekke kollisjon. En forretningskolonne som heter `version` (eller `created_at`, `updated_at`, `created_by_id`, og under `user_entity.fields` også `email`, `name` og `role`) erstatter systemdefinisjonen og fjerner flaggene `optimistic_lock`, `generated`, `system` og `unique`. `validateSpec` godtar resultatet uten advarsel. Bare `id` gir feil, og meldingen (`INVALID_PRIMARY_KEY_COUNT`) nevner ikke årsaken.

**Når det slår til.** Når et forfatterfelt har et av navnene over. Ett unntak: har en kommando target på entiteten med `optimistic_lock_param`, stopper bygget med `MISSING_OPTIMISTIC_LOCK_FIELD`, så overstyringen av `version` oppdages indirekte. Ellers er den stille. Overstyring av `created_by_id`, for eksempel `f.ref("User").optional()` for å tillate anonyme skrivinger, fjerner `system: true`. Etter kodelesing slår det av automatisk utfylling av oppretter i `insert` (`packages/srv-codegen/src/emit-router.ts:261`) og gjør `allow.owner()` på entiteten utsatt for [POL-1](#pol-1). Den konsekvensen er utledet ved kodelesing under verifiseringen og er ikke kjørt.

**Bevis.** `Doc { title, version: f.string().default("v1.0") }`: `srv build` 0, `srv check` 0 feil og 0 advarsler, `tsc` 0. `Doc.fields.version` ble `{"type":"string","default":"v1.0"}`, og entiteten hadde ingen felt med `optimistic_lock`. Etter to oppdateringer gjennom `ctx.tx.Doc.update` var `version` fortsatt «v1.0». `created_at: f.string()` ga `{"type":"string"}`, `updated_at: f.timestamp().optional()` ga `{"type":"timestamp","nullable":true}`, og `created_by_id: f.string()` ga `{"type":"string"}`, alle uten diagnostikk. `id: f.uuid()` ga `INVALID_PRIMARY_KEY_COUNT` med «found 0». `user_entity.fields { email: f.string().optional(), role: f.string() }` ga `User.email` lik `{"type":"string","nullable":true}` (typen `email` og `unique` er borte) og `User.role` uten standardverdi.

**Forslag til endring.**
1. I `packages/srv-spec/src/desugar.ts`, i løkken over `ent.fields` (linje 290): kast når `fname` er `id`, `created_at`, `updated_at`, `version` eller `created_by_id`, med entitetsnavn og feltnavn i meldingen og et hint om å gi kolonnen et annet navn. Reserver `created_by_id` også når `track_creator: false`, slik at `allow.owner()` uten argument aldri peker på en kolonne uten `system: true`.
2. I løkken over `def.user_entity.fields` (linje 194): kast for de samme navnene og for `email`, `name` og `role`.
3. Hvis nullbar oppretter er ønsket, gi det et eksplisitt valg i stedet for overstyring, for eksempel `track_creator: "optional"` i `EntityInput` (`packages/srv-spec/src/builders.ts:32`), som gir `created_by_id` med både `system: true` og `nullable: true`. `validateSpec` regner allerede med den kombinasjonen (`packages/srv-format/src/validate.ts:1989-1990`). Dette er et tillegg i DSL-en og kan vente.

`srv.json`-formatet er uendret, men en spesifikasjon som i dag bygger med et slikt feltnavn, slutter å bygge og må gi kolonnen nytt navn.

**Regresjonstest.** `packages/srv-spec/test/spec.test.ts`: `entity("Doc", { fields: { version: f.string() }, ... })` skal kaste med «version» i meldingen, tilsvarende for de fire andre navnene og for `user_entity.fields.email`. En entitet med `track_creator: false` og eget felt `created_by_id` skal også kaste.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 og 2 lagt inn; alle tilfellene i regresjonstesten kaster, og `user_entity.fields.phone` bygger som før; 88 av 88 tester grønne, og alle sju eksemplene bygger med uendret `dist/srv.json`.

<a name="pol-10"></a>

### POL-10: Felt med samme navn som en syntetisert relasjon gir ødelagte typer og overskrevne verdier

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-5`; se også `format-8`, `emitters-4`
- **Sted:** `packages/srv-spec/src/desugar.ts:296-305`, `:316-324` og `:333-341`

**Hva er galt.** For `<navn>_id: f.ref(...)` og `f.choice(...)` lager `desugarService` relasjonen `<navn>` uten å sjekke at det ikke finnes et felt med samme navn, for eksempel `category` og `category_id` under en migrering fra streng til fremmednøkkel. `validateSpec` godtar det. `gen/types.ts` får da to egenskaper med samme navn, og under kjøring erstatter det inkluderte relasjonsobjektet skalarverdien i view-raden. En eksplisitt `rel.hasMany` med samme navn som en syntetisert `belongs_to` erstatter den også stille.

**Når det slår til.** Når en entitet har både `<navn>_id` (ref eller choice) og et skalarfelt `<navn>`, eller en `rel.hasMany` med samme navn som en syntetisert `belongs_to`. Det første tilfellet stoppes av `tsc` på `gen/`, men sent og med en feil som peker på generert kode. Overskrivingen under kjøring krever et view som inkluderer relasjonen, og kode som kjøres uten typesjekk (vitest, `srv dev`).

**Bevis.** `Thing { owner_id: f.ref("Team"), owner: f.string(), title }`: `srv build` 0, `srv check` 0 feil og 0 advarsler, `srv gen` gikk gjennom, og `tsc` avsluttet med 2 og meldingene TS2300 «Duplicate identifier 'owner'» og TS2717 i `gen/types.ts`. Under kjøring ga viewet med `include` `"owner":{"id":"t1","name":"Team Rocket"}`, og samme view uten `include` ga `"owner":"SCALAR-OWNER-STRING"`. `boss_id: f.ref("User")` sammen med `relations: { boss: rel.hasMany("C", "p_id") }` ga `relations.boss` som `has_many`, og eneste diagnostikk var advarselen `FK_MISSING_ID_SUFFIX`, som peker i feil retning.

**Forslag til endring.**
1. I `packages/srv-spec/src/desugar.ts`, i løkken over `ent.relations` (linje 333-341): kast når `relations[rname]` allerede finnes, med begge relasjonene i meldingen (has_many-relasjonen og belongs_to-relasjonen syntetisert fra `<navn>_id`).
2. Rett før `entities[ent.name] = entityDef` (linje 371): gå gjennom `Object.keys(relations)` og kast når navnet også er en egen nøkkel i `fields`. Bruk `Object.hasOwn`, ikke `in`. Meldingen skal nevne både feltet og `<navn>_id`. Sjekken fanger også et felt som heter `created_by`.
3. Gjør det samme for den innebygde `User` (`userRelations` mot `userFields`, linje 190-251).

Den tilsvarende sjekken i `validateSpec` for håndskrevet `srv.json` hører til `format-8` og `emitters-4`.

**Regresjonstest.** `packages/srv-spec/test/spec.test.ts`: `{ owner_id: f.ref("Team"), owner: f.string() }` skal kaste med begge navnene i meldingen, `boss_id: f.ref("User")` med `relations: { boss: rel.hasMany(...) }` skal kaste, og `owner_id` alene skal fortsatt gi relasjonen `owner`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1–3 lagt inn; de to kollisjonene i regresjonstesten kaster, og `owner_id` alene gir fortsatt relasjonen `owner`; 88 av 88 tester grønne, og alle sju eksemplene bygger med uendret `dist/srv.json`.

<a name="pol-11"></a>

### POL-11: `managed_by_roles` for et choice-set avhenger av deklarasjonsrekkefølgen

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-6`
- **Sted:** `packages/srv-spec/src/desugar.ts:147-157`

**Hva er galt.** `registerChoiceSet` legger på standarden `["admin"]` bare når den første referansen til et sett mangler `managed_by_roles`. Senere referanser uten roller endrer ingenting, mens senere referanser med roller slås sammen med det som finnes. Hvilke roller som får administrere et choice-set, endrer seg derfor når entiteter i `entities` eller felt i en entitet bytter rekkefølge, og roller fra ulike referanser utvides ved union uten diagnostikk. `docs/AUTHORING-GUIDE.md:140` sier at sett registreres der de brukes, og at standarden er `["admin"]`, men ingenting om sammenslåing eller rekkefølge.

**Når det slår til.** Når samme choice-set-nøkkel refereres fra mer enn ett felt, én entitet eller én parameter med ulike `managed_by_roles` (én utelatt og én eksplisitt, eller to ulike lister). Én referanse, eller like valg overalt, er stabilt.

**Bevis.** `A = cat_id: f.choice("cat")` og `B = cat_id: f.choice("cat", { managed_by_roles: ["member"] })`. `entities: [A, B]` ga `managed_by_roles: ["admin","member"]`, og `[B, A]` ga `["member"]`; `srv check` ga 0 feil og 0 advarsler for begge. `srv diff --fail-on-security-review` fra `[B, A]` til `[A, B]` avsluttet med 1 og `CHOICE_SET_ROLES_WIDENED choice_set.cat.admin`, mens motsatt vei avsluttet med 0. Under kjøring med `[B, A]` fikk admin 403 («Role "admin" cannot manage "cat".») ved opprettelse av et valg, og member fikk 201. Innenfor én entitet ga standard etterfulgt av member `["admin","member"]`, member etterfulgt av standard `["member"]`, og member etterfulgt av admin `["admin","member"]`.

**Forslag til endring.** Gjør oppløsningen uavhengig av rekkefølge i `packages/srv-spec/src/desugar.ts:147-157`:
1. La `registerChoiceSet` bare samle de eksplisitte listene per nøkkel.
2. Løs opp etter kommandoløkken, rett før «Assemble canonical spec» (linje 500): ingen eksplisitt liste gir `["admin"]`, like eksplisitte lister gir den listen, og ulike eksplisitte lister kaster med settnavnet og begge listene i meldingen.

```ts
const choiceRoleLists = new Map<string, string[][]>();
const registerChoiceSet = (key: string, managedByRoles?: string[]) => {
  const lists = choiceRoleLists.get(key) ?? [];
  if (managedByRoles !== undefined) lists.push(uniqueSorted(managedByRoles));
  choiceRoleLists.set(key, lists);
};
// etter kommandoløkken:
for (const [key, lists] of choiceRoleLists) {
  const first = lists[0] ?? ["admin"];
  const other = lists.find((l) => l.join(",") !== first.join(","));
  if (other) {
    throw new Error(
      `Choice set "${key}" has conflicting managed_by_roles: [${first}] and [${other}]. Use one list.`,
    );
  }
  choiceSets[key] = { key, managed_by_roles: first };
}
```

Atferden endres på to punkter. En referanse uten roller sammen med en eksplisitt liste gir den eksplisitte listen uansett rekkefølge; i dag gir det `["admin"]` pluss listen når referansen uten roller kommer først. Ulike eksplisitte lister kaster i stedet for å slås sammen. For en spesifikasjon som i dag har fått `["admin"]` slått sammen med en annen liste, faller `admin` bort, og `srv diff` vil vise det; legg i så fall `admin` inn i den eksplisitte listen.

**Regresjonstest.** `packages/srv-spec/test/spec.test.ts`: to entiteter som refererer samme sett, én uten roller og én med `["member"]`, skal gi `["member"]` for begge rekkefølger av `entities`, og `JSON.stringify` av de to resultatenes `choice_sets` skal være like. To ulike eksplisitte lister skal kaste. Ingen eksplisitt liste skal gi `["admin"]`.

**Utprøvd.** Ja, i en kopi av repoet: skissen lagt inn uendret; `[A, B]` og `[B, A]` gir begge `["member"]`, `["member"]` mot `["admin"]` kaster, og én referanse uten roller gir `["admin"]`; 88 av 88 tester grønne, og alle sju eksemplene bygger med uendret `dist/srv.json`.

<a name="pol-12"></a>

### POL-12: Den dokumenterte modifikatoren `.optimisticLock()` har ingen virkning

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-4`
- **Sted:** `packages/srv-spec/src/fields.ts:112-114`, `packages/srv-spec/src/desugar.ts:59`, `docs/AUTHORING-GUIDE.md:149`, `packages/srv-codegen/src/emit-router.ts:289-291` og `:794-797`

**Hva er galt.** Hver entitet får systemfeltet `version` med `optimistic_lock: true`, lagt inn først. `.optimisticLock()` på et annet felt legger bare til et flagg til: `validateSpec` godtar to låsefelt, og kjøretiden bruker det første den finner, altså `version`. Forfatterens felt blir aldri sammenlignet og aldri økt. Modifikatoren står likevel blant de vanlige modifikatorene i veiledningen.

**Når det slår til.** Alltid når modifikatoren brukes. Optimistisk låsing virker fortsatt på `version`; feilen er en dokumentert modifikator uten virkning. Den viser seg ved første bruk som en 409, og det plasserer funnet i nedre del av middels. Et søk i repoet viser at ingen eksempelapp og ingen test bruker modifikatoren; den forekommer bare i `fields.ts`, `desugar.ts` og veiledningen.

**Bevis.** `Doc { title, rev: f.int().default(100).optimisticLock() }` med target `{ lock: "for_update", optimistic_lock_param: "expected_rev", conflict_error: "Conflict" }`: `srv build` 0, `srv check` 0 feil og 0 advarsler, `tsc` 0. Feltene med `optimistic_lock` på `Doc` var `version` og `rev`. Etter innsetting var `rev` 100 og `version` 1. Redigering med `expected_rev = 100` ga 409 «Version conflict: expected 100, actual 1.», og med `expected_rev = 1` 200. Etter redigeringene var `rev` fortsatt 100 og `version` 2.

**Forslag til endring.**
1. Fjern `.optimisticLock()` fra listen i `docs/AUTHORING-GUIDE.md:149`.
2. I `fieldBuilderToDef` (`packages/srv-spec/src/desugar.ts:59`): erstatt `if (d.optimisticLock) def.optimistic_lock = true;` med et kast som sier at alle entiteter allerede har `version` som låsefelt, og at `optimistic_lock_param` sammenlignes mot det. Merk metoden i `packages/srv-spec/src/fields.ts:112-114` med `@deprecated` i stedet for å fjerne den, slik at eksisterende TypeScript fortsatt kompilerer og feilen kommer med en forklaring.
3. For håndskrevet `srv.json`: gi advarselen `MULTIPLE_OPTIMISTIC_LOCK_FIELDS` i entitetsløkken i `validateSpec` (`packages/srv-format/src/validate.ts`, ved primærnøkkelsjekken i linje 1230-1238) når mer enn ett felt har `optimistic_lock: true`, med beskjed om at kjøretiden bruker det første.

`srv.json`-formatet er uendret. Å fjerne metoden helt bryter DSL-flaten og er ikke nødvendig.

**Regresjonstest.** `packages/srv-spec/test/spec.test.ts`: en entitet med `f.int().optimisticLock()` skal kaste med «version» i meldingen. `packages/srv-format/test/format.test.ts`: en entitet med to felt med `optimistic_lock: true` skal gi `MULTIPLE_OPTIMISTIC_LOCK_FIELDS`.

**Utprøvd.** Ja, i en kopi av repoet: kastet i punkt 2 lagt inn; `f.int().default(100).optimisticLock()` på et entitetsfelt stopper `desugarService` med forklaringen; 88 av 88 tester grønne. Punkt 3 er ikke prøvd.

<a name="pol-13"></a>

### POL-13: `derived.invalidation_map` fanger ikke opp synlighet som avhenger av `exists`-policyer

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-7`; se også `emitters-11`
- **Sted:** `packages/srv-spec/src/desugar.ts:86-103` og `:518-540`, `docs/SRV-1-SPEC.md:32`, `README.md:55`

**Hva er galt.** `derived.invalidation_map` utledes bare fra `command.writes` snittet med `view.from` og `view.include`. En kommando som skriver en entitet som andre entiteters rad- eller feltpolicyer, eller et views `row_scope`, traverserer med `exists` (medlemskapsmønsteret), endrer hvilke rader disse viewene returnerer. Viewene står likevel ikke i kartet, så `X-Srv-Invalidates` underrapporterer, og klientcacher blir utdaterte. Utvikleren har ingen måte å legge til oppføringer selv.

**Når det slår til.** For view der synligheten avhenger, gjennom `exists`, av en entitet som verken er `view.from` eller i `view.include`, kombinert med kommandoer som skriver den entiteten. Implementasjonen følger den dokumenterte formelen nøyaktig, så dette er en begrensning i det dokumenterte designet og ikke en implementasjonsfeil; dokumentasjonen nevner bare ikke at policyavhengigheter er utelatt. Konsekvensen er utdaterte klientcacher, ikke et sikkerhetsproblem.

**Bevis.** `Project.visibility.row` er `exists(memberships, m.user_id == actor.id)`, og `addMember` skriver `[Membership]`. `derived.invalidation_map` ble `{"addMember":["memberships"]}`. En bruker så ingen prosjekter i `myProjects` før `addMember`. Kommandoen ga 200 med `X-Srv-Invalidates: ["memberships"]`, og etterpå returnerte `myProjects` prosjektet for brukeren. En telling over de innsjekkede `examples/*/dist/srv.json` av par (kommando, view) der viewets rad- eller feltpolicy eller `row_scope` traverserer en entitet kommandoen skriver, og viewet mangler i kartet, ga: campus-lms 7, clinic-care 2, ledger-vault 11, nexus-erp 48 (47 uten feltpolicyer), fleet-dispatch 0, marketplace-hub 0 og taskhub 0. De genererte klientene driver `onInvalidate` fra denne headeren (`packages/srv-codegen/src/emit-clients.ts:150-156`).

**Forslag til endring.**
1. I `packages/srv-spec/src/desugar.ts`: legg til funksjonen under ved siden av `collectIncludedEntities` (linje 86-103). Den går gjennom et `ExprIR`-tre og følger, for hver `exists`-node, `relation` hopp for hopp fra startentiteten (eller fra entiteten bak aliaset i `root`) og legger hvert hopps `rel.target` i lesesettet. Importer typene `ExprIR` og `PolicyBlock` fra `@srv/format`.
2. I utledningsløkken (linje 524-532), etter kallet til `collectIncludedEntities`: kall funksjonen for hvert uttrykk i `permit` og `forbid` i `viewDef.row_scope` (start `viewDef.from`), og i radpolicyen og feltpolicyene til `viewDef.from` og til hver entitet `collectIncludedEntities` fant (start: entiteten selv), med tom `aliases`.
3. Oppdater formelen i `docs/SRV-1-SPEC.md:32` og `README.md:55`; konvensjon 8 i AGENTS.md beskriver samme formel og bør oppdateres av eieren. Dokumenter det som fortsatt ikke fanges: lesinger handleren gjør selv.
4. Bygg og regenerer alle eksemplene med `srv build` og `srv gen`. `dist/srv.json` endrer seg for campus-lms, clinic-care, ledger-vault og nexus-erp. `srv diff` og `srv test-auth` leser ikke `derived`, så sikkerhetsnettene og snapshotene berøres ikke.

```ts
function collectExistsEntities(
  spec: SrvSpec,
  start: string,
  node: ExprIR,
  aliases: Map<string, string>,
  acc: Set<string>,
): void {
  if ("lit" in node || "var" in node) return;
  switch (node.op) {
    case "and":
    case "or":
      for (const a of node.args) collectExistsEntities(spec, start, a, aliases, acc);
      return;
    case "not":
    case "is_null":
      collectExistsEntities(spec, start, node.arg, aliases, acc);
      return;
    case "exists": {
      let cur = (node.root && aliases.get(node.root)) || start;
      for (const hop of node.relation.split(".")) {
        const rel = spec.entities[cur]?.relations?.[hop];
        if (!rel || rel.target === SRV_OPTION_ENTITY) return;
        acc.add(rel.target);
        cur = rel.target;
      }
      collectExistsEntities(spec, start, node.where, new Map(aliases).set(node.alias, cur), acc);
      return;
    }
    default:
      collectExistsEntities(spec, start, node.left, aliases, acc);
      collectExistsEntities(spec, start, node.right, aliases, acc);
  }
}
```

Bruk `switch` slik `policyHasExists` i `packages/srv-sql/src/expr.ts:346-363` gjør; en kjede av `if`/`else if` på `node.op` snevrer ikke inn typen, og `tsc` avviser da `node.left` (TS2339). `srv.json`-strukturen er uendret; bare innholdet i `derived` blir større. Kartet blir grovere i apper der nesten alle view avhenger av medlemskap, men det er riktig: en medlemskapsendring kan endre alle disse viewene.

**Regresjonstest.** `packages/srv-spec/test/spec.test.ts`: en tjeneste der `Project.visibility.row` bruker `exists` over `memberships`, et view `myProjects` fra `Project` uten `include`, og en kommando `addMember` med `writes: [Membership]`. Testen skal kreve at `spec.derived.invalidation_map.addMember` inneholder `myProjects`. En tilsvarende test med `exists` i `view.row_scope` og en med to hopp (`project.memberships`) skal også med.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1, 2 og `srv build` på alle sju eksemplene; `addMember` gir `X-Srv-Invalidates: ["memberships","myProjects"]`, og tellingen av manglende par faller til 0 i alle sju appene (`dist/srv.json` endret i de fire nevnte); 88 av 88 tester grønne, `srv diff` viser 0 endringer, og snapshotene for de fire appene er uendret.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="pol-14"></a>POL-14 | `spec-11` | En feilstavet streng i `f.ref("...")` i view-parametre, kommando-input og -output, event-payload eller port-I/O blir stille til `uuid` i stedet for enum-typen. Bekreftet: `f.ref("TaskStatsu")` ga `{"type":"uuid"}` med 0 advarsler, og kommandoen godtok deretter verdien `"done"`. På entitetsfelt fanges samme feil av `UNKNOWN_REF_ENTITY`, og `f.ref(Status)` med selve enum-objektet kan ikke feilstaves slik. | Send navnene på deklarerte entiteter (pluss `User`) inn i `fieldBuilderToDef` i `packages/srv-spec/src/desugar.ts:48-54`, og kast med forslag til riktig navn når `refTargetKind` er `"unknown"` og navnet verken er en enum eller en entitet. Se også `runtime-11` og `emitters-2` for at `uuid`-valideringen slapp verdien gjennom. | S |
| <a name="pol-15"></a>POL-15 | `spec-12` | `f.choice` som bare brukes i kommando-output, event-payload eller port-I/O, gir `UNKNOWN_CHOICE_SET` fra `srv build`, fordi settet bare registreres fra entitetsfelt, view-parametre og kommando-input. Feilen kommer høyt og tydelig ved bygging, og den omgås ved å referere settet fra et entitetsfelt eller en kommando-input. | Kall `registerChoiceSet` også i løkkene for event-payload, port-I/O og kommando-output i `packages/srv-spec/src/desugar.ts:418-423`, `:433-436` og `:452-455`. | S |
| <a name="pol-16"></a>POL-16 | `spec-13` | `e.exists` godtar et hvilket som helst alias. `"m-1"`, `"my alias"`, `"1m"` og `""` går gjennom `srv build` og `srv check` og gir 500 på hver spørring mot entiteten, og aliaset `"_t"` kolliderer med kompilatorens basisalias og gir tomt resultat. Bare spesifikasjonsforfatteren styrer aliaset, så det finnes ingen angrepsvei. | Bruk et generert SQL-alias også for siste hopp i `compileExpr` (`packages/srv-sql/src/expr.ts:292` og `:313`: `_h<n>` som `sqlAlias` i `childAliases`), slik at forfatterens alias aldri når SQL; testene er fortsatt grønne med den endringen (88 av 88). La `expr.exists` og `expr.existsFrom` i `packages/srv-spec/src/expr.ts:91-103` kaste for alias som ikke passer `^[a-z][a-z0-9_]*$`, eller som er `row`, `actor`, `input`, `target`, `loaded` eller `param`. Se også `format-4` og `sql-18`. | S |
| <a name="pol-17"></a>POL-17 | `spec-18` | Resultatet fra `desugarService` deler objekter med inndataene: `clients`, invarianter og `allow.where`-uttrykk legges inn ved referanse, så endring av resultatet endrer definisjonen. Ufarlig for CLI-en, som serialiserer straks. Ikke verifisert (lavt funn). | Returner `structuredClone(spec)` fra `desugarService` i `packages/srv-spec/src/desugar.ts:542`; spesifikasjonen er rene JSON-data. | S |

## Format, validator og identifikatorer i generert kode

Grunnmuren holder: identifikatorer som når SQL, går gjennom `quoteIdent` og stopper med feil i stedet for å slippe gjennom, enum-verdier og standardverdier går gjennom `sqlLiteral`, og `validateSpec` kastet aldri på skjema-gyldige dokumenter i om lag 28 000 mutasjoner. Plantede skrivefeil i kryssreferanser ble fanget med forslag til riktig navn, og regenerering av de sju eksempelappene gir byte-identisk `gen/` under seks locale-innstillinger. Det som ikke holder, er at validatoren bare kontrollerer strukturen på toppnivået, aldri kjører `srv-1.schema.json`, og ikke sjekker navn som ender som identifikatorer i generert TypeScript. De fleste feilene krever at den som skriver spesifikasjonen, gjør en feil eller velger et uvanlig navn, og mange rammer bare håndskrevet eller tredjeparts `srv.json`. Viktigst er [FMT-1](#fmt-1) (manglende strukturkontroll) og [FMT-2](#fmt-2) (skrivefeil i variabelrot), fordi begge kan gi en svakere tilgangsregel uten at noe verktøy sier fra.

<a name="fmt-1"></a>

### FMT-1: `validateSpec` mangler strukturkontroll under toppnivået og avviker fra skjemaet

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** ja
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-5`, `format-6`, `emitters-16` (se også `format-16`, `format-13`, `cli-hygiene-14`, `cli-hygiene-6`)
- **Sted:** `packages/srv-format/src/validate.ts:184-200`, `packages/srv-format/src/validate.ts:214`, `packages/srv-format/srv-1.schema.json`, `packages/srv-cli/src/commands.ts:232-233`, `packages/srv-cli/src/commands.ts:275-277`, `packages/srv-codegen/src/emit-views.ts:31`

**Hva er galt.** `validateSpec` sjekker ukjente nøkler bare på toppnivået (`UNKNOWN_TOP_LEVEL_KEY`), caster deretter dokumentet til `SrvSpec` på linje 214 og leser nestede verdier som om typene stemte. `srv-1.schema.json`, som har `additionalProperties: false` på alle definisjoner og som `docs/SRV-1-SPEC.md:4` og `:170` kaller den frosne kontrakten, blir aldri kjørt av noen kodevei. Følgen er todelt. Validatoren godtar dokumenter skjemaet avviser: en feilstavet valgfri nøkkel som `row_scop` eller `visibility.field` blir ignorert med 0 advarsler, og viewet står da uten radfilter eller feltet uten feltpolicy. Og den kaster rå `TypeError` på dokumenter med feil type i nestede verdier, slik at `srv check --json` skriver en stack trace og ingen JSON.

**Når det slår til.** Bare for dokumenter som ikke kommer fra `desugarService`: håndskrevet eller tredjeparts `srv.json`. DSL-en skriver bare kjente nøkler (men den dropper ukjente nøkler stille, se [FMT-12](#fmt-12)). Krasjene skjer aldri på skjema-gyldige dokumenter. Alle krasj gir exit 1, så ingen ugyldige dokumenter slipper gjennom den veien.

**Bevis.** Enkeltmutasjoner av `examples/taskhub/dist/srv.json` ble kjørt gjennom både `validateSpec` og en JSON Schema-validator mot `srv-1.schema.json`: av 5 211 mutasjoner kastet `validateSpec` på 1 045 (om lag 20 %), og 577 dokumenter som skjemaet avviser, ble godtatt. For `examples/marketplace-hub` var tallene 3 809 godtatte skjema-ugyldige dokumenter og 5 017 kast av 23 245 (21,6 %). Den hyppigste krasjen (564 ganger) var `value.toLowerCase is not a function` fra `didYouMean` på en verdi som ikke er en streng. Enkelttilfeller: et felt satt til `null` gir `srv check --json` med exit 1, 0 byte på stdout og `Cannot read properties of null (reading 'primary')`; `where: {}` gir `vdef.where.forEach is not a function`; `srv diff` gir `Cannot read properties of null (reading 'renamed_from')`; en kommando uten `output` passerer `srv check` og får `srv gen` til å kaste `Cannot convert undefined or null to object`; enum-verdien `42` blir skrevet ut som `CHECK ("status" IN (..., 42))`; en ukjent nøkkel `description` på et view passerer `srv check` og gir `gen/views.ts(644,7): error TS2353`. Nyanse: å gi `forbid` et annet navn blir avvist; det er bare en ekstra nøkkel ved siden av som godtas.

**Forslag til endring.**
1. Lag `packages/srv-format/src/structure.ts` med `checkStructure` (skissen under) og `loadSchema()`. `checkStructure` tolker de nøkkelordene skjemaet faktisk bruker (`$ref`, `type`, `required`, `properties`, `additionalProperties`, `enum`, `const`, `items`, `minItems`, `minLength`, `minProperties`, `minimum`, `maximum`, `oneOf`, `pattern`) og trenger ingen npm-pakke. `loadSchema()` leser skjemaet ved første kall med `JSON.parse(readFileSync(new URL("../srv-1.schema.json", import.meta.url), "utf8"))` og lagrer det i en modulvariabel; stien stemmer både fra `src/` og `dist/`, og filen ligger allerede i `files` i `package.json`. Ikke les filen ved modulstart: `@srv/sql` importerer fra `@srv/format`, så hver server ville da lest skjemaet ved oppstart. Skissen er skrevet kompakt; kjør `npx biome check --write packages/srv-format/src` etterpå, så består filen `pnpm lint`.
2. Kall kontrollen i `validateSpec` rett før casten på linje 214, én gang per toppnivånøkkel i skjemaet unntatt `format` (diffen under). Toppnivået har allerede egne diagnoser (`MISSING_REQUIRED_KEY`, `UNKNOWN_TOP_LEVEL_KEY` og `UNSUPPORTED_FORMAT` på linje 176-208); kjøres kontrollen fra roten, meldes de samme feilene to ganger. Feil type og manglende påkrevd nøkkel er fatale: returner `valid: false` uten å kjøre resten, for det er resten som kaster. Ukjent nøkkel og ugyldig verdi (enum, mønster, grenser) legges til som feil, og den semantiske kontrollen fortsetter. Ukjent nøkkel får forslag fra `didYouMean`, slik at `row_scop` gir `Did you mean "row_scope"?`.
3. I `runCheck` (`packages/srv-cli/src/commands.ts:232-233`): pakk `JSON.parse` og `validateSpec` i `try/catch`, og returner ved unntak en diagnose med koden `CHECK_FAILED` i samme JSON-form som ellers. Det dekker ugyldig JSON og uttrykk som er nestet så dypt at stakken går full (5 000 nivåer `not` gir i dag `RangeError`).
4. I `runDiff` (`:275-277`): pakk `diffSpecs` i `try/catch`, og returner exit 1 med meldingen `Cannot diff: <årsak>. Run "srv check" on both files first.` Ikke kjør `validateSpec` på begge dokumentene før diffen: `packages/srv-cli/test/cli.test.ts:106-120` differ med vilje dokumenter som er semantisk ugyldige (et view lister et felt som er fjernet), og den testen feiler da.
5. Endringen avviser dokumenter som i dag godtas, og endrer derfor hva `validateSpec` slipper gjennom. Alle slike dokumenter er allerede ugyldige etter det frosne skjemaet, så dette bringer validatoren i samsvar med kontrakten og faller inn under feilrettinger i `docs/SRV-1-SPEC.md:177-179`. Formatnøytralt alternativ: rapporter de ikke-fatale funnene med `warn(...)` i en første utgave. De fatale er ingen formatendring, for de dokumentene kaster i dag.

```ts
// packages/srv-format/src/structure.ts (forkortet; Schema er et interface med nøkkelordene i punkt 1)
export interface StructIssue { fatal: boolean; code: string; path: string; message: string; key?: string; candidates?: string[] }
const kind = (v: unknown): string =>
  v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;
// ExprIR er en oneOf over sju former; velg form ut fra nøklene, så peker meldingen på riktig sted.
const exprDef = (v: Record<string, unknown>): string =>
  "lit" in v ? "ExprLit" : "var" in v ? "ExprVar" : v.op === "and" || v.op === "or" ? "ExprLogic"
  : v.op === "not" ? "ExprNot" : v.op === "is_null" ? "ExprIsNull" : v.op === "exists" ? "ExprExists" : "ExprCmp";

export function checkStructure(v: unknown, s: Schema, path: string, root: Schema, out: StructIssue[]): void {
  const fatal = (code: string, p: string, message: string) => { out.push({ fatal: true, code, path: p, message }); };
  const k = kind(v);
  if (s.$ref) {
    const name = s.$ref.slice("#/$defs/".length);
    const def = root.$defs?.[name === "ExprIR" && k === "object" ? exprDef(v as Record<string, unknown>) : name];
    if (def) checkStructure(v, def, path, root, out);
    return;
  }
  if (s.oneOf) {
    const fits = (alt: Schema) => { const t: StructIssue[] = []; checkStructure(v, alt, path, root, t); return t.length === 0; };
    if (!s.oneOf.some(fits)) fatal("STRUCT_WRONG_TYPE", path, "Value has none of the allowed shapes.");
    return;
  }
  const types = s.type === undefined ? [] : [s.type].flat();
  if (types.length > 0 && !types.some((t) => t === k || (t === "number" && k === "integer"))) {
    fatal("STRUCT_WRONG_TYPE", path, `Expected ${types.join(" | ")}, got ${k}.`);
    return;
  }
  // const, enum, minLength, pattern, minimum, maximum, minItems, minProperties:
  // én linje hver med out.push({ fatal: false, code: "STRUCT_INVALID_VALUE", path, message })
  if (Array.isArray(v) && s.items) for (const [i, item] of v.entries()) checkStructure(item, s.items, `${path}[${i}]`, root, out);
  if (k !== "object") return;
  const obj = v as Record<string, unknown>;
  const props = s.properties ?? {};
  for (const key of s.required ?? []) if (!Object.hasOwn(obj, key)) fatal("STRUCT_MISSING_KEY", `${path}.${key}`, `Missing required key "${key}".`);
  for (const [key, child] of Object.entries(obj)) {
    const sub = Object.hasOwn(props, key) ? props[key] : typeof s.additionalProperties === "object" ? s.additionalProperties : undefined;
    if (sub) checkStructure(child, sub, `${path}.${key}`, root, out);
    else if (s.additionalProperties === false) out.push({ fatal: false, code: "STRUCT_UNKNOWN_KEY", path: `${path}.${key}`, message: `Unknown key "${key}".`, key, candidates: Object.keys(props) });
  }
}
```

```diff
--- a/packages/srv-format/src/validate.ts
+++ b/packages/srv-format/src/validate.ts
@@ -1 +1,2 @@
+import { checkStructure, loadSchema, type StructIssue } from "./structure.js";
 import {
@@ -213,2 +214,16 @@ export function validateSpec(doc: unknown): ValidationResult {
 
+  // Structural pass driven by srv-1.schema.json. The top-level keys and "format" are checked above.
+  const schema = loadSchema();
+  const structIssues: StructIssue[] = [];
+  for (const [key, sub] of Object.entries(schema.properties ?? {})) {
+    if (key !== "format" && doc[key] !== undefined) {
+      checkStructure(doc[key], sub, `$.${key}`, schema, structIssues);
+    }
+  }
+  for (const i of structIssues) {
+    err(i.code, i.path, i.message + (i.key ? didYouMean(i.key, i.candidates ?? []) : ""));
+  }
+  // The semantic pass below assumes the declared types, so stop on a wrong type or a missing key.
+  if (structIssues.some((i) => i.fatal)) return { valid: false, errors, warnings };
+
   const spec = doc as unknown as SrvSpec;
```

**Regresjonstest.** I `packages/srv-format/test/format.test.ts`: (a) alle sju `examples/*/dist/srv.json` gir 0 feil; (b) tabelldrevet på `baseSpec()`: `views.listItems.row_scop` gir `STRUCT_UNKNOWN_KEY` med sti `$.views.listItems.row_scop`, og `entities.Item.fields.title = null`, `views.listItems.where = {}` og sletting av `commands.updateItem.output` gir `valid: false`; (c) for hver sti i `baseSpec()` byttes verdien med `null`, `42`, `"x"`, `[]` og `{}`, og testen krever `expect(() => validateSpec(doc)).not.toThrow()`. I `packages/srv-cli/test/cli.test.ts`: `runCheck` med `json: true` på en fil der et felt er `null`, gir exit 1 og en melding som lar seg parse som JSON.

**Utprøvd.** Ja, i en kopi av repoet: `structure.ts`, kallet i `validateSpec` og `try/catch` i `runCheck` og `runDiff` som beskrevet over; på de samme mutasjonene gikk kast fra 1 045 til 0 og godtatte skjema-ugyldige dokumenter fra 577 til 0 for taskhub (0 og 0 også for de 23 245 mutasjonene av marketplace-hub), de sju eksemplene gir fortsatt 0 feil og 0 advarsler, og `srv check --json` gir exit 1 med JSON som lar seg parse, for et felt lik `null`, 5 000 nestede `not` og ugyldig JSON (utskriften går fortsatt til stderr, se `cli-hygiene-6`); 88 av 88 tester grønne, `pnpm lint` og `pnpm typecheck` uten feil.

<a name="fmt-2"></a>

### FMT-2: Skrivefeil i variabelroten blir til en strengliteral, og `forbid`-regelen slår aldri til

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Observert under verifiseringen
- **Funn:** – (se også `spec-8`, `spec-17`)
- **Sted:** `packages/srv-spec/src/expr.ts:5-22`, `packages/srv-format/src/validate.ts:966-995`, `packages/srv-format/src/validate.ts:1023-1032`

**Hva er galt.** `coerceOperand` gjør en streng til `{ var }` bare når den begynner med en av de seks røttene i `VAR_PATH_RE` (`row`, `actor`, `input`, `target`, `loaded`, `param`); alle andre strenger blir `{ lit }`. En skrivefeil i roten, som `"rwo.status"` eller `"params.project_id"`, gir derfor en sammenligning mot en strengliteral. `validateSpec` har ingen advarsel for sammenligning mellom to literaler, og heller ingen for strengliteraler som ser ut som variabelstier utenfor en `exists`. I en `permit` matcher regelen aldri, og det merkes i første test. I en `forbid` slår forbudet aldri til, og verken `tsc`, `srv build` eller `srv check` sier noe.

**Når det slår til.** Når utvikleren skriver stien som streng (den vanlige formen i DSL-en) og staver roten feil. Skrivefeil i feltnavnet etter en gyldig rot blir fanget med forslag. Inne i en `exists` fanger `LIKELY_UNBOUND_ALIAS_LITERAL` allerede `alias.felt`.

**Bevis.** Under verifiseringen ble `forbid.where(e.eq("rwo.status", "archived"))` lagt i en radpolicy: `srv build` og `srv check` passerte med 0 advarsler, og en bruker med rollen viewer så `["t-arch","t-open"]` der riktig spesifikasjon gir `["t-open"]`. `e.eq("rwo.status", "archived")` gir `{"op":"eq","left":{"lit":"rwo.status"},"right":{"lit":"archived"}}`, og `e.eq("row.project_id", "params.project_id")` gir en variabel mot literalen `"params.project_id"`. De sju eksemplene inneholder 665 sammenligninger, ingen mellom to literaler, og 239 strengliteraler, ingen med formen `navn.navn`; advarslene under gir altså ingen falske treff der.

**Forslag til endring.**
1. Legg de to advarslene i `validateExpr` som i diffen under. `LIKELY_VAR_PATH_LITERAL` gis når en strengliteral har formen `rot.felt`, roten ikke er et bundet alias, og `felt` er et eget feltnavn i basisentiteten, målentiteten, `params` eller `input`, eller et aktørfelt (`id`, `role`, `kind`) der `actor` er tillatt. Det er samme mønster som `LIKELY_UNBOUND_ALIAS_LITERAL`, og det holder støyen nede for vanlige strenger som `"report.pdf"`. `CONSTANT_COMPARISON` gis når begge sider av en sammenligning er literaler.
2. Begge er advarsler, så ingen dokumenter blir avvist. `runBuild` skriver allerede ut advarsler, og `srv check --json` tar dem med.
3. Skriv regelen om at en streng bare blir variabel når den begynner med en av de seks røttene, inn i `docs/AUTHORING-GUIDE.md` (se `spec-17`).

```diff
--- a/packages/srv-format/src/validate.ts
+++ b/packages/srv-format/src/validate.ts
@@ -22,2 +22,3 @@ const CMP_OPS = new Set(["eq", "neq", "lt", "lte", "gt", "gte", "in", "contains"
 const ACTOR_FIELDS = new Set(["id", "role", "kind"]);
+const VAR_ROOTS = ["row", "actor", "input", "target", "loaded", "param"];
 const TEXT_TYPES = new Set(["uuid", "string", "email", "timestamp"]);
@@ -993,2 +994,19 @@ export function validateSpec(doc: unknown): ValidationResult {
       }
+      const m = typeof v === "string" ? /^([A-Za-z_]\w*)\.(?:\w+\.)?(\w+)$/.exec(v) : null;
+      if (m && !scope.aliases.has(m[1]!)) {
+        const maps = [
+          scope.baseEntity?.fields,
+          scope.target?.entity.fields,
+          scope.params,
+          scope.input,
+        ];
+        const known = maps.some((f) => f !== undefined && Object.hasOwn(f, m[2]!));
+        if (known || (scope.allowActor && ACTOR_FIELDS.has(m[2]!))) {
+          warn(
+            "LIKELY_VAR_PATH_LITERAL",
+            path,
+            `String literal "${v}" looks like a variable path, but "${m[1]}" is not a variable root, so it is compared as plain text.${didYouMean(m[1]!, VAR_ROOTS)}`,
+          );
+        }
+      }
       return;
@@ -1029,2 +1047,14 @@ export function validateSpec(doc: unknown): ValidationResult {
       validateExpr(expr.right, scope, `${path}.right`);
+      if (
+        isRecord(expr.left) &&
+        "lit" in expr.left &&
+        isRecord(expr.right) &&
+        "lit" in expr.right
+      ) {
+        warn(
+          "CONSTANT_COMPARISON",
+          path,
+          `Both operands of "${op}" are literals, so the result is the same for every row and actor. Variables must start with one of: ${VAR_ROOTS.join(", ")}.`,
+        );
+      }
 
```

**Regresjonstest.** I `packages/srv-format/test/format.test.ts`: sett `entities.Item.visibility.row.forbid` i `baseSpec()` til `[{ op: "eq", left: { lit: "rwo.title" }, right: { lit: "x" } }]` og krev at `warnings` inneholder både `CONSTANT_COMPARISON` og `LIKELY_VAR_PATH_LITERAL`; krev også at ingen av de sju eksemplene gir disse kodene. I `packages/srv-spec/test/spec.test.ts`: en spesifikasjon med `forbid.where(e.eq("rwo.title", "x"))` gjennom `desugarService` og `validateSpec` gir advarselen.

**Utprøvd.** Ja, i en kopi av repoet: diffen over; lagt inn i `examples/taskhub/dist/srv.json` ga `rwo.status` mot `archived` som `forbid` i en radpolicy, `row.project_id` mot `"params.project_id"` i `row_scope` og `"actr.role"` mot `viewer` i `access` på et view 0 advarsler før og blir alle fanget etter, mens kontrollstrengen `"report.pdf"` og de sju eksemplene gir 0 advarsler; 88 av 88 tester grønne.

<a name="fmt-3"></a>

### FMT-3: `in`-operatoren gjør `constructor`, `toString` og `valueOf` til deklarerte navn

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-7`, `emitters-18` (se også `sql-18`, `blackbox-13`)
- **Sted:** `packages/srv-format/src/validate.ts` (20 `in`-tester mellom linje 179 og 2054 og 25 indeksoppslag mellom linje 373 og 1988), `packages/srv-format/src/diff.ts:186-598`, `packages/srv-codegen/src/emit-types.ts:24`, `packages/srv-codegen/src/emit-types.ts:177`, `packages/srv-codegen/src/emit-openapi.ts:36`, `packages/srv-codegen/src/emit-openapi.ts:138`, `packages/srv-sql/src/guarded-cte.ts:115`, `packages/srv-sql/src/expr.ts:373-395`

**Hva er galt.** Oppslag i spesifikasjonens objekter gjøres med `key in obj` eller `obj[key]`. Begge følger prototypkjeden, så navn som finnes på `Object.prototype`, teller som deklarerte felt, parametre, input, feilkoder, views og kommandoer. Validatoren godtar referanser til navn som ikke finnes, `srv diff` krasjer eller melder feil endring, og emitterne og SQL-kompilatoren behandler funksjonen `Object` som en feltpolicy.

**Når det slår til.** Spesifikasjonen må referere til eller deklarere et navn som finnes på `Object.prototype`. Blant gyldige `snake_case`-feltnavn gjelder det bare `constructor`; for views og kommandoer er `toString`, `valueOf`, `constructor` og `hasOwnProperty` gyldig `camelCase`. En vanlig skrivefeil blir fortsatt fanget. Dette er ingen vei rundt `srv diff`: referansen må skrives med vilje, og en endret `permit` blir fortsatt flagget.

**Bevis.** Referanser til prototypnavn passerte `srv check`, mens de samme referansene med et oppdiktet navn ble avvist; det gjelder `view.fields`, `where[].field`, `sort_by`, `include`-felt, indeksfelt, nøkler i `visibility.fields`, `row.`-, `param.`-, `target.`- og `input.`-variabler, `target.by`, `not_found_error` og nøkler i `invalidation_map`. `view.fields` med `constructor` og `toString` ga 500 fra viewet; en indeks på `constructor` ga `no such column: "constructor"`; kommandopolicyen `eq(target.constructor, input.constructor)` ga et uvedkommende medlem 200 i stedet for 403; `neq(input.toString, null)` ga 200. `srv diff` mot en spesifikasjon med et nytt view kalt `valueOf`, `toString` eller `constructor` avsluttet med `TypeError: oldView.fields is not iterable`, og et nytt felt kalt `constructor` ble meldt som `[DESTRUCTIVE] CHANGE_FIELD_TYPE Project.constructor ... from "undefined" to "string"`. Et deklarert felt `constructor` ble typet `constructor?: string | null`, manglet i `required` i OpenAPI, og viewet ga 500; kontrollfeltet `builder` ga 200.

**Forslag til endring.**
1. Legg to hjelpefunksjoner ved siden av `isRecord` i `packages/srv-format/src/validate.ts:27-29` (skissen under) og eksporter dem fra `index.ts`. Målet er ES2023, så `Object.hasOwn` finnes. `has()` snevrer ikke inn typen; bruk `own()` der verdien leses etterpå.
2. I `validate.ts`: bytt alle 20 `in`-testene med `has(...)`, og de 25 rene indeksoppslagene med `own(...)`: linje 373, 435, 705, 725, 887, 891, 895, 899, 905, 947, 1258, 1282, 1393, 1439, 1505, 1522, 1545, 1653, 1654, 1729, 1854, 1880, 1889, 1922 og 1988. Det holder ikke å rette `inferExprType` og `entities[vdef.from]`; da passerer fortsatt `where[].field`, `sort_by` og `target.by` med navnet `constructor`.
3. Gjør det samme i `packages/srv-format/src/diff.ts`: de 13 `in`-testene mellom linje 186 og 598 og oppslagene på linje 197, 272, 362 og 498.
4. Feltpolicy-oppslagene: bytt `fname in fieldPolicies` med `Object.hasOwn(fieldPolicies, fname)` i `packages/srv-codegen/src/emit-types.ts:24` og `:177` og `emit-openapi.ts:36` og `:138`, og les `fieldPolicies[col]` i `packages/srv-sql/src/guarded-cte.ts:115` bare når `Object.hasOwn(fieldPolicies, col)` er sann.
5. Resten er forsvar i dybden når validatoren er rettet: `emit-handlers.ts:20`, `emit-testing.ts:11` og `:29`, `util.ts:15`, `packages/srv-sql/src/ddl.ts:125` og `:195`, `guarded-cte.ts:344`, `evalOperand` (`packages/srv-sql/src/expr.ts:373-395`) og `getRuntimeValue` (`:31-49`), de åtte `in`-testene i `packages/srv-cli/src/test-auth.ts` (linje 107, 142, 157, 331, 720, 828, 850 og 880), og ruter-malen i `packages/srv-codegen/src/emit-router.ts` (linje 103, 163, 197, 268, 292, 303 og oppslagene `SRV_SPEC.views[viewName]` på 514 og `SRV_SPEC.commands[commandName]` på 561, se `blackbox-13`).
6. Regenerer alle eksemplene med `srv gen`. Utskriften fra `srv test-auth` endres ikke for spesifikasjoner uten slike navn.
7. Skjemaet og typene er uendret. Det som avvises etter endringen, er referanser til navn som ikke er deklarert, og de reglene finnes allerede; derfor regnes dette som feilretting og ikke som formatendring.

```ts
// packages/srv-format/src/validate.ts
export function has(obj: object | undefined | null, key: string): boolean {
  return obj !== undefined && obj !== null && Object.hasOwn(obj, key);
}
export function own<T>(obj: Record<string, T> | undefined | null, key: string): T | undefined {
  return has(obj, key) ? (obj as Record<string, T>)[key] : undefined;
}
```

**Regresjonstest.** I `packages/srv-format/test/format.test.ts`: for hvert av navnene `constructor`, `toString`, `valueOf` og `hasOwnProperty` legges navnet i `views.listItems.fields`, i `sort_by` og i en policy som `row.<navn>`, og testen krever samme feilkode som for kontrollnavnet `nonexistent`. `diffSpecs` med et nytt view kalt `valueOf` skal ikke kaste, og et nytt felt `constructor` skal meldes som nytt felt, ikke som typeendring. I `packages/srv-codegen/test/codegen.test.ts`: et deklarert, påkrevd felt `constructor` som er listet i et view, blir ikke valgfritt i `types.ts` og står i `required` i OpenAPI. I `packages/srv-sql/test/sql.test.ts`: spørringen fra `compileViewQuery` for det viewet kjører mot SQLite i minnet.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 til 4; tolv referanseposisjoner med hvert av navnene `constructor`, `toString`, `valueOf` og `hasOwnProperty` ble godtatt i 48 av 48 tilfeller før og gir samme feilkode som kontrollnavnet `nonexistent` i 48 av 48 etter, `diffSpecs` melder `VIEW_ADDED` for de tre viewnavnene og `ADD_FIELD` for feltet `constructor`, og et deklarert felt `constructor` blir påkrevd i `types.ts` og OpenAPI med 200 fra viewet; `gen/` for de sju eksemplene er uendret og 88 av 88 tester grønne. Punkt 5 er ikke prøvd.

<a name="fmt-4"></a>

### FMT-4: Feilkoder, portmetoder, `target.name`, invariantnavn og `exists`-alias navnesjekkes ikke

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** ja
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `format-4`, `emitters-3` (se også `spec-13`, `sql-18`)
- **Sted:** `packages/srv-format/src/validate.ts:1836-1846`, `:1771-1774`, `:1879`, `:1329-1350`, `:1112-1127`, `packages/srv-codegen/src/emit-types.ts:243-244`, `packages/srv-codegen/src/emit-handlers.ts:69`, `:86`

**Hva er galt.** Fem navneposisjoner har ingen navneregel i `validateSpec`, og emitterne setter dem rett inn som identifikatorer. Feilkoder blir klassenavn (`export class ${clsName} extends SrvDomainError`), portmetoder blir medlemmer i et interface, `target.name` blir en egenskap i handler-konteksten, invariantnavn blir en del av navnet på en `CHECK`-betingelse, og `exists`-alias blir SQL-alias. Resultatet er generert kode som ikke kompilerer, `srv gen` som kaster, eller et view som gir 500, etter at `srv check` har meldt 0 feil. En feilkode som er konstruert med vilje, gir TypeScript som kompilerer og kjører når `gen/types.ts` importeres.

**Når det slår til.** Navnene velges av den som skriver spesifikasjonen, og DSL-veien er like åpen som håndskrevet JSON, fordi `desugarService` kopierer feilkoder, portmetoder og `target.name` uendret. De sannsynlige uhellene (`task.not_found`, `quota-exceeded`) feiler høylytt i `tsc`. Kodekjøring krever en ondsinnet spesifikasjonsforfatter, som allerede styrer handlerne og spesifikasjonsfilen; derfor er alvorligheten satt ned fra høy til middels.

**Bevis.** Feilkoden `task.not_found` passerte `srv check` og ga `gen/types.ts(258,18): error TS1005: '{' expected`. Portmetoden `send-mail` ga `gen/handlers.ts(25,3)` TS1131, og `target.name` lik `the-task` ga `gen/handlers.ts(28,5)` TS1131. Invarianten `no-dash` passerte `srv check`, og `srv gen` avsluttet med `Unsafe SQL identifier: "chk_task_no-dash"`. Et `exists`-alias med anførselstegn og semikolon passerte `srv check` og ga 500 fra viewet, uten injeksjon, fordi `quoteIdent` kaster. En konstruert feilkode ga 0 feil fra `tsc` og ble kjørt ved import. Skjemaet avviser `target.name` og alias med mønster, men godtar de tre andre. Reglene under gir 0 brudd i de sju eksemplene (187 deklarasjoner av feilkoder, 11 portmetoder, 35 `target.name`, 40 invariantnavn og 77 alias).

**Forslag til endring.**
1. Feilkoder: i løkken over `cdef.errors` (`validate.ts:1837`), ved siden av statussjekken: `if (!PASCAL_CASE.test(errCode)) err("INVALID_ERROR_CODE", ...)`.
2. Portmetoder: i løkken over `portDef.methods` (`:1771`): `if (!CAMEL_CASE.test(mname)) err("INVALID_PORT_METHOD_NAME", ...)`.
3. Invarianter: i løkken over `edef.invariants` (`:1330`): `if (!SNAKE_CASE.test(iname)) err("INVALID_INVARIANT_NAME", ...)`.
4. `exists`-alias: foran `scope.aliases.has(expr.alias)` (`:1120`): kall `err("INVALID_EXISTS_ALIAS", ...)` og returner når aliaset ikke oppfyller `SNAKE_CASE` eller er en av de seks variabelrøttene (`VAR_ROOTS` fra [FMT-2](#fmt-2)). Skjemaet tillater innledende understrek, men de interne aliasene `_t`, `_tgt` og `_h<n>` begynner med understrek (`packages/srv-sql/src/expr.ts:269-292`), og aliaset `_t` gir feil resultat (se [FMT-15](#fmt-15)).
5. `target.name` (`:1879`): skjemaet har allerede mønsteret `^[a-z][a-z0-9_]*$`, så [FMT-1](#fmt-1) dekker dette (`the-task` gir da `STRUCT_INVALID_VALUE`). Uten [FMT-1](#fmt-1): `if (!SNAKE_CASE.test(cdef.target.name)) err("INVALID_TARGET_NAME", ...)`.
6. Uavhengig av validatoren: legg `assertTsIdent` (under) i `packages/srv-codegen/src/util.ts` og bruk den rundt `clsName` i `emit-types.ts:243`, rundt `mname` i `emit-handlers.ts:69` og rundt `cdef.target.name` i `emit-handlers.ts:86`. Da kan ikke et håndskrevet dokument sette inn kode i `gen/types.ts` selv om validatoren omgås.
7. Punkt 1 til 4 avviser dokumenter som skjemaet godtar, og endrer dermed det frosne formatet. Formatnøytralt alternativ: bruk `warn(...)` i punkt 1 til 4 og la punkt 6 og `quoteIdent` være den harde stopperen i `srv gen`.

```ts
// packages/srv-codegen/src/util.ts
export function assertTsIdent(kind: string, name: string): string {
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
    throw new Error(`Cannot generate code: ${kind} ${JSON.stringify(name)} is not a valid identifier.`);
  }
  return name;
}
```

**Regresjonstest.** I `packages/srv-format/test/format.test.ts`: en tabell over mutasjoner av `baseSpec()` og forventet kode: `commands.updateItem.errors["task.not_found"] = 404`, en port med metoden `send-mail`, `target.name = "the-task"`, en invariant kalt `no-dash`, og `exists`-alias `_t`, `row` og et alias med anførselstegn. I `packages/srv-codegen/test/codegen.test.ts`: `emitTypes` med en feilkode som inneholder `{`, kaster i stedet for å skrive nøkkelen som rå tekst i `types.ts`.

**Utprøvd.** Ja, i en kopi av repoet, oppå [FMT-1](#fmt-1) og [FMT-2](#fmt-2): punkt 1 til 4 og 6; ni mutasjoner av `examples/nexus-erp/dist/srv.json` (tre feilkoder, portmetoden `send-mail`, `target.name` lik `the-task`, invarianten `no-dash` og aliasene `_t`, `row` og ett med anførselstegn) blir alle avvist av `validateSpec`, der åtte passerte før (aliaset `row` ble allerede avvist som `UNKNOWN_FIELD`), og `emitTypes` og `emitHandlers` kalt uten validering kaster i stedet for å skrive ut navnet; `gen/` for de sju eksemplene er uendret og 88 av 88 tester grønne.

<a name="fmt-5"></a>

### FMT-5: Ingen kontroll av reserverte navn eller navnekollisjoner i `gen/types.ts`

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** ja
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-8`, `emitters-4` (se også `spec-5`, `spec-3`)
- **Sted:** `packages/srv-format/src/validate.ts:315-320`, `:1243-1300`, `:1537-1543`, `:1779-1784`, `packages/srv-codegen/src/emit-types.ts:59-119`, `:125`, `:130`, `:146-230`, `:243-255`, `packages/srv-spec/src/desugar.ts:137-142`

**Hva er galt.** Alle genererte typer deler ett navnerom i `gen/types.ts`: faste navn (`Role`, `Actor`, `PageInfo` og flere) og avledede navn (`<Entity>Row`, `<View>Item`, `<Command>Response`, `<Code>Error`, `<Event>Payload`). `validateSpec` og `desugarService` sjekker bare at navn er unike innenfor hver seksjon. En enum kalt `Role`, en type med samme navn som et avledet navn, en relasjon med samme navn som et felt, eller et view og en kommando med samme navn passerer derfor `srv build` og `srv check` med 0 advarsler. De fleste tilfellene feiler i `tsc`; view og kommando med samme navn kompilerer og gir en feil type.

**Når det slår til.** Ved helt vanlige navnevalg, også fra DSL-en. `Role` som enumnavn er sannsynlig i enhver app med roller.

**Bevis.** `enumType("Role")` ga `gen/types.ts(5,13): error TS2300: Duplicate identifier 'Role'`. Enumer kalt `ProjectRow`, `ProjectTasksItem`, `Actor`, `PageInfo` og `TaskCreatedPayload` ga TS2300, og `Array` ga `TS2315: Type 'Array' is not generic`. Feltet `assignee` ved siden av relasjonen `assignee` ga TS2300 og TS2717; feilkodene `Quota` og `QuotaError` ga TS2300; feilkoden `SrvDomain` ga 17 feil. Et view og en kommando som begge het `createTask`, ga 0 feil fra `tsc`, to sammenslåtte `interface CreateTaskResponse` (`gen/types.ts:143` og `:249`), TS2739 ved tilordning av et ekte kommandosvar, og to verktøy med navnet `createTask` i `mcp.json`. I de sju eksemplene er alle de 914 eksporterte navnene i `gen/types.ts` unike, ingen av de 46 typenavnene er reservert, ingen av 426 relasjonsnavn er lik et feltnavn, og ingen av 70 viewnavn er lik et kommandonavn.

**Forslag til endring.**
1. Regler i `validateSpec` som ikke avhenger av kodegeneratoren: et view og en kommando kan ikke ha samme navn (`OPERATION_NAME_COLLISION`, etter kommandoløkken, før `invalidation_map`-sjekken på linje 2051); en relasjon kan ikke ha samme navn som et felt på samme entitet (`RELATION_FIELD_NAME_COLLISION`, etter `INVALID_RELATION_NAME` på linje 1247, se `spec-5`); et typenavn kan ikke være et av de faste navnene `AuthMethod`, `ActorKind`, `Role`, `ActorRole`, `ClientId`, `Actor`, `AuthResult`, `PageInfo`, `ProblemDetails`, `SrvOptionRow`, `SrvDomainError`, `ChoiceSetKey` (`RESERVED_TYPE_NAME`, etter `INVALID_TYPE_NAME` på linje 318).
2. Kontroll i kodegeneratoren: legg `assertUniqueGeneratedNames(spec)` (under) i `packages/srv-codegen/src/util.ts` og kall den i `generateAll` (`packages/srv-codegen/src/generate.ts:18`) rett etter `validateSpec`-blokken. Den dekker alle navn `gen/types.ts` eksporterer, og de globale typene generert kode refererer til. Navnene i `gen/handlers.ts` (`<Command>Context`, `<Command>Handler` og portinterfacene) er ikke med; de kan bare kollidere med en enum som brukes i en portmetode (`emit-handlers.ts:20`) og kan legges i samme `Map`.
3. Punkt 1 avviser dokumenter som skjemaet godtar, og endrer dermed det frosne formatet. Formatnøytralt alternativ: bruk `warn(...)` i punkt 1; punkt 2 endrer ikke formatet og gir uansett en tydelig feil fra `srv gen` i stedet for `TS2300` i en generert fil.
4. Ulik status for samme feilkode, som `format-8` også nevner, er behandlet i [FMT-6](#fmt-6).

```ts
// packages/srv-codegen/src/util.ts
export const errorClassName = (code: string): string => (code.endsWith("Error") ? code : `${code}Error`);
const GLOBAL_TYPE_NAMES = ["Array", "Promise", "Partial", "Record", "Error"];

export function assertUniqueGeneratedNames(spec: SrvSpec): void {
  const seen = new Map<string, string>(GLOBAL_TYPE_NAMES.map((n) => [n, "a global type"]));
  const claim = (name: string, origin: string) => {
    const other = seen.get(name);
    if (other !== undefined && other !== origin) {
      throw new Error(`Cannot generate code: type name "${name}" is produced by both ${other} and ${origin}.`);
    }
    seen.set(name, origin);
  };
  const fixed = ["AuthMethod", "ActorKind", "Role", "ActorRole", "ClientId", "Actor", "AuthResult"];
  fixed.push("PageInfo", "ProblemDetails", "SrvOptionRow", "SrvDomainError", "ChoiceSetKey");
  for (const n of fixed) claim(n, "the generated core types");
  for (const t of Object.keys(spec.types ?? {})) claim(t, `enum type "${t}"`);
  for (const e of Object.keys(spec.entities)) claim(`${e}Row`, `entity "${e}"`);
  for (const v of Object.keys(spec.views)) {
    for (const suffix of ["Params", "Request", "Item", "Response"]) claim(`${pascalCase(v)}${suffix}`, `view "${v}"`);
  }
  for (const [c, cdef] of Object.entries(spec.commands)) {
    for (const suffix of ["Input", "Output", "Response"]) claim(`${pascalCase(c)}${suffix}`, `command "${c}"`);
    for (const code of Object.keys(cdef.errors)) claim(errorClassName(code), `error code "${code}"`);
  }
  for (const ev of Object.keys(spec.events ?? {})) claim(`${ev}Payload`, `event "${ev}"`);
}
```

**Regresjonstest.** I `packages/srv-codegen/test/codegen.test.ts`: `generateAll` kaster med begge opphav i meldingen for en enum kalt `ProjectRow`, feilkodene `Quota` og `QuotaError`, og en enum kalt `Array`. I `packages/srv-format/test/format.test.ts`: `baseSpec()` med en enum kalt `Role` gir `RESERVED_TYPE_NAME`, kommandoen omdøpt til `listItems` gir `OPERATION_NAME_COLLISION`, og et felt `owner` ved siden av relasjonen `owner` gir `RELATION_FIELD_NAME_COLLISION`. En positiv test krever at alle sju eksemplene passerer begge kontrollene.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 og 2; ti kollisjonstilfeller bygd på `examples/taskhub/dist/srv.json` passerte alle både `validateSpec` og `generateAll` før, og etterpå avvises fire av `validateSpec` (enumene `Role` og `PageInfo`, feltet `assignee` ved siden av relasjonen, view og kommando `createTask`) og seks stoppes av `generateAll` med begge opphav i meldingen (enumene `ProjectRow`, `ProjectTasksItem`, `TaskCreatedPayload` og `Array`, feilkodene `Quota` og `QuotaError`, feilkoden `SrvDomain`); de sju eksemplene passerer begge kontrollene med uendret `gen/`, og 88 av 88 tester er grønne.

<a name="fmt-6"></a>

### FMT-6: Samme feilkode med ulik status i to kommandoer gir feil HTTP-status

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `emitters-5` (se også `format-8`)
- **Sted:** `packages/srv-codegen/src/emit-types.ts:201`, `:232-246`, `packages/srv-codegen/src/emit-router.ts:882-918`

**Hva er galt.** `emitTypes` skriver én klasse per feilkode og låser statusen til den første kommandoen som deklarerer koden (`emittedErrors`; rekkefølgen er alfabetisk etter `desugarService`). Ruteren svarer med `err.httpStatus` fra instansen som ble kastet. En annen kommando som deklarerer samme kode med en annen status, svarer derfor med den første kommandoens status, i strid med sin egen `errors`-tabell og med den genererte OpenAPI-kontrakten. `srv check` gir ingen advarsel.

**Når det slår til.** Når samme kode har ulik status i to kommandoer og handleren kaster den genererte klassen. Feil som ruteren selv kaster (mål ikke funnet, versjonskonflikt), bruker `cmdDef.errors[...]` og får riktig status (`emit-router.ts:743` og `:801`). I de sju eksemplene er 34 koder deklarert i mer enn én kommando, alle med én status, så ingen eksempelapp er rammet.

**Bevis.** Med `AssigneeNotFound: 422` i `createTask` og `410` i `archiveTask`: `srv build` exit 0, `Check passed: 0 errors, 0 warning(s).`, `srv diff` meldte `Contract changes (0)`, og `tsc` ga exit 0. `gen/types.ts:244-246` inneholdt `super("AssigneeNotFound", 410, message)`, OpenAPI for `createTask` oppga 422, og et kall til `createTask` der handleren kastet klassen, ga HTTP 410.

**Forslag til endring.**
1. I `catch`-blokken i kommandopipelinen i `packages/srv-codegen/src/emit-router.ts:882-918`: slå opp statusen for kommandoen som kjører (`cmdDef` er i skop), og bruk den på alle tre stedene der `err.httpStatus` står i dag. Diffen under viser to av dem; det tredje er `updCol.add(err.httpStatus)` i `UPDATE "_srv_idempotency"`-setningen på linje 897, som blir `updCol.add(statusOf(err))`.
2. Koder ruteren selv kaster og som ikke står i `cmdDef.errors` (`Forbidden`, `InvalidOption`, `InvalidIdempotencyKey`), beholder statusen fra instansen.
3. I `validateSpec`: gi advarselen `ERROR_STATUS_CONFLICT` når en feilkode dukker opp med en annen status enn i en tidligere kommando. Advarselen endrer ikke formatet.
4. Regenerer alle eksemplene med `srv gen` (bare `gen/router.ts` endres). Utskriften fra `srv test-auth` endres ikke.

```diff
--- a/packages/srv-codegen/src/emit-router.ts
+++ b/packages/srv-codegen/src/emit-router.ts
@@ -882,2 +882,5 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
       } catch (err) {
+        // The status declared by the executing command wins over the one baked into the shared error class.
+        const statusOf = (e: SrvDomainError): number =>
+          Object.hasOwn(cmdDef.errors, e.code) ? (cmdDef.errors[e.code] ?? e.httpStatus) : e.httpStatus;
         if (claimedKey) {
@@ -888,3 +891,3 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
               title: err.code,
-              status: err.httpStatus,
+              status: statusOf(err),
               detail: err.message,
@@ -912,3 +915,3 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
         if (err instanceof SrvDomainError) {
-          return problemResponse(err.httpStatus, err.code, err.message, err.fieldErrors);
+          return problemResponse(statusOf(err), err.code, err.message, err.fieldErrors);
         }
--- a/packages/srv-format/src/validate.ts
+++ b/packages/srv-format/src/validate.ts
@@ -1778,2 +1778,3 @@ export function validateSpec(doc: unknown): ValidationResult {
   // Validate commands
+  const errorStatusSeen = new Map<string, { status: number; command: string }>();
   if (isRecord(spec.commands)) {
@@ -1844,2 +1845,12 @@ export function validateSpec(doc: unknown): ValidationResult {
           }
+          const first = errorStatusSeen.get(errCode);
+          if (first === undefined) {
+            errorStatusSeen.set(errCode, { status, command: cname });
+          } else if (first.status !== status) {
+            warn(
+              "ERROR_STATUS_CONFLICT",
+              `${p}.errors.${errCode}`,
+              `Error "${errCode}" has status ${String(status)} here but ${first.status} in command "${first.command}". Use one status per error code.`,
+            );
+          }
         }
```

**Regresjonstest.** I `packages/srv-format/test/format.test.ts`: `baseSpec()` med en ekstra kommando som deklarerer `ItemNotFound: 410`, gir advarselen `ERROR_STATUS_CONFLICT`. For ruteren trengs en liten fixture-app inne i arbeidsområdet (for eksempel `packages/srv-codegen/test/fixtures/error-status/`, slik at `@srv/sql` lar seg løse opp) som genereres med `writeGeneratedFiles` i `beforeAll` og kjøres gjennom `createTestHarness`: to kommandoer deklarerer samme kode med 422 og 410, begge handlerne kaster den genererte klassen, og testen krever 422 fra den ene og 410 fra den andre.

**Utprøvd.** Ja, i en kopi av repoet: diffen over og regenerering av eksemplene; i en kopi av taskhub med `AssigneeNotFound: 410` lagt til i `archiveTask` ga `createTask` HTTP 410 før og 422 etter når handleren kastet den genererte klassen, `srv check` gir advarselen `ERROR_STATUS_CONFLICT` for den spesifikasjonen og ingen for de sju eksemplene, der bare `gen/router.ts` endres; 88 av 88 tester grønne.

<a name="fmt-7"></a>

### FMT-7: `service.name`, `id` og `version` skrives rått inn i SQL-kommentaren øverst i DDL-en

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `format-3`, `sql-16`, `emitters-17`
- **Sted:** `packages/srv-sql/src/ddl.ts:215-221`, `packages/srv-format/src/validate.ts:217-225`, `packages/srv-codegen/src/emit-testing.ts:10`, `:46`

**Hva er galt.** `generateDDL` setter `spec.service.name`, `id` og `version` rett inn i en `--`-kommentar, og `validateSpec` krever bare at de er ikke-tomme strenger. Et linjeskift i en av verdiene avslutter kommentaren, og resten blir kjørbar SQL i `gen/schema.sql`, `gen/schema.sqlite.sql`, `gen/schema.postgres.sql` og i `SQLITE_DDL` i `gen/testing.ts`. Det bryter med at `dist/srv.json` beskrives som kodefri (`docs/API-DESIGN-RATIONALE.md:24`) og med «injection immunity» i `docs/LESSONS-LEARNED.md:95`. Resten av DDL-generatoren er trygg; overskriften er det eneste stedet tjenestemetadata settes inn uten koding.

**Når det slår til.** Den som skriver spesifikasjonen (DSL eller JSON), må legge et linjeskift i en av de tre verdiene, og SQL-en kjøres når skjemafilen brukes eller `createTestHarness` kalles. Det kan ikke utløses fra en forespørsel. Forfatteren styrer allerede hele skjemaet og kjører i DSL-veien vilkårlig kode ved bygging, så ingen tillitsgrense krysses; derfor er `format-3` satt ned fra høy til middels. `sql-16` og `emitters-17` beskriver samme feil og er satt opp fra lav til middels for å stemme med det.

**Bevis.** Med `service.name` satt til `"TaskHub\nCREATE TABLE pwned_v (x TEXT);\n--"`: `srv build` exit 0, `srv check` meldte `valid: true` med 0 advarsler, `srv diff --fail-on-security-review --fail-on-breaking` meldte 0 endringer og exit 0, og `srv gen` exit 0. Linje 2 i `gen/schema.sqlite.sql` var `CREATE TABLE`-setningen, og både `node:sqlite` på skjemafilen og `createTestHarness` opprettet tabellen `pwned_v`. `\r` i `service.id` og `\n` i `service.version` ble også godtatt. PostgreSQL-filen inneholdt samme linje, men ble ikke kjørt mot en server.

**Forslag til endring.**
1. I `generateDDL` (`packages/srv-sql/src/ddl.ts:215-221`): bytt kontrolltegn med mellomrom i de tre verdiene før de settes inn i `header` (diffen under). Bruk `\p{Cc}` med `u`-flagg; en tegnklasse som `[\x00-\x1f\x7f]` stoppes av `pnpm lint` (regelen `noControlCharactersInRegex` i Biome).
2. I tjenestesjekken i `validateSpec` (`packages/srv-format/src/validate.ts:217-225`): gi advarselen `SERVICE_CONTROL_CHARACTER` når `id`, `name` eller `version` inneholder et kontrolltegn. Som advarsel endrer den ikke formatet; som feil ville den avvist dokumenter skjemaet godtar.
3. Regenerer alle eksemplene med `srv gen`. Ingen av de 21 `service`-verdiene i de sju eksemplene inneholder kontrolltegn, så DDL-en deres blir uendret.

```diff
--- a/packages/srv-sql/src/ddl.ts
+++ b/packages/srv-sql/src/ddl.ts
@@ -216,6 +216,10 @@ export function generateDDL(spec: SrvSpec, dialect: SqlDialect): string {
   const stmts: string[] = [];
+  // Service metadata lands in a "--" line comment: a control character must not end the comment.
+  const commentText = (s: string) => s.replace(/\p{Cc}/gu, " ");
+  const { name, id, version } = spec.service;
+  const svc = `${commentText(name)} (${commentText(id)} v${commentText(version)})`;
   const header =
     dialect === "postgres"
-      ? `-- AUTO-GENERATED srv/1 PostgreSQL 18 DDL for ${spec.service.name} (${spec.service.id} v${spec.service.version})`
-      : `-- AUTO-GENERATED srv/1 SQLite DDL for ${spec.service.name} (${spec.service.id} v${spec.service.version})`;
+      ? `-- AUTO-GENERATED srv/1 PostgreSQL 18 DDL for ${svc}`
+      : `-- AUTO-GENERATED srv/1 SQLite DDL for ${svc}`;
   stmts.push(header);
--- a/packages/srv-format/src/validate.ts
+++ b/packages/srv-format/src/validate.ts
@@ -222,2 +222,8 @@ export function validateSpec(doc: unknown): ValidationResult {
         err("INVALID_SERVICE_FIELD", `$.service.${k}`, `service.${k} must be a non-empty string.`);
+      } else if (/\p{Cc}/u.test(spec.service[k])) {
+        warn(
+          "SERVICE_CONTROL_CHARACTER",
+          `$.service.${k}`,
+          `service.${k} contains a control character (for example a line break).`,
+        );
       }
```

**Regresjonstest.** I `packages/srv-sql/test/sql.test.ts`: en spesifikasjon med `service.name` lik strengen over gjennom `generateDDL` for både `sqlite` og `postgres`. Testen krever at hver linje som inneholder `pwned_v`, begynner med `--`, og at tabellen `pwned_v` ikke finnes i `sqlite_master` etter at SQLite-DDL-en er kjørt mot en database i minnet.

**Utprøvd.** Ja, i en kopi av repoet: diffen over; med `\n` i `service.name` og `version` og `\r` i `id` ga `validateSpec` 0 advarsler før, og SQLite-DDL-en opprettet tabellen `pwned_v`, mens den etterpå gir tre `SERVICE_CONTROL_CHARACTER`-advarsler, DDL-en for `sqlite` og `postgres` har ingen injisert linje utenfor kommentaren, og tabellen opprettes ikke; `gen/` for de sju eksemplene er uendret, 88 av 88 tester grønne og `pnpm lint` uten feil.

<a name="fmt-8"></a>

### FMT-8: Formatet tillater vilkårlig primærnøkkel og FK-mål, men kjøretiden hardkoder `id`

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** ja
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `format-12`
- **Sted:** `packages/srv-format/src/validate.ts:1230-1239`, `:576-597`, `:1256-1271`, `packages/srv-sql/src/expr.ts:296-299`, `packages/srv-sql/src/guarded-cte.ts:280`, `docs/SRV-1-SPEC.md:50-51`

**Hva er galt.** Både `validateSpec` og skjemaet godtar et hvilket som helst felt som primærnøkkel, en `references.field` som peker på et annet felt enn primærnøkkelen, og en `belongs_to`-relasjon der `target` er en annen entitet enn den FK-en refererer til. SQL-laget har kolonnen `id` hardkodet i join, paginering og `include` (på 20 linjer i `packages/srv-sql/src/guarded-cte.ts` og `expr.ts`). Slike dokumenter er gyldige, men kan ikke kjøres riktig. `docs/SRV-1-SPEC.md` omtaler `id` bare som et implisitt felt i DSL-en, så den som produserer JSON på annen måte, får ingen beskjed om begrensningen.

**Når det slår til.** Bare for JSON skrevet for hånd eller av et annet verktøy. DSL-en skriver alltid primærnøkkelen `id` og `references.field: "id"`. Tilfellet med FK til en annen unik kolonne er det verste, fordi det ikke feiler: en `exists` i en `permit` blir aldri sann, og en `exists` i en `forbid` ville etter samme logikk aldri slå til (det siste er ikke kjørt).

**Bevis.** En entitet med primærnøkkelen `code` passerte `srv check` og skjemaet, og viewet ga 500 (`no such column: _t.id`). `Task.project_slug` med referanse til `Project.slug`, brukt i `exists(project_by_slug, p.is_private == false)` med én matchende rad, ga 200 med `{"items":[]}`; samme vilkår gjennom den `id`-baserte relasjonen ga ett element. `srv check` godtok også en `belongs_to` med `target` `User` der FK-en refererer til `Project`, en FK uten `references`, og tabellnavnet `sqlite_master` (DDL-en feiler da med `object name reserved for internal use`). I de sju eksemplene heter primærnøkkelen `id` i alle 109 entiteter, alle 354 `references.field` er `id`, og alle 354 `belongs_to`-mål er lik FK-ens `references.entity`.

**Forslag til endring.**
1. I `validateSpec`, rett etter `const pkName = pkFields[0]?.[0];` (`validate.ts:1239`): `err("PRIMARY_KEY_MUST_BE_ID", ...)` når det er nøyaktig én primærnøkkel og den ikke heter `id`.
2. I `validateFieldMap`, som ny `else if`-gren foran `opts.requireEntityRefs`-grenen (`:587`): `err("REFERENCE_MUST_TARGET_ID", ...)` når `fdef.references.field` ikke er `id`.
3. I `belongs_to`-grenen, som nye `else if`-grener foran `on_delete`-sjekken (`:1265`): `err("BELONGS_TO_WITHOUT_REFERENCE", ...)` når FK-feltet mangler `references`, og `err("RELATION_TARGET_MISMATCH", ...)` når `fkField.references.entity` er ulik `rdef.target`.
4. Ved tabellnavnsjekken, som ny `else if`-gren foran `tableToEntity.has(edef.table)` (`:1217`): `err("RESERVED_TABLE_NAME", ...)` for navn som begynner med `sqlite_`.
5. Skriv begrensningene inn i `docs/SRV-1-SPEC.md` der systemfeltene beskrives (linje 50-51): referansekjøretiden krever at primærnøkkelen heter `id`, og at alle referanser peker på den.
6. Punkt 1 til 4 avviser dokumenter som skjemaet godtar, og endrer dermed det frosne formatet. Formatnøytralt alternativ: bruk `warn(...)` og gjennomfør punkt 5. Full støtte for andre nøkkelnavn i `packages/srv-sql` er en dag eller mer og anbefales ikke nå. Relasjonstypen `has_one` og `on_delete` med ukjent verdi, som også ble godtatt, dekkes av [FMT-1](#fmt-1).

**Regresjonstest.** I `packages/srv-format/test/format.test.ts`: fem mutasjoner av `baseSpec()` med forventet kode: primærnøkkelen i `Item` omdøpt til `code`; `owner_id.references.field` satt til `email`; relasjonen `owner` med `target: "Item"`; `owner_id` uten `references`; `Item.table` satt til `sqlite_master`. En positiv test krever at alle sju eksemplene gir 0 av disse kodene.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 til 4; fem mutasjoner av `examples/taskhub/dist/srv.json` (primærnøkkelen `code`, `references.field` lik `slug`, `belongs_to` med `target` `User`, FK uten `references` og tabellnavnet `sqlite_master`) ble alle godtatt før og gir nå hver sin feilkode, og de sju eksemplene gir fortsatt 0 feil; 88 av 88 tester grønne.

<a name="fmt-9"></a>

### FMT-9: `localeCompare` uten locale gjør rekkefølgen i generert kode maskinavhengig

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `emitters-7`
- **Sted:** `packages/srv-codegen/src/emit-types.ts:241`, `packages/srv-codegen/src/emit-clients.ts:7`, `:10`, `packages/srv-codegen/src/emit-openapi.ts:122`, `:235`, `packages/srv-codegen/src/emit-mcp.ts:13`, `:58`, `packages/srv-cli/src/test-auth.ts:735`, `:789`, `:896`

**Hva er galt.** Sju steder i emitterne og tre i `test-auth.ts` sorterer navn med `a.localeCompare(b)` uten locale. Rekkefølgen følger da prosessens locale, og samme spesifikasjon gir ulik `gen/` på to maskiner. `README.md:34` kaller emitterne deterministiske. Resten av kodebasen (`sortKeys` i `packages/srv-spec/src/desugar.ts` og `emit-views.ts`) bruker vanlig `.sort()`, som er uavhengig av locale.

**Når det slår til.** Når prosessens locale har egne sorteringsregler (norsk og dansk «aa», tsjekkisk «ch», ungarsk, estisk, litauisk) og spesifikasjonen har navn der disse reglene endrer rekkefølgen. C, POSIX, engelsk og svensk gir likt resultat. Bare rekkefølgen endres, ikke innholdet. En utvikler med norsk locale og CI på engelsk vil se falske diffs i `gen/`.

**Bevis.** Med viewene `aaTaskList` og `checkoutQueue` og feilkoden `AaLimitReached` ga `en_US` og `nb_NO` ulik `clients/admin.ts`, `clients/mobile.ts`, `clients/web.ts`, `contracts/openapi.json` og `types.ts`; `nb_NO` sorterer «aa» sist. De sju eksemplene ga identisk resultat under alle testede locale-innstillinger. Et snapshot skrevet under `en_US` ga «Snapshot matched» under `nb_NO`, så sorteringen i `test-auth.ts` har ingen synlig virkning i dag.

**Forslag til endring.**
1. Legg `export const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);` i `packages/srv-codegen/src/util.ts` og bruk den på de sju stedene i `emit-types.ts`, `emit-clients.ts`, `emit-openapi.ts` og `emit-mcp.ts`.
2. Legg samme funksjon lokalt i `packages/srv-cli/src/test-auth.ts` og bruk den på linje 735, 789 og 896.
3. Regenerer alle eksemplene med `srv gen`. Bare `examples/clinic-care` endres: viewene `listClinicalNotes` og `listClinicRooms` bytter plass i to klient-SDK-er og i `contracts/openapi.json`, fordi stor bokstav sorteres foran liten på kodeenheter. Vil du unngå den ene diffen, er `a.localeCompare(b, "en")` et alternativ, men det avhenger av ICU-versjonen i Node.
4. Eksisterende snapshot av auth-matrisen matcher fortsatt, fordi `diffSnapshots` sammenligner på nøkkel og ikke på rekkefølge. Nøkkelrekkefølgen i snapshot-filen for `clinic-care` endres først når noen skriver filen på nytt, og `AGENTS.md` krever at et menneske har sett matrise-diffen før `--update-snapshot` kjøres.

**Regresjonstest.** I `packages/srv-codegen/test/codegen.test.ts`: en spesifikasjon med viewene `listClinicalNotes` og `listClinicRooms`, der testen krever at `listClinicRooms` står først i `clients/web.ts` fra `generateAll`; den feiler i dag under engelsk locale. I tillegg en kildetest som leser `packages/srv-codegen/src/*.ts` og `packages/srv-cli/src/test-auth.ts` og krever at teksten `localeCompare(` ikke forekommer.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 og 2 og regenerering; spesifikasjonen med `aaTaskList` ga ulik `gen/` i fem filer under `en_US` og `nb_NO` før og identisk `gen/` etter, i eksemplene endres bare tre filer i `examples/clinic-care/gen/`, og `srv test-auth --snapshot` melder «Snapshot matched» for alle sju eksemplene; 88 av 88 tester grønne.

<a name="fmt-10"></a>

### FMT-10: Kryssreferanser i DSL-en er rene strenger, så `tsc` fanger ingen skrivefeil

- **Alvorlighet:** middels · **Omfang:** L · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `spec-8`
- **Sted:** `packages/srv-spec/src/builders.ts:30-101`, `:147-153`, `packages/srv-spec/src/policy.ts:46-47`, `packages/srv-spec/src/expr.ts:24-36`

**Hva er galt.** `entity()` er ikke generisk over feltnavnene, og alle kryssreferanser i DSL-en er `string`: `fields`, `where`, `sort_by` og `include` i views, indeksfelt, nøkler i feltpolicyer, `allow.owner(field)`, roller, klienter, `target.by`, `not_found_error`, `reads`, `writes` og `emits`. `tsc` godtar derfor en spesifikasjon full av skrivefeil. De oppdages først av `srv build`, og stedet oppgis i koordinatene til den ferdige JSON-en (`$.entities.Project.indexes[1].fields`, forskjøvet av syntetiserte indekser) i stedet for i kildefilen. Å sende entitetsobjektet i stedet for navnet gir ingen ekstra sikkerhet i dag. Alias-proxyen i `e.exists` er typet `Record<string, ExprIR>`, som tvinger frem `!` under `noUncheckedIndexedAccess`.

**Når det slår til.** Alltid i DSL-en, men sikkerhetsnettet virker: `srv build` avviste spesifikasjonen og pekte på hver plantet skrivefeil med forslag (én var skjult bak en annen feil på samme sted). Kostnaden er sen og mindre presis tilbakemelding, ikke feil oppførsel. Unntakene er skrivefeil i variabelroten ([FMT-2](#fmt-2)) og ukjente nøkler ([FMT-12](#fmt-12)), som ingenting fanger.

**Bevis.** En spesifikasjon med 28 plantede skrivefeil ga `tsc` exit 0 og `Validation failed with 32 error(s)` fra `srv build`. I eksemplene er `from` en streng i 37 av 70 views, målet for `rel.hasMany` en streng i 72 av 72 tilfeller og `f.ref` en streng i 214 av 402. `s.user_id!` står i `examples/campus-lms/spec/service.spec.ts:239` og `m.user_id!` i `examples/ledger-vault/spec/service.spec.ts:17`, og `noNonNullAssertion` er slått av i `biome.json:28`.

**Forslag til endring.**
1. I `packages/srv-spec/src/builders.ts`: legg til `TypedEntity<F>` og gjør `entity()` og `view()` generiske som i diffen under. `EntityInput` forblir ikke-generisk, så `desugar.ts` og `ServiceDefinition.entities` trenger ingen endring. Dette første trinnet er noen timer.
2. Views med `from` som streng forblir utypet. Flytt eksemplene gradvis til å sende entitetsobjektet (37 av 70 views bruker streng i dag).
3. Fortsett med samme mønster, ett trinn om gangen: `target.by` som nøkkel i `input`, `not_found_error` og `conflict_error` som nøkler i `errors`, `include` som relasjonsnavn, og alias-proxyen typet fra feltene i den relaterte entiteten, slik at `!` forsvinner. Det er disse trinnene som gjør helheten til en dag eller mer.
4. `srv.json` er uendret, og `validateSpec` beholdes som sikkerhetsnett. En spesifikasjon som sender en beregnet `string[]` som `fields` sammen med et entitetsobjekt, må legge til `as const`; ingen av de sju eksemplene gjør det.

```diff
--- a/packages/srv-spec/src/builders.ts
+++ b/packages/srv-spec/src/builders.ts
@@ -146,7 +146,31 @@ export function enumType(name: string, values: string[]): EnumTypeInput {
 
-export function entity(name: string, def: Omit<EntityInput, "__kind" | "name">): EntityInput {
-  return { __kind: "entity", name, ...def };
-}
-
-export function view(name: string, def: Omit<ViewInput, "__kind" | "name">): ViewInput {
+type FieldMap = Record<string, FieldBuilder>;
+type SystemField = "id" | "created_at" | "updated_at" | "version" | "created_by_id";
+export interface TypedEntity<F extends FieldMap> extends EntityInput {
+  readonly fields: F;
+}
+type FieldName<E> = E extends TypedEntity<infer F> ? (keyof F & string) | SystemField : string;
+
+type EntityArgs<F extends FieldMap> = Omit<
+  EntityInput,
+  "__kind" | "name" | "fields" | "indexes" | "visibility"
+> & {
+  fields: F;
+  indexes?: Array<{ fields: Array<NoInfer<keyof F & string> | SystemField>; unique?: boolean }>;
+  visibility: { row: PolicyInput; fields?: { [K in NoInfer<keyof F & string>]?: PolicyInput } };
+};
+export function entity<const F extends FieldMap>(name: string, def: EntityArgs<F>): TypedEntity<F> {
+  return { __kind: "entity", name, ...def } as TypedEntity<F>;
+}
+
+type ViewArgs<E extends EntityInput | string> = Omit<
+  ViewInput,
+  "__kind" | "name" | "from" | "fields" | "sort_by" | "where"
+> & {
+  from: E;
+  fields: Array<FieldName<E>>;
+  sort_by?: Array<FieldName<E>>;
+  where?: Array<Omit<ViewWhereInput, "field"> & { field: FieldName<E> }>;
+};
+export function view<E extends EntityInput | string>(name: string, def: ViewArgs<E>): ViewInput {
   return { __kind: "view", name, ...def };
```

**Regresjonstest.** Vitest typesjekker ikke, og testfilene er utelatt fra `tsconfig`, så typetesten må kjøres av `tsc`: legg `packages/srv-spec/test/types/typos.spec.ts` med én `// @ts-expect-error` foran hver plantet skrivefeil (indeksfelt, feltpolicy-nøkkel, `fields`, `sort_by`, `where[].field`) og en `tsconfig.typetest.json` som inkluderer filen, og utvid `typecheck`-skriptet i `packages/srv-spec/package.json` til også å kjøre `tsc -p tsconfig.typetest.json --noEmit`. Forsvinner en av feilene, feiler `tsc` på den ubrukte `@ts-expect-error`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 (diffen over); en prøvespesifikasjon med fem plantede skrivefeil (indeksfelt, feltpolicy-nøkkel, `where[].field`, `fields` og `sort_by`) gir fem feil fra `tsc`, fire TS2820 med forslag til riktig navn og én TS2353 for nøkkelen i feltpolicyen, et view med `from` som streng forblir utypet, og de sju eksempelspesifikasjonene typesjekker uendret og bygger identisk `dist/srv.json`; 88 av 88 tester grønne. Punkt 3 er ikke prøvd.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="fmt-11"></a>FMT-11 | `emitters-14` | `seedUser` i `gen/testing.ts` har tabellnavnet `"user"` hardkodet (`packages/srv-codegen/src/emit-testing.ts:32`), så en eksplisitt `User`-entitet med `table: "accounts"` gir `no such table: user`; bare testhjelperen er rammet. | I `emitTesting`: sett inn `quoteIdent(spec.entities.User?.table ?? "user")` (importert fra `@srv/sql`) i malen i stedet for den faste strengen, legg til et tilfelle med `table`-overstyring i `packages/srv-codegen/test/codegen.test.ts`, og regenerer alle eksemplene med `srv gen`. Prøvd i en kopi av repoet: malen skriver da `INSERT INTO "accounts"`, og `gen/` for de sju eksemplene er uendret. | S |
| <a name="fmt-12"></a>FMT-12 | `spec-16` | `desugarService` har ingen formkontroll: en entitet uten `visibility` gir `Build failed: Cannot read properties of undefined (reading 'fields')` uten entitetsnavn, en ukjent nøkkel som `row_scop` i `view()` droppes stille, et view uten `access` bygges som avvis-alt uten advarsel, og et unntak under import av spesifikasjonen fanges ikke av `runBuild`. | Legg en `assertShape(kind, name, def, required, known)` øverst i `desugarService` (`packages/srv-spec/src/desugar.ts:132-143`) som kaster meldinger med navn og forslag til riktig nøkkel, og flytt `await import(url)` i `runBuild` (`packages/srv-cli/src/commands.ts:157-158`) inn i den eksisterende `try/catch`. Advarselen for tom `permit` ligger i [FMT-16](#fmt-16). | M |
| <a name="fmt-13"></a>FMT-13 | `format-15` | Diagnosene har småfeil: `didYouMean` godtar avstand 3 uansett lengde (`foo` gir forslaget `id`, `ios` gir `web`, `text` gir `int`), stier til listeelementer mangler indeks, `UNKNOWN_INCLUDE_SORT_FIELD` brukes også for «ikke en liste» og ugyldig `dir`, og to meldinger skriver sti eller tabellnavn der entitetsnavnet skulle stått. | I `packages/srv-format/src/validate.ts`: bytt terskelen `bestDist <= 3` i `didYouMean` (`:70`) med `bestDist <= Math.max(1, Math.ceil(normInput.length / 3))`, legg indeks på stiene ved `:1566-1572` og `:1641-1648`, gi `:1493` og `:1513` egne koder, og bruk entitetsnavnet i meldingene ved `:563-567` og `:812-815`. Terskelen er prøvd i en kopi av repoet: `foo`, `ios` og `text` gir da ingen forslag, mens `titel`, `asignee_id` og `admn` fortsatt får riktig forslag, og alle 88 tester er grønne. | S |
| <a name="fmt-14"></a>FMT-14 | `format-16` | `validateSpec` er én funksjon på 1 927 linjer med 17 nestede closures og delt tilstand, og de 148 diagnosekodene finnes bare som strengliteraler; reglene kan ikke testes eller listes enkeltvis. | Gjennomfør [FMT-1](#fmt-1) først, del deretter `packages/srv-format/src/validate.ts` i én modul per seksjon med et eksplisitt kontekstobjekt, og eksporter en tabell `DIAGNOSTIC_CODES` med en test som krever at hver kode i kildeteksten står i tabellen. | L |
| <a name="fmt-15"></a>FMT-15 | `sql-18` | Kompilator-API-et validerer ikke `extra_where`: en operator som `constructor` slås opp i `OP_SQL` og gir SQL-syntaksfeil, feltnavn sjekkes med `in`, `limit` lik 2,5 gir `datatype mismatch`, og `exists`-aliaset `_t` validerer, men gir et medlem tom liste i stedet for `["o1"]`; alt feiler lukket eller kaster, og ingenting kan nås fra en forespørsel. | I `compileViewQuery` i `packages/srv-sql/src/guarded-cte.ts`: kast en tydelig feil når `Object.hasOwn(OP_SQL, op)` er usann (linje 339 og 371), bruk `Object.hasOwn(entity.fields, ew.field)` på linje 344 og avvis `limit` som ikke er et heltall; aliasregelen ligger i [FMT-4](#fmt-4) punkt 4. | S |
| <a name="fmt-16"></a>FMT-16 | – | Advarselen `EMPTY_PERMIT_POLICY` gis bare for radpolicyen til en entitet (`packages/srv-format/src/validate.ts:1363`). En tom `permit` i en feltpolicy, i `access` eller `row_scope` på et view eller i `access` på en kommando betyr avvis-alt uten noen diagnose; en spesifikasjon med tre slike policyer ga én advarsel. Det feiler lukket, så dette er en felle for den som skriver spesifikasjonen, ikke en eksponering. | Send `true` som fjerde argument til `validatePolicy` også på linje 1379, 1590, 1620 og 1964, og gjør meldingen i `validatePolicy` (`:1169-1195`) nøytral, for den sier i dag at ingen rader blir synlige. Det er en ny advarsel og endrer ikke formatet. Prøvd i en kopi av repoet: alle fire stedene gir da advarselen, de sju eksemplene gir fortsatt 0 advarsler, og alle 88 tester er grønne. | S |
| <a name="fmt-17"></a>FMT-17 | – | `README.md:54` og `AGENTS.md:36` sier at klienter av typen `agent`, `service` og `anonymous` krever eksplisitt opt-in, men `validateSpec` advarer bare for agenter (`AGENT_DEFAULT_EXPOSED`, `packages/srv-format/src/validate.ts:271-277`). En `service`- eller `anonymous`-klient med `default_exposed: true` tas stille med i alle views og kommandoer som utelater `clients` (`packages/srv-spec/src/desugar.ts:159-161`); ingen av de sju eksemplene har en slik klient. | Legg en tilsvarende advarsel (for eksempel `NON_USER_CLIENT_DEFAULT_EXPOSED`) rett etter `AGENT_DEFAULT_EXPOSED` for `actor_kind` lik `service` eller `anonymous` med `default_exposed: true`. Advarselen endrer ikke formatet. Prøvd i en kopi av repoet: begge klienttypene gir advarselen, de sju eksemplene gir 0 advarsler, og alle 88 tester er grønne. | S |

## Generert router, inputvalidering og HTTP-lag

Kjernen i den genererte ruteren holdt i alle forsøk: klientlisten (`clients`) på views og kommandoer, rollesjekken ved endring av options, og `try/catch`-grenene for views og kommandoer (en JSON-kropp nestet 2 000 000 nivåer og en `authenticate()` som kaster, ga begge et rent 500-svar uten at serveren gikk ned). Kommandoer med `idempotency: "required"` avviser forespørsler uten `Idempotency-Key` med 400, og de genererte handler-typene stopper feilformede `ctx.emit`-payloader ved kompilering. Det som ikke holder, ligger rundt denne kjernen: `fetch()` kan avvise i stedet for å svare ([HTTP-1](#http-1)), og valideringen i steg 4 er løsere enn typene og kontraktene sier ([HTTP-3](#http-3), [HTTP-4](#http-4), [HTTP-8](#http-8)). Options-endepunktene står utenfor klientmodellen ([HTTP-5](#http-5)), og ruteren har verken logging eller HTTP-herding ([HTTP-9](#http-9) til [HTTP-11](#http-11)). [HTTP-1](#http-1) og [HTTP-3](#http-3) betyr mest: den første lar én uautentisert forespørsel stoppe eksempelserverne, den andre gir stille feil rekkefølge og feil filtrering for gyldig input.

<a name="http-1"></a>

### HTTP-1: `fetch()` i generert router kan avvise i stedet for å svare, og serverprosessen dør

- **Alvorlighet:** høy · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-2`, `blackbox-3`; se også `runtime-14`, `emitters-2`, `blackbox-13`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:320-324`, `packages/srv-codegen/src/emit-router.ts:326-491`, `packages/srv-codegen/src/emit-router.ts:496-512`, `packages/srv-codegen/src/emit-router.ts:560` (generert: `examples/taskhub/gen/router.ts:313`, `:342`, `:505`, `:553`)

**Hva er galt.** `createServer(config).fetch(req)` skal alltid gi en `Response`, men tre steder kan løftet avvises. `decodeURIComponent` på view-, kommando- og options-navnet står utenfor `try`-blokkene og kaster `URIError` ved ugyldig prosentkoding. `handleSystemOptions` har ingen `try/catch`, så en databasefeil eller en `authenticate()` som kaster, går rett ut. `canManageChoiceSet` slår opp `SRV_SPEC.choice_sets?.[setKey]` uten egen-nøkkel-sjekk, så `__proto__` og `constructor` gir `Object.prototype`, og `managed_by_roles.includes` kaster `TypeError`. De tre node:http-broene i eksemplene venter på `server.fetch()` uten `try/catch` (se [HTTP-9](#http-9)), så avvisningen blir en ubehandlet feil og Node avslutter med kode 1.

**Når det slår til.** Feilen i ruteren finnes i alle genererte apper. Prosessen dør bare når vertskoden venter på `fetch()` uten feilhåndtering, slik de tre eksempelbroene gjør. Prosentkoding-varianten på `/v1/views/` og `/v1/commands/` krever ingen innlogging; options-variantene krever en hvilken som helst gyldig innlogging (også viewer og MCP-agentens API-nøkkel). På PostgreSQL kan enhver innlogget bruker, uten forvalterrolle, utløse avvisningen med `POST /v1/system/options/update` eller `/archive` og en `id` som ikke er en UUID, fordi `SELECT` på `id` kjøres før rollesjekken (`emit-router.ts:417-423`, `:472-478`). `GET /v1/views/%E0%A4%A` er et ufarlig 404; bare `POST` når dekodingen. Med standardverdien `DB_PATH=:memory:` mister taskhub i tillegg alle data når prosessen dør.

**Bevis.** Mot en kjørende taskhub-server, med ny server for hvert forsøk: `POST /v1/views/%E0%A4%A` og `POST /v1/commands/%E0%A4%A` uten innlogging ga tomt svar og prosessavslutning med kode 1 (`URIError: URI malformed`). `GET /v1/system/options/%E0%A4%A` som viewer ga det samme (uten innlogging: 401, serveren lever). `POST /v1/system/options/create` med `set_key: "__proto__"` som viewer og `reorder` med `set_key: "constructor"` med agentens API-nøkkel ga prosessavslutning med `TypeError: Cannot read properties of undefined (reading 'includes')`. Kontrollen `POST /v1/views/nope` ga 401 og serveren levde. På PostgreSQL 16 ga `options update` og `options archive` med `id: "nope"` som vanlig member en avvist `fetch()` med `22P02 invalid input syntax for type uuid`. Reproduksjon uten HTTP-server (krever `pnpm -r build`, fordi `dist/` ikke er sjekket inn; slett skriptet etterpå, ellers feiler `pnpm lint` på det):

```js
// lagres som examples/taskhub/repro-fetch.mjs og kjøres med: node examples/taskhub/repro-fetch.mjs
import { createTestHarness } from "./dist/gen/testing.js";
const h = await createTestHarness({ handlers: {} });
const viewer = JSON.stringify({ actor: { id: "u1", role: "viewer", kind: "user" }, clientId: "web", authMethod: "session" });
const tries = [
  ["POST", "/v1/views/%E0%A4%A", {}],
  ["POST", "/v1/commands/%E0%A4%A", {}],
  ["POST", "/v1/system/options/create", { "x-srv-test-auth": viewer }, '{"set_key":"__proto__","key":"k","label":"l"}'],
];
for (const [method, path, headers, body] of tries) {
  await h.fetch(`http://srv.test${path}`, { method, headers, body }).then(
    (r) => console.log(path, r.status),
    (e) => console.log(path, "fetch() avviste:", String(e)),
  );
}
```

Utskriften er `fetch() avviste: URIError: URI malformed` for de to første og `fetch() avviste: TypeError: Cannot read properties of undefined (reading 'includes')` for den tredje.

**Forslag til endring.**
1. I malen i `packages/srv-codegen/src/emit-router.ts` (`createServer`, linje 493-925): gi dagens `fetch`-funksjon navnet `route`, og la `fetch` være en tynn innpakning med `try/catch` som alltid returnerer en `Response`: 400 for `URIError`, `SrvDomainError` som i dag, deretter `mapDbError`, ellers 500. Da dekkes `new URL(...)`, de tre `decodeURIComponent`-kallene og hele `handleSystemOptions` av samme nett.
2. Legg til hjelperen `own()` (se diffen) og bruk den i alle oppslag med navn som kommer fra forespørselen: `SRV_SPEC.choice_sets?.[setKey]` (linje 321, 350, 390, 449), `SRV_SPEC.views[viewName]` (linje 514), `SRV_SPEC.commands[commandName]` (linje 561) og `SRV_SPEC.clients[auth.clientId]` (linje 339, 519, 573). I `packages/srv-codegen/src/emit-views.ts:194` skrives `Object.hasOwn(SRV_SPEC.views, viewName) ? SRV_SPEC.views[viewName] : undefined` direkte, fordi generert `views.ts` ikke kan importere fra `router.ts`. Da gir `__proto__` og `constructor` 404 i stedet for `TypeError` eller 500.
3. Kall loggekroken fra [HTTP-10](#http-10) i 500-grenen når den finnes.
4. Skriv i `docs/AUTHORING-GUIDE.md` avsnitt 7 at `fetch()` aldri avviser, slik at vertskode kan stole på det.
5. Regenerer alle eksemplene med `srv gen`. Malen er en template-streng, så backticks og `${` i ny kode må escapes som i resten av filen.

Diffen viser de tre hunkene som ikke er rene oppslagsbytter; resten er byttene i punkt 2.

```diff
--- a/packages/srv-codegen/src/emit-router.ts
+++ b/packages/srv-codegen/src/emit-router.ts
@@ -317,8 +317,12 @@ function makeReadWriteRepo(
   };
 }
 
+function own<T>(map: Record<string, T> | undefined, key: string): T | undefined {
+  return map !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;
+}
+
 function canManageChoiceSet(setKey: string, role: string): boolean {
-  const cs = SRV_SPEC.choice_sets?.[setKey];
+  const cs = own(SRV_SPEC.choice_sets, setKey);
   if (!cs) return false;
   return cs.managed_by_roles.includes(role);
 }
@@ -493,7 +497,7 @@ async function handleSystemOptions(
 export function createServer(config: ServerConfig): { fetch(req: Request): Promise<Response> } {
   const { db, authenticate, handlers } = config;
 
-  const fetch = async (req: Request): Promise<Response> => {
+  const route = async (req: Request): Promise<Response> => {
     const url = new URL(req.url, "http://localhost");
 
     // Health check
@@ -921,6 +925,24 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
     return problemResponse(404, "NotFound", \`Route not found: \${req.method} \${url.pathname}\`);
   };
 
+  // fetch() never rejects: anything route() throws becomes a problem response.
+  const fetch = async (req: Request): Promise<Response> => {
+    try {
+      return await route(req);
+    } catch (err) {
+      if (err instanceof URIError) {
+        return problemResponse(400, "BadRequest", "Malformed percent-encoding in request path.");
+      }
+      if (err instanceof SrvDomainError) {
+        return problemResponse(err.httpStatus, err.code, err.message, err.fieldErrors);
+      }
+      return (
+        mapDbError(err) ??
+        problemResponse(500, "InternalError", "An unexpected internal error occurred.")
+      );
+    }
+  };
+
   return { fetch };
 }
```

**Regresjonstest.** I `examples/taskhub/test/taskhub.e2e.test.ts`: opprett `createTestHarness` og send en liste forespørsler gjennom `harness.fetch`: `POST /v1/views/%E0%A4%A`, `POST /v1/commands/%E0%A4%A`, `GET /v1/system/options/%E0%A4%A` som viewer, `POST /v1/system/options/create` med `set_key` lik `__proto__` og `constructor`, og `POST /v1/views/__proto__` og `POST /v1/commands/constructor` som member. Testen krever at hvert kall løser til en `Response` med status 400 eller 404, aldri 500 og aldri en avvisning. Legg til ett tilfelle som bygger `createServer` fra `gen/router.ts` direkte med en `authenticate` som kaster, og krever en `Response` med status 500 for `POST /v1/system/options/create`.

**Utprøvd.** Ja, i en kopi av repoet: `own()` i ni oppslag og innpakningen rundt `route` i `emit-router.ts`, `Object.hasOwn` i `emit-views.ts:194` (33 linjer lagt til, 11 fjernet), alle eksemplene regenerert; reproduksjonen over gir 400, 400 og 404 i stedet for tre avvisninger, `__proto__` og `constructor` som view-, kommando- og valgsettnavn gir 404, og en `authenticate()` som kaster, gir 500 også på options-endepunktet; 88 av 88 tester grønne.

<a name="http-2"></a>

### HTTP-2: `on_not_found: "forbid"` skjuler ikke om målet finnes: 403-teksten er forskjellig

- **Alvorlighet:** høy · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-3`; se også `blackbox-15`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:739-742`, `packages/srv-codegen/src/emit-router.ts:784-790` (generert: `examples/taskhub/gen/router.ts:734`, `:778-782`), `docs/API-DESIGN-RATIONALE.md:66`

**Hva er galt.** Med `target.on_not_found: "forbid"` skal et manglende mål og et mål aktøren ikke har tilgang til, gi samme svar. Statuskoden er lik (403), men `detail` er `Access denied.` når målet mangler og `Actor is not allowed to execute command "<navn>".` når det finnes. En innringer som leser svarkroppen, kan dermed avgjøre om en post finnes. Dokumentasjonen lover det motsatte (`docs/API-DESIGN-RATIONALE.md:66`).

**Når det slår til.** Alle kommandoer med `on_not_found: "forbid"` der innringeren passerer klientlisten og inputvalideringen, men ikke `command.access`. Det er mest nyttig for en angriper når målet slås opp med naturlig nøkkel via `target.field` (for eksempel `approveTransfer` i ledger-vault, som bruker `reference_code`); UUIDv7-id-er er vanskeligere å gjette. Alternativet brukes 13 steder i eksemplene: clinic-care 4, ledger-vault 4, nexus-erp 4 og campus-lms 1.

**Bevis.** Mot uendret clinic-care gjennom den genererte testharnessen: pasient B mot pasient A sin post ga 403 med `"detail":"Actor is not allowed to execute command \"updatePatientInsurance\"."`, og pasient B mot en id som ikke finnes ga 403 med `"detail":"Access denied."`. De eksisterende testene (`examples/clinic-care/test/clinic-care.e2e.test.ts:515-536` og `examples/nexus-erp/test/nexus-erp.e2e.test.ts:556-565`) sjekker bare statuskoden, og derfor har forskjellen passert. Reproduksjon (krever `pnpm -r build`; slett skriptet etterpå, ellers feiler `pnpm lint` på det):

```js
// lagres som examples/clinic-care/repro-forbid.mjs og kjøres med: node examples/clinic-care/repro-forbid.mjs
import { createTestHarness } from "./dist/gen/testing.js";
const h = await createTestHarness({ handlers: {}, ports: {} });
const a = await h.seedUser({ email: "a@x.test", name: "A", full_name: "A", role: "patient" });
const b = await h.seedUser({ email: "b@x.test", name: "B", full_name: "B", role: "patient" });
const now = new Date().toISOString();
await h.db.execute(
  `INSERT INTO "patient" (id, created_at, updated_at, created_by_id, user_id, mrn, date_of_birth) VALUES ('pat-a', ?, ?, ?, ?, 'MRN-1', '1990-01-01')`,
  [now, now, a.id, a.id],
);
const asB = h.asActor({ id: b.id, role: "patient", clientId: "patient_mobile" });
for (const patient_id of ["pat-a", "finnes-ikke"]) {
  const r = await asB.command("updatePatientInsurance", { patient_id, expected_version: 1, insurance_provider: "X", insurance_member_id: "Y" });
  console.log(patient_id, r.status, r.body.detail);
}
```

Utskriften er `pat-a 403 Actor is not allowed to execute command "updatePatientInsurance".` og `finnes-ikke 403 Access denied.`.

**Forslag til endring.**
1. I malen i `packages/srv-codegen/src/emit-router.ts`: definer én fabrikk, `forbidden()`, i kommandogrenen rett etter oppslaget av `cmdDef` (linje 561-564).
2. Bruk `throw forbidden()` både i grenen for manglende mål (linje 741) og i steg 8 (linje 784-790), slik at de to svarene er byte-identiske.
3. Regenerer alle eksemplene med `srv gen`. Snapshotene fra `srv test-auth` påvirkes ikke; verktøyet kjører ikke den genererte ruteren.

```diff
--- a/packages/srv-codegen/src/emit-router.ts
+++ b/packages/srv-codegen/src/emit-router.ts
@@ -563,6 +563,15 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
         return problemResponse(404, "CommandNotFound", \`Command "\${commandName}" does not exist.\`);
       }
 
+      // One Forbidden for "not allowed" and for a missing target with on_not_found: "forbid",
+      // so the two responses are byte-identical.
+      const forbidden = () =>
+        new SrvDomainError(
+          "Forbidden",
+          403,
+          \`Actor is not allowed to execute command "\${commandName}".\`,
+        );
+
       let claimedKey: string | null = null;
       let actorIdForKey = "anonymous";
 
@@ -738,7 +747,7 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
             );
             if (!targetRows[0]) {
               if (cmdDef.target.on_not_found === "forbid") {
-                throw new SrvDomainError("Forbidden", 403, "Access denied.");
+                throw forbidden();
               }
               const status = cmdDef.errors[cmdDef.target.not_found_error] ?? 404;
               throw new SrvDomainError(
@@ -781,13 +790,7 @@ export function createServer(config: ServerConfig): { fetch(req: Request): Promi
                   : undefined,
             });
           }
-          if (!allowed) {
-            throw new SrvDomainError(
-              "Forbidden",
-              403,
-              \`Actor is not allowed to execute command "\${commandName}".\`,
-            );
-          }
+          if (!allowed) throw forbidden();
 
           // Step 9: Optimistic lock check (only for authorized callers!)
           if (cmdDef.target?.optimistic_lock_param && targetEntity && targetRow) {
```

Tidsforskjell mellom de to grenene er ikke målt og kan gjenstå som en svakere kanal.

**Regresjonstest.** Utvid testen i `examples/clinic-care/test/clinic-care.e2e.test.ts:515-560`: den oppretter allerede pasient A (`regA`) og kjører `updatePatientInsurance` som pasient B mot A sin id. Kjør samme kommando som pasient B mot `generateUuidV7()`, og krev `expect(finnes.status).toBe(403)` og `expect(finnes.body).toEqual(mangler.body)`. Gjør det samme for `approveLeaveRequest` i `examples/nexus-erp/test/nexus-erp.e2e.test.ts` ved linje 556.

**Utprøvd.** Ja, i en kopi av repoet: diffen over (11 linjer lagt til, 8 fjernet), alle eksemplene regenerert; reproduksjonen gir samme `detail` for begge id-ene, og svarkropp og headere er byte-identiske; 88 av 88 tester grønne.

<a name="http-3"></a>

### HTTP-3: Tidsstempler lagres slik de kom, så sortering og filtre blir feil på SQLite

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `emitters-1`, `sql-8`; se også `runtime-11`, `sql-20`
- **Sted:** `packages/srv-codegen/src/emit-views.ts:81-85`, `packages/srv-sql/src/ddl.ts:124-159`, `packages/srv-sql/src/guarded-cte.ts:197-199`, `packages/srv-sql/src/guarded-cte.ts:339`, `packages/srv-sql/src/adapter.ts:40-46`, `examples/clinic-care/src/handlers/scheduleAppointment.ts:57-58`

**Hva er galt.** Den genererte valideringen godtar en `timestamp` når `Date.parse` ikke gir `NaN`, og sender strengen videre uendret. På SQLite er kolonnen `TEXT`, så `ORDER BY`, `gte`/`lt`-filtre, keyset-markører og `CHECK`-invarianter sammenligner strenger. Et gyldig RFC 3339-tidsstempel med annen sone enn `Z` havner på feil plass, og verdier som `"2027"`, `"Jan 5 2027"` og `"2027-01-20T01:00"` (det et HTML-felt av typen `datetime-local` leverer, uten sone) godtas selv om feilmeldingen sier «valid ISO timestamp» og OpenAPI deklarerer `format: date-time`. PostgreSQL (`TIMESTAMPTZ`) gir riktig svar for samme data, så de to dialektene returnerer forskjellige rader og forskjellig rekkefølge. Funnet `sql-8` var opprinnelig satt til middels og ble oppjustert til høy i verifiseringen, fordi resultatet er stille feil for gyldig input.

**Når det slår til.** SQLite-dialekten, som alle eksemplene bruker, og et tidsstempel fra klienten som en handler lagrer slik det kom. Systemfeltene `created_at` og `updated_at` settes av serveren med `toISOString()` og rammes ikke. En handler kan omgå feilen selv med `new Date(v).toISOString()`; ingen av eksemplene gjør det. Verdien uten sone tolkes dessuten i serverens lokale tidssone når den senere parses. Et `Date`-objekt som sendes som parameter til SQLite-adapteren, rammes av en egen feil: `coerceSqliteParam` kjører `JSON.stringify` på det, så verdien lagres med anførselstegn rundt. Det skjer bare når kode sender `Date` i stedet for en streng.

**Bevis.** Mot uendret clinic-care ga `listAppointments` sortert stigende på `start_at` denne rekkefølgen: `"2027"`, `"2027-01-10T00:00:00.000Z"`, `"2027-01-19T23:30:00Z"`, `"2027-01-20T01:00:00+02:00"` (som er 23:00Z dagen før, altså tidligere enn raden foran) og `"Jan 5 2027"` sist. Med de samme tre radene i PostgreSQL 16 og i SQLite ga filteret `>= 09:00Z` én rad i PostgreSQL (`09:30Z`) og to i SQLite (`09:30Z` og raden skrevet som `10:00+02:00`, som er 08:00Z). Innenfor ett sekund sorteres `ssZ` etter `ss.500Z`. En `Date` sendt som parameter til SQLite-adapteren ble lagret som `"2026-01-01T00:00:00.000Z"` med anførselstegnene som del av verdien. Invarianten `valid_time_window` i clinic-care (`CHECK ("end_at" > "start_at")`) avviser i tillegg et gyldig tidsrom: `start_at: "2027-01-20T01:00:00+02:00"` med `end_at: "2027-01-19T23:30:00Z"` (23:00Z til 23:30Z) ga 422 `InvariantViolation`. Reproduksjon (krever `pnpm -r build`; slett skriptet etterpå, ellers feiler `pnpm lint` på det):

```js
// lagres som examples/clinic-care/repro-ts.mjs og kjøres med: node examples/clinic-care/repro-ts.mjs
import { createTestHarness } from "./dist/gen/testing.js";
import { handlers } from "./dist/src/handlers/index.js";
const h = await createTestHarness({ handlers, ports: {} });
const u = await h.seedUser({ email: "n@x.test", name: "N", full_name: "N", role: "nurse" });
const now = new Date().toISOString();
await h.db.execute(
  `INSERT INTO "patient" (id, created_at, updated_at, created_by_id, user_id, mrn, date_of_birth) VALUES ('pat-a', ?, ?, ?, ?, 'MRN-1', '1990-01-01')`,
  [now, now, u.id, u.id],
);
const type = await h.seedOption({ set_key: "appointment_type", key: "t", label: "T" });
const spec = await h.seedOption({ set_key: "specialty", key: "s", label: "S" });
const nurse = h.asActor({ id: u.id, role: "nurse", clientId: "clinic_web" });
const base = { patient_id: "pat-a", doctor_id: u.id, appointment_type_id: type.id, specialty_id: spec.id, end_at: "2028-01-01T00:00:00Z" };
for (const start_at of ["2027-01-19T23:30:00Z", "2027-01-20T01:00:00+02:00", "2027", "2027-01-20T01:00"]) {
  console.log((await nurse.command("scheduleAppointment", { ...base, start_at })).status, start_at);
}
const list = await nurse.view("listAppointments", { sort_by: [{ field: "start_at", dir: "asc" }] });
console.log(list.body.items.map((i) => i.start_at));
```

Alle fire kommandoene gir 200, og listen skrives ut som `'2027'`, `'2027-01-19T23:30:00Z'`, `'2027-01-20T01:00'`, `'2027-01-20T01:00:00+02:00'`.

**Forslag til endring.**
1. I malen i `packages/srv-codegen/src/emit-views.ts`: legg til `canonicalTimestamp()` og `canonicalizeTimestamps()` (se skissen) og eksporter begge. I `validateScalarValue`, grenen `case "timestamp"` (linje 81-85): gi feil når `canonicalTimestamp(val)` er `null`, med meldingen «must be an RFC 3339 timestamp with time zone». Regex-en må skrives med doble bakstreker i malen, slik `EMAIL_RE` på linje 39 er.
2. Kommandoer: importer de to funksjonene fra `./views.js` (`packages/srv-codegen/src/emit-router.ts:23`), og sett på linje 614 `const input = canonicalizeTimestamps(cmdDef.input, applyFieldDefaults(cmdDef.input, rawBody))`. Det skjer før `requestHash` på linje 617, slik at `10:00+02:00` og `08:00Z` gir samme idempotens-hash.
3. Views: i `executeView` (`emit-views.ts:211-217`), kjør `canonicalizeTimestamps(view.params, params)` etter at valideringen har passert, og bruk resultatet både i `evaluatePolicyInMemory` og i `executeViewQuery`. Da sammenlignes kanoniske strenger i `gte`/`lt`-filtre.
4. Skrivegrensen: i `makeReadWriteRepo` (`emit-router.ts:250-312`), for felt med `fdef.type === "timestamp"` og verdi ulik `null`: gjør `Date` om med `toISOString()` og strenger med `canonicalTimestamp()`, og kast `Error` hvis resultatet er `null`. Sett den kanoniske verdien inn i `row` (i `insert`) og `updates` (i `update`) før kolonnelisten bygges, slik at raden `insert` returnerer, er lik den som lagres. Dette fanger tidsstempler handleren selv lager.
5. I `coerceSqliteParam` (`packages/srv-sql/src/adapter.ts:40-46`): legg til `if (val instanceof Date) return val.toISOString();` foran reserven `JSON.stringify(val)`, slik at rå `db.execute`-kall med `Date` også lagrer kanonisk form.
6. Eksisterende data: skriv et engangsskript som for hver entitet og hvert `timestamp`-felt leser `id` og verdi, og oppdaterer rader der `new Date(v).toISOString() !== v`. Rader med verdier uten sone må vurderes manuelt.
7. Valgfritt, som siste sikring etter steg 6: la `generateDDL` (`packages/srv-sql/src/ddl.ts:215`, der `checkLines` bygges på linje 311-375) legge til en `CHECK` for `timestamp`-kolonner i SQLite-dialekten: `"<kolonne>" IS NULL OR "<kolonne>" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'`. Mønsteret godtar `toISOString()`-verdier og `NULL`, og avviser alle de andre formene som er nevnt her. Demodata og tester som setter inn andre former direkte, må rettes først.
8. Dokumenter i `docs/AUTHORING-GUIDE.md` avsnitt 2 at `f.timestamp()` krever RFC 3339 med sone, at verdien lagres som UTC med millisekunder, og at et `datetime-local`-felt må gjøres om i klienten med `new Date(value).toISOString()`.
9. Regenerer alle eksemplene med `srv gen`.

Endringen er strengere for klienter: verdier uten sone og fritekstdatoer gir 422. Presisjon under ett millisekund kuttes. V8 ruller `2027-02-30` over til 2. mars i stedet for å avvise; legg til en sammenligning av datodelen etter omgjøring hvis det skal avvises.

```ts
// slik koden skal se ut i generert gen/views.ts
const RFC3339_RE = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/;

export function canonicalTimestamp(val: unknown): string | null {
  if (typeof val !== "string" || !RFC3339_RE.test(val)) return null;
  const ms = Date.parse(val);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function canonicalizeTimestamps(
  schema: Record<string, FieldDef>,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data };
  for (const [name, def] of Object.entries(schema)) {
    if (def.type !== "timestamp") continue;
    const v = out[name];
    if (Array.isArray(v)) out[name] = v.map((x) => canonicalTimestamp(x) ?? x);
    else if (typeof v === "string") out[name] = canonicalTimestamp(v) ?? v;
  }
  return out;
}
```

**Regresjonstest.** I `examples/clinic-care/test/clinic-care.e2e.test.ts`: opprett tre avtaler med `start_at` lik `"2027-01-19T23:30:00Z"`, `"2027-01-20T01:00:00+02:00"` og `"2027-01-10T00:00:00.000Z"`, og krev at `listAppointments` sortert stigende returnerer `"2027-01-10T00:00:00.000Z"`, `"2027-01-19T23:00:00.000Z"`, `"2027-01-19T23:30:00.000Z"` i den rekkefølgen. Krev 422 `ValidationError` med `field: "start_at"` for `"Jan 5 2027"`, `"2027"` og `"2027-01-20T01:00"`. Krev 200 for tidsrommet `start_at: "2027-01-20T01:00:00+02:00"`, `end_at: "2027-01-19T23:30:00Z"`, som i dag stoppes av `CHECK`-invarianten.

**Utprøvd.** Ja, i en kopi av repoet: steg 1 til 5 (56 linjer lagt til, 6 fjernet i `emit-views.ts`, `emit-router.ts` og `adapter.ts`), alle eksemplene regenerert; reproduksjonen gir 200, 200, 422 og 422, og listen blir `2027-01-19T23:00:00.000Z`, `2027-01-19T23:30:00.000Z`; tidsrommet som før ga 422 `InvariantViolation`, gir 200; samme tidspunkt skrevet som `10:00:00+02:00` og `08:00:00Z` med samme `Idempotency-Key` gir replay; en `Date`-parameter lagres uten anførselstegn; `2027-02-30T00:00:00Z` godtas og lagres som 2. mars; 88 av 88 tester grønne uten endringer i testene. Steg 6 til 8 er ikke gjennomført; `GLOB`-mønsteret i steg 7 er prøvd for seg mot `node:sqlite`.

<a name="http-4"></a>

### HTTP-4: Heltall over 2^53 - 1 godtas og gjør views som leser raden ubrukelige

- **Alvorlighet:** høy · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `blackbox-4`; se også `runtime-11`, `emitters-2`, `sql-7`
- **Sted:** `packages/srv-codegen/src/emit-views.ts:101-111` (generert: `examples/taskhub/gen/views.ts:917`), `packages/srv-codegen/src/emit-router.ts:250-312`

**Hva er galt.** Valideringen av `int` er bare `Number.isInteger(val)`, så `9007199254740993` godtas og lagres. Når en spørring senere leser kolonnen, kaster `node:sqlite` `ERR_OUT_OF_RANGE`, og viewet svarer 500 for alle som har lov til å se feltet. Feilen varer til raden rettes for hånd, og ingenting logges (se [HTTP-10](#http-10)). Én bruker med rett til å kjøre en kommando kan dermed slå ut lesing for andre, også på tvers av tenanter og for anonyme lesere.

**Når det slår til.** SQLite-dialekten og et `int`-felt uten `.max()` som en handler lagrer; 172 av 194 `f.int()` i eksempelspesifikasjonene mangler `max`. Grensen går ved 2^53: `Number.MAX_SAFE_INTEGER` er trygg, `9007199254740992` er det ikke. Et view feiler når den ødelagte raden er med i resultatet og innringeren får se kolonnen. Innringere som har feltet maskert av feltpolicy (viewer og agent i taskhub), og spørringer som filtrerer bort raden, virker fortsatt. På PostgreSQL feiler selve skrivingen med 500 og ingenting lagres. Et flyttall med heltallsverdi som `1e21` lagres som `REAL` og leses tilbake som `1e+21` uten feil.

**Bevis.** I taskhub: member sendte `createTask` med `internal_cost_cents: 9007199254740993` og fikk 200. Deretter, i tre like runder: `projectTasks` ga 500 for admin og for member på web og mobil, 200 for viewer og agent; `adminTaskAudit` ga 500; `myAssignedTasks` ga 500 for member og 200 for admin. Årsaken ved direkte lesing var `ERR_OUT_OF_RANGE Value is too large to be represented as a JavaScript number: 9007199254740992`. I marketplace-hub: én selger opprettet et produkt med `price_cents: 9007199254740993` (200), og deretter ga det anonyme viewet `publicCatalog` og en annen selgers `sellerProducts` 500 ved hver forespørsel. Kontrollen `Number.MAX_SAFE_INTEGER` ga 200. Samme feil ble sett uavhengig under verifiseringen av PostgreSQL-funnene, med verdien `9007199254740992`. I ledger-vault rapporterte den opprinnelige gjennomgangen samme virkning på tvers av organisasjoner; det tilfellet ble ikke kjørt på nytt i verifiseringen. Reproduksjon (krever `pnpm -r build`; slett skriptet etterpå, ellers feiler `pnpm lint` på det):

```js
// lagres som examples/taskhub/repro-int.mjs og kjøres med: node examples/taskhub/repro-int.mjs
import { createTestHarness } from "./dist/gen/testing.js";
import { seedDemoData } from "./dist/src/server.js";
import { createTask } from "./dist/src/handlers/createTask.js";
import { archiveTask } from "./dist/src/handlers/archiveTask.js";
const h = await createTestHarness({ handlers: { createTask, archiveTask } });
await seedDemoData(h.db);
const member = h.asActor({ id: "u-member", role: "member", clientId: "web" });
const admin = h.asActor({ id: "u-admin", role: "admin", clientId: "web" });
const list = async () => (await admin.view("projectTasks", { params: { project_id: "p-1" } })).status;
console.log("projectTasks før:", await list());
const body = { project_id: "p-1", title: "x", internal_cost_cents: 9007199254740993 };
console.log("createTask:", (await member.command("createTask", body, { idempotencyKey: "k1" })).status);
console.log("projectTasks etter:", await list());
```

Utskriften er `projectTasks før: 200`, `createTask: 200`, `projectTasks etter: 500`.

**Forslag til endring.**
1. I malen i `packages/srv-codegen/src/emit-views.ts`, `validateScalarValue`, grenen `case "int"` (linje 101-103): bytt `Number.isInteger(val)` med `Number.isSafeInteger(val)`, og la meldingen si at verdien må ligge innenfor ±(2^53 - 1).
2. I `packages/srv-codegen/src/emit-router.ts`: legg til `assertSafeInts()` (se diffen) og kall den i `insert` og `update` i `makeReadWriteRepo` før kolonnelisten bygges. Da kan heller ikke en verdi handleren har regnet ut, bli lagret; handleren får en `Error`, og svaret blir 500. Kontrollen stopper også desimaltall i `int`-kolonner, som SQLite i dag lagrer som `REAL`.
3. Regenerer alle eksemplene med `srv gen`.
4. Rader som allerede er ødelagt, finnes og rettes uten å lese verdien: `SELECT "id" FROM "task" WHERE typeof("internal_cost_cents") = 'integer' AND abs("internal_cost_cents") > 9007199254740991`.
5. Bestem samtidig om `int` skal ha en standardgrense på 32 bit, siden kolonnen er `INTEGER` på PostgreSQL; det hører til `sql-7`.

```diff
--- a/packages/srv-codegen/src/emit-router.ts
+++ b/packages/srv-codegen/src/emit-router.ts
@@ -236,6 +236,16 @@ function makeReadRepo(tx: DbExecutor, entityName: string): ReadRepo<Record<strin
   };
 }
 
+// Write boundary: an int column never receives a number node:sqlite cannot read back.
+function assertSafeInts(row: Record<string, unknown>, entity: EntityDef, entityName: string): void {
+  for (const [k, fdef] of Object.entries(entity.fields)) {
+    const v = row[k];
+    if (fdef.type === "int" && typeof v === "number" && !Number.isSafeInteger(v)) {
+      throw new Error(\`Unsafe integer for "\${entityName}.\${k}": \${String(v)}\`);
+    }
+  }
+}
+
 function makeReadWriteRepo(
   tx: DbExecutor,
   entityName: string,
@@ -265,6 +275,7 @@ function makeReadWriteRepo(
           }
         }
       }
+      assertSafeInts(row, entity, entityName);
       const cols = Object.keys(row).filter((k) => k in entity.fields);
       const collector = new ParamCollector(tx.dialect);
       const colSql = cols.map(quoteIdent).join(", ");
@@ -289,6 +300,7 @@ function makeReadWriteRepo(
       const optLockField = Object.entries(entity.fields).find(
         ([, f]) => f.optimistic_lock === true,
       )?.[0];
+      assertSafeInts(updates, entity, entityName);
       const cols = Object.keys(updates).filter((k) => k in entity.fields && k !== "id");
       const collector = new ParamCollector(tx.dialect);
       const setParts = cols.map((k) => {
--- a/packages/srv-codegen/src/emit-views.ts
+++ b/packages/srv-codegen/src/emit-views.ts
@@ -99,8 +99,8 @@ function validateScalarValue(
       }
       break;
     case "int":
-      if (typeof val !== "number" || !Number.isInteger(val)) {
-        errors.push({ field: name, message: \`Field "\${name}" must be an integer.\` });
+      if (typeof val !== "number" || !Number.isSafeInteger(val)) {
+        errors.push({ field: name, message: \`Field "\${name}" must be an integer within ±(2^53 - 1).\` });
       } else {
         if (def.constraints?.min !== undefined && val < def.constraints.min) {
           errors.push({ field: name, message: \`Minimum value is \${def.constraints.min}.\` });
```

**Regresjonstest.** I `examples/taskhub/test/taskhub.e2e.test.ts`: member sender `createTask` med `internal_cost_cents: 9007199254740993` og skal få 422 `ValidationError` med `field: "internal_cost_cents"`; deretter skal `projectTasks` som admin gi 200. Legg til kontrollen `Number.MAX_SAFE_INTEGER`, som skal gi 200 på kommandoen og 200 på viewet etterpå.

**Utprøvd.** Ja, i en kopi av repoet: diffen over (14 linjer lagt til, 2 fjernet), alle eksemplene regenerert; reproduksjonen gir 200, 422 og 200, verdiene `9007199254740992` og `1e21` gir også 422, `Number.MAX_SAFE_INTEGER` gir fortsatt 200, og en prøvehandler som selv regner ut 2^60, får 500 uten at viewet går i stykker; 88 av 88 tester grønne. Spørringen i steg 4 er prøvd mot uendret kode: den fant de to ødelagte radene, og viewet svarte 200 igjen etter at verdiene ble satt til `NULL`. Med endringene fra [HTTP-1](#http-1) til HTTP-4 lagt oppå hverandre går også `pnpm typecheck` og `pnpm lint` gjennom, og `srv test-auth` stemmer med snapshotene i alle sju eksemplene.

<a name="http-5"></a>

### HTTP-5: Options-endepunktene sjekker bare rolle: ingen klientliste og uvaliderte verdier

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-9`, `blackbox-9`, `emitters-10`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:320-491`, `packages/srv-codegen/src/emit-clients.ts:58-88`, `packages/srv-codegen/src/emit-mcp.ts:4-88` (generert: `examples/taskhub/gen/clients/mcp_agent.ts:95-108`)

**Hva er galt.** `/v1/system/options/{create,update,reorder,archive}` autoriserer bare med `managed_by_roles.includes(actor.role)`. Det finnes ingen klientsjekk, så agent- og tjenesteklienter som er `default_exposed: false` og ikke står i noen `clients`-liste, kan likevel endre valgsett når identiteten har en forvalterrolle. `GET` faller tilbake til anonym aktør hvis spesifikasjonen har en anonym klient i det hele tatt, og `include_archived=true` er åpent for alle. Kroppen tvinges med `String()` i stedet for å valideres. Klient-SDK-ene får `options.create/update/reorder/archive` for alle klienter som ikke er anonyme, mens `mcp.json` ikke nevner options; de to artefaktene er uenige om hva en agent kan gjøre. Dette strider mot regelen i `docs/API-DESIGN-RATIONALE.md:105` om at agent-, tjeneste- og anonyme klienter alltid krever eksplisitt opt-in; setningen der taler ordrett om operasjoner, og options-endepunktene er ikke nevnt.

**Når det slår til.** Endring krever en agent- eller tjenesteidentitet med rolle i `managed_by_roles`. Det er ikke tilfellet i taskhub slik den leveres (agenten er member), men det er tilfellet i nexus-erp (`apikey-copilot` har `sales_rep`, som forvalter `lead_source`; `apikey-worker` har `finance_controller`, som forvalter `expense_category`) og med den header-baserte utviklerautentiseringen i marketplace-hub. Anonym lesing krever at spesifikasjonen har en klient med `auth: "none"`. At options er felles for alle tenanter, følger av designet (én global tabell, `docs/SRV-1-SPEC.md:26`) og er ikke en omgåelse; det samme gjelder `reorder` med fremmede id-er, som ikke endrer noe fordi `UPDATE` filtrerer på `set_key`.

**Bevis.** I taskhub, agent med admin-rolle: kommandoen `archiveTask` ga 403 `ClientNotAllowed`, viewet `adminTaskAudit` ga 403 `ClientNotAllowed`, men `options.create` ga 201 og `options.archive` ga 200 med `"active":false`. Agent med member-rolle, slik appen leveres, fikk 403. Admin som sendte `key: {}`, en `label` på 1 000 000 tegn og `sort_order: 1.5`, fikk 201 med `"key":"[object Object]"`. I marketplace-hub ga anonym `GET` på `shipping_tier?include_archived=true` 200 med et arkivert alternativ, anonym `POST create` ga 401, og `support_agent` med rollen `support` opprettet et alternativ i `shipping_tier` med 201. `examples/taskhub/gen/contracts/mcp.json` inneholder ordet `options` null ganger.

**Forslag til endring.** Formatet er fryst, og `ChoiceSetDef` har bare `key` og `managed_by_roles`. Forslaget utleder derfor klientregelen fra det spesifikasjonen allerede sier, uten ny nøkkel:
1. Legg `choiceSetReaders(spec)` i `packages/srv-codegen/src/util.ts` (se skissen). En klient kan lese et valgsett når den er `default_exposed`, eller når den står i `clients` for et view over en entitet med feltet eller for en kommando med feltet i `input`. Utvid til entiteter som nås via `view.include` hvis et eksempel trenger det.
2. I `emitRouter` (`packages/srv-codegen/src/emit-router.ts`): legg resultatet inn i malen som `const CHOICE_SET_READERS: Record<string, string[]> = ${JSON.stringify(choiceSetReaders(spec))};`.
3. I `handleSystemOptions`, `GET`-grenen (linje 332-369): les `setKey` før autentiseringen, bruk `resolveAnonymousAuth(readers)` i stedet for `resolveAnonymousAuth()`, og svar 403 `ClientNotAllowed` når `auth.clientId` ikke er blant `readers`. Krev `canManageChoiceSet(setKey, auth.actor.role)` for `include_archived=true`.
4. I `POST`-grenen (etter linje 374): svar 403 `ClientNotAllowed` når `clientDef.default_exposed !== true`. Siden et valgsett ikke kan deklarere `clients`, gjelder standardregelen: bare `default_exposed`-klienter. I de sju eksemplene er alle brukerklienter `default_exposed` og alle agent- og tjenesteklienter ikke, så regelen stenger nettopp de klientene funnet gjelder.
5. Bytt `String()`-tvangen (linje 385-389, 414, 426-428, 447-448, 469) med `validateFieldValues` mot faste skjemaer i malen (importer typen `FieldDef` fra `@srv/format` på linje 10): `set_key` og `key` som `string` med `max_len: 64`, `label` som `string` med `min_len: 1` og `max_len: 200`, `color` som valgfri `string` med `max_len: 32`, `sort_order` som valgfri `int` med `min: 0`, `id` som `uuid`, og `ordered_ids` som `uuid` med `array: true` og høyst 1 000 elementer. Svar 422 med feltfeil.
6. I `packages/srv-codegen/src/emit-clients.ts:58-88`: generer `options.list` bare for valgsett klienten kan lese, og de fire endringsmetodene bare når `spec.clients[clientId].default_exposed === true`. Da stemmer SDK-ene med `mcp.json`.
7. Dokumenter i `docs/SRV-1-SPEC.md` avsnitt 2 («Static Enums vs Dynamic Choice Sets») at valgsett er felles for alle tenanter, og klientregelen over. En forvalterrolle i én tenant endrer alternativene for alle; tenant-spesifikke taksonomier bør modelleres som vanlige entiteter.
8. `srv diff` varsler i dag bare når en agentklient får `default_exposed: true` (`packages/srv-format/src/diff.ts:84-92` og `:117-130`). Når `default_exposed` også styrer hvem som kan endre valgsett, bør varselet gjelde tjenesteklienter også.
9. Regenerer alle eksemplene med `srv gen`. `srv test-auth` dekker ikke options-endepunktene, så snapshotene endres ikke.

Alternativet som endrer formatet, er en egen `clients`-liste på `ChoiceSetDef` (`packages/srv-format/src/types.ts:83-86`, `srv-1.schema.json`, `validateSpec` og DSL-en). Det krever `srv/2` etter fryseregelen og anbefales ikke nå.

```ts
// packages/srv-codegen/src/util.ts
export function choiceSetReaders(spec: SrvSpec): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const setKey of Object.keys(spec.choice_sets ?? {})) {
    const clients = new Set<string>();
    for (const [cid, c] of Object.entries(spec.clients)) {
      if (c.default_exposed) clients.add(cid);
    }
    const uses = (fields: Record<string, FieldDef>) =>
      Object.values(fields).some((f) => f.choice_set === setKey);
    for (const view of Object.values(spec.views)) {
      const entity = spec.entities[view.from];
      if (entity && uses(entity.fields)) for (const cid of view.clients) clients.add(cid);
    }
    for (const cmd of Object.values(spec.commands)) {
      if (uses(cmd.input)) for (const cid of cmd.clients) clients.add(cid);
    }
    out[setKey] = [...clients].sort();
  }
  return out;
}
```

**Regresjonstest.** I `examples/taskhub/test/taskhub.e2e.test.ts`: `harness.asActor({ id, role: "admin", clientId: "mcp_agent" })` skal få 403 `ClientNotAllowed` på `options.create`, `update`, `reorder` og `archive`, mens samme rolle via `web` får 201 og 200. `options.create` med `key: {}` eller en `label` på 1 000 000 tegn skal gi 422. I `examples/marketplace-hub/test/marketplace-hub.e2e.test.ts`: `harness.anonymous().options.list("shipping_tier", true)` skal ikke gi 200, mens anonym listing av `product_category` uten arkiverte fortsatt gir 200. I `packages/srv-codegen/test/codegen.test.ts`: den genererte `clients/mcp_agent.ts` for taskhub skal ikke inneholde `/v1/system/options/create`.

<a name="http-6"></a>

### HTTP-6: Steg 4 slipper ukjente nøkler gjennom til handleren og ignorerer ukjente view-parametre

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-7`, `blackbox-8`; se også `blackbox-17`, `emitters-18`
- **Sted:** `packages/srv-codegen/src/emit-views.ts:133-180`, `packages/srv-codegen/src/emit-views.ts:207-217`, `packages/srv-codegen/src/emit-router.ts:606-614`, `packages/srv-codegen/src/emit-router.ts:250-312` (generert: `examples/taskhub/gen/views.ts:952`)

**Hva er galt.** `validateFieldValues` sjekker bare deklarerte felt, og `applyFieldDefaults` starter fra `{ ...data }`. Nøkler som ikke står i kommandoens `input`, blir derfor verken avvist eller fjernet, og handleren får dem i `input` selv om TypeScript-typen bare viser de deklarerte. En handler som skriver `ctx.tx.X.insert({ ...input })`, kompilerer under streng TypeScript og lar innringeren sette `id`, `version`, `created_by_id`, `created_at` og alle andre kolonner. For views gjelder det samme for `params`: en feilstavet filterparameter ignoreres stille, og innringeren får den ufiltrerte listen. Repoene filtrerer dessuten kolonner med `in`-operatoren, så en nøkkel som `constructor` passerer filteret og gir 500.

**Når det slår til.** Massetilordningen krever en handler som sprer eller videresender `input` til `insert` eller `update`. Ingen av handlerne i eksemplene gjør det; de plukker feltene enkeltvis. Dette er altså en felle i rammeverket, ikke en feil i en levert app. Feilstavede view-parametre rammer alle views med valgfrie filtre.

**Bevis.** Med en handler som gjør `ctx.tx.Task.insert({ ...input, status: "todo" })` og en kropp med `id: "attacker-chosen-id"`, `version: 41`, `created_by_id: "u-admin"`, `created_at: "1999-01-01T00:00:00.000Z"` og `bogus: 1`, sendt som member: svaret var 200 med `{"task_id":"attacker-chosen-id","version":41}`, og raden ble lagret med disse verdiene. Den leverte `createTask`-handleren ga med samme kropp en rad med generert id, `version: 1` og riktig `created_by_id`. `tsc` med `strict` godtok handleren som sprer `input`. Samme handler med nøkkelen `constructor` i kroppen ga 500. I taskhub ga `projectTasks` med den feilstavede parameteren `statuss` 4 rader, mens `status: "done"` ga 0.

**Forslag til endring.**
1. I malen i `packages/srv-codegen/src/emit-views.ts`, `validateFieldValues` (linje 146-180): legg til en løkke etter skjemaløkken som gir feltfeilen «Unknown field» for hver nøkkel i `data` som ikke er en egen nøkkel i `schema`. Kommandoer og views svarer da 422 `ValidationError` på ukjente nøkler.
2. I `applyFieldDefaults` (linje 133-144): bygg `out` fra de deklarerte nøklene i stedet for `{ ...data }`, slik at handleren aldri kan få mer enn skjemaet selv om valideringen endres senere.
3. I `executeView` (linje 207-217): valider alltid, med `view.params ?? {}` som skjema, slik at views uten deklarerte parametre også avviser ukjente.
4. I `packages/srv-codegen/src/emit-router.ts`: bytt `k in entity.fields` med `Object.hasOwn(entity.fields, k)` i `buildWhereClause` (linje 163), `findMany` (linje 197), `insert` (linje 268) og `update` (linje 292).
5. I `packages/srv-codegen/src/emit-openapi.ts` (linje 166-172 og 327-331): sett `additionalProperties: false` på `params` og på kommandoens input, slik at kontrakten sier det samme.
6. La `insert` fortsatt godta systemfelt; clinic-care sender `created_by_id` eksplisitt (`examples/clinic-care/src/handlers/scheduleAppointment.ts:50`). Skriv i `docs/AUTHORING-GUIDE.md` avsnitt 6 at `insert()` og `update()` skriver alle kolonner de får, og at handlere skal plukke felt enkeltvis.
7. Regenerer alle eksemplene med `srv gen`, og kjør e2e-testene: klienter som sender ekstra nøkler, får nå 422.

```ts
// slik koden skal se ut i generert gen/views.ts
export function applyFieldDefaults(
  schema: Record<string, FieldDef>,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, def] of Object.entries(schema)) {
    const v = Object.hasOwn(data, name) ? data[name] : undefined;
    if (v !== undefined) out[name] = v;
    else if (def.default !== undefined) out[name] = def.default;
  }
  return out;
}

// i validateFieldValues, etter løkken over schema
for (const key of Object.keys(data)) {
  if (!Object.hasOwn(schema, key)) {
    errors.push({ field: key, message: `Unknown field "${key}".` });
  }
}
```

**Regresjonstest.** I `examples/taskhub/test/taskhub.e2e.test.ts`: opprett en harness der `createTask` er byttet med en handler som lagrer `Object.keys(input)` og kjører `ctx.tx.Task.insert({ ...input, status: "todo" })`. Send kroppen fra beviset og krev 422 med feltfeil for `id`, `version`, `created_by_id`, `created_at` og `bogus`, og at ingen ny rad finnes i `task`. Krev også 422 for `projectTasks` med `params: { project_id: "p-1", statuss: "done" }`.

**Utprøvd.** Ja, i en kopi av repoet: steg 1 til 4 oppå endringene fra [HTTP-1](#http-1) til [HTTP-4](#http-4), alle eksemplene regenerert; den spredende handleren får 422 med feltfeil for `id`, `version`, `created_by_id`, `created_at` og `bogus`, og ingen rad lagres; nøkkelen `constructor` gir 422 i stedet for 500, og `statuss` gir 422; 88 av 88 tester grønne, så ingen eksisterende test sender ukjente nøkler.

<a name="http-7"></a>

### HTTP-7: Kommandosvar projiseres ikke til `output`, og `ctx.tx` leser uten rad- og feltpolicy

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-8`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:854-861`, `packages/srv-codegen/src/emit-router.ts:172-237`, `packages/srv-codegen/src/emit-router.ts:735-750`, `packages/srv-codegen/src/emit-router.ts:819-828`, `docs/API-DESIGN-RATIONALE.md:72-79`

**Hva er galt.** Returverdien fra handleren serialiseres uendret; `command.output` brukes bare til typer og OpenAPI. Repoene i `ctx.tx` og det forhåndslastede målet i `ctx.target` leser `SELECT *` uten `entity.visibility`, altså alle rader og alle kolonner. En handler som returnerer `{ ...row, task_id: row.id }`, kompilerer og sender kolonner som feltpolicyen skjuler i views, til innringeren. Payloader til `ctx.emit` lagres uten kjøretidsvalidering. Dokumentasjonen beskriver sandkassen som et kapabilitetsmanifest, men sier ikke at lesing gjennom `ctx.tx` er uten policy.

**Når det slår til.** Bare når en handler returnerer mer enn deklarert `output`, eller returnerer data lest gjennom `ctx.tx` eller `ctx.target`. Handlere er betrodd kode, så en ekstern innringer kan ikke utløse dette alene. Feil form på `ctx.emit`-payloaden stoppes av de genererte typene ved kompilering; det er bare kjøretidssjekken som mangler.

**Bevis.** Som member i taskhub ga viewet `projectTasks` raden `{"id":"t-secret","status":"archived"}` uten kostnadsfeltet, slik feltpolicyen krever. En prøvehandler for samme aktør returnerte 200 med `internal_cost_cents`, en liste `others` med `"t-secret:archived:cost=999900"` og hele målraden, selv om deklarert `output` er `{ task_id, version }`. En payload med feil form, `{"totally":"wrong shape","n":1}`, ble lagret i `_srv_outbox` når typesjekken ble omgått. `tsc` godtok `return { ...row, task_id: row.id }`.

**Forslag til endring.**
1. I malen i `packages/srv-codegen/src/emit-router.ts`, rett etter `await handler(input, ctx)` (linje 854): bygg `data` fra nøklene i `cmdDef.output` (se skissen), og serialiser den.
2. I `emitFns` (linje 819-828): kjør `validateFieldValues(SRV_SPEC.events?.[evName]?.payload ?? {}, payload, SRV_SPEC.types)` og kast `Error` ved feil, slik at en handlerfeil ruller tilbake transaksjonen i stedet for å lagre en ugyldig hendelse.
3. Legg til et avsnitt i `docs/API-DESIGN-RATIONALE.md` avsnitt 7 og i `docs/AUTHORING-GUIDE.md` avsnitt 6: `ctx.tx.<Entity>` og `ctx.target` er privilegert lesing uten rad- og feltpolicy, og bare nøklene i `output` sendes til klienten.
4. Regenerer alle eksemplene med `srv gen`, og kjør e2e-testene: en handler som i dag returnerer flere nøkler enn `output` deklarerer, mister dem i svaret.

```ts
// slik koden skal se ut i generert gen/router.ts, i steg 10
const raw = await handler(input, ctx);
const data: Record<string, unknown> = {};
if (raw !== null && typeof raw === "object") {
  for (const key of Object.keys(cmdDef.output)) {
    const v = (raw as Record<string, unknown>)[key];
    if (v !== undefined) data[key] = v;
  }
}
```

**Regresjonstest.** I `examples/taskhub/test/taskhub.e2e.test.ts`: opprett en harness der `createTask` returnerer `{ ...row, task_id: row.id, version: row.version }` for raden den nettopp satte inn. Krev at `Object.keys(res.body.data).sort()` er `["task_id", "version"]`. Legg til et tilfelle der handleren kaller `ctx.emit.TaskCreated` med feil form via en typecast, og krev 500 og at `harness.getOutbox()` er tom.

**Utprøvd.** Ja, i en kopi av repoet: steg 1 og 2 oppå endringene fra [HTTP-1](#http-1) til [HTTP-4](#http-4), alle eksemplene regenerert; en prøvehandler som returnerer hele raden, får svar med bare `task_id` og `version` (før: tolv nøkler, medregnet `internal_cost_cents`), og `ctx.emit.TaskCreated` med feil form gir 500 og tom outbox (før: 200 og én lagret hendelse); 88 av 88 tester grønne.

<a name="http-8"></a>

### HTTP-8: `uuid`-valideringen slipper korte strenger gjennom; på PostgreSQL blir klientfeil til 500

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-11`, `emitters-2`; se også `sql-7`, `blackbox-17`
- **Sted:** `packages/srv-codegen/src/emit-views.ts:69-75`, `packages/srv-codegen/src/emit-views.ts:101-111`, `packages/srv-codegen/src/emit-router.ts:118-132`, `packages/srv-codegen/src/util.ts:46-63` (generert: `examples/taskhub/gen/views.ts:884-900`), `examples/marketplace-hub/spec/service.spec.ts:419-424`

**Hva er galt.** Et `uuid`-felt sjekkes bare mot regex-en når strengen er 32 tegn eller lengre, så `"abc"` og `"p-1"` er gyldige. `int` har ingen øvre grense (se [HTTP-4](#http-4)), mens OpenAPI og MCP-manifestet lover `format: "uuid"` og `type: integer`. På SQLite er verdiene harmløse. På PostgreSQL treffer de `UUID`- og `INTEGER`-kolonner og gir `22P02` eller `22003`, som `mapDbError` ikke kjenner, så klienten får 500 `InternalError` for sin egen inputfeil. Løsheten ser tilsiktet ut (feilmeldingen sier «string/UUID», og demodataene bruker id-er som `p-1`), men den bryter kontrakten og virker ikke på PostgreSQL.

**Når det slår til.** Valideringen er like løs i begge dialekter. 500-svarene kommer bare på PostgreSQL, for enhver innringer som når viewet eller kommandoen. På options-endepunktene blir samme feil til en avvist `fetch()` (se [HTTP-1](#http-1)). Streng `uuid`-validering fanger ikke alt: når en parameter er deklarert som `string` og sammenlignes med en `uuid`-kolonne, slik `categories` i `publicCatalog` i marketplace-hub er, når verdien databasen uansett.

**Bevis.** `validateFieldValues` godtok `uuid: "abc"` og `int: 1e300`, og avviste 32 ganger `z`. Under verifiseringen av et annet funn godtok et `uuid`-felt i en kommando verdien `"done"`, og kommandoen svarte 200. Mot PostgreSQL 16 med taskhub-ruteren: `createTask` med `project_id: "abc"` ga 500, viewet `projectTasks` med `project_id: "p-1"` ga 500, `createTask` med `category_id: "abc"` ga 500, `archiveTask` med `task_id: "abc"` ga 500, og `internal_cost_cents: 3e9` ga 500. Viewet `publicCatalog` i marketplace-hub med `categories: ["x"]` ga 0 rader på SQLite og `invalid input syntax for type uuid: "x"` på PostgreSQL. Innsetting av `"1"` og `"2020"` i en `timestamptz`-kolonne ga `22007`. `mapDbError` kjenner bare `23514`, `23505` og `23503`. Den opprinnelige gjennomgangen fant 23 brudd på `format: uuid` da e2e-trafikken fra taskhub og nexus-erp ble validert mot `openapi.json`; det ble ikke kjørt på nytt, men stemmer med at testene bruker id-er som `p-1`, `t1` og `u-admin`.

**Forslag til endring.**
1. Rask del, uten atferdsendring på SQLite: i `mapDbError` (`packages/srv-codegen/src/emit-router.ts:118-132`), legg til en gren som for SQLSTATE `22P02`, `22003`, `22007` og `22008` returnerer `problemResponse(422, "ValidationError", "A value was rejected by the database type check.")`. Den dekker også `categories`-tilfellet over.
2. I malen i `packages/srv-codegen/src/emit-views.ts`, grenen `case "uuid"` (linje 69-75): fjern vilkåret `val.length >= 32`, slik at `UUID_RE` alltid brukes.
3. Bytt demo-id-ene med ekte UUID-er som faste konstanter: `seedDemoData` i `examples/taskhub/src/server.ts:18-65`, `PROJECT_ID` i `examples/taskhub/clients/web-ui/index.html:79`, og id-ene i `examples/taskhub/test/taskhub.e2e.test.ts` og `examples/nexus-erp/test/nexus-erp.e2e.test.ts`. Uten dette avviser steg 2 eksemplenes egne forespørsler.
4. I marketplace-hub: deklarer parameteren som `categories: f.array(f.uuid()).optional()` (`examples/marketplace-hub/spec/service.spec.ts:419`), og kjør `srv build`, `srv gen` og `srv diff` etter arbeidsflyten i `AGENTS.md`. `validateSpec` fanger ikke slike avvik, fordi `typeFamily` (`packages/srv-format/src/validate.ts:125-133`) legger `uuid`, `string`, `email` og `timestamp` i samme familie. En advarsel i `srv check` når en `string`-parameter sammenlignes med et `uuid`-felt, ville fanget det uten å endre formatet; en feil i `validateSpec` ville endret hva som er gyldig `srv.json`.
5. Heltallsgrensen for PostgreSQL (`INTEGER` er 32 bit) avgjøres i `sql-7`; `Number.isSafeInteger` kommer fra [HTTP-4](#http-4).
6. Regenerer alle eksemplene med `srv gen`.

Steg 2 er en strengere kontrakt for klienter som i dag sender id-er som ikke er UUID-er. Hvis det ikke er ønsket, er alternativet å beholde løsheten, fjerne `format: "uuid"` fra `fieldToJsonSchema` i `packages/srv-codegen/src/util.ts:46-49` og dokumentere at PostgreSQL krever ekte UUID-er.

**Regresjonstest.** I `examples/taskhub/test/taskhub.e2e.test.ts`: `createTask` med `project_id: "abc"` skal gi 422 med `field: "project_id"`, og `projectTasks` med `project_id: "p-1"` skal gi 422. For steg 1, som ikke kan nås med SQLite: bygg `createServer` fra `gen/router.ts` med en stubb av `DbAdapter` der `dialect` er `"postgres"` og `query` kaster `Object.assign(new Error("invalid input syntax for type uuid"), { code: "22P02" })`, kall et view, og krev 422 `ValidationError`.

**Utprøvd.** Ja, i en kopi av repoet: bare steg 1 (fire linjer i `mapDbError`), alle eksemplene regenerert; taskhub-ruteren med en stubbet `postgres`-adapter som kaster `22P02`, svarer 422 `ValidationError` på `projectTasks` (uendret kode: 500 `InternalError`); 88 av 88 tester grønne. Steg 2 til 4 er ikke prøvd, og ingen PostgreSQL-instans var med.

<a name="http-9"></a>

### HTTP-9: Tre håndkopierte node:http-broer uten feilhåndtering og uten grense på kroppen

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-14`; se også `runtime-2`, `blackbox-3`, `blackbox-17`, `examples-16`
- **Sted:** `examples/taskhub/src/main.ts:16-55`, `examples/campus-lms/src/server.ts:59-87`, `examples/marketplace-hub/src/server.ts:34-63`

**Hva er galt.** Hvert eksempel har sin egen kopi av broen fra `node:http` til `fetch`. Den leser hele kroppen inn i minnet før autentisering uten noen grense, bygger URL-en fra `Host`-headeren, og kaller `new Request(...)` og `server.fetch()` uten `try/catch`. En metode som `Request` ikke godtar (`TRACE`), eller en `Host` som ikke lar seg parse, kaster inne i den asynkrone lytteren og avslutter prosessen. Alle tre kaller `listen(port)` uten vertsnavn og lytter dermed på alle grensesnitt. Ingen pakke leverer en adapter, og `srv init` genererer ingen HTTP-bro, så hver app må skrive dette selv.

**Når det slår til.** Bare i eksempelkoden, derfor middels og ikke høy. Ingen innlogging trengs. taskhub ble kjørt; broene i campus-lms og marketplace-hub ble lest og har samme form.

**Bevis.** Mot taskhub: `TRACE /v1/health` uten innlogging ga prosessavslutning med kode 1 (`'TRACE' HTTP method is unsupported`), og `GET /v1/health` med `Host: [` ga det samme (`Failed to parse URL`). En uautentisert `POST` på 300 MB ble lest helt inn før svaret 401 kom etter 0,587 s; prosessens minnebruk (RSS) gikk fra 57 508 kB til 940 668 kB.

**Forslag til endring.**
1. Lag én hjelper, `serveNode(app, opts)`, i en ny fil `packages/srv-sql/src/node-http.ts`, og eksporter den fra `packages/srv-sql/src/index.ts`. `@srv/sql` er pakken eksemplene allerede bruker i kjøretid, den har ingen avhengigheter, og koden blir vanlig TypeScript som kan testes direkte. Hjelperen kan i stedet genereres som `gen/node.ts` hvis kjøretiden skal ligge samlet i generert kode.
2. Signaturen er `serveNode(app: { fetch(req: Request): Promise<Response> }, opts: { port: number; host?: string; maxBodyBytes?: number })`, med `max = opts.maxBodyBytes ?? 1_048_576`. Lytteren (se skissen) pakker alt i `try/catch`, avviser kropper over `max` med 413 både ut fra `Content-Length` og ved telling under lesing, ignorerer `Host` når URL-en bygges, svarer 400 når `new Request` kaster, og lytter på `127.0.0.1` som standard. Hjelpefunksjonen `problem(res, status, code)` skriver et `application/problem+json`-svar med `Connection: close`.
3. Bytt de tre broene med et kall til hjelperen. taskhub sin særbehandling av `/` og `/index.html` (`main.ts:19-23`) legges som en innpakning rundt `server.fetch` som returnerer en `Response` med HTML.
4. La `srv init` bruke samme hjelper i den genererte `src/server.ts` (`packages/srv-cli/src/commands.ts:79-92`), slik at nye apper ikke skriver broen selv.

```ts
// packages/srv-sql/src/node-http.ts, lytteren inne i serveNode(app, opts)
const server = createServer(async (req, res) => {
  try {
    if (Number(req.headers["content-length"] ?? 0) > max) return problem(res, 413, "PayloadTooLarge");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > max) return problem(res, 413, "PayloadTooLarge");
      chunks.push(chunk);
    }
    const method = req.method ?? "GET";
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
    }
    const body = method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks);
    let webReq: Request;
    try {
      webReq = new Request(new URL(req.url ?? "/", "http://localhost"), { method, headers, body });
    } catch {
      return problem(res, 400, "BadRequest"); // TRACE og andre metoder Request ikke godtar
    }
    const webRes = await app.fetch(webReq);
    res.writeHead(webRes.status, Object.fromEntries(webRes.headers));
    res.end(Buffer.from(await webRes.arrayBuffer()));
  } catch (err) {
    console.error(err);
    if (res.headersSent) res.destroy();
    else problem(res, 500, "InternalError");
  }
});
return server.listen(opts.port, opts.host ?? "127.0.0.1");
```

**Regresjonstest.** I `packages/srv-sql/test/sql.test.ts` (eller en ny `node-http.test.ts`): start `serveNode` på port 0 med en `app` som svarer 200, og send med `node:http` en `TRACE`-forespørsel (krev 400), en forespørsel med `Host: [` (krev 200), og en `POST` på 2 MB med `maxBodyBytes` 1 MB, både med `Content-Length` og med `Transfer-Encoding: chunked` (krev 413). Send til slutt en `app` som avviser, og krev 500. Etter hvert tilfelle skal en ny `GET` gi 200, som viser at prosessen og serveren lever. Lukk serveren i `afterEach`.

**Utprøvd.** Ja, i en kopi av repoet: bare lytteren i skissen, kjørt som ren JavaScript foran den genererte taskhub-ruteren (ikke lagt inn i `@srv/sql`, eksemplene eller `srv init`); `TRACE` ga 400, `Host: [` ga 200, 5 MB med `Content-Length` og med `Transfer-Encoding: chunked` ga 413, en `app` som avviser, ga 500, og `/v1/health` svarte 200 etterpå; ingen filer i repoet ble endret, så testene er ikke kjørt på nytt for dette.

<a name="http-10"></a>

### HTTP-10: Alle 500-svar kaster bort årsaken; `ServerConfig` har ingen loggekrok

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-16`; se også `blackbox-17`, `examples-16`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:25-29`, `packages/srv-codegen/src/emit-router.ts:548-555`, `packages/srv-codegen/src/emit-router.ts:882-918` (generert: `examples/taskhub/gen/router.ts:18-22`, `:541-548`, `:905-911`)

**Hva er galt.** Begge `catch`-blokkene gjør enhver feil som ikke er en `SrvDomainError`, om til `problemResponse(500, "InternalError", ...)` og slipper feilobjektet. Det finnes ikke noe kall til `console`, ingen logger og ingen `onError` i generert kode eller i `@srv/sql`, og `ServerConfig` har bare `db`, `authenticate`, `handlers` og `ports`. En handlerfeil, en SQL-feil eller en savepoint-feil fra adapteren etterlater dermed ingen spor på serveren. De to opprydningskallene for idempotens svelger også feil med `.catch(() => {})` (linje 900 og 909).

**Når det slår til.** Ved enhver uventet feil i et view eller en kommando, i alle apper som bruker den genererte ruteren. En utvikler kan pakke inn handlerne eller adapteren for å logge selv, men dokumentasjonen nevner ikke behovet.

**Bevis.** Et søk etter `console.` og `logger` i `examples/taskhub/gen/router.ts`, `examples/taskhub/gen/views.ts`, `packages/srv-codegen/src/emit-router.ts` og `packages/srv-sql/src/*.ts` ga ingen treff. Etter omtrent 30 HTTP 500-svar inneholdt serverloggen bare oppstartslinjene. Årsaken til 500-svarene i [HTTP-4](#http-4) lot seg bare finne ved å spørre `node:sqlite` direkte.

**Forslag til endring.**
1. I malen i `packages/srv-codegen/src/emit-router.ts`, `ServerConfig` (linje 25-29): legg til `onError?: (err: unknown, info: ErrorInfo) => void;` med typen `ErrorInfo` fra skissen.
2. Legg `error_id?: string` til `ProblemDetails` i `packages/srv-codegen/src/emit-types.ts:81-88` og til problemskjemaet i `packages/srv-codegen/src/emit-openapi.ts` (linje 546), og gi `problemResponse` (`emit-router.ts:43-63`) en valgfri femte parameter `errorId?: string` som legges inn i `problem`-objektet med `...(errorId ? { error_id: errorId } : {})`.
3. Legg hjelperen `internalError(err, info)` inn i `createServer` (se skissen). Den lager `errorId` med `generateUuidV7()`, som allerede er importert, og logger med `console.error` når `onError` ikke er satt.
4. Bruk hjelperen i begge `catch`-blokkene (linje 554 og 917) og i innpakningen fra [HTTP-1](#http-1). Kall `onError` også der opprydningen for idempotens i dag svelger feil (linje 900 og 909), uten å endre svaret.
5. I `packages/srv-codegen/src/emit-testing.ts`: la `TestHarnessConfig` (linje 48-50) ta imot `onError` og sende den videre til `createServer`, slik at tester kan kreve at ingen uventede feil oppsto.
6. Regenerer alle eksemplene med `srv gen`.

```ts
// slik koden skal se ut i generert gen/router.ts
export interface ErrorInfo {
  route: "view" | "command" | "options" | "router";
  name: string;
  actorId: string | null;
  errorId: string;
}

// inne i createServer
const internalError = (err: unknown, info: Omit<ErrorInfo, "errorId">): Response => {
  const errorId = generateUuidV7();
  try {
    if (config.onError) config.onError(err, { ...info, errorId });
    else console.error("[srv] InternalError", { ...info, errorId }, err);
  } catch {
    // en loggekrok som kaster, skal ikke endre svaret
  }
  return problemResponse(500, "InternalError", "An unexpected internal error occurred.", undefined, errorId);
};
```

**Regresjonstest.** I `examples/taskhub/test/taskhub.e2e.test.ts`: opprett en harness med en `createTask`-handler som kaster `new Error("boom")` og en `onError` som samler kallene. Krev status 500, at `onError` ble kalt én gang med samme feilobjekt og `info.name === "createTask"`, og at `res.body.error_id` er lik `info.errorId`. Legg til et tilfelle uten `onError` med `vi.spyOn(console, "error")`, og krev ett kall.

<a name="http-11"></a>

### HTTP-11: Ingen CSRF-sperre: kommandoer godtas med cookie, `text/plain` og fremmed `Origin`

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `blackbox-12`; se også `runtime-19`, `runtime-12`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:379`, `packages/srv-codegen/src/emit-router.ts:527`, `packages/srv-codegen/src/emit-router.ts:602`, `examples/clinic-care/src/auth.ts:66`, `examples/campus-lms/src/auth.ts:52-53`, `examples/fleet-dispatch/src/auth.ts:46-48`

**Hva er galt.** Ruteren parser kroppen som JSON uansett `Content-Type` og ser aldri på `Origin`. Tre eksempler henter økten fra en cookie. En tilstandsendrende kommando kan dermed sendes fra et fremmed nettsted som en enkel forespørsel med `text/plain`, som nettleseren ikke sender preflight for. Dokumentasjonen nevner verken CSRF, `Origin` eller `Content-Type`, så den som integrerer ruteren, får ikke vite at ansvaret ligger der.

**Når det slår til.** Tre vilkår må være oppfylt samtidig: `authenticate()` leser økten fra en cookie (clinic-care, campus-lms og fleet-dispatch gjør det), nettleseren sender cookien på tvers av nettsteder (`SameSite=None`, eller en nettleser uten `Lax` som standard), og kommandoen krever ikke `Idempotency-Key`. Kommandoer med `idempotency: "required"` er beskyttet i praksis, fordi headeren tvinger frem en preflight; 5 av 11 kommandoer i clinic-care er det ikke. Ingen av eksemplene har en innloggingsflyt eller setter en cookie, og ingen nettleser var med i forsøkene.

**Bevis.** Mot clinic-care med den leverte autentiseringen: `scheduleAppointment` med cookien `clinic_session`, `Content-Type: text/plain` og `Origin: https://evil.example` ga 200 og en lagret avtale. En kropp formet slik et HTML-skjema med `text/plain` sender den, ga også 200. `registerPatient`, som krever `Idempotency-Key`, ga 400 `MissingIdempotencyKey` uten headeren, og uten cookie var svaret 401. Mot taskhub over HTTP ga `createTask` 200 både med `Content-Type: text/plain` og uten `Content-Type`.

**Forslag til endring.**
1. I malen i `packages/srv-codegen/src/emit-router.ts`: legg til `isJsonRequest(req)` (se skissen), og svar `problemResponse(415, "UnsupportedMediaType", "Content-Type must be application/json.")` øverst i `POST`-grenene for views (linje 511) og kommandoer (linje 559), og i `handleSystemOptions` før kroppen leses (linje 379). Sjekken ligger før steg 1 og endrer ikke rekkefølgen i pipelinen. En forespørsel på tvers av opphav med `application/json` utløser preflight, som ruteren ikke besvarer med CORS-headere, så nettleseren stopper den.
2. Legg til `allowedOrigins?: string[]` i `ServerConfig`. Når listen er satt og forespørselen har en `Origin`-header som ikke står i den, svar 403 `OriginNotAllowed` på `POST`. Ikke sammenlign `Origin` med `req.url`: bak en omvendt proxy, og med hjelperen i [HTTP-9](#http-9), er opphavet i `req.url` ikke det nettleseren ser.
3. Skriv i `docs/AUTHORING-GUIDE.md` avsnitt 7 at ruteren krever `application/json`, at en cookie-basert `authenticate()` må sette `SameSite=Lax` eller `Strict`, og at CORS er utviklerens ansvar. `src/auth.ts` i eksemplene endres ikke; det krever uttrykkelig godkjenning etter `AGENTS.md`.
4. Regenerer alle eksemplene med `srv gen`. De genererte SDK-ene og testharnessen sender allerede `Content-Type: application/json`.

```ts
// slik koden skal se ut i generert gen/router.ts
function isJsonRequest(req: Request): boolean {
  const type = (req.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  return type === "application/json" || type.endsWith("+json");
}
```

**Regresjonstest.** I `examples/clinic-care/test/clinic-care.e2e.test.ts`: send `scheduleAppointment` gjennom `harness.fetch` med gyldig `x-srv-test-auth`, `Content-Type: text/plain` og `Origin: https://evil.example`, og krev 415 og at tabellen `appointment` er tom. Gjenta uten `Content-Type` (415) og med `application/json` (200). Når `allowedOrigins` finnes: samme forespørsel med `application/json` og fremmed `Origin` skal gi 403.

**Utprøvd.** Ja, i en kopi av repoet: bare steg 1, oppå endringene fra [HTTP-1](#http-1) til [HTTP-4](#http-4), alle eksemplene regenerert; `scheduleAppointment` med `text/plain` og uten `Content-Type` gir 415 og ingen lagret avtale (før: 200 og en lagret avtale), og `application/json` gir 200; 88 av 88 tester grønne. Steg 2 er ikke prøvd.

<a name="http-12"></a>

### HTTP-12: Web-UI-et i taskhub setter serverdata rett inn med `innerHTML` (lagret skriptinjeksjon)

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `blackbox-7`, `cli-hygiene-20`
- **Sted:** `examples/taskhub/clients/web-ui/index.html:92`, `examples/taskhub/clients/web-ui/index.html:100-101`, `examples/taskhub/clients/web-ui/index.html:117-142`, `examples/taskhub/src/main.ts:19-23`

**Hva er galt.** Siden som serveres på `/`, bygger tabellrader, nedtrekkslisten og feilmeldinger med template-strenger som tilordnes `innerHTML`, uten å escape oppgavetittel, navn, e-post, etikett på alternativer eller feiltekst. En tittel med et element som har en hendelseshandler, kjøres i nettleseren til alle som åpner listen. Siden har ingen CSP-header, og økttokenet ligger i `#token`-feltet. Siden kaller seg «srv/1 Reference Web Client», så dette er mønsteret folk kopierer. Funnet `cli-hygiene-20` var opprinnelig lavt og ble oppjustert til middels, fordi verifiseringen viste faktisk kjøring i en nettleser.

**Når det slår til.** Bare i eksempel-UI-et. Å plante krever rett til `createTask`: member, admin eller MCP-agentens API-nøkkel (rolle member); en viewer får 403. Skriptet kjører ved sidelasting for alle som åpner listen. I demoen er tokenene hardkodet og synlige i sidens `select`, så den praktiske skaden der er liten. Vekten ligger i at en agentidentitet kan kjøre skript i en menneskelig administrators økt.

**Bevis.** I Chromium mot en kjørende taskhub: en tittel med `<img src=x onerror=...>` ble lagret som member (200) og med agentens API-nøkkel (200). Da admin åpnet siden, kjørte handleren, to injiserte `<img>`-elementer lå i tabellen, og en mottaker på en annen port fikk `sess-admin-web`. Skript plantet av agenten kalte deretter `options.create`, som bare admin har lov til, og fikk 201. Svaret på `/` hadde ingen `Content-Security-Policy`. Siden bruker håndskrevne `fetch`-kall; `examples/taskhub/clients/web-ui/app.ts`, som bruker den genererte SDK-en, lastes ikke av `index.html`.

**Forslag til endring.**
1. I `examples/taskhub/clients/web-ui/index.html`: legg til hjelperen `el()` (se skissen), og skriv om `loadTasks` (linje 104-143, medregnet `$("rows").innerHTML = ""` på linje 114), `loadOptions` (linje 95-102) og `showError` (linje 91-93) til å bygge noder med `el()` og sette dem inn med `replaceChildren()`. Strenger blir da tekstnoder og tolkes aldri som HTML.
2. Bytt den innebygde `onclick="archive('${t.id}', ${t.version})"` (linje 140) med en knapp laget med `el("button", { className: "secondary", onclick: () => archive(t.id, t.version) }, "Arkiver")`.
3. I `examples/taskhub/src/main.ts:20`: send `X-Content-Type-Options: nosniff` sammen med HTML-en. En `Content-Security-Policy` uten `'unsafe-inline'` krever at skriptet flyttes til en egen fil; gjør det hvis siden skal være et forbilde.
4. `app.ts` brukes bare av e2e-testen (`examples/taskhub/test/taskhub.e2e.test.ts:11`) og kan derfor ikke slettes uten å endre testen. Enten la siden laste den bygde `app.js` som modul, eller skriv i en kommentar øverst i `index.html` at siden bevisst bruker håndskrevne `fetch`-kall, slik at referanseklienten og SDK-eksemplet ikke ser ut som samme kode.

Rammeverket har ingen sjekk som kunne fanget dette; UI-et er håndskrevet og ligger utenfor generert kode.

```js
// examples/taskhub/clients/web-ui/index.html, i <script>
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children); // strenger blir tekstnoder
  return node;
}

function showError(text) {
  $("msg").replaceChildren(...(text ? [el("div", { className: "error" }, text)] : []));
}

// i loadTasks, i stedet for $("rows").innerHTML = ...
$("rows").replaceChildren(...data.items.map((t) => el("tr", {},
  el("td", {}, el("code", {}, t.id.slice(0, 8))),
  el("td", {}, t.title),
  el("td", {}, el("span", { className: "badge" }, t.status)),
  /* kategori, ansvarlig, kostnad og versjon på samme måte */
)));
```

**Regresjonstest.** Uten nettleser og uten nye avhengigheter, i `examples/taskhub/test/taskhub.e2e.test.ts`: les `clients/web-ui/index.html` som tekst og krev at den ikke inneholder `innerHTML`, `outerHTML`, `insertAdjacentHTML` eller `onclick="`. Det hindrer at mønsteret kommer tilbake, men beviser ikke fravær av injeksjon; det gjør omskrivingen til `el()`.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="http-13"></a>HTTP-13 | `runtime-19` | Feil metode gir 404 i stedet for 405 med `Allow` (`GET` på en kommando, `HEAD /v1/health`, `OPTIONS`), 401-svar mangler `WWW-Authenticate`, og en ukjent kommando svarer 404 før autentisering mens et ukjent view svarer 401 (navnene står uansett i generert OpenAPI, så det avslører lite). | I `createServer` i `packages/srv-codegen/src/emit-router.ts`: svar 405 med `Allow` for kjente stier med feil metode, legg `WWW-Authenticate` på 401-svarene, og autentiser før 404-svaret for ukjent kommando (linje 561-564), slik view-grenen gjør på linje 514-518; regenerer med `srv gen`. | S |
| <a name="http-14"></a>HTTP-14 | `blackbox-17` | Svarene har ingen `Cache-Control` eller `X-Content-Type-Options`, et view med ugyldig JSON-kropp behandles som `{}`, og dokumentasjonen sier ikke at CORS, ratebegrensning og kroppsgrense ligger utenfor ruteren; kroppsgrense, logging og ukjente parametre er dekket av [HTTP-9](#http-9), [HTTP-10](#http-10) og [HTTP-6](#http-6). | Sett `Cache-Control: no-store` og `X-Content-Type-Options: nosniff` i `jsonResponse` og `problemResponse` (`emit-router.ts:33-63`) og i de to svarene kommandogrenen bygger selv (linje 676-685 og 875-881), bytt `.catch(() => ({}))` på linje 527 med et 422-svar, og list i `docs/AUTHORING-GUIDE.md` avsnitt 7 hva ruteren ikke gjør; regenerer med `srv gen`. | S |
| <a name="http-15"></a>HTTP-15 | `blackbox-13` | Innloggede innringere (og anonyme på offentlige views) kan fremkalle 500 uten tilstandsendring: view- og kommandonavn som `__proto__` og `constructor`, en `in`-liste med 40 000 elementer og en `contains`-nål fra omtrent 50 000 tegn på SQLite; se også `sql-14`. | Navneoppslagene rettes av `own()` i [HTTP-1](#http-1); legg i `executeView` (`packages/srv-codegen/src/emit-views.ts:212-217`) en grense på 1 000 elementer for lister og 1 000 tegn for parametre som brukes med `contains` eller `starts_with`, og svar 422; regenerer med `srv gen`. | S |
| <a name="http-16"></a>HTTP-16 | `runtime-20` | Fem småfeil i pipeline og repo: `sort_by` med 3 000 oppføringer gir 500, `limit` over `max_limit` klippes stille, `cache_domain_errors` lagrer også pipelinens egne 403-svar (dokumentert i `docs/SRV-1-SPEC.md:161-163`), `findOne` kaster når den tas ut av repo-objektet fordi den bruker `this.findMany`, og `executeView` tolker enhver feil med «cursor» eller «JSON» i meldingen som ugyldig markør. | I `emit-views.ts:228-248`: avvis `sort_by` med duplikater eller flere oppføringer enn tillatte felt; returner den faktiske grensen som `page_info.limit` (`packages/srv-sql/src/guarded-cte.ts:28-31` og `:702-705`, `emit-types.ts:76-79` og `emit-openapi.ts:212-218`); i `emit-router.ts:184-187`: la `findOne` kalle en lukket `findMany`-funksjon; la `decodeCursor` i `packages/srv-sql/src/guarded-cte.ts:56-63` kaste en egen `InvalidCursorError` som `emit-views.ts:281` sjekker med `instanceof`; `cache_domain_errors` er dokumentert atferd og endres ikke; regenerer med `srv gen`. | M |
| <a name="http-17"></a>HTTP-17 | `emitters-11` | SDK-ens `onInvalidate` leser bare headeren `X-Srv-Invalidates` og ser bort fra `meta.invalidates` i kroppen; nedjustert fra middels til lav fordi en nettleserklient på et annet opphav ikke når API-et i det hele tatt før utvikleren selv legger til CORS. | I `packages/srv-codegen/src/emit-clients.ts:149-162`: les listen fra `data.meta.invalidates` først og bruk headeren som reserve; regenerer med `srv gen`. | S |
| <a name="http-18"></a>HTTP-18 | `emitters-15` | SDK-typen lover `SrvOptionRow` med `created_at` og `updated_at` fra `options.create` og `options.update`, men svarene i `emit-router.ts:410` og `:435-443` mangler de to feltene (ikke verifisert uavhengig; koden viser det samme). | Legg `created_at` og `updated_at` til de to svarene i `handleSystemOptions` (for `create`: `now` i begge; for `update`: `existing.created_at` og `now`), og typ `setKey` som `ChoiceSetKey` i `emit-clients.ts:63-88`; regenerer med `srv gen`. | S |
| <a name="http-19"></a>HTTP-19 | `emitters-20` | Generert kode kompilerer ikke med `exactOptionalPropertyTypes` (38 feil), `noPropertyAccessFromIndexSignature` (68 feil) eller `isolatedDeclarations` (3 feil), hver klientfil definerer sin egen `SrvClientError` slik at `instanceof` ikke virker på tvers, og SDK-en lager en ny tilfeldig `Idempotency-Key` per kall (ikke verifisert uavhengig). | I `emit-clients.ts`: skriv `...(opts?.signal ? { signal: opts.signal } : {})` der `signal: opts?.signal` står i dag, flytt `ClientConfig`, `SrvClientError` og `request` til én generert fil `clients/_runtime.ts` (registreres i `generateAll` i `packages/srv-codegen/src/generate.ts`), og dokumenter i `docs/AUTHORING-GUIDE.md` avsnitt 7 at `idempotencyKey` må sendes inn for trygge gjentak. | M |
| <a name="http-20"></a>HTTP-20 | `blackbox-15` | En kommando med mål svarer som standard 404 når posten mangler og 403 når den finnes uten tilgang, så eksistens avsløres; dette er tilsiktet design med dokumentert fravalg (`docs/SRV-1-SPEC.md:156`), og fravalget virker først fullt ut etter [HTTP-2](#http-2). | Ingen kodeendring i ruteren; skriv i `docs/AUTHORING-GUIDE.md` avsnitt 6 at `on_not_found: "forbid"` bør settes når målentiteten har radpolicy, og vurder en advarsel i `srv check` for det tilfellet (en ny diagnose endrer ikke hva som er gyldig `srv.json`). | S |
| <a name="http-21"></a>HTTP-21 | – | Observert under verifiseringen og i utviklereksperimentet: en handler kan kaste `SrvDomainError` med en kode som ikke står i kommandoens `errors`, og ruteren sender den uendret til klienten (`emit-router.ts:912-914`), så feillisten i spesifikasjonen, OpenAPI og SDK-typene er ikke en lukket kontrakt; en prøvehandler som kastet koden `Teapot` med status 418, fikk 418 tilbake, og `packages/srv-format/src/diff.ts` sammenligner ikke `errors`, så `srv diff` melder heller ikke nye koder. | Pakk `await handler(input, ctx)` (`emit-router.ts:854`) i en `try/catch` som gjør en `SrvDomainError` med kode utenfor `cmdDef.errors` om til en vanlig `Error`, slik at svaret blir 500 og feilen logges ([HTTP-10](#http-10)), og skriv i `docs/AUTHORING-GUIDE.md` avsnitt 6 at handlere bare kan kaste deklarerte koder; regenerer med `srv gen`. Prøvd i en kopi av repoet: 418 ble til 500, og 88 av 88 tester var grønne. | S |
| <a name="http-22"></a>HTTP-22 | – | Observert i utviklereksperimentet: `createTestHarness` har `seedUser` og `seedOption`, men ingen måte å sette inn entitetsrader på (`packages/srv-codegen/src/emit-testing.ts:238-258`), så tester må skrive rå SQL; eksempeltestene har 38 linjer med `db.execute(` eller `db.exec(`. | Generer en typet `seedRow(entity, data)` i `emitTesting` som fyller systemfelt og standardverdier slik `insert` i `makeReadWriteRepo` gjør (`emit-router.ts:250-283`), og nevn den i `docs/AUTHORING-GUIDE.md` avsnitt 8; regenerer med `srv gen`. | S |

## PostgreSQL, DDL og migrering

På en ekte PostgreSQL 18.7 laster `schema.postgres.sql` for alle sju eksempelappene uendret og uten feil, og den genererte taskhub-ruteren virker ende til ende gjennom `createPostgresAdapter` (skjuling av felt, 403 fra radpolicy, idempotent replay, 409 ved optimistisk lås, outbox-rader). Ingen test i repoet kjører likevel mot PostgreSQL ([PG-5](#pg-5)), og derfor har feil som bare finnes der, overlevd: en gyldig spesifikasjon med en fremmednøkkelsyklus gir DDL som ikke kan lastes ([PG-1](#pg-1)), og keyset-paginering på tidsstempler går i løkke eller mister rader ([PG-2](#pg-2)). I tillegg finnes det ingen migreringsvei for en database som allerede har data ([PG-3](#pg-3)). [PG-1](#pg-1) og [PG-2](#pg-2) betyr mest, fordi de rammer vanlige, gyldige spesifikasjoner på den databasen dokumentasjonen peker ut som mål. Endringene for [PG-1](#pg-1), [PG-2](#pg-2), [PG-4](#pg-4), [PG-6](#pg-6), [PG-7](#pg-7) og [PG-8](#pg-8) er prøvd i en kopi av repoet; diffene som er gjengitt, er laget mot koden slik den er sjekket inn, og hver av dem kan legges inn alene.

<a name="pg-1"></a>

### PG-1: PostgreSQL-DDL kan ikke lastes når spesifikasjonen har en fremmednøkkelsyklus

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-4`
- **Sted:** `packages/srv-sql/src/ddl.ts:173-208`, `packages/srv-sql/src/ddl.ts:359-366`, `packages/srv-sql/src/ddl.ts:376-377`

**Hva er galt.** `generateDDL` skriver alle fremmednøkler inline i `CREATE TABLE`. `topoSortEntities` bryter en syklus ved å returnere uten varsel når den møter en entitet som allerede er under besøk, slik at én tabell i syklusen opprettes før tabellen den peker på. SQLite godtar referanser til tabeller som ikke finnes ennå; PostgreSQL gjør det ikke. En spesifikasjon som `validateSpec` godkjenner, gir dermed en `schema.postgres.sql` som ikke kan lastes. Validatorens egen feilmelding for påkrevde sykluser (`CIRCULAR_REQUIRED_FK`, `packages/srv-format/src/validate.ts:1410`) anbefaler nettopp mønsteret som feiler: «Make at least one FK .optional()/.nullable()».

**Når det slår til.** Bare på PostgreSQL, og likt på 16.16 og 18.7 (feilen har ikke noe med `uuidv7()`-kravet å gjøre). Det kreves en syklus av fremmednøkler over to eller flere tabeller der minst én kan være `NULL` (`.optional()` eller `.nullable()`). Entiteter får som standard `created_by_id` som peker på `User`, så enhver valgfri fremmednøkkel fra `User` til en annen entitet er en slik syklus. `User.organization_id` er standardformen for en app med flere tenanter. Selvreferanser (`Category.parent_id`) går bra, og syklusen forsvinner hvis den refererte entiteten setter `track_creator: false`. SQLite er ikke berørt. Ingen av de sju eksempelappene har en slik syklus, og det er grunnen til at feilen ikke er oppdaget.

**Bevis.** Verifiseringen brukte en spesifikasjon med `user_entity.fields.organization_id = f.ref("Organization").optional()` og en entitet `Organization`. `validateSpec` ga `valid=true` uten advarsler, og SQLite lastet skjemaet. PostgreSQL 16.16 (med en `uuidv7()`-funksjon lagt inn) ga 4 feil og 0 av 2 applikasjonstabeller: `relation "user" does not exist` for `CREATE TABLE "organization"` og `relation "organization" does not exist` for `CREATE TABLE "user"`, og de to indeksene feilet som følge av det. Sendt i ett kall, slik `db.exec` gjør gjennom `pg`, er lasten atomisk, og ingen tabeller blir opprettet. Varianten `Department.lead_id` (valgfri) mot `Employee.department_id` ga også 4 feil, og bare `user` ble opprettet. PostgreSQL 18.7 ga de samme feilene med de samme filene. Kontroller: samme spesifikasjon med `track_creator: false` på `Organization` ga 0 feil, og en selvreferanse ga 0 feil.

Reproduksjon (krever `pnpm install && pnpm -r build` og en tom PostgreSQL 18-database). Lagre midlertidig som `examples/taskhub/repro-fk.mjs`:

```js
import { validateSpec } from "@srv/format";
import { allow, defineService, desugarService, entity, f } from "@srv/spec";
import { generateDDL } from "@srv/sql";
const spec = desugarService(defineService({
  service: { id: "tenant", name: "Tenant", version: "1.0.0" },
  clients: { web: { label: "Web", actor_kind: "user", auth: "session", default_exposed: true } },
  auth: { roles: ["member", "admin"], default_role: "member" },
  user_entity: { fields: { organization_id: f.ref("Organization").optional() } },
  entities: [
    entity("Organization", { fields: { name: f.string() }, visibility: { row: allow.authenticated() } }),
  ],
  views: [],
  commands: [],
}));
console.error("valid:", validateSpec(spec).valid); // true
process.stdout.write(generateDDL(spec, "postgres"));
```

Kjør `node examples/taskhub/repro-fk.mjs | psql "$PGURL"`. Mot PostgreSQL 18.7 gir det 4 feil (`relation "user" does not exist` og `relation "organization" does not exist`, to ganger hver), og bare de tre `_srv_*`-tabellene blir opprettet.

**Forslag til endring.**
1. I `generateDDL` (`packages/srv-sql/src/ddl.ts:306-393`): hold et sett `created` over entiteter som har fått sin `CREATE TABLE`. Når `dialect === "postgres"` og en fremmednøkkel peker på en annen entitet som ikke ligger i `created` ennå, skrives nøkkelen ikke inline, men som `ALTER TABLE ... ADD CONSTRAINT` etter alle tabellene. Selvreferanser og referanser til `_srv_options` forblir inline.
2. Pakk hver utsatt nøkkel i en `DO`-blokk som først slår opp i `pg_constraint`. DDL-en er skrevet for å kunne kjøres på nytt (`IF NOT EXISTS`), og eksempelserverne kjører skjemaet ved hver oppstart (`examples/taskhub/src/server.ts:12-16`), men PostgreSQL har ingen `ADD CONSTRAINT IF NOT EXISTS`.
3. La SQLite-grenen være uendret. Inline-nøkler med referanse fremover virker der, og SQLite kan ikke legge til en fremmednøkkel med `ALTER TABLE`.
4. Regenerer alle eksemplene med `srv gen`. `schema.postgres.sql` skal være uendret for alle sju, siden ingen av dem har en syklus; det er en nyttig kontroll på at endringen bare treffer sykluser.

```diff
--- a/packages/srv-sql/src/ddl.ts
+++ b/packages/srv-sql/src/ddl.ts
@@ -305,4 +305,6 @@ export function generateDDL(spec: SrvSpec, dialect: SqlDialect): string {
 
   // Application entity tables
+  const created = new Set<string>();
+  const deferredFks: string[] = [];
   for (const entityName of topoSortEntities(spec)) {
     const ent: EntityDef = spec.entities[entityName]!;
@@ -361,7 +363,21 @@ export function generateDDL(spec: SrvSpec, dialect: SqlDialect): string {
         const onDelete = onDeleteByFk.get(fname);
         const onDeleteSql = onDelete ? (ON_DELETE_SQL[onDelete] ?? "") : "";
-        fkLines.push(
-          `  FOREIGN KEY (${quoteIdent(fname)}) REFERENCES ${quoteIdent(targetTbl)}(${quoteIdent(fdef.references.field)})${onDeleteSql}`,
-        );
+        const refEntity = fdef.references.entity;
+        const fkSql = `FOREIGN KEY (${quoteIdent(fname)}) REFERENCES ${quoteIdent(targetTbl)}(${quoteIdent(fdef.references.field)})${onDeleteSql}`;
+        const pointsForward =
+          dialect === "postgres" &&
+          refEntity !== SRV_OPTION_ENTITY &&
+          refEntity !== entityName &&
+          !created.has(refEntity);
+        if (!pointsForward) {
+          fkLines.push(`  ${fkSql}`);
+        } else {
+          // PostgreSQL rejects a reference to a table that does not exist yet (FK cycle).
+          const name = `fk_${ent.table}_${fname}`.slice(0, 63);
+          const tbl = quoteIdent(ent.table);
+          deferredFks.push(
+            `DO $$ BEGIN\n  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = ${sqlLiteral(name, dialect)} AND conrelid = ${sqlLiteral(tbl, dialect)}::regclass) THEN\n    ALTER TABLE ${tbl} ADD CONSTRAINT ${quoteIdent(name)} ${fkSql};\n  END IF;\nEND $$;`,
+          );
+        }
       }
     }
@@ -391,5 +407,7 @@ export function generateDDL(spec: SrvSpec, dialect: SqlDialect): string {
       stmts.push(indexStmts.join("\n"));
     }
+    created.add(entityName);
   }
+  stmts.push(...deferredFks);
 
   return `${stmts.join("\n\n")}\n`;
```

**Regresjonstest.** Ny test i `packages/srv-sql/test/sql.test.ts` som bygger spesifikasjonen over og kaller `generateDDL(spec, "postgres")`. Den skal kontrollere at hver `REFERENCES "x"` inne i en `CREATE TABLE "y"` enten peker på en tabell som er opprettet tidligere i teksten eller på `y` selv, at teksten inneholder `ALTER TABLE "organization" ADD CONSTRAINT "fk_organization_created_by_id"`, og at `generateDDL(spec, "sqlite")` fortsatt laster i `createSqliteAdapter(":memory:")`. I PostgreSQL-suiten fra [PG-5](#pg-5): last DDL-en to ganger i en tom database og kontroller at `organization` og `user` finnes og at `pg_constraint` har to fremmednøkler.

**Utprøvd.** Ja, i en kopi av repoet: diffen over; spesifikasjonen fra reproduksjonen, `Department`/`Employee`-varianten og en syklus over tre tabeller lastet uten feil på PostgreSQL 18.7 og på 16.16 med en `uuidv7()`-funksjon, også ved andre lasting og i ett kall gjennom `createPostgresAdapter.exec`, med alle fremmednøklene på plass (2, 2 og 3), og `srv gen` ga uendret `schema.postgres.sql` for alle sju eksemplene; 88 av 88 tester grønne.

<a name="pg-2"></a>

### PG-2: Keyset-paginering på PostgreSQL går i løkke eller mister rader ved mikrosekund-tidsstempler

- **Alvorlighet:** høy · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra middels til høy
- **Funn:** `sql-6` (se også `sql-8`, `emitters-1`)
- **Sted:** `packages/srv-sql/src/guarded-cte.ts:691-698`, `packages/srv-sql/src/guarded-cte.ts:52-54`, `packages/srv-sql/src/ddl.ts:140-141`, `packages/srv-sql/src/ddl.ts:338-339`

**Hva er galt.** `executeViewQuery` bygger neste cursor av råverdiene i siste rad og serialiserer dem med `JSON.stringify`. `pg` returnerer `TIMESTAMPTZ` som et JavaScript-`Date`, som har millisekundpresisjon, mens PostgreSQL lagrer mikrosekunder. Cursoren inneholder derfor et avkortet tidsstempel, og predikatet for neste side (`created_at > $ms OR (created_at = $ms AND id > $id)`) treffer rader som allerede er levert. En klient som følger `next_cursor`, får samme side om og om igjen, får duplikater, eller mister rader uten feilmelding.

**Når det slår til.** Bare på PostgreSQL, og bare når et view sorteres på en `timestamp`-kolonne med verdier som har finere oppløsning enn millisekunder. Den genererte koden bak `ctx.tx` (`insert` og `update`) lager aldri slike verdier; den skriver `new Date().toISOString()`. Verdiene kommer fra DDL-ens egen `DEFAULT NOW()`, fra seed-skript, import og andre som skriver med SQL, eller fra klienten: inputvalideringen godtar seks desimaler (`packages/srv-codegen/src/emit-views.ts:81-83` bruker `Date.parse`), `examples/fleet-dispatch/src/handlers/telemetry.ts:47` lagrer `input.recorded_at` uendret, og et view i samme app sorterer på `recorded_at` (`examples/fleet-dispatch/spec/service.spec.ts:560`). Symptomet avhenger av tidsavstanden mellom radene: en endeløs, identisk side når minst `limit` rader ligger mellom den avkortede cursoren og siste rad (alltid ved masseinnsetting i én transaksjon), ellers overlappende sider ved stigende sortering og rader som hoppes over ved synkende. Sortering på `id`, enum, heltall eller tidsstempler med millisekundpresisjon virker. SQLite er ikke berørt. Alvorligheten er hevet til høy fordi gyldig klientinput når fram til feilen og fordi rader forsvinner stille ved synkende sortering. Klientveien er ikke kjørt ende til ende; databasesiden er bevist.

**Bevis.** Verifiseringen kjørte taskhub (`dist/srv.json` og `gen/schema.postgres.sql`) gjennom `createPostgresAdapter` med `pg` 8 på PostgreSQL 16.16, med 5 rader og `limit: 2`:
- Rader satt inn med kolonnens standardverdi, sortert stigende på `created_at`: lagret verdi `...46.607125+00`, cursor etter side 1 `...46.607Z`. Sidene ble `#1,#2` hver gang, og `has_more` var fortsatt sann etter 8 sider.
- De samme radene sortert synkende: `#5,#4`, deretter `#2,#1`. Rad #3 ble aldri returnert.
- Identiske mikrosekundverdier (én transaksjon): `#1,#2` uten ende.
- ISO-streng fra klient med seks desimaler: `#1,#2` uten ende.
- Kontroller: rader med millisekundpresisjon ga `#1,#2`, `#3,#4`, `#5`. Sortering på `id` og `status` var riktig, og rader opprettet gjennom den genererte ruteren paginerte riktig.
- PostgreSQL 18.7: de to siste tilfellene gikk i løkke på samme måte, og radene med standardverdi ga overlappende sider (`#1,#2`, `#2,#3`, `#3,#4`, `#4,#5`).

Reproduksjon i én setning: last `examples/taskhub/gen/schema.postgres.sql` i PostgreSQL 18, sett inn fem `task`-rader i én transaksjon uten å oppgi `created_at`, kall `executeViewQuery` gjennom `createPostgresAdapter` med `limit: 2` og `sort_by: [{ field: "created_at", dir: "asc" }]`, og følg `next_cursor`.

**Forslag til endring.**
1. I `sqlType` (`packages/srv-sql/src/ddl.ts:140-141`): returner `"TIMESTAMPTZ(3)"` for `timestamp` på PostgreSQL. Da runder databasen til millisekunder ved skriving, også for `DEFAULT NOW()` og for klientverdier med flere desimaler, og cursoren blir eksakt.
2. Gjør det samme i de hardkodede systemtabellene (`ddl.ts:237-238`, `251-252`, `263-264`), slik at alle tidsstempler har samme presisjon.
3. For en PostgreSQL-database som allerede finnes: `ALTER TABLE "<tabell>" ALTER COLUMN "<kolonne>" TYPE TIMESTAMPTZ(3)` for hver `timestamp`-kolonne. Setningen skriver om tabellen og runder eksisterende verdier. Ta den med i migreringsveiledningen fra [PG-3](#pg-3).
4. Regenerer alle eksemplene med `srv gen` (`schema.postgres.sql` endres).
5. Kanoniser tidsstempler i inputvalideringen til `new Date(val).toISOString()`. Mangelen på kanonisering er beskrevet under `sql-8` og `emitters-1`, der den gir feil rekkefølge på SQLite. Her har den en mindre følge: PostgreSQL runder, mens JavaScript kutter, så uten kanonisering kan svaret fra en kommando avvike fra lagret verdi med ett millisekund.

**Regresjonstest.** I PostgreSQL-suiten fra [PG-5](#pg-5): sett inn fem rader med kolonnens standardverdi i én transaksjon, paginer med `limit: 2` stigende og synkende på `created_at`, og kontroller at hver `id` returneres nøyaktig én gang og at siste side har `has_more: false`. Uten database, i testen på `packages/srv-sql/test/sql.test.ts:313-333`: `expect(ddl).not.toMatch(/TIMESTAMPTZ(?!\(3\))/)`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1, 2 og 4 (sju linjer i `ddl.ts`, eksemplene regenerert); før endringen gikk tre av de fire tilfellene fra beviset i løkke på PostgreSQL 18.7 (standardverdi stigende, én transaksjon, klientstreng med seks desimaler), etter endringen ga alle fire, også synkende sortering, hver rad nøyaktig én gang på 18.7 og 16.16, og setningen i punkt 3 rundet eksisterende verdier (`...23.662575` ble `...23.663`); 88 av 88 tester grønne.

<a name="pg-3"></a>

### PG-3: Ingen migreringsvei: regenerert skjema endrer ikke en database som finnes fra før

- **Alvorlighet:** middels · **Omfang:** L · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-13`, `examples-7` (se også `runtime-16`, `format-9`)
- **Sted:** `packages/srv-sql/src/ddl.ts:377`, `packages/srv-sql/src/ddl.ts:215-396`, `packages/srv-format/src/diff.ts:221-246`, `packages/srv-cli/src/commands.ts:295-303`, `packages/srv-cli/src/bin.ts:16-27`, `README.md:36`

**Hva er galt.** `generateDDL` skriver bare `CREATE TABLE IF NOT EXISTS` og `CREATE INDEX IF NOT EXISTS`. Generatoren har ingen `ALTER`, og `renamed_from` leses bare av `diffSpecs`. Når spesifikasjonen endres og det regenererte skjemaet kjøres mot en database som finnes fra før, går det uten feil og uten at noe endres. `srv diff` skriver `[SAFE] ADD_FIELD` og avslutter med kode 0, og notatet for omdøping sier «Non-destructive ALTER TABLE RENAME» selv om ingen SQL blir laget. Ny kode starter deretter rent mot den gamle databasen og svarer 500 under kjøring uten at noe logges (se `runtime-16`). CLI-en har ingen migreringskommando, og AGENTS.md forbyr håndredigering av `gen/`.

**Når det slår til.** For enhver varig database (SQLite-fil eller PostgreSQL) som er opprettet av en tidligere versjon av spesifikasjonen, etter at et felt er lagt til eller omdøpt eller en enum er endret. Den genererte `insert` lister alle felt i spesifikasjonen (`packages/srv-codegen/src/emit-router.ts:250-283`), så hver `INSERT` i den endrede entiteten feiler etter at et hvilket som helst felt er lagt til, også et valgfritt felt eller et felt med standardverdi. Et view feiler bare hvis det projiserer den nye kolonnen; oppdateringer og urørte view virker videre. Nye databaser og databaser i minnet er ikke berørt, og det er alt testene og eksemplene bruker. Omveien i dag er håndskrevne `ALTER`-setninger som holdes utenfor `gen/`.

**Bevis.** Verifiseringen, første forsøk: v1 med `Note { title }`, v2 med `Note { headline: f.string().renamedFrom("title"), priority }`. Begge var gyldige, og `diffSpecs` ga `RENAME_FIELD headline` og `ADD_FIELD priority`. Å kjøre v2-DDL-en på v1-databasen ga ingen feil, verken på SQLite eller PostgreSQL 16.16, og kolonnene var fortsatt `id,created_at,updated_at,version,title`. v2-viewet kastet `no such column: _t.headline` (SQLite) og `column _t.headline does not exist` (PostgreSQL). v2-DDL-en inneholdt 0 `ALTER`-setninger.

Andre forsøk, taskhub med en SQLite-fil fra v1 og to nye felt på `Task` (`due_at` valgfri, `priority` heltall med standardverdi 0): `srv check` ga 0 feil, `srv diff --fail-on-security-review` skrev `[SAFE] ADD_FIELD Task.due_at` og `[SAFE] ADD_FIELD Task.priority` med kode 0, `srv gen` ga 14 filer uten `ALTER`, og `tsc` gikk gjennom. Oppstart av v2 mot v1-databasen gikk bra. `projectTasks` svarte 200 med 5 rader, `createTask` svarte 500 `InternalError`, `archiveTask` svarte 200, og det kom 0 kall til `console.*` og ingenting på stderr. Med de to feltene lagt til i `projectTasks.fields` svarte viewet 500, mens de to andre viewene svarte 200. Kontroll på ny database med v2: `createTask` 200 og `projectTasks` 200.

`examples-7` ble meldt som høy og er justert til middels: dokumentasjonen lover ikke migrering, og det finnes en manuell omvei. Dokumentasjonen nevner heller ikke migrering under «Deliberate Non-Goals» i `docs/LESSONS-LEARNED.md`, så dette er et udokumentert hull og ikke et erklært ikke-mål. `README.md:36` omtaler «schema evolution tests», og `README.md:69` lister «evolution» blant det testsuiten dekker, men testen på `examples/taskhub/test/taskhub.e2e.test.ts:317-342` kontrollerer bare klassifiseringen i diffen og at `tsc` feiler; ingen database blir migrert noe sted i repoet.

**Forslag til endring.**
1. Stopp ved oppstart (lite arbeid, størst effekt): ny funksjon `findSchemaDrift(db, spec)` i `packages/srv-sql/src/ddl.ts`, eksportert fra `packages/srv-sql/src/index.ts`. Den leser faktiske kolonnenavn for hver entitet og returnerer `"<tabell>.<kolonne>"` for hvert felt i spesifikasjonen som mangler. Kall den rett etter `db.exec(ddl)` der eksempelserverne laster skjemaet (`initializeSchema` i `examples/taskhub/src/server.ts:12-16`, og tilsvarende i de andre eksemplene som laster skjemaet selv), og kast en feil med listen, slik at serveren nekter å starte i stedet for å svare 500 senere.
2. Generer migrerings-SQL: trekk kolonnedefinisjonen i løkken i `generateDDL` (`ddl.ts:321-367`) ut i en hjelpefunksjon `columnSql(...)`, og legg til `generateMigrationSql(oldSpec, newSpec, dialect)` som går gjennom `diffSpecs(oldSpec, newSpec).dbChanges`. `ADD_ENTITY` gir tabellens `CREATE TABLE` og skrives først, `ADD_FIELD` gir `ALTER TABLE ... ADD COLUMN <columnSql>`, og `RENAME_FIELD` gir `ALTER TABLE ... RENAME COLUMN "<fra>" TO "<til>"`. `DROP_FIELD`, `DROP_ENTITY`, `CHANGE_FIELD_TYPE` og `ADD_FIELD` for en `NOT NULL`-kolonne uten standardverdi skrives som kommentarlinjer (`-- MANUAL: ...`) som ikke kan kjøres: eksisterende rader trenger en verdi, og begge databasene avviser en slik `ADD COLUMN` når tabellen har rader. I `ADD COLUMN` må fremmednøkkel og enum-`CHECK` stå på selve kolonnen (`REFERENCES ...`, `CHECK (...)`), ikke som egne tabell-linjer slik `generateDDL` skriver dem i dag. Nye indekser trenger ingen egen setning; det regenererte skjemaet oppretter dem når det kjøres etter migreringen.
3. CLI: `srv diff <old> <new> --sql sqlite|postgres` i `packages/srv-cli/src/bin.ts:60-76` og `runDiff` (`packages/srv-cli/src/commands.ts:270-315`), som skriver resultatet fra punkt 2 til stdout. `bin.ts:61` regner alt som ikke starter med `--`, som posisjonsargument, så verdien etter `--sql` må hoppes over slik `test-auth` gjør for `--snapshot` (`bin.ts:79-85`). Migreringsfiler må lagres utenfor `gen/`, siden `writeGeneratedFiles` sletter hele katalogen (`packages/srv-codegen/src/generate.ts:56`).
4. Ordlyd: bytt merkelappen `SAFE` i `commands.ts:298` til `NON-DESTRUCTIVE`, skriv en avsluttende linje når `diff.dbChanges.length > 0` om at eksisterende databaser må migreres, og rett notatet i `packages/srv-format/src/diff.ts:235` slik at det ikke antyder at en `ALTER` blir kjørt.
5. Dokumentasjon: endre «schema evolution tests» til «schema diff tests» i `README.md:36` og «evolution» til «schema diff» i `README.md:69`, og legg til et avsnitt i `docs/AUTHORING-GUIDE.md` del 8 om at `schema*.sql` bare er for tomme databaser, med arbeidsflyten fra punkt 1 til 3.

Endringer i enum-verdier og invarianter ligger i `CHECK`-betingelser og rapporteres bare som kontraktsendringer (`ENUM_VALUE_ADDED`, `INVARIANT_CHANGED`), ikke som `dbChanges` (se `format-9`). De må inntil videre skrives for hånd, og på SQLite krever det at tabellen bygges på nytt.

```ts
// packages/srv-sql/src/ddl.ts (krever: import type { DbExecutor } from "./adapter.js")
export async function findSchemaDrift(db: DbExecutor, spec: SrvSpec): Promise<string[]> {
  const missing: string[] = [];
  for (const ent of Object.values(spec.entities)) {
    const rows =
      db.dialect === "postgres"
        ? await db.query<{ name: string }>(
            `SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1`,
            [ent.table],
          )
        : await db.query<{ name: string }>(`PRAGMA table_info(${quoteIdent(ent.table)})`);
    const actual = new Set(rows.map((r) => r.name));
    for (const fname of Object.keys(ent.fields)) {
      if (!actual.has(fname)) missing.push(`${ent.table}.${fname}`);
    }
  }
  return missing;
}
```

Skissen og SQL-formene i punkt 2 er kjørt som skript utenfor repoet, ikke lagt inn i koden. `findSchemaDrift` ga tom liste for taskhub med uendret spesifikasjon, og `task.due_at` og `task.priority` etter at de to feltene var lagt til og det regenererte skjemaet var kjørt på nytt, både på SQLite og PostgreSQL 18.7. På SQLite, med en rad i tabellen, ble `ADD COLUMN` med `DEFAULT`, med `REFERENCES` og med `CHECK` på kolonnen godtatt, `RENAME COLUMN` beholdt verdien, og `ADD COLUMN ... NOT NULL` uten standardverdi ble avvist; PostgreSQL 18.7 avviste den også.

**Regresjonstest.** I `packages/srv-sql/test/sql.test.ts`: opprett en SQLite-database i minnet fra v1 (`Note { title }`) og sett inn én rad. Kontroller at `findSchemaDrift(db, v2)` returnerer `note.headline` og `note.priority`. Kjør `generateMigrationSql(v1, v2, "sqlite")`, og kontroller at avviket er tomt, at `executeViewQuery` på et v2-view returnerer den gamle raden med `headline` lik den gamle tittelen, og at en ny rad kan settes inn. Samme test i PostgreSQL-suiten fra [PG-5](#pg-5). I `packages/srv-cli/test/cli.test.ts`: `srv diff --sql sqlite` skriver `ALTER TABLE "note" RENAME COLUMN "title" TO "headline"`.

<a name="pg-4"></a>

### PG-4: `f.int()` er 32-bit på PostgreSQL og 64-bit på SQLite, og store verdier gir 500

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-7` (se også `examples-15`, `blackbox-4`)
- **Sted:** `packages/srv-sql/src/ddl.ts:134-135`, `packages/srv-sql/src/ddl.ts:151-153`, `packages/srv-codegen/src/emit-views.ts:101-112`

**Hva er galt.** `sqlType` gir `INTEGER` for `int` i begge dialekter. I SQLite er `INTEGER` 64-bit, i PostgreSQL er det `int4`. Inputvalideringen krever bare `Number.isInteger` og eventuelle `min`/`max`, så ingenting begrenser verdien før den når databasen. Samme spesifikasjon godtar dermed verdier langt over 2 147 483 647 på SQLite og svarer 500 for dem på PostgreSQL. For kolonner som lagrer øre (`*_cents`) er grensen 21 474 836,47 valutaenheter. DSL-en har ingen `bigint`-type, så utvikleren kan ikke velge en bredere kolonne.

**Når det slår til.** Bare på PostgreSQL, for en `f.int()`-kolonne eller et input over 2 147 483 647. Feilen er synlig (500 uten logglinje) og ødelegger ikke data. SQLite lagrer de samme verdiene, men har sin egen grense: 2^53 passerer valideringen, og raden kan deretter ikke leses (`blackbox-4`); punkt 3 under lukker begge. For eksempelappene som håndterer penger (ledger-vault, nexus-erp) ville dette ligget på grensen til høy dersom de ble satt i drift på PostgreSQL.

**Bevis.** Verifiseringen kjørte taskhub-ruteren gjennom `createPostgresAdapter` på PostgreSQL 16.16 og 18.7: `createTask` med `internal_cost_cents` lik 2 147 483 647 svarte 200, 2 147 483 648 svarte 500 `InternalError`, og 3 000 000 000 svarte 500. Kolonnetypen for `internal_cost_cents` var `integer`, og det kom 0 kall til `console.error` og `console.warn`. I ledger-vault på PostgreSQL var `treasury_account.balance_cents`, `reserved_cents`, `daily_limit_cents`, `transfer.amount_cents`, `ledger_line.amount_cents` og `balance_after_cents` alle `integer`, og en `INSERT` av 3 000 000 000 ga `ERROR: integer out of range`. Samme ruter på SQLite svarte 200 for 2 147 483 648 og 3 000 000 000, og viewet returnerte verdien.

**Forslag til endring.**
1. `packages/srv-sql/src/ddl.ts:134-135`: returner `"BIGINT"` for `int` på PostgreSQL. Systemtabellenes `INTEGER`-kolonner (`sort_order`, `response_status`) kan stå.
2. `pg` returnerer `BIGINT` som streng (med `pg` 8.23.1 kom `3000000000::bigint` tilbake som `"3000000000"` og en `int`-verdi som tall). Konverter derfor i de to stedene der rader gjøres om til JavaScript-verdier, `convertFieldValue` (`packages/srv-sql/src/guarded-cte.ts:65-84`) og `convertRow` (`packages/srv-codegen/src/emit-router.ts:96-116`): når `fieldDef.type === "int"` og verdien er en streng, returner `Number(value)`. Alle lesinger av entitetsrader i ruteren går gjennom `convertRow`, også forhåndslasting av target (`emit-router.ts:750`).
3. `validateScalarValue`, grenen `case "int"` (`packages/srv-codegen/src/emit-views.ts:101-112`): bruk `Number.isSafeInteger(val)` i stedet for `Number.isInteger(val)`. Da godtar begge dialekter samme område, ±(2^53 − 1), og verdier JavaScript ikke kan representere eksakt, avvises med 422 (det lukker også `blackbox-4`).
4. Dokumenter området i `docs/SRV-1-SPEC.md` under «Scalar Types».
5. Regenerer alle eksemplene med `srv gen`. For en PostgreSQL-database som finnes fra før: `ALTER TABLE ... ALTER COLUMN ... TYPE BIGINT` for hver `int`-kolonne.

Alternativ uten typeendring: behold `INTEGER`, og avvis verdier utenfor ±2 147 483 647 i `validateScalarValue` for begge dialekter. Da er oppførselen lik, men beløp i øre stopper på 21 474 836,47.

**Regresjonstest.** Uten database: `expect(generateDDL(spec, "postgres")).toContain('"internal_cost_cents" BIGINT')`. Gjennom `createTestHarness` i `examples/taskhub/test/taskhub.e2e.test.ts`: `createTask` med `internal_cost_cents: 2 ** 53` gir 422, og 3 000 000 000 gir 200 og leses tilbake som tallet 3000000000 i viewet `adminTaskAudit`. I PostgreSQL-suiten fra [PG-5](#pg-5): samme kall med 3 000 000 000 gir 200, og viewet returnerer en verdi med `typeof` lik `"number"`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1, 2, 3 og 5 (åtte nye linjer i `ddl.ts`, `guarded-cte.ts`, `emit-router.ts` og `emit-views.ts`, eksemplene regenerert); taskhub-ruteren på PostgreSQL 18.7 svarte før endringen 500 for 2 147 483 648, 3 000 000 000 og 2^53 − 1, og etter endringen 200 for alle tre og 422 for 2^53, viewet `projectTasks` returnerte verdiene som tall, og `archiveTask` ga fortsatt `version: 2` og 409 ved gammel versjon; 88 av 88 tester grønne.

<a name="pg-5"></a>

### PG-5: PostgreSQL-stien kjøres aldri av noen test eller noe eksempel

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-5`, `examples-15` (se også `runtime-11`, `emitters-2`, `guardrails-10`)
- **Sted:** `packages/srv-sql/test/sql.test.ts:313-333`, `packages/srv-sql/test/sql.test.ts:400-401`, `packages/srv-sql/src/adapter.ts:127-165`, `packages/srv-codegen/src/emit-testing.ts:86-88`, `examples/nexus-erp/test/nexus-erp.e2e.test.ts:637`

**Hva er galt.** Ingen test i repoet sender en eneste setning til PostgreSQL eller kaller `createPostgresAdapter`. Dekningen består av `toContain`-sjekker på generert tekst, og alle sju eksemplene genererer og kjører med `--dialect sqlite`. Feil som bare finnes på PostgreSQL, blir derfor ikke oppdaget: [PG-1](#pg-1), [PG-2](#pg-2) og [PG-4](#pg-4) ble alle funnet ved å kjøre mot en ekte server. Det bryter prosjektets egen regel i `docs/LESSONS-LEARNED.md:84` («Always test SQLite AND PostgreSQL assumptions separately»). To delpåstander i funnene er tilsiktet design og ikke feil: kravet om PostgreSQL 18 er dokumentert (`README.md:33`, DDL-hodet, beskrivelsen i `packages/srv-sql/package.json`), og `pg` er ikke en avhengighet fordi adapteren tar en strukturell `PgPoolLike`.

**Når det slår til.** Hullet gjelder hele repoet. DDL-en feiler bare på PostgreSQL 17 og eldre, der `uuidv7()` mangler; en funksjon med det navnet er den eneste endringen som trengs for alle sju eksemplene. Taskhub kan heller ikke kjøres på PostgreSQL slik den står: serveren oppretter en SQLite-adapter (`examples/taskhub/src/server.ts:68`), og demo-dataene og demo-autentiseringen bruker ID-er som ikke er UUID-er.

**Bevis.** `createPostgresAdapter` forekommer bare i `packages/srv-sql/src/adapter.ts:127` og `packages/srv-sql/src/index.ts:2`. Ordet `postgres` forekommer i tester bare som tekstsjekker (`sql.test.ts:315`, `327`, `400`, `packages/srv-codegen/test/codegen.test.ts:138`, `nexus-erp.e2e.test.ts:637`). Verifiseringen la inn sju samtidige mutanter som bare rammer PostgreSQL-stien (blant annet `ILIKE` byttet til et ugyldig nøkkelord, `BEGIN` fjernet, `ROLLBACK` byttet til `COMMIT`, rader fra `pg` kastet, `int` til `SMALLINT`), bygget på nytt og kjørte hele suiten: 12 testfiler og 88 tester besto.

Uendret DDL på PostgreSQL 16.16: taskhub ga `function uuidv7() does not exist` 5 ganger og 1 av 6 tabeller, nexus-erp 54 ganger og 1 av 55 tabeller. 17.12 ga det samme. På 18.7 lastet alle sju eksemplene med 0 feil. Med en `uuidv7()`-funksjon på 16 lastet alle sju med 0 feil (ledger-vault: 14 av 14 tabeller, 34 av 34 fremmednøkler).

Ytelseseksperimentet måtte gjøre to ting for hånd før taskhub kjørte på PostgreSQL 16: legge inn en `uuidv7()`-funksjon, og skrive en egen `authenticate` med UUID-er som aktør-ID, fordi demo-autentiseringen (`examples/taskhub/src/auth.ts:13-48`) bruker ID-er som `u-member`, som sammenlignes med UUID-kolonner. Etter det virket alle view og kommandoer, også med 16 samtidige skrivere (4 414 kommandoer per sekund, 0 feil).

Kjøringen i verifiseringen avdekket to feil som SQLite skjuler (begge hører til `runtime-11` og `emitters-2`): view `projectTasks` med `project_id: "p-1"` svarte 500 `InternalError` på PostgreSQL, og marketplace-hub `publicCatalog` med `categories: ["x"]` ga 0 rader på SQLite og kastet `invalid input syntax for type uuid: "x"` på PostgreSQL. Tallet «25 av 942 kompilerte view-spørringer feiler på PostgreSQL» stammer fra den første gjennomgangen og ble ikke telt på nytt; mekanismene bak ble bekreftet.

**Forslag til endring.**
1. Legg `pg` til som `devDependency` i rot-`package.json`. Det er en ny pakke, men bare for test, og den er uunngåelig for å kjøre adapteren mot en ekte driver. `@srv/sql` forblir uten kjøretidsavhengigheter. Uten ny pakke kan bare lasting av DDL-en dekkes, ved å kalle `psql` fra testen.
2. Ny fil `packages/srv-sql/test/postgres.test.ts`, pakket i `describe.skipIf(!process.env.SRV_TEST_PG_URL)`, slik at `pnpm test` er uendret uten variabelen. Innhold: (a) for hver `examples/*/dist/srv.json`: tøm `public`-skjemaet, kjør `generateDDL(spec, "postgres")` to ganger, og kontroller at antall tabeller er antall entiteter pluss de tre `_srv_*`-tabellene; (b) sikkerhetsmatrisen fra `sql.test.ts:187-311` med egen seed; (c) `transaction()` med commit og med rollback når handleren kaster; (d) regresjonstestene fra [PG-1](#pg-1), [PG-2](#pg-2), [PG-4](#pg-4) og [PG-7](#pg-7).
3. Seeden må skrives på nytt for PostgreSQL. Dagens `seedDb` (`sql.test.ts:139-186`) bruker ID-er som `u-admin` og `p-1` og plassholderen `?`, og begge deler er bare gyldig på SQLite. Bruk `generateUuidV7()` for ID-er og `ParamCollector` for plassholdere.
4. `createTestHarness` (`packages/srv-codegen/src/emit-testing.ts:86-88`): godta en valgfri `db: DbAdapter` i `TestHarnessConfig`. Når den er satt, hoppes `createSqliteAdapter(":memory:")` og `SQLITE_DDL` over. Tre steder i samme fil er skrevet for SQLite og må tilpasses: `seedUser` (`emit-testing.ts:31-32`) og `seedOption` (`emit-testing.ts:251-254`) bruker `?` og `1`/`0` og bør bruke `ParamCollector(db.dialect)` og en boolsk `active`, og `getOutbox` (`emit-testing.ts:259-273`) kaller `JSON.parse(String(...))` på `payload_json` og `String(...)` på tidsstemplene, som `pg` returnerer som objekt og `Date`. Regenerer alle eksemplene med `srv gen`.
5. Ende-til-ende-testen for taskhub kan ikke gjenbrukes uendret på PostgreSQL: den og `seedDemoData` (`examples/taskhub/src/server.ts:18-65`) bruker ID-er som `u-member`, `p-1` og `t1` og SQLite-setningen `INSERT OR IGNORE`. Skriv en egen PostgreSQL-test av kommandopipelinen med ID-er fra `generateUuidV7()` og `seedUser`.
6. Kjør suiten med `SRV_TEST_PG_URL` satt mot PostgreSQL 18 i det CI-oppsettet `guardrails-10` etterlyser; repoet har ingen CI i dag.
7. Dokumenter i `README.md` (raden for `packages/srv-sql`, linje 33) at PostgreSQL 17 og eldre trenger en egen `uuidv7()`-funksjon før DDL-en lastes.

**Regresjonstest.** Suiten i punkt 2 er testen. Akseptkriterium: gjeninnfør én av mutantene, for eksempel fjern `BEGIN` i `createPostgresAdapter.transaction` (`adapter.ts:150`), og se at suiten feiler når `SRV_TEST_PG_URL` er satt.

<a name="pg-6"></a>

### PG-6: `contains` og `starts_with` folder ikke æ, ø og å på SQLite, heller ikke i policyer

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra lav til middels
- **Funn:** `sql-15`
- **Sted:** `packages/srv-sql/src/guarded-cte.ts:329-333`, `packages/srv-sql/src/guarded-cte.ts:359-363`, `packages/srv-sql/src/expr.ts:260-262`, `packages/srv-sql/src/expr.ts:444-455`, `docs/SRV-1-SPEC.md:93`

**Hva er galt.** SQLite-formen `LOWER(col) LIKE LOWER(?)` bruker SQLites innebygde `LOWER` og `LIKE`, som bare folder ASCII. Bokstaver utenfor ASCII sammenlignes derfor med skille mellom store og små. PostgreSQL (`ILIKE`) og evaluatoren i minnet (`toLowerCase`) folder dem. `docs/SRV-1-SPEC.md:93` lover at operatorene er «case-insensitive»; det holder ikke på SQLite, som er dialekten alle eksemplene bruker. Samme operator brukes i policyer, så en `forbid`-regel kan gjelde i evaluatoren i minnet og på PostgreSQL, men ikke i SQLite-viewet.

**Når det slår til.** Bare på SQLite, og bare for tekst med bokstaver utenfor ASCII der søkestrengen og den lagrede verdien har ulik bokstavstørrelse. Ren ASCII-tekst oppfører seg likt overalt. Den sikkerhetsrelevante varianten krever en policy skrevet med `contains` eller `starts_with` mot en literal med slike bokstaver, og det er uvanlig. Derfor er funnet hevet til middels og ikke høyere. Ingen av de sju eksemplene bruker operatorene i en policy eller en invariant, bare i `view.where`.

**Bevis.** Verifiseringen, med to rader som bare skiller seg i bokstavstørrelse (`ØL` i rad 101, `øl` i rad 102): `contains "ØL"` ga `[101]` på SQLite og `[101,102]` på PostgreSQL og med `toLowerCase`. `contains "øl"` ga `[102]` på SQLite og `[101,102]` på PostgreSQL. `contains "BEER"` ga `[103]` begge steder. Med radpolicyen `forbid.where(e.contains("row.title", "ÅPEN"))` og en rad med tittelen «hemmelig åpen sak»: evaluatoren i minnet sa ikke synlig, PostgreSQL-viewet returnerte ikke raden, og SQLite-viewet returnerte den.

**Forslag til endring.**
1. I `createSqliteAdapter` (`packages/srv-sql/src/adapter.ts:52-54`), rett etter `PRAGMA foreign_keys`: registrer en funksjon `srv_lower` som folder med `toLowerCase()`, samme regel som evaluatoren i minnet.
2. Bytt SQLite-grenen fra `LOWER(x) LIKE LOWER(?)` til `srv_lower(x) LIKE srv_lower(?)` tre steder: `guarded-cte.ts:332`, `guarded-cte.ts:362` og `expr.ts:262`. Når begge sider er foldet på forhånd, har det ikke lenger betydning at `LIKE` selv bare folder ASCII.
3. La `CHECK`-betingelsene i `packages/srv-sql/src/ddl.ts:100` og `ddl.ts:109` stå med `LOWER`. En `CHECK` som kaller en funksjon registrert av appen, gjør databasefilen ubrukelig fra andre verktøy (for eksempel `sqlite3`). Dokumenter at invarianter med `contains` bare folder ASCII på SQLite.
4. Skriv i kommentaren på `DbExecutor` (`adapter.ts:8-13`) at en egen SQLite-adapter må registrere `srv_lower`; ellers feiler spørringen med «no such function».
5. Presiser `docs/SRV-1-SPEC.md:93` og `docs/LESSONS-LEARNED.md:68`: folding følger JavaScripts `toLowerCase` på SQLite og i minnet, og databasens kollasjon på PostgreSQL.

```diff
--- a/packages/srv-sql/src/adapter.ts
+++ b/packages/srv-sql/src/adapter.ts
@@ -54,2 +54,6 @@ export function createSqliteAdapter(filename = ":memory:"): DbAdapter {
   db.exec("PRAGMA foreign_keys = ON;");
+  // SQLite's LOWER() and LIKE fold ASCII only; fold like the in-memory evaluator does.
+  db.function("srv_lower", { deterministic: true }, (v) =>
+    typeof v === "string" ? v.toLowerCase() : v,
+  );
 
--- a/packages/srv-sql/src/expr.ts
+++ b/packages/srv-sql/src/expr.ts
@@ -261,3 +261,3 @@ export function compileExpr(node: ExprIR, ctx: ExprCompileContext): string {
         ? `(${leftSql} ILIKE ${ph} ESCAPE '\\')`
-        : `(LOWER(${leftSql}) LIKE LOWER(${ph}) ESCAPE '\\')`;
+        : `(srv_lower(${leftSql}) LIKE srv_lower(${ph}) ESCAPE '\\')`;
     }
--- a/packages/srv-sql/src/guarded-cte.ts
+++ b/packages/srv-sql/src/guarded-cte.ts
@@ -331,3 +331,3 @@ export function compileViewQuery(
             ? `${quoteIdent(w.field)} ILIKE ${ph} ESCAPE '\\'`
-            : `LOWER(${quoteIdent(w.field)}) LIKE LOWER(${ph}) ESCAPE '\\'`,
+            : `srv_lower(${quoteIdent(w.field)}) LIKE srv_lower(${ph}) ESCAPE '\\'`,
         );
@@ -361,3 +361,3 @@ export function compileViewQuery(
             ? `${quoteIdent(ew.field)} ILIKE ${ph} ESCAPE '\\'`
-            : `LOWER(${quoteIdent(ew.field)}) LIKE LOWER(${ph}) ESCAPE '\\'`,
+            : `srv_lower(${quoteIdent(ew.field)}) LIKE srv_lower(${ph}) ESCAPE '\\'`,
         );
```

Kostnad, målt med `node:sqlite` på 200 000 rader i minnet (median av 7 kjøringer): et `contains`-søk tok 64,4 ms med `srv_lower` mot 19,7 ms med innebygd `LOWER`, og `starts_with` 55,4 ms mot 18,6 ms. Begge formene skanner hele tabellen. `DatabaseSync.function` ble brukt på Node 22.24; `engines` i rot-`package.json` tillater fra 22.13, så kontroller den laveste versjonen som skal støttes.

Minste alternativ uten kodeendring i kompilatoren: dokumenter begrensningen på de to stedene i punkt 5.

**Regresjonstest.** I `packages/srv-sql/test/sql.test.ts`, i testen som allerede dekker LIKE-escaping (linje 335 og utover): to rader med `ØL` og `øl` i tittelen, et view med `contains`, og en radpolicy `forbid.where(e.contains("row.title", "ÅPEN"))`. Kontroller at `contains "øl"` returnerer begge radene på SQLite, og at `executeViewQuery` og `evaluatePolicyInMemory` gir samme svar for raden med «åpen».

**Utprøvd.** Ja, i en kopi av repoet: diffen over (punkt 1 og 2); `contains "ØL"` og `contains "øl"` ga begge radene på SQLite (før: én rad hver), raden «hemmelig åpen sak» ble skjult av `forbid`-regelen også i SQLite-viewet, søkestrenger med `%` og `_` traff fortsatt bokstavelig, og `srv test-auth` ga uendret snapshot for alle sju eksemplene; 88 av 88 tester grønne.

<a name="pg-7"></a>

### PG-7: `createPostgresAdapter` kan ta ned Node-prosessen når forbindelsen dør i en transaksjon

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Observert under verifiseringen
- **Funn:** – (se også `sql-20`)
- **Sted:** `packages/srv-sql/src/adapter.ts:112-122`, `packages/srv-sql/src/adapter.ts:146-160`

**Hva er galt.** `transaction` henter en klient med `pool.connect()` og setter ingen `error`-lytter på den. `pg-pool` fjerner sin egen lytter når klienten sjekkes ut, og `pg` sender hendelsen `error` på klienten ved enhver uventet frakobling. Uten lytter blir det en `uncaughtException`, Node-prosessen avslutter, og alle forespørsler som er underveis, går tapt. En lytter på poolen hjelper ikke. I tillegg erstatter en feilende `ROLLBACK` i `catch`-blokken (linje 155) handlerens opprinnelige feil, og klienten slippes uten feilflagg (linje 158). Den siste delen er den halvparten av `sql-20` som gjelder PostgreSQL.

**Når det slår til.** Bare med PostgreSQL-adapteren, når forbindelsen brytes mens en transaksjon har klienten sjekket ut: serveren restarter, `idle_in_transaction_session_timeout` slår inn, eller en administrator avslutter backend-prosessen. Vinduet er størst når handleren venter på noe annet enn databasen inne i transaksjonen (et eksternt kall, en port). En klient av API-et kan ikke utløse dette alene, og derfor er alvorligheten satt til middels. Spørringer utenfor transaksjoner går gjennom `pool.query`, som setter sin egen lytter, og er ikke berørt. Med `pg` 8 forkaster poolen den døde klienten og forblir brukbar, så det manglende feilflagget er ufarlig i praksis.

**Bevis.** Verifiseringen på PostgreSQL 16.16: backend-prosessen ble avsluttet mens transaksjonens klient var sjekket ut og handleren ventet uten spørring. Resultatet var en `uncaughtException` på prosessnivå («terminating connection due to administrator command»), og en `error`-lytter på poolen hindret den ikke. Med backend avsluttet under en spørring ble `transaction()` avvist med «Connection terminated unexpectedly», og adapteren var brukbar etterpå. Da begge tilfellene ble kjørt på nytt for dette dokumentet (PostgreSQL 16.16 og 18.7, `pg` 8.23.1), kom det en `uncaughtException` også i det andre tilfellet, i 3 av 3 kjøringer på 16.16. Med en stubbet pool der `ROLLBACK` kaster, fikk kalleren «connection terminated», mens handleren hadde kastet «ORIGINAL business error»; hendelsene var `BEGIN`, `ROLLBACK`, `release()`.

**Forslag til endring.**
1. Gi klienten `connect()` returnerer i `PgPoolLike` (`adapter.ts:119-122`), en egen type med valgfrie `on` og `removeListener` og med `release(err?: Error | boolean)`. `pg.PoolClient` oppfyller den uten tilpasning, og en stubbet pool uten `on` virker som før.
2. I `transaction` (`adapter.ts:146-160`): sett en `error`-lytter på klienten mens den er sjekket ut, pakk `ROLLBACK` i egen `try`/`catch` slik at den opprinnelige feilen kastes videre, og gi feilen til `client.release(...)` slik at poolen forkaster forbindelsen.

```diff
--- a/packages/srv-sql/src/adapter.ts
+++ b/packages/srv-sql/src/adapter.ts
@@ -118,4 +118,10 @@ export interface PgQueryable {
 
+export interface PgPoolClientLike extends PgQueryable {
+  release(err?: Error | boolean): void;
+  on?(event: "error", listener: (err: Error) => void): unknown;
+  removeListener?(event: "error", listener: (err: Error) => void): unknown;
+}
+
 export interface PgPoolLike extends PgQueryable {
-  connect(): Promise<PgQueryable & { release(): void }>;
+  connect(): Promise<PgPoolClientLike>;
   end?(): Promise<void>;
@@ -148,2 +154,8 @@ export function createPostgresAdapter(pool: PgPoolLike): DbAdapter {
       const tx = makeExecutor(client);
+      // Without a listener, a connection that dies while checked out crashes the process.
+      let connError: Error | undefined;
+      const onError = (e: Error) => {
+        connError = e;
+      };
+      client.on?.("error", onError);
       try {
@@ -154,6 +166,11 @@ export function createPostgresAdapter(pool: PgPoolLike): DbAdapter {
       } catch (err) {
-        await client.query("ROLLBACK");
+        try {
+          await client.query("ROLLBACK");
+        } catch (rbErr) {
+          connError ??= rbErr as Error;
+        }
         throw err;
       } finally {
-        client.release();
+        client.removeListener?.("error", onError);
+        client.release(connError);
       }
--- a/packages/srv-sql/src/index.ts
+++ b/packages/srv-sql/src/index.ts
@@ -7,2 +7,3 @@ export {
   generateUuidV7,
+  type PgPoolClientLike,
   type PgPoolLike,
```

**Regresjonstest.** Uten database, i `packages/srv-sql/test/sql.test.ts`: en stubbet pool der klienten er en `EventEmitter` med `query` og `release`. Test (a): handleren kaster «ORIGINAL», og stubbens `ROLLBACK` kaster; kontroller at `transaction()` avvises med «ORIGINAL» og at `release` fikk en feil som argument. Test (b): send `error` på klienten mens handleren venter; kontroller at testprosessen ikke får en `uncaughtException` og at `release` fikk feilen. I PostgreSQL-suiten fra [PG-5](#pg-5): avslutt backend med `pg_terminate_backend` mens handleren venter, og kontroller det samme.

**Utprøvd.** Ja, i en kopi av repoet: diffen over; med backend avsluttet mens handleren ventet, og med backend avsluttet under en spørring i transaksjonen, ga adapteren før endringen `uncaughtException` i begge tilfeller, og etter endringen ingen `uncaughtException`, kalleren fikk handlerens opprinnelige feil, og poolen var brukbar etterpå (PostgreSQL 18.7 og 16.16, `pg` 8.23.1); 88 av 88 tester grønne.

<a name="pg-8"></a>

### PG-8: Keyset-paginering bruker ikke indeks: kostnaden per side vokser med dybden

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `sql-11`
- **Sted:** `packages/srv-sql/src/guarded-cte.ts:233-241`, `packages/srv-sql/src/guarded-cte.ts:197-203`, `packages/srv-sql/src/guarded-cte.ts:492-497`, `packages/srv-sql/src/ddl.ts:379-389`

**Hva er galt.** Hvert trinn i cursor-predikatet skrives som `(col > ? OR col IS NULL)`, også for kolonner som er `NOT NULL`. Ingen av databasene gjør det om til et områdesøk i indeksen, så kostnaden for side N vokser lineært med N, på samme måte som `OFFSET`. Hver sorteringsnøkkel får `NULLS LAST`, også primærnøkkelen. På PostgreSQL kan `ORDER BY id DESC NULLS LAST` ikke bruke primærnøkkelindeksen, og hele det synlige settet sorteres for hver side. Sorteringsfelt får ingen indeks med mindre utvikleren deklarerer en.

**Når det slår til.** I begge dialekter, og kostnaden vokser med tabellstørrelse og hvor dypt cursoren står. De første sidene i standardrekkefølgen (`id` stigende) er raske. Synkende rekkefølge på PostgreSQL og sortering på en kolonne uten indeks koster et fullt skann eller en full sortering fra første side. SQLite kan levere `id DESC` fra indeksen (0,137 ms). Tallene er moderate ved 200 000 rader (10 til 60 ms), så dette er en skaleringssvakhet og ikke en funksjonsfeil. En deklarert indeks hjelper første side ved stigende sortering, men retter verken cursor-predikatet eller `DESC NULLS LAST` på PostgreSQL. Planleggeren i PostgreSQL 18.7 fjerner heller ikke den overflødige `OR id IS NULL`, så det hjelper ikke å bruke den dokumenterte målversjonen.

**Bevis.** Verifiseringen kjørte `EXPLAIN ANALYZE` på SQL fra `compileViewQuery` med 200 000 rader i `task`.
- PostgreSQL 16.16, side 1: `Index Scan using task_pkey`, 0,035 ms. Cursor ved rad 150 000: `Index Scan using task_pkey` med `Filter: ((id > ...) OR (id IS NULL))`, 150 000 rader fjernet av filteret, 23,487 ms. Håndskrevet `id > $1`: `Index Cond`, 0,039 ms.
- PostgreSQL 16.16, sortering på `id` synkende: `Sort Key: _t.id DESC NULLS LAST` over `Parallel Seq Scan`, 59,440 ms. Håndskrevet `ORDER BY id DESC`: `Index Scan Backward`, 0,038 ms.
- PostgreSQL 18.7: samme planer (22,699 ms for cursoren ved rad 150 000).
- SQLite: side 1 0,222 ms; cursor ved 50 000 2,256 ms, ved 100 000 5,153 ms og ved 199 900 12,016 ms med `SCAN _t USING INDEX sqlite_autoindex_task_1`. Håndskrevet: 0,087 ms med `SEARCH task USING INDEX (id>?)`. Sortering på `created_at` synkende: 103,650 ms med `USE TEMP B-TREE FOR ORDER BY`.
- Indekser på `task`: primærnøkkelen og de fire fremmednøkkelindeksene.
- Ytelseseksperimentet, PostgreSQL 16 med 1 million rader i `task`: et view filtrert på `project_id` med standardsortering på `id` gikk gjennom `task_pkey` og filtrerte bort 1 020 600 rader, 134,6 ms for et prosjekt med 10 oppgaver, og 0,21 ms etter at en indeks på `(project_id, id)` var lagt til. `ORDER BY "created_at" DESC NULLS LAST, "id" ASC` kunne ikke bruke en sammensatt indeks (53 ms, uendret med indeksen). Seksjonen «Ytelse og skalering» beskriver de samme forholdene fra ytelsessiden.

Tallet «144 av 180 planer i nexus-erp bruker midlertidig B-tre» stammer fra den første gjennomgangen og ble ikke telt på nytt.

**Forslag til endring.**
1. Ny hjelpefunksjon `canBeNullInCte(entity, field)` i `packages/srv-sql/src/guarded-cte.ts`: sann når `entity.fields[field]?.nullable === true`, eller når feltet har en feltpolicy. En beskyttet kolonne er `CASE ... ELSE NULL END` i `_guarded` (`guarded-cte.ts:136-138`) og kan derfor være `NULL` selv om basekolonnen er `NOT NULL`.
2. `compileGuardedSelect` (`guarded-cte.ts:197-203`): skriv `NULLS LAST` bare for felt der hjelpefunksjonen er sann.
3. `buildCursorCondition` (`guarded-cte.ts:211-245`): ny parameter `canBeNull: (field: string) => boolean`. På linje 240 skrives `OR ... IS NULL` bare når den er sann. Kallstedet på linje 376 har `entity` tilgjengelig.
4. Samme regel for `ORDER BY` i `has_many`-grenen i `resolveIncludes` (`guarded-cte.ts:492-497`), med `targetEntity`.
5. Punkt 1 til 4 er nok når viewet sorterer på `id`. Ved sortering på et annet felt har cursoren to nøkler, og OR-kjeden `(a < ?) OR (a = ? AND id > ?)` blir ikke en indeksbetingelse selv med en indeks på feltet. Legg derfor en redundant grense på første sorteringsnøkkel foran OR-kjeden i `buildCursorCondition` når nøkkelen ikke kan være `NULL`: `a <= ?` ved synkende og `a >= ?` ved stigende sortering. Målt som håndskrevet SQL på PostgreSQL 18.7 (200 000 rader, indeks på `(project_id, created_at)`, cursor midt i tabellen, synkende): 11,342 ms og 100 000 rader fjernet av filteret uten grensen, 0,104 ms og 1 rad fjernet med grensen.
6. Sortering på et annet felt enn `id` trenger en indeks på feltet, og et view med et påkrevd `eq`-filter (som `projectTasks` på `project_id`) trenger en sammensatt indeks med filterfeltet først og sorteringsfeltet etter, for eksempel `indexes: [{ fields: ["project_id", "id"] }]` i spesifikasjonen. Legg derfor til en advarsel i `validateSpec` der `view.sort_by` valideres (`packages/srv-format/src/validate.ts:1726-1744`), for eksempel `VIEW_SORT_NOT_INDEXED`: for hvert sorterbart felt (feltene i `sort_by`, ellers `id`) finnes det ingen indeks i `entity.indexes` som starter med viewets påkrevde `eq`-felt fulgt av sorteringsfeltet. Primærnøkkelen dekker `id` når viewet ikke har noe slikt filter. En advarsel endrer ikke hva som er en gyldig spesifikasjon, men eksemplene vil få advarsler til indeksene er deklarert.

Rekkefølgen på radene endres ikke, siden en kolonne som ikke kan være `NULL`, aldri har rader `NULLS LAST` gjelder for. Presiser `docs/SRV-1-SPEC.md` del 6, punkt 4 og 8, med at `NULLS LAST` og null-bevisste predikater gjelder kolonner som kan være `NULL`. `contains` og `starts_with` forblir skann.

```diff
--- a/packages/srv-sql/src/guarded-cte.ts
+++ b/packages/srv-sql/src/guarded-cte.ts
@@ -85,2 +85,11 @@ function convertFieldValue(
 
+/**
+ * A column of "_guarded" can be NULL when the base column is nullable, or when it has a
+ * field policy (then it is CASE WHEN ... ELSE NULL END).
+ */
+function canBeNullInCte(entity: EntityDef, field: string): boolean {
+  if (entity.fields[field]?.nullable === true) return true;
+  return Object.hasOwn(entity.visibility.fields ?? {}, field);
+}
+
 const OP_SQL: Record<string, string> = {
@@ -196,5 +205,6 @@ function compileGuardedSelect(
   const outerWhereSql = outerWheres.length > 0 ? `\nWHERE ${outerWheres.join(" AND ")}` : "";
-  const orderParts = sortFields.map(
-    (s) => `${quoteIdent(s.field)} ${s.dir.toUpperCase()} NULLS LAST`,
-  );
+  const orderParts = sortFields.map((s) => {
+    const nulls = canBeNullInCte(entity, s.field) ? " NULLS LAST" : "";
+    return `${quoteIdent(s.field)} ${s.dir.toUpperCase()}${nulls}`;
+  });
   if (!sortFields.some((s) => s.field === "id")) {
@@ -214,2 +224,3 @@ function buildCursorCondition(
   collector: ParamCollector,
+  canBeNull: (field: string) => boolean,
 ): string {
@@ -239,3 +250,8 @@ function buildCursorCondition(
       const cmp = fields[i]!.dir === "desc" ? "<" : ">";
-      eqParts.push(`(${stepCol} ${cmp} ${collector.add(values[i])} OR ${stepCol} IS NULL)`);
+      const ph = collector.add(values[i]);
+      eqParts.push(
+        canBeNull(fields[i]!.field)
+          ? `(${stepCol} ${cmp} ${ph} OR ${stepCol} IS NULL)`
+          : `(${stepCol} ${cmp} ${ph})`,
+      );
     }
@@ -375,3 +391,5 @@ export function compileViewQuery(
     if (parsedCursor) {
-      outerWheres.push(buildCursorCondition(sortFields, parsedCursor, c));
+      outerWheres.push(
+        buildCursorCondition(sortFields, parsedCursor, c, (f) => canBeNullInCte(entity, f)),
+      );
     }
@@ -491,5 +509,6 @@ async function resolveIncludes(
       const fkPhs = parentIds.map((id) => collector.add(id)).join(", ");
-      const orderParts = sortFields.map(
-        (s) => `${quoteIdent(s.field)} ${s.dir.toUpperCase()} NULLS LAST`,
-      );
+      const orderParts = sortFields.map((s) => {
+        const nulls = canBeNullInCte(targetEntity, s.field) ? " NULLS LAST" : "";
+        return `${quoteIdent(s.field)} ${s.dir.toUpperCase()}${nulls}`;
+      });
       if (!sortFields.some((s) => s.field === "id")) {
```

**Regresjonstest.** I `packages/srv-sql/test/sql.test.ts`: `compileViewQuery` med en cursor på standardsorteringen skal gi SQL uten `IS NULL` i cursor-predikatet og uten `NULLS LAST`; et view sortert på et felt som kan være `NULL`, og et view sortert på et felt med feltpolicy, skal fortsatt ha begge deler. Testen for slike sorteringsfelt i `examples/marketplace-hub/test/marketplace-hub.e2e.test.ts:356` skal fortsatt bestå uendret. På SQLite: `EXPLAIN QUERY PLAN` for en side av `adminTaskAudit` med cursor på `id` skal inneholde `SEARCH _t USING INDEX sqlite_autoindex_task_1 (id>?)`. I `packages/srv-format/test/format.test.ts`: et view med påkrevd `eq`-filter og uten passende indeks gir advarselen, og advarselen forsvinner når indeksen deklareres.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 til 4 (diffen over); på PostgreSQL 18.7 med 200 000 rader gikk cursoren ved rad 150 000 fra `Filter` med 150 000 rader fjernet og 14,049 ms til `Index Cond` og 0,026 ms, sortering på `id` synkende fra `Parallel Seq Scan` og 43,060 ms til `Index Scan Backward` og 0,023 ms, og første side av `projectTasks` synkende på `created_at` med en indeks på `(project_id, created_at)` fra 36,662 ms til 0,074 ms, mens en dyp side i den sorteringen fortsatt filtrerte bort 100 000 rader (13,390 ms, se punkt 5); på SQLite gikk `adminTaskAudit` med cursor fra `SCAN _t USING INDEX sqlite_autoindex_task_1` til `SEARCH _t USING INDEX sqlite_autoindex_task_1 (id>?)`; 88 av 88 tester grønne. Punkt 5 og 6 er ikke lagt inn i koden.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="pg-9"></a>PG-9 | `sql-14` | `IN`-lister har ingen øvre grense: et `in`-filter med 32 766 verdier, eller et nestet `has_many`-include der sidestørrelse ganger include-grense passerer 32 766 (99 foreldre med 330 barn gikk, 100 feilet), gir «too many SQL variables» og 500 på SQLite; på PostgreSQL gikk 65 534 verdier, mens 70 000 ga en protokollfeil. Med standardgrensene (include 50, `max_limit` 100) nås ikke grensen. | Avvis arrayer over for eksempel 1 000 elementer i `validateFieldValues` (`packages/srv-codegen/src/emit-views.ts:167-176`), del ID-listene i `resolveIncludes` (`packages/srv-sql/src/guarded-cte.ts:491`, `571` og `607`) i bolker på 10 000 med én spørring per bolk, og regenerer alle eksemplene med `srv gen`. | M |
| <a name="pg-10"></a>PG-10 | `sql-17` | SQLite-DDL-en er svakere enn spesifikasjonen: `TEXT PRIMARY KEY` uten `NOT NULL` godtok to rader med `NULL` som `id`, og `min`, `max`, lengde og mønster håndheves ikke av databasen i noen av dialektene. Det gjelder bare skriving utenom inputvalideringen (rå SQL, seed, verdier en handler beregner og skriver via `ctx.tx`). | Skriv `PRIMARY KEY NOT NULL` for SQLite i `generateDDL` (`packages/srv-sql/src/ddl.ts:324-328` og `id`-kolonnen i `_srv_options` og `_srv_outbox`, linje 268 og 295), regenerer alle eksemplene med `srv gen`, og dokumenter under «Field Flags & Constraints» i `docs/SRV-1-SPEC.md` at `constraints` bare håndheves i inputvalideringen. | S |
| <a name="pg-11"></a>PG-11 | `sql-19` | `generateUuidV7` har ingen monoton teller: av 199 239 par generert i samme millisekund sorterte den seneste ID-en foran den tidligere i 49,9 % av tilfellene, så standardrekkefølgen (`id` stigende) er ikke opprettelsesrekkefølge innenfor ett millisekund. Oppsettet er gyldig etter RFC 9562; dette er en kvalitetsbegrensning. | Innfør tilstand på modulnivå i `generateUuidV7` (`packages/srv-sql/src/adapter.ts:24-38`): når `Date.now()` ikke er større enn forrige tidsstempel, økes en 12-bits teller i `rand_a` (byte 6 og 7) i stedet for å trekke nye tilfeldige biter (RFC 9562 metode 1), og ved overløp brukes forrige tidsstempel pluss ett millisekund; en test kontrollerer at 10 000 ID-er generert i løkke er strengt stigende. | S |
| <a name="pg-12"></a>PG-12 | `sql-20` | `coerceSqliteParam` sender alle objekter gjennom `JSON.stringify`: et `Date` lagres som tekst med JSON-anførselstegnene rundt, og `NaN` lagres som `NULL` uten feil. Generert kode sender aldri slike verdier (den sender ISO-strenger). Den andre halvparten av funnet, at en feilende `ROLLBACK` skjuler den opprinnelige feilen på PostgreSQL, dekkes av [PG-7](#pg-7). | I `coerceSqliteParam` (`packages/srv-sql/src/adapter.ts:40-46`): returner `val.toISOString()` for `Date`, og kast `TypeError` for `NaN` og uendelige tall. | S |
| <a name="pg-13"></a>PG-13 | `emitters-12` | `openapi.json` deklarerer `securitySchemes`, men verken roten eller noen operasjon viser til dem (nexus-erp: 56 operasjoner, 0 med `security`), så verktøy som leser kontrakten, ser alle endepunkter som åpne; headernavnene `x-session-token` og `x-api-key` er hardkodet selv om autentiseringen bestemmes av appens `authenticate(req)`. | Legg `security` på hver view- og kommando-operasjon i `emitOpenApi` (`packages/srv-codegen/src/emit-openapi.ts:156-160` og `306-310`), utledet fra `auth` for klientene i `x-srv-clients` (`session` gir `sessionAuth`, `bearer` gir `bearerAuth`, `api_key` gir `apiKeyAuth`, `none` gir et tomt krav), og på options-endepunktene (linje 341-541), skriv i `description` på hvert skjema i `buildSecuritySchemes` (linje 62-86) at headernavnet bestemmes av `authenticate(req)`, og regenerer alle eksemplene med `srv gen`. | S |
| <a name="pg-14"></a>PG-14 | `emitters-13` | `mcp.json` setter `limit.maximum` fra viewets `query_limits` og ignorerer entitetens: med `Task.query_limits.max_limit` lik 25 sier OpenAPI 25, MCP-manifestet 100, og kjøretiden klipper til 25. Manifestet beskriver heller ikke `Idempotency-Key`-headeren for kommandoer med `idempotency: "required"`. At filen er et manifest og ikke en MCP-server, stemmer med dokumentasjonens ordlyd og er tilsiktet. | Bytt `packages/srv-codegen/src/emit-mcp.ts:48` til kjøretidens regel (`packages/srv-sql/src/guarded-cte.ts:261-263`), `(vdef.query_limits ?? spec.entities[vdef.from]?.query_limits)?.max_limit ?? 100`, og bruk samme uttrykk i `emit-openapi.ts:154`, som avviker fra kjøretiden når viewet har `query_limits` uten `max_limit` (kontrollert: OpenAPI 25, kjøretid 100); nevn headeren i `description` for kommandoer der `cdef.idempotency === "required"`, og regenerer alle eksemplene med `srv gen`. | S |

## CLI, scaffold og repo-hygiene

Den dokumenterte hovedveien holder: på en ren klone virker alle stegene i README Quick Start på første forsøk, unntatt det siste (`pnpm install`, `pnpm -r build`, `srv:build`, `srv:check`, `srv:gen`, 88 av 88 tester, typesjekk og lint), og `srv build` fulgt av `srv gen` gjenskaper de innsjekkede `dist/srv.json` og `gen/` byte for byte. Utenfor hovedveien er CLI-et lite robust: det sletter mapper uten kontroll, kutter store utdata i en pipe, godtar feilstavede flagg, og `srv dev` tåler ikke en vanlig redigeringsøkt. De to viktigste rotårsakene er [CLI-1](#cli-1) (uopprettelig sletting med suksessmelding) og [CLI-2](#cli-2) (ugyldig JSON med exit-kode 0 til den som leser `--json` gjennom en pipe); [CLI-3](#cli-3) hører med fordi et feilstavet eller tomt `--snapshot` hopper over snapshot-kontrollen uten varsel. Resten er utvikleropplevelse og repo-hygiene: en Quick Start som ender i krasj, et ufullstendig `srv init`, tester som kan kjøre mot utdatert `dist`, og en kjøretid som vedlikeholdes som mal i strenger.

<a name="cli-1"></a>

### CLI-1: `srv gen --out` og `srv dev --gen` sletter målmappen rekursivt uten kontroll

- **Alvorlighet:** høy · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-1`, `emitters-6`
- **Sted:** `packages/srv-codegen/src/generate.ts:47-57`, `packages/srv-cli/src/commands.ts:332-333,354`, `packages/srv-cli/src/bin.ts:98,108`

**Hva er galt.** `writeGeneratedFiles()` kaller `rmSync(outDir, { recursive: true, force: true })` på den stien brukeren oppgir, uten å kontrollere at mappen er et tidligere resultat av `srv gen`. `srv gen --out .` sletter hele prosjektet, inkludert `.git`, `spec/` og `src/`, og avslutter med `Generated 14 file(s)` og exit-kode 0. Kommentaren over funksjonen og testtittelen i `packages/srv-cli/test/cli.test.ts:37` lover at `src/` aldri røres, men det gjelder bare standardstien `gen`. `emitters-6` var opprinnelig satt til middels og ble hevet til høy under verifiseringen, fordi tapet er uopprettelig og kommandoen melder suksess.

**Når det slår til.** Når `--out` (for `srv gen`) eller `--gen` (for `srv dev`) peker på en mappe med annet innhold enn generert kode: `.`, `src`, en foreldremappe, eller en tom streng fra en usatt skallvariabel (`--out "$GEN_DIR"`). `bin.ts:98` bruker `??`, som ikke fanger tom streng, og `resolve("")` er arbeidsmappen. Standardverdien `gen` er trygg. Er spec-en ugyldig, stopper valideringen før noe slettes.

**Bevis.** I et kasteprosjekt med `.git`, `dist/srv.json`, `spec/` og `src/handlers/createTask.ts` ga `srv gen --spec-json dist/srv.json --out .` meldingen `Generated 14 file(s) in ... (dialect: sqlite)` og exit-kode 0. Etterpå inneholdt mappen bare de genererte filene, og `.git` var borte. `--out src` fjernet `src/handlers`, `--out "$GEN_DIR"` med usatt variabel tømte hele prosjektet, og `srv dev --gen keepme` slettet `keepme/handlers/x.ts` i første syklus. Reproduksjon fra rotmappen etter `pnpm -r build` (`demo/` er en kastemappe som kan slettes etterpå):

```bash
mkdir -p demo/src/handlers && echo "// mitt arbeid" > demo/src/handlers/a.ts
node packages/srv-cli/dist/bin.js gen --spec-json examples/taskhub/dist/srv.json --out demo/src
ls demo/src/handlers    # No such file or directory
```

**Forslag til endring.**
1. I `packages/srv-codegen/src/generate.ts`: legg til `assertReplaceableGenDir(outDir, files)` og kall den i `writeGeneratedFiles()` rett før `rmSync` (diff under). Den godtar at mappen mangler, er tom, eller bare inneholder navn generatoren selv skriver og har en `router.ts` som begynner med generatorens overskrift. Ellers kaster den en feil som navngir det fremmede innholdet, før noe er slettet.
2. I `runGen` (`packages/srv-cli/src/commands.ts:332-333`): fang feilen fra `writeGeneratedFiles` og returner `{ ok: false, exitCode: 1, message }`. I `cycle` i `runDev` (linje 354): fang den og skriv `[srv dev] <melding>`, slik at watcheren lever videre.
3. Tom verdi for `--out` og `--gen` stoppes av kontrollen, fordi arbeidsmappen i et prosjekt har fremmed innhold. En egen feilmelding for tom verdi kommer med [CLI-3](#cli-3).
4. Kontrollen er streng: en fremmed fil i en ekte `gen/` gir samme feil og må fjernes for hånd. Det gjelder også hvis en senere generatorversjon slutter å skrive en fil (se [CLI-13](#cli-13)); da må `gen/` slettes én gang.

```diff
--- a/packages/srv-codegen/src/generate.ts
+++ b/packages/srv-codegen/src/generate.ts
@@ -1,2 +1,10 @@
-import { mkdirSync, rmSync, writeFileSync } from "node:fs";
+import {
+  existsSync,
+  mkdirSync,
+  readdirSync,
+  readFileSync,
+  rmSync,
+  statSync,
+  writeFileSync,
+} from "node:fs";
 import { dirname, join } from "node:path";
@@ -46,4 +54,29 @@ export function generateAll(spec: SrvSpec, opts: GenerateOptions = {}): Map<stri
 
+// The fixed start of GENERATED_HEADER (util.ts).
+const GENERATED_PREFIX = "// AUTO-GENERATED BY @srv/codegen";
+
+function assertReplaceableGenDir(outDir: string, files: Map<string, string>): void {
+  if (!existsSync(outDir)) return;
+  if (!statSync(outDir).isDirectory()) {
+    throw new Error(`Refusing to generate into ${outDir}: not a directory.`);
+  }
+  const entries = readdirSync(outDir);
+  if (entries.length === 0) return;
+  const known = new Set([...files.keys()].map((rel) => rel.split("/")[0]));
+  const foreign = entries.filter((name) => !known.has(name));
+  const router = join(outDir, "router.ts");
+  const looksGenerated =
+    existsSync(router) && readFileSync(router, "utf8").startsWith(GENERATED_PREFIX);
+  if (foreign.length > 0 || !looksGenerated) {
+    const found = foreign.length > 0 ? ` (found ${foreign.slice(0, 3).join(", ")})` : "";
+    throw new Error(
+      `Refusing to delete ${outDir}: not a previous srv gen output${found}. ` +
+        "Use an empty, missing or previously generated directory.",
+    );
+  }
+}
+
 /**
- * Writes generated artifacts cleanly to outDir (strict Generation Gap: never touches src/).
+ * Replaces outDir with the generated artifacts. outDir must be missing, empty or a
+ * previous srv gen output; anything else is refused before a single file is deleted.
  */
@@ -55,2 +88,3 @@ export function writeGeneratedFiles(
   const files = generateAll(spec, opts);
+  assertReplaceableGenDir(outDir, files);
   rmSync(outDir, { recursive: true, force: true });
```

**Regresjonstest.** I `packages/srv-cli/test/cli.test.ts`, i testen som begynner på linje 37: (a) kall `runGen(v1Path, join(dir, "src"), "sqlite")` etter at `src/custom.ts` er skrevet; forvent `ok === false` og at filen finnes uendret. (b) Lag en `.git`-mappe i `dir` og kall `runGen(v1Path, dir, "sqlite")`; forvent `ok === false` og at `.git` og `spec/service.spec.ts` finnes. (c) Legg en ekstra fil i `gen/clients/` og kall `runGen` mot `join(dir, "gen")` en gang til; forvent `ok === true` og at den ekstra filen er borte.

**Utprøvd.** Ja, i en kopi av repoet: kontrollen over lagt inn i `generate.ts` og feilen fanget i `runGen` og `runDev`; `--out src`, `--out .` og `--out "$GEN_DIR"` med usatt variabel ga `Refusing to delete ...` og exit 1 uten at noe ble slettet, `srv dev --gen keepme` skrev feilen og kjørte videre, og ny generering til standardstien `gen` virket og fjernet en utdatert fil i `gen/clients/`; alle sju eksemplene regenerert uten endring i `git status`, og 88 av 88 tester grønne med de tre kontrollene fra regresjonstesten lagt til.

<a name="cli-2"></a>

### CLI-2: Utdata over 64 KiB kuttes når stdout er en pipe, med exit-kode 0

- **Alvorlighet:** høy · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-2`
- **Sted:** `packages/srv-cli/src/bin.ts:33-34,40-41,48-49,56-57,65-66,74-75,92-93,101-102,115-116`

**Hva er galt.** Hver kommando skriver hele resultatet med ett `console.log`- eller `console.error`-kall og kaller `process.exit()` rett etterpå. Skriving til en pipe er asynkron på Linux, så alt utover pipe-bufferen på 64 KiB kan gå tapt når prosessen avsluttes. `srv test-auth dist/srv.json --json | <mottaker>` gir da avkuttet, ugyldig JSON med exit-kode 0, og mottakeren får ikke noe signal om at noe mangler. `README.md:44` presenterer nettopp `srv check --json` og `srv test-auth --json` som maskingrensesnittet for AI-agenter.

**Når det slår til.** Når stdout (eller stderr ved feil) er en pipe eller socket på Linux/POSIX og meldingen er større enn 64 KiB. Omdirigering til fil og utskrift til terminal er ikke berørt. Hvor mye som kommer fram, er et kappløp mellom mottakeren og `process.exit()`: i en kontrollkjøring med fem kjøringer per app kom de fire rapportene mellom 64 KiB og 100 000 byte hele fram i 6 av 20 kjøringer, rapporten for nexus-erp aldri. Små rapporter kommer alltid fram: marketplace-hub (45 020 byte) og taskhub (14 842 byte) var komplette i alle kjøringer.

**Bevis.** Størrelsen på `srv test-auth <app>/dist/srv.json --json` skrevet til fil og sendt gjennom en pipe under verifiseringen: campus-lms 82 650 mot 65 536 byte, clinic-care 74 461 mot 65 536, fleet-dispatch 95 707 mot 65 536, ledger-vault 66 471 mot 65 536 og nexus-erp 223 537 mot 65 536 (én gang 81 920), alle med exit-kode 0. `jq` svarte `parse error: Unfinished string at EOF`. Python `subprocess.run(capture_output=True)` fikk exit 0 og 65 536 byte ugyldig JSON. Nodes egen `spawnSync` fikk 146 176 av 223 537 byte i 3 av 3 kjøringer, og asynkron `execFile` ble avkuttet i 1 av 3. Mekanismen isolert, og mot repoet etter `pnpm -r build`:

```bash
node -e "console.log('x'.repeat(200000)); process.exit(0)" | wc -c       # 65536
node -e "console.log('x'.repeat(200000)); process.exitCode = 0" | wc -c  # 200001
node packages/srv-cli/dist/bin.js test-auth examples/nexus-erp/dist/srv.json --json | wc -c   # 65536 av 223537
```

**Forslag til endring.**
1. I `packages/srv-cli/src/bin.ts`: innfør avslutningsfunksjonen `finish(result)` (importer `type CliResult` fra `./commands.js`) og bruk den i alle grener i stedet for `process.exit()`. Diffen under viser funksjonen og grenene for hjelp, `init`, `check` og ukjent kommando; `build`, `diff`, `test-auth` og `gen` endres på samme måte som `check`, og bruksfeilen i `diff` (linje 65-66) setter `process.exitCode = 1` før `return`.
2. Ikke kall `process.exit()` noe sted i `bin.ts`. Prosessen avslutter selv når hendelsesløkken er tom; `runTestAuth` lukker allerede databasen i `finally` (`packages/srv-cli/src/test-auth.ts:1046-1048`).
3. Ta [CLI-16](#cli-16) samtidig. Når prosessen ikke lenger avbrytes, skriver Node `ExperimentalWarning` for `node:sqlite` (169 byte) på stderr fra alle kommandoer. Med lat lasting fra [CLI-16](#cli-16) kommer advarselen bare fra `test-auth`, som oppretter en SQLite-adapter. Stdout er uberørt i begge tilfeller.

```diff
--- a/packages/srv-cli/src/bin.ts
+++ b/packages/srv-cli/src/bin.ts
@@ -15,2 +23,9 @@ function hasFlag(args: string[], name: string): boolean {
 
+// Sets process.exitCode instead of calling process.exit(): exiting right after a write
+// drops everything beyond the 64 KiB pipe buffer when stdout or stderr is a pipe.
+function finish(result: CliResult): void {
+  if (result.message) (result.ok ? console.log : console.error)(result.message);
+  process.exitCode = result.exitCode;
+}
+
 function printHelp() {
@@ -33,3 +48,3 @@ async function main() {
     printHelp();
-    process.exit(0);
+    return;
   }
@@ -38,5 +53,4 @@ async function main() {
     const dir = rest[0] ?? ".";
-    const res = runInit(dir);
-    if (res.message) console.log(res.message);
-    process.exit(res.exitCode);
+    finish(runInit(dir));
+    return;
   }
@@ -54,5 +68,4 @@ async function main() {
     const jsonPath = positional[0] ?? "dist/srv.json";
-    const res = runCheck(jsonPath, { json: hasFlag(rest, "--json") });
-    if (res.message) (res.ok ? console.log : console.error)(res.message);
-    process.exit(res.exitCode);
+    finish(runCheck(jsonPath, { json: hasFlag(rest, "--json") }));
+    return;
   }
@@ -115,3 +128,3 @@ async function main() {
   printHelp();
-  process.exit(1);
+  process.exitCode = 1;
 }
```

**Regresjonstest.** Ny test i `packages/srv-cli/test/cli.test.ts` som starter den bygde `packages/srv-cli/dist/bin.js` med `spawnSync(process.execPath, [bin, "test-auth", nexusSpecPath, "--json"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })`, slik `examples/marketplace-hub/test/marketplace-hub.e2e.test.ts:883-892` allerede starter CLI-et. Den forventer exit-kode 0, at `stdout.length` er over 65 536 og at `JSON.parse(stdout)` lykkes. På dagens kode feiler den i `JSON.parse` (`Unterminated string in JSON at position 146176`).

**Utprøvd.** Ja, i en kopi av repoet: `finish` innført og alle ni `process.exit()`-kall i `bin.ts` fjernet; med fem kjøringer per app gjennom `| wc -c` for de fem store rapportene var 19 av 25 avkuttet før endringen og 0 av 25 etter, og `spawnSync` fikk 223 537 byte gyldig JSON i 3 av 3 kjøringer; exit-kodene for hjelp, ukjent kommando, `diff` uten argumenter, `check` på manglende fil og de vellykkede kommandoene var uendret; 89 av 89 tester grønne (de 88 eksisterende og den nye pipe-testen).

<a name="cli-3"></a>

### CLI-3: Argumentparseren ignorerer ukjente flagg, manglende verdier og `--flagg=verdi`

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-8`, se også `emitters-19`
- **Sted:** `packages/srv-cli/src/bin.ts:6-14,37-41,45-46,53,79-90,97-99`

**Hva er galt.** `bin.ts` leser argumenter med to hjelpere, `getFlag` (`args.indexOf(name)`) og `hasFlag` (`args.includes(name)`). Ingenting avviser ukjente flagg, et flagg uten verdi faller tilbake til standardverdien, `--flagg=verdi` gjenkjennes ikke, `--help` forstås bare som første argument, og `--dialect` kastes til `SqlDialect` uten kontroll. Flere av tilfellene endrer hva kommandoen gjør, mens exit-koden fortsatt er 0. Det mest alvorlige er at `srv test-auth ... --snapshot` uten verdi, eller med flagget feilstavet, hopper over sammenligningen mot snapshot og melder 0 feil. Det er den kontrollen steg 6 i `AGENTS.md` bygger på.

**Når det slår til.** Når en utvikler eller et skript sender et ukjent eller feilstavet flagg, et flagg uten verdi (typisk en usatt skallvariabel), `--flagg=verdi`, eller `--help` etter en underkommando. Korrekt stavede kommandoer i formen `--flagg verdi` virker som dokumentert.

**Bevis.** Kjørt mot en kopi av `srv.json` og snapshot fra taskhub:
- `srv test-auth` på en spec som eksponerer et view for agentklienten: med `--snapshot srv.auth-matrix.snap.json` gir den `Snapshot mismatch ... CHANGED matrix.mcp_agent:member.views.myAssignedTasks` og exit 1. Med `--snapshot` uten verdi, eller skrivefeilen `--snapshto fil`, gir den `27 invariant check(s), 0 failure(s).` og exit 0.
- `srv gen --out=g4` genererte til `./gen` (etter å ha tømt den) og ga exit 0.
- `srv gen other.srv.json --out g1` ga exit 0, men genererte fra `./dist/srv.json`; posisjonsargumentet ble ignorert.
- `srv gen --dialect postgresql` skrev `(dialect: postgresql)`, ga exit 0 og en `schema.sql` med overskriften `-- AUTO-GENERATED srv/1 SQLite DDL` uten `PRAGMA`-linjen.
- `srv init --help` opprettet en mappe med navnet `--help`. `srv build --help` kjørte et bygg og overskrev `dist/srv.json`.
- `srv check dist/srv.json --jsno` ga tekstutdata og exit 0. `srv build --spec --out x.json` ga `Spec file not found: .../--out`. `srv --version` ga `Unknown command` og exit 1.

**Forslag til endring.**
1. Flytt argumenttolkingen til en ny modul `packages/srv-cli/src/args.ts` som eksporterer `parseCommand(cmd, rest)`, bygget på `parseArgs` fra `node:util` med `strict: true`. Det krever ingen ny avhengighet. Erstatt `getFlag` og `hasFlag` (`bin.ts:6-14`) og de håndskrevne posisjonsfiltrene (`bin.ts:53,61,79-86`) med den.
2. La en tabell per underkommando angi tillatte flagg og største antall posisjonsargumenter. `parseArgs` avviser da ukjente flagg og manglende verdier og forstår `--flagg=verdi`. Tom streng (`--out ""`) slipper gjennom `parseArgs` og må avvises eksplisitt.
3. Legg til egne kontroller i `bin.ts`: `--dialect` må være `sqlite` eller `postgres`; `--update-snapshot` krever `--snapshot` (i dag har flagget alene ingen virkning og gir ingen melding, `packages/srv-cli/src/test-auth.ts:979`); `srv gen` godtar spec-stien som posisjonsargument på lik linje med `check` og `test-auth`.
4. Håndter `--help` og `-h` for hver underkommando før noe arbeid gjøres, og legg til `--version`, som leser `version` fra `../package.json` relativt til `bin.js`.
5. Skriv bruksfeil som én linje på stderr sammen med bruksteksten for kommandoen, og gi exit-kode 2 (se [CLI-4](#cli-4)). Skript som i dag er avhengige av at feil flagg ignoreres, vil begynne å feile; det er hensikten.

```ts
// packages/srv-cli/src/args.ts
import { type ParseArgsConfig, parseArgs } from "node:util";

type Options = NonNullable<ParseArgsConfig["options"]>;
const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;

const COMMANDS: Record<string, { options: Options; maxPositionals: number }> = {
  init: { options: {}, maxPositionals: 1 },
  build: { options: { spec: str, out: str }, maxPositionals: 0 },
  check: { options: { json: bool }, maxPositionals: 1 },
  gen: { options: { "spec-json": str, out: str, dialect: str }, maxPositionals: 1 },
  "test-auth": { options: { snapshot: str, "update-snapshot": bool, json: bool }, maxPositionals: 1 },
  // diff og dev på samme måte
};

export function parseCommand(cmd: string, rest: string[]) {
  const def = COMMANDS[cmd];
  if (!def) throw new Error(`Unknown command: "${cmd}"`);
  const parsed = parseArgs({
    args: rest,
    options: { ...def.options, help: { type: "boolean", short: "h" } },
    allowPositionals: true,
    strict: true,
  });
  const values = parsed.values as Record<string, string | boolean | undefined>;
  if (parsed.positionals.length > def.maxPositionals) {
    throw new Error(`Unexpected argument: ${parsed.positionals[def.maxPositionals]}`);
  }
  for (const [name, value] of Object.entries(values)) {
    if (value === "") throw new Error(`--${name} requires a non-empty value`);
  }
  return { values, positionals: parsed.positionals };
}
```

Skissen er typesjekket mot `packages/srv-cli/tsconfig.json` og kjørt på Node 22.24.0 med tilfellene over: `--jsno` og `--snapshto` gir `Unknown option`, `--snapshot` uten verdi gir `Option '--snapshot <value>' argument missing`, `--out=g4` gir `out: "g4"`, og `--out ""` avvises. Koblingen inn i `bin.ts` er ikke prøvd.

**Regresjonstest.** Ny fil `packages/srv-cli/test/args.test.ts` som kaller `parseCommand` direkte: `("check", ["x.json", "--jsno"])`, `("test-auth", ["x.json", "--snapshot"])`, `("gen", ["--out", ""])` og `("build", ["ekstra"])` skal kaste; `("gen", ["--out=g4"])` skal gi `values.out === "g4"`; `("init", ["--help"])` skal gi `values.help === true`. I tillegg én prosesstest mot `dist/bin.js`: `test-auth <spec> --snapshot` uten verdi skal gi exit-kode 2 og ingen linje med `0 failure(s)`.

<a name="cli-4"></a>

### CLI-4: `--json` gir ikke alltid JSON på stdout, og vanlige brukerfeil ender i stack trace

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-6`, `cli-hygiene-7`, se også `format-6`
- **Sted:** `packages/srv-cli/src/bin.ts:48,56,74,92,101,119`, `packages/srv-cli/src/commands.ts:126,158-167,216-232,275-277,326`, `packages/srv-cli/src/test-auth.ts:491-502`

**Hva er galt.** Med `--json` skrives rapporten til stdout når kommandoen lykkes og til stderr når den feiler, så `srv check x --json > out.json` gir en tom fil nettopp når det finnes feil å lese. Manglende fil gir et objekt med annen form enn validatorens diagnostikk, ugyldig JSON gir en Node stack trace, og `srv test-auth --json` svarer med ren tekst når spec-en mangler eller er ugyldig. `main()` kalles som `void main()` uten `catch`, og kommandoene kaller `import()`, `JSON.parse`, `readFileSync` og `mkdirSync` ubeskyttet, så en spec med syntaksfeil eller `srv init <fil>` ender i en ufanget feil med samme exit-kode 1 som en ekte valideringsfeil. `runDiff` validerer ingen av de to filene. Stack trace-delen alene (`cli-hygiene-7`) er nedjustert til lav, fordi hver trace fortsatt navngir fil, linje og årsak.

**Når det slår til.** Ved enhver feilende `--json`-kjøring der mottakeren bare leser stdout (`> out.json`, `| jq`), og ved feil som oppstår før valideringen: manglende eller ugyldig fil, spec som ikke lar seg importere, `srv init` mot en eksisterende fil. En mottaker som fanger begge strømmer og tåler annet enn JSON, får fortsatt informasjonen. Dokumentasjonen lover strukturert `--json`-diagnostikk (`README.md:44`, `docs/API-DESIGN-RATIONALE.md:125`) uten å definere kanalen, så dette er et hull i kontrakten, ikke et brutt løfte.

**Bevis.**
- `check invalid.json --json`: exit 1, stdout 0 byte, stderr 242 byte JSON.
- `check bad.json --json` (filen inneholder `{ bad json`): exit 1, stdout 0 byte, stderr `SyntaxError: Expected property name or '}' in JSON` med stack.
- `check nope.json --json`: `{"valid":false,"errors":[{"code":"FILE_NOT_FOUND","message":...}]}` på stderr, uten `severity` og `path`.
- `diff good.json nope.json --json`: `ENOENT` med stack. `test-auth nope.json --json`: `srv.json not found: ...` som ren tekst. `test-auth invalid.json --json`: `Invalid spec:` fulgt av tekstlinjer.
- `diff good.json agent.json --fail-on-security-review --json`: exit 1, stdout 0 byte, stderr 451 byte JSON med `AGENT_EXPOSED`. Uten `--fail-on-security-review` kommer samme JSON på stdout med exit 0.
- `srv build` på en spec med syntaksfeil: `node:internal/process/promises:394 triggerUncaughtException` og `ERR_INVALID_TYPESCRIPT_SYNTAX` med stack. `export default 42` gir `Build failed: Cannot use 'in' operator to search for 'format' in 42`, og `export default {}` gir `Build failed: Cannot convert undefined or null to object`.
- `srv init afile`: `ENOTDIR: not a directory, mkdir '.../afile/spec'` med stack. `srv gen --spec-json bad.json`: `SyntaxError` med stack.
- `srv diff good.json invalid.json`, der `invalid.json` feiler `srv check` med `INVALID_DEFAULT_ROLE`, skriver 0 endringer og gir exit 0. `srv diff good.json` mot en fil som bare inneholder `{}` krasjer med `TypeError` i `diffSpecs`.

**Forslag til endring.**
1. Ny hjelper `readSpecJson(path)` i `packages/srv-cli/src` som returnerer enten dokumentet eller en `Diagnostic` med `severity`, `code` (`FILE_NOT_FOUND` eller `INVALID_JSON`), `path` og `message`. Bruk den i `runCheck` (`commands.ts:217-232`), `runGen` (linje 322-326), `runDiff` (linje 275-276) og `runTestAuth` (`test-auth.ts:491-495`).
2. I `runDiff`: kjør `validateSpec` på begge dokumentene før `diffSpecs`. En ugyldig fil gir `ok: false` og diagnostikken med filnavnet foran. Diff-kontrollen skal ikke kunne melde «0 endringer» om en fil `srv check` avviser.
3. I `--json`-modus skal hver kommando skrive nøyaktig ett JSON-dokument til stdout uansett exit-kode. Feil før valideringen bruker formen `{ valid: false, errors: Diagnostic[], warnings: [] }`, også i `runTestAuth` og `runDiff`. Utvid `finish` fra [CLI-2](#cli-2) med en `json`-parameter som velger stdout.
4. I `bin.ts:119`: bytt `void main()` med `main().catch(...)` som skriver én linje `srv: <melding>` til stderr (eller et JSON-dokument med koden `INTERNAL_ERROR` til stdout når `--json` er gitt) og setter exit-kode 2. Det dekker også tilfellet der `validateSpec` selv kaster på et dokument med feil struktur (`format-6`).
5. Exit-koder: 0 for vellykket, 1 for en kontroll som feilet (valideringsfeil, diff-kontroll, snapshot-avvik), 2 for bruksfeil, manglende eller uleselig fil og interne feil. Skriv dem inn i `printHelp()` og i README.
6. I `runBuild` (`commands.ts:159`): avvis en standardeksport som ikke er et objekt med nøkkelen `service`, med den eksisterende meldingen `Spec file must export a default defineService(...) value.` I `runInit` (linje 125-128): returner en `CliResult` med feilmelding når `targetDir` finnes og ikke er en mappe.

Endringen flytter feilende `--json`-utdata fra stderr til stdout. Mottakere som i dag leser stderr ved feil, må oppdateres. Snapshotene av auth-matrisen berøres ikke.

```ts
import type { Diagnostic } from "@srv/format";

export type SpecFile = { ok: true; doc: unknown } | { ok: false; diagnostic: Diagnostic };

export function readSpecJson(path: string): SpecFile {
  const abs = resolve(path);
  const fail = (code: string, message: string): SpecFile => ({
    ok: false,
    diagnostic: { severity: "error", code, path: "$", message },
  });
  if (!existsSync(abs)) return fail("FILE_NOT_FOUND", `srv.json not found: ${abs}`);
  try {
    return { ok: true, doc: JSON.parse(readFileSync(abs, "utf8")) as unknown };
  } catch (err) {
    return fail("INVALID_JSON", `${abs}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
```

**Regresjonstest.** I `packages/srv-cli/test/cli.test.ts`: (a) `runCheck(badJsonPath, { json: true })` skal returnere uten å kaste, og `JSON.parse(message).errors[0]` skal ha `code === "INVALID_JSON"` samt `severity` og `path`. (b) `runCheck(missingPath, { json: true })` skal gi `FILE_NOT_FOUND` med samme felter. (c) `runDiff(v1Path, invalidPath)` skal gi `ok === false` og nevne `INVALID_DEFAULT_ROLE`; `runDiff(v1Path, emptyObjectPath)` skal ikke kaste. (d) `runTestAuth(missingPath, { json: true })` skal gi en melding som lar seg parse som JSON. (e) Prosesstest mot `dist/bin.js`: `check invalid.json --json` skal gi gyldig JSON på stdout og exit 1; `init <eksisterende fil>` skal gi exit 2 og en feilmelding på stderr uten linjer som begynner med `    at `; `build` på en spec med syntaksfeil skal gi exit 1 og heller ingen slike linjer.

<a name="cli-5"></a>

### CLI-5: Siste steg i README Quick Start krasjer: bygget server finner ikke skjema og `index.html`

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `cli-hygiene-4`, `runtime-13`, `blackbox-11`, `sql-21`, `examples-6`
- **Sted:** `README.md:74-76`, `examples/taskhub/package.json:12,14`, `examples/taskhub/src/server.ts:13`, `examples/taskhub/src/main.ts:14`, `examples/marketplace-hub/src/server.ts:15`, `examples/campus-lms/src/server.ts:18`, `examples/ledger-vault/src/server.ts:21`, `examples/nexus-erp/src/server.ts:13`, `examples/nexus-erp/package.json:14`

**Hva er galt.** Eksempelappene finner `gen/schema*.sql` (og taskhub `clients/web-ui/index.html`) relativt til den kompilerte filen i `dist/src`. Byggeskriptet er ren `tsc`, som ikke kopierer `.sql`- og `.html`-filer, så `pnpm --filter taskhub start` avslutter med `ENOENT` før serveren lytter. README lover på linje 74-76 «TaskHub live server + Web UI on http://localhost:3000». Testene er grønne fordi vitest kjører TypeScript-kildene, der `../gen` treffer riktig mappe. Ett av de fem funnene var satt til høy; det er nedjustert til middels fordi feilen ligger i eksempelappene og byggeskriptet, ikke i rammeverket, og to kopierte filer omgår den.

**Når det slår til.** Alltid, på alle maskiner, for kompilert utdata. Berørt er taskhub (dokumentert i README), marketplace-hub (`start()` i `src/server.ts:29-71` feiler på samme måte; appen har ikke noe `start`-skript) og de tre andre appene som leser en skjemafil (campus-lms, ledger-vault, nexus-erp) hvis noen starter dem fra `dist`. clinic-care og fleet-dispatch får en `DbAdapter` utenfra og leser ingen fil. `pnpm start` i nexus-erp kjører en modul som bare eksporterer en fabrikkfunksjon, og avslutter med exit-kode 0 uten å lytte.

**Bevis.** På en ren klone passerte hvert steg i Quick Start fram til det siste (88 av 88 tester, typesjekk og lint med exit 0). Siste steg ga `Error: ENOENT: no such file or directory, open '.../examples/taskhub/dist/gen/schema.sqlite.sql'` fra `initializeSchema` (`dist/src/server.js:12`) og exit-status 1. Etter manuell kopiering av skjemafilen kom `ENOENT` for `dist/clients/web-ui/index.html`. Med begge filene kopiert startet serveren; `GET /` ga 200 `text/html` (7 848 byte) og `GET /v1/health` ga 200. `node dist/src/server.js` i marketplace-hub ga `ENOENT ... dist/gen/schema.sql` og exit 1. `pnpm start` i nexus-erp ga ingen utdata og exit 0. Samme krasj ble sett uavhengig under verifiseringen av fem andre områder; hver gang serveren skulle brukes, måtte de to filene først kopieres inn i `dist` for hånd.

**Forslag til endring.**
1. La generatoren skrive DDL-en som en TypeScript-modul, slik at den overlever kompilering. Ny fil `packages/srv-codegen/src/emit-schema.ts` med `emitSchemaModule(spec)`, og `files.set("schema.ts", emitSchemaModule(spec))` i `generateAll` (`packages/srv-codegen/src/generate.ts:28-35`). La malen i `packages/srv-codegen/src/emit-testing.ts` importere `SQLITE_DDL` fra `./schema.js` i stedet for å bygge inn sin egen kopi (linje 10 og 46). Regenerer alle eksemplene med `srv gen`.
2. Bytt fil-lesingen i de fem serverne med `import { SQLITE_DDL } from "../gen/schema.js"`, og bruk konstanten der den innleste DDL-strengen brukes i dag: `examples/taskhub/src/server.ts:12-16`, `examples/nexus-erp/src/server.ts:12-16`, `examples/campus-lms/src/server.ts:17-19`, `examples/ledger-vault/src/server.ts:21-23` og `examples/marketplace-hub/src/server.ts:15-17`.
3. I `examples/taskhub/src/main.ts:14`: finn `index.html` fra både `src/` og `dist/src/` (skisse under).
4. Fjern `"start"` fra `examples/nexus-erp/package.json:14`, eller legg til en `src/main.ts` etter mønsteret fra taskhub.
5. Rammeverket har ingen kontroll som ville fanget dette. Legg til en røyktest som starter den kompilerte serveren (se under), og la `srv init` generere en server som bruker `gen/schema.ts` (se [CLI-11](#cli-11)).

Et enklere alternativ uten generatorendring er et kopisteg i byggeskriptet (`cpSync` fra `node:fs`), men da må hver app huske det, og `srv init`-malen får samme hull.

```ts
// packages/srv-codegen/src/emit-schema.ts
export function emitSchemaModule(spec: SrvSpec): string {
  return `${GENERATED_HEADER}export const SQLITE_DDL = ${JSON.stringify(generateDDL(spec, "sqlite"))};
export const POSTGRES_DDL = ${JSON.stringify(generateDDL(spec, "postgres"))};
`;
}

// examples/taskhub/src/main.ts: src/main.ts har app-roten ett nivå opp, dist/src/main.js to nivåer opp
const indexPath = ["..", "../.."]
  .map((up) => join(__dirname, up, "clients/web-ui/index.html"))
  .find((candidate) => existsSync(candidate));
if (!indexPath) throw new Error("clients/web-ui/index.html not found");
const indexHtml = readFileSync(indexPath, "utf8");
```

**Regresjonstest.** Ny fil `examples/taskhub/test/start.smoke.test.ts` som starter `node dist/src/main.js` med `PORT` satt til en ledig port, venter på linjen `TaskHub srv/1 server running`, forventer 200 fra `/v1/health` og 200 `text/html` fra `/`, og stopper prosessen i `afterEach`. Testen forutsetter at eksemplene er bygget før testkjøringen (se [CLI-10](#cli-10)). I `packages/srv-codegen/test/codegen.test.ts:137-139`: legg til `expect(files.has("schema.ts")).toBe(true)` og en sjekk av at `testing.ts` importerer fra `./schema.js`.

**Utprøvd.** Ja, i en kopi av repoet, steg 1 til 3 for taskhub: `emit-schema.ts` lagt til, `emit-testing.ts` og taskhubs `server.ts` og `main.ts` endret, alle sju eksemplene regenerert (15 filer for taskhub); den kompilerte serveren startet uten kopierte filer, `GET /v1/health` ga 200 og `GET /` ga 200 `text/html` med 7 848 byte; alle testene, typesjekk og lint grønne.

<a name="cli-6"></a>

### CLI-6: `srv dev` avslutter ved første syntaksfeil i spec-filen

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-9`, se også `cli-hygiene-7`
- **Sted:** `packages/srv-cli/src/commands.ts:156-158,347-360,367-369`

**Hva er galt.** Watch-syklusen venter på `runBuild`, og den dynamiske importen der (linje 158) står utenfor enhver `try/catch`. I watcher-callbacken startes syklusen med `void cycle()` (linje 368), så en feil ved import blir en uhåndtert rejection, og Node avslutter prosessen med exit-kode 1. Valideringsfeil håndteres, men syntaksfeil gjør det ikke, og en halvskrevet fil er normaltilstanden mens man redigerer. Utvikleren må starte `srv dev` på nytt etter hver slik lagring.

**Når det slår til.** Ved enhver feil når spec-filen importeres mens watcheren kjører: syntaksfeil, unntak kastet på toppnivå eller en import som ikke lar seg løse. Validerings- og desugar-feil skrives ut, og prosessen fortsetter.

**Bevis.** Med `srv dev` kjørende på starter-spec-en fra `srv init` ga en gyldig redigering to `Rebuilt`-linjer. Etter at linjen `export const broken = {{{ ;` ble lagt til, avsluttet prosessen med exit 1 og `SyntaxError [ERR_INVALID_TYPESCRIPT_SYNTAX]: Unexpected token`. I en egen kjøring ga en udeklarert rolle `[srv dev] Validation failed with 1 error(s): ... [UNKNOWN_ROLE] ...`, og prosessen levde videre. Ingen test dekker `runBuild` eller `runDev`.

**Forslag til endring.**
1. I `runBuild` (`commands.ts:156-158`): legg importen i `try/catch` og returner `{ result: { ok: false, exitCode: 1, message: "Could not load spec <sti>: <feilmelding>" } }`. Det fjerner også stack tracen fra `srv build` ved syntaksfeil (se [CLI-4](#cli-4)).
2. I `runDev` (`commands.ts:347-358`): pakk hele kroppen i `cycle` i `try/catch` som skriver `[srv dev] <melding>`, slik at heller ikke feil fra `writeGeneratedFiles` (se [CLI-1](#cli-1)) stopper watcheren.

**Regresjonstest.** I `packages/srv-cli/test/cli.test.ts`: skriv `export default {{{ ;` til en spec-fil i en midlertidig mappe og forvent at `await runBuild(specPath, outPath)` returnerer `result.ok === false` uten å kaste. For watch-modus: start den bygde `dist/bin.js dev` som barneprosess i en midlertidig mappe med en gyldig spec (en ren `export default { format: "srv/1", ... }` uten importer er nok, siden `desugarService` slipper kanoniske dokumenter rett gjennom), skriv inn en syntaksfeil, vent forbi debounce-tiden på 100 ms, skriv en gyldig spec med nytt `service.name`, og forvent at prosessen fortsatt lever og at `dist/srv.json` får det nye navnet. Stopp prosessen etterpå. En prosesstest virker også etter [CLI-8](#cli-8), der `runDev` starter `bin.js` fra samme mappe som den kompilerte `commands.js`.

**Utprøvd.** Ja, i en kopi av repoet: de to endringene over; etter syntaksfeilen skrev `srv dev` én linje (`[srv dev] Could not load spec ...: Unexpected token`) og levde videre, og bygget på nytt med nytt tjenestenavn da filen ble rettet (før endringen: exit 1 og stack trace); alle testene grønne.

<a name="cli-7"></a>

### CLI-7: `srv dev` slutter å reagere etter en lagring via rename på Linux

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-10`
- **Sted:** `packages/srv-cli/src/commands.ts:362-370`

**Hva er galt.** `runDev` bruker `fs.watch(specDir, { recursive: true })`. På Linux leverer Nodes rekursive watcher ingen flere hendelser for en fil etter at den er erstattet via rename (skriv midlertidig fil, deretter rename over originalen). Etter første slike lagring lever `srv dev` videre, men bygger aldri på nytt og skriver ingenting. Utvikleren sitter da med utdatert `gen/` uten varsel, og en senere syntaksfeil i spec-en blir heller ikke oppdaget.

**Når det slår til.** På Linux, fra og med første lagring som erstatter filen via rename: `sed -i`, «safe write» i JetBrains-editorer og mange agentverktøy som skriver filer. Editorer som skriver på plass, er ikke berørt. macOS og Windows har innebygd rekursiv overvåking og er ikke testet.

**Bevis.** Med `srv dev` kjørende: 1 ombygging ved start, 2 etter en redigering på plass, 3 etter en lagring via rename, og fortsatt 3 etter to nye redigeringer på plass. Etter `sed -i 's/Starter Service/Renamed Service/'` var tallet fortsatt 3, og `dist/srv.json` hadde det gamle navnet. Et isolert skript som teller hendelser for én fil ga med `recursive: true` én hendelse for første redigering, tre for rename-lagringen og ingen for de to neste redigeringene; uten `recursive` ga det én hendelse i hver fase. Resultatet var det samme på Node 22.13.0, 22.18.0 og 22.24.0. De tre hendelsene for rename-lagringen er alle av typen `change` (kontrollert på Node 22.24.0), så hendelsestypen `rename` kan ikke brukes som signal.

**Forslag til endring.**
1. I `runDev` (`commands.ts:362-375`): gjør `watcher` til en `let`, og lukk og opprett watcheren på nytt i `setTimeout`-callbacken før `cycle()` kjøres (ny import: `type FSWatcher` fra `node:fs`). Da ser den nye watcheren den erstattede filen, og redigeringer som kommer mens bygget pågår, fanges av den.
2. Behold `recursive: true`, slik at spec-filer i undermapper fortsatt overvåkes (se [CLI-8](#cli-8)). En ikke-rekursiv watcher er et enklere alternativ, men ser ikke undermapper.

```ts
let watcher: FSWatcher;
const onEvent = (_event: string, filename: string | null) => {
  if (!filename || (!filename.endsWith(".ts") && !filename.endsWith(".js"))) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    // Linux: a recursive watcher loses a file that was replaced by rename, so start a new one.
    watcher.close();
    watcher = watch(specDir, { recursive: true }, onEvent);
    void cycle();
  }, 100);
};
watcher = watch(specDir, { recursive: true }, onEvent);
```

**Regresjonstest.** I `packages/srv-cli/test/cli.test.ts` (kjøres på Linux): start `dist/bin.js dev` som barneprosess mot en spec i en midlertidig mappe, erstatt spec-filen ved å skrive en ny fil ved siden av og kalle `renameSync` over originalen, vent på ombygging, gjør så en endring på plass med nytt `service.name`, og forvent at `dist/srv.json` får det siste navnet. Testen feiler på dagens kode.

**Utprøvd.** Ja, i en kopi av repoet: koden over lagt inn i `runDev`; antall ombygginger økte med én for hver av sju lagringer etter hverandre (på plass, via rename, på plass to ganger, `sed -i`, på plass, ny fil i en undermappe), og `dist/srv.json` fikk navnet fra `sed -i`; før endringen sto tallet på 3 fra rename-lagringen til og med siste redigering på plass; alle testene og lint grønne.

<a name="cli-8"></a>

### CLI-8: Spec fordelt på flere filer: `tsc` og `srv build` krever motsatte importendelser

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-11`
- **Sted:** `packages/srv-cli/src/commands.ts:156-158`, `tsconfig.base.json:4-5`, `examples/*/tsconfig.json`

**Hva er galt.** Spec-en lastes med Nodes typestripping, som krever `./helper.ts` i relative importer og avviser `enum`, `namespace`, parameter properties, dekoratorer og sti-alias. Eksemplenes `tsconfig.json` (NodeNext uten `rewriteRelativeImportExtensions`) avviser `.ts` i importstier og krever `.js`, som `srv build` ikke kan løse. I `srv dev` er det i tillegg bare inngangsfilen som får ny cache-nøkkel (`commands.ts:157`), så en endring i en importert hjelpefil logges som `Rebuilt`, men gir utdatert resultat. Ingenting av dette er dokumentert, og alle sju eksempel-spec-ene er enkeltfiler på 194 til 1 874 linjer. For enkeltbygg finnes en enkel utvei: én linje i appens `tsconfig.json` får `tsc` og `srv build` til å være enige.

**Når det slår til.** Når en spec deles på flere filer med den `tsconfig.json` eksemplene leveres med. Utdatert resultat krever i tillegg `srv dev` og en endring i en importert fil; der finnes det ingen annen omgåelse enn å starte `srv dev` på nytt.

**Bevis.** I en ny workspace-pakke med samme `tsconfig` som eksemplene: `import "./names.ts"` ga `Built` fra `srv build` og `error TS5097` fra `tsc`. `import "./names.js"` ga `ERR_MODULE_NOT_FOUND` fra `srv build` og exit 0 fra `tsc`. Uten filendelse feilet begge. `srv dev`: navnet var `Name v1` ved start; etter endring av `names.ts` til `v2` viste loggen en ny `Rebuilt`, men `srv.json` sa fortsatt `Name v1`, også etter at inngangsfilen ble berørt. Et enkeltstående `srv build` ga `Name v2`. `enum`, `namespace` og parameter property i en spec ga `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. Søk etter «multi-file», «type stripping» og «erasable» i README og `docs/*.md` ga ingen treff. Kontrollert med `tsc` 7.1.2: med `rewriteRelativeImportExtensions` godtas `.ts`-importen (exit 0), og med `erasableSyntaxOnly` gir en `enum` i spec-en `error TS1294`.

**Forslag til endring.**
1. Legg `"rewriteRelativeImportExtensions": true` og `"erasableSyntaxOnly": true` i `compilerOptions` i `examples/*/tsconfig.json` og i `tsconfig.json`-malen fra `srv init` ([CLI-11](#cli-11)). Da godtar `tsc` de samme importene som `srv build`, og `tsc` avviser syntaks typestrippingen ikke tåler. Ikke legg flaggene i `tsconfig.base.json`: `packages/srv-sql/src/dialect.ts:15` bruker en parameter property, som `erasableSyntaxOnly` avviser.
2. I `runDev` (`commands.ts:347-358`): kjør hvert bygg i en kortlivet barneprosess i stedet for å importere spec-en i watch-prosessen. Da leses alle importerte moduler på nytt, og en spec som krasjer, kan ikke ta med seg watcheren. `cycle` blir synkron, så `await cycle()` (linje 360) og `void cycle()` (linje 368) blir `cycle()`. Barneprosessen skriver selv `Built ...` og eventuelle feil, uten prefikset `[srv dev]`. Et enkeltstående `srv build` tok 64 til 70 ms for taskhub og 86 til 109 ms for nexus-erp på evalueringsmaskinen (fem kjøringer hver).
3. Dokumenter reglene i `docs/AUTHORING-GUIDE.md`, seksjon 1 («Minimal End-to-End `spec/service.spec.ts`»), i et nytt avsnitt om spec i flere filer: relative importer skal ende på `.ts`, bare syntaks som kan strippes er tillatt, og de to `tsconfig`-flaggene kreves.

```ts
// packages/srv-cli/src/commands.ts, i runDev (nye importer: spawnSync, fileURLToPath)
const binPath = fileURLToPath(new URL("./bin.js", import.meta.url));
const cycle = () => {
  const start = Date.now();
  try {
    const child = spawnSync(
      process.execPath,
      [binPath, "build", "--spec", opts.specPath, "--out", opts.outPath],
      { stdio: "inherit" },
    );
    if (child.status !== 0) return;
    const spec = JSON.parse(readFileSync(resolve(opts.outPath), "utf8")) as SrvSpec;
    const written = writeGeneratedFiles(spec, resolve(opts.genDir), { dialect: opts.dialect });
    console.log(`[srv dev] Rebuilt ${opts.outPath} -> generated ${written.length} files in ${Date.now() - start}ms`);
  } catch (err) {
    console.error(`[srv dev] ${err instanceof Error ? err.message : String(err)}`);
  }
};
```

**Regresjonstest.** I `packages/srv-cli/test/cli.test.ts`: lag `spec/service.spec.ts` som importerer `SERVICE_NAME` fra `./names.ts` og eksporterer et kanonisk dokument, og forvent at `runBuild` gir `ok === true` og riktig `service.name`. For watch-modus: start den bygde `dist/bin.js dev` som barneprosess, endre bare `names.ts`, og forvent at `dist/srv.json` får det nye navnet; stopp prosessen etterpå. `runDev` må testes gjennom `dist/bin.js`, fordi `binPath` peker på `bin.js` ved siden av den kompilerte `commands.js`. Typesjekken av eksemplene (`pnpm -r typecheck`) dekker `tsconfig`-flaggene.

**Utprøvd.** Ja, i en kopi av repoet, steg 1 og 2: syklusen over sammen med watcheren fra [CLI-7](#cli-7), og de to flaggene i alle sju `examples/*/tsconfig.json`; `srv dev` på en spec som importerer `./names.ts` ga `Name v2` etter en redigering på plass, overlevde en syntaksfeil i `names.ts`, og ga `Name v3` etter lagring via rename og `Name v4` etter `sed -i`, med 70 til 90 ms per syklus (før endringen sto `Name v1` etter alle lagringene); `pnpm -r typecheck` og `pnpm -r build` ga 0 feil med flaggene satt; alle testene grønne.

<a name="cli-9"></a>

### CLI-9: `srv build` og `srv dev` feiler på Node 22.13 til 22.17, som `engines` tillater

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-5`
- **Sted:** `package.json:6-8`, `packages/srv-cli/src/commands.ts:157-158`, `packages/srv-sql/src/adapter.ts:49`

**Hva er galt.** `runBuild` laster `.ts`-spec-en med en ren dynamisk `import()`, som forutsetter at Nodes innebygde typestripping er på som standard. Det er den først fra Node 22.18.0. Rotpakken erklærer `engines.node >= 22.13.0`, så på 22.13 til 22.17 feiler `srv build` og `srv dev` med `ERR_UNKNOWN_FILE_EXTENSION` og en stack trace, uten noe om at Node-versjonen er årsaken. Ingen av de fem pakkene erklærer `engines`, og en kommentar i `adapter.ts:49` sier «Node 24 built-in».

**Når det slår til.** Node 22.13.0 til 22.17.x uten `--experimental-strip-types`. Bare `srv build` og `srv dev` er berørt; `check`, `gen`, `test-auth` og hele testsuiten virker på 22.13.0.

**Bevis.** Tre Node-binærer kjørt mot taskhub-spec-en: 22.13.0 og 22.17.1 ga `TypeError [ERR_UNKNOWN_FILE_EXTENSION]: Unknown file extension ".ts"` og exit 1; 22.18.0 ga `Built ...` og exit 0; 22.13.0 med `--experimental-strip-types` bygget. På 22.13.0 og 22.17.1 virket `check` (`Check passed`), `gen` (`Generated 14 file(s)`) og `test-auth` (`28 invariant check(s), 0 failure(s)`). Ingen test kaller `runBuild` eller `runDev` (`packages/srv-cli/test/cli.test.ts:6`), så feilen oppdages ikke. `process.features.typescript` er `false` på 22.13.0 og 22.17.1 og `"strip"` på 22.18.0 og når flagget er satt.

**Forslag til endring.**
1. Sett `"node": ">=22.18.0"` i `package.json:7`, og legg samme `engines`-felt i `packages/srv-cli/package.json` og de fire andre pakkene (se [CLI-15](#cli-15)).
2. I `runBuild` (`commands.ts:151-158`), før importen: returner en `CliResult` med klar melding når spec-stien ender på `.ts` og `process.features.typescript` er usann.
3. Rett kommentaren i `packages/srv-sql/src/adapter.ts:49` til det faktiske kravet, og oppgi Node-kravet øverst i Quick Start i `README.md`.

```ts
if (absSpec.endsWith(".ts") && !process.features.typescript) {
  return {
    result: {
      ok: false,
      exitCode: 1,
      message: `srv build needs Node >= 22.18 to load a .ts spec (running ${process.version}). Upgrade Node or set NODE_OPTIONS=--experimental-strip-types.`,
    },
  };
}
```

**Regresjonstest.** I `packages/srv-cli/test/cli.test.ts`: kall `runBuild` på `examples/taskhub/spec/service.spec.ts` med utfil i en midlertidig mappe, og forvent `ok === true` og at utfilen er byte-lik den innsjekkede `examples/taskhub/dist/srv.json`. Selve versjonskontrollen kan ikke enhetstestes uten en eldre Node; den dekkes ved at en eventuell CI-jobb kjører `srv:build` på laveste erklærte Node-versjon.

**Utprøvd.** Ja, i en kopi av repoet, steg 2: kontrollen over lagt inn i `runBuild`; Node 22.13.0 og 22.17.1 ga meldingen over og exit 1 uten stack trace, 22.18.0 bygget, og 22.13.0 med `NODE_OPTIONS=--experimental-strip-types` bygget.

<a name="cli-10"></a>

### CLI-10: Tester og typesjekk kjører mot søsterpakkenes bygde `dist`, som kan være utdatert

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-15`, se også `cli-hygiene-3`
- **Sted:** `package.json:11,13,16`, `vitest.config.ts`, `packages/*/package.json` (`exports` peker til `./dist`), `packages/srv-cli/package.json:8-10`, `AGENTS.md:8-12,20`

**Hva er galt.** Testene i hver pakke importerer egen `../src`, men andre `@srv`-pakker løses gjennom `exports` til `dist`. Før første bygg feiler 11 av 12 testfiler og typesjekken. Verre er det at tester på tvers av pakker kjører mot det gamle bygget etter en kildeendring uten ombygging, uten at noe varsler om det. Rotskriptet `check` (`package.json:16`) bygger ikke først. I tillegg lenkes aldri `srv`-binæren ved første `pnpm install`, fordi `dist/bin.js` ikke finnes ennå, så de bare `srv ...`-kommandoene i `AGENTS.md` virker ikke som skrevet.

**Når det slår til.** Når man endrer `src` i en pakke og kjører `pnpm test` eller `pnpm check` uten `pnpm -r build` først, og på en fersk klone før første bygg. README Quick Start og steg 6 i `AGENTS.md` setter `pnpm -r build` foran test og typesjekk, så den som følger rekkefølgen, unngår feilen på ren klone. Utdatert `dist` oppdages ikke av noe.

**Bevis.** Ren klone før bygg: `Test Files 11 failed | 1 passed (12)` med `Failed to resolve entry for package`, `pnpm typecheck` exit 2 (`TS2307: Cannot find module '@srv/format'`), `pnpm lint` exit 0, og 14 advarsler `Failed to create bin ... srv-cli/dist/bin.js` fra installasjonen. `pnpm exec srv` ga `Command "srv" not found` også etter `pnpm -r build`; lenken kom først etter en ny `pnpm install`. Forsøk med utdatert `dist`: `evaluatePolicyInMemory` i `packages/srv-sql/src/expr.ts` ble endret til alltid å returnere `true`. Uten ombygging feilet 1 av 88 tester; etter ombygging av `@srv/sql` feilet 23. Altså kjørte 22 av de 23 testene som fanger feilen, mot gammel kode. `pnpm -r build` for alle 12 pakkene tok 2,8 og 4,2 sekunder i to kjøringer på evalueringsmaskinen.

**Forslag til endring.**
1. I `vitest.config.ts`: legg til `resolve.alias` som peker de fem `@srv`-pakkene til `packages/<mappe>/src/index.ts`, slik at testene alltid kjører mot kildekoden.
2. I `package.json:11,13,16`: sett `"test": "pnpm -r build && vitest run"`, `"typecheck": "pnpm -r build && pnpm -r typecheck"` og `"check": "pnpm -r build && pnpm -r typecheck && pnpm lint && vitest run"`. Det holder `dist` fersk for typesjekken og for tester som starter `dist/bin.js`, og koster noen sekunder.
3. Sjekk inn en liten `packages/srv-cli/bin/srv.js` med innholdet `#!/usr/bin/env node` og `import "../dist/bin.js";`, og pek `bin.srv` i `packages/srv-cli/package.json:9` til `./bin/srv.js`. Filen finnes da ved første `pnpm install`, og lenken opprettes.
4. I `AGENTS.md:8-12,20`: skriv `pnpm exec srv ...` (eller `pnpm --filter <app> srv:build` og tilsvarende skript), siden `srv` ikke ligger på `PATH`.

```ts
// vitest.config.ts
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (dir: string) =>
  fileURLToPath(new URL(`./packages/${dir}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@srv\/format$/, replacement: src("srv-format") },
      { find: /^@srv\/spec$/, replacement: src("srv-spec") },
      { find: /^@srv\/sql$/, replacement: src("srv-sql") },
      { find: /^@srv\/codegen$/, replacement: src("srv-codegen") },
      { find: /^@srv\/cli$/, replacement: src("srv-cli") },
    ],
  },
  test: { /* som i dag */ },
});
```

**Regresjonstest.** Dette er oppsett og ikke kode, så regresjonen fanges best av en CI-jobb som kjører `pnpm install && pnpm check` på en ren klone (CI mangler i dag, se `cli-hygiene-3`). Engangskontroll etter endringen: legg `return true;` først i `evaluatePolicyInMemory`, kjør `pnpm exec vitest run` uten å bygge, og forvent 22 feilede tester i stedet for 1.

**Utprøvd.** Ja, i en kopi av repoet, steg 1 og 3: med aliasene over passerte alle testene uendret, og mutasjonen ga 22 feilede tester uten ombygging (1 uten aliasene, 23 etter ombygging; den siste er `examples/marketplace-hub/test/marketplace-hub.e2e.test.ts:883-892`, som starter den bygde `dist/bin.js`); med `bin/srv.js` opprettet en `pnpm install --offline` uten `packages/srv-cli/dist` lenken `examples/taskhub/node_modules/.bin/srv`, og `pnpm --filter taskhub exec srv --help` virket etter bygg.

<a name="cli-11"></a>

### CLI-11: `srv init` lager et prosjekt som ikke kan bygges utenfor monorepoet, og malene har feil

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `cli-hygiene-12`, se også `runtime-12`, `spec-10`
- **Sted:** `packages/srv-cli/src/commands.ts:15-145`, `packages/*/package.json`, `README.md:35`

**Hva er galt.** `runInit` skriver fem filer (spec, auth, handler, server og `AGENTS.md`), men ingen `package.json`, `tsconfig.json` eller `.gitignore`, og malene importerer `@srv/spec` og `@srv/sql`, som ikke finnes i npm-registeret; et prosjekt opprettet utenfor workspacet feiler derfor ved første `srv build`. Servermalen `STARTER_SERVER` (`commands.ts:79-92`) oppretter adapteren uten å kjøre DDL-en, så serveren har ingen tabeller. `STARTER_AUTH` (linje 57-69) setter standardrollen `"member"` bak en cast på linje 61, så en rolle som ikke finnes i spec-en, typesjekker og når routeren. `STARTER_AGENTS_MD` (linje 94-122) har drevet fra rot-`AGENTS.md` (linje 119 sier «7 access patterns» og mangler `allow.actorKind` og `forbid.role/owner/self`, som `AGENTS.md:35` lister), mangler blank linje etter de tre `##`-overskriftene, så `pnpm lint` feiler for en ny app under `examples/`, og ber om `tsc --noEmit` uten at malen har en `tsconfig.json`. Ingen `srv`-kommando typesjekker spec-en (den lastes med typestripping, og en ren `.mjs`-spec godtas), så uten `tsconfig.json` og et `typecheck`-skript i malen når argumentfeil som bare `tsc` fanger, generert kode uten varsel (se `spec-10`).

**Når det slår til.** Når `srv init` brukes hvor som helst utenfor dette pnpm-workspacet. Inne i workspacet virker malen når `package.json` og `tsconfig.json` skrives for hånd; da bygger, genererer og typesjekker den, og `srv test-auth` passerer. Serveren og rollefeilen slår til først når noen kjører `buildApp()` eller bytter rollene i spec-en. README hevder ikke at pakkene er publisert, så ingenting dokumentert er brutt; hullet er at `srv init` annonseres (`README.md:35`) uten at resultatet kan løse sine egne importer.

**Bevis.** `srv init myapp` utenfor repoet ga `AGENTS.md`, `spec/service.spec.ts`, `src/auth.ts`, `src/handlers/createItem.ts` og `src/server.ts` (pluss en tom `dist/`). `srv build` i mappen ga `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@srv/spec'` med stack og exit 1. `npm view` ga `E404` for alle fem `@srv`-pakkene. Registeret svarer 200 med `{}` på pakkelisten for organisasjonen `srv`, mens et ubrukt scope gir 404 `Scope not found`; det tyder på at scopet allerede er registrert av noen, men eierskapet er ikke avklart. Med `node_modules/@srv` symlenket til workspace-pakkene bygger samme starter-spec. I utviklereksperimentet hadde den nye appen ingen rolle `member`, malen typesjekket likevel, og `AGENTS.md` fra malen måtte formateres om før lint passerte. Kontrollert i en kopi av repoet: malen typesjekker (exit 0) også når standardrollen i `src/auth.ts` byttes til `"superuser"`, `buildApp()` fra malen svarer 500 `InternalError` på `listItems`, og `biome check` på en fersk mal gir én formatfeil, i `AGENTS.md`.

**Forslag til endring.**
1. I `runInit` (`commands.ts:124-145`): skriv også `package.json`, `tsconfig.json` og `.gitignore` med `writeIfMissing`, fra nye konstanter `STARTER_PACKAGE_JSON`, `STARTER_TSCONFIG` og `STARTER_GITIGNORE`. `package.json` får `"type": "module"`, `engines` og skriptene `srv:build`, `srv:check`, `srv:gen`, `srv:test-auth` og `typecheck`. `tsconfig.json` får innholdet fra `tsconfig.base.json` skrevet inn (malen kan ikke bruke `extends` ut av prosjektet) pluss de to flaggene fra [CLI-8](#cli-8). `.gitignore` får `node_modules/`, `dist/*` og `!dist/srv.json`.
2. Avhengigheter: bestem distribusjonen før `srv init` annonseres. Avklar eierskapet til npm-scopet `srv` eller bytt scope, og publiser, eller dokumenter installasjon fra git. Inntil da kan `runInit` skrive `link:`-avhengigheter til pakkene i den utsjekkingen CLI-et kjører fra når det oppdager at det ligger i et workspace (`../srv-spec/package.json` finnes ved siden av CLI-pakken); det tilsvarer symlenkene som ble brukt under verifiseringen.
3. I `STARTER_SERVER` (`commands.ts:79-92`): kjør DDL-en før serveren opprettes, med `SQLITE_DDL` fra `gen/schema.ts` ([CLI-5](#cli-5)), og gjør `buildApp` asynkron (skisse under).
4. I `STARTER_AUTH` (`commands.ts:57-69`): fjern den faste rollen. Godta rollen fra forespørselen bare når den står i `SRV_SPEC.auth.roles`, og bruk ellers `SRV_SPEC.auth.default_role` (skisse under). At malen stoler på `x-user-id` og `x-user-role` fra forespørselen, er skrevet opp under eksempelappene (`runtime-12`).
5. I `STARTER_AGENTS_MD` (`commands.ts:94-122`): oppdater punkt 6 (linje 119) til teksten i `AGENTS.md:35`, legg en blank linje etter de tre `##`-overskriftene (linje 98, 107 og 113), og la en test sammenligne de åtte konvensjonene i malen med rot-`AGENTS.md`, slik at de ikke driver fra hverandre igjen.
6. Utvid meldingen fra `runInit` (`commands.ts:144`) med neste steg: installer, `srv:build`, `srv:gen`, `typecheck`, `srv:test-auth`.

```ts
// src/auth.ts fra STARTER_AUTH
import type { AuthResult } from "../gen/types.js";
import { SRV_SPEC } from "../gen/views.js";

type Role = AuthResult["actor"]["role"];

function toRole(value: string | null): Role {
  const known = value !== null && SRV_SPEC.auth.roles.includes(value);
  return (known ? value : SRV_SPEC.auth.default_role) as Role;
}

export async function authenticate(req: Request): Promise<AuthResult | null> {
  const userId = req.headers.get("x-user-id");
  if (!userId) return null;
  return {
    actor: { id: userId, role: toRole(req.headers.get("x-user-role")), kind: "user" },
    clientId: "web",
    authMethod: "session",
  };
}

// src/server.ts fra STARTER_SERVER (ny import: SQLITE_DDL fra "../gen/schema.js")
export async function buildApp(dbPath = ":memory:") {
  const db = createSqliteAdapter(dbPath);
  await db.exec!(SQLITE_DDL);
  return createServer({ db, authenticate, handlers: { createItem } });
}
```

**Regresjonstest.** Utvid den første testen i `packages/srv-cli/test/cli.test.ts:23-35` til å forvente `package.json`, `tsconfig.json` og `.gitignore`, at eksisterende filer ikke overskrives, og at hver linje som begynner med `## ` i `AGENTS.md` fra malen følges av en tom linje. Ny test: `runInit(dir)`, deretter `runBuild`, `runCheck`, `runGen` og `runTestAuth` på resultatet, alle med `ok === true`; den forutsetter aliasene fra [CLI-10](#cli-10), slik at `@srv/spec` lar seg løse fra en midlertidig mappe under vitest. Ny test som leser `AGENTS.md` i rotmappen og sammenligner listen under «The 8 Golden Conventions» med malen.

**Utprøvd.** Ja, i en kopi av repoet, steg 3 og 4 og blanklinjene i steg 5: med `auth.ts` og `server.ts` fra skissen (og `gen/schema.ts` fra [CLI-5](#cli-5)) ga `tsc` exit 0, og `listItems` svarte 200 med rollen utelatt, `admin` og den ukjente `superuser`; med blanklinjene passerte `biome check` på en fersk mal; steg 1, 2 og 6 er ikke prøvd.

<a name="cli-12"></a>

### CLI-12: Kjøretiden er en konstant mal i escapede strenger som kopieres inn i hver app

- **Alvorlighet:** middels · **Omfang:** L · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-15`, `emitters-9`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:9-927`, `packages/srv-codegen/src/emit-views.ts:33-288`, `packages/srv-codegen/src/emit-testing.ts:39-279`, `packages/srv-codegen/src/emit-clients.ts:90-177`, `packages/srv-codegen/src/util.ts:3`, `packages/srv-codegen/test/codegen.test.ts:272-277`

**Hva er galt.** Routeren og view- og valideringskoden varierer ikke med spec-en. De er fast TypeScript som skrives ut fra malstrenger, med spec-en innebygd som JSON og tolket ved kjøretid. Resultatet er et kjøretidsbibliotek som vedlikeholdes inne i escapede strenger: malen typesjekkes og lintes ikke der den skrives (`biome.json:14` utelater `**/gen`), og testene i pakken er strengsammenligninger. En sikkerhetsrettelse når en app først etter ny `srv gen` og ny utrulling, og overskriften i de genererte filene har verken versjon eller hash, så man kan ikke se hvilken kjøretid en app har. Den genererte koden er uansett ikke selvstendig; den importerer `compilePolicy`, `evaluatePolicyInMemory` og `executeViewQuery` fra `@srv/sql`, så bibliotek og kopiert kode kan drive fra hverandre uten noen kompatibilitetskontroll.

**Når det slår til.** Strukturelt, i hver generert app. Det merkes når en feil i pipelinen skal rettes i apper som allerede er rullet ut, og hver gang malen redigeres. `docs/LESSONS-LEARNED.md` punkt 1.1 og 1.7 beskriver to feil av akkurat denne typen: samme feil duplisert i `emit-router.ts` og `test-auth.ts`, og en cast-feil som først ble funnet ved å kompilere en app med `ports`. Ingen av dokumentene presenterer malformen som et bevisst valg.

**Bevis.** `md5sum examples/*/gen/router.ts` gir samme sum for seks av sju apper (919 linjer hver). Den sjuende (taskhub, 918 linjer) avviker i to linjer: importen av `ServicePorts` og feltet `ports: ServicePorts;`. Til sammen er 6 432 router-linjer sjekket inn. `emit-router.ts` har 927 linjer, 120 escapede backticks og 139 escapede `${`, og bare tre ekte interpoleringer (linje 9, 21 og 29). Kjøretidsblokken i `gen/views.ts` (fra `ViewExecContext` til slutten av `executeView`, 256 linjer) er byte-identisk i alle sju apper; resten av filen er `SRV_SPEC`-literalen (1 112 linjer totalt for taskhub, 12 283 for nexus-erp). `emit-views.ts` har 56 escapede backticks og 29 escapede `${`. `codegen.test.ts:275-277` kontrollerer rekkefølgen på to kommentarer med `indexOf`. Nyansering: de genererte kopiene kjøres ende til ende av de sju eksemplenes e2e-suiter (omtrent 50 tester) og typesjekkes av hvert eksempels `tsc`, så koden er testet, men bare gjennom kopiene og aldri i codegen-pakken.

**Forslag til endring.**
1. Kort sikt (S): legg generatorens versjon i `GENERATED_HEADER` (`packages/srv-codegen/src/util.ts:3`), lest fra `../package.json` relativt til modulen, og øk versjonen ved hver endring i malene. Regenerer alle eksemplene med `srv gen`. Kontrollen i [CLI-1](#cli-1) sammenligner mot den faste delen av overskriften og tåler dette.
2. Flytt den konstante kjøretiden til en vanlig, typet modul: ny workspace-pakke `packages/srv-runtime` (`@srv/runtime`) som bare avhenger av `@srv/format` og `@srv/sql`, uten eksterne avhengigheter. Start fra en generert fil, for eksempel `examples/nexus-erp/gen/router.ts`, som allerede er gyldig TypeScript, og gjør `SRV_SPEC` til en parameter: `createServer(spec, config)`. Flytt `executeView`, `applyFieldDefaults` og `validateFieldValues` fra `emit-views.ts:33-288`, test-harnessen fra `emit-testing.ts:39-279` og forespørselshjelperen fra `emit-clients.ts:90-177` på samme måte.
3. Reduser emitterne til tynne, typede innpakninger som beholder dagens eksporterte navn og signaturer (`createServer`, `ServerConfig`, `executeView`, `createTestHarness`), slik at `src/` i appene ikke må endres. Regenerer alle eksemplene med `srv gen`.
4. Skriv enhetstester for kjøretiden i den nye pakken, og erstatt strengsammenligningene i `codegen.test.ts:272-277` med atferdstester.

```ts
// gen/router.ts etter endringen (skisse)
import { createServer as createRuntimeServer, type DbAdapter } from "@srv/runtime";
import type { CommandHandlers, ServicePorts } from "./handlers.js";
import type { AuthResult } from "./types.js";
import { SRV_SPEC } from "./views.js";

export interface ServerConfig {
  db: DbAdapter;
  authenticate: (req: Request) => Promise<AuthResult | null>;
  handlers: CommandHandlers;
  ports: ServicePorts;
}

export function createServer(config: ServerConfig): { fetch(req: Request): Promise<Response> } {
  return createRuntimeServer(SRV_SPEC, config);
}
```

**Regresjonstest.** Ny `packages/srv-runtime/test/pipeline.test.ts` som kaller `createServer(spec, config)` direkte med en SQLite-adapter i minnet og en liten kanonisk spec (spec-objektene i `packages/srv-cli/test/cli.test.ts:184-270` kan gjenbrukes). Den forventer blant annet at en uautorisert aktør med utdatert `expected_version` får 403 og ikke 409, som erstatning for `indexOf`-sjekken. I `packages/srv-codegen/test/codegen.test.ts`: forvent at `emitRouter(spec)` er under 40 linjer og inneholder versjonen i overskriften. De sju e2e-suitene skal passere uendret etter regenerering.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="cli-13"></a>CLI-13 | `emitters-19` | `--dialect` valideres ikke (`--dialect mysql` gir exit 0 og en `schema.sql` med SQLite-overskrift uten `PRAGMA foreign_keys`), `generateAll` har `postgres` som standard mens CLI-et har `sqlite`, og `schema.sql` er en kopi av én av de to dialektfilene. | Kast en feil for ukjent dialekt i `generateAll` (`packages/srv-codegen/src/generate.ts:25`) og bruk `sqlite` som standard der også; flaggkontrollen i `bin.ts` dekkes av [CLI-3](#cli-3). Dialekten styrer bare hvilken fil som kopieres til `schema.sql`. Behold filen så lenge `examples/marketplace-hub/src/server.ts:15` og `examples/clinic-care/test/clinic-care.e2e.test.ts:22` leser den; når de bruker `gen/schema.ts` fra [CLI-5](#cli-5), kan både filen og flagget fjernes. At test-harnessen bare kan kjøre SQLite, hører til `sql-5`. | S |
| <a name="cli-14"></a>CLI-14 | `cli-hygiene-17` | Repoet har ingen `.gitattributes`. Med CRLF i arbeidstreet (standard i Git for Windows, simulert på Linux med `core.autocrlf=true`) feiler `pnpm lint` med 174 feil i 175 filer, og regenerering av taskhub får `git status` til å vise 15 filer som endret uten innholdsendring. Bygg og tester passerer. | Legg til `.gitattributes` i rotmappen med linjen `* text=auto eol=lf`. | S |
| <a name="cli-15"></a>CLI-15 | `cli-hygiene-16` | Repoet mangler LICENSE, CHANGELOG og `.nvmrc`. Ingen pakke har `license`, `repository` eller `engines`, og bare `@srv/format` har `files`, så de fire andre ville publisert `src/`, `test/` og en `tsconfig.json` som peker ut av pakken. Det betyr noe først ved publisering eller eksterne bidrag. | Sett `"private": true` i de fem `packages/*/package.json` til scope og utgivelsesprosess er bestemt (se [CLI-11](#cli-11)). Legg deretter til LICENSE, feltene `license`, `repository` og `engines`, `"files": ["dist"]` og et `prepack`-skript som bygger, og nevn `test-auth` i beskrivelsen i `packages/srv-cli/package.json`. | S |
| <a name="cli-16"></a>CLI-16 | `cli-hygiene-21` | `packages/srv-sql/src/adapter.ts:1` importerer `node:sqlite` statisk, så prosesser som laster `@srv/sql` og lever lenge nok (testarbeidere, servere, `srv dev`), skriver `ExperimentalWarning` til stderr. Funnet er ikke verifisert, og for `srv build` og `srv test-auth` stemte det ikke i en kontrollkjøring: fem kjøringer av hver ga 0 byte på stderr med dagens kode, fordi `process.exit()` kommer først. Etter [CLI-2](#cli-2) skriver alle kommandoer advarselen. | Hent modulen inne i `createSqliteAdapter` med `process.getBuiltinModule("node:sqlite")` og behold bare `import type` øverst i filen. Prøvd i en kopi av repoet sammen med [CLI-2](#cli-2): `check`, `gen`, `diff` og `build` gir 0 byte på stderr, `test-auth` gir advarselen fordi den oppretter en adapter, og alle testene passerer. Nevn `NODE_OPTIONS=--disable-warning=ExperimentalWarning` i README for dem som vil ha stille stderr. | S |
| <a name="cli-17"></a>CLI-17 | – | `srv build` overskriver `dist/srv.json` uten å ta vare på forrige versjon (`runBuild`, `packages/srv-cli/src/commands.ts:194-196`), mens steg 3 i `AGENTS.md:12` (`srv diff <old.srv.json> dist/srv.json`) trenger den gamle filen. I utviklereksperimentet måtte den kopieres til side for hånd før hvert bygg. | La `srv diff` godta `--base-git <ref>` i stedet for første posisjonsargument: `diff`-grenen i `packages/srv-cli/src/bin.ts` henter den gamle spec-en med `execFileSync("git", ["show", "<ref>:./<sti>"])`, og `runDiff` tar imot innholdet i stedet for stien. Oppdater `AGENTS.md:12` og steg 3 i `STARTER_AGENTS_MD` til `srv diff --base-git HEAD dist/srv.json --fail-on-security-review`. En kopi til `dist/srv.prev.json` ved hvert bygg er ikke nok, fordi to bygg etter hverandre overskriver sammenligningsgrunnlaget. | S |

## Eksempelappene

Der en policy er deklarert, holder den: i kontrollkjøringene ga 23 av 30 view i nexus-erp ingen rader fra en fremmed tenant (15 av dem hadde data å lekke), lesing pasient mot pasient i clinic-care og på tvers av organisasjoner i ledger-vault ga tomme lister, kommandoer med target og medlemskapssjekk ga 403 for ikke-medlemmer, og låste journalnotater kunne ikke endres, heller ikke av admin. Feilene i dette kapittelet ligger i eksempelappenes spesifikasjoner og handlere, ikke i kompilatoren, og de fleste har samme opphav: radpolicyer gjelder bare view, så en kommando som tar en forelder-id fra input, må selv deklarere forelderen som target og sjekke medlemskap (se `runtime-10`). De to viktigste er [APP-1](#app-1) og [APP-2](#app-2), der kommandoer tar tenant- eller organisasjons-id fra input og bare sjekker global rolle. `srv check` gir 0 advarsler og `srv test-auth` 0 feil for alle sju appene, så sikkerhetsnettene fanger ingen av funnene her i dag. Forslagene i [APP-1](#app-1) til [APP-11](#app-11) er helt eller delvis prøvd i en kopi av repoet; hva som ble kjørt, står i linjen «Utprøvd» under hvert av dem.

<a name="app-1"></a>

### APP-1: nexus-erp: 9 tenant-eide entiteter og 17 av 20 kommandoer sjekker bare global rolle

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra kritisk til høy
- **Funn:** `examples-1`, `blackbox-2`; se også `examples-14`, `runtime-10`
- **Sted:** `examples/nexus-erp/spec/service.spec.ts:167`, `:239-244`, `:306`, `:323-328`, `:690`, `:704`, `:733`, `:746`, `:902`, `:913` (radpolicyer), `:1110-1114` (`myPayslips`), `:1413-1725` (kommandoene), `examples/nexus-erp/src/handlers/recordPayment.ts:14-23`

**Hva er galt.** nexus-erp er bygd som et ERP for flere tenants, og de fleste entitetene avgrenser lesing med hjelperen `inTenant()` (medlemskap i radens tenant). Ni entiteter med `tenant_id` slipper likevel inn globale roller uten å se på tenant: `AuditLog`, `PayrollRun`, `JournalEntry`, `JournalLine`, `VendorBill`, `Payment`, `ComplianceControl` og `ComplianceFinding` har en ren rollepolicy, og `Payslip` har en rollegren ved siden av grenen for den ansatte selv (`EmploymentContract` har samme form, men nås ikke av noe view). 17 av 20 kommandoer tar `tenant_id` fra input, eller laster et target, uten å sjekke medlemskap, og autoriserer bare på global rolle. En bruker med riktig rolle i én tenant kan dermed lese lønn, revisjonslogg og regnskap i en annen tenant og skrive dit: ansette, kjøre lønn, godkjenne permisjoner og innkjøpsordrer, nulle en lagerbeholdning og markere fakturaer som betalt. Alvorligheten er justert fra kritisk til høy fordi feilen ligger i eksempelappens spesifikasjon og DSL-en kan uttrykke sjekken; `addTenantMember` og `createDepartment` gjør det allerede.

**Når det slår til.** Angriperen må ha en global rolle som kommandoen eller entiteten slipper inn (`hr_manager`, `finance_controller`, `sales_rep` eller `warehouse_ops`; for `submitLeaveRequest`, `submitExpenseReport` og `openSupportTicket` holder det å være innlogget), og må kjenne offerets `tenant_id` eller rad-id-er, som er UUIDv7 og ikke lar seg gjette. Unntaket er `myPayslips`, som ikke tar noen parameter og gir lønnsslipper fra alle tenants til enhver `hr_manager` eller `finance_controller`. De 23 viewene som ikke ga fremmede rader i kontrollen, og kommandoene `createTenant`, `addTenantMember` og `createDepartment`, er ikke berørt.

**Bevis.** Uavhengig kontroll mot appen slik den er sjekket inn, gjennom den genererte testharnessen: brukere som bare er medlem av tenant X, kjørte 17 av 20 kommandoer mot tenant V med status 200; bare `createTenant`, `addTenantMember` og `createDepartment` ga 403. Etterpå viste databasen at en permisjonssøknad og en innkjøpsordre i V var godkjent av brukere fra X, at en lagerbeholdning i V var satt til 0, at en faktura i V var markert betalt, og at V hadde fått en ny ansatt med `base_salary_cents` 900 000 000, mens ingen av brukerne hadde medlemskap i V. Seks view ga rader fra V (`auditLogs`, `complianceOverview`, `journalEntries`, `myPayslips`, `payrollRuns`, `vendorBills`), blant annet lønnsslipper med `gross_cents` 6 475 000. `recordPayment` med egen `tenant_id` og en faktura fra V ga 200: betalingen ble bokført på X, og fakturaen i V ble markert betalt. `srv check` ga 0 advarsler og `srv test-auth` 477 invarianter uten feil mot det innsjekkede snapshotet, som selv viser lekkasjen: den syntetiske `erp_web:hr_manager` har 0 rader i `employeeDirectory`, men 1 i `payrollRuns`, 3 i `auditLogs` og 3 i `myPayslips`. Den eneste testen av isolasjon mellom tenants for en innlogget bruker (`examples/nexus-erp/test/nexus-erp.e2e.test.ts:485-489`) prøver rollen `employee` mot `productCatalog`.

Minimal reproduksjon: lagre som `examples/nexus-erp/repro.mjs`, kjør `pnpm -r build` og deretter `node --no-warnings examples/nexus-erp/repro.mjs` (slett filen etterpå). Den skriver `200 200 1 0`: kunden ble opprettet, revisjonsloggen ble lest, og brukeren har ingen medlemskap.

```js
const { createTestHarness } = await import("./dist/gen/testing.js");
const { nexusHandlers } = await import("./dist/src/handlers/index.js");
const { createDefaultPorts } = await import("./dist/src/ports.js");
const h = await createTestHarness({ handlers: nexusHandlers, ports: createDefaultPorts() });
const adm = await h.seedUser({ email: "adm@x.test", name: "adm", role: "sys_admin" });
const out = await h.seedUser({ email: "out@x.test", name: "out", role: "finance_controller" });
const web = (u) => h.asActor({ id: u.id, role: u.role, clientId: "erp_web" });
const t = (await web(adm).command("createTenant", { slug: "victim", name: "Victim" }, { idempotencyKey: "t1" })).body.data;
const w = await web(out).command("createCustomer", { tenant_id: t.tenant_id, code: "EVIL", name: "Planted" });
const v = await web(out).view("auditLogs", { params: { tenant_id: t.tenant_id } });
const mine = await web(out).view("myTenants", {});
console.log(w.status, v.status, v.body.items.length, mine.body.items.length); // 200 200 1 0
await h.close();
```

**Forslag til endring.** Alt gjøres i `examples/nexus-erp/spec/service.spec.ts` og én handler; ingenting i `gen/` redigeres for hånd.
1. Legg to hjelpere ved siden av `tenantReadOrAdmin` (linje 22) og ett felles target rett før `const commands = [` (linje 1353), se skissen. `sys_admin` forblir global med hensikt.
2. Radpolicyer: bytt `allow.role(...)` med `tenantRoleRead([...])` med de samme rollene uten `sys_admin` på `AuditLog` (167), `PayrollRun` (306), `JournalEntry` (690), `JournalLine` (704), `VendorBill` (733), `Payment` (746), `ComplianceControl` (902) og `ComplianceFinding` (913). På `Payslip` (325) og `EmploymentContract` (241) byttes bare rollegrenen inne i `allow.any(...)`; grenen for den ansatte selv beholdes.
3. De 12 kommandoene uten target (`hireEmployee`, `submitLeaveRequest`, `runPayroll`, `createCustomer`, `createSalesOrder`, `createProduct`, `adjustInventory`, `createPurchaseOrder`, `postJournalEntry`, `issueCustomerInvoice`, `submitExpenseReport`, `openSupportTicket`): legg til `target: tenantTarget`, pakk dagens `access` inn som `allow.all(<dagens uttrykk>, memberOfTargetTenant())`, og legg `TenantNotFound: 404` i `errors`. Target er nødvendig fordi `exists` i en kommando uten target avvises av validatoren med `EXISTS_NO_BASE_ENTITY`; i kommandokontekst er stien i `exists` relativ til target-raden. Med `on_not_found: "forbid"` gir en ukjent `tenant_id` 403, også for `sys_admin`.
4. De 5 kommandoene som allerede har et target med `tenant_id` (`confirmSalesOrder`, `recordPayment`, `resolveSupportTicket`, `approveLeaveRequest`, `approvePurchaseOrder`): pakk dagens `access` (eller `permit` der kommandoen har en `forbid`-blokk) inn som `allow.all(<dagens uttrykk>, tenantReadOrAdmin())`.
5. `examples/nexus-erp/src/handlers/recordPayment.ts`, rett etter `const invoice = ctx.target.invoice;` (linje 5): `if (invoice.tenant_id !== input.tenant_id) throw new SrvDomainError("InvoiceNotFound", 404, "Invoice not found.");`. Sjekken trengs for `sys_admin` og for brukere som er medlem av begge tenants. De andre handlerne sammenligner allerede barnets `tenant_id` med `input.tenant_id`.
6. `myPayslips` (linje 1110): legg til `row_scope: allow.where(e.exists("employee", "me", () => e.eq(e.col("me", "user_id"), "actor.id")))`, slik at viewet gjør det navnet sier.
7. Kjør `srv build`, `srv check`, `srv gen`, `srv diff <gammel> dist/srv.json --fail-on-security-review` og `srv test-auth`. I utprøvingen meldte `srv diff` 55 endringer og avsluttet med kode 1: hver av de 10 radpolicyene og 17 kommandoene er merket både `POLICY_TIGHTENED` og `POLICY_WIDENED` (se `format-10`), og det nye `row_scope` på `myPayslips` er merket bare `POLICY_WIDENED`, selv om det snevrer inn. Endringen krever altså menneskelig godkjenning selv om den bare strammer inn. `srv test-auth` ga 503 invarianter uten feil og 102 endrede celler, ingen lagt til eller fjernet: 22 view-celler går til 0 rader (`auditLogs`, `complianceOverview`, `journalEntries`, `myPayslips`, `payrollRuns`, `vendorBills`), 54 kommandoceller går til `DENIED:Forbidden` for rolleaktører uten medlemskap, 20 celler for `sys_admin` går fra `ALLOWED` til `ALLOWED:any_target`, og 6 celler for `employee` til `ALLOWED:own_target` (den syntetiske standardbrukeren er medlem av én tenant). `AGENTS.md` krever at et menneske ser gjennom denne matrise-diffen før `--update-snapshot`. Kjør `pnpm format` etter oppdateringen; snapshotet slik `srv test-auth` skriver det, feiler i `pnpm lint` (se `guardrails-12`).
8. Rammeverkssjekker som ville fanget dette: advarselen for entiteter foreslått under `examples-14` treffer åtte av de ni entitetene (ikke `Payslip`, som har en `exists`-gren), og advarselen for target foreslått under `runtime-10` treffer kommandoene med target og ren rollepolicy. For kommandoene uten target finnes ingen sjekk; en mulig advarsel er beskrevet som valgfritt punkt under `runtime-10`: kommandoen har ikke et target som `access` avhenger av (`target.*`, `loaded.*` eller `exists`), og et `uuid`-felt i `input` har samme navn som en fremmednøkkel på en entitet i `writes`, der foreldreentiteten (ikke `User`) har en radpolicy med `row.*` eller `exists`. Kjørt som skript mot de sju innsjekkede `dist/srv.json` traff regelen 35 kommandoer, deriblant 13 i nexus-erp (de 12 uten target og `recordPayment`), 4 i ledger-vault, `scheduleAppointment` i clinic-care og `createTask` i taskhub. Med endringene i APP-1 til [APP-4](#app-4) lagt inn gjensto 17, som er kommandoer der foreldreraden med hensikt bare er rollestyrt eller må vurderes én for én. Regelen egner seg derfor bare som advarsel, og en advarsel endrer ikke formatet.

```ts
// ved siden av tenantReadOrAdmin (linje 22)
const tenantRoleRead = (roles: string[], alias = "tm") =>
  allow.any(allow.role("sys_admin"), allow.all(allow.role(...roles), allow.where(inTenant(alias))));

const memberOfTargetTenant = (alias = "tm") =>
  allow.any(
    allow.role("sys_admin"),
    allow.where(e.exists("memberships", alias, () => e.eq(e.col(alias, "user_id"), "actor.id"))),
  );

// rett før `const commands = [` (linje 1353)
const tenantTarget = {
  name: "tenant",
  entity: Tenant,
  by: "tenant_id",
  on_not_found: "forbid",
  not_found_error: "TenantNotFound",
} as const;

// eksempel på steg 2 og 3
//   PayrollRun:  visibility: { row: tenantRoleRead(["hr_manager", "finance_controller"]) }
command("runPayroll", {
  access: allow.all(allow.role("hr_manager", "finance_controller", "sys_admin"), memberOfTargetTenant()),
  target: tenantTarget,
  errors: { TenantNotFound: 404, SubsidiaryNotFound: 404, AlreadyRun: 409 },
  // resten uendret
}),
```

**Regresjonstest.** `examples/nexus-erp/test/nexus-erp.e2e.test.ts`: opprett en `hr_manager` og en `finance_controller` som bare er medlem av `t-2`. Krev 0 rader fra `auditLogs`, `payrollRuns`, `journalEntries`, `vendorBills` og `complianceOverview` med `tenant_id: "t-1"` og fra `myPayslips`, og 403 fra `createCustomer`, `runPayroll`, `adjustInventory` og `recordPayment` mot `t-1`. Krev samtidig 200 for de samme kallene fra medlemmer av `t-1` med samme rolle; matrisen i `srv test-auth` viser etter endringen bare `DENIED` for disse rollene og kan ikke bekrefte at medlemmer slipper inn.

**Utprøvd.** Ja, i en kopi av repoet: steg 1 til 6 lagt inn i spesifikasjonen og `recordPayment.ts`, deretter `srv build`, `srv check` (0 advarsler), `srv gen` og `pnpm -r build` med uendrede handlere ellers; i scenarioet fra beviset ga alle 20 kommandoene mot den fremmede tenanten 403 og de seks viewene tomme lister, medlemmer av tenanten fikk fortsatt 200 på alle 17 kommandoene, `sys_admin` med `tenant_id` fra feil tenant fikk 404 fra `recordPayment`, og reproduksjonen over skriver `403 200 0 0`; 87 av 88 tester grønne, der den ene som feiler er sammenligningen mot snapshotet, og 88 av 88 etter at snapshotet var oppdatert i kopien.

<a name="app-2"></a>

### APP-2: ledger-vault: tre opprettelseskommandoer sjekker ikke medlemskap i organisasjonen

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `examples-4`; se også `blackbox-2`, `examples-14`
- **Sted:** `examples/ledger-vault/spec/service.spec.ts:879-884`, `:919-924`, `:954-959`

**Hva er galt.** `createTreasuryAccount`, `registerCounterparty` og `initiateTransfer` tar `organization_id` fra input og autoriserer bare på rolle. En `treasurer` i én organisasjon kan opprette en konto med saldo i en annen organisasjon og reservere hele saldoen på kontoene der, slik at organisasjonens egne overføringer avvises. En `analyst` kan registrere motparter i fremmede organisasjoner. Lesing er riktig isolert, og kommandoene med target (`approveTransfer`, `rejectTransfer`, `freezeAccount`, `settleTransfer`) sjekker medlemskap.

**Når det slår til.** Kalleren må ha rollen `treasurer` (eller `analyst` for `registerCounterparty`) og kjenne offerets `organization_id`, og for `initiateTransfer` også kontokodene. Kodene kan bekreftes, fordi duplikatsjekken i `createTreasuryAccount` er global ([APP-18](#app-18)). Kommandoene som godkjenner og gjør opp en overføring, ga 403 for ikke-medlemmer i kontrollen; skaden som er vist, er falske kontoer og motparter og blokkerte midler.

**Bevis.** Uavhengig kontroll mot appen slik den er sjekket inn: en `treasurer` som bare er medlem av organisasjon B, opprettet en konto i organisasjon A med åpningssaldo 5 000 000 (200) og startet en overføring i A på hele saldoen til en av As kontoer (200). Kontoen fikk `reserved_cents` 1 000 000, og As egen `treasurer` fikk deretter 409 `InsufficientFunds` på en overføring på 100. En `analyst` fra B registrerte en motpart i A (200). Kommandoene med target ga 403 for ikke-medlemmer, og view og oppslag på naturlige nøkler på tvers av organisasjoner ga tomme lister. Det innsjekkede snapshotet viser mønsteret: `treasury_web:treasurer` har 0 rader i alle view og `DENIED` på kommandoene med target, men `ALLOWED` på de tre opprettelseskommandoene. Testen `enforces multi-tenant ReBAC isolation` (`examples/ledger-vault/test/ledger-vault.e2e.test.ts:423`) dekker bare view og kommandoer med target.

Minimal reproduksjon: lagre som `examples/ledger-vault/repro.mjs`, kjør `pnpm -r build` og deretter `node --no-warnings examples/ledger-vault/repro.mjs` (slett filen etterpå). Den skriver `200 5000000`.

```js
const { createTestHarness } = await import("./dist/gen/testing.js");
const { handlers } = await import("./dist/src/handlers/index.js");
const { createDefaultPorts } = await import("./dist/src/ports.js");
const h = await createTestHarness({ handlers, ports: createDefaultPorts() });
const adm = await h.seedUser({ email: "adm@x.test", name: "adm", role: "admin" });
const trB = await h.seedUser({ email: "trb@x.test", name: "trB", role: "treasurer" });
const web = (u) => h.asActor({ id: u.id, role: u.role, clientId: "treasury_web" });
const org = (await web(adm).command("createOrganization", { name: "Org A", slug: "a-org", base_currency: "USD",
  tax_id: "EIN-AA-1111111", legal_entity_name: "A LLC", legal_entity_code: "A-US", jurisdiction: "US-DE" },
  { idempotencyKey: "org-a" })).body.data;
const r = await web(trB).command("createTreasuryAccount", { organization_id: org.organization_id,
  legal_entity_id: org.legal_entity_id, code: "A-PLANTED", name: "planted", currency: "USD",
  account_type: "operating", initial_balance_cents: 5_000_000 }, { idempotencyKey: "x1" });
console.log(r.status, r.body.data?.balance_cents ?? r.body.code); // 200 5000000, uten medlemskap i Org A
await h.close();
```

**Forslag til endring.**
1. Legg inn diffen under. Organisasjonen blir target for de tre kommandoene, og rollegrenen krever medlemskap gjennom `orgMemberOfSelf` (linje 25), som kommandoene med target allerede bruker. `admin` forblir global, og `forbid: writeDenyRoles` beholdes. Med `on_not_found: "forbid"` gir en ukjent `organization_id` 403.
2. Kjør `srv build`, `srv check`, `srv gen`, `srv diff --fail-on-security-review` og `srv test-auth`. I utprøvingen meldte `srv diff` 6 endringer (`POLICY_TIGHTENED` og `POLICY_WIDENED` for hver av de tre kommandoene) og avsluttet med kode 1; den melder ikke at kommandoene har fått et target og en ny feilkode. `srv test-auth` ga 121 invarianter uten feil og 9 endrede celler: 5 celler for `treasurer` og `analyst` går fra `ALLOWED` til `DENIED:Forbidden`, og 4 celler for `admin` til `ALLOWED:any_target`. `AGENTS.md` krever at et menneske ser gjennom matrise-diffen før snapshotet oppdateres. Kjør `pnpm format` etterpå (se `guardrails-12`).
3. Oppdater det hardkodede antallet invarianter i `examples/ledger-vault/test/ledger-vault.e2e.test.ts:1035` fra 117 til 121; testen feiler ellers også etter at snapshotet er oppdatert.
4. Rammeverkssjekk: advarselen for kommandoer uten target som er omtalt i [APP-1](#app-1) steg 8, traff alle tre kommandoene. De syntetiske rolleaktørene i `srv test-auth` er aldri medlem av en organisasjon, så matrisen viser etter endringen `DENIED` for alle andre enn `admin`; en aktør med medlemskap, og en med medlemskap i en annen organisasjon (se `examples-14`), ville gjort både feilen og rettingen synlig.

```diff
--- a/examples/ledger-vault/spec/service.spec.ts
+++ b/examples/ledger-vault/spec/service.spec.ts
@@ -28,2 +28,10 @@ const writeDenyRoles = [forbid.role("auditor"), forbid.actorKind("agent")];
 
+const orgTarget = {
+  name: "organization",
+  entity: "Organization",
+  by: "organization_id",
+  on_not_found: "forbid",
+  not_found_error: "OrgNotFound",
+} as const;
+
 const OrgStatus = enumType("OrgStatus", ["active", "suspended"]);
@@ -880,4 +888,8 @@     command("createTreasuryAccount", {
       clients: ["treasury_web"],
+      target: orgTarget,
       access: {
-        permit: [allow.role("treasurer", "admin")],
+        permit: [
+          allow.all(allow.role("treasurer"), allow.where(orgMemberOfSelf)),
+          allow.role("admin"),
+        ],
         forbid: writeDenyRoles,
@@ -920,4 +932,8 @@     command("registerCounterparty", {
       clients: ["treasury_web"],
+      target: orgTarget,
       access: {
-        permit: [allow.role("analyst", "treasurer", "admin")],
+        permit: [
+          allow.all(allow.role("analyst", "treasurer"), allow.where(orgMemberOfSelf)),
+          allow.role("admin"),
+        ],
         forbid: writeDenyRoles,
@@ -955,4 +971,8 @@     command("initiateTransfer", {
       clients: ["treasury_web", "exec_mobile"],
+      target: orgTarget,
       access: {
-        permit: [allow.role("treasurer", "admin")],
+        permit: [
+          allow.all(allow.role("treasurer"), allow.where(orgMemberOfSelf)),
+          allow.role("admin"),
+        ],
         forbid: writeDenyRoles,
@@ -966,2 +986,3 @@     command("initiateTransfer", {
       errors: {
+        OrgNotFound: 404,
         AccountNotFound: 404,
--- a/examples/ledger-vault/test/ledger-vault.e2e.test.ts
+++ b/examples/ledger-vault/test/ledger-vault.e2e.test.ts
@@ -1034,3 +1034,3 @@
     expect(run.report.snapshotStatus).toBe("matched");
-    expect(run.report.invariants.length).toBe(117);
+    expect(run.report.invariants.length).toBe(121);
     expect(run.report.invariants.every((inv) => inv.ok)).toBe(true);
```

**Regresjonstest.** `examples/ledger-vault/test/ledger-vault.e2e.test.ts`, i testen `enforces multi-tenant ReBAC isolation` (linje 423): la en `treasurer` og en `analyst` fra organisasjon B kalle de tre kommandoene med As `organization_id` og krev 403, krev at `reserved_cents` på As konto er uendret, og krev 200 for de samme kallene fra As egne medlemmer.

**Utprøvd.** Ja, i en kopi av repoet: diffen over lagt inn, deretter `srv build`, `srv check` (0 advarsler), `srv gen` og `pnpm -r build` med uendrede handlere; de tre kallene fra ikke-medlemmer ga 403, `reserved_cents` på offerets konto ble stående på 0, organisasjonens egne medlemmer og `admin` fikk 200, og reproduksjonen over skriver `403 Forbidden`; 87 av 88 tester grønne før snapshotet var oppdatert, og 88 av 88 etter oppdatering i kopien og endringen fra 117 til 121.

<a name="app-3"></a>

### APP-3: taskhub: `Project.is_private` beskytter verken lesing eller oppretting av oppgaver

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `blackbox-6`, `examples-11`; se også `runtime-10`, `examples-14`
- **Sted:** `examples/taskhub/spec/service.spec.ts:24-26` (`Project`), `:45-50` (`Task`), `:126-148` (`createTask`)

**Hva er galt.** `Project` har en radpolicy (åpent prosjekt, eier eller admin), men ingenting bruker den: ingen view leser `Project`, radpolicyen på `Task` er `allow.authenticated()`, og `createTask` har bare en rollepolicy. Enhver innlogget aktør, også `viewer` og MCP-agenten, kan lese oppgavene i et privat prosjekt gjennom `projectTasks`, og ethvert medlem kan opprette oppgaver i det. README kaller taskhub «Reference app» (`README.md:36`), så mønsteret blir kopiert.

**Når det slår til.** Feilen er latent i appen slik den leveres: ingen kommando oppretter prosjekter, og både seed-data og tester setter `is_private = false`. Den slår til når noen legger til private prosjekter, eller kopierer mønsteret til en egen app. Kalleren må kjenne prosjektets id.

**Bevis.** Uavhengig kontroll mot appen slik den er sjekket inn, med et privat prosjekt satt inn direkte i databasen og eid av en annen bruker: `projectTasks` for prosjektet ga 200 med eierens oppgave for et annet medlem, for MCP-agenten og for en `viewer`. `createTask` mot prosjektet ga 200, og mot en prosjekt-id som ikke finnes, 404 `ProjectNotFound`. `srv check` ga ingen advarsler, og `srv test-auth` 28 invarianter uten feil mot snapshotet.

**Forslag til endring.**
1. Legg inn diffen under i `examples/taskhub/spec/service.spec.ts`. `Task` har relasjonen `project` fra `project_id`, så `exists("project", ...)` gir samme regel som `Project.visibility.row`, og `createTask` nekter for private prosjekter som kalleren verken eier eller er admin for.
2. Regelen for `createTask` er skrevet som `forbid` med hensikt. Formuleringen med `allow.owner()` i `permit` gir samme tilgang, men får `srv test-auth` til å feile med 3 `bola-cross-owner` av 31 invarianter (se `runtime-10`): heuristikken regner enhver `permit` med en eiersammenligning som eierstyrt, mens det syntetiske prosjektet er åpent og derfor riktig slipper bruker B inn.
3. Valgfritt: sett `on_not_found: "forbid"` på target i `createTask`, slik at et privat prosjekt og en ukjent id begge gir 403 (teksten i svaret skiller dem fortsatt, se `blackbox-15`).
4. Kjør `srv build`, `srv check`, `srv gen`, `srv diff --fail-on-security-review` og `srv test-auth`. `srv diff` meldte 3 endringer i utprøvingen og avsluttet med kode 1: `POLICY_TIGHTENED` og `POLICY_WIDENED` for `entity.Task.visibility.row`, og bare `POLICY_TIGHTENED` for `command.createTask.access`. Endringen krever derfor menneskelig godkjenning. Snapshotet var uendret.
5. Rammeverkssjekker som ville fanget det: advarselen for entiteter under `examples-14` treffer `Task`, og advarselen for target under `runtime-10` treffer `createTask`.

```diff
--- a/examples/taskhub/spec/service.spec.ts
+++ b/examples/taskhub/spec/service.spec.ts
@@ -28,2 +28,12 @@ const Project = entity("Project", {
 
+// Same rule as Project.visibility.row, seen from a Task row.
+const projectReadable = allow.any(
+  allow.role("admin"),
+  allow.where(
+    e.exists("project", "p", () =>
+      e.or(e.eq(e.col("p", "is_private"), false), e.eq(e.col("p", "created_by_id"), "actor.id")),
+    ),
+  ),
+);
+
 const Task = entity("Task", {
@@ -47,3 +57,3 @@ const Task = entity("Task", {
     row: {
-      permit: allow.authenticated(),
+      permit: allow.all(allow.authenticated(), projectReadable),
       forbid: forbid.all(allow.role("viewer"), forbid.where(e.eq("row.status", "archived"))),
@@ -126,3 +136,11 @@ const TaskArchived = event("TaskArchived", {
 const createTask = command("createTask", {
-  access: allow.role("member", "admin"),
+  access: {
+    permit: allow.role("member", "admin"),
+    // Private project: only the owner or an admin may add tasks.
+    forbid: forbid.all(
+      forbid.where(e.eq("target.is_private", true)),
+      forbid.where(e.neq("target.created_by_id", "actor.id")),
+      forbid.where(e.neq("actor.role", "admin")),
+    ),
+  },
   clients: ["web", "mobile", "admin", "mcp_agent"],
```

**Regresjonstest.** `examples/taskhub/test/taskhub.e2e.test.ts`: sett inn et privat prosjekt eid av bruker A (testen setter allerede inn prosjekter direkte), opprett en oppgave som A, og krev at `projectTasks` gir oppgaven til A og admin og tom liste til medlem B, `viewer` og MCP-agenten. Krev 403 fra `createTask` som B og 200 som A.

**Utprøvd.** Ja, i en kopi av repoet: diffen over lagt inn, deretter `srv build`, `srv check` (0 advarsler) og `srv gen`; et annet medlem, MCP-agenten og en `viewer` fikk tom liste fra `projectTasks` for det private prosjektet og 403 fra `createTask`, mens eieren og admin fortsatt så oppgaven og `createTask` mot et åpent prosjekt ga 200; `srv test-auth` 28 invarianter uten feil og uendret snapshot, 88 av 88 tester grønne. Varianten med `allow.owner()` i steg 2 ga de 3 feilene som er nevnt der.

<a name="app-4"></a>

### APP-4: clinic-care: pasienter kan bestille time i andres journal, og leger kan dobbeltbookes

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `blackbox-5`, `examples-8`
- **Sted:** `examples/clinic-care/spec/service.spec.ts:791-822`, `examples/clinic-care/src/handlers/scheduleAppointment.ts:13-47`

**Hva er galt.** `scheduleAppointment` slipper inn rollen `patient` uten å sjekke at `patient_id` i input tilhører kalleren, så en pasient kan opprette timer i en annen pasients journal. Handleren godtar enhver bruker som `doctor_id`, også pasienten selv, og sjekker overlapp bare for rommet. Uten `room_id` kan samme lege derfor få to timer i samme tidsrom. Den ene av de to rapportene satte alvorligheten til høy; den er justert til middels fordi kalleren må kjenne en annen pasients id (UUIDv7), og fordi 404-svaret bare bekrefter en id man allerede har.

**Når det slår til.** Kalleren er en innlogget pasient som kjenner en annen pasients `patient_id`. Dobbeltbooking skjer for alle roller når `room_id` utelates eller er forskjellig. Lesesiden er riktig isolert, og `updatePatientInsurance` mot en annen pasient gir 403. At triage-agenten kan bestille for alle pasienter, er tilsiktet.

**Bevis.** Uavhengig kontroll mot appen slik den er sjekket inn: en pasient bestilte time i en annen pasients journal med seg selv som `doctor_id` (200), og en ukjent `patient_id` ga 404 `PatientNotFound`. To bestillinger for samme lege i samme tidsrom uten rom ga 200 og 200.

**Forslag til endring.**
1. `examples/clinic-care/spec/service.spec.ts`, `scheduleAppointment` (linje 791): gjør pasienten til target og bind rollen `patient` til egen journal (se skissen). Legg `DoctorConflict: 409` i `errors`. Med `on_not_found: "forbid"` gir en ukjent pasient-id 403 i stedet for 404.
2. `examples/clinic-care/src/handlers/scheduleAppointment.ts`: bruk `ctx.target.patient` i stedet for oppslaget i linje 13-16; bytt betingelsen i linje 19 til `doctor?.role !== "doctor"`, slik at en bruker som ikke er lege, gir `DoctorNotFound`; hent `ctx.tx.Appointment.findMany({ doctor_id: doctor.id, status: "scheduled" })` og kast `DoctorConflict` (409) ved overlapp, uavhengig av rom. Overlappstesten i linje 33-39 trekkes ut til en lokal funksjon og brukes for både lege og rom.
3. Kjør `srv build`, `srv check`, `srv gen`, `srv diff --fail-on-security-review` og `srv test-auth`. I utprøvingen ga `srv test-auth` 142 invarianter uten feil og 9 endrede celler for `scheduleAppointment`: `admin`, `doctor`, `nurse` og triage-agenten går fra `ALLOWED` til `ALLOWED:any_target`, og `patient` til `ALLOWED:own_target`. `AGENTS.md` krever at et menneske ser gjennom matrise-diffen før snapshotet oppdateres. E2e-testen i clinic-care sammenligner ikke snapshotet, så avviket vises bare i `srv test-auth` (se `guardrails-10`).
4. Rammeverkssjekk: advarselen for kommandoer uten target i [APP-1](#app-1) steg 8 traff `scheduleAppointment`. Dobbeltbookingen er domenelogikk som ingen sjekk i rammeverket fanger.

```ts
command("scheduleAppointment", {
  clients: ["clinic_web", "patient_mobile", "triage_agent"],
  idempotency: "optional",
  target: {
    name: "patient",
    entity: "Patient",
    by: "patient_id",
    not_found_error: "PatientNotFound",
    on_not_found: "forbid",
  },
  access: {
    permit: [
      allow.role("admin", "doctor", "nurse"),
      allow.actorKind("agent"),
      allow.all(allow.role("patient"), allow.where(e.eq(e.var("target.user_id"), e.var("actor.id")))),
    ],
    forbid: [forbid.role("billing")],
  },
  // input og output uendret; errors får DoctorConflict: 409
}),
```

**Regresjonstest.** `examples/clinic-care/test/clinic-care.e2e.test.ts`: pasient B bestiller i pasient As journal og får 403; pasient A bestiller i egen journal og får 200; en sykepleier bestiller to overlappende timer for samme lege uten `room_id` og får 200 og 409 `DoctorConflict`; en bestilling med en pasient som `doctor_id` gir 404 `DoctorNotFound`.

**Utprøvd.** Ja, i en kopi av repoet: steg 1 og 2 lagt inn, deretter `srv build`, `srv check` (0 advarsler) og `srv gen`; pasientens bestilling i en annens journal ga 403, ukjent pasient-id 403, bestilling i egen journal 200, triage-agentens bestilling 200, en pasient som `doctor_id` 404 `DoctorNotFound`, og den andre bestillingen for samme lege i samme tidsrom 409 `DoctorConflict`; 88 av 88 tester grønne.

<a name="app-5"></a>

### APP-5: UUIDv7-prefiks brukt som unik referanse: én ordre eller overføring per 65,5 sekunder

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet; alvorlighet justert fra høy til middels
- **Funn:** `blackbox-10`, `examples-5`
- **Sted:** `examples/marketplace-hub/src/handlers/placeOrder.ts:37`, `examples/marketplace-hub/spec/service.spec.ts:159`, `examples/ledger-vault/src/ports.ts:10`, `examples/ledger-vault/spec/service.spec.ts:300`, `packages/srv-sql/src/adapter.ts:24-38`

**Hva er galt.** `placeOrder` lager ordrenummeret som `ORD-` pluss de åtte første heksadesimale tegnene i en UUIDv7, og standardporten for `ComplianceCheckPort` i ledger-vault lager `screening_ref` på samme måte. De åtte tegnene er de øverste 32 bitene av et tidsstempel i millisekunder og er like i 2^16 ms, altså 65,536 sekunder. Begge kolonnene er `unique`, så hele systemet godtar én ordre, eller én overføring med standardporten, per vindu; resten får 409 `UniqueConflict`. Den ene rapporten satte alvorligheten til høy; den er justert til middels fordi dette er en énlinjefeil i en demohandler og en demoport, ikke i rammeverket.

**Når det slår til.** Ved den andre ordren i marketplace-hub innenfor samme vindu, uansett kjøper og butikk, og ved den andre overføringen i ledger-vault når `createDefaultPorts()` brukes. Testene oppdager det ikke fordi de legger inn én reell ordre (`examples/marketplace-hub/test/marketplace-hub.e2e.test.ts:643-690`).

**Bevis.** Uavhengig kontroll mot appene slik de er sjekket inn: første kjøper fikk 200 med `ORD-01A2BD63`; en annen kjøper i en annen butikk fikk 409 `UniqueConflict` rett etterpå, og 200 med `ORD-01A2BD64` da klokken var stilt 66 sekunder frem. I ledger-vault med standardportene ga overføring nummer to og tre (den siste i en annen organisasjon) 409, og bare én ble lagret. Over ekte HTTP med standardportene ga 100 samtidige `initiateTransfer` 1 × 200 og 74 × 409 `UniqueConflict`; de 25 øvrige var forespørsler som med hensikt skulle avvises. Lasttestene i kapittelet om samtidighet måtte bytte ut porten med en som gir unike referanser, for i det hele tatt å kunne kjøre.

**Forslag til endring.**
1. `examples/marketplace-hub/src/handlers/placeOrder.ts:37` og `examples/ledger-vault/src/ports.ts:10`: bytt `.slice(0, 8)` med `.slice(-12)`. De tolv siste tegnene er den siste gruppen i UUID-en og består av 48 tilfeldige biter.
2. Utvid JSDoc-kommentaren over `generateUuidV7` (`packages/srv-sql/src/adapter.ts:20-23`) med at de 12 første heksadesimale tegnene er et tidsstempel og ikke må brukes som unik nøkkel alene.
3. Ingen sjekk i rammeverket fanger dette; en test som legger inn to ordrer etter hverandre, gjør det.

**Regresjonstest.** `examples/marketplace-hub/test/marketplace-hub.e2e.test.ts`: to `placeOrder` fra ulike kjøpere uten ventetid skal begge gi 200 med ulike `order_number`. `examples/ledger-vault/test/ledger-vault.e2e.test.ts`: to `initiateTransfer` etter hverandre med `createDefaultPorts()` skal begge gi 200.

**Utprøvd.** Ja, i en kopi av repoet: `.slice(0, 8)` byttet med `.slice(-12)` i de to filene; to ordrer rett etter hverandre fra ulike kjøpere i ulike butikker ga 200 og 200 med ulike ordrenumre, og tre overføringer etter hverandre i ledger-vault (to i én organisasjon, én i en annen) ga alle 200; 88 av 88 tester grønne.

<a name="app-6"></a>

### APP-6: campus-lms: enhver instruktør leser innleveringer og upubliserte karakterer i alle kurs

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `examples-9`
- **Sted:** `examples/campus-lms/spec/service.spec.ts:330-376`, `examples/campus-lms/src/handlers/grading.ts:110-125`

**Hva er galt.** Radpolicyen på `Submission` slipper inn rollen `instructor` globalt, og feltpolicyene for `score`, `feedback`, `graded_at` og `graded_by_id` slipper inn `instructor` og `ta` globalt. En instruktør som bare underviser i ett kurs, leser dermed alle innleveringer med upubliserte karakterer i alle kurs. Forbudet mot å se upubliserte karakterer gjelder bare rollen `student`, så en bruker med global rolle `ta` som selv er student i et kurs, ser sin egen upubliserte karakter. Skrivesiden er strengere: `gradeSubmission` krever at kalleren er kursets instruktør, står i `CourseStaff` eller er admin. Kompilatoren gjør det spesifikasjonen sier; feilen er at lese- og skrivemodellen i appen ikke stemmer overens.

**Når det slår til.** For brukere med global rolle `instructor` (alle kurs) eller `ta` (egne innleveringer). En `ta` som bare er ansatt i et annet kurs, ser ikke fremmede innleveringer, og studenter ser bare eget innhold.

**Bevis.** Uavhengig kontroll mot appen slik den er sjekket inn: en instruktør som bare underviser i et annet kurs, fikk begge innleveringene til en oppgave i `assignmentSubmissions` med `score` 41 og tilbakemelding, selv om karakterene var upubliserte, og fikk de samme radene nestet i `courseDeepOutline`. Samme instruktør fikk 403 `NotCourseStaff` fra `gradeSubmission`. En bruker med rollen `ta` som er student i kurset, så sin egen upubliserte `score` 55 med tilbakemelding.

**Forslag til endring.**
1. `examples/campus-lms/spec/service.spec.ts`: definer kursansatt og en felles feltpolicy før `defineService` (linje 28, se skissen), bruk `submissionCourseStaff` i radpolicyen på `Submission` (linje 331-337) i stedet for den globale `instructor`-rollen, og sett de fire feltpolicyene (linje 339-374) til `gradeFieldPolicy`. `forbid` bytter `forbid.role("student")` med `forbid.owner("student_id")`, slik at ingen ser sin egen upubliserte karakter uansett global rolle.
2. Kjør `srv build`, `srv check`, `srv gen`, `srv diff --fail-on-security-review` og `srv test-auth`. I utprøvingen meldte `srv diff` 10 endringer (radpolicyen og de fire feltpolicyene, hver merket både `POLICY_TIGHTENED` og `POLICY_WIDENED`) og avsluttet med kode 1. `srv test-auth` ga 152 invarianter (164 før endringen) uten feil og 3 endrede celler: `assignmentSubmissions` for den syntetiske instruktøren går fra 3 rader til 0 i de tre klientene. `AGENTS.md` krever at et menneske ser gjennom matrise-diffen før snapshotet oppdateres.
3. Rammeverkssjekk: ingen advarsel fanger dette i dag, fordi policyen allerede inneholder en eier- og en `exists`-gren. De ekstra syntetiske radene i `srv test-auth` som er foreslått under `examples-14`, ville vist i matrisen at en instruktør ser innleveringer i et kurs der vedkommende ikke er ansatt.

```ts
// kursansatt for innleveringen: kursets instruktør eller en rad i CourseStaff
const submissionCourseStaff = allow.any(
  allow.where(e.exists("assignment.module.course", "c", (c) => e.eq(c.instructor_id!, "actor.id"))),
  allow.where(e.exists("assignment.module.course.staff", "s", (s) => e.eq(s.user_id!, "actor.id"))),
);
const gradeFieldPolicy = {
  permit: [
    allow.role("registrar", "admin"),
    allow.all(allow.role("instructor", "ta"), submissionCourseStaff),
    allow.all(allow.owner("student_id"), allow.where(e.eq("row.grade_published", true))),
  ],
  forbid: [forbid.all(forbid.owner("student_id"), forbid.where(e.eq("row.grade_published", false)))],
};

// Submission.visibility
row: allow.any(allow.owner("student_id"), allow.role("registrar", "admin"), submissionCourseStaff),
fields: {
  score: gradeFieldPolicy,
  feedback: gradeFieldPolicy,
  graded_at: gradeFieldPolicy,
  graded_by_id: gradeFieldPolicy,
},
```

**Regresjonstest.** `examples/campus-lms/test/campus-lms.e2e.test.ts`: to kurs med hver sin instruktør og en innlevering med upublisert karakter i kurs 1. Instruktøren i kurs 2 skal få 0 rader fra `assignmentSubmissions` for oppgaven i kurs 1, instruktøren i kurs 1 skal se `score`, og en bruker med rollen `ta` som har levert selv, skal ikke få `score` før `grade_published` er satt.

**Utprøvd.** Ja, i en kopi av repoet: steg 1 lagt inn, deretter `srv build`, `srv check` (0 advarsler) og `srv gen`; kursets egen instruktør så fortsatt begge innleveringene med karakter, instruktøren fra et annet kurs fikk tom liste, også i `courseDeepOutline`, og brukeren med rollen `ta` som er student i kurset, så sin innlevering uten `score`; 87 av 88 tester grønne før snapshotet var oppdatert (den ene er sammenligningen mot snapshotet), 88 av 88 etter oppdatering i kopien.

<a name="app-7"></a>

### APP-7: fleet-dispatch: samme kjøretøy og sjåfør kan få flere oppdrag, og kapasiteten ignoreres

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `examples-10`
- **Sted:** `examples/fleet-dispatch/src/handlers/dispatches.ts:79-128` (`assignDispatch`), `:130-142` (`cancelDispatch`), `:165-180` (`completeDispatch`), `examples/fleet-dispatch/spec/service.spec.ts:866-909`

**Hva er galt.** `assignDispatch` sjekker bare at kjøretøyet ikke er tatt ut av drift, og at `driver_id` er en bruker. Den sammenligner ikke `Dispatch.weight_kg` med `Vehicle.capacity_kg`, godtar et kjøretøy som allerede er `in_transit`, og godtar enhver rolle som sjåfør. `completeDispatch` og `cancelDispatch` setter kjøretøyet til `available` så snart det er `in_transit`, også når andre oppdrag fortsatt er tildelt det. Statusen på kjøretøyet stemmer da ikke med oppdragene.

**Når det slår til.** Kalleren må ha rollen `dispatcher` eller `admin`. Det er altså en feil en autorisert bruker gjør ved et uhell, ikke en tilgangsfeil.

**Bevis.** Uavhengig kontroll mot appen slik den er sjekket inn: et oppdrag på 900 kg ble tildelt en bil med kapasitet 1 000 kg, som ble `in_transit`. Et oppdrag på 50 000 kg til samme bil og samme sjåfør ga 200, og et tredje med en mekaniker som sjåfør ga 200. Da det første oppdraget ble fullført, ble bilen `available` mens de to andre fortsatt var `assigned`.

**Forslag til endring.**
1. Legg inn diffen under i `assignDispatch`: ett aktivt oppdrag per kjøretøy og per sjåfør, kapasitetssjekk og krav om rollen `driver`. Tilgangspolicyen tillater at et oppdrag som allerede er `assigned`, tildeles på nytt (bare `cancelled` og `delivered` er forbudt, spesifikasjonen linje 880-884), så sjekkene må unnta oppdraget selv og frigi det forrige kjøretøyet når oppdraget flyttes. Uten det ga en utprøving 409 `DriverUnavailable` ved flytting til en annen bil med samme sjåfør, og den forrige bilen ble stående `in_transit` og kunne aldri tildeles igjen.
2. `examples/fleet-dispatch/spec/service.spec.ts`, `assignDispatch`: legg `VehicleUnavailable: 409`, `VehicleOverCapacity: 422` og `DriverUnavailable: 409` i `errors` (linje 889-895), og regenerer med `srv gen`. Routeren håndhever ikke at koder som kastes, er deklarert, men uten deklarasjonen mangler de i OpenAPI-kontrakten. `srv diff` melder ikke de nye feilkodene, og snapshotet er uendret.
3. Med ett aktivt oppdrag per kjøretøy er logikken i `completeDispatch` og `cancelDispatch` riktig som den står. Hvis samlast skal være tillatt, må `assignDispatch` i stedet summere `weight_kg` for kjøretøyets tildelte oppdrag, og de to andre handlerne må bare frigi kjøretøyet når `ctx.tx.Dispatch.count({ vehicle_id, status: "assigned" })` er 0.
4. Ingen sjekk i rammeverket fanger dette; det er domenelogikk i handleren.

```diff
--- a/examples/fleet-dispatch/src/handlers/dispatches.ts
+++ b/examples/fleet-dispatch/src/handlers/dispatches.ts
@@ -91,7 +91,38 @@ export const assignDispatch: AssignDispatchHandler = async (input, ctx) => {
   }
+  // Re-assigning a dispatch that already uses this vehicle is allowed.
+  const sameVehicle = dispatch.vehicle_id === vehicle.id;
+  if (!sameVehicle && vehicle.status !== "available") {
+    throw new SrvDomainError(
+      "VehicleUnavailable",
+      409,
+      `Vehicle "${vehicle.vin}" is ${vehicle.status}.`,
+    );
+  }
+  if (dispatch.weight_kg > vehicle.capacity_kg) {
+    throw new SrvDomainError(
+      "VehicleOverCapacity",
+      422,
+      `Load ${dispatch.weight_kg} kg exceeds capacity ${vehicle.capacity_kg} kg.`,
+    );
+  }
 
   const driver = await ctx.tx.User.findById(input.driver_id);
-  if (!driver) {
+  if (driver?.role !== "driver") {
     throw new SrvDomainError("DriverNotFound", 404, `Driver "${input.driver_id}" not found.`);
   }
+  const driverJobs = await ctx.tx.Dispatch.findMany({ driver_id: driver.id, status: "assigned" });
+  if (driverJobs.some((d) => d.id !== dispatch.id)) {
+    throw new SrvDomainError(
+      "DriverUnavailable",
+      409,
+      `Driver "${driver.id}" already has an assigned dispatch.`,
+    );
+  }
+  // The dispatch moves to another vehicle: release the previous one.
+  if (dispatch.vehicle_id && !sameVehicle) {
+    const previous = await ctx.tx.Vehicle.findById(dispatch.vehicle_id);
+    if (previous && previous.status === "in_transit") {
+      await ctx.tx.Vehicle.update(previous.id, { status: "available" });
+    }
+  }
 
```

**Regresjonstest.** `examples/fleet-dispatch/test/fleet-dispatch.e2e.test.ts`: to biler og tre oppdrag. Det første tildeles bil 1 (200), det andre mot bil 1 gir 409 `VehicleUnavailable`; et oppdrag tyngre enn `capacity_kg` gir 422; en bruker med rollen `mechanic` som `driver_id` gir 404 `DriverNotFound`; det første oppdraget flyttes til bil 2 med samme sjåfør (200), og bil 1 er da `available`; etter `completeDispatch` er også bil 2 `available`.

**Utprøvd.** Ja, i en kopi av repoet: diffen over og feilkodene i steg 2 lagt inn; i scenarioet fra beviset ga det andre og tredje oppdraget 409 `VehicleUnavailable`, et oppdrag på 50 000 kg mot en ledig bil ga 422, en mekaniker som sjåfør 404, en opptatt sjåfør 409, flytting av et tildelt oppdrag til en annen bil ga 200 og frigjorde den første bilen, og begge bilene var `available` etter `completeDispatch`; `srv test-auth` 176 invarianter uten feil og uendret snapshot, 88 av 88 tester grønne. Varianten med samlast i steg 3 er ikke prøvd her.

<a name="app-8"></a>

### APP-8: Kontrakten for `authenticate()` er udokumentert, og startmalen stoler på klientens headere

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `runtime-12`, `examples-12`, `blackbox-14`; se også `runtime-14`, `examples-6`
- **Sted:** `packages/srv-cli/src/commands.ts:57-69` (`STARTER_AUTH`), `packages/srv-codegen/src/emit-router.ts:332-345`, `:515-526`, `:571-580`, `examples/marketplace-hub/src/auth.ts:16-63`, `examples/taskhub/src/auth.ts:11`, `docs/AUTHORING-GUIDE.md:232-234`, `docs/SRV-1-SPEC.md:67`

**Hva er galt.** Routeren tar `actor.id`, `actor.role`, `actor.kind`, `clientId` og `authMethod` rett fra den håndskrevne `authenticate()` og sammenligner bare den selvrapporterte autentiseringsmetoden og aktørtypen med klientdefinisjonen. Klientlisten på et view eller en kommando er derfor bare en sikkerhetsgrense hvis `src/auth.ts` binder `clientId` til en verifisert legitimasjon på serveren, og det står ikke i noe dokument; rollen sjekkes heller ikke mot rollene i spesifikasjonen. `null` betyr både «ingen legitimasjon» og «ugyldig legitimasjon», så en ugyldig token mot en operasjon med anonym klient blir stille behandlet som anonym. Startmalen fra `srv init` tar bruker-id og rolle fra `x-user-id` og `x-user-role` uten noen merking, og `AGENTS.md` i det nye prosjektet ber agenter la `src/auth.ts` være. Ingen av de sju eksemplene viser en reell ordning: marketplace-hub stoler på `x-user-role` og `x-client-id`, taskhub og nexus-erp har en fast `DEMO_TOKENS`-tabell i kildekoden, og de fire andre har tomme tabeller i minnet.

**Når det slår til.** I ethvert prosjekt startet med `srv init` inntil et menneske har byttet ut `src/auth.ts`, og i marketplace-hub hvis noen starter serveren og gjør den tilgjengelig. Eksempeldelen alene er vurdert som lav: filen i marketplace-hub sier selv at den er for lokal utvikling, serverne starter ikke fra et rent bygg (se `examples-6`), og de fire tomme tabellene avviser alt. Nedgraderingen til anonym gjelder bare operasjoner som lister en klient med `auth: "none"`. `AGENTS.md:25` forbyr ikke endringer i `src/auth.ts`; den krever menneskelig godkjenning.

**Bevis.** `srv init` i en tom mappe gir en `src/auth.ts` som leser `x-user-id` og `x-user-role` og returnerer `clientId: "web"`, uten kommentar. Mot taskhub ga en aktør med rollen `root`, som ikke finnes i spesifikasjonen, 200 fra `projectTasks`, og en aktør med rollen `admin` og en id som ikke finnes i brukertabellen, 200 fra `adminTaskAudit`. Mot nexus-erp ga en ugyldig sesjonstoken 200 fra `publicCatalogPreview` (anonym) og 401 fra `myTenants`. I marketplace-hub ga `x-session-user` med en oppdiktet verdi 403 fra `moderationQueue`, og samme forespørsel med `x-user-role: admin` 200 med `wholesale_cost_cents` og `moderation_note`. De eneste stedene dokumentasjonen omtaler `authenticate`, er `docs/SRV-1-SPEC.md:67` og `:146` (reglene for anonym aktør); `docs/AUTHORING-GUIDE.md:232-234` dekker 401 mot 403 og kravet om `actor.id` for tjeneste- og agentaktører.

**Forslag til endring.** Endringer i `src/auth.ts` står under «Forbidden Without Explicit Human Approval» i `AGENTS.md`; gi godkjenningen eksplisitt hvis punkt 4 og 5 overlates til en agent.
1. `docs/AUTHORING-GUIDE.md`, avsnitt 7 («HTTP & Runtime Protocol»), nytt underavsnitt «Implementing `src/auth.ts`» etter linje 234 med kontrakten: (a) verifiser legitimasjonen (signatur eller oppslag) før noe returneres; (b) `clientId`, `authMethod`, `actor.kind` og `actor.role` skal komme fra serverens egen post for legitimasjonen, aldri fra forespørselens headere; (c) `actor.role` må være en av rollene i spesifikasjonen; (d) returner `null` bare når forespørselen ikke har legitimasjon, og kast `new SrvDomainError("Unauthorized", 401, ...)` når den er ugyldig eller utløpt. Routeren gjør allerede en `SrvDomainError` fra `authenticate` om til et problem-svar for view og kommandoer (`emit-router.ts:549-551` og `:912-914`). Pek dit fra `docs/SRV-1-SPEC.md:67`.
2. `packages/srv-cli/src/commands.ts`, `STARTER_AUTH` (linje 57-69): legg til en kommentar øverst om at filen er en utviklingsstubb som stoler på headere, og en linje på modulnivå som stopper oppstart i produksjon: `if (process.env.NODE_ENV === "production") throw new Error("src/auth.ts is the srv init development stub; replace it before deploying.");`. Legg en tilsvarende setning i `STARTER_AGENTS_MD` (linje 94).
3. `packages/srv-codegen/src/emit-router.ts`: legg inn diffen under. Hjelperen `hasKnownRole` avviser med 401 en rolle som ikke står i `SRV_SPEC.auth.roles`, de tre stedene der `clientDef.actor_kind` sammenlignes, og `handleSystemOptions` gjør en `SrvDomainError` fra `authenticate` om til `problemResponse`, slik view- og kommandostien allerede gjør; i dag avviser `fetch` der når `authenticate` kaster (se `runtime-2`). Regenerer alle eksemplene med `srv gen`. Endringen rører ikke rekkefølgen i pipelinen og faller under «non-breaking runtime hardening» (`docs/SRV-1-SPEC.md:178`). `srv test-auth` kjører ikke routeren, så snapshotene er uendret.
4. `examples/marketplace-hub/src/auth.ts`: samme oppstartssperre som i punkt 2. Lytting på `127.0.0.1` i stedet for alle grensesnitt hører til `runtime-14`.
5. Gi referanseappen en ekte, liten ordning i stedet for `DEMO_TOKENS`: et signert token med `node:crypto` (skissen under, uten nye avhengigheter), der rollen slås opp i `user`-tabellen og `clientId` ligger i den signerte nyttelasten.

```diff
--- a/packages/srv-codegen/src/emit-router.ts
+++ b/packages/srv-codegen/src/emit-router.ts
@@ -133,2 +133,6 @@ function mapDbError(err: unknown): Response | null {
 
+function hasKnownRole(auth: AuthResult): boolean {
+  return auth.actor.kind === "anonymous" || (SRV_SPEC.auth.roles as readonly string[]).includes(auth.actor.role);
+}
+
 function resolveAnonymousAuth(allowedClients?: string[]): AuthResult | null {
@@ -331,3 +335,11 @@ async function handleSystemOptions(
   if (!url.pathname.startsWith("/v1/system/options/")) return null;
-  let auth = await config.authenticate(req);
+  let auth: AuthResult | null;
+  try {
+    auth = await config.authenticate(req);
+  } catch (err) {
+    if (err instanceof SrvDomainError) {
+      return problemResponse(err.httpStatus, err.code, err.message, err.fieldErrors);
+    }
+    throw err;
+  }
   if (!auth && req.method === "GET") {
@@ -345,2 +357,5 @@ async function handleSystemOptions(
   }
+  if (!hasKnownRole(auth)) {
+    return problemResponse(401, "Unauthorized", "Unknown actor role.");
+  }
 
```

De samme tre linjene med `hasKnownRole` settes inn etter `ActorKindNotAllowed`-sjekken i view-stien (linje 524-526) og i kommandostien (linje 578-580).

```ts
// examples/taskhub/src/auth.ts: token = base64url(JSON { sub, client, exp }) + "." + base64url(HMAC-SHA256)
import { createHmac, timingSafeEqual } from "node:crypto";
const SECRET = process.env.AUTH_SECRET ?? "";

export function signToken(payload: { sub: string; client: string; exp: number }): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}

function verifyToken(token: string): { sub: string; client: string; exp: number } {
  const [body = "", sig = ""] = token.split(".");
  const expected = createHmac("sha256", SECRET).update(body).digest();
  const given = Buffer.from(sig, "base64url");
  if (!SECRET || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new SrvDomainError("Unauthorized", 401, "Invalid credentials.");
  }
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  if (payload.exp < Date.now() / 1000) throw new SrvDomainError("Unauthorized", 401, "Expired credentials.");
  return payload;
}
```

**Regresjonstest.** `packages/srv-cli/test/cli.test.ts`: kjør `srv init` i en midlertidig mappe og krev at `src/auth.ts` inneholder oppstartssperren. `examples/taskhub/test/taskhub.e2e.test.ts`: en `authenticate` som returnerer rollen `root`, skal gi 401 fra `projectTasks`, og en som kaster `SrvDomainError("Unauthorized", 401, ...)`, skal gi 401 fra et view, en kommando og `/v1/system/options/task_category`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 3 lagt inn i `emit-router.ts`, pakken bygd og alle sju eksemplene regenerert; rollen `root` ga 401 fra `projectTasks` der den før ga 200, og en `authenticate` som kaster `SrvDomainError`, ga 401 fra `/v1/system/options/task_category` der `fetch` før avviste; 88 av 88 tester grønne. `signToken` og `verifyToken` er kjørt som skript: et gyldig token ble godtatt, og et token med endret nyttelast, et uten signatur, en tilfeldig streng og et utløpt token ga alle 401. Punkt 1, 2 og 4 og innbyggingen av punkt 5 i taskhub er ikke prøvd.

<a name="app-9"></a>

### APP-9: Ingen eksempler viser driften rundt routeren: outboxen leses aldri, helsesjekken er statisk

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** `examples-16`; se også `runtime-16`, `runtime-14`, `runtime-18`, `examples-3`
- **Sted:** `packages/srv-codegen/src/emit-router.ts:499-502` (helsesjekk), `:819-828` (innsetting i `_srv_outbox`), `packages/srv-sql/src/ddl.ts:256-265` og `:294-303` (`processed_at`), `examples/taskhub/src/main.ts:10-13` og `:53-55`, `examples/nexus-erp/src/handlers/recordPayment.ts:6-13`

**Hva er galt.** Eksemplene viser den genererte routeren, men ikke det som må stå rundt den i drift. Hendelser settes inn i `_srv_outbox`, men ingen kode i pakkene eller eksemplene leser tabellen eller setter `processed_at`; de 55 `emits`-deklarasjonene i de sju spesifikasjonene er dermed bare skriving. `/v1/health` svarer med et fast objekt uten å røre databasen, og ingen eksempler håndterer `SIGTERM` eller lukker adapteren. Porter som flytter penger eller sender meldinger, kalles inne i databasetransaksjonen før skrivingene; feiler transaksjonen etter portkallet, gjentar et nytt forsøk med samme idempotensnøkkel sideeffekten. Ulogget 500 (`runtime-16`), HTTP-broene uten grenser (`runtime-14`) og veksten i systemtabellene (`runtime-18`) er skrevet opp for seg.

**Når det slår til.** Outbox og helsesjekk gjelder alle apper som bruker den genererte routeren. Nedstenging gjelder eksemplenes oppstartsfiler. Dobbel sideeffekt krever en feil etter portkallet i samme transaksjon, etterfulgt av et nytt forsøk.

**Bevis.** Uavhengig kontroll: `settleTransfer` i ledger-vault med en databasefeil etter at betalingsporten hadde godtatt, ga 409 `UniqueConflict` med ett kall til `executeWire` og overføringen fortsatt `approved`; et nytt forsøk med samme `Idempotency-Key` ga 200, og `executeWire` var da kalt to ganger for ett oppgjør. `docs/API-DESIGN-RATIONALE.md:67` sier at designet garanterer «exactly-once effects across retries and crashes». Etter kjøringen lå det 9 rader i `_srv_outbox`, ingen med `processed_at`. `GET /v1/health` etter at adapteren var lukket, ga 200 med `status: "ok"`. Søk i `packages/*/src` viser at `_srv_outbox` og `processed_at` bare forekommer i DDL-en, i innsettingen i routeren og i testhjelperen, og at `emit-router.ts` ikke inneholder `SIGTERM`, `setInterval` eller logging.

**Forslag til endring.**
1. Helsesjekk, `packages/srv-codegen/src/emit-router.ts:499-502`: kjør `await db.query("SELECT 1")` i en `try/catch` før dagens svar, og svar `jsonResponse({ status: "unavailable", service: SRV_SPEC.service }, 503)` når den feiler. Regenerer alle eksemplene med `srv gen`.
2. Outbox-forbruker: ny fil `packages/srv-sql/src/outbox.ts` med `relayOutbox` (under), eksportert fra `packages/srv-sql/src/index.ts` med `export { type OutboxEvent, relayOutbox } from "./outbox.js";`. Leveringen er minst-én-gang, så mottakeren må tåle samme `id` to ganger. Kaster mottakeren, blir raden stående og prøves først igjen ved neste kjøring. Med flere prosesser mot PostgreSQL kan to forbrukere levere samme rad samtidig; kjør én forbruker, eller hent radene med `FOR UPDATE SKIP LOCKED` i en transaksjon.
3. `examples/taskhub/src/main.ts`: `createTaskHubApp` returnerer allerede `db` (`src/server.ts:81`). Start forbrukeren med `setInterval(() => relayOutbox(db, deliver).catch(console.error), 1000).unref()` og en `deliver` som logger hendelsen, og legg til nedstenging: `process.on("SIGTERM", () => httpServer.close(() => db.close()))`.
4. Portkall før skriving: i `examples/nexus-erp/src/handlers/recordPayment.ts` flyttes `PaymentGatewayPort.charge` (linje 6-13) til etter `Payment.insert`, oppdateringen av fakturaen og `AuditLog.insert`, slik at en databasefeil kommer før belastningen. `settleTransfer` i ledger-vault er dekket under `examples-3`. Helt trygt blir det først når det irreversible kallet gjøres av outbox-forbrukeren med hendelsens `id` som idempotensreferanse mot den eksterne tjenesten.
5. `docs/AUTHORING-GUIDE.md`, avsnitt 6 («Commands, Events & Ports»): skriv at porter kalles inne i transaksjonen og er minst-én-gang, at outboxen krever en forbruker, og vis `relayOutbox`. Rett samtidig setningen i `docs/API-DESIGN-RATIONALE.md:67`, som bare holder for databaseskrivingene.

```ts
// packages/srv-sql/src/outbox.ts
import type { DbAdapter } from "./adapter.js";
import { ParamCollector } from "./dialect.js";

export interface OutboxEvent {
  id: string;
  event_name: string;
  payload: unknown;
  actor_id: string | null;
  command: string;
}

export async function relayOutbox(
  db: DbAdapter,
  deliver: (event: OutboxEvent) => Promise<void>,
  limit = 100,
): Promise<number> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM "_srv_outbox" WHERE "processed_at" IS NULL ORDER BY "id" LIMIT ${Number(limit)}`,
  );
  for (const row of rows) {
    const raw = row.payload_json; // TEXT on SQLite, JSONB on PostgreSQL
    const payload = typeof raw === "string" ? JSON.parse(raw) : raw;
    await deliver({
      id: String(row.id),
      event_name: String(row.event_name),
      payload,
      actor_id: (row.actor_id as string | null) ?? null,
      command: String(row.command),
    });
    const p = new ParamCollector(db.dialect);
    await db.execute(
      `UPDATE "_srv_outbox" SET "processed_at" = ${p.add(new Date().toISOString())} WHERE "id" = ${p.add(row.id)}`,
      p.values,
    );
  }
  return rows.length;
}
```

**Regresjonstest.** `examples/taskhub/test/taskhub.e2e.test.ts`: to `createTask` gjennom `createTestHarness`, deretter `relayOutbox(harness.db, collect)`; krev to hendelser, at `processed_at` er satt på begge radene, og at et nytt kall returnerer 0. For helsesjekken: lukk adapteren og krev 503 fra `GET /v1/health`; `fetch` i harnessen trenger en absolutt URL, for eksempel `http://localhost/v1/health`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 lagt inn i `emit-router.ts` og punkt 2 som ny fil i `packages/srv-sql`, pakkene bygd og alle sju eksemplene regenerert; mot taskhub på SQLite leverte første kjøring etter to `createTask` to `TaskCreated`-hendelser og satte `processed_at`, andre kjøring leverte 0, en mottaker som kastet, lot begge radene stå ubehandlet, og `GET /v1/health` ga 200 før og 503 etter at adapteren var lukket; 88 av 88 tester grønne. `relayOutbox` er ikke prøvd mot PostgreSQL, og punkt 3 til 5 er ikke prøvd.

<a name="app-10"></a>

### APP-10: ledger-vault: `settleTransfer` gjør opp fra en konto som er frosset etter godkjenningen

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – ; se også `examples-4`
- **Sted:** `examples/ledger-vault/src/handlers/settleTransfer.ts:14-18`, `examples/ledger-vault/spec/service.spec.ts:1100-1110`

**Hva er galt.** `settleTransfer` sjekker at overføringen er `approved`, men ikke at kontoene fortsatt er `active`. En overføring som ble godkjent før kontoen ble frosset, gjøres opp likevel, og den frosne kontoen belastes. Frysing stopper altså nye overføringer, men ikke dem som allerede er på vei. Defekten ble rapportert sammen med [APP-2](#app-2), men krever en egen endring i handleren.

**Når det slår til.** Når en konto fryses mellom `approveTransfer` og `settleTransfer`. Alle aktørene er legitime medlemmer; dette er en manglende forretningsregel, ikke en tilgangsfeil.

**Bevis.** Uavhengig kontroll mot appen slik den er sjekket inn: en overføring på 100 ble godkjent (200), og kildekontoen ble frosset (200). En ny overføring fra kontoen ga 409 `AccountFrozen`, men `settleTransfer` for den godkjente ga 200: den frosne kontoen sto igjen med saldo 999 900, og mottakerkontoen med 100.

**Forslag til endring.**
1. `examples/ledger-vault/src/handlers/settleTransfer.ts`, etter at begge kontoene er lastet (linje 14-18) og før `executeWire`: `if (fromAccount.status !== "active" || toAccount.status !== "active") throw new SrvDomainError("AccountFrozen", 409, "Both source and destination accounts must be active at settlement.");`.
2. `examples/ledger-vault/spec/service.spec.ts`, `settleTransfer`: legg `AccountFrozen: 409` i `errors` (linje 1105-1110) og regenerer med `srv gen`.
3. Vær klar over at kommandoen har `cache_domain_errors: true` (linje 1100): 409-svaret lagres under idempotensnøkkelen, så et nytt forsøk etter at kontoen er åpnet igjen, må bruke en ny nøkkel. Appen har i dag ingen kommando som opphever en frysing.
4. Ingen sjekk i rammeverket fanger dette. Målet for kommandoen er overføringen, ikke kontoen, så regelen kan ikke skrives som `forbid` på `target.*`.

**Regresjonstest.** `examples/ledger-vault/test/ledger-vault.e2e.test.ts`, i testen som dekker `freezeAccount` (linje 869): opprett og godkjenn en overføring, frys kildekontoen, og krev 409 `AccountFrozen` fra `settleTransfer` og uendrede saldoer.

**Utprøvd.** Ja, i en kopi av repoet: steg 1 og 2 lagt inn og eksempelet regenerert; `settleTransfer` ga 409 `AccountFrozen`, kildekontoen sto uendret med saldo 1 000 000 og 100 reservert, og mottakerkontoen med 0; `srv test-auth` uendret snapshot, 88 av 88 tester grønne.

<a name="app-11"></a>

### APP-11: clinic-care: `payInvoice` godtar fakturaer som er annullert eller bare et utkast

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – ; se også `blackbox-5`, `examples-8`
- **Sted:** `examples/clinic-care/src/handlers/payInvoice.ts:6-18`, `examples/clinic-care/spec/service.spec.ts:1048-1082`

**Hva er galt.** Handleren avviser bare status `paid`. En faktura med status `void` eller `draft` settes til `paid`, og hendelsen `InvoicePaid` legges i outboxen med beløpet. Defekten ble rapportert sammen med [APP-4](#app-4), men ligger i en annen handler.

**Når det slår til.** Kalleren må ha rollen `billing` eller `admin`, eller være tjenesteklienten, og kjenne fakturaens id og versjon. Det er en feil en autorisert bruker eller en integrasjon gjør ved et uhell.

**Bevis.** Uavhengig kontroll mot appen slik den er sjekket inn: `payInvoice` på en faktura med status `void` og på en med status `draft` ga begge 200 med status `paid`, og outboxen fikk `InvoicePaid` for den annullerte fakturaen med beløp 50 000.

**Forslag til endring.**
1. `examples/clinic-care/src/handlers/payInvoice.ts`, etter sjekken for `paid` (linje 6-12): `if (invoice.status !== "issued") throw new SrvDomainError("InvoiceNotPayable", 409, ...)`, med statusen i meldingen.
2. `examples/clinic-care/spec/service.spec.ts`, `payInvoice`: legg `InvoiceNotPayable: 409` i `errors` (linje 1075-1079) og regenerer med `srv gen`.
3. Regelen kan også uttrykkes deklarativt som `forbid.where(e.neq(e.var("target.status"), e.lit("issued")))` i `access`, men da blir svaret 403 uten domenekode; handlersjekken gir et bedre svar.
4. Ingen sjekk i rammeverket fanger dette.

**Regresjonstest.** `examples/clinic-care/test/clinic-care.e2e.test.ts`: sett inn én faktura med status `void` og én med `draft`, kall `payInvoice` som `billing`, og krev 409 `InvoiceNotPayable`, uendret status og ingen `InvoicePaid` i `harness.getOutbox()`.

**Utprøvd.** Ja, i en kopi av repoet: steg 1 og 2 lagt inn og eksempelet regenerert; begge kallene ga 409 `InvoiceNotPayable`, statusene var uendret, og outboxen fikk ingen `InvoicePaid`; 88 av 88 tester grønne.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="app-12"></a>APP-12 | `examples-13` | De store eksemplene er dype i skjema og grunne i oppførsel: 28 av 51 entiteter i nexus-erp har ingen kommando som skriver dem, 9 nås ikke av noe view, ingen kommando i noen av de sju appene tar en liste som input, og ingen handler sletter noe. Nedjustert fra middels til lav fordi det er en riktig observasjon om hvor mye eksemplene beviser, ikke en defekt. | Ingen endring i rammeverket. Legg til én kommando med `f.array(...)` i `input` og én som bruker `ctx.tx.<Entity>.delete()` i taskhub med e2e-test, og skriv i `docs/LESSONS-LEARNED.md` (nytt avsnitt om hva eksemplene ikke dekker) hvilke entiteter i nexus-erp som bare er skjema. | M |
| <a name="app-13"></a>APP-13 | `examples-17` | To view i nexus-erp gjør ikke det navnet sier: `myLeaveRequests` mangler `row_scope` og gir kollegers søknader i samme tenant (feltet `reason` er skjult, andre tenants gir 0 rader), og `publicCatalogPreview` er `allow.public()` over `Product`, som krever medlemskap, og gir derfor alltid tom liste til anonyme. | Legg `row_scope: allow.where(e.exists("employee", "me", () => e.eq(e.col("me", "user_id"), "actor.id")))` på `myLeaveRequests` (`examples/nexus-erp/spec/service.spec.ts:1089`; prøvd i en kopi av repoet oppå endringene i [APP-1](#app-1): en kollega fikk tom liste, `srv test-auth` ga 501 invarianter, og 2 celler til endret seg, `myLeaveRequests` for `sys_admin` i to klienter), og fjern den anonyme klienten `partner_portal` fra `publicCatalogPreview` (`:994-1001`) eller gi `Product` en egen offentlig gren i radpolicyen. | S |
| <a name="app-14"></a>APP-14 | `examples-18` | Eksperimentet der fem apper ble skrevet ut fra dokumentasjonen alene, er ikke beskrevet noe sted; uttrykket «docs-only» finnes bare i en commit-melding. README lister bare `examples/taskhub`, og ingen av eksemplene har README. | Ingen kodeendring. Dokumenter i `docs/LESSONS-LEARNED.md` hva forfatteren av appene fikk utlevert, hva som ikke lot seg gjøre ut fra dokumentasjonen, og kjente svakheter per app, og før alle sju eksemplene opp i pakketabellen i `README.md:29-36` med én linje om hva hver skal vise. | S |
| <a name="app-15"></a>APP-15 | – ; se også `examples-5` | marketplace-hub legger ikke varene tilbake når en ordre kanselleres: etter en ordre på 5 av 5 og kansellering sto `stock_qty` fortsatt på 0. | I `examples/marketplace-hub/src/handlers/transitionOrderStatus.ts`, før `ctx.tx.Order.update` (linje 82): når `input.new_status === "cancelled"`, les ordrens `OrderItem`-rader og øk `Product.stock_qty` med `quantity`; legg `reads: ["OrderItem"]` og `"Product"` i `writes` for kommandoen (`spec/service.spec.ts:781`) og regenerer med `srv gen`. Prøvd i en kopi av repoet: beholdningen var 5 etter kansellering, og snapshotet var uendret. | S |
| <a name="app-16"></a>APP-16 | – ; se også `examples-8` | clinic-care: en sykepleier kan skrive om en leges ulåste journalnotat, og `author_id` står uendret, så det finnes ikke spor etter hvem som endret. Policyen er deklarert slik, så dette er et designvalg med svak sporbarhet. | Velg én: la bare forfatteren og admin endre ved å legge `forbid.all(forbid.where(e.neq(e.var("target.author_id"), e.var("actor.id"))), forbid.role("doctor", "nurse"))` i `forbid` for `updateClinicalNote` (`examples/clinic-care/spec/service.spec.ts:892-897`; prøvd i en kopi av repoet: sykepleieren og en annen lege fikk 403, forfatteren og admin 200, og cellene for `doctor` og `nurse` i snapshotet går til `DENIED:Forbidden`, noe et menneske må se gjennom), eller behold regelen og deklarer en hendelse som handleren sender, slik at outboxen lagrer hvem som endret. | S |
| <a name="app-17"></a>APP-17 | – ; se også `examples-8`, `blackbox-5` | clinic-care: triage-agenten leser fritekstfeltet `reason` for alle timer, fordi radpolicyen på `Appointment` slipper inn `actorKind("agent")` og feltet ikke har noen feltpolicy. | Legg `fields: { reason: { permit: [allow.authenticated()], forbid: [forbid.actorKind("agent")] } }` i `visibility` på `Appointment` (`examples/clinic-care/spec/service.spec.ts:150-159`); prøvd i en kopi av repoet, agenten fikk da radene uten `reason`. Cellen for `listAppointments` i snapshotet endrer seg og må ses gjennom av et menneske før det oppdateres. | S |
| <a name="app-18"></a>APP-18 | – | Observert under verifiseringen: duplikatsjekken i `createTreasuryAccount` i ledger-vault er global (`ctx.tx.TreasuryAccount.exists({ code })`, og `code` er globalt `unique`), så 409 `DuplicateAccountCode` bekrefter at en kontokode finnes i en annen organisasjon. | Gjør koden unik per organisasjon: bytt `.unique()` på `code` (`examples/ledger-vault/spec/service.spec.ts:162`) med `indexes: [{ fields: ["organization_id", "code"], unique: true }]`, filtrer duplikatsjekken i `src/handlers/createTreasuryAccount.ts:15` og oppslagene på kontokode i `src/handlers/initiateTransfer.ts:5-7` og `:16-18` på `organization_id`, og la `freezeAccount` (`spec/service.spec.ts:1125-1131`) ha target på `id`, siden `target.field` må være unik; det endrer kommandoens input og testen som fryser på kode. Alternativt: dokumenter at kontokoder er et globalt navnerom. | M |
| <a name="app-19"></a>APP-19 | – ; se også `examples-14` | Observert under verifiseringen: regelen foreslått under `examples-14` (radpolicy uten `row.*` og `exists` på en entitet med fremmednøkkel til en entitet som har det) traff 14 entiteter i de sju spesifikasjonene: de 8 i nexus-erp ([APP-1](#app-1)), `Task` i taskhub ([APP-3](#app-3)) og fem til. Lesing av spesifikasjonene viser ingen lekkasje i de fem i dag: `Announcement` og `CourseStaff` i campus-lms leses ikke av noe view, `Assignment` nås bare som `include` under `Module` eller `Submission`, som har egne radpolicyer, og `ModerationAction` og `PublicInquiry` i marketplace-hub er forbeholdt globale stabsroller. De er ikke kontrollert mot kjørende apper. | Ingen endring nå. Gi `CourseStaff`, `Assignment` og `Announcement` (`examples/campus-lms/spec/service.spec.ts:252`, `:312` og `:389`) en `exists`-gren som speiler radpolicyen på `Course` eller `Module`, før de får et eget view, og legg en kommentar ved radpolicyen på de to i marketplace-hub (`examples/marketplace-hub/spec/service.spec.ts:288` og `:310`) om at ren rollestyring er tilsiktet. | S |

## Ytelse og skalering

Kjernen er rask: en generert app på SQLite-adapteren svarer på en side med 50 rader, rad- og feltpolicyer og to `belongs_to`-include på 0,3–1,1 ms (p50) ved 1 000 til 100 000 rader og på 2,4 ms ved 1 million, aktørens rolle påvirker ikke kostnaden, og en kommando er omtrent like rask mot en tabell med 1 million rader som mot 10 000 (824 mot 874 kommandoer per sekund). Det som ikke holder, er fire systematiske spørringsformer der kostnaden følger antall rader bak et filter, en cursor, en forelder eller en policy i stedet for sidestørrelsen; de gir svartider på 50 ms til 1,2 s når én gruppe rader blir stor, og utvikleren kan ikke se dem i DSL-en. Viktigst er [PERF-1](#perf-1) (ingen indeks dekker filter pluss sortering) og [PERF-2](#perf-2) (cursor-predikatet kan ikke brukes til indeksoppslag), deretter [PERF-3](#perf-3) og [PERF-4](#perf-4). Alle forslagene i dette avsnittet ligger i kompilatoren, DDL-genereringen eller adapteren og endrer ikke `srv/1`-formatet; [PERF-1](#perf-1), [PERF-2](#perf-2), [PERF-3](#perf-3), [PERF-5](#perf-5) og [PERF-6](#perf-6) er prøvd i en kopi av repoet med alle 88 tester grønne. Ytelseseksperimentet ga samlet karakteren 6: kjernen alene ville gitt 8–9 for målgruppen «liten organisasjon», og trekket skyldes de fire spørringsformene, forsiktige SQLite-standarder og to systemtabeller som vokser uten grense.

### Måleoppsett

Målingene er gjort på en delt KVM-gjest med 4 vCPU (Intel Xeon 2,30 GHz) og 15,7 GiB minne, med Node v22.24.0 (`node:sqlite`, SQLite 3.54.1) og PostgreSQL 16.16 med standardinnstillinger. Eksempelappene ble kjørt uendret gjennom sine kompilerte fabrikker (`createTaskHubApp`, `createLedgerVaultServer` og nexus-erp) på en kopi av repoet; den eneste tilføyelsen var en taskhub-variant med fire ekstra view som bare skiller seg i include-listen. taskhub fikk 10 004 brukere, 1 000 prosjekter pluss ett stort prosjekt og 1 000, 10 000, 100 000 og 1 million oppgaver (ved 1 million: ca. 950 per prosjekt og 50 000 i det store prosjektet); ledger-vault fikk 100 organisasjoner, ca. 10 000 medlemskap, 100 000 og 1 million overføringer (en typisk tenant har 1 007 eller 10 060, én tenant har 5) og 60 bilag med 1, 100 eller 10 000 posteringslinjer hver. Svartid er veggklokketid rundt `server.fetch(new Request(...))` inkludert lesing av svaret, i samme prosess og uten nettverk, med 20–50 oppvarmingskall og 200–300 målte kall (1 000 for tomme tabeller, 10 der ett kall tar over 1 s). Forbehold: maskinen var delt (lastgjennomsnitt fra 1 til 15; PostgreSQL-tallene, hva-hvis-målingene og omkjøringene ble tatt ved 0,5–2), all last mot SQLite var strengt sekvensiell, alle tall er med varm cache, og disken er montert `nobarrier`, så `fsync` er trolig billigere enn på vanlig maskinvare.

Der teksten sier «i utprøvingen», er den foreslåtte endringen lagt inn i en kopi av repoet på samme maskin og målt på mindre datasett: taskhub med 200 000 oppgaver (50 000 i ett prosjekt), ledger-vault med 100 000 overføringer og med 60 bilag med 2 000 eller 10 000 posteringslinjer hver, fleet-dispatch med 200 000 hendelsesrapporter, og PostgreSQL 16.16 med 200 000 oppgaver og 100 000 posteringslinjer. Endringene ble lagt oppå hverandre i rekkefølgen [PERF-6](#perf-6), [PERF-5](#perf-5), [PERF-2](#perf-2), [PERF-1](#perf-1), [PERF-3](#perf-3). Svartid er der målt rundt `executeViewQuery` eller gjennom den genererte routeren, ved lastgjennomsnitt fra 0 til 6; de tallene kan ikke sammenlignes direkte med hovedmålingene.

### Målinger

| Scenario | Datasett | p50 ms | p95 ms | Merknad |
|---|---|---|---|---|
| `projectTasks` side 1 (50 rader, sortert på `id`), medlem | taskhub, SQLite-fil, 1 000 oppgaver | 0,32 | 0,85 | `:memory:` 0,18 |
| Samme | 100 000 oppgaver (ca. 100 per prosjekt) | 1,08 | 1,27 | admin 1,09 og viewer 0,85 |
| Samme | 1 million oppgaver (ca. 950 per prosjekt) | 2,4 | 3,3 | hovedspørring 1,75 ms, include 0,26 og 0,05 ms; admin 2,43 og viewer 2,34 |
| `projectTasks` side 1, sortert `created_at desc` | 1 million oppgaver | 3,26 | 4,32 | |
| `myAssignedTasks` (25 rader), medlem med ca. 5 000 tildelte | 1 million oppgaver | 4,79 | 5,85 | alle tildelte rader sorteres |
| `projectTasks`, prosjekt med 50 000 oppgaver, sortert på `id` | 1 million oppgaver | 51,1 | 54,6 | samme kostnad på side 10 til 1 000 |
| Samme prosjekt, `created_at asc` | 1 million oppgaver | 55,4 | 68,7 | hele gjennomgangen (1 000 sider): 62 s, 0 duplikater |
| Samme prosjekt, `created_at desc` | 1 million oppgaver | 95,4 | 97,5 | faller til 52 ms på siste side |
| Hva-hvis: indeks `(project_id, created_at, id)`, side 1 | kopi av samme database | 0,69 | 1,09 | `created_at desc`: 0,98 |
| Hva-hvis: samme indeks, side 1 000 | kopi av samme database | 4,39 | 4,81 | cursor-predikatet er fortsatt et filter |
| `adminTaskAudit` side 1 (100 rader, ufiltrert) | 1 million oppgaver | 0,39 | 0,86 | går primærnøkkelen og stopper etter 101 rader |
| `adminTaskAudit`, cursor etter 500 000 rader | 1 million oppgaver | 25,7 | 27,8 | med `"id" > ?` alene: 0,096 ms |
| `adminTaskAudit`, cursor etter 990 000 rader | 1 million oppgaver | 50,9 | 73,5 | |
| `belongs_to`: view uten include | taskhub-variant, 1 million oppgaver | 1,72 | 2,00 | |
| `belongs_to`: fire include | taskhub-variant, 1 million oppgaver | 2,28 | 2,46 | én ekstra spørring per relasjon, uavhengig av tabellstørrelse |
| `has_many`: 50 foreldre med 1 barn hver (grense 10) | ledger-vault, SQLite-fil | 0,99 | 1,29 | |
| `has_many`: 50 foreldre med 100 barn hver | ledger-vault, SQLite-fil | 9,19 | 13,2 | |
| `has_many`: 50 foreldre med 10 000 barn hver (10 kall) | ledger-vault, SQLite-fil | 1 224 | 1 314 | topp-N per forelder med indeks: 0,85 ms |
| `listTransfers`, medlem av én tenant, sortert på `id` | 1 million overføringer | 3,85 | 4,65 | tenanten eier ca. 1 % av radene |
| `listTransfers` med filter på `organization_id`, sortert på `id` | 1 million overføringer | 15,5 | 16,9 | `created_at desc`: 29,5 |
| `listTransfers`, medlem av én tenant, `created_at desc` | 1 million overføringer | 416 | 430 | hele tabellen leses, én `EXISTS` per rad |
| `listTransfers`, medlem av tenant med 5 rader, sortert på `id` | 1 million overføringer | 442 | 522 | bruker uten medlemskap: 453 |
| `listTransfers`, admin, `created_at desc` (10 kall) | 1 million overføringer | 1 102 | 1 108 | ingen indeks på `created_at` |
| `createTask` sekvensielt, databasefil, adapterens standard | taskhub, 10 000 oppgaver | 1,06 | 1,60 | 874 kommandoer/s; 824 mot 1 million rader |
| `createTask` med `Idempotency-Key`, databasefil | taskhub, 10 000 oppgaver | 1,73 | 2,44 | 539 kommandoer/s |
| `createTask`, `:memory:` | taskhub, 10 000 oppgaver | 0,106 | 0,177 | 7 421 kommandoer/s; 5 739 med nøkkel |
| Hva-hvis: WAL og `synchronous=NORMAL` | samme databasefil | 0,138 | 0,281 | 4 269 kommandoer/s; 3 577 med nøkkel |
| View over tom tabell (`projectTasks`) | tom `:memory:`-database | 0,099 | 0,165 | `GET /v1/health` 0,017 ms |
| PostgreSQL: `projectTasks`, prosjekt med 10 oppgaver, sortert på `id` | PostgreSQL 16, 1 million oppgaver | 134,6 | 137,2 | med indeks `(project_id, id)`: 0,21 ms |
| PostgreSQL: `createTask`, 16 samtidige klienter | PostgreSQL 16, 10 000 oppgaver | 3,30 | 6,03 | 4 414 kommandoer/s, 0 feil |

### Komfortabel skala

Slik koden genereres i dag, med SQLite-adapteren i én Node-prosess og forespørsler behandlet én om gangen, er en app komfortabel for en liten organisasjon med god margin: tabeller på 1 000 til 100 000 rader gir 0,3–1,1 ms per view med 50 rader, policyer og include, og det tregeste som lot seg fremprovosere ved 100 000 rader var 45–110 ms. Den holder seg komfortabel opp til omtrent 1 million rader per tabell så lenge likhetsfilteret i hvert view snevrer inn til høyst noen tusen rader (2,4 ms ved ca. 950 rader per prosjekt, 4,8 ms ved 5 000), `has_many`-include har høyst rundt 100 barn per forelder (9 ms for en side med 50 foreldre), ingen blar hundretusener av rader ned i et ufiltrert view, og skrivelasten holder seg under noen hundre kommandoer per sekund mot en databasefil (874 kommandoer/s sekvensielt, 539 med idempotensnøkkel). Den slutter å være komfortabel når én filterverdi eier titusener av rader (50–95 ms for hver side), når en forelder har tusenvis av barn i et `has_many`-include (1,2 s ved 10 000 per forelder), når et view med tenant-policy over 1 million rader sorteres på noe annet enn `id` eller åpnes av en bruker som ser lite eller ingenting (0,4–1,1 s), eller når en cursor går dypt i et stort ufiltrert view (26–51 ms). I tillegg vokser `_srv_idempotency` og `_srv_outbox` med omtrent 0,7 GB per million kommandoer og må i dag ryddes for hånd. Samtidighet mot SQLite-adapteren ble bevisst ikke lasttestet (se også `sql-1`); for mer enn en håndfull samtidige brukere er PostgreSQL-adapteren veien som skalerte i målingene (4,0–4,4 tusen kommandoer/s ved 16 klienter), forutsatt at den får de samme indeks- og cursor-endringene. Rekkefølgen som gir neste størrelsesorden, er [PERF-5](#perf-5) (en forutsetning for [PERF-4](#perf-4)), [PERF-2](#perf-2), [PERF-1](#perf-1) og [PERF-3](#perf-3) (som bygger på de to foregående), deretter [PERF-4](#perf-4), [PERF-6](#perf-6) og [PERF-7](#perf-7).

<a name="perf-1"></a>

### PERF-1: Ingen indeks dekker filter pluss sortering; hver side sorterer alle rader bak filteret

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Målt i ytelseseksperimentet
- **Funn:** –; se også `sql-11`
- **Sted:** `packages/srv-spec/src/desugar.ts:262-347`, `packages/srv-sql/src/ddl.ts:379-389`, `packages/srv-sql/src/guarded-cte.ts:197-203`

**Hva er galt.** `desugarService` lager bare enkeltkolonneindekser for fremmednøkler (`desugar.ts:285-287`, `306-308` og `325-327`) pluss de indeksene utvikleren selv deklarerer, og `generateDDL` skriver ut nøyaktig disse. Et view med likhetsfilter og sortering blir til `WHERE "project_id" = ? ORDER BY <sortering> NULLS LAST, "id" ASC LIMIT ?`. Databasen finner radene gjennom fremmednøkkelindeksen, men må lese og sortere alle rader som treffer filteret for å levere 50 av dem. Kostnaden per side følger derfor antall rader bak filteret og ikke sidestørrelsen, og det gjelder alle sorteringskolonner, også standardsorteringen på `id`.

**Når det slår til.** Når én filterverdi eier mange rader: et prosjekt med titusener av oppgaver, en bruker med tusenvis av tildelte oppgaver, en tenant med mange overføringer. Det merkes ikke når filteret snevrer inn til noen tusen rader (2,4 ms ved ca. 950 rader, 4,8 ms ved 5 000). På PostgreSQL slår en variant til også for små grupper: med standardsortering på `id` velger planleggeren å gå primærnøkkelen og filtrere underveis, og da må den lese hele tabellen når gruppen har færre rader enn `LIMIT`.

**Bevis.** `EXPLAIN QUERY PLAN` for `projectTasks` viser for alle sorteringer `SEARCH _t USING INDEX idx_task_project_id (project_id=?)` fulgt av `USE TEMP B-TREE FOR ORDER BY`. Et prosjekt med 50 000 oppgaver i en tabell med 1 million rader kostet 51–55 ms per side for `id`, `status` og `created_at asc` på alle sidedybder og 95 ms for `created_at desc` på de første sidene; `myAssignedTasks` med 5 000 tildelte rader kostet 4,8 ms. Etter `CREATE INDEX` på `(project_id, created_at, id)` i en kopi svarte den samme routeren på side 1 på 0,69 ms. PostgreSQL 16 brukte 134,6 ms på et prosjekt med 10 oppgaver (`Index Scan using task_pkey`, `Rows Removed by Filter: 1020600`) og 0,21 ms med en indeks på `(project_id, id)`. `listTransfers` med filter på `organization_id` ved 1 million rader kostet 15,5 ms (sortert på `id`) og 29,5 ms (`created_at desc`), mot 0,16 ms for samme spørring som direkte SQL med indeks på `(organization_id, created_at, id)`. Reproduksjon av planen (lagre som `repro.mjs` i repo-roten og kjør `node repro.mjs` derfra etter `pnpm -r build`):

```js
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { compileViewQuery } from "./packages/srv-sql/dist/index.js";
const spec = JSON.parse(readFileSync("examples/taskhub/dist/srv.json", "utf8"));
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("examples/taskhub/gen/schema.sqlite.sql", "utf8"));
const actor = { id: "u-member", role: "member", kind: "user" };
const req = { params: { project_id: "p-1" }, sort_by: [{ field: "created_at", dir: "asc" }] };
const q = compileViewQuery(spec, "projectTasks", req, actor, "sqlite");
const plan = () => db.prepare("EXPLAIN QUERY PLAN " + q.sql).all(...q.params).map((r) => r.detail);
console.log(plan()); // SEARCH ... idx_task_project_id (project_id=?) + USE TEMP B-TREE FOR ORDER BY
db.exec("CREATE INDEX x ON task (project_id, created_at, id)");
console.log(plan()); // SEARCH _t USING INDEX x (project_id=?)
```

**Forslag til endring.** Endringen er formatnøytral: `dist/srv.json` blir uendret, og bare de tre skjemafilene i `gen/` og skjemaet som er bygd inn i `gen/testing.ts`, får flere `CREATE INDEX`-setninger.
1. Legg en ny eksportert funksjon `deriveViewIndexes(spec)` i `packages/srv-sql/src/ddl.ts` (skissen under). For hvert view: prefiks er feltene i `view.where` med `op: "eq"` uten `optional`, pluss kolonnen i `view.row_scope` når den er nøyaktig én `eq` mellom `row.<kolonne>` og `actor.id` eller en parameter og `forbid` er tom (for eksempel `allow.owner("assignee_id")`). For hver kolonne i `view.sort_by` og for `id` legges `(prefiks..., sorteringskolonne, id)` til.
2. Hopp over sorteringskolonner som er nullable eller har feltpolicy: kolonner med feltpolicy er `CASE`-uttrykk i `"_guarded"` og kan ikke bruke en indeks, og for nullable kolonner beholder [PERF-2](#perf-2) `NULLS LAST` og `OR ... IS NULL`. Hopp også over view der en prefikskolonne har feltpolicy, er `unique` eller er `id` (høyst én rad), og kombinasjonen tomt prefiks pluss unik sorteringskolonne.
3. For hvert `has_many`-include, også nestede, legges `(foreign_key, sort_by-feltene, id)` til på målentiteten; det er indeksen [PERF-3](#perf-3) trenger. Hopp over includet når et sorteringsfelt er nullable eller har feltpolicy; fremmednøkkelen har allerede sin enkeltkolonneindeks.
4. I `generateDDL` (`ddl.ts:379-389`): skriv ut de avledede indeksene etter løkken over `ent.indexes`, med samme navneskjema (`idx_<tabell>_<kolonner>`). Utelat en avledet indeks når en deklarert eller en lengre avledet indeks begynner med de samme kolonnene. Blir navnet lengre enn 63 tegn (PostgreSQLs grense), kortes det til 54 tegn pluss understrek og en hash på 8 heksadesimale tegn; det lengste nye navnet i eksemplene er 50 tegn.
5. Regenerer alle eksemplene med `srv gen`. Eksisterende databaser får indeksene neste gang skjemaet kjøres, fordi setningene er `CREATE INDEX IF NOT EXISTS`; i utprøvingen tok første oppstart mot en eksisterende taskhub-fil med 200 000 oppgaver 0,63 s for de fire nye indeksene og under 1 ms deretter.
6. Formatnøytralt alternativ for den som ikke vil ha automatiske indekser: la `validateSpec` gi en advarsel (`warn(...)`, `packages/srv-format/src/validate.ts:155`) når et view har et påkrevd likhetsfilter og en sorteringskolonne uten indeks med det prefikset. Uten kodeendring kan utvikleren allerede i dag skrive `indexes: [{ fields: ["project_id", "created_at", "id"] }]` på entiteten.

Kostnaden er flere indekser å vedlikeholde ved skriving. Regelen gir 4 nye indekser for taskhub, 15 for ledger-vault, clinic-care og campus-lms, 20 for marketplace-hub, 24 for fleet-dispatch og 48 for nexus-erp, høyst 5 per tabell. I utprøvingen falt `createTask` gjennom routeren mot en `:memory:`-database fra 6 307–6 398 til 4 898–5 180 kommandoer/s (p50 fra 0,12 til 0,16 ms), og taskhub-filen med 200 000 oppgaver vokste fra 109,6 til 181,9 MB. På PostgreSQL 16 gikk side 1 i et prosjekt med 50 000 oppgaver, sortert `created_at asc`, fra 10,4 til 0,44 ms med de avledede indeksene alene, mens `created_at desc` og `status desc` ble stående på 12 ms til [PERF-2](#perf-2) også var inne (0,36–0,40 ms).

```ts
// packages/srv-sql/src/ddl.ts
export function deriveViewIndexes(spec: SrvSpec): Map<string, string[][]> {
  const out = new Map<string, string[][]>();
  const add = (entityName: string, cols: string[]) => {
    const uniq = [...new Set(cols)];
    if (uniq.length === 1) return; // (id) alene er primærnøkkelen
    const list = out.get(entityName) ?? [];
    if (!list.some((c) => c.join(",") === uniq.join(","))) list.push(uniq);
    out.set(entityName, list);
  };
  const sortable = (ent: EntityDef, col: string) =>
    col === "id" ||
    (!!ent.fields[col] && !ent.fields[col]!.nullable && !(col in (ent.visibility.fields ?? {})));
  for (const viewName of Object.keys(spec.views).sort()) {
    const view = spec.views[viewName]!;
    const ent = spec.entities[view.from]!;
    addIncludeIndexes(spec, ent, view.include, sortable, add); // punkt 3, rekursivt
    const prefix = [
      ...(view.where ?? []).filter((w) => w.op === "eq" && !w.optional).map((w) => w.field),
      ...rowScopeEqualityColumns(view.row_scope), // eq(row.x, actor.id eller param.y), ellers []
    ];
    const guarded = ent.visibility.fields ?? {};
    if (prefix.some((p) => p === "id" || ent.fields[p]?.unique || p in guarded)) continue;
    for (const sortCol of new Set([...(view.sort_by ?? []), "id"])) {
      if (!sortable(ent, sortCol)) continue;
      if (prefix.length === 0 && ent.fields[sortCol]?.unique) continue;
      add(view.from, [...prefix, sortCol, "id"]);
    }
  }
  return out;
}
```

**Regresjonstest.** `packages/srv-sql/test/sql.test.ts`: bygg en spec med et view som har `where` på `project_id` og `sort_by: ["created_at"]`, og kontroller at `generateDDL(spec, "sqlite")` og `generateDDL(spec, "postgres")` inneholder `CREATE INDEX IF NOT EXISTS "idx_task_project_id_created_at_id"`. Last DDL-en inn i `createSqliteAdapter(":memory:")`, kompiler viewet med `compileViewQuery`, kjør `EXPLAIN QUERY PLAN` gjennom `db.query` og kontroller at ingen `detail`-rad inneholder `USE TEMP B-TREE`. Legg til en test med et `has_many`-include med `sort_by` som forventer indeksen `(foreign_key, sorteringsfelt, id)` på målentiteten, og en som bekrefter at `generateDDL` gir identisk tekst ved to kall.

**Utprøvd.** Ja, i en kopi av repoet: `deriveViewIndexes` og navnefunksjonen lagt inn i `ddl.ts` (93 nye linjer) oppå [PERF-2](#perf-2), [PERF-5](#perf-5) og [PERF-6](#perf-6), og alle eksemplene regenerert (28 genererte filer endret: de tre skjemafilene og `gen/testing.ts` i hvert eksempel); `projectTasks` i et prosjekt med 50 000 av 200 000 oppgaver gikk fra 22–30 ms per side med dagens kode til 0,50–0,63 ms på side 1, 500 og 1 000 gjennom den genererte appen, og en gjennomgang av alle 1 000 sidene fra 24–45 s til 0,7–0,9 s; 88 av 88 tester grønne, `pnpm lint` uten merknader, og `srv test-auth` ga treff mot alle sju snapshot.

<a name="perf-2"></a>

### PERF-2: Cursor-predikatet `(col > ? OR col IS NULL)` hindrer indeksoppslag; dype sider blir lineære

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Målt i ytelseseksperimentet
- **Funn:** –; se også `sql-11`, `sql-17`
- **Sted:** `packages/srv-sql/src/guarded-cte.ts:211-245` (`buildCursorCondition`, linje 240), `packages/srv-sql/src/guarded-cte.ts:197-203` og `492-498` (`ORDER BY`)

**Hva er galt.** `buildCursorCondition` skriver hvert trinn i cursoren som `("col" > ? OR "col" IS NULL)`, også for kolonner som aldri kan være `NULL`, som `id` og `created_at`. `OR ... IS NULL` gjør at databasen ikke kan hoppe rett til cursor-posisjonen i indeksen; den går indeksen fra starten og filtrerer bort alt som ligger foran cursoren. I tillegg får hver sorteringsnøkkel `NULLS LAST`, og knuteløseren `"id"` er alltid `ASC`. Ved synkende sortering finnes det dermed ingen indeksretning som passer `created_at DESC NULLS LAST, id ASC`, så databasen sorterer selv når en passende sammensatt indeks finnes.

**Når det slår til.** Når noen blar dypt i et stort view: eksport- og synkroniseringsjobber som går gjennom alt, eller «siste side» i et administrasjonsgrensesnitt. Kostnaden vokser lineært med antall rader foran cursoren, så en full gjennomgang blir kvadratisk. De første sidene er upåvirket (0,39 ms på side 1 ved 1 million rader). I view med filter skjules problemet av [PERF-1](#perf-1) inntil den er rettet; etter det er det cursoren og sorteringsretningen som avgjør kostnaden.

**Bevis.** `adminTaskAudit` ved 1 million rader: 0,39 ms på side 1, 5,1 ms etter 100 000 rader, 25,7 ms etter 500 000 og 50,9 ms etter 990 000, med planen `SCAN _t USING INDEX sqlite_autoindex_task_1` hele veien. Samme setning med `"id" > ?` alene: 0,096 ms, plan `SEARCH _t USING INDEX sqlite_autoindex_task_1 (id>?)`. PostgreSQL: `Filter: ((id > '...') OR (id IS NULL))`, `Rows Removed by Filter: 500001`, 62,8 ms; `id`-sortert blaing i prosjektet med 50 000 oppgaver gikk fra 0,75 ms (side 1) til 46,8 ms (side 500). Med en sammensatt indeks som i [PERF-1](#perf-1) på plass vokste sidene fortsatt fra 0,69 ms (side 1) til 2,6 ms (side 500) og 4,4 ms (side 1 000); som direkte SQL på side 500 tok det genererte predikatet 1,95 ms og en radverdisammenligning `(created_at, id) > (?, ?)` på samme indeks 0,075 ms. På PostgreSQL ble `created_at desc` stående på 53 ms også med indeksen. Utprøvingen viste to ting til. Det er ikke nok å fjerne `OR ... IS NULL` fra dagens OR-form når det er to nøkler: på side 500 tok den formen 1,94 ms mot 1,93 ms for dagens predikat, fordi planen fortsatt bare søker på `project_id`, mens radverdiformen ga `SEARCH ... (project_id=? AND (created_at,id)>(?,?))` og 0,09 ms. Og `status desc` kostet 31 ms på side 1 selv med indeksen `(project_id, status, id)`, fordi `"status" DESC NULLS LAST, "id" ASC` ikke kan leses rett ut av indeksen (`USE TEMP B-TREE FOR LAST TERM OF ORDER BY`). Reproduksjon av planen (lagre som `repro.mjs` i repo-roten og kjør `node repro.mjs` derfra etter `pnpm -r build`):

```js
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { compileViewQuery } from "./packages/srv-sql/dist/index.js";
const spec = JSON.parse(readFileSync("examples/taskhub/dist/srv.json", "utf8"));
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("examples/taskhub/gen/schema.sqlite.sql", "utf8"));
const cursor = Buffer.from(JSON.stringify({ s: ["x"], id: "x" })).toString("base64url");
const actor = { id: "u-admin", role: "admin", kind: "user" };
const q = compileViewQuery(spec, "adminTaskAudit", { cursor }, actor, "sqlite");
const plan = (sql) => db.prepare("EXPLAIN QUERY PLAN " + sql).all(...q.params).map((r) => r.detail);
console.log(plan(q.sql)); // SCAN _t USING INDEX sqlite_autoindex_task_1
console.log(plan(q.sql.replace(' OR "id" IS NULL', ""))); // SEARCH ... (id>?)
```

**Forslag til endring.** Endringen ligger i `packages/srv-sql/src/guarded-cte.ts` og er formatnøytral; innholdet i cursoren (`{ s, id }`) er uendret.
1. Ny hjelpefunksjon `isNotNullColumn(entity, field)`: sann for `id` og for felt uten `nullable` som heller ikke har en feltpolicy i `entity.visibility.fields` (beskyttede kolonner er `CASE ... ELSE NULL` i `"_guarded"`).
2. Ny hjelpefunksjon `normalizeSort(entity, sortFields)` som returnerer nøklene med `notNull`-flagg og legger til `id` med samme retning som første sorteringsfelt når `id` mangler, og `buildOrderBy(keys)` som skriver `NULLS LAST` bare for nøkler som kan være `NULL`. Bruk dem i `compileGuardedSelect` (linje 197-203), i `belongs_to`-grenen og i `has_many`-grenen i `resolveIncludes` (linje 492-498).
3. Skriv om `buildCursorCondition` til å ta de normaliserte nøklene. Når alle nøklene er `notNull`, har samme retning og cursoren ikke har `null`-verdier: skriv én radverdisammenligning, `("created_at", "id") > (?, ?)`, med `<` ved synkende sortering og `"id" > ?` når `id` er eneste nøkkel. Radverdier støttes av både SQLite og PostgreSQL.
4. Ellers (blandet retning eller nullable nøkler): behold dagens OR-form, men uten `OR col IS NULL` for `notNull`-nøkler, og legg en ledende grense foran når første nøkkel er `notNull`: `("a" >= ? AND (<OR-formen>))`, med `<=` ved synkende sortering. Verdien til grensen må legges i `ParamCollector` før OR-grenene bygges, fordi plassholderne er posisjonelle på SQLite. I utprøvingen ga denne formen `SEARCH ... (project_id=? AND created_at>?)` og 0,12 ms på side 500, mot 1,98 ms for samme forespørsel med dagens kompilator.
5. `compileViewQuery` har `entity` tilgjengelig (linje 256) og sender de normaliserte nøklene videre til `compileGuardedSelect` og `buildCursorCondition`.
6. Valgfritt og ikke med i utprøvingen, i `packages/srv-sql/src/ddl.ts:324-328`: skriv `PRIMARY KEY NOT NULL` for SQLite, slik at antakelsen i punkt 1 også håndheves av databasen i nye databaser (se `sql-17`), og regenerer alle eksemplene med `srv gen`.

Synlig konsekvens: ved synkende sortering kommer rader med lik sorteringsverdi nå i synkende `id`-rekkefølge, også barna i et `has_many`-include. En cursor som er utstedt før oppgraderingen for et synkende sortert view, kan hoppe over eller gjenta slike rader én gang. Ingen av repoets tester måtte endres.

```ts
// packages/srv-sql/src/guarded-cte.ts
interface SortKey { field: string; dir: "asc" | "desc"; notNull: boolean }

function normalizeSort(entity: EntityDef, sortFields: Array<{ field: string; dir: "asc" | "desc" }>): SortKey[] {
  const keys = sortFields.map((s) => ({ ...s, notNull: isNotNullColumn(entity, s.field) }));
  if (!keys.some((k) => k.field === "id")) {
    keys.push({ field: "id", dir: keys[0]?.dir ?? "asc", notNull: true });
  }
  return keys;
}

function buildCursorCondition(keys: SortKey[], cursor: CursorPayload, collector: ParamCollector): string {
  const values = keys.length === cursor.s.length ? cursor.s : [...cursor.s, cursor.id];
  if (values.length !== keys.length) throw new Error("Invalid pagination cursor.");
  const isNull = (v: unknown) => v === null || v === undefined;
  const first = keys[0]!;
  if (keys.every((k) => k.notNull && k.dir === first.dir) && !values.some(isNull)) {
    const cmp = first.dir === "desc" ? "<" : ">";
    const cols = keys.map((k) => quoteIdent(k.field));
    const phs = values.map((v) => collector.add(v));
    return keys.length === 1 ? `${cols[0]} ${cmp} ${phs[0]}` : `(${cols.join(", ")}) ${cmp} (${phs.join(", ")})`;
  }
  // Punkt 4: grensen legges i samleren før OR-grenene.
  const bound =
    first.notNull && !isNull(values[0])
      ? `${quoteIdent(first.field)} ${first.dir === "desc" ? "<=" : ">="} ${collector.add(values[0])}`
      : null;
  const expanded = buildExpandedCursorCondition(keys, values, collector); // dagens løkke, uten IS NULL for notNull
  return bound ? `(${bound} AND ${expanded})` : expanded;
}
```

**Regresjonstest.** `packages/srv-sql/test/sql.test.ts`: (a) kompiler `adminTaskAudit` med en cursor og kontroller at SQL-en ikke inneholder `"id" IS NULL`, og at `EXPLAIN QUERY PLAN` gjennom `createSqliteAdapter(":memory:")` gir en rad som inneholder `(id>?)` og ingen som begynner med `SCAN`. (b) Sett inn 25 rader med like verdier og `NULL`-verdier i sorteringskolonnen, bla gjennom med sidestørrelse 3 for stigende og synkende sortering på både en `NOT NULL`-kolonne og en nullable kolonne, og kontroller at de sammensatte sidene er identiske med én spørring uten cursor (ingen duplikater, ingen manglende rader). (c) Kontroller at en cursor med feil antall verdier gir feilen `Invalid pagination cursor.`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 til 5 i `guarded-cte.ts` (71 linjer inn, 35 ut) oppå [PERF-5](#perf-5) og [PERF-6](#perf-6); `adminTaskAudit` med cursor etter 190 000 av 200 000 rader gikk fra 9,2 til 0,25 ms med planen `SEARCH ... (id>?)`, med sammensatte indekser som i [PERF-1](#perf-1) lå alle fem sorteringer av `projectTasks` på 0,35–0,51 ms på side 1, 500 og 1 000 (før: opptil 4,8 ms på side 1 000 og 31 ms for `status desc`), PostgreSQL 16 ga `Index Scan Backward` med `ROW(created_at, id) < ROW(...)` som indeksbetingelse og 0,38 ms på side 500, og sidene satt sammen var identiske med én spørring uten cursor for 172 kombinasjoner av view, aktør og sortering i ledger-vault (med `NULL` og like verdier i sorteringskolonnen) og 33 i taskhub; 88 av 88 tester grønne, regenerering endret ingen genererte filer, og `srv test-auth` ga treff mot alle sju snapshot.

<a name="perf-3"></a>

### PERF-3: `has_many`-include rangerer alle barn; grensen per forelder begrenser ikke arbeidet

- **Alvorlighet:** høy · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Målt i ytelseseksperimentet
- **Funn:** –; se også `sql-14`
- **Sted:** `packages/srv-sql/src/guarded-cte.ts:449-505` (`has_many`-grenen i `resolveIncludes`, SQL-en på linje 500)

**Hva er galt.** Et `has_many`-include hentes med én setning som beregner `ROW_NUMBER() OVER (PARTITION BY <fk> ORDER BY ...)` over alle barn til alle foreldrene på siden og deretter beholder `__srv_rn <= limit`. Vindusfunksjonen må lese og sortere hvert eneste barn for å returnere for eksempel 10 per forelder. Kostnaden følger derfor det totale antallet barn, omtrent 2,4 mikrosekunder per barnerad, og `limit` på includet begrenser bare svaret, ikke arbeidet.

**Når det slår til.** Når foreldre har tusenvis av barn: posteringslinjer per bilag, hendelser per sak, linjer per ordre. Det merkes ikke ved opptil rundt 100 barn per forelder (9 ms for en side med 50 foreldre).

**Bevis.** `listJournalEntries` i ledger-vault med include `lines` (grense 10) og 50 foreldre: 1,0 ms med 1 barn hver, 9,2 ms med 100 og 1 224 ms p50 (1 314 ms p95) med 10 000; `has_many`-setningen alene tok 1 197 ms for 500 returnerte rader. En indeks på `(journal_entry_id, direction, id)` alene hjalp ikke (1 199 ms gjennom routeren). En håndskrevet topp-N per forelder med den indeksen returnerte de samme 500 radene på 0,85 ms. I utprøvingen (50 foreldre med 2 000 barn hver) tok viewet 216 ms med dagens kompilator, 210 ms med indeksen fra [PERF-1](#perf-1) alene, 121 ms med den nye setningen uten indeksen og 2,3 ms med begge, med identisk svar i alle fire tilfellene. Reproduksjon av planen (lagre som `repro.mjs` i repo-roten og kjør `node repro.mjs` derfra etter `pnpm -r build`):

```js
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { executeViewQuery } from "./packages/srv-sql/dist/index.js";
const spec = JSON.parse(readFileSync("examples/ledger-vault/dist/srv.json", "utf8"));
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("examples/ledger-vault/gen/schema.sqlite.sql", "utf8") + "PRAGMA foreign_keys = OFF;");
db.exec("INSERT INTO journal_entry VALUES ('j1', 't', 't', 1, 'u', 'o', 'x', 'r', 'd', 't')");
const seen = [];
const exec = { dialect: "sqlite", query: async (sql, p = []) => (seen.push([sql, p]), db.prepare(sql).all(...p)) };
await executeViewQuery(exec, spec, "listJournalEntries", {}, { id: "u", role: "admin", kind: "user" });
const [sql, p] = seen.find(([s]) => s.includes("ROW_NUMBER()"));
console.log(db.prepare("EXPLAIN QUERY PLAN " + sql).all(...p).map((r) => r.detail));
// CO-ROUTINE _ranked ... USE TEMP B-TREE FOR LAST 2 TERMS OF ORDER BY ... SCAN _ranked
```

**Forslag til endring.** Endringen ligger i `resolveIncludes` i `packages/srv-sql/src/guarded-cte.ts` og er formatnøytral. Diffen under er mot koden etter [PERF-2](#perf-2), fordi den bruker `normalizeSort` og `buildOrderBy` derfra.
1. Erstatt setningen på linje 500 med topp-N per forelder. Foreldre-id-ene sendes som én JSON-parameter (`collector.add(JSON.stringify(parentIds))`) i stedet for én parameter per forelder; setningen får da 2–3 parametere i stedet for 52 for en side med 50 foreldre, og taket på antall bundne parametere gjelder ikke lenger foreldrelisten (se `sql-14`).
2. SQLite: gå ut fra `json_each(?)` og hent for hver forelder de `limit` første id-ene fra `"_guarded"`. Radpolicyen ligger fortsatt i `"_guarded"`, så grensen teller bare synlige barn, som i dag.
3. PostgreSQL: `json_array_elements_text(...)` med `CROSS JOIN LATERAL` og `LIMIT` per forelder. På PostgreSQL 16 i utprøvingen (50 foreldre med 2 000 barn hver) gikk viewet fra 96 til 2,7 ms med indeksen fra [PERF-1](#perf-1) og til 76–80 ms uten den, med identisk svar; planen er `Nested Loop` med `Limit` kjørt 50 ganger i stedet for `WindowAgg` over 100 000 rader.
4. Gi `buildOrderBy` en valgfri `alias`-parameter og kvalifiser sorteringskolonnene, siden `"_p"` har en kolonne som heter `value`, og `"_guarded"` brukes to ganger i SQLite-formen.
5. Indeksen `(foreign_key, sort_by-feltene, id)` kommer fra `deriveViewIndexes` i [PERF-1](#perf-1). Uten den er den nye formen raskere enn dagens, men ikke begrenset av `limit`.
6. Grupperingen etter fremmednøkkel på linje 521-541 står uendret; radene kommer fortsatt sortert. Oppdater kommentaren i `packages/srv-sql/test/sql.test.ts:454`, som nevner `ROW_NUMBER()`.

```diff
--- a/packages/srv-sql/src/guarded-cte.ts
+++ b/packages/srv-sql/src/guarded-cte.ts
@@ -230,9 +230,13 @@ function normalizeSort(
   return keys;
 }
 
-function buildOrderBy(keys: SortKey[]): string {
+function buildOrderBy(keys: SortKey[], alias?: string): string {
+  const prefix = alias ? `${quoteIdent(alias)}.` : "";
   return keys
-    .map((k) => `${quoteIdent(k.field)} ${k.dir.toUpperCase()}${k.notNull ? "" : " NULLS LAST"}`)
+    .map(
+      (k) =>
+        `${prefix}${quoteIdent(k.field)} ${k.dir.toUpperCase()}${k.notNull ? "" : " NULLS LAST"}`,
+    )
     .join(", ");
 }
 
@@ -532,11 +536,35 @@ async function resolveIncludes(
         null,
         collector,
       );
+      // Top-N per parent: one LIMITed lookup per parent instead of ranking every child.
+      // The parent ids travel as one JSON parameter.
       const fkCol = quoteIdent(rel.foreign_key);
-      const fkPhs = parentIds.map((id) => collector.add(id)).join(", ");
-      const orderExpr = buildOrderBy(normalizeSort(targetEntity, sortFields));
+      const parentsPh = collector.add(JSON.stringify(parentIds));
       const limitPh = collector.add(perParentLimit);
-      const sql = `${cteSql}\nSELECT ${outerCols.join(", ")}\nFROM (\n  SELECT ${outerCols.join(", ")}, ROW_NUMBER() OVER (PARTITION BY ${fkCol} ORDER BY ${orderExpr}) AS "__srv_rn"\n  FROM "_guarded"\n  WHERE ${fkCol} IN (${fkPhs})\n) "_ranked"\nWHERE "_ranked"."__srv_rn" <= ${limitPh}\nORDER BY ${orderExpr}`;
+      const sortKeys = normalizeSort(targetEntity, sortFields);
+      const sqlLines =
+        db.dialect === "postgres"
+          ? [
+              `SELECT "_c".*`,
+              `FROM json_array_elements_text(CAST(${parentsPh} AS json)) AS "_p"("value")`,
+              `CROSS JOIN LATERAL (`,
+              `  SELECT ${outerCols.join(", ")} FROM "_guarded"`,
+              `  WHERE ${fkCol} = CAST("_p"."value" AS UUID)`,
+              `  ORDER BY ${buildOrderBy(sortKeys)} LIMIT ${limitPh}`,
+              `) "_c"`,
+              `ORDER BY ${buildOrderBy(sortKeys, "_c")}`,
+            ]
+          : [
+              `SELECT ${outerCols.map((col) => `"_guarded".${col}`).join(", ")}`,
+              `FROM json_each(${parentsPh}) "_p"`,
+              `JOIN "_guarded" ON "_guarded"."id" IN (`,
+              `  SELECT "_c"."id" FROM "_guarded" "_c"`,
+              `  WHERE "_c".${fkCol} = "_p"."value"`,
+              `  ORDER BY ${buildOrderBy(sortKeys, "_c")} LIMIT ${limitPh}`,
+              `)`,
+              `ORDER BY ${buildOrderBy(sortKeys, "_guarded")}`,
+            ];
+      const sql = [cteSql, ...sqlLines].join("\n");
       const targetRawRows = await db.query<Record<string, unknown>>(sql, collector.values);
       const protSet = new Set(protectedFields);
       const targetMatRows = targetRawRows.map((tr) =>
```

**Regresjonstest.** `packages/srv-sql/test/sql.test.ts`: opprett 3 foreldre med 200 barn hver i `createSqliteAdapter(":memory:")`, definer et view med `has_many`-include med `limit: 2` og `sort_by`, og kontroller at hvert forelderobjekt får nøyaktig de to første barna etter en fasit beregnet i JavaScript. Kjør det samme med en radpolicy som skjuler de to første barna for aktøren, og kontroller at grensen fylles med de neste synlige. Bruk en `DbExecutor` som tar opp SQL-en, og kontroller at ingen setning inneholder `ROW_NUMBER()`, og at `EXPLAIN QUERY PLAN` for include-setningen ikke har noen rad med `CO-ROUTINE`. Den eksisterende testen av grensen per forelder (rundt linje 454) består uendret.

**Utprøvd.** Ja, i en kopi av repoet: diffen over lagt oppå [PERF-1](#perf-1) og [PERF-2](#perf-2); `listJournalEntries` med 50 foreldre og 10 000 barn hver (kopi av eksperimentets database, med indeksene fra [PERF-1](#perf-1)) gikk fra 1 328 til 2,3 ms med identisk svar, og på PostgreSQL 16 med 2 000 barn per forelder fra 96 til 2,7 ms; 88 av 88 tester grønne, `pnpm lint` uten merknader, regenerering endret ingen genererte filer, og `srv test-auth` ga treff mot alle sju snapshot.

<a name="perf-4"></a>

### PERF-4: Radpolicy med `exists` over medlemskap evalueres per rad, ikke fra aktørens medlemskap

- **Alvorlighet:** høy · **Omfang:** L · **Endrer formatet:** nei
- **Status:** Målt i ytelseseksperimentet
- **Funn:** –
- **Sted:** `packages/srv-sql/src/expr.ts:264-317` (`exists` i `compileExpr`), `packages/srv-sql/src/expr.ts:326-344` (`compilePolicy`), `packages/srv-sql/src/guarded-cte.ts:661-707` (`executeViewQuery`)

**Hva er galt.** En tenant-policy som `e.exists("organization.memberships", "m", ...)` kompileres til en korrelert `EXISTS` med en join mot mellomtabellen, bak konstante ledd: `((1 = 0) OR (1 = 0) OR EXISTS (SELECT 1 FROM "organization" "_h1" JOIN "org_membership" "m" ON ... WHERE "_h1"."id" = "_t"."organization_id" AND ("m"."user_id" = ?)))`. Databasen leser hovedtabellen rad for rad og kjører delspørringen for hver rad. Selve oppslaget er indeksstøttet (ca. 0,43 mikrosekunder per rad), så dette går bra så lenge den raskt finner nok synlige rader til en side. Den kan aldri gå motsatt vei, fra aktørens medlemskap til radene gjennom indeksen på tenant-kolonnen.

**Når det slår til.** Når aktøren ser få eller ingen rader (liten tenant, ingen medlemskap): hele tabellen leses før siden er full. Og når sorteringen krever alle synlige rader, for eksempel `created_at desc` uten passende indeks. Det slår ikke til når aktørens tenant eier en rimelig andel av radene og sorteringen er på `id` (3,8 ms ved 1 million rader for en tenant med 1 % av radene), og heller ikke på samme måte når forespørselen oppgir tenant-filteret (15,5 ms ved 1 million rader, der kostnaden er [PERF-1](#perf-1)).

**Bevis.** `listTransfers` ved 1 million overføringer: 442 ms p50 for et medlem av en tenant med 5 rader, 453 ms for en bruker uten medlemskap og 416 ms for `created_at desc`; ved 100 000 rader 44,7, 42,9 og 43,3 ms. Planen er `SCAN _t`, `CORRELATED SCALAR SUBQUERY 1`, `SEARCH m USING COVERING INDEX uidx_org_membership_organization_id_user_id (organization_id=? AND user_id=?)`, `SEARCH _h1 USING COVERING INDEX sqlite_autoindex_organization_1 (id=?)`. Skrevet om til `"_t"."organization_id" IN (SELECT organization_id FROM org_membership WHERE user_id = ?)` uten de konstante leddene: 0,047 ms for den lille tenanten og 23 ms for `created_at desc`, med planen `SEARCH _t USING INDEX idx_transfer_organization_id`; med de konstante leddene beholdt ble det fortsatt `SCAN` (129 ms). Den samme omskrivingen ble dårligere for et medlem av 10 tenanter sortert på `id` (fra 0,32 til 157 ms), og med medlemskapene slått opp først og ingen treff tok forespørselen 0,046 ms.

I utprøvingen ble de aktuelle formene kjørt som direkte SQL mot 100 000 overføringer, med indeksene `(organization_id, id)` og `(organization_id, created_at, id)` lagt til. Setningen er den kompilatoren genererer for `listTransfers` etter [PERF-5](#perf-5) (uten konstante ledd), med bare medlemskapspredikatet byttet ut; alle formene ga de samme radene (p50 i ms):

| Aktør (synlige rader) | Sortering | `EXISTS` som i dag | `EXISTS` uten mellomtabell | `IN (SELECT ...)` | Forhåndsoppslått tenant |
|---|---|---|---|---|---|
| Tenant med 5 rader | `id` | 42,5 | 36,9 | 0,08 | 0,07 |
| Én tenant (1 007) | `id` | 0,93 | 0,80 | 0,95 | 0,10 |
| Én tenant (1 007) | `created_at desc` | 40,1 | 21,0 | 1,79 | 0,10 |
| Ti tenanter (10 048) | `id` | 0,19 | 0,16 | 7,99 | – |
| Ti tenanter (10 048) | `created_at desc` | 50,8 | 29,5 | 9,10 | – |
| Ingen medlemskap | `id` | 42,3 | 36,7 | 0,08 | 0,06 |

Å fjerne de konstante leddene alene hjelper ikke `EXISTS`; den leser fortsatt hele tabellen. `IN (SELECT ...)` bruker enkeltkolonneindeksen og sorterer alle synlige rader, også når de sammensatte indeksene finnes, og er rundt 40 ganger tregere enn `EXISTS` for et medlem av ti tenanter sortert på `id`. Bare likhet mot én forhåndsoppslått verdi (`"organization_id" = ?`) lar planleggeren bruke den sammensatte indeksen til både filter og rekkefølge. Uten mellomtabellen bruker `EXISTS` 13 til 48 % kortere tid, men leser fortsatt hele tabellen. Reproduksjon av planen (lagre som `repro.mjs` i repo-roten og kjør `node repro.mjs` derfra etter `pnpm -r build`):

```js
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { compileViewQuery } from "./packages/srv-sql/dist/index.js";
const spec = JSON.parse(readFileSync("examples/ledger-vault/dist/srv.json", "utf8"));
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("examples/ledger-vault/gen/schema.sqlite.sql", "utf8"));
const actor = { id: "u-1", role: "treasurer", kind: "user" };
const q = compileViewQuery(spec, "listTransfers", {}, actor, "sqlite");
console.log(q.sql.split("\n").find((l) => l.includes("EXISTS")).trim());
console.log(db.prepare("EXPLAIN QUERY PLAN " + q.sql).all(...q.params).map((r) => r.detail));
// SCAN _t USING INDEX sqlite_autoindex_transfer_1, CORRELATED SCALAR SUBQUERY 1, SEARCH m ..., SEARCH _h1 ...
```

**Forslag til endring.** Alt ligger i `packages/srv-sql` og er formatnøytralt. Forslaget forutsetter [PERF-5](#perf-5) (konstante ledd) og bruker indeksene fra [PERF-1](#perf-1).
1. Liten og trygg del: i `exists`-grenen i `compileExpr` (`expr.ts:280-316`), når et `belongs_to`-hopp følges direkte av et `has_many`-hopp, hopp over mellomtabellen og koble barnetabellen rett mot fremmednøkkelen på raden: `EXISTS (SELECT 1 FROM "org_membership" "m" WHERE "m"."organization_id" = "_t"."organization_id" AND ("m"."user_id" = ?))`. Mellomaliasene (`_h1`) kan ikke refereres fra `where`-uttrykket, og fremmednøkkelen håndheves av skjemaet, så resultatet er det samme.
2. Ny eksportert funksjon `resolveActorScopes(db, spec, entity, policies, actor)` i `expr.ts`. Den finner `exists`-noder som (a) går fra basisraden, (b) har nøyaktig stien `belongs_to` fulgt av `has_many`, (c) har et `where`-uttrykk som bare bruker aliaset, `actor.*` og literaler, og (d) har en fremmednøkkelkolonne på basisraden som ikke er nullable (ellers gir `fk = ?` verdien `NULL` der `EXISTS` gir usant, og det endrer resultatet under `forbid`). For hver slik node kjøres `SELECT DISTINCT "m".<fk> FROM <tabell> "m" WHERE <where> LIMIT 2` én gang per forespørsel.
3. `ExprCompileContext` får et valgfritt felt `resolvedScopes: Map<ExprIR, { column: string; values: unknown[] }>`. I `exists`-grenen: ingen verdier gir den konstante usanne verdien (som [PERF-5](#perf-5) folder bort, slik at et view uten andre `permit`-ledd svarer uten å lese tabellen), én verdi gir `("_t"."organization_id" = ?)`, og to eller flere beholder `EXISTS`-formen fra punkt 1. Den siste gruppen er rask ved sortering på `id` og forblir treg ved andre sorteringer (29,5 ms i tabellen over).
4. `executeViewQuery` (`guarded-cte.ts:678`) kaller `resolveActorScopes` før `compileViewQuery` for radpolicyen, feltpolicyene og `row_scope`, og sender resultatet videre gjennom `compileGuardedCteParts`; `resolveIncludes` gjør det samme for målentitetene. `compileViewQuery` uten oppslag virker som før.
5. Utvid `deriveViewIndexes` fra [PERF-1](#perf-1): for entiteter med en slik policy brukes fremmednøkkelkolonnen som prefiks, slik at `(organization_id, sorteringskolonne, id)` finnes for hvert view på entiteten.
6. Midlertidig løsning uten kodeendring, i spec-en: gjør tenant-filteret påkrevd i viewet (fjern `optional` på `organization_id` i `where`) og deklarer `indexes: [{ fields: ["organization_id", "created_at", "id"] }]` på entiteten.

Medlemskapsoppslaget og hovedspørringen er to setninger uten felles transaksjon. Et medlemskap som fjernes mellom dem, gjelder da for den ene forespørselen, på samme måte som i dag mellom autentisering og spørring. Endringen skal ikke endre hva noen aktør ser: kjør `srv test-auth dist/srv.json --snapshot srv.auth-matrix.snap.json` for alle eksemplene og behandle ethvert avvik som en feil i endringen; snapshotene skal ikke oppdateres.

```ts
// packages/srv-sql/src/expr.ts, øverst i case "exists"
const scope = ctx.resolvedScopes?.get(node); // fylt av resolveActorScopes()
if (scope && scope.values.length === 0) return SQL_FALSE;
if (scope && scope.values.length === 1) {
  const base = quoteIdent(ctx.baseAlias ?? "_t");
  return `(${base}.${quoteIdent(scope.column)} = ${ctx.collector.add(scope.values[0])})`;
}
// ellers: dagens EXISTS, uten mellomtabellen (punkt 1)
```

**Regresjonstest.** `packages/srv-sql/test/sql.test.ts` med en spec som har `Organization`, `OrgMembership` og `Transfer` med radpolicyen over: (a) en aktør uten medlemskap får en tom side, og en `DbExecutor` som tar opp SQL-en, viser at ingen setning leser `"transfer"`; (b) en aktør med ett medlemskap gir SQL med `"organization_id" = ?` og uten `EXISTS`, og `EXPLAIN QUERY PLAN` viser `SEARCH` på den sammensatte indeksen uten `USE TEMP B-TREE`; (c) en aktør med to medlemskap gir `EXISTS` uten join mot `"organization"`; (d) for alle tre aktørene er de returnerte id-ene like en fasit beregnet i JavaScript fra testdataene. I tillegg skal `srv test-auth` mot de eksisterende snapshotene for ledger-vault og nexus-erp fortsatt gi treff.

**Utprøvd.** Nei: endringen er anslått til en dag eller mer og berører `expr.ts`, `guarded-cte.ts` og `ddl.ts`; bare SQL-formene er målt som direkte SQL (tabellen over).

<a name="perf-5"></a>

### PERF-5: Konstant usanne policyledd skrives ut som SQL og hindrer SQLite i å bruke indeks

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Målt i ytelseseksperimentet
- **Funn:** –
- **Sted:** `packages/srv-sql/src/expr.ts:104-123` og `129-168` (folding til `(1 = 0)` og `(1 = 1)`), `packages/srv-sql/src/expr.ts:180-187` (`and`, `or`, `not`), `packages/srv-sql/src/expr.ts:326-344` (`compilePolicy`), `packages/srv-sql/src/guarded-cte.ts:162`

**Hva er galt.** Sammenligninger mot aktørens rolle, type og id foldes ved kompilering til teksten `(1 = 0)` eller `(1 = 1)`. Det er riktig, og det er grunnen til at rollen ikke koster noe. Men `and`, `or` og `compilePolicy` setter leddene sammen uendret, så SQL-en blir for eksempel `((1 = 0) OR ("_t"."created_by_id" = ?))`. SQLite forenkler ikke en slik `OR` og velger å lese hele tabellen selv om det gjenværende predikatet har en indeks. PostgreSQL folder konstanten selv.

**Når det slår til.** Bare på SQLite, og bare når en policy er en `OR` mellom et rolleledd og et radpredikat med indeks, for en aktør som ikke har rollen. Formen `allow.any(allow.role(...), allow.owner(...))` finnes i spec-ene til campus-lms, clinic-care, fleet-dispatch og marketplace-hub. Det slår ikke til for aktører der alle ledd er konstante, eller når det gjenværende predikatet uansett mangler indeks.

**Bevis.** Direkte SQL mot `task` med 1 million rader (håndskrevet, ikke gjennom et generert view): `WHERE ((1 = 0) OR ("_t"."created_by_id" = ?)) ORDER BY id LIMIT 26` ga `SCAN _t USING INDEX sqlite_autoindex_task_1` og 67,5 ms for en oppretter med 62 rader, og 95,7 ms uten `ORDER BY`. Samme spørring uten konstanten ga `SEARCH _t USING INDEX idx_task_created_by_id (created_by_id=?)` og 0,026 ms. På PostgreSQL var forskjellen 0,21 mot 0,20 ms. I utprøvingen ble det samme målt gjennom et generert view, `listIncidents` i fleet-dispatch med 200 000 rader: for en sjåfør med 100 egne rader gikk viewet fra 4,6 til 0,25 ms og for en sjåfør uten rader fra 20,9 til 0,06 ms, `WHERE`-leddet gikk fra `((1 = 0) OR (1 = 0) OR ("_t"."reported_by_id" = ?))` til `("_t"."reported_by_id" = ?)` og planen fra `SCAN _t USING INDEX sqlite_autoindex_incident_report_1` til `SEARCH _t USING INDEX idx_incident_report_reported_by_id (reported_by_id=?)`, med identiske svar.

**Forslag til endring.** Endringen er formatnøytral og ligger i `packages/srv-sql/src/expr.ts`, `dialect.ts` og `guarded-cte.ts`.
1. Innfør konstantene `SQL_TRUE = "(1 = 1)"` og `SQL_FALSE = "(1 = 0)"` i `expr.ts` og bruk dem alle steder som i dag returnerer disse strengene.
2. Legg `mark()` (returnerer `this.values.length`) og `truncate(mark)` (setter `this.values.length = mark`) på `ParamCollector` i `dialect.ts`.
3. Nye hjelpefunksjoner `foldOr(parts, collector, mark)` og `foldAnd(parts, collector, mark)`. `foldOr` fjerner `SQL_FALSE`-operander, returnerer `SQL_FALSE` når ingen står igjen, og returnerer `SQL_TRUE` når en operand er `SQL_TRUE`; `foldAnd` er speilbildet. Bruk dem i `and`- og `or`-grenene i `compileExpr` (linje 180-185), og la `not` av en konstant gi den motsatte konstanten.
4. Viktig felle: når et uttrykk kortsluttes til en konstant, kan operander som faller bort, allerede ha lagt parametere i samleren. Taskhubs `Task`-policy gir i dag `((1 = 1) AND NOT ((1 = 0) AND ("_t"."status" = ?)))` for et medlem, og verdien `'archived'` er allerede registrert. Hver kortslutning må derfor kalle `truncate(mark)` med merket fra før operandene ble kompilert; ellers får setningen flere verdier enn plassholdere. Å fjerne nøytrale konstanter (`SQL_FALSE` i en `OR`, `SQL_TRUE` i en `AND`) krever ingen avkorting, fordi konstantgrenene aldri legger til parametere.
5. `compilePolicy` (linje 326-344): bruk `foldOr` på `permit` og `forbid` (skissen under).
6. `compileGuardedCteParts` (`guarded-cte.ts:162`): ta `collector.mark()` før radpolicyen kompileres, og sett sammen radpolicy og `row_scope` med `foldAnd`.
7. Valgfritt og ikke med i utprøvingen: når en feltpolicy kompileres til `SQL_TRUE`, skriv kolonnen direkte og `1 AS "__vis_<felt>"` i stedet for `CASE`, slik at en aktør som får se feltet, også kan sortere på det med indeks; og la `executeViewQuery` returnere en tom side uten å kalle `db.query` når radpolicyen er `SQL_FALSE`.

```ts
// packages/srv-sql/src/expr.ts
export const SQL_TRUE = "(1 = 1)";
export const SQL_FALSE = "(1 = 0)";

export function foldOr(parts: string[], collector: ParamCollector, mark: number): string {
  if (parts.includes(SQL_TRUE)) {
    collector.truncate(mark); // forkast parametere fra operandene som faller bort
    return SQL_TRUE;
  }
  const rest = parts.filter((p) => p !== SQL_FALSE);
  if (rest.length === 0) return SQL_FALSE;
  return rest.length === 1 ? rest[0]! : `(${rest.join(" OR ")})`;
}

export function compilePolicy(policy: PolicyBlock, ctx: ExprCompileContext): string {
  const mark = ctx.collector.mark();
  const permitSql = foldOr(policy.permit.map((p) => compileExpr(p, ctx)), ctx.collector, mark);
  if (permitSql === SQL_FALSE) return SQL_FALSE;
  const forbidMark = ctx.collector.mark();
  const forbidSql = foldOr(policy.forbid.map((f) => compileExpr(f, ctx)), ctx.collector, forbidMark);
  if (forbidSql === SQL_FALSE) return permitSql;
  if (forbidSql === SQL_TRUE) {
    ctx.collector.truncate(mark);
    return SQL_FALSE;
  }
  return permitSql === SQL_TRUE ? `(NOT ${forbidSql})` : `(${permitSql} AND NOT ${forbidSql})`;
}
```

Auth-matrisen skal være uendret etter denne endringen: kjør `srv test-auth dist/srv.json --snapshot srv.auth-matrix.snap.json` for alle eksemplene og behandle avvik som en feil; snapshotene skal ikke oppdateres.

**Regresjonstest.** `packages/srv-sql/test/sql.test.ts`: (a) `compilePolicy` for `allow.any(allow.role("admin"), allow.owner())` med en `member`-aktør gir nøyaktig `("_t"."created_by_id" = ?)` og én parameter; med en `admin`-aktør gir den `(1 = 1)` og null parametere. (b) Taskhubs `Task`-radpolicy for et medlem gir `(1 = 1)`, null parametere og ingen `status`-sammenligning. (c) Egenskapstest: for hvert eksempels `dist/srv.json`, hvert view og hver rolle skal antall `?` i `compileViewQuery(...).sql` være lik `params.length`, og setningen skal kunne forberedes mot skjemaet i en `:memory:`-database. (d) `EXPLAIN QUERY PLAN` for et view over en entitet med `allow.any(allow.role("admin"), allow.owner())` gir for et medlem `SEARCH` på indeksen `idx_<tabell>_created_by_id`.

**Utprøvd.** Ja, i en kopi av repoet: punkt 1 til 6 (82 linjer inn, 36 ut) oppå [PERF-6](#perf-6); `listIncidents` gikk fra 4,6 til 0,25 ms og fra 20,9 til 0,06 ms som beskrevet under Bevis, formen «konstant usann `OR` kolonnesammenligning» forsvant fra alle view som hadde den (16 view i de fire eksemplene), alle 1 122 kombinasjoner av view, rolle og aktørtype i de sju eksemplene hadde like mange plassholdere som parametere og lot seg forberede, og svarene fra gammel og ny kompilator var identiske for 243 kombinasjoner av view, aktør og sortering i taskhub og ledger-vault; 88 av 88 tester grønne, regenerering endret ingen genererte filer, og `srv test-auth` ga treff mot alle sju snapshot.

<a name="perf-6"></a>

### PERF-6: SQLite-adapteren bruker standard journalmodus, og en idempotensnøkkel koster en ekstra commit

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Målt i ytelseseksperimentet
- **Funn:** –; se også `runtime-6`, `sql-1`
- **Sted:** `packages/srv-sql/src/adapter.ts:52-54` (eneste pragma er `PRAGMA foreign_keys = ON`), `packages/srv-sql/src/adapter.ts:88`, `packages/srv-codegen/src/emit-router.ts:626-633` (idempotenskravet settes inn før transaksjonen som åpnes på linje 698)

**Hva er galt.** `createSqliteAdapter` åpner databasen uten å sette `journal_mode`, `synchronous` eller `busy_timeout`. En databasefil kjører dermed med rollback-journal og `synchronous=FULL`, og hver commit koster flere synkroniseringer mot disk. Kommandoer med `Idempotency-Key` betaler dette to ganger, fordi raden i `_srv_idempotency` settes inn som en egen automatisk commit før kommandoens transaksjon. Skrivelasten en databasefil tåler, blir derfor mye lavere enn det resten av kodeveien tillater.

**Når det slår til.** Ved skriving mot en databasefil. `:memory:`-databaser, som testene bruker, er ikke berørt, og lesing er ikke berørt. Tallene er målt på en disk montert `nobarrier`; på vanlig maskinvare er standardinnstillingene trolig tregere enn her.

**Bevis.** `createTask` mot en databasefil: 874 kommandoer/s uten og 539 med `Idempotency-Key`, mot 7 421 og 5 739 i minnet. Av en forespørsel på 1,06 ms gikk 0,727 ms til `BEGIN` og `COMMIT`, og innsettingen i `_srv_idempotency` kostet 0,643 ms som egen commit. Med `PRAGMA journal_mode=WAL` og `synchronous=NORMAL` på samme fil: 4 269 og 3 577 kommandoer/s, med 0,091 ms for commit og 0,046 ms for idempotenskravet. I utprøvingen (3 000 `createTask` gjennom routeren mot en fil med 10 000 oppgaver) ga dagens adapter 731 kommandoer/s uten og 488 med nøkkel, adapteren med diffen under 1 988 og 1 827 (WAL, `synchronous=FULL`), og 4 212 og 3 396 med `synchronous=NORMAL` i tillegg.

**Forslag til endring.** Endringen ligger i adapteren og er formatnøytral.
1. Gi `createSqliteAdapter` en andre parameter `options: SqliteAdapterOptions = {}` og sett `journal_mode = WAL` og `busy_timeout = 5000` som standard når `filename` ikke er `":memory:"` (diffen under).
2. Behold `synchronous = FULL` som standard og tilby `"normal"` som et eksplisitt valg. Med `NORMAL` kan de siste bekreftede kommandoene gå tapt ved strømbrudd (ikke ved krasj i prosessen), og `docs/API-DESIGN-RATIONALE.md:67` lover nøyaktig-én-gang-effekt gjennom krasj. WAL alene ga i utprøvingen 2,7 ganger så mange kommandoer per sekund uten nøkkel og 3,7 ganger så mange med.
3. La idempotenskravet stå utenfor transaksjonen. Med WAL koster den ekstra commiten lite, og å flytte kravet inn i transaksjonen endrer krasjsemantikken og hører sammen med `runtime-6`.
4. Dokumenter i `README.md` at en WAL-database består av tre filer mens den er åpen (`.db`, `.db-wal`, `.db-shm`), at sikkerhetskopi må tas med `VACUUM INTO` eller SQLites backup-API og ikke ved å kopiere filen, og at WAL ikke virker på nettverksfilsystemer. Legg `*.db-wal` og `*.db-shm` i `.gitignore`, som i dag bare dekker `*.db` og `*.sqlite-wal`/`*.sqlite-shm`.
5. Ingen endring trengs i eksemplenes `src/server.ts` eller i `STARTER_SERVER` (`packages/srv-cli/src/commands.ts:79-90`); de får standarden gjennom `createSqliteAdapter(dbPath)`. Gjør endringen sammen med rettingen av transaksjonshåndteringen i samme funksjon (se `sql-1`).

```diff
--- a/packages/srv-sql/src/adapter.ts
+++ b/packages/srv-sql/src/adapter.ts
@@ -45,13 +45,30 @@ function coerceSqliteParam(val: unknown): SQLInputValue {
   return JSON.stringify(val);
 }
 
+export interface SqliteAdapterOptions {
+  /** Journal mode for file databases. Default "wal". */
+  journalMode?: "wal" | "delete";
+  /** Default "full". "normal" can lose the last commits on power loss (not on process crash). */
+  synchronous?: "full" | "normal";
+  /** Milliseconds to wait for a lock held by another connection. Default 5000. */
+  busyTimeoutMs?: number;
+}
+
 /**
  * Creates a SQLite adapter backed by Node 24 built-in `node:sqlite`.
  * Zero external dependencies.
  */
-export function createSqliteAdapter(filename = ":memory:"): DbAdapter {
+export function createSqliteAdapter(
+  filename = ":memory:",
+  options: SqliteAdapterOptions = {},
+): DbAdapter {
   const db = new DatabaseSync(filename);
   db.exec("PRAGMA foreign_keys = ON;");
+  if (filename !== ":memory:") {
+    db.exec(`PRAGMA journal_mode = ${options.journalMode === "delete" ? "DELETE" : "WAL"};`);
+    db.exec(`PRAGMA synchronous = ${options.synchronous === "normal" ? "NORMAL" : "FULL"};`);
+    db.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.trunc(options.busyTimeoutMs ?? 5000))};`);
+  }
 
   const runQuery = async <T = Record<string, unknown>>(
     sql: string,
--- a/packages/srv-sql/src/index.ts
+++ b/packages/srv-sql/src/index.ts
@@ -7,6 +7,7 @@ export {
   generateUuidV7,
   type PgPoolLike,
   type PgQueryable,
+  type SqliteAdapterOptions,
 } from "./adapter.js";
 export { generateDDL } from "./ddl.js";
 export { ParamCollector, quoteIdent, type SqlDialect } from "./dialect.js";
```

**Regresjonstest.** `packages/srv-sql/test/sql.test.ts`: opprett en adapter mot en fil i en katalog fra `fs.mkdtempSync(path.join(os.tmpdir(), "srv-"))` og kontroller at `await db.query("PRAGMA journal_mode")` gir `wal`, at `PRAGMA synchronous` gir 2 og at `PRAGMA busy_timeout` gir 5000; med `{ synchronous: "normal" }` skal `synchronous` være 1, og med `{ journalMode: "delete" }` skal journalmodus være `delete`. En adapter mot `":memory:"` skal fortsatt gi `memory`. Slett katalogen i `afterEach`.

**Utprøvd.** Ja, i en kopi av repoet: diffen over; `createTask` mot en databasefil gikk fra 731 til 1 988 kommandoer/s uten nøkkel og fra 488 til 1 827 med, pragmaverdiene ble som regresjonstesten beskriver, og etter `close()` lå bare `.db`-filen igjen; 88 av 88 tester grønne, `pnpm lint` uten merknader, og regenerering endret ingen genererte filer.

<a name="perf-7"></a>

### PERF-7: `_srv_idempotency` og `_srv_outbox` vokser med ca. 730 byte per kommando og ryddes aldri

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Målt i ytelseseksperimentet
- **Funn:** –; se også `runtime-18`, `examples-16`, `runtime-5`
- **Sted:** `packages/srv-sql/src/ddl.ts:242-304` (tabellene, uten indeks på `expires_at` eller `processed_at`), `packages/srv-codegen/src/emit-router.ts:644-649` og `903-909` (de eneste slettingene), `packages/srv-codegen/src/emit-router.ts:822-827` (innsetting i `_srv_outbox`), `packages/srv-codegen/src/emit-testing.ts:259-262` (eneste leser av `_srv_outbox`)

**Hva er galt.** Hver kommando med `Idempotency-Key` etterlater en rad i `_srv_idempotency` med hele svaret, og hver hendelse etterlater en rad i `_srv_outbox`. Routeren sletter en idempotensrad bare når samme nøkkel brukes igjen etter utløp, eller når transaksjonen rulles tilbake. Ingenting leser eller markerer rader i `_srv_outbox` utenom testhjelperen `getOutbox()`. De to tabellene vokser derfor uten grense og blir raskt større enn applikasjonsdataene.

**Når det slår til.** I enhver app som kjører lenge med kommandoer som bruker idempotensnøkkel eller sender hendelser. Det er et lagrings- og sikkerhetskopiproblem, ikke et svartidsproblem: innenfor det målte området ble kommandoene ikke tregere.

**Bevis.** Etter 100 000 `createTask` med nøkkel: `_srv_idempotency` hadde 100 050 rader på 41,1 MB pluss 4,2 MB indeks, `_srv_outbox` 100 050 rader på 22,8 MB pluss 5,2 MB indeks, og databasefilen hadde vokst fra 7,9 til 127,4 MB, mens `task`-tabellen selv var 27,1 MB. Det tilsvarer omtrent 0,7 GB per million kommandoer. Svartiden var stabil (p50 mot fil 1,588 og 1,592 ms for de første og siste 10 000; i minnet 0,163 og 0,162 ms, med p95 fra 0,32 til 0,42 ms), og oppslag på nøkkel tok fortsatt 0,050 ms.

**Forslag til endring.** Endringen er formatnøytral: systemtabellene er ikke en del av `srv.json`.
1. `packages/srv-sql/src/ddl.ts`: legg til `CREATE INDEX IF NOT EXISTS "idx_srv_idempotency_expires_at" ON "_srv_idempotency" ("expires_at")` og `CREATE INDEX IF NOT EXISTS "idx_srv_outbox_processed_at" ON "_srv_outbox" ("processed_at")` etter systemtabellene, for begge dialekter. Regenerer alle eksemplene med `srv gen`.
2. Ny fil `packages/srv-sql/src/maintenance.ts` med `purgeSystemTables(db, options)`, eksportert fra `index.ts`. Den sletter utløpte idempotensrader i porsjoner (skissen under) og rader i `_srv_outbox` der `processed_at` er satt og eldre enn `outboxRetentionMs`. Sammenligningen på `expires_at` gjøres i SQL og virker derfor på begge dialekter, også der routerens egen utløpssjekk ikke gjør det (se `runtime-5`).
3. Uleste rader i `_srv_outbox` slettes ikke som standard. Legg til et eksplisitt valg `outboxMaxAgeMs` for apper uten forbruker, og dokumenter at det forkaster hendelser. Selve forbrukerkontrakten for outboxen hører til `runtime-18` og `examples-16`.
4. Kall funksjonen fra en timer i `examples/taskhub/src/main.ts`, som er den eneste startfilen i repoet (`createTaskHubApp` returnerer `{ db, server }`): `setInterval(() => purgeSystemTables(db).catch(() => {}), 60 * 60 * 1000).unref()`. De andre eksemplene og `STARTER_SERVER` i `packages/srv-cli/src/commands.ts` har bare en fabrikk og ingen prosess som lever; beskriv kallet i `README.md` for dem.
5. Dokumenter at SQLite-filen ikke krymper etter sletting; de frigjorte sidene gjenbrukes, så filen slutter å vokse når ryddingen går jevnlig.

```ts
// packages/srv-sql/src/maintenance.ts
export async function purgeSystemTables(
  db: DbExecutor,
  opts: { now?: Date; batchSize?: number; outboxRetentionMs?: number } = {},
): Promise<{ idempotency: number; outbox: number }> {
  const now = opts.now ?? new Date();
  const batch = opts.batchSize ?? 1000;
  let idempotency = 0;
  for (;;) {
    const c = new ParamCollector(db.dialect);
    const { changes } = await db.execute(
      `DELETE FROM "_srv_idempotency" WHERE ("actor_id", "command", "idem_key") IN (
         SELECT "actor_id", "command", "idem_key" FROM "_srv_idempotency"
         WHERE "expires_at" <= ${c.add(now.toISOString())} LIMIT ${c.add(batch)})`,
      c.values,
    );
    idempotency += changes;
    if (changes < batch) break;
  }
  const outbox = await purgeProcessedOutbox(db, now, opts.outboxRetentionMs ?? 7 * 86_400_000, batch);
  return { idempotency, outbox };
}
```

Bare `DELETE`-setningen er prøvd, som direkte SQL mot taskhubs genererte SQLite-skjema med indeksen fra punkt 1 og 20 000 rader: delspørringen brukte `idx_srv_idempotency_expires_at`, og de 15 000 utløpte radene ble slettet i 16 porsjoner mens de 5 000 gyldige sto igjen.

**Regresjonstest.** `packages/srv-sql/test/sql.test.ts`: sett inn tre utløpte og to gyldige rader i `_srv_idempotency` (én av de utløpte med status `in_progress`), kall `purgeSystemTables(db, { now, batchSize: 2 })` og kontroller at resultatet er `{ idempotency: 3, ... }`, og at nøyaktig de to gyldige radene står igjen. Sett inn én behandlet og én ubehandlet rad i `_srv_outbox` og kontroller at bare den behandlede slettes. Kontroller at `generateDDL` for begge dialekter inneholder de to nye indeksene.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="perf-8"></a>PERF-8 | – | Hver spørring forberedes på nytt (`db.prepare(sql)` i `packages/srv-sql/src/adapter.ts:60` og `67`), og hver resultatrad kopieres (`adapter.ts:63`); forberedelsen kostet 10,7–44,6 mikrosekunder per view per forespørsel, kompileringen 2,2–8,8, og radkopien 6,5 % av CPU-tiden i en profil av 8 000 `projectTasks`-forespørsler. | Legg et lite LRU-mellomlager (for eksempel 200 setninger, nøkkel er SQL-teksten) rundt `db.prepare` i `runQuery` og `runExecute`; behold radkopien inntil det er avklart om kode eller tester er avhengige av vanlige objekter (`node:sqlite` returnerer rader uten prototype). Gevinsten er høyst 5–10 % på små view, så gjør dette etter [PERF-1](#perf-1) til [PERF-5](#perf-5). | S |
| <a name="perf-9"></a>PERF-9 | –; se også `sql-5`, `examples-15` | PostgreSQL-stien måtte hjelpes i gang for hånd før den kunne måles (en `uuidv7()`-funksjon for PostgreSQL 16 og en egen `authenticate` med UUID-er som aktør-id), og verken adapteren eller generert kode samler statistikk (`ANALYZE`, `PRAGMA optimize`); `ANALYZE` endret ikke de trege policyplanene (liten tenant fortsatt 445 ms), så manglende statistikk forklarer ikke målingene. | Kjør `PRAGMA optimize` i `close()` i `createSqliteAdapter` (`packages/srv-sql/src/adapter.ts:106-108`) og fra vedlikeholdstimeren i [PERF-7](#perf-7), og dokumenter `ANALYZE` etter masseinnlasting; dette får først betydning når de sammensatte indeksene fra [PERF-1](#perf-1) finnes. Oppstartsproblemene på PostgreSQL følges opp under `sql-5` og `examples-15`. | S |

## Dokumentasjon og utvikleropplevelse

Dokumentasjonen fungerer som oppslagsverk for DSL-en: en kodeagent som bare hadde dokumentene, CLI-utskriften og `.d.ts`-filene, bygde en ny app der `srv build`, `srv check --json`, typesjekken og de første 27 testene gikk gjennom på første forsøk, og 44 av 122 kontrollerte påstander i `README.md`, `AGENTS.md` og `docs/*.md` holder fullt ut. Det som ikke holder, er garantiene: 13 påstander er usanne, 64 holder bare delvis og 1 lot seg ikke etterprøve, og de samler seg om håndheving som ikke finnes ([DOC-1](#doc-1)), «exactly-once» ([DOC-2](#doc-2)) og hva `srv diff` og `srv test-auth` fanger ([DOC-3](#doc-3)). I tillegg mangler fire ting en utvikler trenger for å bygge en ny app uten å lese kildekoden: oppsettet av prosjektet ([DOC-8](#doc-8)), betydningen av `allow.*`-reglene ([DOC-9](#doc-9)), lesing av auth-matrisen ([DOC-11](#doc-11)) og hvor `entity.visibility` ikke gjelder ([DOC-13](#doc-13)). [DOC-1](#doc-1) og [DOC-3](#doc-3) betyr mest, fordi de beskriver sikkerhetsnettene som resten av arbeidsflyten bygger på. Alvorlighet er satt slik i dette kapitlet: middels når en påstand om en sikkerhets- eller korrekthetsgaranti ikke holder, eller når en utvikler med bare dokumentasjonen stopper opp eller må gjette på sikkerhetsrelevant oppførsel; ellers lav.

### Utviklereksperimentet

En kodeagent fikk i oppgave å bygge en ny app, en påmeldingstjeneste for frivillige, med bare de seks dokumentene, utskriften fra CLI-et, `.d.ts`-filene til `@srv/spec` og sin egen `gen/`-katalog som kilder. Appen ble ferdig: en spec på 351 linjer (3 entiteter, 4 views, 5 kommandoer, 1 event, `exists` og `existsFrom`, sammensatt `forbid`, utvidet `user_entity` og et choice set), 145 linjer handlere og 767 linjer tester, som ga 6 862 linjer generert kode. `srv build` og `srv check --json` godtok spec-en på første forsøk, handlerne typesjekket på første kjøring av `tsc`, og de første 27 testene var grønne første gang de ble kjørt. Sluttilstanden var 116 av 116 tester (de 88 som fantes fra før, og 28 nye, hvorav 19 prøver avvisning) og `srv test-auth` med 30 invariantsjekker uten feil og et snapshot som stemte. Friksjonen lå i kantene: av 16 loggførte hindringer var 1 betydelig, 8 små og 7 trivielle, og 4 ble aldri løst. Agenten måtte ut av dokumentasjonen én gang, for å kopiere `package.json` og `tsconfig.json` fra `examples/taskhub`, fordi `srv init` ikke lager dem og ingen av dokumentene viser dem ([DOC-8](#doc-8)). Policy-semantikken måtte bekreftes ved å lese den desugarede `dist/srv.json` ([DOC-9](#doc-9)), to krav lot seg ikke uttrykke direkte ([DOC-15](#doc-15) og [DOC-16](#doc-16)), og `src/auth.ts` fra startmalen kunne ikke tilpasses innenfor reglene i `AGENTS.md` ([DOC-12](#doc-12)). Den betydelige hindringen gjaldt sikkerhetsnettet: da feltpolicyen på ett felt ble fjernet som en prøve, meldte `srv diff --fail-on-security-review` endringen som `[COMPAT] POLICY_TIGHTENED` med exit-kode 0, mens `srv test-auth` og appens egne tester fanget den ([DOC-3](#doc-3)). Agenten ga utvikleropplevelsen karakteren 7 på skalaen fra 1 til 10 som er brukt i karaktervedlegget, med denne begrunnelsen: selve forfatterarbeidet fungerte svært godt, og det trekkes for oppstart, for policy-semantikk som måtte leses ut av generert JSON, og for sikkerhetsnettene.

Dette fungerte godt:

- `srv build` og `srv check --json` godtok spec-en på første forsøk, skrevet ut fra `docs/AUTHORING-GUIDE.md` §1 og typene alene.
- `dist/srv.json` er lesbar nok til å kontrollere hensikten: hver policy blir et lite, eksplisitt uttrykk, og `derived.invalidation_map` var riktig for alle fem kommandoer.
- De genererte handler-typene (`ctx.target.<name>`, lese- og skriverepoer etter `reads` og `writes`, `ctx.emit.<Event>`, typede feilklasser) gjorde at handlerne typesjekket første gang.
- `createTestHarness` dekket alt unntatt seeding av entitetsrader, med `seedUser`, `seedOption`, `asActor`, `anonymous` og `getOutbox` og uten mocks.
- Oppførselen ved kjøring stemte med dokumentasjonen der den ble prøvd: 401 for anonyme, 403 `Forbidden` og 403 `ClientNotAllowed`, autorisasjon før kontroll av optimistisk lås, 400 `MissingIdempotencyKey`, lagret svar med `Idempotent-Replayed: true` og én rad i outbox, 422 `IdempotencyKeyReused`, 422 `InvalidOption` og `OptionArchived`.
- Feltsikkerhet virker som utelatt nøkkel, også i inkluderte relasjoner, og radsikkerhet gjelder inne i en `has_many`-include med grensen per forelder (25 i appen).
- Klientstandardene er trygge: agent- og anonymklienter var utelatt overalt der de ikke var listet, og `gen/contracts/mcp.json` eksponerte bare det ene offentlige viewet til agenten.
- `srv test-auth` utledet 30 invariantsjekker uten konfigurasjon, og meldingen ved avvik fra snapshot peker ut cellen i matrisen som endret seg.
- Valideringsfeil ved kjøring er konkrete, for eksempel `Invalid sort_by field on view "publicActivities"` med `Allowed sort fields: starts_at, id.`
- Arbeidsflyten i `AGENTS.md` er kort, og hvert steg er en kommando som kunne kjøres som skrevet så snart CLI-et var tilgjengelig.

<a name="doc-1"></a>

### DOC-1: Dokumentasjonen sier at arbeidsflyten håndheves, men repoet har verken CI eller hooks

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – (se også `guardrails-10`, `cli-hygiene-3`)
- **Sted:** `README.md:42`, `docs/API-DESIGN-RATIONALE.md:130-131`, `docs/LESSONS-LEARNED.md:78`, `package.json:16`

**Hva er galt.** README kaller `AGENTS.md` en «workflow lock» som «Enforces» rekkefølgen fra spec til test. `docs/API-DESIGN-RATIONALE.md` sier at sikkerhetsutvidende endringer «fail CI until explicitly reviewed», og at `AGENTS.md` «enforces» arbeidsflyten. Ingenting i repoet håndhever noe av dette: `AGENTS.md` er tekst, det finnes ingen CI-konfigurasjon og ingen git-hook, og `pnpm check` kjører verken `srv diff` eller `srv test-auth`. En leser som stoler på teksten, tror at en utvidet policy eller en håndredigert fil i `gen/` blir stoppet automatisk.

**Når det slår til.** Hver gang en utvikler eller agent hopper over et steg, glemmer å bygge på nytt, eller ikke har tatt vare på den gamle `srv.json` som `srv diff` trenger. Når alle stegene kjøres for hånd, virker kommandoene som beskrevet for de endringstypene de kjenner (se [DOC-3](#doc-3)).

**Bevis.** `git ls-files` inneholder ingen `.github/` eller annen pipeline-fil, `.git/hooks` inneholder bare eksempelfilene, og `check` i `package.json:16` er `pnpm typecheck && pnpm lint && pnpm test`. Tre omgåelser ble prøvd og lot alt være grønt: en håndredigert `gen/router.ts` (88 av 88 tester, `srv test-auth` meldte at snapshot stemte, typesjekk og lint uten feil), en endring i en emitter uten regenerering (88 av 88 tester), og en spec endret til `allow.public()` uten ny `srv build` (typesjekk, lint, 88 tester og `srv test-auth` gikk gjennom). `srv test-auth --update-snapshot` overskriver snapshot og avslutter med exit-kode 0 uten å skrive ut hva som endret seg.

**Forslag til endring.**
1. `README.md:42`: erstatt punktet med teksten under.
2. `docs/API-DESIGN-RATIONALE.md:130` og `:131`: erstatt de to punktene med teksten under.
3. `docs/LESSONS-LEARNED.md:78`, siste kolonne: erstatt «Catches silent contract breakage and security regressions in CI.» med «Reports removed view fields, includes, sorts and params, tightened idempotency and new public access when `srv diff` is run. Added view fields and includes are not reported, and no CI job runs the command.»
4. Kodeendringen som gjør de opprinnelige påstandene sanne (en CI-jobb, en kontroll av at `dist/srv.json` og `gen/` er i takt med spec-en, og et `check`-skript som kjører `srv diff` og `srv test-auth`), eies av `guardrails-10` og `cli-hygiene-3`. Når den er på plass, kan teksten skjerpes igjen.

```md
<!-- README.md:42 -->
3. **`AGENTS.md` workflow** — Describes the required order `spec/ → srv build → srv check --json → srv diff → src/handlers/ → tsc --noEmit → srv test-auth → test`. Nothing in this repository enforces it: there is no CI configuration or git hook, and `pnpm check` runs neither `srv diff` nor `srv test-auth`.

<!-- docs/API-DESIGN-RATIONALE.md:130-131 -->
  - Security-widening changes that `srv diff` recognises (`AGENT_EXPOSED`, `PUBLIC_ACCESS_ADDED`, `AUTH_METHOD_WEAKENED`, `CHOICE_SET_ROLES_WIDENED`, `POLICY_WIDENED`, `CLIENT_ADDED_TO_OP`) make `srv diff --fail-on-security-review` exit 1. The repository ships no CI configuration; wire the command into your own pipeline.
  - `AGENTS.md` documents the edit-build-check-diff-gen-test workflow for humans and coding agents. Enforcement is left to the project's CI.
```

**Regresjonstest.** Ingen for teksten. Påstanden kan først testes når det finnes en CI-jobb; den jobben er da selve testen (se `guardrails-10`).

<a name="doc-2"></a>

### DOC-2: «Exactly-once» og «strict transaction» loves uten forbeholdene som gjelder

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – (se også `sql-1`, `runtime-1`, `blackbox-1`, `examples-2`, `runtime-5`, `runtime-6`, `runtime-18`, `examples-3`)
- **Sted:** `docs/API-DESIGN-RATIONALE.md:67`, `docs/API-DESIGN-RATIONALE.md:13`, `README.md:8`, `docs/SRV-1-SPEC.md:151`, `docs/LESSONS-LEARNED.md:23-25`

**Hva er galt.** `docs/API-DESIGN-RATIONALE.md:67` sier at idempotensreservasjonen og fullføringen i samme transaksjon «guarantees exactly-once effects across retries and crashes». For gjentatte forsøk med samme nøkkel holder det for effekter i databasen. Det holder ikke ved krasj, ikke for sideeffekter utenfor databasen, og ikke når forespørsler overlapper på SQLite-adapteren. Radene i `_srv_outbox` leveres dessuten ikke av noe i repoet, så «effects» stopper ved tabellen. En utvikler som leser setningen, kan la være å gjøre egne porter idempotente.

**Når det slår til.** Ved krasj mellom reservasjon og `COMMIT`: nøkkelen blir stående som `in_progress`, og nye forsøk får 409 til `expires_at`, som er 24 timer som standard; på PostgreSQL utløper den aldri. Ved kall gjennom `ctx.ports`: de rulles ikke tilbake med transaksjonen. Ved overlappende forespørsler i samme prosess på SQLite-adapteren, som alle sju eksempelappene og testharnessen bruker. Ved sekvensielle forespørsler og gjentatte forsøk med samme nøkkel holder påstanden for databaseeffekter.

**Bevis.** Avspilling av lagret svar og avvisning ved endret innhold ble bekreftet, og atomisk tilbakerulling ble bekreftet på PostgreSQL. En prosess som ble drept med `SIGKILL` etter reservasjonen, etterlot nøkkelen som `in_progress`, og nytt forsøk fikk 409. På PostgreSQL 16 ble en utløpt nøkkel fortsatt spilt av, og den utløpte raden lå igjen. Med en asynkron port som brukte 40 ms, ble overføringsporten i `examples/ledger-vault` kalt 5 ganger for ett oppgjør. På PostgreSQL kalte `settleTransfer` porten `executeWire` og feilet deretter med 422, slik at overføringen var sendt, men ikke bokført. Med uendret kode i `examples/ledger-vault` fikk en forespørsel 500 mens idempotensraden ble `completed`, og neste forsøk fikk 200 for en konto som ikke fantes i databasen. I testharnessen ga `Promise.all` med 20 kall til `createTask` ett svar med 200 og 19 med 500.

**Forslag til endring.**
1. `docs/API-DESIGN-RATIONALE.md:67`: erstatt punktet med teksten under. Forbeholdet om PostgreSQL strykes når `runtime-5` er rettet.
2. `docs/API-DESIGN-RATIONALE.md:13`: erstatt «inside a strict transaction and capability sandbox» med «inside one database transaction and a capability sandbox (`ctx.tx` exposes only the entities listed in `reads` and `writes`)».
3. `README.md`, etter linje 9: legg til punktet «Known limitations» under. Første setning fjernes når `sql-1` er rettet.
4. `docs/SRV-1-SPEC.md:151`: behold teksten og rett koden (se `runtime-5`). Feilen ligger i sammenligningen `String(existing.expires_at ?? "") <= nowIso` i `packages/srv-codegen/src/emit-router.ts:643`, som aldri er sann når PostgreSQL returnerer en `Date`.

```md
<!-- docs/API-DESIGN-RATIONALE.md:67 -->
- Storing idempotency claims atomically via `INSERT ... ON CONFLICT DO NOTHING` and completing them inside the same database transaction as the mutation and the `_srv_outbox` insert makes a retried command replay its stored response instead of executing again. This covers database effects only. Calls made through `ctx.ports` are not rolled back and can repeat, so ports must be idempotent themselves. A process that dies after the claim leaves the key `in_progress`; retries receive `409 IdempotencyConflict` until `expires_at` (24 hours by default; on PostgreSQL the expiry comparison never matches, so the key stays). Nothing in this repository delivers `_srv_outbox` rows; the application must run its own relay.

<!-- README.md, new bullet after line 9 -->
- **Known limitations** — `createSqliteAdapter` uses one connection, and overlapping requests in one process share a transaction. Idempotency protects database effects only, not calls made through `ctx.ports`. `_srv_outbox` rows are written but not delivered.
```

**Regresjonstest.** Ingen for teksten. Testene som dekker oppførselen, hører til kodeendringene: overlappende transaksjoner under `sql-1`, utløp på PostgreSQL under `runtime-5` og krasj etter reservasjon under `runtime-6`.

<a name="doc-3"></a>

### DOC-3: README og rationale lover mer av `srv diff` og `srv test-auth` enn verktøyene fanger

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – (se også `format-1`, `guardrails-5`, `format-2`, `guardrails-6`, `guardrails-2`, `guardrails-1`, `guardrails-3`, `guardrails-4`, `guardrails-7`, `examples-14`)
- **Sted:** `README.md:40-41`, `AGENTS.md:11-13`, `docs/API-DESIGN-RATIONALE.md:129`, `docs/LESSONS-LEARNED.md:59-60`, `docs/LESSONS-LEARNED.md:87`, `packages/srv-cli/src/commands.ts:101-102`

**Hva er galt.** README presenterer `srv diff --fail-on-security-review` som kontrollen mot sikkerhetsregresjoner og sier at `srv test-auth` «Locks permissions». Rationale-dokumentet sier at fem egenskaper «are tested directly against real SQLite SQL—never mocks». Verktøyene fanger redigering av en eksisterende policy og nye klienter på en operasjon, men store klasser av utvidelser gir exit-kode 0, og to av de fem egenskapene testes ikke mot SQL i det hele tatt. Den som stoler på teksten, behandler en grønn kjøring som bevis for at ingenting er åpnet.

**Når det slår til.** Når endringen er av en type verktøyene ikke har et navn på, eller merker feil vei: en feltpolicy eller et `row_scope` fjernes, et `view.where` fjernes, et view får nye felt eller `include`, `view.from` byttes, eller `auth.default_role` endres. Det slår ikke til når en rolle legges til i en `permit`, en operasjon åpnes for en agentklient, noe gjøres offentlig, eller rollene på et choice set utvides; de ga exit-kode 1.

**Bevis.** Av 44 prøvde svekkelser i en spec flagget `srv diff` 16; 28 ble ikke flagget. Fjerning av en feltpolicy eller et `row_scope` ble skrevet ut som `[COMPAT] POLICY_TIGHTENED` med exit-kode 0. I utviklereksperimentet skjedde det samme da feltpolicyen på `note_text` ble fjernet (`hasSecurityReviewChanges: false`), mens den motsatte endringen ga `[SEC-REVIEW] POLICY_WIDENED` og exit-kode 1. Av 30 mutanter som endret rettigheter i en spec, fanget `srv test-auth` med opprinnelig snapshot 15 og meldte «Snapshot matched» for 15, blant dem en slettet feltpolicy på helseopplysninger, en fjernet `forbid` som skilte roller fra hverandre (separation of duties), bytte av eierfelt, nye `include` og policyer endret til `allow.public()`. 972 sjekker av klientisolasjon legges inn med konstanten `ok: true` (`packages/srv-cli/src/test-auth.ts:793-800` og `:899-906`), og sjekkene av avvisning uten innlogging er 33 konstanter og 34 evalueringer i minnet, uten SQL og uten en forespørsel. Regelen om at tom `permit` avviser, kunne snus til å tillate i både `compilePolicy` og `evaluatePolicyInMemory` uten at noen av de 88 testene eller `srv test-auth` på de sju eksemplene slo ut. `srv diff` har en sjette flagget endringstype, `CLIENT_ADDED_TO_OP`, som dokumentasjonen ikke nevner.

**Forslag til endring.**
1. `README.md:40`: erstatt siste setning («Locks permissions against `srv.auth-matrix.snap.json`.») med teksten under.
2. `README.md:41`: erstatt punktet med teksten under. Første «known gap» fjernes når `format-1` og `guardrails-5` er rettet.
3. `AGENTS.md:13`, `examples/taskhub/AGENTS.md:7` og `STARTER_AGENTS_MD` i `packages/srv-cli/src/commands.ts:102`: legg `CLIENT_ADDED_TO_OP` til i listen over endringer som krever godkjenning fra et menneske.
4. `docs/API-DESIGN-RATIONALE.md:129`: erstatt punktet med teksten under.
5. `docs/LESSONS-LEARNED.md:60`: legg til setningen «Known gap: every `User` foreign key on a synthetic row points to the same user, so a widened `exists` predicate that adds a second user column still matches the snapshot.»
6. `docs/LESSONS-LEARNED.md:87`: legg til setningen «The example tests cover views and commands with a target; commands without a target, callers from another tenant and an empty `permit` are not covered.»
7. Kodeendringene eies av andre funn: feil merkelapp under `format-1` og `guardrails-5`, manglende endringstyper under `format-2` og `guardrails-6`, konstante sjekker under `guardrails-2` og `guardrails-1`, og blinde flekker i matrisen under `guardrails-3` og `guardrails-4`.

```md
<!-- README.md:40, last sentence -->
Compares the resulting matrix with `srv.auth-matrix.snap.json`. The matrix records, per client and role, whether each view and command is allowed, how many synthetic rows a view returns and which base fields are visible. It does not cover fields of included relations, views that return no synthetic row, or command policies that depend on `input.*`. The client-allowlist and unauthenticated checks are derived from the spec; no request is sent through the generated router.

<!-- README.md:41 -->
2. **Security-regression diff (`srv diff --fail-on-security-review`)** — Exits 1 when the diff contains `AGENT_EXPOSED`, `PUBLIC_ACCESS_ADDED`, `AUTH_METHOD_WEAKENED`, `CHOICE_SET_ROLES_WIDENED`, `POLICY_WIDENED` or `CLIENT_ADDED_TO_OP`. Known gaps: removing a field policy or a `row_scope` is reported as `POLICY_TIGHTENED`; a removed `view.where` filter, added view fields or includes, a changed `view.from` and a changed `auth.default_role` are not flagged. Review such changes by hand.

<!-- docs/API-DESIGN-RATIONALE.md:129 -->
  - Side-channel probing, `null`-vs-omission and cross-owner BOLA are checked against real SQLite SQL or the in-memory policy evaluator. Client isolation and unauthenticated deny are derived from the spec; `srv test-auth` does not send requests through the generated router.
```

**Regresjonstest.** Ingen for teksten. Hver kodeendring over har sin egen test under funnet som eier den; når de er inne, strykes forbeholdene fra teksten igjen.

**Utprøvd.** Ja, i en kopi av repoet: bygde en ny app og fjernet feltpolicyen på ett felt; `srv diff --fail-on-security-review` skrev `[COMPAT] POLICY_TIGHTENED` med exit-kode 0, og samme endring motsatt vei ga `[SEC-REVIEW] POLICY_WIDENED` med exit-kode 1; ingen kode ble endret.

<a name="doc-4"></a>

### DOC-4: `on_not_found: "forbid"` sies å skjule om en rad finnes, men svarene kan skilles

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – (se også `runtime-3`, `blackbox-15`)
- **Sted:** `docs/API-DESIGN-RATIONALE.md:65-66`, `docs/SRV-1-SPEC.md:156`, `packages/srv-codegen/src/emit-router.ts:740-742`, `packages/srv-codegen/src/emit-router.ts:784-790`

**Hva er galt.** `docs/API-DESIGN-RATIONALE.md:66` sier at `target.on_not_found: "forbid"` gir «`403` for both missing and unauthorized records», slik at et sensitivt domene kan skjule om en ID finnes. Begge svarene er 403 med `code` lik `Forbidden`, men `detail` er forskjellig: «Access denied.» når raden mangler, og `Actor is not allowed to execute command "<navn>".` når aktøren ikke har tilgang. En innlogget klient kan dermed fortsatt avgjøre om en ID finnes. Linje 65 sier i tillegg at uautoriserte «always receive `403`», og det er for sterkt.

**Når det slår til.** For kommandoer med `target` og `on_not_found: "forbid"`, som blant annet `examples/clinic-care` og `examples/ledger-vault` bruker, når den som spør er innlogget og klienten er tillatt for kommandoen. Uten `on_not_found: "forbid"` skilles tilfellene uansett med 404 og 403; det er tilsiktet (se `blackbox-15`).

**Bevis.** En kjøring mot en kommando med `on_not_found: "forbid"` sammenlignet svaret for en ID som ikke finnes, med svaret for en rad aktøren ikke har tilgang til: begge var 403 `Forbidden`, og svarene var ikke byte-identiske. De to tekstene står i `packages/srv-codegen/src/emit-router.ts:741` og `:788`. En aktør uten tilgang får dessuten 422 for valideringsfeil, 400 for feil i idempotensnøkkelen, 422 `InvalidOption` eller `OptionArchived` og som standard 404 for manglende rad, alle før steg 8.

**Forslag til endring.**
1. Kodeendringen eies av `runtime-3`: bruk samme `detail` i `packages/srv-codegen/src/emit-router.ts:741` som i `:784-790`, og regenerer alle eksemplene med `srv gen`. Da blir setningen på linje 66 sann som den står.
2. Inntil det er gjort, `docs/API-DESIGN-RATIONALE.md:66`: erstatt punktet med teksten under.
3. `docs/API-DESIGN-RATIONALE.md:65`: erstatt siste setning med teksten under.

```md
<!-- docs/API-DESIGN-RATIONALE.md:65, last sentence -->
Running authorization at Step 8, before the optimistic lock check, means a caller who fails the policy receives `403` rather than `409 VersionConflict`. Steps 3 to 7 still answer first: such a caller can receive `400`, `422`, `409 IdempotencyConflict` or the target's not-found error.

<!-- docs/API-DESIGN-RATIONALE.md:66 -->
- `target.on_not_found: "forbid"` makes a missing target return `403 Forbidden` instead of the declared not-found error. Status and `code` then match the response for an unauthorized caller, but the `detail` text differs (`Access denied.` versus `Actor is not allowed to execute command "<name>".`), so the two cases can still be told apart.
```

**Regresjonstest.** Hører til `runtime-3`: utvid testen «enforces on_not_found: forbid and authz-before-optimistic-lock» i `examples/clinic-care/test/clinic-care.e2e.test.ts:515` slik at den sammenligner hele svarkroppen for manglende rad og for rad uten tilgang med `toEqual`.

**Utprøvd.** Ja, i en kopi av repoet: kalte en kommando med `on_not_found: "forbid"` gjennom `createTestHarness` i en ny app; en ID som ikke fantes, ga 403 med `detail` «Access denied.», og en rad uten tilgang ga 403 med `Actor is not allowed to execute command "createWorkItem".`; ingen kode ble endret.

<a name="doc-5"></a>

### DOC-5: «Explicit opt-in» for agent-, service- og anonymklienter gjelder ikke `/v1/system/options/*`

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – (se også `runtime-9`, `emitters-10`, `blackbox-9`)
- **Sted:** `README.md:54`, `AGENTS.md:36`, `docs/SRV-1-SPEC.md:65-67`, `docs/API-DESIGN-RATIONALE.md:105`, `docs/API-DESIGN-RATIONALE.md:109`, `docs/AUTHORING-GUIDE.md:227-232`, `packages/srv-codegen/src/emit-router.ts:326-491`

**Hva er galt.** Fire dokumenter sier at agent-, service- og anonymklienter krever «explicit opt-in», og rationale-dokumentet sier at SDK-ene utelater operasjoner klienten ikke har lov til. Det stemmer for views og kommandoer. De innebygde endepunktene for choice sets har ingen klientliste: `GET /v1/system/options/{set_key}` svarer alle klienter, og de muterende endepunktene kontrollerer bare rollen mot `managed_by_roles`. Dokumentasjonen sier ikke dette, og DSL-en har ingen måte å begrense det på. I utviklereksperimentet var kravet «agentklienten skal bare nå det offentlige viewet» derfor ikke mulig å oppfylle.

**Når det slår til.** I alle spec-er med minst ett `f.choice(...)`. Lesing krever bare at kallet er autentisert gjennom en hvilken som helst klient; uten innlogging gis det svar når spec-en har en klient med `auth: "none"` og `actor_kind: "anonymous"`. Mutasjon krever at aktøren har en rolle i `managed_by_roles`, som er `["admin"]` som standard, uansett hvilken klient aktøren kommer gjennom.

**Bevis.** Agent- og serviceklienter som ikke sto i noen klientliste, opprettet og arkiverte alternativer med en forvaltende rolle (201 og 200), og en anonym klient listet alternativer, også arkiverte. I `examples/nexus-erp` opprettet agentens API-nøkkel et alternativ i `lead_source` (201), servicenøkkelen et i `expense_category` (201), og en `GET` uten innlogging listet `job_grade` (200). `options.create`, `update`, `reorder` og `archive` genereres inn i alle 27 SDK-er som ikke er anonyme, også for agent- og serviceklienter uten en eneste kommando. I utviklereksperimentet ga `GET /v1/system/options/activity_category`, også med `?include_archived=true`, 200 med alle alternativer til agenten og til anonyme.

**Forslag til endring.**
1. `docs/AUTHORING-GUIDE.md`, §7, etter linje 232: legg til punktet under.
2. `README.md:54`, `AGENTS.md:36`, `docs/SRV-1-SPEC.md:65` og `docs/API-DESIGN-RATIONALE.md:105`: legg til etter «explicit opt-in»: «for views and commands; the built-in `/v1/system/options/*` endpoints have no client allowlist».
3. `docs/API-DESIGN-RATIONALE.md:109`: erstatt «omit disallowed operations completely at compile time» med «omit disallowed views and commands at compile time; when the spec has a choice set, every non-anonymous SDK still carries `options.list`, `create`, `update`, `reorder` and `archive`, and an anonymous SDK carries `options.list`».
4. Kodeendringen eies av `runtime-9` (ruteren) og `emitters-10` (SDK-ene). Et nytt felt `clients` på et choice set ville endret det frosne formatet, fordi `ChoiceSetDef` i `packages/srv-format/srv-1.schema.json` har `additionalProperties: false`. Det formatnøytrale alternativet er at `handleSystemOptions` i `packages/srv-codegen/src/emit-router.ts` utleder tillatte klienter fra views og kommandoer som bruker settet. Når det er gjort, strykes forbeholdene i punkt 1 til 3.

```md
<!-- docs/AUTHORING-GUIDE.md, section 7 -->
- **Option endpoints and clients:** `/v1/system/options/*` is not covered by any `clients` allowlist. `GET /v1/system/options/{set_key}` (also with `?include_archived=true`) answers every authenticated client, and anonymous callers when the spec declares an anonymous client. The mutating endpoints require an authenticated actor whose role is in the set's `managed_by_roles`, whichever client it uses. Do not put anything in option keys or labels that must not be public.
```

**Regresjonstest.** Ingen for teksten. Når `runtime-9` rettes: en test i `packages/srv-codegen/test/codegen.test.ts` som bygger en spec med en agentklient uten operasjoner og et choice set, og krever at `create` avvises for den klienten, og `GET /v1/system/options/{set_key}` dersom lesing også begrenses.

**Utprøvd.** Ja, i en kopi av repoet: bygde en ny app med et choice set og en agentklient og en anonym klient som ikke står i noen klientliste; begge listet alternativene med `?include_archived=true` (200), en admin gjennom agentklienten opprettet et alternativ (201), et medlem fikk 403 og en anonym 401 på `create`, og den genererte agent-SDK-en hadde alle fem `options`-metodene mens den anonyme hadde `list`; ingen kode ble endret.

<a name="doc-6"></a>

### DOC-6: Testen som skal vokte det frosne formatet, vokter bare noen konstanter

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – (se også `format-13`, `cli-hygiene-14`, `format-5`)
- **Sted:** `docs/SRV-1-SPEC.md:181`, `docs/SRV-1-SPEC.md:3-4`, `docs/SRV-1-SPEC.md:170`, `docs/SRV-1-SPEC.md:178-179`, `README.md:3`, `packages/srv-format/test/format.test.ts:288-348`

**Hva er galt.** `docs/SRV-1-SPEC.md:181` sier at enhver endring i `srv-1.schema.json` eller kjernekonstantene er voktet av «Format Freeze Lock»-testen. Testen låser formatkonstanten, `additionalProperties` på rotnivå, fire enum-lister, `SCALAR_TYPES`, to konstanter og at fire egenskaper finnes. Resten av skjemaet kan endres uten at noen test feiler. Frysingen håndheves heller ikke for validatoren, som er det `srv check` og `srv gen` bruker: den har endret hva den godtar etter frysingen, og den avviser ukjente nøkler bare på toppnivå, selv om skjemaet har `additionalProperties: false` overalt.

**Når det slår til.** Når noen endrer skjemaet eller validatoren og stoler på at testen sier fra. Det har ingen følger for brukere i dag: skjemafilen har én commit og er ikke endret siden.

**Bevis.** Etter at skjemaet fikk en ny toppnivånøkkel, en `ExprIR`-node for rå SQL og et nytt flagg på `FieldDef`, `forbid` ble omdøpt til `deny`, `row_scope` ble slettet og `required`-listene ble tømt, meldte hele testsuiten fortsatt 12 testfiler og 88 tester bestått. En annen kjøring med fire semantiske endringer (fjernet `ViewDef.row_scope`, `auth` tatt ut av `required`, løsere `PolicyBlock.additionalProperties`, nytt felt `FieldDef.arbitrary_sql`) ga samme resultat. Validatoren fikk 30 nye feilkoder i commit `8f4d940`, ti timer etter commiten som frøs formatet, og seks prøvedokumenter som var gyldige ved `352834d`, er ugyldige nå. `validateSpec` avviser ukjente nøkler bare på toppnivå (`packages/srv-format/src/validate.ts:184-200`) og godtar dem på entiteter, felt, views, kommandoer, policyer, klienter, `auth`, `service` og `derived`, som skjemaet avviser.

**Forslag til endring.**
1. `docs/SRV-1-SPEC.md:181`: erstatt setningen med teksten under.
2. `docs/SRV-1-SPEC.md`, etter linje 4: legg til merknaden under som en ny linje i blokksitatet (linje 4 må da avsluttes med to mellomrom, slik linje 3 gjør).
3. `docs/SRV-1-SPEC.md:178`: legg til setningen under, slik at nye valideringsfeil ikke regnes som «additional CLI diagnostics».
4. Kodeendringen som gjør den opprinnelige setningen sann (en test som låser en hash av skjemafilen, og en test som kjører skjemaet og validatoren mot de samme dokumentene), eies av `format-13`, `cli-hygiene-14` og `format-5`.

```md
<!-- docs/SRV-1-SPEC.md:181 -->
The Format Freeze Lock test in `packages/srv-format/test/format.test.ts` pins `SRV_FORMAT_VERSION`, `SRV_FORMAT_FROZEN`, the `format` constant, the root `additionalProperties: false`, the scalar types, the comparison-operator, auth-method, actor-kind and idempotency enums, and the presence of `FieldDef.array`, `ViewIncludeDef.limit`, `ViewIncludeDef.sort_by` and `CommandTargetDef.field`. No other change to `srv-1.schema.json` is detected by any test.

<!-- docs/SRV-1-SPEC.md, after line 4 -->
> **Note:** `srv check` and `srv gen` validate with `validateSpec()`, not with this schema. `validateSpec()` rejects unknown keys at the top level only.

<!-- docs/SRV-1-SPEC.md:178, appended -->
A new `validateSpec()` error that rejects a previously accepted document is a breaking change; introduce it as a warning within `srv/1`.
```

**Regresjonstest.** Hører til `format-13`: en test i `packages/srv-format/test/format.test.ts` som sammenligner SHA-256 av `srv-1.schema.json` med en fast verdi. Når den finnes, kan linje 181 få tilbake den opprinnelige ordlyden.

<a name="doc-7"></a>

### DOC-7: PostgreSQL omtales som likestilt og testet, men ingen test kjører mot PostgreSQL

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Bekreftet ved uavhengig verifisering
- **Funn:** – (se også `sql-5`, `examples-15`, `sql-4`, `sql-6`, `sql-7`, `runtime-5`, `emitters-2`)
- **Sted:** `docs/LESSONS-LEARNED.md:84`, `README.md:33`, `docs/API-DESIGN-RATIONALE.md:34`, `packages/srv-sql/package.json:4`, `packages/srv-sql/src/adapter.ts:48-51`, `packages/srv-sql/test/sql.test.ts:313-333`

**Hva er galt.** `docs/LESSONS-LEARNED.md:84` setter «Always test SQLite AND PostgreSQL assumptions separately» som disiplin, README lister adaptere for `node:sqlite` og `pg` med «PostgreSQL 18», og rationale-dokumentet sier at IR-en «compiles cleanly to both». I repoet kjører ingen test SQL mot PostgreSQL, `pg` er verken avhengighet eller `peerDependency`, og `createPostgresAdapter` kalles ingen steder. DDL-en krever PostgreSQL 18 på grunn av `uuidv7()`. Den som velger PostgreSQL på grunnlag av teksten, møter feil som ingen test har sett.

**Når det slår til.** For den som kjører en app på PostgreSQL. Brukere av SQLite merker det ikke.

**Bevis.** Den eneste dekningen av PostgreSQL er `toContain()`-kontroller av DDL-strengen i `packages/srv-sql/test/sql.test.ts:313-333` og `:400-401` og i `examples/nexus-erp/test/nexus-erp.e2e.test.ts:637`. Mutanter der PostgreSQL-adapteren aldri sender `BEGIN`, eller sender `COMMIT` i stedet for `ROLLBACK`, overlever alle 88 tester. PostgreSQL 18 var ikke tilgjengelig i evalueringen. På PostgreSQL 16 lastet skjemaene til alle sju eksemplene først etter at en erstatning for `uuidv7()` var lagt inn (uten den: `function uuidv7() does not exist`), og den genererte taskhub-appen ga svar likeverdige med SQLite på 16 av 20 prøver. De 4 avvikene skyldes løs validering: strenger som ikke er UUID, og heltall utenfor området gir 500 på PostgreSQL. Feilene som bare finnes på PostgreSQL, står under `sql-4` (ingen tabeller ved sirkulære fremmednøkler), `sql-6` (paginering som går i ring), `sql-7` (`int` er 32 bit) og `runtime-5` (idempotensnøkler utløper aldri). Kommentaren i `packages/srv-sql/src/adapter.ts:48-51` sier «Node 24», mens `package.json:7` krever Node 22.13.0 eller nyere og repoet ble kjørt på Node 22.24.0, der `node:sqlite` skriver en `ExperimentalWarning`.

**Forslag til endring.**
1. `docs/LESSONS-LEARNED.md:84`: erstatt punktet med teksten under.
2. `README.md:33`: erstatt «and DB adapters (`node:sqlite` + `pg`)» med «a `node:sqlite` adapter, and a PostgreSQL adapter that takes a `pg`-compatible pool you supply (`pg` is not a dependency, and the test suite does not execute the PostgreSQL path)».
3. `docs/API-DESIGN-RATIONALE.md:34`: erstatt punktet med teksten under.
4. `packages/srv-sql/src/adapter.ts:49`: erstatt «backed by Node 24 built-in `node:sqlite`» med «backed by Node's built-in `node:sqlite` (experimental on Node 22, where it prints an `ExperimentalWarning`)».
5. En test som faktisk kjører mot PostgreSQL, eies av `sql-5` og `examples-15`. Når den finnes, kan punkt 1 og 2 skjerpes igjen.

```md
<!-- docs/LESSONS-LEARNED.md:84 -->
1. **Test SQLite and PostgreSQL assumptions separately.** Positional `?` placeholders catch parameter-order bugs immediately that `$1`/`$2` hide. Status in this repository: the suite executes SQLite only; PostgreSQL is covered by string assertions on the generated DDL and has no executing test.

<!-- docs/API-DESIGN-RATIONALE.md:34 -->
- It compiles to both SQLite and PostgreSQL 18 DDL/queries (the DDL uses `uuidv7()`, which PostgreSQL 17 and older lack) *and* evaluates in memory when no database hop is required.
```

**Regresjonstest.** Ingen for teksten; `sql-5` eier testjobben som kjører suiten mot PostgreSQL.

<a name="doc-8"></a>

### DOC-8: Ingen av dokumentene viser hvordan en ny app settes opp, og `srv` er ikke på `PATH`

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Observert i utviklereksperimentet
- **Funn:** – (se også `cli-hygiene-12`, `cli-hygiene-8`, `cli-hygiene-15`)
- **Sted:** `README.md:57-77`, `AGENTS.md:7-10`, `packages/srv-cli/src/commands.ts:124-145`, `packages/srv-cli/src/bin.ts:16-28`, `vitest.config.ts:5`

**Hva er galt.** README Quick Start viser bare hvordan `examples/taskhub` bygges. `AGENTS.md` bruker `srv build ...` uten å si hvordan kommandoen startes. `srv init` skriver `spec/service.spec.ts`, `src/auth.ts`, `src/server.ts`, `src/handlers/createItem.ts` og `AGENTS.md`, men verken `package.json` eller `tsconfig.json`, og ingen av de seks dokumentene viser de to filene, hvordan appen blir en del av pnpm-workspacet, eller hvor testene må ligge for at `vitest.config.ts` skal finne dem. En utvikler som bare har dokumentasjonen, stopper på første `srv build`.

**Når det slår til.** Første gang noen lager en ny app. Den som kopierer `examples/taskhub`, merker det ikke.

**Bevis.** I utviklereksperimentet ga `which srv` exit-kode 1, og det fantes ingen `srv` i `node_modules/.bin` i rotmappen. `pnpm exec srv` gir `Command "srv" not found` etter den dokumenterte rekkefølgen installer og bygg, til `pnpm install` kjøres en gang til. `srv build` på den ferske startmalen stoppet med `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@srv/spec'`. Et søk etter `package.json`, `tsconfig`, `vitest` og `workspace:` i `README.md`, `AGENTS.md` og `docs/*.md` gir ingen treff. Etter at de to filene var kopiert fra `examples/taskhub` og `pnpm install` var kjørt, bygde startmalen, besto `srv check`, genererte 11 filer og typesjekket på første forsøk. `srv init --help` opprettet en mappe som heter `--help` (se `cli-hygiene-8`).

**Forslag til endring.**
1. `README.md`, etter linje 77: legg til et avsnitt med overskriften «Create a New App in This Workspace» og teksten under. De to filene har samme form som `examples/taskhub/package.json` og `examples/taskhub/tsconfig.json`, som er de filene eksperimentet kopierte.
2. `AGENTS.md`, før linje 8: legg til linjen «`srv` is not on `PATH`: run `node packages/srv-cli/dist/bin.js <command>` from the repository root, or the `srv:*` scripts in the app's `package.json`.»
3. `printHelp` i `packages/srv-cli/src/bin.ts:16-28`: legg til en linje under `srv init [dir]` som sier hva kommandoen skriver, og at `package.json` og `tsconfig.json` må lages for hånd.
4. At `srv init` selv skriver de to filene, eies av `cli-hygiene-12`. Når det er gjort, kortes README-avsnittet ned til steg 1, 4 og 5. Steg 6 strykes når `STARTER_AGENTS_MD` i `packages/srv-cli/src/commands.ts:94-122` har en blank linje etter hver overskrift, slik Biome krever.

```md
`srv init` writes `spec/service.spec.ts`, `src/auth.ts`, `src/server.ts`, `src/handlers/createItem.ts` and `AGENTS.md`. It does not write `package.json` or `tsconfig.json`.

1. `pnpm install && pnpm -r build`, then `node packages/srv-cli/dist/bin.js init examples/my-app` (`srv` is not on `PATH`).
2. Create `examples/my-app/package.json` (shown below).
3. Create `examples/my-app/tsconfig.json` (shown below).
4. `pnpm install` (it links the workspace packages and adds the app to `pnpm-lock.yaml`), then `pnpm --filter my-app srv:build`, `srv:check` and `srv:gen`. Run `srv:gen` before `pnpm typecheck`; `src/` imports from `gen/`.
5. Put tests in `examples/my-app/test/*.test.ts`. The root `vitest.config.ts` only picks up `packages/*/test/**/*.test.ts` and `examples/*/test/**/*.test.ts`.
6. `pnpm lint` reports the scaffolded `AGENTS.md` as unformatted. Run `pnpm exec biome check --write examples/my-app/AGENTS.md` once.
```

Innholdet i `examples/my-app/package.json` (steg 2), formatert slik `pnpm lint` krever:

```json
{
  "name": "my-app",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "srv:build": "node ../../packages/srv-cli/dist/bin.js build --spec spec/service.spec.ts --out dist/srv.json",
    "srv:check": "node ../../packages/srv-cli/dist/bin.js check dist/srv.json",
    "srv:gen": "node ../../packages/srv-cli/dist/bin.js gen --spec-json dist/srv.json --out gen --dialect sqlite",
    "srv:test-auth": "node ../../packages/srv-cli/dist/bin.js test-auth dist/srv.json --snapshot srv.auth-matrix.snap.json",
    "typecheck": "tsc -p tsconfig.json --noEmit"
  },
  "dependencies": {
    "@srv/format": "workspace:*",
    "@srv/spec": "workspace:*",
    "@srv/sql": "workspace:*"
  },
  "devDependencies": {
    "@srv/cli": "workspace:*",
    "@srv/codegen": "workspace:*"
  }
}
```

Innholdet i `examples/my-app/tsconfig.json` (steg 3):

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "outDir": "./dist", "rootDir": "." },
  "include": ["spec/**/*.ts", "gen/**/*.ts", "src/**/*.ts"]
}
```

**Regresjonstest.** Ingen for teksten. `cli-hygiene-12` eier testen som bygger en fersk startmal; den testen holder også avsnittet ærlig.

**Utprøvd.** Ja, i en kopi av repoet: fulgte de seks stegene for `examples/my-app`; `srv:build`, `srv:check` (0 feil, 0 advarsler), `srv:gen` (11 filer) og `typecheck` gikk gjennom, en testfil under `examples/my-app/test/` ble plukket opp av `pnpm test`, og Biome godtok filene etter steg 6; den kompakte `package.json` i det opprinnelige forslaget ble avvist av `pnpm lint` og er erstattet med den formaterte.

<a name="doc-9"></a>

### DOC-9: `docs/AUTHORING-GUIDE.md` definerer ikke hva `allow.*`-reglene og strengoperander betyr

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Observert i utviklereksperimentet
- **Funn:** – (se også `spec-17`, `guardrails-4`, `spec-1`, `spec-2`, `spec-15`)
- **Sted:** `docs/AUTHORING-GUIDE.md:162-191`, `packages/srv-spec/src/policy.ts:42-128`, `packages/srv-spec/src/expr.ts:5-22`, `packages/srv-format/src/validate.ts:738-834`, `packages/srv-spec/src/desugar.ts:229-239`

**Hva er galt.** §3 lister navnene på reglene, men ikke hva de blir til. Det står ikke at `allow.owner()` uten argument bruker `created_by_id`, at `owner` og `self` peker på `row.*` i `entity.visibility` og `view.row_scope` og på `target.*` i `command.access`, hvilke variabler som finnes i hvilken sammenheng, eller hvordan en streng i `e.eq("row.status", "draft")` blir tolket som variabel eller literal. Det står heller ikke om `user_entity.visibility.fields` slås sammen med standardpolicyen for `email` eller erstatter den, at to standardverdier forutsetter en rolle som heter `admin`, eller hvordan «unntatt admin» skrives inne i en sammensatt `forbid`. Tilgangsreglene er kjernen i rammeverket, og utvikleren må gjette og kontrollere gjetningen i `dist/srv.json`.

**Når det slår til.** Feil gjetning på en variabelsti blir som regel stoppet av `validateSpec` (`VAR_OUT_OF_SCOPE`, `LIKELY_UNBOUND_ALIAS_LITERAL`). Det som ikke stoppes, er en gyldig, men utilsiktet policy: `allow.owner()` uten argument på en entitet der eierskapet ligger i en annen kolonne, validerer fordi `created_by_id` finnes, og `srv test-auth` oppdager ikke bytte av eierfelt (se `guardrails-4`). I utviklereksperimentet var alle gjetningene riktige. En spec uten rollen `admin` stopper derimot alltid, med en feil som peker på en policy utvikleren ikke har skrevet.

**Bevis.** I utviklereksperimentet skrev agenten spec-en på beste gjetning og leste policyene ut av `dist/srv.json` for å bekrefte dem. En kontroll mot de bygde pakkene i denne gjennomgangen viste: `allow.owner()` blir til `row.created_by_id == actor.id` i en entitetspolicy og `target.created_by_id == actor.id` i `command.access`; `allow.self()` blir til `row.id == actor.id` og `target.id == actor.id`; `allow.authenticated()` blir til `actor.id != null`; `allow.public()` blir til literalen `true`. `e.eq("row.title", "input.txt")` i et `row_scope` gjør høyresiden til variabelen `input.txt`, og `validateSpec` avviser den med `VAR_OUT_OF_SCOPE`. En streng med aliassti inne i `e.exists` avvises med `LIKELY_UNBOUND_ALIAS_LITERAL`, og `allow.owner()` eller `allow.self()` i `view.access` avvises med `VAR_OUT_OF_SCOPE`. `user_entity.visibility.fields` med bare `name` beholder standardpolicyen for `email`. Med `auth.roles` uten `admin` avviser `validateSpec` spec-en med `UNKNOWN_ROLE` på `$.entities.User.visibility.fields.email`, og for et `f.choice(...)` uten `managed_by_roles` på `$.choice_sets.<key>.managed_by_roles`; begge forsvinner når utvikleren oppgir egne verdier. Mønsteret i punkt 3 under validerer og gir én `forbid` med `and` av de to vilkårene.

**Forslag til endring.**
1. `docs/AUTHORING-GUIDE.md`, §3, etter linje 179 (etter kodeblokken): legg til tabellen under.
2. `docs/AUTHORING-GUIDE.md`, §4, etter linje 185: legg til avsnittet «String operands» og listen over variabler per sammenheng under.
3. `docs/AUTHORING-GUIDE.md`, §3, i kodeblokken etter linje 178: legg til mønsteret for «unntatt admin» under.
4. `docs/AUTHORING-GUIDE.md`, §1, etter linje 129: legg til «Entries in `user_entity.visibility.fields` are merged with the default `email` policy (self or admin); list `email` only to change it. If you declare `entity("User")` yourself, `user_entity` is ignored and no default `email` policy is applied.» Siste setning strykes når `spec-1` er rettet.
5. `docs/AUTHORING-GUIDE.md`, §1, samme sted: legg til «Two defaults name the role `admin`: the default `email` policy on `User` and the default `managed_by_roles` of `f.choice(...)`. If `auth.roles` has no `admin`, validation fails with `UNKNOWN_ROLE`; declare your own `email` policy in `user_entity.visibility.fields` and pass `managed_by_roles` to every `f.choice(...)`.»

```md
<!-- section 3, after line 179 -->
| Rule | In `entity.visibility` and `view.row_scope` | In `command.access` |
|---|---|---|
| `allow.public()` | `true` | `true` |
| `allow.authenticated()` | `actor.id != null` | same |
| `allow.self()` | `row.id == actor.id` | `target.id == actor.id` |
| `allow.owner(field = "created_by_id")` | `row.<field> == actor.id` | `target.<field> == actor.id` |
| `allow.role(...roles)` | `actor.role == r`, or `actor.role in [...]` | same |
| `allow.actorKind(...kinds)` | `actor.kind == k`, or `actor.kind in [...]` | same |

`forbid.*` rules compile the same way. `allow.any()` with no rules is `false`; `allow.all()` with no rules is `true`. `view.access` has no `row.*`: `allow.self()` and `allow.owner()` fail validation there with `VAR_OUT_OF_SCOPE`. They fail the same way in the `access` of a command that has no `target`.

<!-- section 4, after line 185 -->
- **String operands:** a string that matches `/^(row|actor|input|target|loaded|param)\.[a-zA-Z0-9_.]+$/` is a variable; every other string is a literal. Use `e.lit("row.x")` for a literal that looks like a path. Inside `exists`, refer to the alias with `e.col(alias, field)`; the string `"m.user_id"` is a literal and fails validation with `LIKELY_UNBOUND_ALIAS_LITERAL`.
- **Variables per context:** `actor.id`, `actor.role` and `actor.kind` everywhere except invariants. `entity.visibility`: `row.*`. Invariants: `row.*` only. `view.access`: `param.*` (no `row.*`, no `exists`). `view.row_scope`: `row.*`, `param.*`. `command.access`: `input.*`, plus `target.*` and `loaded.<target name>.*` when the command declares a `target`.
```

Mønsteret for «unntatt admin» (punkt 3):

```ts
// "Unless admin": forbid cancelled rows for everyone except admins
forbid: forbid.all(
  forbid.where(e.eq("row.status", "cancelled")),
  forbid.where(e.neq("actor.role", "admin")),
)
```

**Regresjonstest.** Ny test i `packages/srv-spec/test/spec.test.ts` som låser tabellen: `desugarPolicy(allow.owner(), "entity").permit[0]` skal være `{ op: "eq", left: { var: "row.created_by_id" }, right: { var: "actor.id" } }`, og med `"command"` skal venstresiden være `target.created_by_id`; tilsvarende for `allow.self()`, `allow.authenticated()`, `allow.public()` og for `allow.any()` og `allow.all()` uten regler.

**Utprøvd.** Ja, i en kopi av repoet: kjørte hver rad i tabellen gjennom `desugarPolicy` og de siterte tilfellene gjennom `validateSpec`, og la inn regresjonstesten; uttrykkene og feilkodene stemte, og mønsteret for «unntatt admin» skjulte kansellerte rader for et medlem og viste dem for en admin i en ny app, men callback-formen `(m) => e.eq(m.user_id, ...)` typesjekket ikke under `noUncheckedIndexedAccess`, så teksten anbefaler nå bare `e.col`; `pnpm test` ga 98 av 98 (88 fra før, de 2 nye regresjonstestene her og i [DOC-10](#doc-10), og 8 i prøveappen).

<a name="doc-10"></a>

### DOC-10: `docs/AUTHORING-GUIDE.md` mangler kontrakten for handlere, HTTP-kall og tester

- **Alvorlighet:** middels · **Omfang:** M · **Endrer formatet:** nei
- **Status:** Observert i utviklereksperimentet
- **Funn:** – (se også `runtime-8`, `runtime-7`, `runtime-20`, `sql-19`)
- **Sted:** `docs/AUTHORING-GUIDE.md:209-244`, `packages/srv-codegen/src/emit-router.ts:77-94`, `packages/srv-codegen/src/emit-router.ts:250-312`, `packages/srv-codegen/src/emit-router.ts:700-724`, `packages/srv-codegen/src/emit-types.ts:102-119`, `packages/srv-codegen/src/emit-types.ts:239-250`, `packages/srv-codegen/src/emit-testing.ts:8`, `packages/srv-sql/src/guarded-cte.ts:261-264`

**Hva er galt.** §6 til §8 beskriver svarene, men ikke det en utvikler må vite for å skrive en handler, en klient uten SDK eller en test. Dette mangler: forespørselskroppen for views og hva som skjer med for høy `limit`; hvordan en handler kaster en deklarert feil, og hva som skjer med en kode som ikke er deklarert; hva `insert()` og `update()` fyller ut selv; at `ctx.tx` og `ctx.target` ikke filtreres av radpolicy og feltpolicy; at validering av choice sets i steg 6 bare gjelder inputfelt deklarert med `f.choice("set_key")`; en samlet liste over innebygde feilkoder; formatet på `Idempotency-Key`; og hvordan entitetsrader seedes i tester. §8 sier dessuten `{ handlers, ports? }`, men `ports` er påkrevd når spec-en deklarerer porter.

**Når det slår til.** Ved første handler og første test i en ny app. Det meste kan leses ut av egen `gen/types.ts` og `gen/handlers.ts`, så ingen stopper opp. To av punktene gir stille feil hvis de gjettes galt: et inputfelt deklarert som `f.uuid()` i stedet for `f.choice(...)` blir ikke kontrollert mot `_srv_options`, og en handler som returnerer en rad fra `ctx.tx`, kan sende ut felt en feltpolicy skulle skjult (se `runtime-8`).

**Bevis.** I utviklereksperimentet fant agenten feilklassene og signaturen til `SrvDomainError` i sin egen `gen/types.ts`, formen på `ctx.target` i `gen/handlers.ts` og tabellnavnene i `gen/schema.sql`, og måtte sette en status med `h.db.execute('UPDATE "activity" SET "status" = ? WHERE "id" = ?')` fordi harnessen ikke kan seede entitetsrader. En test som forventet innsettingsrekkefølge i en `has_many`-include, feilet 5 av 5 ganger fordi ID-er laget i samme millisekund ikke er stigende (se `sql-19`). Koden viser resten: `parseIdempotencyKey` godtar 1 til 128 tegn fra `[a-zA-Z0-9._:-]`, med eller uten doble anførselstegn; `limit` klemmes stille til `max_limit` i `packages/srv-sql/src/guarded-cte.ts:264`; `emitTesting` gjør `ports` påkrevd når spec-en har porter.

**Forslag til endring.**
1. `docs/AUTHORING-GUIDE.md`, §6, etter linje 217: legg til de tre punktene under «section 6».
2. `docs/AUTHORING-GUIDE.md`, §7, etter linje 234: legg til punktene og tabellen under «section 7».
3. `docs/AUTHORING-GUIDE.md:241`: erstatt «Accepts `{ handlers, ports? }`.» med «Accepts `{ handlers }`, plus `ports` (required) when the spec declares ports.»
4. `docs/AUTHORING-GUIDE.md`, §8, etter linje 244: legg til de to punktene under «section 8». Det siste strykes når `sql-19` er rettet.
5. `docs/AUTHORING-GUIDE.md:205`: erstatt punktet med «`query_limits`: `{ default_limit?, max_limit?, max_depth? }`, on a view or on an entity. A view's object replaces the entity's for `default_limit` and `max_limit` (keys it omits fall back to 25 and 100, not to the entity's values); `max_depth` falls back from view to entity to 2.»

```md
<!-- section 6 -->
- **Raising a declared error:** every key of `command.errors` becomes a class in `gen/types.ts` named `<Code>Error` (or `<Code>` when the code already ends in `Error`). `throw new ItemNotFoundError("message")` rolls the transaction back and returns the declared status. The base class is `SrvDomainError(code, httpStatus, message, fieldErrors?)`; a handler that throws it with a code that is not in `command.errors` still gets that code and status returned.
- **Repositories and `ctx.target`:** `ctx.tx.<Entity>.insert(data)` fills `id`, `created_at`, `updated_at`, field defaults (so `version` starts at 1) and `created_by_id` (the actor's id) when omitted, and drops keys that are not fields. `update(id, patch)` sets `updated_at` and increments the `optimistic_lock` field. `ctx.target.<name>` is the full target row. Neither is filtered by `entity.visibility`; do not return fields the caller may not see.
- **Choice fields in `input`:** Step 6 validates a value against `_srv_options` only when the input field is declared with `f.choice("set_key")`. An input declared as `f.uuid()` is not checked.

<!-- section 7 -->
- **View request body:** `{ params?, sort_by?: [{ field, dir }], cursor?, limit? }`. `limit` must be an integer of at least 1 (otherwise `422 ValidationError`), defaults to `default_limit` (25 unless `query_limits` sets it) and is silently clamped to `max_limit` (100 unless set). Pass `page_info.next_cursor` back as `cursor`.
- **`Idempotency-Key` header:** 1 to 128 characters from `[a-zA-Z0-9._:-]`, bare or wrapped in double quotes (the test harness sends it quoted). Anything else is `400 InvalidIdempotencyKey`. A stored key expires after `idempotency_ttl_seconds` (default 86400).
- **Built-in problem codes:**

| Status | `code` |
|---|---|
| 400 | `MissingIdempotencyKey`, `InvalidIdempotencyKey` |
| 401 | `Unauthorized` |
| 403 | `ClientNotAllowed`, `ActorKindNotAllowed`, `Forbidden` |
| 404 | `ViewNotFound`, `CommandNotFound`, `ChoiceSetNotFound`, `OptionNotFound`, `NotFound` |
| 405 | `MethodNotAllowed` (option endpoints) |
| 409 | `IdempotencyConflict`, `UniqueConflict`, `OptionExists`, `VersionConflict` (default `conflict_error`) |
| 422 | `ValidationError`, `IdempotencyKeyReused`, `InvalidOption`, `OptionArchived`, `InvariantViolation`, `ForeignKeyViolation` |
| 500 | `InternalError` |

<!-- section 8 -->
- **Seeding entity rows:** the harness seeds users and options only. Create other rows through commands, or with `harness.db.execute(sql, params)`. The table name is the entity name in snake_case (`FollowUpNote` becomes `follow_up_note`) unless the entity sets `table`.
- **Ordering in tests:** rows created within the same millisecond can sort in any order on `(created_at, id)`; do not assert insertion order for them.
```

**Regresjonstest.** Ny test i `packages/srv-codegen/test/codegen.test.ts` som holder kodelisten i takt med koden. Den henter kodene fra generert `router.ts` og `views.ts` og krever at hver av dem står i `docs/AUTHORING-GUIDE.md`:

```diff
--- a/packages/srv-codegen/test/codegen.test.ts
+++ b/packages/srv-codegen/test/codegen.test.ts
@@ -1,3 +1,4 @@
+import { readFileSync } from "node:fs";
 import {
   allow,
   command,
@@ -319,4 +320,18 @@ describe("@srv/codegen", () => {
     expect(projTool.inputSchema.properties.sort_by).toBeDefined();
   });
+
+  it("AUTHORING-GUIDE lists every built-in problem code the generated runtime returns", () => {
+    const files = generateAll(taskHubSpec(), { dialect: "sqlite" });
+    const src = `${files.get("router.ts")}\n${files.get("views.ts")}`;
+    const codes = new Set<string>();
+    for (const m of src.matchAll(/problemResponse\(\s*\d+,\s*"(\w+)"/g)) codes.add(m[1]!);
+    for (const m of src.matchAll(/new SrvDomainError\(\s*"(\w+)"/g)) codes.add(m[1]!);
+    expect(codes.size).toBeGreaterThan(15);
+    const guide = readFileSync(
+      new URL("../../../docs/AUTHORING-GUIDE.md", import.meta.url),
+      "utf8",
+    );
+    expect([...codes].filter((code) => !guide.includes(`\`${code}\``))).toEqual([]);
+  });
 });
```

**Utprøvd.** Ja, i en kopi av repoet: la tabellen inn i `docs/AUTHORING-GUIDE.md` og testen over inn i `codegen.test.ts`; testen besto med tabellen og feilet da `OptionExists` ble tatt ut av den, og de 22 kodene i `examples/taskhub/gen/router.ts` og `gen/views.ts` står alle i tabellen; utsagnene om `insert()`, feilklasser, `f.choice`-validering, `Idempotency-Key`, `limit` og seeding ble kjørt gjennom `createTestHarness` i en ny app og stemte; `pnpm test` ga 98 av 98 (88 fra før, de 2 nye regresjonstestene her og i [DOC-9](#doc-9), og 8 i prøveappen).

<a name="doc-11"></a>

### DOC-11: Første snapshot, lesing av auth-matrisen og den gamle `srv.json` er ikke dokumentert

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Observert i utviklereksperimentet
- **Funn:** – (se også `guardrails-3`, `guardrails-4`, `guardrails-12`)
- **Sted:** `AGENTS.md:11-13`, `AGENTS.md:20`, `AGENTS.md:26`, `docs/AUTHORING-GUIDE.md:245-254`, `packages/srv-cli/src/test-auth.ts:32-47`, `packages/srv-cli/src/test-auth.ts:908-937`, `packages/srv-cli/src/test-auth.ts:978-1036`, `packages/srv-cli/src/commands.ts:194-196`

**Hva er galt.** Tre steg i arbeidsflyten forutsetter kunnskap som ikke står noe sted. Første kjøring av `srv test-auth --snapshot` avslutter med exit-kode 1 og «Snapshot missing», og eneste vei videre er `--update-snapshot`, som `AGENTS.md:26` forbyr uten at et menneske har sett matrisen; flyten for første snapshot er ikke beskrevet. Ingen dokumenter forklarer hvordan matrisen leses: hva `ALLOWED`, `ALLOWED:own_target` og `ALLOWED:any_target` betyr, hvilke syntetiske data som seedes, og hva matrisen ikke viser. `AGENTS.md:12` ber om `srv diff <old.srv.json> dist/srv.json`, men sier ikke at `srv build` overskriver `dist/srv.json`, slik at den gamle filen må hentes fram før sammenligningen.

**Når det slår til.** Første gang `srv test-auth` kjøres i en ny app, og hver gang et menneske skal godkjenne en matrise. Feillesing går utover sikkerhetsvurderingen: en celle med `DENIED:Forbidden` kan gjelde en kommando rollen faktisk kan kalle, og et view med `rows: 0` låser ingenting om hvilke felt som er synlige.

**Bevis.** I utviklereksperimentet stoppet første kjøring med `Snapshot missing: ... (run with --update-snapshot after human review)` og exit-kode 1. Matrisen viste `signUp` som `DENIED:Forbidden` for deltakerrollen, selv om deltakere kan melde seg på; policyen binder `input.participant_id` til `actor.id`, og `evalCommandAccess` evaluerer med tom `input` (`packages/srv-cli/src/test-auth.ts:433` og `:446`). Det offentlige viewet viste `rows: 0` og ingen felt for alle aktører, fordi ingen syntetisk rad oppfylte `row_scope`. Felt i inkluderte relasjoner sto ikke i matrisen. Den gamle `srv.json` måtte kopieres til side for hånd før hver ny bygging.

**Forslag til endring.**
1. `docs/AUTHORING-GUIDE.md`, §8, etter linje 253: legg til punktene «First snapshot» og «Reading the matrix» under.
2. `AGENTS.md:12`: legg til en linje før kommandoen: «`srv build` overwrites `dist/srv.json`. Take the old file from git first: `git show HEAD:examples/<app>/dist/srv.json > old.srv.json`.» `dist/srv.json` er sjekket inn for eksemplene, så dette krever ingen kodeendring.
3. `AGENTS.md:26` og `STARTER_AGENTS_MD` i `packages/srv-cli/src/commands.ts:110`: legg til «For the first snapshot, present the full matrix (`srv test-auth dist/srv.json --json > matrix.json`) instead of a diff.»
4. De blinde flekkene selv eies av `guardrails-3` og `guardrails-4`, og avkortingen i en pipe av `cli-hygiene-2`. Når de er rettet, oppdateres «Reading the matrix». Endringer i hva matrisen inneholder, endrer også det `srv test-auth` skriver ut; da må snapshotene oppdateres, og `AGENTS.md` krever at et menneske ser gjennom differansen i matrisen først.

```md
- **First snapshot:** the first `srv test-auth --snapshot <path>` run exits 1 with `Snapshot missing`. Write the matrix to a file with `srv test-auth dist/srv.json --json > matrix.json` (output sent through a pipe is cut off at 64 KiB), have a human review it, then run once with `--update-snapshot` and commit the snapshot.
- **Reading the matrix:** keys are `<client>:<role>`. Anonymous clients use the role `anonymous`; agent clients are evaluated with `default_role` only.
  - Synthetic data: per entity one row owned by test user A (`<table>_a`), one owned by test user B (`<table>_b`) and one with nullable fields set to `null` (`<table>_a_null`), plus one row owned by B for each enum value named in a `forbid` of the row policy; per choice set one active and one archived option.
  - Views: `DENIED:ClientNotAllowed`, `DENIED:Forbidden`, or `{ allowed, rows, visible_fields, omitted_fields }`. `rows: 0` means no synthetic row passed the row policy, the `row_scope` and the required `where` filters (their params are synthetic too); the entry then says nothing about field visibility. Fields of included relations are never listed.
  - Commands: `ALLOWED` (command without a target), `ALLOWED:any_target` (allowed on both `<table>_a` and `<table>_b`), `ALLOWED:own_target` (allowed on exactly one of them), `DENIED:ClientNotAllowed`, `DENIED:Forbidden`. For a `User` target the two rows are the actor's own user row and another user's. Policies are evaluated with an empty `input`, so a rule such as `input.participant_id == actor.id` shows `DENIED:Forbidden` even though the role can call the command.
  - Cover commands with `input.*` rules and views with `rows: 0` in your own harness tests; the snapshot does not protect them.
```

**Regresjonstest.** Ingen for teksten. Testen «test-auth runs invariants, writes snapshot, passes match, and fails on drift» i `packages/srv-cli/test/cli.test.ts:182` kan utvides med en kontroll av at meldingen ved manglende snapshot inneholder `--update-snapshot after human review`, slik at dokumentasjonen og meldingen ikke glir fra hverandre.

**Utprøvd.** Ja, i en kopi av repoet: kjørte første `srv test-auth --snapshot` i en ny app (exit-kode 1 og «Snapshot missing: ... (run with --update-snapshot after human review)»), skrev matrisen for `examples/nexus-erp` med `--json` til fil (223 537 byte, gyldig JSON) og gjennom en pipe (65 536 byte, avkortet), og hentet en gammel `srv.json` med `git show`; teksten ber derfor om skriving til fil; ingen kode ble endret.

<a name="doc-12"></a>

### DOC-12: `AGENTS.md` forbyr endring av `src/auth.ts`, mens startmalen bare er en plassholder

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Observert i utviklereksperimentet
- **Funn:** – (se også `runtime-12`, `cli-hygiene-12`, `examples-12`, `blackbox-14`)
- **Sted:** `AGENTS.md:25`, `examples/taskhub/AGENTS.md:15`, `packages/srv-cli/src/commands.ts:57-69`, `packages/srv-cli/src/commands.ts:109`, `docs/AUTHORING-GUIDE.md:221-234`

**Hva er galt.** Regelen «Do NOT modify `src/auth.ts` or weaken client/actor checks» møter en `authenticate()` fra `srv init` som stoler på hodene `x-user-id` og `x-user-role`, setter rollen `member` som standard gjennom en `as`-cast, og alltid returnerer `clientId: "web"` og `authMethod: "session"`. En agent som følger reglene, kan ikke få serveren til å autentisere mobil-, agent- eller anonymklienter. Ingen dokumenter beskriver hva `authenticate()` skal returnere, eller hvordan en app med flere klienter skal få en riktig implementasjon.

**Når det slår til.** I alle nye apper fra `srv init` som har andre klienter enn én `web`-klient med `session`, eller roller uten `member`. Tester gjennom `createTestHarness` merker det ikke, fordi harnessen har sin egen `authenticate`.

**Bevis.** I utviklereksperimentet lot agenten `src/auth.ts` stå urørt på grunn av regelen, og serveren fra `src/server.ts` kunne derfor ikke autentisere mobil- og agentklientene i appen. Filen typesjekket likevel mot en app uten rollen `member`, på grunn av casten i `packages/srv-cli/src/commands.ts:61`. Alle 116 testene var grønne.

**Forslag til endring.**
1. `AGENTS.md:25`, `examples/taskhub/AGENTS.md:15` og `STARTER_AGENTS_MD` i `packages/srv-cli/src/commands.ts:109`: erstatt punktet med teksten under. I `examples/taskhub/AGENTS.md` holder det med første setning, fordi appen ikke bruker plassholderen.
2. `docs/AUTHORING-GUIDE.md`, §7, etter linje 234: legg til punktet om kontrakten for `authenticate(req)` under.
3. At startmalen selv merkes som plassholder og slutter å stole på hoder fra klienten, eies av `runtime-12` og `cli-hygiene-12`.

```md
<!-- AGENTS.md, Forbidden section -->
- Do NOT weaken `src/auth.ts` (identity, role, client and auth-method checks) without explicit human approval. Replacing the `srv init` placeholder with a real `authenticate()` is required setup; present the new file to a human.

<!-- docs/AUTHORING-GUIDE.md, section 7 -->
- **`authenticate(req)` contract:** return `null` for an unauthenticated request, otherwise `{ actor: { id, role, kind }, clientId, authMethod }`. On `null` the router treats the caller as the spec's anonymous client where the view or command lists one, and answers `401` otherwise. It also answers `401` unless `authMethod` equals the client's `auth`, and `403 ActorKindNotAllowed` unless `actor.kind` equals the client's `actor_kind`. Derive `clientId`, `role` and `kind` from the verified credential (session, token or key record), never from request headers the caller controls. `examples/taskhub/src/auth.ts` binds client, role and auth method to token records and can serve as a model; its tokens are hard-coded, so it is not production authentication.
```

**Regresjonstest.** Utvid testen «init scaffolds spec/ and src/ without overwriting existing files» i `packages/srv-cli/test/cli.test.ts:23` med en kontroll av at `AGENTS.md` fra `runInit` inneholder setningen om plassholderen.

<a name="doc-13"></a>

### DOC-13: Ingen dokumenter sier at `entity.visibility` bare gjelder views, ikke kommandoer

- **Alvorlighet:** middels · **Omfang:** S · **Endrer formatet:** nei
- **Status:** Observert under verifiseringen
- **Funn:** – (se også `runtime-10`, `runtime-8`, `sql-9`, `examples-1`, `blackbox-2`)
- **Sted:** `docs/AUTHORING-GUIDE.md:198-203`, `docs/AUTHORING-GUIDE.md:211-217`, `docs/SRV-1-SPEC.md:156-157`, `packages/srv-codegen/src/emit-router.ts:735-738`, `packages/srv-codegen/src/emit-router.ts:756`, `packages/srv-format/src/validate.ts:1147`, `packages/srv-sql/src/guarded-cte.ts:311-341`

**Hva er galt.** Radpolicy og feltpolicy i `entity.visibility` håndheves bare når rader leses gjennom et view. I en kommando henter ruteren target-raden med en ren `SELECT`, `ctx.tx` er ufiltrert, og `exists` i `command.access` kan bare brukes når kommandoen har et `target`. En kommando som oppretter rader under en forelder, er derfor ikke beskyttet av forelderens radpolicy, og medlemskap må kontrolleres ved å deklarere forelderen som `target`. Views har en tilsvarende uuttalt grense: `view.where` er enkeltfiltre som kombineres med AND, så et søk over flere kolonner må skrives som `e.or(...)` i `view.row_scope`, som evalueres mot basistabellen før feltpolicyene. Ingen av dokumentene sier noe av dette, og DSL-en har ikke noe eget begrep for tenant.

**Når det slår til.** I apper der tilgang følger medlemskap i en tenant, en organisasjon eller et prosjekt, og kommandoer oppretter rader under forelderen. For views: når et søk skal dekke flere kolonner og minst én av dem har feltpolicy. Det slår ikke til når tilgangen til en kommando bare følger rolle eller eierskap til target-raden.

**Bevis.** I `examples/nexus-erp` deklarerer 2 av 20 kommandoer forelderen som `target`, og 17 av 19 prøvde kommandoer svarte 200 for et medlem av en annen tenant (se `examples-1`). I en ny app laget for denne kontrollen ga `exists` i `access` på en kommando uten `target` feilen `EXISTS_NO_BASE_ENTITY`. Med forelderen som `target` og eksempelet under fikk et medlem 200, et medlem av en annen organisasjon 403 `Forbidden` og en ID som ikke fantes, 403. Et view med `row_scope` lik `e.or(e.contains("row.title", "param.q"), e.contains("row.secret_note", "param.q"))`, der `secret_note` har feltpolicy, besto `srv check` med 0 advarsler; en aktør uten tilgang til feltet fikk raden tilbake når søkestrengen traff verdien, og ingen rad da ett tegn i strengen ble endret.

**Forslag til endring.**
1. `docs/AUTHORING-GUIDE.md`, §6, etter linje 217: legg til punktet «Where `entity.visibility` applies» og eksempelet under.
2. `docs/AUTHORING-GUIDE.md`, §5, etter linje 202: legg til punktet «Filters and search» under.
3. `docs/SRV-1-SPEC.md:156`: legg til setningen «The target row is loaded without applying `entity.visibility`.» Den strykes dersom `runtime-10` rettes ved at ruteren bruker radpolicyen når target lastes.
4. Kodeendringene eies av andre funn: lasting av target uten radpolicy under `runtime-10`, ufiltrert `ctx.tx` og `ctx.target` under `runtime-8`, en advarsel i `srv check` når `row_scope` sammenligner et felt som har feltpolicy, med en parameter under `sql-9`, og manglende tenant-predikater i eksemplene under `examples-1`.

```md
<!-- docs/AUTHORING-GUIDE.md, section 6 -->
- **Where `entity.visibility` applies:** row and field policies are enforced when rows are read through a view. Commands do not use them: the target row is loaded with a plain `SELECT`, and `ctx.tx` repositories are unfiltered. Everything a command must check has to be in `command.access` or in the handler. `exists` in `command.access` needs a `target` (without one the spec fails with `EXISTS_NO_BASE_ENTITY`), so a command that creates rows under a parent declares the parent as its target, as in the example below.

<!-- docs/AUTHORING-GUIDE.md, section 5 -->
- **Filters and search:** `where` entries are combined with AND, and each compares one field with one param. A search across several columns has to be an `e.or(...)` inside `row_scope`. `row_scope` is evaluated on the base table before field policies are applied: never compare `param.*` with a field that has a field policy, because the returned rows reveal its value to callers who may not read it.
```

Eksempelet (punkt 1):

```ts
// Only members of the organisation may create items in it.
// Org declares: relations: { memberships: rel.hasMany("OrgMember", "org_id") }
const createWorkItem = command("createWorkItem", {
  input: { org_id: f.uuid(), title: f.string().length(1, 200) },
  output: { item_id: f.uuid() },
  errors: { OrgNotFound: 404 },
  target: {
    name: "org",
    entity: Org,
    by: "org_id",
    on_not_found: "forbid",
    not_found_error: "OrgNotFound",
  },
  access: allow.all(
    allow.role("member", "admin"),
    allow.where(e.exists("memberships", "m", e.eq(e.col("m", "user_id"), "actor.id"))),
  ),
  writes: [WorkItem],
});
```

**Regresjonstest.** Ingen for teksten. Når mønsteret tas i bruk i `examples/nexus-erp` (se `examples-1`), bør `examples/nexus-erp/test/nexus-erp.e2e.test.ts` kreve 403 for et medlem av en annen tenant på hver kommando som oppretter rader.

**Utprøvd.** Ja, i en kopi av repoet: bygde en ny app med eksempelet over, et view med OR-søk i `row_scope` og tester gjennom `createTestHarness`; resultatene står under Bevis, og eksempelet validerer med 0 feil og 0 advarsler; ingen kode i pakkene ble endret.

### Mindre funn

| Nr | Funn | Hva | Forslag | Omfang |
|---|---|---|---|---|
| <a name="doc-14"></a>DOC-14 | – (se også `runtime-13`, `cli-hygiene-4`, `blackbox-11`, `examples-6`, `sql-21`) | Siste steg i README Quick Start (`README.md:74-76`) virker ikke: etter `pnpm --filter taskhub build` stopper `pnpm --filter taskhub start` med `ENOENT` for `dist/gen/schema.sqlite.sql` og deretter for `dist/clients/web-ui/index.html`, fordi `tsc` ikke kopierer de to filene. Med begge kopiert for hånd starter serveren. | Rett `build`-skriptet i `examples/taskhub/package.json` slik `cli-hygiene-4` beskriver, og behold teksten. Inntil da legges de to `cp`-kommandoene fra tabellen «Påstander som ikke holder» inn mellom linje 75 og 76. | S |
| <a name="doc-15"></a>DOC-15 | – | En `has_many`-include kan ikke filtreres: `ViewIncludeInput` har bare `fields`, `limit`, `sort_by` og `include` (`packages/srv-spec/src/builders.ts:51-56`), og dokumentasjonen sier det ikke. I utviklereksperimentet ble kravet «bare aktive påmeldinger» løst med en `forbid` på radpolicyen til hele entiteten, som endrer hva alle views viser. | Legg til i `docs/AUTHORING-GUIDE.md:204` at en include ikke har `where`, og vis mønsteret: et eget view med `from` lik barne-entiteten og `row_scope: allow.where(e.eq("row.status", "active"))`. Et `where`-felt på `ViewIncludeDef` ville endret det frosne formatet (skjemaet har `additionalProperties: false`) og hører hjemme i `srv/2`. | S |
| <a name="doc-16"></a>DOC-16 | – | `view.access` kan ikke bruke `exists` (`EXISTS_NOT_ALLOWED_IN_VIEW_ACCESS`, `packages/srv-format/src/validate.ts:1104-1110`), så «koordinator for akkurat denne aktiviteten» må ligge i `row_scope`, og en uvedkommende får 200 med tom liste i stedet for 403. Dette er tilsiktet design og nevnt som ikke-mål i `docs/LESSONS-LEARNED.md:100`; konsekvensen for svaret står ikke i forfatterveiledningen. | Ingen kodeendring; dokumenter det i `docs/AUTHORING-GUIDE.md` §5 etter linje 203: «Relationship checks belong in `row_scope`. A caller who fails only the `row_scope` receives `200` with an empty `items` array, not `403`.» | S |
| <a name="doc-17"></a>DOC-17 | `spec-17` | `docs/AUTHORING-GUIDE.md` utelater reelle opsjoner og har småfeil: `table` på entiteter er ikke nevnt, standardverdien `"optional"` for `idempotency` mangler i linje 215 (`packages/srv-spec/src/desugar.ts:460`), det står ikke at en ferdig `SrvSpec` sendes uendret gjennom `desugarService`, og linje 188 sier «3 arguments» om `e.existsFrom`, som tar 4. `packages/srv-spec/src/policy.ts:39` og startmalen i `packages/srv-cli/src/commands.ts:119` sier «7 access patterns», mens `allow` har 9 byggere og startmalen mangler `actorKind`. Funnet er ikke uavhengig verifisert, men linjene er kontrollert mot koden her. Regelen for strenger som blir variabler dekkes av [DOC-9](#doc-9), og `query_limits` av [DOC-10](#doc-10) punkt 5. | Rett linje 188 til «3 arguments for `e.exists`, 4 for `e.existsFrom`», skriv «(default `"optional"`)» i linje 215, nevn `table` (standard er entitetsnavnet i snake_case) sammen med `track_creator` i linje 152, legg til etter linje 129 at `desugarService` sender en ferdig `SrvSpec` (et objekt med `format: "srv/1"`) uendret videre, og erstatt «7 access patterns» med listen fra `AGENTS.md:35` begge steder. | S |
| <a name="doc-18"></a>DOC-18 | `examples-19` | Rekkevidden til DSL-en står ikke samlet noe sted. Eksemplene viser hva som er direkte støttet (unike og sammensatte indekser, JSON-kolonner, enum og choice sets, `include`, keyset-paginering, optimistisk lås, idempotens, anonym tilgang), hva som må emuleres i spec og handlere (mange-til-mange, tenant-isolasjon med medlemskapsentitet og `e.exists` på hver entitet, myk sletting, tilstandsmaskiner, revisjonslogg, massearbeid) og hva som mangler (aggregater, totalantall ved paginering, OR-filtre valgt av klienten, sammensatte primærnøkler, tidsbaserte policyer, filopplasting, bakgrunnsjobber, levering fra outbox, migrering). Bare seks ikke-mål er nevnt i `docs/LESSONS-LEARNED.md:95-100`. Funnet er ikke uavhengig verifisert. | Legg til en tredelt liste «Supported / Pattern / Not supported» i `docs/LESSONS-LEARNED.md` §4 etter linje 100 med punktene over, og vis til eksempelet i [DOC-13](#doc-13) for tenant-isolasjon. En førsteklasses tenant-nøkkel og typede, nestede kommandoinput ville endret det frosne formatet og hører hjemme i `srv/2`; se også `examples-1`. | S |
| <a name="doc-19"></a>DOC-19 | – (se også `runtime-18`, `sql-11`) | Dokumentasjonen sier ikke hvilke indekser som lages automatisk (bare enkeltkolonneindekser på fremmednøkler, `packages/srv-spec/src/desugar.ts:285-327`), at et view med likhetsfilter og sortering trenger en sammensatt indeks deklarert for hånd, at SQLite-adapteren bare setter `PRAGMA foreign_keys = ON` (`packages/srv-sql/src/adapter.ts:54`) og dermed kjører med rollback-journal, `synchronous=FULL` og uten `busy_timeout`, eller at `_srv_idempotency` og `_srv_outbox` vokser med om lag 730 byte per kommando og aldri ryddes. `docs/AUTHORING-GUIDE.md:156-157` har én linje om `indexes:`. I ytelseseksperimentet tok en side 51 til 95 ms for et prosjekt med 50 000 rader i en tabell med 1 million rader, mot 0,69 ms med en indeks på `(project_id, created_at, id)`. | Legg til et punkt i `docs/AUTHORING-GUIDE.md` etter linje 157: «Apart from uniqueness constraints, the only indexes created automatically are single-column indexes on foreign-key columns (`f.ref`, `f.choice`, `created_by_id`). A view that filters on one column and sorts on others needs a composite index, for example `indexes: [{ fields: ["project_id", "created_at", "id"] }]`. `createSqliteAdapter` sets only `PRAGMA foreign_keys = ON`; journal mode, `synchronous` and `busy_timeout` keep SQLite's defaults. `_srv_idempotency` and `_srv_outbox` are never purged.» En indeks på denne formen med systemfeltene `created_at` og `id` besto `srv check` i en kopi av repoet. | S |
| <a name="doc-20"></a>DOC-20 | – | Påstandene i tabellen «Påstander som bare delvis holder» som ikke er dekket av [DOC-1](#doc-1) til [DOC-19](#doc-19), mangler et forbehold eller venter på en kodeendring under et annet funn. | Gå gjennom tabellen rad for rad: der raden viser til et funn, rettes koden under det funnet og teksten beholdes; ellers endres teksten slik raden foreslår. | M |

### Påstander som ikke holder

Av de 78 påstandene som ikke holdt fullt ut, er 13 registrert som usanne. De gjelder sju ulike setninger, fordi flere av gjennomgangene fant samme feil uavhengig av hverandre, så tabellen har 7 rader som dekker de 13 registreringene; antallet per rad står i parentes i første kolonne. Forslagene er på engelsk fordi dokumentene er det.

| Sted | Påstand | Hva som faktisk gjelder | Forslag til ny tekst |
|---|---|---|---|
| `README.md:74-76` (4) | «Run TaskHub live server + Web UI on http://localhost:3000»: `pnpm --filter taskhub build`, `pnpm --filter taskhub start` | `start` stopper med `ENOENT` for `examples/taskhub/dist/gen/schema.sqlite.sql`, og når den filen er på plass, for `dist/clients/web-ui/index.html`. `tsc` kopierer ingen av dem; med begge kopiert for hånd svarer serveren 200 på `GET /`. | Behold teksten når `build`-skriptet kopierer filene ([DOC-14](#doc-14)). Inntil da, mellom linje 75 og 76: `cp examples/taskhub/gen/schema.sqlite.sql examples/taskhub/dist/gen/` og `cp examples/taskhub/clients/web-ui/index.html examples/taskhub/dist/clients/web-ui/`. |
| `README.md:42` (2, den ene nevner også `docs/API-DESIGN-RATIONALE.md:131`) | «`AGENTS.md` workflow lock — Enforces `spec/ → srv build → srv check --json → srv diff → src/handlers/ → tsc --noEmit → srv test-auth → test`.» | `AGENTS.md` er tekst. Repoet har ingen CI-konfigurasjon og ingen git-hook, og `pnpm check` kjører verken `srv diff` eller `srv test-auth`. | «**`AGENTS.md` workflow** — Describes the required order `spec/ → srv build → srv check --json → srv diff → src/handlers/ → tsc --noEmit → srv test-auth → test`. Nothing in this repository enforces it: there is no CI configuration or git hook, and `pnpm check` runs neither `srv diff` nor `srv test-auth`.» ([DOC-1](#doc-1)) |
| `docs/API-DESIGN-RATIONALE.md:130` (1) | «Security-widening changes (...) fail CI until explicitly reviewed.» | Det finnes ingen CI, og ingen skript kjører `srv diff`. Kommandoen gir exit-kode 1 bare når noen kjører den med flagget og en gammel `srv.json` de selv har tatt vare på. | «Security-widening changes that `srv diff` recognises (...) make `srv diff --fail-on-security-review` exit 1. The repository ships no CI configuration; wire the command into your own pipeline.» Full tekst i [DOC-1](#doc-1). |
| `docs/API-DESIGN-RATIONALE.md:131` (1) | «`AGENTS.md` enforces the exact edit-build-check-diff-gen-test workflow.» | Filen er instruksjoner; ingenting kjørbart følger med. | «`AGENTS.md` documents the edit-build-check-diff-gen-test workflow for humans and coding agents. Enforcement is left to the project's CI.» ([DOC-1](#doc-1)) |
| `docs/SRV-1-SPEC.md:181` (2) | «Any change to `packages/srv-format/srv-1.schema.json` or core constants is guarded by the Format Freeze Lock test» | Testen låser formatkonstanten, `additionalProperties` på rotnivå, fire enum-lister, `SCALAR_TYPES`, to konstanter og at fire egenskaper finnes. Etter omfattende endringer i skjemaet besto fortsatt alle 88 tester. | «The Format Freeze Lock test in `packages/srv-format/test/format.test.ts` pins (...). No other change to `srv-1.schema.json` is detected by any test.» Full tekst i [DOC-6](#doc-6). |
| `docs/LESSONS-LEARNED.md:84` (2, den ene oppgir linje 85) | «Always test SQLite AND PostgreSQL assumptions separately.» | Som beskrivelse av praksis i repoet stemmer det ikke: ingen test kjører SQL mot PostgreSQL, bare strengkontroller av generert DDL. Mutanter der PostgreSQL-adapteren aldri sender `BEGIN`, eller sender `COMMIT` i stedet for `ROLLBACK`, overlever alle 88 tester. | «**Test SQLite and PostgreSQL assumptions separately.** (...) Status in this repository: the suite executes SQLite only; PostgreSQL is covered by string assertions on the generated DDL and has no executing test.» Full tekst i [DOC-7](#doc-7). |
| `docs/API-DESIGN-RATIONALE.md:66` (1) | «(`403` for both missing and unauthorized records)» | Begge svarene er 403 med `code` lik `Forbidden`, men `detail` er «Access denied.» for manglende rad og `Actor is not allowed to execute command "<navn>".` for rad uten tilgang, så tilfellene kan skilles. | Behold teksten når `runtime-3` er rettet. Inntil da: «Status and `code` then match the response for an unauthorized caller, but the `detail` text differs, so the two cases can still be told apart.» Full tekst i [DOC-4](#doc-4). |

### Påstander som bare delvis holder

64 påstander holder delvis, og 1 lot seg ikke etterprøve (siste rad). Rader er slått sammen bare der flere registreringer siterer samme setning på samme sted; antallet står da i parentes, og tabellen har 53 rader som dekker de 65 registreringene. Der en rad viser til et DOC-nummer, står erstatningsteksten der.

| Sted | Påstand | Hva som mangler | Forslag |
|---|---|---|---|
| `README.md:3`, `docs/SRV-1-SPEC.md:3`, `docs/SRV-1-SPEC.md:179` | «Status: FROZEN»; «Requires `srv/2`: any change that ... breaks existing valid `srv/1` documents.» | Skjemafilen er uendret, men validatoren fikk 30 nye feilkoder etter frysingen, og seks dokumenter som var gyldige før, er ugyldige nå; ingenting håndhever frysingen. | Legg til forbeholdet fra [DOC-6](#doc-6) og rett koden; se også `format-13`. |
| `README.md:7`, `docs/SRV-1-SPEC.md:132`, `docs/API-DESIGN-RATIONALE.md:41-45` | Guarded CTE with row- and field-level security, «side-channel protection» | Holder for `view.where`, `extra_where`, sortering og cursor, men et `view.row_scope` som sammenligner et beskyttet felt med en parameter, røper verdien uten advarsel, og cursoren røper verdier i sorteringskolonner viewet ikke projiserer. | Legg til i `docs/SRV-1-SPEC.md:132` at `row_scope` evalueres mot basistabellen (se [DOC-13](#doc-13)), og rett koden; se også `sql-9`, `sql-10`. |
| `docs/SRV-1-SPEC.md:134`, `README.md:7`, `docs/LESSONS-LEARNED.md:73` | «NULL-safe keyset cursor pagination» | Riktig på SQLite (540 kombinasjoner uten feil), men på PostgreSQL går pagineringen i ring når sorteringsnøkkelen er `TIMESTAMPTZ` med mikrosekunder, og predikatet hindrer indeksoppslag (side 1999 kostet 32 ganger side 0 på SQLite). | Rett koden og behold teksten; se også `sql-6`, `sql-11`. |
| `README.md:8`, `docs/API-DESIGN-RATIONALE.md:13` | «strict transaction and capability sandbox», «transactional target locking», «transactional outbox» | Holder på PostgreSQL-adapteren; på SQLite-adapteren, som alle sju eksemplene og harnessen bruker, er transaksjonen ikke isolert mellom overlappende forespørsler. | Bruk teksten i [DOC-2](#doc-2) til `sql-1` er rettet; se også `runtime-1`. |
| `README.md:9` | «Tailored SDKs generated per client profile ..., plus OpenAPI 3.1 and MCP tool manifests.» | SDK-ene (29 klientfiler) og OpenAPI (7 av 7 dokumenter gyldige) holder, men MCP-filen er et eget JSON-manifest med nøkler utenfor MCP (`kind`, `endpoint`, `idempotency`), og repoet har ingen MCP-server. | Skriv «and a JSON tool manifest for use by an MCP server (no MCP server is included)»; se også `emitters-13`. |
| `README.md:14-15`, `packages/srv-codegen/src/generate.ts:47-49`, `docs/API-DESIGN-RATIONALE.md:17` (2) | «gen/ (never edited)», «src/ (100% manual)», «strict Generation Gap: never touches src/» | Stemmer med `--out gen`, men `srv gen --out src` sletter `src`, og `srv gen --out .` sletter hele prosjektet med exit-kode 0, fordi målmappen fjernes rekursivt før skriving. | Rett koden og kommentaren; se også `emitters-6`, `cli-hygiene-1`. |
| `README.md:33`, `packages/srv-sql/package.json:4` (2) | «DDL generator with `CHECK` invariants & `ON DELETE` (SQLite & PostgreSQL 18), and DB adapters (`node:sqlite` + `pg`)» | `CHECK` og `ON DELETE` genereres og håndheves på SQLite, men PostgreSQL-DDL lager ingen tabeller ved sirkulære fremmednøkler, feiler på PostgreSQL 17 og eldre, `pg` er ikke en avhengighet, og `int` er 32 bit der. | Bruk teksten i [DOC-7](#doc-7) og rett koden; se også `sql-4`, `sql-5`, `sql-7`, `examples-15`. |
| `README.md:33`, `docs/LESSONS-LEARNED.md:84` | DB adapters for both `node:sqlite` and `pg`, sammen med «Always test SQLite AND PostgreSQL assumptions separately.» | Adapteren finnes, og den genererte ruteren kjørte på PostgreSQL 16 for kommandoer, views, alternativer og outbox, men ingen test kjører der, og to feil finnes bare på PostgreSQL (utløp av idempotensnøkler, feilkode `22P02` blir til 500). | Bruk teksten i [DOC-7](#doc-7); se også `sql-5`, `runtime-5`, `emitters-2`. |
| `README.md:34` | «Deterministic emitters for ...» | Deterministisk på én maskin, men rekkefølgen bruker `localeCompare`: en spec med navnene `aaTaskList`, `checkoutQueue` og `AaLimitReached` ga 5 ulike filer under `nb_NO.UTF-8` og `en_US.UTF-8`. | Rett sorteringen i emitterne og behold teksten; se også `emitters-7`. |
| `README.md:36` (2) | «Reference app (4 clients, 3 views, 2 commands, dynamic `choice_sets`, Web UI + Admin CLI, ..., E2E & schema evolution tests)» | Tallene stemmer, men Web UI er én håndskrevet `index.html` som ikke bruker den genererte SDK-en, «Admin CLI» er en modul uten argumenttolking og `bin`, og «schema evolution»-testen kontrollerer bare `diffSpecs`; ingen database migreres. | Skriv «a web page and an admin client module» og «schema diff tests»; se også `examples-7`, `sql-13`. |
| `README.md:40` | «Locks permissions against `srv.auth-matrix.snap.json`.» | Av 30 mutanter som endret rettigheter, ble 15 fanget og 15 ga «Snapshot matched». | Bruk teksten i [DOC-3](#doc-3); se også `guardrails-3`, `guardrails-4`. |
| `README.md:40` | «Handles composite unique indexes, distinct-FK invariants, self-referencing FKs, and ReBAC `exists` BOLA checks.» | `srv test-auth` passerer for alle sju eksemplene selv om to av dem slipper kommandoer på tvers av tenants; verktøyet låser den deklarerte matrisen og ser ikke at en policy mangler et tenant- eller eierpredikat. | Legg til «It records what the spec declares; it cannot tell that a policy lacks a tenant or owner predicate.»; se også `examples-14`. |
| `README.md:41`, `AGENTS.md:11-13` (2) | «Flags `AGENT_EXPOSED`, `PUBLIC_ACCESS_ADDED`, `AUTH_METHOD_WEAKENED`, `CHOICE_SET_ROLES_WIDENED`, and `POLICY_WIDENED` for mandatory human approval.» | De fem typene finnes og slo ut for 16 av 44 svekkelser; 28 ble ikke flagget, sletting av feltpolicy eller `row_scope` merkes `POLICY_TIGHTENED`, den sjette typen `CLIENT_ADDED_TO_OP` er ikke nevnt, og «mandatory» håndheves ikke av noe. | Bruk teksten i [DOC-3](#doc-3) og [DOC-1](#doc-1); se også `format-1`, `format-2`, `guardrails-5`. |
| `README.md:43`, `docs/AUTHORING-GUIDE.md:240-242` | `createTestHarness`: «full 10-step command pipeline ... instead of mocks»; «Accepts `{ handlers, ports? }`» | Harnessen kjører den ekte `createServer` på `node:sqlite` i minnet, men `ports` er påkrevd når spec-en har porter, og harnessen arver adapterfeilen: 20 samtidige `createTask` ga ett svar med 200 og 19 med 500. | Rett linje 241 som i [DOC-10](#doc-10); se også `runtime-1`. |
| `README.md:44` (2) | «AI-friendly diagnostics — `srv check --json` / `srv test-auth --json` plus Levenshtein "Did you mean ...?" suggestions» | Flaggene finnes, og forslagene virker for nære skrivefeil, men strukturelt ugyldige spec-er gir stack trace uten JSON (om lag 20 % av enkeltmutasjonene), feil skrives til stderr med tom stdout, og `srv test-auth --json` kuttes ved 64 KiB i en pipe for 4 av 7 eksempler. | Rett koden og behold teksten; se også `format-6`, `cli-hygiene-6`, `cli-hygiene-2`, `format-15`. |
| `README.md:49`, `AGENTS.md:31`, `docs/AUTHORING-GUIDE.md:152` | «Implicit system fields: `id`, `created_at`, `updated_at`, `version`, `created_by_id`» | Alle fem finnes, men et felt forfatteren selv gir et av disse navnene, erstatter systemfeltet uten varsel (`version` ble et strengfelt, og spec-en validerte). | Legg til «Do not declare fields with these names» og avvis det i koden; se også `spec-3`. |
| `README.md:50`, `docs/SRV-1-SPEC.md:53-54` | «Built-in `User` entity: Extensible via `user_entity`, with default `email` visibility (self or admin).» | Stemmer når `User` ikke deklareres; deklareres `entity("User")`, ignoreres `user_entity` uten diagnose, og standardvernet av `email` faller bort. | Legg til forbeholdet fra [DOC-9](#doc-9) punkt 4 til koden er rettet; se også `spec-1`. |
| `README.md:53`, `AGENTS.md:35` | «Fixed access patterns ... (Cedar default-deny semantics)» | Byggerne finnes, og tom `permit` avviser, men når en operand er `NULL`, er SQL-stien og evalueringen i minnet uenige om `forbid` (viewet skjuler raden, kommandoen svarer 200). | Rett koden; se også `spec-2`, `sql-3`. |
| `README.md:54`, `AGENTS.md:36` | «Omitting `clients` includes only `default_exposed: true` clients; `agent`, `service`, and `anonymous` require explicit opt-in.» | Første halvdel stemmer; den andre håndheves ikke: agent-, service- og anonymklienter merket `default_exposed: true` blir med overalt, og bare agenten gir en advarsel (`AGENT_DEFAULT_EXPOSED`). | Skriv «... require explicit opt-in unless the client itself is declared `default_exposed: true`», og la `validateSpec` advare også for service- og anonymklienter. |
| `README.md:54`, `AGENTS.md:36`, `docs/SRV-1-SPEC.md:65`, `docs/API-DESIGN-RATIONALE.md:105` (2) | «`agent`, `service`, and `anonymous` clients require explicit opt-in» / «always require explicit opt-in» | Stemmer for views og kommandoer, men ikke for `/v1/system/options/*`, der agent- og serviceklienter opprettet og arkiverte alternativer, og anonyme listet dem. | Bruk teksten i [DOC-5](#doc-5); se også `runtime-9`, `blackbox-9`. |
| `README.md:69` | «Run full verification suite (unit, SQL security, codegen, CLI, E2E, evolution)» | 12 filer og 88 tester dekker alle seks kategoriene, men målt dekning av `packages/*/src` er 80,3 % av linjene og 70,5 % av grenene; `runBuild`, `runDev`, `bin.ts` og PostgreSQL-adapteren kjøres ikke, og flere kontroller i ruteren kan fjernes uten at en test feiler. | Stryk «full»; se også `cli-hygiene-19`, `guardrails-8`. |
| `AGENTS.md:7-10` | `srv build --spec ...`, `srv check dist/srv.json --json`, `srv gen --spec-json ...` (kommandoene som skrevet) | Flaggene stemmer med `bin.ts`, men `srv` er ikke tilgjengelig etter den dokumenterte rekkefølgen installer og bygg; `pnpm exec srv` virker først etter en ny `pnpm install`. | Legg til linjen fra [DOC-8](#doc-8) punkt 2; se også `cli-hygiene-15`. |
| `AGENTS.md:15` | «Test handlers through the real 10-step pipeline using `createTestHarness` ... (in-memory SQLite, zero mocks).» | Alle sju testsuitene går gjennom den ekte ruteren, men portene erstattes av synkrone stubber, så overlappende transaksjoner prøves aldri, og testene bruker 37 rå SQL-setninger for å seede entiteter uten opprettelseskommando. | Skriv «no framework mocks; ports are stubbed» og dokumenter seeding som i [DOC-10](#doc-10); se også `blackbox-1`. |
| `docs/SRV-1-SPEC.md:4`, `docs/SRV-1-SPEC.md:170` | «JSON Schema Draft 2020-12, `additionalProperties: false`»; «Canonical top-level keys and `additionalProperties: false` schema contract.» | Skjemaet har `additionalProperties: false` overalt, men `validateSpec` avviser ukjente nøkler bare på toppnivå. | Legg til merknaden fra [DOC-6](#doc-6) punkt 2 og rett koden; se også `format-5`, `emitters-16`. |
| `docs/SRV-1-SPEC.md:13` | «self-contained JSON with zero embedded code, lambdas, or SQL strings» | Ingen nøkkel er ment for kode, men frie strenger når generert SQL og TypeScript uten escaping: et linjeskift i `service.name` gir en kjørbar setning i `gen/schema.sqlite.sql`, og en konstruert nøkkel i `command.errors` kjører kode når `gen/types.ts` importeres. | Rett validatoren og emitterne og behold teksten; se også `format-3`, `sql-16`, `emitters-17`, `emitters-3`, `format-4`. |
| `docs/SRV-1-SPEC.md:93`, `docs/LESSONS-LEARNED.md:68` | «`contains` and `starts_with` are case-insensitive with mandatory LIKE wildcard escaping» | Escapingen er riktig i begge dialekter, men på SQLite gjelder uavhengigheten av store og små bokstaver bare ASCII (`ØL` treffer ikke `øl`), og ingen test feiler når escapingen fjernes. | Legg til «(ASCII only on SQLite)» eller rett koden; se også `sql-15`. |
| `docs/SRV-1-SPEC.md:95` | «In-memory `lt`/`lte`/`gt`/`gte` strictly return `false` when either operand is `null` or `undefined` (matching SQL three-valued logic).» | Stemmer for de fire operatorene, men `eq`, `neq`, `in` og `not` følger ikke SQL: `null === null` er sant i minnet, så en anonym aktør oppfyller `allow.owner()` på en rad der eierkolonnen er `NULL`. | Rett koden og utvid setningen til alle operatorer; se også `sql-2`. |
| `docs/SRV-1-SPEC.md:101-105`, `docs/API-DESIGN-RATIONALE.md:52`, `packages/srv-sql/src/expr.ts:321-325` | `allowed <=> (OR permit) AND NOT (OR forbid)` | Holder når ingen operand er `NULL`; med `NULL` avviser SQL selv om `forbid` ikke traff, og evalueringen i minnet gir motsatt svar (8 av 9 prøver med `NULL` avvek). | Rett koden; se også `sql-3`, `spec-2`. |
| `docs/SRV-1-SPEC.md:149` | Step 4 «checks scalar/enum/array/min/max/length/pattern/timestamp» | Kontrollene finnes, men `uuid` kontrolleres bare når lengden er minst 32, `timestamp` godtar alt `Date.parse` godtar (for eksempel `"1"` og `"Jan 5 2020"`), og ukjente nøkler avvises ikke. | Rett valideringen i `packages/srv-codegen/src/emit-views.ts`; se også `runtime-11`, `emitters-1`, `emitters-2`, `runtime-7`. |
| `docs/SRV-1-SPEC.md:151`, `docs/LESSONS-LEARNED.md:23-25` | «Expired rows (`expires_at <= now`) are atomically reclaimed once.» | Stemmer på SQLite; på PostgreSQL 16 kommer `expires_at` som `Date`, sammenligningen med en ISO-streng er aldri sann, og utløpte nøkler spilles fortsatt av. | Rett koden som i [DOC-2](#doc-2) punkt 4; se også `runtime-5`. |
| `docs/AUTHORING-GUIDE.md:139` | «`f.ref(target)`: Entity ref (`"User"`, `EntityVar`) or enum ref (`EnumVar`, `"EnumName"`).» | Alle fire formene virker, men et feilstavet navn utenfor entitetsfelt blir stille til en vanlig `uuid`. | Rett koden; se også `spec-11`. |
| `docs/AUTHORING-GUIDE.md:140` | «`f.choice(setKey, opts?)` ... `managed_by_roles` (defaults to `["admin"]`)» | Stemmer ved én referanse; ved flere avhenger resultatet av rekkefølgen, og et sett som bare brukes i kommandoutdata, event eller port, registreres ikke (`UNKNOWN_CHOICE_SET`). | Rett koden; se også `spec-6`, `spec-12`. |
| `docs/AUTHORING-GUIDE.md:149` | «`.unique()`, `.default(value)`, `.renamedFrom(oldName)`, `.deprecated()`, `.optimisticLock()`» | Alle finnes, men `.optimisticLock()` har ingen virkning ved kjøring, og `unique`, `renamedFrom`, `deprecated` og `optimisticLock` faller stille bort på parametre og kommandoenes inn- og utdata. | Fjern `.optimisticLock()` fra listen eller gi den virkning; se også `spec-4`. |
| `docs/AUTHORING-GUIDE.md:164` | «Every `PolicyBlock` evaluates as `(OR permit) AND NOT (OR forbid)`.» | Strukturelt sant i begge evaluatorene, men resultatene spriker når et `forbid`-predikat er `NULL`. | Rett koden; se også `spec-2`, `sql-3`. |
| `docs/AUTHORING-GUIDE.md:188-190` | «Existential traversal (3 arguments)» | Oppførselen er bekreftet, men `e.existsFrom` tar 4 argumenter. | Rett teksten som i [DOC-17](#doc-17); se også `spec-17`. |
| `docs/API-DESIGN-RATIONALE.md:12` | «Declarative views let the compiler enforce row and field policies identically across every query and nested include.» | Policyer som er skrevet, håndheves i alle views og `include`, men kompilatoren kan ikke legge til en policy som mangler: fem views i `examples/nexus-erp` ga rader fra én tenant til brukere i en annen, og påstanden dekker ikke kommandoer (17 krysset tenants). | Legg til «A policy that is not written is not enforced.»; se også `blackbox-2`, `examples-1`, `examples-11`. |
| `docs/API-DESIGN-RATIONALE.md:12` | «80%+ of backend security bugs in read APIs are forgotten `WHERE` tenant filters, N+1 leaks, or returning restricted columns.» | Tallet har ingen kilde, og designet flytter feilen fra et glemt `WHERE` til et glemt policyledd: `examples/nexus-erp` mangler tenant-predikatet på 9 entiteter, og `srv check` gir 0 advarsler. | Fjern tallet eller oppgi kilden; se også `examples-1`. |
| `docs/API-DESIGN-RATIONALE.md:33` | «A closed IR guarantees static validation (field existence, relation hops, scope rules, Levenshtein diagnostics) before any server boots.» | Omfangsregler, relasjonshopp og vanlige feltnavn kontrolleres, men navn som finnes på `Object.prototype`, slipper gjennom: `constructor` i `view.fields` gir 0 feil i `srv check` og 500 ved kjøring. | Rett oppslaget i validatoren; se også `format-7`, `emitters-18`. |
| `docs/API-DESIGN-RATIONALE.md:34` | «It compiles cleanly to both SQLite and PostgreSQL 18 DDL/queries» | Bare prøvd på PostgreSQL 16 med en erstatning for `uuidv7()`: alle sju skjemaene lastet, og taskhub ga likeverdige svar på 16 av 20 prøver; større eksempler ble ikke kjørt. | Bruk teksten i [DOC-7](#doc-7); se også `sql-5`, `emitters-2`. |
| `docs/API-DESIGN-RATIONALE.md:65` | «Running authorization at Step 8 ensures unauthorized callers always receive `403`.» | Stemmer mot versjonskonflikt (403 ved utdatert versjon fra en som ikke eier raden), men ikke «always»: 422, 400 og som standard 404 kommer før steg 8. | Bruk teksten i [DOC-4](#doc-4); se også `runtime-3`, `blackbox-15`. |
| `docs/API-DESIGN-RATIONALE.md:67` (3) | «guarantees exactly-once effects across retries and crashes» | Holder for gjentatte forsøk og databaseeffekter, men ikke ved krasj etter reservasjon, for porter utenfor databasen eller ved overlappende forespørsler på SQLite-adapteren; outbox-rader leveres ikke. | Bruk teksten i [DOC-2](#doc-2); se også `runtime-1`, `runtime-6`, `runtime-5`, `blackbox-1`. |
| `docs/API-DESIGN-RATIONALE.md:109` (2) | «Tailored SDKs ... and MCP manifests ... omit disallowed operations completely at compile time.» | Stemmer for views og kommandoer (29 SDK-filer og 7 manifester følger `clients`), men `options.create`, `update`, `reorder` og `archive` ligger i alle 27 SDK-er som ikke er anonyme. | Bruk teksten i [DOC-5](#doc-5); se også `emitters-10`. |
| `docs/API-DESIGN-RATIONALE.md:129` | «Client isolation, unauthenticated deny, cross-owner BOLA, side-channel probing, and `null`-vs-omission are tested directly against real SQLite SQL—never mocks.» | Stemmer for sidekanal, `null` mot utelatelse og BOLA; klientisolasjon er 972 sjekker med konstanten `ok: true`, og avvisning uten innlogging er konstanter og evaluering i minnet. | Bruk teksten i [DOC-3](#doc-3); se også `guardrails-2`, `guardrails-1`. |
| `docs/API-DESIGN-RATIONALE.md:130` (2) | «Security-widening changes (...) fail CI until explicitly reviewed.» | CLI-et gir exit-kode 1 for `POLICY_WIDENED` og `PUBLIC_ACCESS_ADDED`, men det finnes ingen CI, mange utvidelser gir ingen flagget type, flagget slår også ut på innstramminger, og uten flagget gir samme differanse exit-kode 0. | Bruk teksten i [DOC-1](#doc-1) og [DOC-3](#doc-3); se også `format-10`. |
| `docs/LESSONS-LEARNED.md:3` | «five progressively complex multi-role (5 roles), multi-client (4 clients) backend architectures» | De fem appene har 5 roller og 4 klienter hver, men er jevnstore (9 til 10 entiteter, 7 til 8 views, 8 til 12 kommandoer), og prøvingen omfattet verken samtidighet, kjøring på PostgreSQL eller skriving på tvers av tenants. | Skriv «five comparably sized» og legg til et avsnitt om hvordan appene ble laget; se også `examples-18`, `examples-13`. |
| `docs/LESSONS-LEARNED.md:59-60` | «Hardened `packages/srv-cli/src/test-auth.ts` to handle all seven cases deterministically» | Fjernet korrelasjon i `exists` oppdages, og utskriften er deterministisk, men et utvidet `exists`-predikat gir fortsatt «Snapshot matched», fordi alle fremmednøkler til `User` på en syntetisk rad peker på samme bruker (`packages/srv-cli/src/test-auth.ts:228`). | Legg til setningen fra [DOC-3](#doc-3) punkt 5; se også `guardrails-4`. |
| `docs/LESSONS-LEARNED.md:77` | «Lets generated client SDKs talk directly to the in-memory harness with zero glue code.» | `createWebClient({ baseUrl, fetch: h.fetch })` uten mer ga 401 `Unauthorized`; det virker først når `getHeaders` setter `x-srv-test-auth`, slik `docs/AUTHORING-GUIDE.md:244` selv sier. | Erstatt «with zero glue code» med «through a `fetch` wrapper that sets `x-srv-test-auth`». |
| `docs/LESSONS-LEARNED.md:78` | Diff coverage: «Catches silent contract breakage and security regressions in CI.» | Alle de listede typene er implementert (37 av 37 kan nås), men dekningen går én vei: fjernede felt, `include` og sorteringer meldes, nye gjør det ikke; skjerpet idempotens meldes, svekket gjør det ikke. | Bruk teksten i [DOC-1](#doc-1) punkt 3; se også `format-2`, `format-9`, `guardrails-6`. |
| `docs/LESSONS-LEARNED.md:87` (3, den ene oppgir linje 88) | «Read-only roles and cross-tenant isolation deserve negative tests. ... confirms default-deny truly holds.» | Slike tester finnes for views og kommandoer med `target`, men ikke for kommandoer uten `target` eller fra et medlem av en annen tenant (17 av 19 kommandoer i `examples/nexus-erp` svarte 200), og selve regelen om at tom `permit` avviser, er ikke testet. | Legg til setningen fra [DOC-3](#doc-3) punkt 6; se også `guardrails-7`, `blackbox-2`, `examples-1`, `examples-4`. |
| `packages/srv-spec/src/desugar.ts:128-131` | «Desugars ... into a canonical, code-free `srv/1` SrvSpec. Applies all 8 golden conventions deterministically.» | Deterministisk for lik input (alle sju eksemplene bygges byte-identisk), men ikke kanonisk: utdata endres med nøkkelrekkefølgen i definisjonene og rekkefølgen på rolleargumenter, og rollene på et choice set avhenger av deklarasjonsrekkefølgen. | Skriv «deterministic» i kommentaren eller sorter utdata; se også `spec-14`, `spec-6`. |
| `packages/srv-sql/src/adapter.ts:48-51` | «Creates a SQLite adapter backed by Node 24 built-in `node:sqlite`. Zero external dependencies.» | Null avhengigheter stemmer, men repoet krever Node 22.13.0 eller nyere og ble kjørt på Node 22.24.0, der `node:sqlite` skriver `ExperimentalWarning` ved hver oppstart. | Rett kommentaren som i [DOC-7](#doc-7) punkt 4; se også `cli-hygiene-21`, `cli-hygiene-5`. |
| `package.json:7` | `engines`: `node >=22.13.0` | Biblioteker, `check`, `gen`, `test-auth` og testsuiten virker på 22.13.0, men `srv build` og `srv dev` feiler med `ERR_UNKNOWN_FILE_EXTENSION` på 22.13.0 og 22.17.1 og virker fra 22.18.0. | Sett `"node": ">=22.18.0"`; se også `cli-hygiene-5`. |
| Tittelen på commit `b28f710` (uttrykket står ikke i noe dokument) | «feat(examples): add 5 docs-only test apps (...)» | Lot seg ikke etterprøve: de fem appene er ulike nok til å være laget hver for seg ut fra dokumentasjonen (1 til 3 % felles testlinjer), men ingen framgangsmåte og ingen resultater er skrevet ned, og historikken viser ikke hvordan de ble til. | Beskriv forsøket i `docs/LESSONS-LEARNED.md` (hva «docs-only» innebar, og hva det avdekket) eller la uttrykket være ubrukt; se også `examples-18`. |

## Ikke dekket og ikke verifisert

Dette ble ikke undersøkt, eller bare delvis. Det bør leses som åpne spørsmål, ikke som en bekreftelse på at alt er i orden.

**Ikke etterprøvd av verifiseringen**

- Ni lave funn ble ikke sendt til uavhengig verifisering: `format-15`, `format-16`, `spec-17`, `spec-18`, `sql-18`, `emitters-15`, `emitters-20`, `cli-hygiene-21` og `examples-19`. De står i dokumentet med status «Ikke verifisert (lavt funn)».
- Noen enkelttall fra gjennomgangen ble ikke talt opp på nytt, selv om mekanismen bak dem ble bekreftet: at 25 av 942 kompilerte view-spørringer feiler på PostgreSQL, at 144 av 180 spørreplaner i `nexus-erp` bruker en midlertidig sortering, og at `srv test-auth` oppdager 13 av 71 mutanter.

**Plattformer og versjoner**

- Alt er kjørt på Linux med Node 22 (22.13.0, 22.17.1, 22.18.0 og 22.24.0). Windows og macOS er bare vurdert ved å lese koden, og Node 24 og nyere er ikke prøvd.
- PostgreSQL er kjørt i versjon 16 (med en erstatning for `uuidv7()`) og 18. Bare `taskhub` og `ledger-vault` er kjørt ende til ende der; for de andre fem er bare skjemaet lastet.

**Last og samtidighet**

- SQLite-adapteren er ikke ytelsesmålt under samtidig last. Ytelsesmålingene på SQLite er sekvensielle, gjort på en delt virtuell maskin med varm cache.
- Flere prosesser mot samme SQLite-fil er bare prøvd i ett enkelt tilfelle (en ekstern leser ga 500-svar).
- Ingen vedvarende last, ingen test av mange åpne forbindelser og ingen test av minnebruk over tid.
- Utløp av idempotensnøkler etter TTL krever kontroll over klokken og er bare delvis prøvd.

**Sikkerhet**

- Tidsbaserte sidekanaler er ikke undersøkt.
- CSRF er vist på HTTP-nivå (routeren godtar JSON sendt som `text/plain`), men ikke demonstrert i en ekte nettleser. XSS i web-grensesnittet til `taskhub` er derimot demonstrert i Chromium.
- Mutasjonstestingen brukte håndplukkede mutanter med vekt på sikkerhet, ikke et verktøy som muterer systematisk. Tallene sier noe om sikkerhetsnettene, men er ikke en generell mutasjonsscore.

**Eksemplene**

- `fleet-dispatch` er nesten ikke testet dynamisk. For `marketplace-hub`, `campus-lms` og `fleet-dispatch` er bare utvalgte tilgangsregler kontrollert; en fullstendig gjennomgang av hver view og kommando er ikke gjort.
- Rundt 25 handlere er lest linje for linje. Resten er bare søkt gjennom etter kjente mønstre.

**Verktøy og kontrakter**

- De genererte klient-SDK-ene er ikke kjørt i en nettleser, MCP-kontrakten er ikke prøvd mot en ekte MCP-klient, og OpenAPI-filen er ikke kjørt gjennom en tredjeparts klientgenerator.
- `srv dev` er ikke prøvd over lang tid (minnevekst ved gjentatte ombygginger).
- Publisering til npm er ikke forsøkt; funnene om pakking bygger på `npm pack --dry-run`.

**Overlapp mellom kapitlene**

Kapitlene er kontrollert hver for seg. En samlet kontroll av motsigelser mellom dem ble påbegynt, men ikke fullført, så forslag i ulike kapitler som berører samme kode, er ikke samkjørt. Dette er de viktigste som ble funnet:

- [TX-7](#tx-7) og [PERF-6](#perf-6) endrer begge `createSqliteAdapter` og foreslår ulik standard for `busy_timeout` (2 000 ms mot 5 000 ms). Velg én. `node:sqlite` blokkerer hendelsesløkken mens den venter, og det taler for den laveste.
- [PG-8](#pg-8) og [PERF-2](#perf-2) skriver om de samme stedene i `packages/srv-sql/src/guarded-cte.ts` (cursor-predikatet og sorteringen). Bruk [PERF-2](#perf-2), som dekker mest og er prøvd på begge databasene.
- [HTTP-21](#http-21) gjør udeklarerte `SrvDomainError`-koder til 500, mens [TX-3](#tx-3) lar repoet kaste `VersionConflict` inne i handleren. `VersionConflict` må unntas.
- [HTTP-16](#http-16) innfører en egen feilklasse for ugyldig cursor, mens [POL-7](#pol-7) og [PERF-2](#perf-2) regner med dagens test på feilmeldingen. De må kaste samme klasse.
- [DOC-10](#doc-10) og [HTTP-21](#http-21) foreslår motsatte setninger om udeklarerte feilkoder i `docs/AUTHORING-GUIDE.md`. [DOC-10](#doc-10) beskriver dagens oppførsel, [HTTP-21](#http-21) den nye.
- [DOC-7](#doc-7) sier at PostgreSQL 18 ikke var tilgjengelig. Det gjaldt gjennomgangen; verifiseringen kjørte 18.7 ([PG-5](#pg-5)).
- [DOC-14](#doc-14) viser til en retting av `build`-skriptet, mens [CLI-5](#cli-5) løser oppstarten på en annen måte (DDL generert som `gen/schema.ts`). Følg [CLI-5](#cli-5).
- [FMT-6](#fmt-6), [TX-2](#tx-2), [TX-5](#tx-5), [TX-7](#tx-7), [HTTP-1](#http-1), [HTTP-8](#http-8), [HTTP-10](#http-10) og [HTTP-21](#http-21) endrer alle `catch`-blokken for kommandoer eller `mapDbError` i `packages/srv-codegen/src/emit-router.ts`, og må flettes for hånd.
- Sammendraget, «Det som holder» og vedlegg B er ikke faktasjekket av andre enn den som skrev dem.

## Vedlegg A: Alle funn

Tabellen viser hvert av de 166 funnene fra gjennomgangen, alvorligheten før og etter verifisering, og hvilken rotårsak det er samlet under.

| Funn | Opprinnelig alvorlighet | Etter verifisering | Dom | Rotårsak | Kapittel |
|---|---|---|---|---|---|
| `format-1` | høy | høy | bekreftet | [GUARD-1](#guard-1) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `format-2` | høy | høy | bekreftet | [GUARD-2](#guard-2) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `format-3` | høy | middels | bekreftet | [FMT-7](#fmt-7) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `format-4` | høy | middels | bekreftet | [FMT-4](#fmt-4) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `format-5` | middels | middels | bekreftet | [FMT-1](#fmt-1) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `format-6` | middels | middels | bekreftet | [FMT-1](#fmt-1) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `format-7` | middels | middels | bekreftet | [FMT-3](#fmt-3) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `format-8` | middels | middels | bekreftet | [FMT-5](#fmt-5) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `format-9` | middels | middels | bekreftet | [GUARD-2](#guard-2) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `format-10` | middels | middels | bekreftet | [GUARD-5](#guard-5) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `format-11` | middels | middels | bekreftet | [POL-4](#pol-4) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `format-12` | middels | middels | bekreftet | [FMT-8](#fmt-8) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `format-13` | middels | middels | bekreftet | [PROC-4](#proc-4) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `format-14` | middels | middels | bekreftet | [PROC-7](#proc-7) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `format-15` | lav | lav | ikke verifisert | [FMT-13](#fmt-13) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `format-16` | lav | lav | ikke verifisert | [FMT-14](#fmt-14) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `spec-1` | høy | høy | bekreftet | [POL-2](#pol-2) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-2` | høy | middels | bekreftet | [POL-3](#pol-3) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-3` | middels | middels | bekreftet | [POL-9](#pol-9) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-4` | middels | middels | bekreftet | [POL-12](#pol-12) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-5` | middels | middels | bekreftet | [POL-10](#pol-10) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-6` | middels | middels | bekreftet | [POL-11](#pol-11) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-7` | middels | middels | bekreftet | [POL-13](#pol-13) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-8` | middels | middels | bekreftet | [FMT-10](#fmt-10) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `spec-9` | middels | middels | bekreftet | [PROC-8](#proc-8) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `spec-10` | middels | middels | bekreftet | [POL-8](#pol-8) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-11` | lav | lav | bekreftet | [POL-14](#pol-14) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-12` | lav | lav | bekreftet | [POL-15](#pol-15) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-13` | lav | lav | bekreftet | [POL-16](#pol-16) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-14` | lav | lav | bekreftet | [GUARD-5](#guard-5) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `spec-15` | lav | lav | bekreftet | [POL-8](#pol-8) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `spec-16` | lav | lav | bekreftet | [FMT-12](#fmt-12) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `spec-17` | lav | lav | ikke verifisert | [DOC-17](#doc-17) | [Dokumentasjon og utvikleropplevelse](#dokumentasjon-og-utvikleropplevelse) |
| `spec-18` | lav | lav | ikke verifisert | [POL-17](#pol-17) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `sql-1` | kritisk | kritisk | bekreftet | [TX-1](#tx-1) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `sql-2` | høy | høy | bekreftet | [POL-1](#pol-1) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `sql-3` | middels | middels | bekreftet | [POL-3](#pol-3) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `sql-4` | høy | høy | bekreftet | [PG-1](#pg-1) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-5` | middels | middels | bekreftet | [PG-5](#pg-5) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-6` | middels | høy | bekreftet | [PG-2](#pg-2) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-7` | middels | middels | bekreftet | [PG-4](#pg-4) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-8` | middels | høy | bekreftet | [HTTP-3](#http-3) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `sql-9` | middels | middels | bekreftet | [POL-6](#pol-6) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `sql-10` | middels | middels | bekreftet | [POL-7](#pol-7) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `sql-11` | middels | middels | bekreftet | [PG-8](#pg-8) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-12` | middels | høy | bekreftet | [PROC-2](#proc-2) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `sql-13` | middels | middels | bekreftet | [PG-3](#pg-3) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-14` | lav | lav | bekreftet | [PG-9](#pg-9) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-15` | lav | middels | bekreftet | [PG-6](#pg-6) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-16` | lav | middels | bekreftet | [FMT-7](#fmt-7) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `sql-17` | lav | lav | bekreftet | [PG-10](#pg-10) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-18` | lav | lav | ikke verifisert | [FMT-15](#fmt-15) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `sql-19` | lav | lav | bekreftet | [PG-11](#pg-11) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-20` | lav | lav | bekreftet | [PG-12](#pg-12) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `sql-21` | lav | middels | bekreftet | [CLI-5](#cli-5) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `runtime-1` | kritisk | kritisk | bekreftet | [TX-1](#tx-1) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `runtime-2` | høy | høy | bekreftet | [HTTP-1](#http-1) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-3` | høy | høy | bekreftet | [HTTP-2](#http-2) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-4` | høy | høy | bekreftet | [TX-2](#tx-2) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `runtime-5` | middels | middels | bekreftet | [TX-4](#tx-4) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `runtime-6` | middels | middels | bekreftet | [TX-5](#tx-5) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `runtime-7` | middels | middels | bekreftet | [HTTP-6](#http-6) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-8` | middels | middels | bekreftet | [HTTP-7](#http-7) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-9` | middels | middels | bekreftet | [HTTP-5](#http-5) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-10` | middels | middels | bekreftet | [POL-5](#pol-5) | [Policy-semantikk og DSL](#policy-semantikk-og-dsl) |
| `runtime-11` | middels | middels | bekreftet | [HTTP-8](#http-8) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-12` | middels | middels | bekreftet | [APP-8](#app-8) | [Eksempelappene](#eksempelappene) |
| `runtime-13` | middels | middels | bekreftet | [CLI-5](#cli-5) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `runtime-14` | middels | middels | bekreftet | [HTTP-9](#http-9) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-15` | middels | middels | bekreftet | [CLI-12](#cli-12) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `runtime-16` | middels | middels | bekreftet | [HTTP-10](#http-10) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-17` | lav | lav | bekreftet | [TX-8](#tx-8) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `runtime-18` | lav | lav | bekreftet | [TX-9](#tx-9) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `runtime-19` | lav | lav | bekreftet | [HTTP-13](#http-13) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `runtime-20` | lav | lav | bekreftet | [HTTP-16](#http-16) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `emitters-1` | høy | høy | bekreftet | [HTTP-3](#http-3) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `emitters-2` | middels | middels | bekreftet | [HTTP-8](#http-8) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `emitters-3` | middels | middels | bekreftet | [FMT-4](#fmt-4) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `emitters-4` | middels | middels | bekreftet | [FMT-5](#fmt-5) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `emitters-5` | middels | middels | bekreftet | [FMT-6](#fmt-6) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `emitters-6` | middels | høy | bekreftet | [CLI-1](#cli-1) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `emitters-7` | middels | middels | bekreftet | [FMT-9](#fmt-9) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `emitters-8` | middels | middels | bekreftet | [PROC-6](#proc-6) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `emitters-9` | middels | middels | bekreftet | [CLI-12](#cli-12) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `emitters-10` | middels | middels | bekreftet | [HTTP-5](#http-5) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `emitters-11` | middels | lav | overdrevet | [HTTP-17](#http-17) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `emitters-12` | lav | lav | bekreftet | [PG-13](#pg-13) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `emitters-13` | lav | lav | bekreftet | [PG-14](#pg-14) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `emitters-14` | lav | lav | bekreftet | [FMT-11](#fmt-11) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `emitters-15` | lav | lav | ikke verifisert | [HTTP-18](#http-18) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `emitters-16` | lav | lav | bekreftet | [FMT-1](#fmt-1) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `emitters-17` | lav | middels | bekreftet | [FMT-7](#fmt-7) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `emitters-18` | lav | lav | bekreftet | [FMT-3](#fmt-3) | [Format, validator og identifikatorer i generert kode](#format-validator-og-identifikatorer-i-generert-kode) |
| `emitters-19` | lav | lav | bekreftet | [CLI-13](#cli-13) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `emitters-20` | lav | lav | ikke verifisert | [HTTP-19](#http-19) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `guardrails-1` | høy | middels | bekreftet | [GUARD-6](#guard-6) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-2` | høy | høy | bekreftet | [GUARD-4](#guard-4) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-3` | høy | høy | bekreftet | [GUARD-3](#guard-3) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-4` | høy | middels | bekreftet | [GUARD-7](#guard-7) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-5` | høy | høy | bekreftet | [GUARD-1](#guard-1) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-6` | høy | middels | bekreftet | [GUARD-2](#guard-2) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-7` | høy | høy | bekreftet | [PROC-2](#proc-2) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `guardrails-8` | høy | høy | bekreftet | [PROC-3](#proc-3) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `guardrails-9` | høy | middels | bekreftet | [GUARD-8](#guard-8) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-10` | middels | høy | bekreftet | [PROC-1](#proc-1) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `guardrails-11` | middels | middels | bekreftet | [TX-6](#tx-6) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `guardrails-12` | middels | lav | overdrevet | [GUARD-11](#guard-11) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-13` | lav | lav | bekreftet | [GUARD-5](#guard-5) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `guardrails-14` | lav | lav | bekreftet | [PROC-9](#proc-9) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `cli-hygiene-1` | høy | høy | bekreftet | [CLI-1](#cli-1) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-2` | høy | høy | bekreftet | [CLI-2](#cli-2) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-3` | høy | høy | bekreftet | [PROC-1](#proc-1) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `cli-hygiene-4` | middels | middels | bekreftet | [CLI-5](#cli-5) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-5` | middels | middels | bekreftet | [CLI-9](#cli-9) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-6` | middels | middels | bekreftet | [CLI-4](#cli-4) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-7` | middels | lav | bekreftet | [CLI-4](#cli-4) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-8` | middels | middels | bekreftet | [CLI-3](#cli-3) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-9` | middels | middels | bekreftet | [CLI-6](#cli-6) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-10` | middels | middels | bekreftet | [CLI-7](#cli-7) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-11` | middels | middels | bekreftet | [CLI-8](#cli-8) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-12` | middels | middels | bekreftet | [CLI-11](#cli-11) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-13` | middels | høy | bekreftet | [PROC-3](#proc-3) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `cli-hygiene-14` | middels | middels | bekreftet | [PROC-4](#proc-4) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `cli-hygiene-15` | middels | middels | bekreftet | [CLI-10](#cli-10) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-16` | lav | lav | bekreftet | [CLI-15](#cli-15) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-17` | lav | lav | bekreftet | [CLI-14](#cli-14) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `cli-hygiene-18` | lav | lav | bekreftet | [GUARD-5](#guard-5) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `cli-hygiene-19` | lav | lav | bekreftet | [PROC-10](#proc-10) | [Tester, CI og arbeidsflyt](#tester-ci-og-arbeidsflyt) |
| `cli-hygiene-20` | lav | middels | bekreftet | [HTTP-12](#http-12) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `cli-hygiene-21` | lav | lav | ikke verifisert | [CLI-16](#cli-16) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `blackbox-1` | kritisk | kritisk | bekreftet | [TX-1](#tx-1) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `blackbox-2` | kritisk | høy | bekreftet | [APP-1](#app-1) | [Eksempelappene](#eksempelappene) |
| `blackbox-3` | høy | høy | bekreftet | [HTTP-1](#http-1) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `blackbox-4` | høy | høy | bekreftet | [HTTP-4](#http-4) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `blackbox-5` | høy | middels | overdrevet | [APP-4](#app-4) | [Eksempelappene](#eksempelappene) |
| `blackbox-6` | middels | middels | bekreftet | [APP-3](#app-3) | [Eksempelappene](#eksempelappene) |
| `blackbox-7` | middels | middels | bekreftet | [HTTP-12](#http-12) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `blackbox-8` | middels | middels | bekreftet | [HTTP-6](#http-6) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `blackbox-9` | middels | middels | bekreftet | [HTTP-5](#http-5) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `blackbox-10` | middels | middels | bekreftet | [APP-5](#app-5) | [Eksempelappene](#eksempelappene) |
| `blackbox-11` | middels | middels | bekreftet | [CLI-5](#cli-5) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `blackbox-12` | middels | middels | bekreftet | [HTTP-11](#http-11) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `blackbox-13` | lav | lav | bekreftet | [HTTP-15](#http-15) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `blackbox-14` | lav | lav | bekreftet | [APP-8](#app-8) | [Eksempelappene](#eksempelappene) |
| `blackbox-15` | lav | lav | tilsiktet design | [HTTP-20](#http-20) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `blackbox-16` | lav | lav | bekreftet | [TX-8](#tx-8) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `blackbox-17` | lav | lav | bekreftet | [HTTP-14](#http-14) | [Generert router, inputvalidering og HTTP-lag](#generert-router-inputvalidering-og-http-lag) |
| `examples-1` | kritisk | høy | bekreftet | [APP-1](#app-1) | [Eksempelappene](#eksempelappene) |
| `examples-2` | kritisk | kritisk | bekreftet | [TX-1](#tx-1) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `examples-3` | høy | høy | bekreftet | [TX-3](#tx-3) | [Samtidighet, transaksjoner og idempotens](#samtidighet-transaksjoner-og-idempotens) |
| `examples-4` | høy | høy | bekreftet | [APP-2](#app-2) | [Eksempelappene](#eksempelappene) |
| `examples-5` | høy | middels | bekreftet | [APP-5](#app-5) | [Eksempelappene](#eksempelappene) |
| `examples-6` | høy | middels | bekreftet | [CLI-5](#cli-5) | [CLI, scaffold og repo-hygiene](#cli-scaffold-og-repo-hygiene) |
| `examples-7` | høy | middels | overdrevet | [PG-3](#pg-3) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `examples-8` | middels | middels | bekreftet | [APP-4](#app-4) | [Eksempelappene](#eksempelappene) |
| `examples-9` | middels | middels | bekreftet | [APP-6](#app-6) | [Eksempelappene](#eksempelappene) |
| `examples-10` | middels | middels | bekreftet | [APP-7](#app-7) | [Eksempelappene](#eksempelappene) |
| `examples-11` | middels | middels | bekreftet | [APP-3](#app-3) | [Eksempelappene](#eksempelappene) |
| `examples-12` | middels | lav | overdrevet | [APP-8](#app-8) | [Eksempelappene](#eksempelappene) |
| `examples-13` | middels | lav | bekreftet | [APP-12](#app-12) | [Eksempelappene](#eksempelappene) |
| `examples-14` | middels | middels | bekreftet | [GUARD-9](#guard-9) | [Sikkerhetsnettene: srv diff og srv test-auth](#sikkerhetsnettene-srv-diff-og-srv-test-auth) |
| `examples-15` | middels | middels | bekreftet | [PG-5](#pg-5) | [PostgreSQL, DDL og migrering](#postgresql-ddl-og-migrering) |
| `examples-16` | middels | middels | bekreftet | [APP-9](#app-9) | [Eksempelappene](#eksempelappene) |
| `examples-17` | lav | lav | bekreftet | [APP-13](#app-13) | [Eksempelappene](#eksempelappene) |
| `examples-18` | lav | lav | bekreftet | [APP-14](#app-14) | [Eksempelappene](#eksempelappene) |
| `examples-19` | lav | lav | ikke verifisert | [DOC-18](#doc-18) | [Dokumentasjon og utvikleropplevelse](#dokumentasjon-og-utvikleropplevelse) |

## Vedlegg B: Karakterer per område

Karakterene er satt på en skala fra 1 til 10, der 5 er over et vanlig hobbyprosjekt og 7 er solid profesjonell kvalitet. De ble satt i gjennomgangen, før verifiseringen, og er ikke justert etterpå. Inndelingen følger de ni gjennomgangene og de to eksperimentene, ikke kapitlene i dette dokumentet.

| Område | Karakter | Begrunnelse i én setning |
|---|---|---|
| Format og validator (`packages/srv-format`) | 5 | Validatoren er dyp, rask og gir gode diagnoser, men `srv diff` svikter på policy-slettinger, og validatoren og JSON-skjemaet beskriver ikke samme format. |
| DSL (`packages/srv-spec`) | 6 | Ren og forutsigbar kode som feiler lukket, men DSL-en er strengbasert, så `tsc` fanger ikke skrivefeil i felt- og variabelnavn. |
| SQL-kompilator og adaptere (`packages/srv-sql`) | 5 | Kompilatoren alene holder 7 til 8, men SQLite-adapteren deler transaksjon mellom forespørsler, og PostgreSQL-stien er aldri kjørt av en test. |
| Generert runtime (router og kommandopipeline) | 5 | Pipelinen følger spesifikasjonen og er trygg mot injeksjon, men den tåler ikke ugyldig input på kantene og logger ingenting. |
| Øvrige generatorer (typer, SDK, OpenAPI, MCP, DDL) | 6 | Kontraktene er gyldige og stemmer med det som kjører, men validering av tidsstempler og heltall er for løs, og runtime er en kopiert mal. |
| Sikkerhetsnett og tester | 6 | Rask testsuite uten mocks som fanger kjernefeilene, men `srv test-auth` teller sjekker som ikke tester noe, og flere sikkerhetssjekker kan fjernes uten at en test feiler. |
| CLI og repo-hygiene | 5 | Reproduserbart bygg og streng TypeScript, men ingen CI, en `srv gen` som kan slette prosjektet, og en hurtigstart som krasjer på siste steg. |
| Svartboks-angrep mot kjørende apper | 4 | Kjernen sto imot, men én forespørsel uten innlogging stopper eksempelserveren, og to av eksemplene slipper brukere på tvers av tenants. |
| Eksempelappene | 5 | Bred og uavhengig testet samling, men tenant-isolasjonen mangler der eksemplene selv sier at den finnes, og testene kjører hver skrivesti bare én gang. |
| Utvikleropplevelse (ny app kun fra dokumentasjonen) | 7 | Spesifikasjon, handlere og tester virket på første forsøk; friksjonen ligger i oppstart, udokumentert policy-semantikk og et sikkerhetsnett som så feil vei. |
| Ytelse (1 000 til 1 million rader) | 6 | Svært rask i liten skala, men fire spørringsmønstre vokser med datamengden; alle kan rettes i kompilatoren og adapteren uten å endre formatet. |
