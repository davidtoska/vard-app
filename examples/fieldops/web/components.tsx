import { useEffect, useState } from "react";
import { ApiError } from "../gen/client.ts";
import {
  useVardClient,
  useVardCommand,
  useVardOptions,
  useVardUpload,
  useVardView,
} from "../gen/react.tsx";
import type { AssetCondition, ChoiceSetName, WorkOrderStatus } from "../gen/types.ts";

export function AuthenticatedImage({
  entity,
  id,
  field,
  alt,
}: {
  entity: "InspectionPhoto" | "User" | "Invoice";
  id: string;
  field: "image" | "avatar" | "receipt_pdf";
  alt: string;
}) {
  const client = useVardClient();
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setSrc(null);
    setErr(null);
    // Henter filen via fetch med auth-headere (siden <img> ikke sender custom headers selv).
    client.files
      .download(entity as never, id, field as never)
      .then((res) => res.blob())
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch((e) => {
        if (!active) return;
        setErr(e instanceof ApiError ? `${e.status} ${e.code}` : "Kunne ikke laste fil");
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [client, entity, id, field]);

  if (err) return <span className="pill danger">Fil blokkert ({err})</span>;
  if (!src) return <span className="muted">Laster bilde…</span>;
  return <img src={src} alt={alt} className="thumb" />;
}

export function ErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  if (error instanceof ApiError) {
    return (
      <div className="alert error">
        <strong>
          {error.status} {error.code}
        </strong>
        : {error.message}
        {error.errors.length > 0 && (
          <ul>
            {error.errors.map((e) => (
              <li key={`${e.field}:${e.message}`}>
                <code>{e.field}</code>: {e.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  return (
    <div className="alert error">{error instanceof Error ? error.message : String(error)}</div>
  );
}

export function StatusBadge({ value }: { value: string }) {
  return <span className={`badge status-${value}`}>{value.replaceAll("_", " ")}</span>;
}

export function ChoiceSetsPanel({ canManage }: { canManage: boolean }) {
  const [selectedSet, setSelectedSet] = useState<ChoiceSetName>("issue_category");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [color, setColor] = useState("#0284c7");
  const [actionError, setActionError] = useState<unknown>(null);

  const opts = useVardOptions(selectedSet, { include_archived: includeArchived });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    try {
      await opts.create({
        key: key.trim(),
        label: label.trim(),
        color,
        sort_order: opts.items.length + 1,
      });
      setKey("");
      setLabel("");
    } catch (err) {
      setActionError(err);
    }
  };

  const toggleArchive = async (id: string, active: boolean) => {
    setActionError(null);
    try {
      await opts.update({ id, active: !active });
    } catch (err) {
      setActionError(err);
    }
  };

  return (
    <section className="panel stack">
      <div className="row between wrap">
        <div>
          <h2>Valgsett (dynamiske opsjoner)</h2>
          <p className="muted">
            Bruker <code>/options/{"{set}"}</code> via <code>useVardOptions</code>.
          </p>
        </div>
        <div className="row">
          {(["issue_category", "equipment_type", "safety_hazard"] as ChoiceSetName[]).map(
            (name) => (
              <button
                key={name}
                type="button"
                className={`btn ${selectedSet === name ? "primary" : "ghost"}`}
                onClick={() => setSelectedSet(name)}
              >
                {name}
              </button>
            ),
          )}
        </div>
      </div>

      <label className="checkbox">
        <input
          type="checkbox"
          checked={includeArchived}
          onChange={(e) => setIncludeArchived(e.target.checked)}
        />
        Vis arkiverte valg (krever <code>dispatcher</code> eller <code>admin</code>)
      </label>

      <ErrorBanner error={opts.error ?? actionError} />

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Nøkkel</th>
              <th>Navn</th>
              <th>Farge</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {opts.items.map((item) => (
              <tr key={item.id}>
                <td>
                  <code>{item.key}</code>
                </td>
                <td>{item.label}</td>
                <td>
                  <span className="swatch" style={{ background: item.color ?? "#94a3b8" }} />{" "}
                  <code>{item.color ?? "–"}</code>
                </td>
                <td>
                  {item.active ? (
                    <span className="badge ok">aktiv</span>
                  ) : (
                    <span className="badge">arkivert</span>
                  )}
                </td>
                <td className="right">
                  {canManage && (
                    <button
                      type="button"
                      className="btn small ghost"
                      onClick={() => void toggleArchive(item.id, item.active)}
                    >
                      {item.active ? "Arkiver" : "Gjenopprett"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {opts.items.length === 0 && !opts.loading && (
              <tr>
                <td colSpan={5} className="muted">
                  Ingen valg tilgjengelig for denne klienten/rollen.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <form className="inline-form" onSubmit={(e) => void handleCreate(e)}>
        <input
          placeholder="nøkkel (snake_case)"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          required
        />
        <input
          placeholder="Visningsnavn"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          required
        />
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          aria-label="Farge"
        />
        <button type="submit" className="btn primary">
          Legg til valg
        </button>
      </form>
    </section>
  );
}

export function DistrictsAssetsPanel() {
  const districts = useVardView("district.list", {
    sort_by: [{ field: "code", dir: "asc" }],
    count: true,
  });
  const assets = useVardView("asset.list", {
    sort_by: [{ field: "asset_code", dir: "asc" }],
    count: true,
  });
  const updateCondition = useVardCommand("asset.updateCondition");
  const [condError, setCondError] = useState<unknown>(null);

  const cycleCondition = async (id: string, version: number, next: AssetCondition) => {
    setCondError(null);
    try {
      await updateCondition.run({ asset_id: id, condition: next, expected_version: version });
    } catch (err) {
      setCondError(err);
    }
  };

  return (
    <div className="stack">
      <section className="panel stack">
        <div className="row between">
          <h2>Driftsområder ({districts.pageInfo?.total ?? districts.items.length})</h2>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => void districts.refetch()}
          >
            Oppdater
          </button>
        </div>
        <ErrorBanner error={districts.error} />
        <div className="cards">
          {districts.items.map((d) => (
            <article key={d.id} className="card">
              <div className="row between">
                <code>{d.code}</code>
                {d.restricted && <span className="badge warn">Skjermet</span>}
              </div>
              <h3>{d.name}</h3>
              <p className="muted">
                Årsbudsjett:{" "}
                {"annual_budget" in d && d.annual_budget !== undefined ? (
                  <strong>{d.annual_budget} NOK</strong>
                ) : (
                  <em>Skjult av feltpolicy</em>
                )}
              </p>
              <p className="muted small">Medlemmer: {d.members.length}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="panel stack">
        <div className="row between">
          <h2>Infrastrukturobjekter ({assets.pageInfo?.total ?? assets.items.length})</h2>
          <button type="button" className="btn ghost small" onClick={() => void assets.refetch()}>
            Oppdater
          </button>
        </div>
        <ErrorBanner error={assets.error ?? condError} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Kode</th>
                <th>Objekt</th>
                <th>Type</th>
                <th>Tilstand</th>
                <th>Gjenanskaffelse</th>
                <th>Endre tilstand</th>
              </tr>
            </thead>
            <tbody>
              {assets.items.map((a) => (
                <tr key={a.id}>
                  <td>
                    <code>{a.asset_code}</code>
                  </td>
                  <td>
                    {a.label}
                    <div className="muted small">{a.district?.name ?? "–"}</div>
                  </td>
                  <td>{a.kind}</td>
                  <td>
                    <StatusBadge value={a.condition} />
                  </td>
                  <td>
                    {"replacement_cost" in a && a.replacement_cost !== undefined ? (
                      `${a.replacement_cost} NOK`
                    ) : (
                      <em className="muted">Skjult</em>
                    )}
                  </td>
                  <td>
                    <select
                      value={a.condition}
                      onChange={(e) =>
                        void cycleCondition(a.id, a.version, e.target.value as AssetCondition)
                      }
                    >
                      {(["excellent", "good", "fair", "poor", "critical"] as AssetCondition[]).map(
                        (c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ),
                      )}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function InvoicesPanel() {
  const ledger = useVardView("invoice.ledger", {
    sort_by: [{ field: "invoice_number", dir: "desc" }],
    count: true,
  });
  const orders = useVardView("workOrder.board", { limit: 50 });
  const createInvoice = useVardCommand("invoice.create");
  const approveInvoice = useVardCommand("invoice.approve");
  const uploadPdf = useVardUpload("invoice.create", "receipt_pdf");

  const [workOrderId, setWorkOrderId] = useState("");
  const [invNumber, setInvNumber] = useState("INV-000201");
  const [amount, setAmount] = useState("12500.00");
  const [tax, setTax] = useState("3125.00");
  const [err, setErr] = useState<unknown>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await createInvoice.run({
        work_order_id: workOrderId || orders.items[0]?.id || "",
        invoice_number: invNumber,
        amount,
        tax_amount: tax,
        currency: "NOK",
        ...(uploadPdf.uploaded ? { receipt_pdf: uploadPdf.uploaded.file } : {}),
      });
      uploadPdf.reset();
    } catch (ex) {
      setErr(ex);
    }
  };

  const handleApprove = async (id: string, version: number) => {
    setErr(null);
    try {
      await approveInvoice.run(
        { invoice_id: id, expected_version: version },
        { idempotencyKey: `approve-${id}-v${version}` },
      );
    } catch (ex) {
      setErr(ex);
    }
  };

  return (
    <div className="stack">
      <section className="panel stack">
        <div className="row between">
          <h2>Fakturaliste ({ledger.pageInfo?.total ?? ledger.items.length})</h2>
          <button type="button" className="btn ghost small" onClick={() => void ledger.refetch()}>
            Oppdater
          </button>
        </div>
        <ErrorBanner error={ledger.error ?? err} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Faktura</th>
                <th>Ordre</th>
                <th>Status</th>
                <th>Beløp</th>
                <th>MVA</th>
                <th>Kvittering</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ledger.items.map((inv) => (
                <tr key={inv.id}>
                  <td>
                    <code>{inv.invoice_number}</code>
                  </td>
                  <td>
                    <code>{inv.work_order?.order_number ?? "–"}</code>
                  </td>
                  <td>
                    <StatusBadge value={inv.status} />
                  </td>
                  <td>
                    {"amount" in inv && inv.amount !== undefined ? (
                      `${inv.amount} ${inv.currency}`
                    ) : (
                      <em className="muted">Skjult</em>
                    )}
                  </td>
                  <td>
                    {"tax_amount" in inv && inv.tax_amount !== undefined ? (
                      `${inv.tax_amount} ${inv.currency}`
                    ) : (
                      <em className="muted">Skjult</em>
                    )}
                  </td>
                  <td>
                    {inv.receipt_pdf
                      ? `${inv.receipt_pdf.filename} (${inv.receipt_pdf.size} B)`
                      : "–"}
                  </td>
                  <td className="right">
                    {(inv.status === "draft" || inv.status === "submitted") && (
                      <button
                        type="button"
                        className="btn small primary"
                        onClick={() => void handleApprove(inv.id, inv.version)}
                      >
                        Godkjenn (PaymentPort)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel stack">
        <h3>Opprett faktura (med valgfri PDF-kvittering)</h3>
        <form className="grid-form" onSubmit={(e) => void handleCreate(e)}>
          <select value={workOrderId} onChange={(e) => setWorkOrderId(e.target.value)}>
            <option value="">Velg arbeidsordre…</option>
            {orders.items.map((o) => (
              <option key={o.id} value={o.id}>
                {o.order_number} – {o.title}
              </option>
            ))}
          </select>
          <input
            value={invNumber}
            onChange={(e) => setInvNumber(e.target.value)}
            placeholder="INV-000201"
          />
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Beløp (12500.00)"
          />
          <input value={tax} onChange={(e) => setTax(e.target.value)} placeholder="MVA (3125.00)" />
          <input
            type="file"
            accept="application/pdf"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadPdf.upload(file).catch(setErr);
            }}
          />
          <button type="submit" className="btn primary">
            Lagre faktura
          </button>
        </form>
        {uploadPdf.uploaded && (
          <p className="muted small">
            Lastet opp: {uploadPdf.uploaded.filename} ({uploadPdf.uploaded.size} B)
          </p>
        )}
      </section>
    </div>
  );
}

export function WorkOrderDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useVardView("workOrder.detail", { params: { work_order_id: id } });
  const users = useVardView("user.directory", { limit: 25 });
  const addComment = useVardCommand("workOrder.addComment");
  const transition = useVardCommand("workOrder.transition");
  const assign = useVardCommand("workOrder.assign");
  const logTime = useVardCommand("timeEntry.log");
  const addPhoto = useVardCommand("workOrder.addPhoto");
  const uploadPhoto = useVardUpload("workOrder.addPhoto", "image");

  const [commentBody, setCommentBody] = useState("");
  const [isInternal, setIsInternal] = useState(false);
  const [hours, setHours] = useState("1.50");
  const [overtime, setOvertime] = useState("1.0000");
  const [note, setNote] = useState("");
  const [caption, setCaption] = useState("Feltbilde");
  const [sensitive, setSensitive] = useState(false);
  const [assigneeId, setAssigneeId] = useState("");
  const [summary, setSummary] = useState("");
  const [err, setErr] = useState<unknown>(null);

  const item = detail.items[0];
  if (!item) {
    return (
      <div className="drawer">
        <div className="drawer-card stack">
          <button type="button" className="btn ghost small self-end" onClick={onClose}>
            Lukk
          </button>
          <ErrorBanner error={detail.error} />
          {detail.loading && <p className="muted">Laster detaljer…</p>}
        </div>
      </div>
    );
  }

  const runSafe = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try {
      await fn();
    } catch (ex) {
      setErr(ex);
    }
  };

  return (
    <div className="drawer">
      <div className="drawer-card stack">
        <div className="row between">
          <div>
            <code>{item.order_number}</code> · <StatusBadge value={item.status} />{" "}
            <span className={`badge prio-${item.priority}`}>{item.priority}</span>
          </div>
          <button type="button" className="btn ghost small" onClick={onClose}>
            Lukk
          </button>
        </div>

        <h2>{item.title}</h2>
        <p>{item.description}</p>

        <div className="meta-grid">
          <div>
            <span className="muted">Område</span>
            <div>{item.district?.name ?? "–"}</div>
          </div>
          <div>
            <span className="muted">Objekt</span>
            <div>{item.asset?.label ?? "–"}</div>
          </div>
          <div>
            <span className="muted">Estimat</span>
            <div>{"estimated_cost" in item ? (item.estimated_cost ?? "–") : <em>Skjult</em>}</div>
          </div>
          <div>
            <span className="muted">Faktisk kost</span>
            <div>{"actual_cost" in item ? item.actual_cost : <em>Skjult</em>}</div>
          </div>
          <div>
            <span className="muted">Kategori</span>
            <div>{item.category?.label ?? "–"}</div>
          </div>
          <div>
            <span className="muted">Versjon</span>
            <div>v{item.version}</div>
          </div>
        </div>

        {"internal_notes" in item && item.internal_notes && (
          <div className="alert info">
            <strong>Interne notater:</strong> {item.internal_notes}
          </div>
        )}

        <ErrorBanner error={err} />

        <div className="split">
          <form
            className="panel stack"
            onSubmit={(e) => {
              e.preventDefault();
              void runSafe(() =>
                assign.run({
                  work_order_id: item.id,
                  assignee_id: assigneeId || users.items[0]?.id || "",
                  expected_version: item.version,
                }),
              );
            }}
          >
            <h4>Tildel tekniker (NotificationPort)</h4>
            <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              <option value="">Velg bruker…</option>
              {users.items.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} {u.badge_code ? `(${u.badge_code})` : ""}
                </option>
              ))}
            </select>
            <button type="submit" className="btn primary small">
              Tildel
            </button>
          </form>

          <form
            className="panel stack"
            onSubmit={(e) => {
              e.preventDefault();
              void runSafe(() =>
                transition.run({
                  work_order_id: item.id,
                  status: (e.currentTarget.elements.namedItem("next") as HTMLSelectElement)
                    .value as WorkOrderStatus,
                  resolution_summary: summary || undefined,
                  expected_version: item.version,
                }),
              );
            }}
          >
            <h4>Endre status</h4>
            <select name="next" defaultValue="in_progress">
              {(
                [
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
            <input
              placeholder="Oppsummering (påkrevd ved completed)"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
            <button type="submit" className="btn primary small">
              Lagre status
            </button>
          </form>
        </div>

        <div className="split">
          <form
            className="panel stack"
            onSubmit={(e) => {
              e.preventDefault();
              void runSafe(async () => {
                await logTime.run(
                  {
                    work_order_id: item.id,
                    work_date: "2026-12-30",
                    hours,
                    overtime_factor: overtime,
                    note: note || undefined,
                  },
                  { idempotencyKey: `time-${item.id}-${Date.now()}` },
                );
                setNote("");
              });
            }}
          >
            <h4>Loggfør timer (eksakt decimal + idempotency)</h4>
            <div className="row">
              <input
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="Timer (1.50)"
              />
              <input
                value={overtime}
                onChange={(e) => setOvertime(e.target.value)}
                placeholder="Overtid (1.5000)"
              />
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notat" />
            <button type="submit" className="btn primary small">
              Registrer timer
            </button>
          </form>

          <form
            className="panel stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!uploadPhoto.uploaded) return;
              void runSafe(async () => {
                await addPhoto.run({
                  work_order_id: item.id,
                  caption,
                  is_sensitive: sensitive,
                  image: uploadPhoto.uploaded!.file,
                });
                uploadPhoto.reset();
              });
            }}
          >
            <h4>Last opp inspeksjonsbilde</h4>
            <input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Bildetekst"
            />
            <label className="checkbox">
              <input
                type="checkbox"
                checked={sensitive}
                onChange={(e) => setSensitive(e.target.checked)}
              />
              Sensitivt bilde (feltbeskyttet nedlasting)
            </label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadPhoto.upload(file).catch(setErr);
              }}
            />
            <button type="submit" className="btn primary small" disabled={!uploadPhoto.uploaded}>
              Knytt bilde til ordre
            </button>
          </form>
        </div>

        <section className="panel stack">
          <h4>Bilder ({item.photos.length})</h4>
          <div className="photos">
            {item.photos.map((p) => (
              <figure key={p.id} className="photo-card">
                <AuthenticatedImage
                  entity="InspectionPhoto"
                  id={p.id}
                  field="image"
                  alt={p.caption}
                />
                <figcaption>
                  {p.caption} {p.is_sensitive && <span className="badge warn">sensitiv</span>}
                </figcaption>
              </figure>
            ))}
            {item.photos.length === 0 && <p className="muted">Ingen synlige bilder.</p>}
          </div>
        </section>

        <section className="panel stack">
          <h4>Kommentarer ({item.comments.length})</h4>
          <ul className="comments">
            {item.comments.map((c) => (
              <li key={c.id}>
                <div className="row between">
                  <strong>{c.author?.name ?? "Ukjent"}</strong>
                  {c.is_internal && <span className="badge warn">intern</span>}
                </div>
                <p>{c.body}</p>
              </li>
            ))}
          </ul>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              void runSafe(async () => {
                await addComment.run({
                  work_order_id: item.id,
                  body: commentBody,
                  is_internal: isInternal,
                });
                setCommentBody("");
              });
            }}
          >
            <input
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder="Skriv kommentar…"
              required
            />
            <label className="checkbox">
              <input
                type="checkbox"
                checked={isInternal}
                onChange={(e) => setIsInternal(e.target.checked)}
              />
              Intern
            </label>
            <button type="submit" className="btn primary small">
              Send
            </button>
          </form>
        </section>

        <section className="panel stack">
          <h4>Timer ({item.time_entries.length})</h4>
          <ul className="compact">
            {item.time_entries.map((te) => (
              <li key={te.id}>
                {te.work_date} · {te.worker?.name ?? "–"} · {te.hours} t (×{te.overtime_factor}) ·{" "}
                {"billable_amount" in te ? (
                  `${te.billable_amount} NOK`
                ) : (
                  <em className="muted">Skjult</em>
                )}
              </li>
            ))}
            {item.time_entries.length === 0 && (
              <li className="muted">Ingen synlige timeregistreringer.</li>
            )}
          </ul>
        </section>
      </div>
    </div>
  );
}
