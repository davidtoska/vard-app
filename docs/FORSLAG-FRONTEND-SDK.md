# Forslag: Frontend-ergonomi og utvidet klientgenerering

- **Dato:** 29. desember 2026
- **Status:** Forslag (ikke implementert)
- **Endrer det frosne `srv/1`-formatet?** Nei. All metadata som trengs finnes allerede i `dist/srv.json`, så dette kan bygges som valgfrie emittere/utvidelser i kodegenereringen.

---

## Bakgrunn

`dist/srv.json` inneholder allerede nesten all informasjonen en frontend trenger: views, parametere, sortering, keyset-paginering, kommando-input med valideringsregler, dynamiske `choice_sets`, roller, feltpolicyer og `derived.invalidation_map`.

I dag genereres en avhengighetsfri lavnivå `fetch`-klient (`gen/clients/<client>.ts`) med typer og `onInvalidate(viewNames)`. Det gir et rent fundament, men frontend-forfatteren (eller AI) må fortsatt skrive mye gjentakende kode for state, caching, skjemavalidering, dropdowns og betinget UI.

---

## Forslag til utvidelser

### 1. Reaktive data-hooks (f.eks. React + TanStack Query)
Generer en valgfri, tynn wrapper på toppen av `gen/clients/<client>.ts` (f.eks. `gen/clients/web.react.ts`):
- `use<ViewName>(req)` og `use<ViewName>Infinite(req)` (ferdig koblet til `page.next_cursor` og `page.has_more`).
- `use<CommandName>()` som `useMutation`.
- En `SrvProvider` som kobler klientens `onInvalidate(viewNames)` (og eventuelt SSE-strømmen fra [FORSLAG-VIEW-ENDEPUNKTER.md](FORSLAG-VIEW-ENDEPUNKTER.md)) direkte til `queryClient.invalidateQueries({ queryKey: ["srv", viewName] })`.

**Gevinst:** Null manuell fetch-, loading-, paginerings- eller cache-invalideringskode i UI-komponentene.

### 2. Generert skjemavalidering og felt-metadata fra `command.input`
`command.input` i `dist/srv.json` har allerede type, `required`, `min`/`max`, `length`, `pattern`, `enum`, `default` og `choice_set`.
- Generer en lettvekts klientside-validator (eller valgfritt Zod-skjema) per kommando, pluss strukturert felt-metadata.
- Generer en liten hjelper som mapper `422 ProblemDetails.errors` (`[{ field, message }]`) direkte til feltfeil i skjemaet.

**Gevinst:** Ingen duplisering av valideringsregler mellom backend og frontend, og raskere/mer presis skjemagenerering for både mennesker og AI.

### 3. Førsteklasses støtte for `choice_sets`
`srv/1` har innebygde dynamiske valgsett (`_srv_options` med `label`, `color`, `sort_order`, `active`).
- Generer en `useChoiceSet("<set_key>")`-hook og en typet kobling mellom `*_id`-felter og tilhørende `choice_set`.
- Gi ferdig støtte for å filtrere bort arkiverte valg (`active: false`) i opprettelsesskjemaer, men likevel vise etikett/farge på historiske rader.

**Gevinst:** Dropdowns, filter-chips og status-/kategori-badges blir én linje kode.

### 4. «Capabilities» for rollestyrt UI (`GET /v1/me` / feltsynlighet)
Frontend må ofte vite hvilke handlinger som skal vises for innlogget bruker uten å duplisere tilgangslogikk fra backend.
- Et generert `GET /v1/me`-endepunkt (eller `capabilities`) som returnerer innlogget aktør + hvilke views og kommandoer brukerens klient og rolle har tilgang til.
- En tydelig hjelpefunksjon i klienten (f.eks. `isFieldVisible(row, "internal_cost_cents")`) som skiller mellom *utelatt felt* (skjult av feltpolicy — nøkkelen mangler) og *synlig `null`*, slik at tabeller automatisk kan skjule kolonner brukeren ikke har innsyn i.

**Gevinst:** Én sannhetskilde for tilgang også i UI-et, og mindre risiko for feil håndtering av skjulte felter.

### 5. Referanse-mal for frontend i `srv init` (eller eget starter-repo)
Én liten, komplett referanse-frontend (f.eks. Vite + React + TanStack Query) som viser hele mønsteret:
- `SrvProvider` (auth-headers + `onInvalidate` + SSE),
- tabell-view med filtrering, sortering og keyset-paginering,
- skjema koblet til kommando med `choice_set`-dropdown og 422-feltfeil.

---

## Anbefalt rekkefølge

1. Generert felt-metadata + 422-feilmapping + `isFieldVisible`-hjelper (null avhengigheter, fungerer i alle rammeverk).
2. `GET /v1/me` / capabilities i `emit-router.ts` og klient-SDK.
3. Valgfri React/TanStack Query-emitter (`web.react.ts`) med hooks for views, kommandoer og `choice_sets`.
4. Referanse-starter for frontend koblet mot `examples/taskhub` eller `srv init`.

---

## Designnotater: Data-hooks og automatisk invalidering

### Arkitekturprinsipp
Kjerneklienten (`gen/clients/web.ts`) forblir **100 % rammeverks- og avhengighetsfri**. Data-hooks genereres som et tynt, valgfritt lag oppå kjerneklienten (f.eks. `gen/clients/web.react.ts` for TanStack Query) — eller i en egen generator-pakke som kun leser `dist/srv.json`.

### Query-nøkkelkonvensjon
Alle views og valgsett får én deterministisk nøkkelstruktur slik at prefiks-invalidering fungerer på tvers av alle parameterkombinasjoner:

```ts
export const srvKeys = {
  all: ["srv"] as const,
  view: <V extends ViewName>(name: V) => ["srv", "view", name] as const,
  viewQuery: <V extends ViewName>(name: V, req?: unknown) => ["srv", "view", name, req ?? {}] as const,
  choiceSet: (setKey: ChoiceSetKey) => ["srv", "choice", setKey] as const,
};
```

Fordelen er at `queryClient.invalidateQueries({ queryKey: srvKeys.view("projectTasks") })` automatisk invaliderer **alle** aktive instanser av `projectTasks` (uansett prosjekt, filter, sortering eller paginering) i ett kall.

### Provider og kobling av invalidering (lokal + SSE)
`SrvProvider` oppretter kjerneklienten én gang og kobler både kommandosvar (`onInvalidate`) og eventuell SSE-strøm (`GET /v1/invalidations`) til samme `QueryClient`:

```tsx
export function SrvProvider({ baseUrl, getHeaders, live = false, children }: SrvProviderProps) {
  const queryClient = useQueryClient();

  const invalidate = useCallback(
    (viewNames: string[]) => {
      for (const name of viewNames) {
        void queryClient.invalidateQueries({ queryKey: ["srv", "view", name] });
      }
    },
    [queryClient],
  );

  const client = useMemo(
    () => createWebClient({ baseUrl, getHeaders, onInvalidate: invalidate }),
    [baseUrl, getHeaders, invalidate],
  );

  useEffect(() => {
    if (!live) return;
    const ac = new AbortController();
    client.subscribeInvalidations({ signal: ac.signal });
    return () => ac.abort();
  }, [client, live]);

  return <SrvContext.Provider value={client}>{children}</SrvContext.Provider>;
}
```

- **Uten SSE (`live = false`):** Når brukeren selv kjører en kommando (f.eks. `createTask`), leser kjerneklienten `meta.invalidates` / `X-Srv-Invalidates` (beregnet fra `derived.invalidation_map`) og invaliderer automatisk alle berørte views i samme fane.
- **Med SSE (`live = true`):** Endringer fra andre brukere, andre faner eller bakgrunnsagenter invaliderer de samme query-nøklene i sanntid, mens selve re-fetchen fortsatt går gjennom `POST /v1/views/<navn>` og Guarded CTE-sikkerheten.

### Genererte hooks per view, kommando og choice set

```ts
// 1. Vanlig view-hook (med AbortSignal koblet automatisk fra TanStack Query)
export function useProjectTasks(req: ProjectTasksRequest, opts?: { enabled?: boolean }) {
  const client = useSrvClient();
  return useQuery({
    queryKey: srvKeys.viewQuery("projectTasks", req),
    queryFn: ({ signal }) => client.views.projectTasks(req, { signal }),
    enabled: opts?.enabled,
  });
}

// 2. Uendelig scrolling / «Last flere» via keyset-cursor
export function useProjectTasksInfinite(req: Omit<ProjectTasksRequest, "cursor">) {
  const client = useSrvClient();
  return useInfiniteQuery({
    queryKey: srvKeys.viewQuery("projectTasks", { ...req, _infinite: true }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      client.views.projectTasks({ ...req, cursor: pageParam }, { signal }),
    getNextPageParam: (lastPage) =>
      lastPage.page.has_more ? (lastPage.page.next_cursor ?? undefined) : undefined,
  });
}

// 3. Kommando-hook (invalidering skjer automatisk via client.onInvalidate)
export function useCreateTask() {
  const client = useSrvClient();
  return useMutation({
    mutationFn: (input: CreateTaskInput) => client.commands.createTask(input),
  });
}

// 4. Choice-set-hook (for dropdowns, filtere og farge-badges)
export function useChoiceSet(setKey: ChoiceSetKey, opts?: { includeArchived?: boolean }) {
  const client = useSrvClient();
  return useQuery({
    queryKey: srvKeys.choiceSet(setKey),
    queryFn: ({ signal }) => client.options.list(setKey, { signal }),
    select: (rows) => (opts?.includeArchived ? rows : rows.filter((r) => r.active)),
  });
}
```

### Ting å passe på ved implementasjon
- **Idempotens ved dobbeltklikk:** `useMutation` bør ikke generere ny `idempotencyKey` på automatiske nettverks-retries av samme innsending — nøkkelen bør opprettes per brukerhandling (eller per `mutate()`-kall) og gjenbrukes ved retry.
- **Deduping mellom egen kommando og SSE:** Hvis brukeren selv kjører `createTask` med `live = true`, kommer invalideringen både i kommandosvaret og kort tid etter via SSE. Et kort debounce-/dedupe-vindu (f.eks. 100–200 ms) på `invalidate()` unngår dobbel re-fetch.
- **Optimistiske oppdateringer:** Holdes bevisst *utenfor* den genererte standardkoden (siden serveren beregner feltpolicyer, `version`, `id` og avledede felt), men `useMutation` kan ta imot vanlige TanStack Query-options for manuell overstyring der UI-et trenger det.

