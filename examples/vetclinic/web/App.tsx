import { useMemo, useState } from "react";
import { ApiError, createClient } from "../gen/client.ts";
import { serviceMeta } from "../gen/meta.ts";
import { useVardView, VardProvider } from "../gen/react.tsx";
import type { ViewName } from "../gen/types.ts";

const views = Object.keys(serviceMeta.views) as ViewName[];
const commands = Object.keys(serviceMeta.commands);

function ViewPreview({ view }: { view: ViewName }) {
  const result = useVardView(view, { limit: 15 });
  if (result.loading) return <p className="muted">Loading {view}…</p>;
  if (result.error) {
    const code = result.error instanceof ApiError ? result.error.code : "Error";
    return (
      <div className="error">
        <strong>{code}</strong>: {result.error.message}
      </div>
    );
  }
  return (
    <div>
      <div className="row">
        <strong>{view}</strong>
        <span className="muted">{result.items.length} rows</span>
        <button type="button" onClick={() => void result.refetch()}>
          Refresh
        </button>
      </div>
      <pre>{JSON.stringify(result.items, null, 2)}</pre>
    </div>
  );
}

export function App() {
  const [selectedView, setSelectedView] = useState<ViewName>(views[0]!);
  const [actorHeader, setActorHeader] = useState("");
  const client = useMemo(
    () =>
      createClient({
        url: "/api",
        headers: (): Record<string, string> =>
          actorHeader.trim() ? { "Vard-Dev-Actor": actorHeader.trim() } : {},
      }),
    [actorHeader],
  );

  return (
    <VardProvider client={client}>
      <main className="shell">
        <header>
          <h1>{serviceMeta.service.name}</h1>
          <p className="muted">
            {serviceMeta.service.id} v{serviceMeta.service.version} · {serviceMeta.format}
          </p>
        </header>
        <section className="panel">
          <label htmlFor="actor">
            Dev Actor JSON (requires <code>VARD_DEV_AUTH=1</code>)
          </label>
          <input
            id="actor"
            placeholder='{"client":"web","id":"<uuid>","role":"..."}'
            value={actorHeader}
            onChange={(e) => setActorHeader(e.target.value)}
          />
        </section>
        <div className="grid">
          <aside className="panel">
            <h2>Views ({views.length})</h2>
            <ul className="nav">
              {views.map((view) => (
                <li key={view}>
                  <button
                    type="button"
                    className={view === selectedView ? "active" : ""}
                    onClick={() => setSelectedView(view)}
                  >
                    {view}
                  </button>
                </li>
              ))}
            </ul>
            <h2>Commands ({commands.length})</h2>
            <ul className="nav muted">
              {commands.map((cmd) => (
                <li key={cmd}>{cmd}</li>
              ))}
            </ul>
          </aside>
          <section className="panel">
            <ViewPreview view={selectedView} />
          </section>
        </div>
      </main>
    </VardProvider>
  );
}
