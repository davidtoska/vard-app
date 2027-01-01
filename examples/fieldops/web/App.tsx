import { useEffect, useMemo, useState } from "react";
import { createClient } from "../gen/client.ts";
import { serviceMeta } from "../gen/meta.ts";
import { useVardCommand, useVardView, VardProvider } from "../gen/react.tsx";
import type { ClientName, Priority, Role, WorkOrderStatus } from "../gen/types.ts";
import {
  ChoiceSetsPanel,
  DistrictsAssetsPanel,
  ErrorBanner,
  InvoicesPanel,
  StatusBadge,
  WorkOrderDetailModal,
} from "./components.tsx";

interface DemoActor {
  key: string;
  label: string;
  description: string;
  client: ClientName;
  id: string | null;
  role: Role | null;
}

type Tab = "orders" | "public" | "assets" | "invoices" | "choices" | "spec";

function WorkOrdersTab({ onSelect }: { onSelect: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<WorkOrderStatus | "">("");
  const [priorityFilter, setPriorityFilter] = useState<Priority | "">("");
  const [sortField, setSortField] = useState<
    "created_at" | "priority" | "due_on" | "estimated_cost" | "actual_cost"
  >("created_at");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newDistrict, setNewDistrict] = useState("");
  const [newPublic, setNewPublic] = useState(true);
  const [formErr, setFormErr] = useState<unknown>(null);

  const districts = useVardView("district.list", { limit: 25 });
  const board = useVardView("workOrder.board", {
    params: {
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(statusFilter ? { status: [statusFilter] } : {}),
      ...(priorityFilter ? { priority: priorityFilter } : {}),
    },
    sort_by: [{ field: sortField, dir: "desc" }],
    limit: 20,
    count: true,
  });
  const report = useVardCommand("workOrder.report");

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    try {
      await report.run({
        district_id: newDistrict || districts.items[0]?.id || "",
        title: newTitle.trim(),
        description: newDesc.trim() || "Innmeldt fra FieldOps Web.",
        is_public: newPublic,
      });
      setNewTitle("");
      setNewDesc("");
    } catch (ex) {
      setFormErr(ex);
    }
  };

  return (
    <div className="stack">
      <section className="panel stack">
        <div className="row between wrap">
          <h2>Arbeidsordrer ({board.pageInfo?.total ?? board.items.length})</h2>
          <div className="row wrap">
            <input
              placeholder="Søk i tittel…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as WorkOrderStatus | "")}
            >
              <option value="">Alle statuser</option>
              {(
                [
                  "reported",
                  "triaged",
                  "assigned",
                  "in_progress",
                  "completed",
                  "cancelled",
                ] as WorkOrderStatus[]
              ).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as Priority | "")}
            >
              <option value="">Alle prioriteter</option>
              {(["low", "medium", "high", "urgent"] as Priority[]).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              value={sortField}
              onChange={(e) => setSortField(e.target.value as typeof sortField)}
            >
              <option value="created_at">Nyeste</option>
              <option value="priority">Prioritet</option>
              <option value="due_on">Frist</option>
              <option value="estimated_cost">Estimat (desimal)</option>
              <option value="actual_cost">Faktisk (desimal)</option>
            </select>
          </div>
        </div>

        <ErrorBanner error={board.error} />

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nr</th>
                <th>Tittel</th>
                <th>Status</th>
                <th>Prioritet</th>
                <th>Estimat</th>
                <th>Faktisk</th>
                <th>Intern note</th>
              </tr>
            </thead>
            <tbody>
              {board.items.map((wo) => (
                <tr key={wo.id} className="clickable" onClick={() => onSelect(wo.id)}>
                  <td>
                    <code>{wo.order_number}</code>
                  </td>
                  <td>
                    <strong>{wo.title}</strong>
                    <div className="muted small">
                      {wo.district?.name ?? "–"} · {wo.category?.label ?? "ukategorisert"} ·{" "}
                      {wo.photos.length} bilde(r) · {wo.comments.length} kommentar(er)
                    </div>
                  </td>
                  <td>
                    <StatusBadge value={wo.status} />
                  </td>
                  <td>
                    <span className={`badge prio-${wo.priority}`}>{wo.priority}</span>
                  </td>
                  <td>
                    {"estimated_cost" in wo ? (
                      (wo.estimated_cost ?? "–")
                    ) : (
                      <em className="muted">Skjult</em>
                    )}
                  </td>
                  <td>
                    {"actual_cost" in wo ? wo.actual_cost : <em className="muted">Skjult</em>}
                  </td>
                  <td>
                    {"internal_notes" in wo ? (
                      wo.internal_notes ? (
                        "Synlig"
                      ) : (
                        "–"
                      )
                    ) : (
                      <em className="muted">Skjult</em>
                    )}
                  </td>
                </tr>
              ))}
              {board.items.length === 0 && !board.loading && (
                <tr>
                  <td colSpan={7} className="muted">
                    Ingen synlige arbeidsordrer for denne brukeren/klienten.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {board.hasMore && (
          <button type="button" className="btn ghost" onClick={() => void board.loadMore()}>
            {board.loadingMore ? "Laster…" : "Last flere"}
          </button>
        )}
      </section>

      <section className="panel stack">
        <h3>Meld inn ny arbeidsordre</h3>
        <ErrorBanner error={formErr} />
        <form className="grid-form" onSubmit={(e) => void handleReport(e)}>
          <select value={newDistrict} onChange={(e) => setNewDistrict(e.target.value)}>
            <option value="">Velg område…</option>
            {districts.items.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} – {d.name}
              </option>
            ))}
          </select>
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Tittel (min 3 tegn)"
            required
          />
          <input
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Beskrivelse"
          />
          <label className="checkbox">
            <input
              type="checkbox"
              checked={newPublic}
              onChange={(e) => setNewPublic(e.target.checked)}
            />
            Offentlig
          </label>
          <button type="submit" className="btn primary">
            Meld inn
          </button>
        </form>
      </section>
    </div>
  );
}

function PublicFeedTab() {
  const feed = useVardView("workOrder.publicFeed", {
    sort_by: [{ field: "created_at", dir: "desc" }],
    count: true,
  });
  return (
    <section className="panel stack">
      <h2>Publikumsportal ({feed.pageInfo?.total ?? feed.items.length})</h2>
      <p className="muted">
        Tilgjengelig også uten innlogging via klienten <code>public_portal</code>.
      </p>
      <ErrorBanner error={feed.error} />
      <div className="cards">
        {feed.items.map((wo) => (
          <article key={wo.id} className="card">
            <div className="row between">
              <code>{wo.order_number}</code>
              <StatusBadge value={wo.status} />
            </div>
            <h3>{wo.title}</h3>
            <p className="muted">{wo.description}</p>
            <div className="muted small">
              {wo.district?.name ?? "–"} · {wo.category?.label ?? "–"}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function SpecInspectorTab({ logs }: { logs: string[] }) {
  return (
    <div className="split">
      <section className="panel stack">
        <h2>Spesifikasjon ({serviceMeta.format})</h2>
        <div className="meta-grid">
          <div>
            <span className="muted">Views</span>
            <div>
              <strong>{Object.keys(serviceMeta.views).length}</strong>
            </div>
          </div>
          <div>
            <span className="muted">Commands</span>
            <div>
              <strong>{Object.keys(serviceMeta.commands).length}</strong>
            </div>
          </div>
          <div>
            <span className="muted">Klienter</span>
            <div>
              <strong>{Object.keys(serviceMeta.clients).length}</strong>
            </div>
          </div>
          <div>
            <span className="muted">Roller</span>
            <div>
              <strong>{serviceMeta.roles.length}</strong>
            </div>
          </div>
          <div>
            <span className="muted">Valgsett</span>
            <div>
              <strong>{Object.keys(serviceMeta.choice_sets).length}</strong>
            </div>
          </div>
        </div>
        <p className="muted">
          Nettleseren får bare navn og typer på views og kommandoer. Entiteter, tilgangsregler,
          events og porter blir på serveren.
        </p>
      </section>
      <section className="panel stack">
        <h2>Live invalideringslogg</h2>
        <p className="muted">
          Viser automatisk hvilke views <code>VardProvider</code> oppdaterer etter hver command.
        </p>
        <ul className="log-list">
          {logs.map((line, i) => (
            <li key={`${i}-${line}`}>
              <code>{line}</code>
            </li>
          ))}
          {logs.length === 0 && (
            <li className="muted">Kjør en command for å se invalidering her.</li>
          )}
        </ul>
      </section>
    </div>
  );
}

export function App() {
  const [actors, setActors] = useState<DemoActor[]>([]);
  const [selectedActorKey, setSelectedActorKey] = useState<string>("admin");
  const [tab, setTab] = useState<Tab>("orders");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);

  useEffect(() => {
    fetch("/dev/actors")
      .then((r) => (r.ok ? r.json() : { actors: [] }))
      .then((json: { actors: DemoActor[] }) => {
        setActors(json.actors);
        if (json.actors.some((a) => a.key === "admin")) setSelectedActorKey("admin");
        else if (json.actors[0]) setSelectedActorKey(json.actors[0].key);
      })
      .catch(() => setActors([]));
  }, []);

  const actor = actors.find((a) => a.key === selectedActorKey) ?? null;
  const client = useMemo(
    () =>
      createClient({
        url: "/api",
        headers: (): Record<string, string> => {
          if (!actor?.id || !actor.role) return {};
          return {
            "Vard-Dev-Actor": JSON.stringify({
              client: actor.client,
              id: actor.id,
              role: actor.role,
            }),
          };
        },
      }),
    [actor],
  );

  const canManageOptions = actor?.role === "admin" || actor?.role === "dispatcher";

  return (
    <VardProvider
      key={selectedActorKey}
      client={client}
      onInvalidate={(views) =>
        setLogs((prev) =>
          [`${new Date().toLocaleTimeString()} → ${views.join(", ")}`, ...prev].slice(0, 20),
        )
      }
    >
      <div className="shell">
        <header className="topbar">
          <div>
            <h1>{serviceMeta.service.name}</h1>
            <p className="muted">{serviceMeta.service.description}</p>
          </div>
          <div className="actor-box">
            <label htmlFor="persona">Aktiv bruker / klient</label>
            <select
              id="persona"
              value={selectedActorKey}
              onChange={(e) => {
                setSelectedActorKey(e.target.value);
                setSelectedOrderId(null);
              }}
            >
              {actors.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label} ({a.description})
                </option>
              ))}
            </select>
          </div>
        </header>

        <nav className="tabs">
          {(
            [
              ["orders", "Arbeidsordrer"],
              ["public", "Publikumsportal"],
              ["assets", "Områder & objekter"],
              ["invoices", "Fakturaer"],
              ["choices", "Valgsett"],
              ["spec", "Spec & logg"],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`tab ${tab === id ? "active" : ""}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <main>
          {tab === "orders" && <WorkOrdersTab onSelect={setSelectedOrderId} />}
          {tab === "public" && <PublicFeedTab />}
          {tab === "assets" && <DistrictsAssetsPanel />}
          {tab === "invoices" && <InvoicesPanel />}
          {tab === "choices" && <ChoiceSetsPanel canManage={canManageOptions} />}
          {tab === "spec" && <SpecInspectorTab logs={logs} />}
        </main>

        {selectedOrderId && (
          <WorkOrderDetailModal id={selectedOrderId} onClose={() => setSelectedOrderId(null)} />
        )}
      </div>
    </VardProvider>
  );
}
