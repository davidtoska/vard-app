# Herding: en stor enterprise-server på vard 0.1.1

31. desember 2026. Notat etter å ha bygget «Nordvik ERP» med `vard-spec` 0.1.1, `vard-format` 0.1.1 og `vard-gen` slik den lå i arbeidskatalogen (Hono-utgaven, ikke committet). Alt lå i `hardening-enterprise/`, som er slettet. Ingenting er endret i de to bibliotekene eller i generatoren.

## Kort oppsummert

- En spec på 2 169 linjer ga en gyldig tjeneste på andre forsøk, og alle 77 handlerne typesjekket på første forsøk.
- Jeg skrev én alvorlig tilgangsfeil uten at noe varslet: barn «arvet» ikke synligheten til forelderen slik jeg trodde. Den ble bare funnet fordi en test spurte som feil rolle.
- Ingen 500-feil i ca. 6 200 forespørsler på tvers av alle views, kommandoer, roller og klienter.
- Det som mangler mest for en enterprise-app er sammensatte input (ordre med linjer), summer i views, flere roller per bruker og en måte å la barn følge forelderens synlighet.
- Generatoren har fem konkrete svakheter, se [vard-gen](#vard-gen).

## Hva som ble bygget

| | Antall |
|---|---|
| Klienter | 6 (web, mobil, kundeportal, integrasjon, AI-assistent, offentlig side) |
| Roller | 11 |
| Enum-typer / valgsett | 17 / 4 |
| Entiteter / felt | 33 / 209 |
| Views | 34 |
| Kommandoer | 77 |
| Events / porter | 11 / 2 |

Domenene var HR (ansatte, permisjon, timer, utlegg, lønnsslipper), salg (kunder, produkter, prislister, ordre, faktura, betaling), lager og innkjøp, prosjekter og oppgaver, support, dokumenter, godkjenninger, revisjonslogg og en offentlig side.

| Fil | Størrelse |
|---|---|
| Spec (`service.vard.ts` + 5 moduler) | 2 169 linjer |
| `vard.json` | 12 342 linjer, 250 kB |
| `gen/types.ts` | 4 287 linjer |
| `gen/schema.sql` | 37 tabeller, 95 indekser |
| Handlere | 628 linjer i 77 filer, pluss 58 linjer hjelpekode |
| Tester | 1 044 linjer, 18 tester |

| Steg | Tid |
|---|---|
| `vard build` | 0,23 s |
| `vard-gen` | 0,33 s |
| `tsc --noEmit` på hele appen | 2,0 s |
| Alle 18 tester | 1,5 s |

## Hva som ble sjekket

- **Tilgang:** rad- og feltregler for alle roller, `forbid` som overstyrer `permit`, skjulte felt i filtre og sortering, agenter og tjenester som aktører, anonym tilgang.
- **Kommandoer:** hele rekkefølgen av sjekker, versjonskonflikt, idempotensnøkler, valgsett, invarianter, unike verdier, `restrict`, `cascade` og `set_null`.
- **Filer:** opplasting, eierskap, engangsbruk, innholdssjekk, nedlasting med feltregler.
- **Flyter:** kunde → innkjøp → lager → ordre → plukk → sending → faktura → delbetaling → oppgjør, med eksakt desimalregning.
- **Bredde:** hver view og hver kommando spurt som hver rolle på hver klient.
- **Last:** 172 044 rader, 21 views og 6 kommandoer målt, 300 samtidige forespørsler.
- **HTTP:** ekte server på en fil-database, omstart, events levert videre, 400 samtidige forespørsler.
- **`vard diff`:** fem typer endringer.

Ikke sjekket: nettleser-UI i bruk (det ble bare bygget), Postgres, migrering av en database med data, flere prosesser mot samme database.

## Den viktigste lærdommen: barn arver ikke synlighet

Jeg skrev dette på fire entiteter (prosjektmedlem, oppgave, ordrelinje, vedlegg):

```ts
row: allow.where(e.exists("row.project", "p", (p) => e.notNull(p.id)))
```

Tanken var «synlig hvis prosjektet er synlig». Standarden sier det motsatte (kapittel 2): *i en policy ser `exists` alle rader slik de er lagret*. Regelen slapp derfor alle gjennom, også anonyme. Økonomi kunne lese medlemmene i et fortrolig prosjekt, og alle kunne lese andres ordrelinjer.

- `vard build` ga verken feil eller advarsel.
- Feilen ble funnet av én test som spurte som en rolle utenfor prosjektet.
- Rettingen er å skrive forelderens regel på nytt fra barnet. Det ble en hjelpefunksjon `inProject(path)` på 12 linjer.

Forslag:

1. **vard-spec, guide:** et eget avsnitt «barn følger ikke forelderen», med mønsteret for å gjenbruke en regel via en funksjon av stien.
2. **vard-format, advarsel:** en `exists` i en policy der `where` bare sjekker at `id` ikke er null, er alltid sann for en påkrevd referanse. Det er nesten sikkert en feil.
3. **Formatet, etter 1.0:** en måte å si «samme regel som raden `project_id` peker på».

## vard-spec

### Det som fungerte godt

- **Gjenbruk av feltdefinisjoner.** `Employee.fields.salary` i input, med `.optional()` der det trengs, holder grenser og typer på ett sted.
- **Regler som funksjoner.** `isPortalUser(path)` og `ownOrManaged(path)` ble brukt på tvers av moduler uten problemer.
- **Oppdeling i moduler.** Fem filer med `entities`, `views`, `commands` og `events`, satt sammen i `defineService`. Referanser på tvers går som tekst (`f.ref("Project")`, `write.update("StockItem", …)`).
- **Feilmeldingene.** En prøvespec med 17 typiske feil fikk alle 17 rapportert i én kjøring, flere med «Did you mean».
- **`target` på forelderen.** `order.create`, `ticket.open` og `task.create` peker `target` på kunden eller prosjektet. Da kan `access` bruke data om forelderen, og en kunde som ikke ser raden får 404. Mønsteret er nyttig, men står ikke i guiden.

### Friksjon

| Funn | Detalj |
|---|---|
| TypeScript fanger lite | Av de 17 feilene tok TypeScript 3 (feltnavn i `open`, `sort_by` og `write`). Roller, klienter, events, relasjoner, `include`, variabelstier og param-navn er bare tekst til `vard build` kjører. |
| `forbid.owner()` gir alltid advarsel | Standardfeltet `created_by_id` kan være null, så hjelperen utløser `NULLABLE_IN_FORBID` hver gang. Jeg måtte skrive `e.and(e.notNull(…), e.eq(…))` for hånd tre steder. Hjelperen bør lage den trygge formen selv. |
| Systemfelt er skjult | `version` og `created_at` må stå i `open` for å kunne returneres eller sorteres på. Jeg la til `version` for hånd på rundt 20 entiteter, fordi klienten trenger den til `expected_version`. |
| `sort_by` betyr to ting | I en view er det feltene klienten *kan* sortere på. I en `include` er det den faste rekkefølgen, med retning. |
| Ingen standardrekkefølge i en view | Uten `sort_by` fra klienten kommer radene etter `id`, eldst først. En logg eller reskontro vil nesten alltid ha nyest først. Jeg antok feil to ganger. |
| Lister av moduler | `modules.flatMap((m) => m.entities)` gir en TypeScript-feil på 15 linjer. `[...hr.entities, ...sales.entities]` virker. |
| `vard check` | Tar `vard.json`, ikke spec-filen. Jeg gjettet `vard check service.vard.ts --out …`. Det riktige er `vard build --check`. |
| Navn på utvidelser | `extensions: { "vard-gen": … }` avvises, fordi nøkkelen må være `snake_case`. Et verktøy med bindestrek i navnet kan ikke bruke sitt eget navn. |

## vard-format

### Det som holdt

- **Skjulte felt lekker ikke.** En ansatt som filtrerer på `min_salary` får bare sin egen rad, og sortering på lønn legger de skjulte sist. `count` følger samme regel.
- **Rekkefølgen av sjekker.** Tilgang før versjon, mål som ikke kan ses gir 404, feil klient gir 403 før noe annet.
- **Idempotens.** Samme nøkkel ga samme svar, annen input ga `IdempotencyKeyReused`, og kommandoen kjørte én gang.
- **Filer.** Bundet til kommando og input, til den som lastet opp, og kan brukes én gang. En PNG sendt som JPEG ble avvist.
- **`allow_hidden`.** Banken betalte en faktura den ikke kan lese, via fakturanummeret.
- **Sletting.** `restrict` stoppet, `cascade` tok med barn i flere ledd (også oppgave → underoppgave), `set_null` økte `version`.

### Hull for en enterprise-app

| Mangel | Konsekvens i denne appen |
|---|---|
| Ingen sammensatt input | En ordre med linjer kan ikke sendes i én typet kommando. `purchase.create` og `priceList.create` tok linjene som `json`, og handleren måtte validere dem for hånd uten feltfeil til klienten. |
| Ingen summer eller beregnede felt | Ordretotaler lagres og vedlikeholdes av handlere. «Hvor mye skylder kunden» kan ikke uttrykkes i en view. Rapporter og dashbord trenger en annen vei. |
| Én rolle per aktør | En økonomimedarbeider som også er leder må velge rolle. Jeg løste lederdelen med data (`department.manager_id`), men rollebaserte regler kan ikke kombineres. |
| Barn arver ikke synlighet | Se over. |
| Ingen standardrekkefølge | Se over. |

### Observasjoner

- **Validering kommer før tilgang.** En rolle som aldri kan kjøre en kommando får `422 ValidationError` med feltfeil før `403`. I breddetesten gjaldt det 1 860 av 4 312 forespørsler. Det følger standarden, men røper input-formen til den som ikke har tilgang.
- **Views svarer ulikt.** En rolle som aldri kan se en rad får `403`. En rolle som kunne sett en rad, men ikke gjør det, får en tom liste. Klienter må håndtere begge.
- **`NULLABLE_IN_FORBID` er riktig, men streng.** Den traff tre ganger, alle på `forbid.owner`.

## vard diff

Fungerte godt på alle fem forsøk.

| Endring | Nivå | Kode ved `--fail-on` |
|---|---|---|
| Nytt nullbart felt, ny view | Annet | 0 |
| Ny rolle på lønn, fjernet `forbid`, ny klient, skjult felt åpnet | Til godkjenning | 1 |
| Fjernet klient | Bryter klienter | 1 |
| Fjernet kommando, output-felt, enum-verdi, nytt påkrevd input | Bryter klienter, og data for enum-verdien | 1 |
| Nytt påkrevd felt, ny unik, strammere grense, ny invariant, fjernet felt | Data | 1 |

To ting å merke seg:

- **Å tette et hull meldes som utvidelse.** Da jeg erstattet den alltid-sanne `exists`-regelen med en rolleliste, sa diff `ACCESS_WIDENED: More may get through`. Diff kan ikke bevise at den nye regelen er smalere, og velger det trygge. Teksten burde si at den ikke kan avgjøre retningen.
- **Regler skrives ut som rå JSON.** «Was {…}, is now {…}» på én linje er uleselig for en regel med tre ledd. En utskrift som viser bare det som er lagt til og fjernet ville hjulpet den som skal godkjenne.

## vard-gen

### Det som fungerte godt

- **Typene på handlerne.** `ctx.tx` har bare det kommandoen har deklarert. `order.removeLine` kunne ikke lese `Product`, og det ble en kompileringsfeil i stedet for en kjørefeil.
- **Utkastene.** Kommentaren øverst i hver handlerfil lister hva kommandoen leser, skriver, sender og kan feile med.
- **Testverktøyet.** `createTestApp`, `t.seed`, `t.as`, `t.events` og opplasting/nedlasting dekket alt uten mocking utenom portene.
- **Samtidighet.** 300 forespørsler startet samtidig ga riktig lagersaldo. Fem skrivere med samme `expected_version` ga én vinner og fire `VersionConflict`.

### Svakheter

| # | Funn | Detalj |
|---|---|---|
| 1 | `find` kan bare «er lik» | Ingen sortering, områder, `max` eller antall. Ordrenummer måtte lages som `find().length + 1`. Med 20 000 ordre tok `order.create` 58 ms mot 0,7 ms for andre kommandoer, og nummeret kolliderer hvis rader finnes fra før. |
| 2 | Hele dokumentet sendes til nettleseren | `gen/meta.ts` er 12 167 linjer og importeres av `web/App.tsx`. Den bygde pakken (317 kB) inneholder alle tilgangsreglene og navnet på feltet ingen skal lese (`national_id`). |
| 3 | Aktør uten brukerrad | Med en `id` som ikke finnes i `User` gir alle skrivinger til entiteter med `created_by_id` en `422 ReferenceViolation` uten forklaring. Det er også uklart hvordan den første brukeren skal opprettes. |
| 4 | Ødelagt dev-header gir 500 | `JSON.parse` i den genererte `src/auth.ts` kaster. Burde vært 401. |
| 5 | Tilkobling etter 413 | Etter et svar på en body på 2 MB feilet neste forespørsel på samme tilkobling én gang («other side closed»). Det skjedde ikke i neste kjøring, så årsaken er ikke bekreftet. |

**Funn 2 er en feil i generatoren, og den må rettes før et UI-lag bygges oppå.** Dataene er fortsatt beskyttet av serveren, men hvem som helst kan åpne pakken og lese hvordan reglene er bygd opp, og dermed hvor det kan finnes hull.

Rettingen er at `gen/meta.ts` blir en nedskåret klientutgave av dokumentet:

- **Med:** navn og typer på views (params, felt, sortering, `include`) og kommandoer (input, output, feilkoder, idempotens), enum-verdier, valgsett, og hvilke klienter som kan bruke hva.
- **Uten:** `visibility`, `access`, invarianter, `writes`, `reads`, events, porter, og felt som ingen view returnerer.

Denne klientutgaven er det et UI-lag skal bygge på. En UI-spec peker på views og kommandoer ved navn, og trenger aldri reglene.

Mindre ting:

- `ctx.actor.id` er `string | null` også i kommandoer som ingen anonym klient kan nå. Det ble `as string` i 12 handlere.
- `InvalidFile` sier «Accepts image/png» også når typen er godtatt og det er innholdet som ikke stemmer.
- Porter kalles inne i transaksjonen. `order.place` sender e-post før invariantene sjekkes ved lagring. Jeg har ikke testet hva som skjer hvis lagringen da feiler.
- Hjelpere som `ok(reply)` og `failed(reply, code)` skrev jeg selv. De kunne ligget i `gen/testing.ts`.

### Ytelse

172 044 rader i minnet, median av 15 kjøringer.

| Forespørsel | Median | Rader |
|---|---|---|
| `order.list` som selger, med antall | 3,8 ms | 25 av 20 000 |
| `order.list` som kunde (`exists` via kunde) | 10,5 ms | 25 av 100 |
| `order.list` sortert på `total` (ingen indeks) | 57 ms | 25 |
| `order.detail` med linjer og produkter | 0,6 ms | 1 |
| `ticket.queue` med søk i emne og tekst | 16 ms | 25 av 2 858 |
| `employee.list` som ansatt (`forbid` og feltregler) | 4,4 ms | 25 av 1 964 |
| `project.list` som ansatt (`not exists` på medlemmer) | 2,5 ms | 25 av 160 |
| `time.list` for én måned (ingen indeks på dato) | 62 ms | 500 av 5 150 |
| `customer.withOverdue` (`exists` over 10 000 fakturaer) | 2,7 ms | 25 av 500 |

| Kommando | Per stykk | Per sekund |
|---|---|---|
| `contact.request` (én rad) | 0,66 ms | 1 508 |
| `stock.adjust` (les, oppdater, ny rad, event) | 0,85 ms | 1 175 |
| `customer.update` med versjon | 0,72 ms | 1 398 |
| `order.addLine` (totaler over voksende ordre) | 3,9 ms | 256 |
| `order.create` (nummer fra antall) | 58 ms | 17 |

- Over ekte HTTP: 400 samtidige forespørsler på 733 ms, altså 546 per sekund.
- Innlasting gjennom `t.seed`: 6 865 rader per sekund.
- Minne: 536 MB RSS med hele databasen i minnet.

De trege viewene mangler en indeks i specen. Det er forfatterens ansvar, men `vard-gen` kunne advart når en view sorterer eller filtrerer på et felt uten indeks.

## Feil jeg gjorde som bruker

Dette sier noe om hva som er lett å misforstå:

1. Trodde `exists` i en policy fulgte synligheten til forelderen.
2. Trodde views hadde en standardrekkefølge (to ganger).
3. Glemte at `created_at` må åpnes for å sorteres på.
4. Trodde en idempotensnøkkel måtte være en UUID. Den er 1–128 tegn.
5. Trodde en rolle uten tilgang til en view fikk tom liste. Den får 403.
6. Brukte en PNG-signatur på 4 byte i en test. Standarden krever at innholdet stemmer.
7. Forventet 404 der lageret faktisk ser en sendt ordre.

Punkt 1–3 og 5 bør inn i guiden til vard-spec som egne advarsler.

## Forslag til issues

Ingenting er meldt inn ennå.

**vard-spec**
- `forbid.owner()` bør lage en regel som ikke utløser `NULLABLE_IN_FORBID`.
- Guiden: barn arver ikke synlighet, `target` på forelderen, systemfelt i `open`, ingen standardrekkefølge, 403 mot tom liste.
- `vard diff`: lesbar utskrift av regler, og en ærlig tekst når retningen ikke kan avgjøres.
- Typer for roller, klienter og events, slik at skrivefeil fanges i editoren.

**vard-format**
- Advarsel for en `exists` i en policy som alltid er sann.
- Navn på utvidelser bør kunne ha bindestrek.
- Til listen over åpne spørsmål: sammensatt input, flere roller per aktør, og standardrekkefølge i en view.
