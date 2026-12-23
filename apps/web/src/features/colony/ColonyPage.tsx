import { useEffect, useState } from "react";
import {
  COLONY_BUYER_MARKERS,
  COLONY_PAYMENT_MARKERS,
  type ColonyBuyer,
  type ColonyBuyerInput,
  type ColonyDeedPreview,
  type ColonyPlot,
  type ColonyProject,
  type ColonyProjectInput,
  type ColonySale,
  type ColonySaleInput,
  FLORA_CITY_DEFAULTS,
  type Instalment,
  modesWithBank,
  type PaymentMode,
} from "@sampada/shared";
import { Skeleton } from "@/components/ui/skeleton";
import type { StringKey } from "../../i18n/strings";
import { apiErrorMessage } from "../../lib/api";
import { useActiveOrganization } from "../../stores/authStore";
import { useWaT } from "../whatsapp/waI18n";
import { formatDate } from "../whatsapp/waLabels";
import { DeedPreviewDialog } from "./DeedPreviewDialog";
import { PhotoFill, type PhotoRead } from "./PhotoFill";
import { useColonyActions, useColonyData, useColonyProjects } from "./useColony";
import { SetupFromDeeds } from "./SetupFromDeeds";
import "../whatsapp/waRequests.css";

type Tab = "dashboard" | "sales" | "plots" | "setup";
const inr = (n: number) => n.toLocaleString("en-IN");
const MODES: PaymentMode[] = ["rtgs", "cheque", "upi", "cash", "dd", "loan"];
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
/** The sale form. A relation the card did not tell is empty until someone chooses it. */
type FormBuyer = Omit<ColonyBuyerInput, "relation"> & { relation: ColonyBuyer["relation"] | "" };
type SaleForm = Omit<ColonySaleInput, "buyers"> & { buyers: FormBuyer[] };
const emptyBuyer = (): FormBuyer => ({ name: "", relation: "पुत्र", guardian: "", motherName: "", address: "", mobile: "", email: "", aadhaar: "", pan: "" });
const emptyPayment = (): Instalment => ({ date: today(), amount: 0, mode: "rtgs", ref: "" });
const saleForm = (project: ColonyProject, s: ColonySale | null): SaleForm => ({
  plotId: s?.plotId ?? "",
  partnerKey: s?.partnerKey || project.partners[0]?.key || "",
  consideration: s?.consideration ?? 0,
  instalments: s?.instalments?.length ? s.instalments : [emptyPayment()],
  buyers: s?.buyers.length
    ? s.buyers.map((b, i) => ({
        name: b.name,
        relation: b.relationUnsure ? "" : b.relation,
        guardian: b.guardian,
        motherName: b.motherName,
        address: b.address,
        mobile: b.mobile,
        email: b.email,
        aadhaar: "",
        pan: "",
        storedAs: i,
      }))
    : [emptyBuyer()],
  expenseBy: s?.expenseBy ?? null,
  deedDate: s?.deedDate ?? null,
});

/** Colony auto-draft: project setup (OWNER/ADMIN), plot master, sales and deeds, dashboard. */
export function ColonyPage() {
  const { t } = useWaT();
  const org = useActiveOrganization();
  const canManage = org?.role === "OWNER" || org?.role === "ADMIN";
  const isOwner = org?.role === "OWNER";
  const projects = useColonyProjects();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const a = useColonyActions(projectId);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!projectId && projects.data?.length) setProjectId(projects.data[0]!.id);
  }, [projects.data, projectId]);
  const project = projects.data?.find((p) => p.id === projectId) ?? null;
  // Counts setup files taken: the Setup form then starts afresh with what the file brought.
  const [filesTaken, setFilesTaken] = useState(0);
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<"PLOT" | "SHOP">("PLOT");
  async function createProject() {
    setError(null);
    try {
      const p = await a.create.mutateAsync({
        name: newName.trim(),
        kind: newKind,
        village: "",
        ward: "",
        surveyNos: "",
        aliases: "",
        guidelineSno: null,
        developer: "",
        partners: [],
        devPermissions: ["", ""],
        maintenanceClauses: ["", ""],
        guidelineRatePerSqm: null,
        template: "",
        templateDeedId: null,
        companyNumbers: [],
      });
      setProjectId(p.id);
      setTab("setup");
      setNewOpen(false);
      setNewName("");
    } catch (e) {
      setError(await apiErrorMessage(e, t("coSaveError")));
    }
  }

  return (
    <section className="page">
      <div className="wrap">
        <div className="kicker">
          <span className="rule" />
          {t("coKicker")}
        </div>
        <div className="page-head">
          <h2 className="page-title">{t("coTitle")}</h2>
        </div>
        {projects.isLoading && <Skeleton className="h-5 w-full" />}
        {error && <p className="modal-error">{error}</p>}
        {projects.data && !projects.data.length && (
          <div className="dr-form">
            <p className="doc-sub">{t("coNone")}</p>
            {canManage && (
              <button
                type="button"
                className="btn-calc"
                disabled={a.create.isPending}
                onClick={() =>
                  a.create.mutateAsync(FLORA_CITY_DEFAULTS).then(
                    (p) => setProjectId(p.id),
                    async (e) => setError(await apiErrorMessage(e, t("coSaveError"))),
                  )
                }
              >
                {t("coCreateFlora")}
              </button>
            )}
          </div>
        )}
        {isOwner && projects.data && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
            {projects.data.length > 0 && (
              <button type="button" className="doc-btn" onClick={() => setNewOpen((v) => !v)}>
                + {t("coNewProject")}
              </button>
            )}
            <SetupFileButton
              onDone={(id) => {
                setProjectId(id);
                setFilesTaken((n) => n + 1);
              }}
            />
            {newOpen && (
              <>
                <input className="dr-action-select" style={{ flex: "1 1 240px" }} placeholder={t("coSetupName")} value={newName} onChange={(e) => setNewName(e.target.value)} />
                <select className="dr-action-select" value={newKind} onChange={(e) => setNewKind(e.target.value as "PLOT" | "SHOP")} aria-label={t("coKind")}>
                  <option value="PLOT">{t("coKindPLOT")}</option>
                  <option value="SHOP">{t("coKindSHOP")}</option>
                </select>
                <button type="button" className="btn-calc" disabled={newName.trim().length < 2 || a.create.isPending} onClick={createProject}>
                  {t("coCreate")}
                </button>
              </>
            )}
          </div>
        )}
        {project && (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
              {((projects.data ?? []).length > 1 || isOwner) && (
                <select className="dr-action-select" value={project.id} onChange={(e) => setProjectId(e.target.value)}>
                  {projects.data!.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <b>{project.name}</b>
              <span className={`status-pill ${project.live ? "good" : "warn"}`}>{project.live ? t("coLive") : t("coNotLive")}</span>
              {project.ownerOnly && <span className="status-pill neutral">🔒 {t("coOwnerOnlyPill")}</span>}
              {(["dashboard", "sales", "plots", ...(canManage ? ["setup"] : [])] as Tab[]).map((k) => (
                <button key={k} type="button" className={tab === k ? "btn-calc" : "doc-btn"} onClick={() => setTab(k)}>
                  {t(`coTab${k[0]!.toUpperCase()}${k.slice(1)}` as StringKey)}
                </button>
              ))}
            </div>
            {tab === "dashboard" && <DashboardTab project={project} isOwner={isOwner} />}
            {tab === "sales" && <SalesTab project={project} canManage={canManage} />}
            {tab === "plots" && <PlotsTab project={project} canManage={canManage} />}
            {/* Keyed by project: switching project starts a fresh form and a fresh "from old deeds" panel. */}
            {tab === "setup" && canManage && <SetupTab key={`${project.id}:${filesTaken}`} project={project} isOwner={isOwner} />}
          </>
        )}
      </div>
    </section>
  );
}

/** OWNER: a whole project (master, standard text, plots) from one .json file. */
function SetupFileButton({ onDone }: { onDone: (projectId: string) => void }) {
  const { t } = useWaT();
  const a = useColonyActions(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  async function take(file: File) {
    setMsg(null);
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      setMsg({ text: t("coSetupFileBad"), ok: false });
      return;
    }
    try {
      const r = await a.setupFile.mutateAsync(json);
      onDone(r.project.id);
      setMsg({ text: t("coSetupFileDone", { name: r.project.name, n: r.plots.added, u: r.plots.updated }), ok: true });
    } catch (err) {
      setMsg({ text: await apiErrorMessage(err, t("coSaveError")), ok: false });
    }
  }
  return (
    <>
      <label className="doc-btn" style={{ display: "inline-block", cursor: a.setupFile.isPending ? "wait" : "pointer" }}>
        ⬆ {t("coSetupFile")}
        <input
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          disabled={a.setupFile.isPending}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void take(f);
          }}
        />
      </label>
      {msg && <span className={msg.ok ? "doc-sub" : "modal-error"}>{msg.text}</span>}
    </>
  );
}

function DashboardTab({ project, isOwner }: { project: ColonyProject; isOwner: boolean }) {
  const { t } = useWaT();
  const { dashboard } = useColonyData(project.id);
  const a = useColonyActions(project.id);
  const [error, setError] = useState<string | null>(null);
  const d = dashboard.data;
  return (
    <div className="dr-form">
      {d && (
        <>
          <p style={{ fontWeight: 700 }}>{t("coPlotsTotal", { total: d.plots.total, a: d.plots.available, d: d.plots.drafted, s: d.plots.sold })}</p>
          <p style={{ fontWeight: 700 }}>{t("coSalesTotal", { n: d.sales.total, deeds: d.sales.deeds, sum: inr(d.sales.consideration) })}</p>
          <p className="doc-sub">{t("coSalesProblems", { e: d.sales.withErrors, w: d.sales.withWarnings })}</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            {d.plots.byBlock.map((b) => (
              <span key={b.block} className="status-pill neutral">
                {t("coBlock")} {b.block}: {b.available}/{b.total} {t("coAvailable")}
              </span>
            ))}
          </div>
        </>
      )}
      <div style={{ marginTop: 14 }}>
        <b>{t("coReadiness")}</b>
        {project.readiness.length ? (
          project.readiness.map((r) => (
            <div key={r} className="modal-error" style={{ margin: "2px 0" }}>
              • {r}
            </div>
          ))
        ) : (
          <p className="doc-sub">{t("coReady")}</p>
        )}
        {isOwner ? (
          <button
            type="button"
            className={project.live ? "doc-btn" : "btn-calc"}
            style={{ marginTop: 8 }}
            disabled={a.live.isPending || (!project.live && project.readiness.length > 0)}
            onClick={() => a.live.mutateAsync(!project.live).catch(async (e) => setError(await apiErrorMessage(e, t("coSaveError"))))}
          >
            {project.live ? t("coStopLive") : t("coGoLive")}
          </button>
        ) : (
          <p className="doc-sub">{t("coOwnerLive")}</p>
        )}
        {project.ownerOnly && <p className="doc-sub">🔒 {t("coOwnerOnlyLive")}</p>}
        {error && <p className="modal-error">{error}</p>}
      </div>
    </div>
  );
}

function ImportBox({ hint, onFile, busy }: { hint: string; onFile: (f: File) => Promise<{ added: number; updated: number; errors: { row: number; reason: string }[] }>; busy: boolean }) {
  const { t } = useWaT();
  const [msg, setMsg] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ row: number; reason: string }[]>([]);
  return (
    <div style={{ marginBottom: 10 }}>
      <label className="doc-btn" style={{ display: "inline-block", cursor: busy ? "wait" : "pointer" }}>
        ⬆ {t("coImport")}
        <input
          type="file"
          accept=".xlsx,.csv,text/csv"
          style={{ display: "none" }}
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setMsg(null);
            setErrors([]);
            try {
              const r = await onFile(f);
              setMsg(t("coImported", { a: r.added, u: r.updated }));
              setErrors(r.errors);
            } catch (err) {
              setMsg(await apiErrorMessage(err, t("coSaveError")));
            }
          }}
        />
      </label>
      <div className="doc-sub">{hint}</div>
      {msg && <div className="doc-sub" style={{ fontWeight: 700 }}>{msg}</div>}
      {errors.length > 0 && (
        <div className="modal-error">
          {t("coImportErrors")} {errors.map((e) => `${t("coRow", { n: e.row })}: ${e.reason}`).join(" · ")}
        </div>
      )}
    </div>
  );
}

/** "ब्लॉक " in the list of columns, for a colony that has blocks. */
const blockColumn = (project: ColonyProject) => (project.hasBlocks ? "ब्लॉक, " : "");

function PlotsTab({ project, canManage }: { project: ColonyProject; canManage: boolean }) {
  const { t } = useWaT();
  const { plots } = useColonyData(project.id);
  const a = useColonyActions(project.id);
  return (
    <div className="dr-form" style={{ overflowX: "auto" }}>
      {canManage && <ImportBox hint={t("coImportPlotsHint", { b: blockColumn(project) })} busy={a.importPlots.isPending} onFile={(f) => a.importPlots.mutateAsync(f)} />}
      <table style={{ borderCollapse: "collapse", fontSize: 13, width: "100%" }}>
        <thead>
          <tr style={{ textAlign: "left" }}>
            {project.hasBlocks && <th>{t("coBlock")}</th>}
            <th>{t("coPlot")}</th>
            <th>{t("coFloor")}</th>
            <th>{t("coCorner")}</th>
            <th>फुट</th>
            <th>वर्गफुट</th>
            <th>पूर्व</th>
            <th>पश्चिम</th>
            <th>उत्तर</th>
            <th>दक्षिण</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {(plots.data ?? []).map((p) => (
            <tr key={p.id} style={{ borderTop: "1px solid #e5e7eb" }}>
              {project.hasBlocks && <td>{p.block || "—"}</td>}
              <td>{p.plotNo}</td>
              <td>{p.floor ?? "—"}</td>
              <td>
                <input type="checkbox" checked={p.corner} disabled={!canManage || a.corner.isPending} aria-label={t("coCorner")} onChange={(e) => a.corner.mutate({ plotId: p.id, corner: e.target.checked })} />
              </td>
              <td>{p.ewFt && p.nsFt ? `${p.ewFt} x ${p.nsFt}` : "—"}</td>
              <td>{p.areaSqft ?? "—"}</td>
              <td>{p.east ?? "—"}</td>
              <td>{p.west ?? "—"}</td>
              <td>{p.north ?? "—"}</td>
              <td>{p.south ?? "—"}</td>
              <td>
                <span className={`status-pill ${p.status === "AVAILABLE" ? "good" : p.status === "SOLD" ? "neutral" : "warn"}`}>{t(`coSt_${p.status}` as StringKey)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SalesTab({ project, canManage }: { project: ColonyProject; canManage: boolean }) {
  const { t, lang } = useWaT();
  const { sales } = useColonyData(project.id);
  const a = useColonyActions(project.id);
  const [editing, setEditing] = useState<ColonySale | "new" | null>(null);
  const [preview, setPreview] = useState<ColonyDeedPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (p: Promise<unknown>) => p.catch(async (e) => setError(await apiErrorMessage(e, t("coSaveError"))));
  return (
    <div>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap", marginBottom: 10 }}>
        <button type="button" className="btn-calc" onClick={() => setEditing("new")}>
          + {t("coNewSale")}
        </button>
        <ImportBox hint={t("coImportSalesHint", { b: blockColumn(project) })} busy={a.importSales.isPending} onFile={(f) => a.importSales.mutateAsync(f)} />
      </div>
      {error && <p className="modal-error">{error}</p>}
      {sales.data && !sales.data.length && <p className="doc-sub">{t("coNoSales")}</p>}
      {(sales.data ?? []).map((s) => (
        <div key={s.id} className="dr-form" style={{ marginBottom: 10, opacity: s.status === "CANCELLED" ? 0.6 : 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontWeight: 800 }}>
                #{s.number} · {s.plotLabel} · {s.buyers.map((b) => b.name).join(", ")} ·{" "}
                <span className={`status-pill ${s.status === "DEED_CREATED" ? "good" : s.status === "CANCELLED" ? "bad" : "warn"}`}>{t(`coSaleSt_${s.status}` as StringKey)}</span>
              </div>
              <div className="doc-sub">
                ₹{inr(s.consideration)} · {t(`coSrc_${s.source}` as StringKey)} · {formatDate(s.createdAt, lang)}
              </div>
              {s.checks.map((c) => (
                <div key={c.code + c.message} className={c.level === "error" ? "modal-error" : "doc-sub"} style={{ margin: "2px 0" }}>
                  {c.level === "error" ? "⛔" : "⚠️"} {c.message}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
              {s.status === "DRAFT" && (
                <>
                  <button type="button" className="doc-btn" onClick={() => setEditing(s)}>
                    {t("coEdit")}
                  </button>
                  {canManage && (
                    <button type="button" className={project.live ? "doc-btn" : "btn-calc"} disabled={a.preview.isPending} onClick={() => run(a.preview.mutateAsync(s.id).then(setPreview))}>
                      {t("coPreview")}
                    </button>
                  )}
                  <button
                    type="button"
                    className={!project.live || s.checks.some((c) => c.level === "error") ? "doc-btn" : "btn-calc"}
                    disabled={a.deed.isPending || !project.live || s.checks.some((c) => c.level === "error")}
                    onClick={() => run(a.deed.mutateAsync(s.id))}
                  >
                    {t("coMakeDeed")}
                  </button>
                </>
              )}
              {s.deedId && (
                <a className="doc-btn" href={`/deeds/${s.deedType ?? "sale-deed"}/edit/${s.deedId}`} target="_blank" rel="noreferrer">
                  {t("coOpenDeed")}
                </a>
              )}
              {s.status !== "CANCELLED" && (
                <button type="button" className="doc-btn" onClick={() => window.confirm(t("coCancelConfirm", { n: s.number })) && run(a.cancelSale.mutateAsync(s.id))}>
                  {t("coCancelSale")}
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
      {editing && <SaleDialog project={project} sale={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {preview && <DeedPreviewDialog preview={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function SaleDialog({ project, sale, onClose }: { project: ColonyProject; sale: ColonySale | null; onClose: () => void }) {
  const { t } = useWaT();
  const { plots } = useColonyData(project.id);
  const a = useColonyActions(project.id);
  // Photos read for a new sale save its draft: from then on the form changes that one.
  const [saved, setSaved] = useState(sale);
  const [f, setF] = useState<SaleForm>(() => saleForm(project, sale));
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(0);
  const [read, setRead] = useState<PhotoRead | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // Asked only where this colony's deed prints them.
  const bankModes = modesWithBank(project.wording);
  const asks = (marker: string) => project.template.includes(marker);
  const plotName = (p: ColonyPlot) => (p.block ? `${t("coBlock")} ${p.block} - ${t("coPlot")} ${p.plotNo}` : `${t(project.kind === "SHOP" ? "coUnit" : "coPlot")} ${p.plotNo}`);
  const paid = (inst: Instalment[]) => inst.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const total = paid(f.instalments);
  const setBuyer = (i: number, patch: Partial<FormBuyer>) => setF({ ...f, buyers: f.buyers.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const setInst = (i: number, patch: Partial<Instalment>) => setF({ ...f, instalments: f.instalments.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const input: ColonySaleInput = {
      ...f,
      buyers: f.buyers.map((b) => ({ ...b, relation: b.relation || "पुत्र" })),
      instalments: f.instalments.map(({ bank, ...x }) => (bank && bankModes.includes(x.mode) ? { ...x, bank } : x)),
    };
    try {
      if (saved) await a.updateSale.mutateAsync({ id: saved.id, input });
      else await a.createSale.mutateAsync(input);
      onClose();
    } catch (err) {
      setError(await apiErrorMessage(err, t("coSaveError")));
    }
  }
  /** Photos go up with the form as it stands; it comes back filled, and saved as a draft. */
  async function fill(files: File[]) {
    setPhotoError(null);
    setReading(files.length);
    try {
      const r = await a.photos.mutateAsync({
        plotId: f.plotId,
        saleId: saved?.id,
        files,
        form: {
          partnerKey: f.partnerKey,
          buyers: f.buyers.map((b) => (b.relation ? { ...b, relation: b.relation } : { ...b, relation: "पुत्र" as const, relationUnsure: true })),
          // A price that only stood in for the payments' total grows with the payments still to come.
          consideration: f.consideration === read?.sum ? 0 : f.consideration,
          instalments: f.instalments,
          expenseBy: f.expenseBy ?? null,
          deedDate: f.deedDate ?? null,
        },
      });
      // Nobody told the price: the payments' total stands in for it here, and is saved only when the person saves.
      const sum = r.sale.consideration ? 0 : paid(r.sale.instalments);
      const next = saleForm(project, r.sale);
      setSaved(r.sale);
      setF(sum ? { ...next, consideration: sum } : next);
      setRead({ notes: r.notes, missing: sum ? r.missing.filter((m) => !m.startsWith("कुल राशि")) : r.missing, sum: sum || null });
    } catch (err) {
      setPhotoError(await apiErrorMessage(err, t("coPhotoFailed")));
    } finally {
      setReading(0);
    }
  }
  const available = (plots.data ?? []).filter((p) => p.status === "AVAILABLE" || p.id === saved?.plotId);
  /** The saved person behind a row of the form: their number is shown masked, and kept when left empty. */
  const stored = (b: FormBuyer) => (typeof b.storedAs === "number" ? saved?.buyers[b.storedAs] : undefined);
  const text = (i: number, k: keyof ColonyBuyer, label: StringKey, extra: Record<string, unknown> = {}) => (
    <label className="modal-field">
      {t(label)}
      <input value={String(f.buyers[i]![k] ?? "")} onChange={(e) => setBuyer(i, { [k]: e.target.value } as Partial<FormBuyer>)} {...extra} />
    </label>
  );
  return (
    <div className="modal-overlay" onClick={() => reading || onClose()}>
      <div className="modal-card modal-card--form" style={{ maxWidth: 760 }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{saved ? t("coEditSale", { n: saved.number }) : t("coNewSale")}</h3>
          <button className="modal-close" onClick={onClose} aria-label={t("coCancel")}>
            ✕
          </button>
        </div>
        <form className="modal-form" onSubmit={submit}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label className="modal-field" style={{ flex: "1 1 200px" }}>
              {t("coPlot")}
              <select required value={f.plotId} disabled={!!saved || reading > 0} onChange={(e) => setF({ ...f, plotId: e.target.value })}>
                <option value="">—</option>
                {available.map((p) => (
                  <option key={p.id} value={p.id}>
                    {plotName(p)} {p.areaSqft ? `(${p.areaSqft} वर्गफुट)` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="modal-field" style={{ flex: "1 1 200px" }}>
              {t("coPartner")}
              <select value={f.partnerKey} onChange={(e) => setF({ ...f, partnerKey: e.target.value })}>
                {project.partners.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <PhotoFill ready={!!f.plotId} reading={reading} read={read} error={photoError} onFiles={fill} />
          {/* What is typed while the photos are being read would be lost: the fields wait. */}
          <fieldset disabled={reading > 0} style={{ display: "contents" }}>
            {f.buyers.map((b, i) => (
              <fieldset key={i} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10 }}>
                <legend style={{ fontWeight: 700 }}>
                  {t("coBuyer", { n: i + 1 })}{" "}
                  {f.buyers.length > 1 && (
                    <button type="button" className="doc-btn" aria-label={t("coRemoveBuyer", { n: i + 1 })} title={t("coRemoveBuyer", { n: i + 1 })} onClick={() => setF({ ...f, buyers: f.buyers.filter((_, j) => j !== i) })}>
                      ✕
                    </button>
                  )}
                </legend>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 8 }}>
                  {text(i, "name", "coName", { required: true, minLength: 2 })}
                  <label className="modal-field">
                    {t("coRelation")}
                    <select required value={b.relation} onChange={(e) => setBuyer(i, { relation: e.target.value as FormBuyer["relation"] })}>
                      {!b.relation && <option value="">{t("coChoose")}</option>}
                      {(["पुत्र", "पुत्री", "पत्नी"] as const).map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  {text(i, "guardian", "coGuardian")}
                  {text(i, "motherName", "coMother")}
                  {text(i, "address", "coAddress")}
                  {text(i, "mobile", "coMobile", { inputMode: "tel" })}
                  {text(i, "email", "coEmail", { type: "email" })}
                  {text(i, "aadhaar", "coAadhaar", { inputMode: "numeric", autoComplete: "off", placeholder: stored(b)?.aadhaarMasked ? t("coAadhaarKeep", { m: stored(b)!.aadhaarMasked! }) : "" })}
                  {text(i, "pan", "coPan", { autoComplete: "off", placeholder: stored(b)?.panMasked ?? "" })}
                </div>
              </fieldset>
            ))}
            {f.buyers.length < 4 && (
              <button type="button" className="doc-btn" onClick={() => setF({ ...f, buyers: [...f.buyers, { ...emptyBuyer(), storedAs: null }] })}>
                {t("coAddBuyer")}
              </button>
            )}
            <label className="modal-field">
              {t("coConsideration")}
              <input type="number" min={1} required value={f.consideration || ""} onChange={(e) => setF({ ...f, consideration: Math.round(Number(e.target.value) || 0) })} />
            </label>
            <div style={{ fontWeight: 700 }}>{t("coInstalments")}</div>
            {f.instalments.map((x, i) => (
              <div key={i} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "end" }}>
                <label className="modal-field">
                  {t("coDate")}
                  <input type="date" required value={x.date} onChange={(e) => setInst(i, { date: e.target.value })} />
                </label>
                <label className="modal-field">
                  {t("coAmount")}
                  <input type="number" min={1} required value={x.amount || ""} onChange={(e) => setInst(i, { amount: Math.round(Number(e.target.value) || 0) })} />
                </label>
                <label className="modal-field">
                  {t("coMode")}
                  <select value={x.mode} onChange={(e) => setInst(i, { mode: e.target.value as PaymentMode })}>
                    {MODES.map((m) => (
                      <option key={m} value={m}>
                        {t(`coMode_${m}` as StringKey)}
                      </option>
                    ))}
                  </select>
                </label>
                {bankModes.includes(x.mode) && (
                  <label className="modal-field">
                    {t("coBank")}
                    <input value={x.bank ?? ""} maxLength={80} onChange={(e) => setInst(i, { bank: e.target.value })} />
                  </label>
                )}
                <label className="modal-field">
                  {t("coRef")}
                  <input value={x.ref} maxLength={120} onChange={(e) => setInst(i, { ref: e.target.value })} />
                </label>
                {f.instalments.length > 1 && (
                  <button type="button" className="doc-btn" onClick={() => setF({ ...f, instalments: f.instalments.filter((_, j) => j !== i) })}>
                    ✕
                  </button>
                )}
              </div>
            ))}
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <button type="button" className="doc-btn" onClick={() => setF({ ...f, instalments: [...f.instalments, emptyPayment()] })}>
                {t("coAddInstalment")}
              </button>
              <span className={total === f.consideration ? "doc-sub" : "modal-error"} style={{ marginTop: 0 }}>
                {t("coInstTotal", { t: inr(total) })}
              </span>
            </div>
            {(asks("{{EXPENSE_BY}}") || asks("{{DEED_DATE}}")) && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {asks("{{EXPENSE_BY}}") && (
                  <label className="modal-field" style={{ flex: "1 1 200px" }}>
                    {t("coExpenseBy")}
                    <select value={f.expenseBy ?? ""} onChange={(e) => setF({ ...f, expenseBy: (e.target.value || null) as ColonySaleInput["expenseBy"] })}>
                      <option value="">{t("coChoose")}</option>
                      <option value="BUYER">{t("coExpense_BUYER")}</option>
                      <option value="SELLER">{t("coExpense_SELLER")}</option>
                    </select>
                  </label>
                )}
                {asks("{{DEED_DATE}}") && (
                  <label className="modal-field" style={{ flex: "1 1 200px" }}>
                    {t("coDeedDate")}
                    <input type="date" value={f.deedDate ?? ""} onChange={(e) => setF({ ...f, deedDate: e.target.value || null })} />
                  </label>
                )}
              </div>
            )}
            {error && <p className="modal-error">{error}</p>}
            {/* In reach however long the form is: after the photos there is little left to type. */}
            <div style={{ position: "sticky", bottom: -22, margin: "0 0 -22px", background: "var(--surface)", padding: "10px 0 16px", zIndex: 1 }}>
              <button type="submit" className="btn-calc modal-submit" disabled={a.createSale.isPending || a.updateSale.isPending}>
                {t("coSave")}
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </div>
  );
}

/** Which form of the maintenance clause this is: the final "from the registry date" or the old "from 1 April 2026". */
function maintForm(text: string): StringKey | null {
  if (/(रजिस्ट्री|पंजीयन)\s*(दिनांक|तारीख|तिथि|की तिथि)\s*से/.test(text)) return "coMaintFinal";
  if (/1\s*अप्रैल\s*2026\s*से|01[./-]04[./-]2026\s*से/.test(text)) return "coMaintOld";
  return null;
}

function SetupTab({ project, isOwner }: { project: ColonyProject; isOwner: boolean }) {
  const { t } = useWaT();
  const a = useColonyActions(project.id);
  const [f, setF] = useState<ColonyProjectInput>(() => ({
    name: project.name,
    kind: project.kind,
    village: project.village,
    ward: project.ward,
    surveyNos: project.surveyNos,
    aliases: project.aliases,
    guidelineSno: project.guidelineSno,
    developer: project.developer,
    partners: project.partners,
    devPermissions: [project.devPermissions[0] ?? "", project.devPermissions[1] ?? ""],
    maintenanceClauses: [project.maintenanceClauses[0] ?? "", project.maintenanceClauses[1] ?? ""],
    guidelineRatePerSqm: project.guidelineRatePerSqm,
    template: project.template,
    templateDeedId: project.templateDeedId,
    companyNumbers: project.companyNumbers,
    hasBlocks: project.hasBlocks,
    wording: project.wording,
    ...(isOwner ? { ownerOnly: project.ownerOnly } : {}),
  }));
  const wording = f.wording ?? project.wording;
  const [numbers, setNumbers] = useState(project.companyNumbers.map((n) => n.slice(-10)).join(", "));
  const [deedRef, setDeedRef] = useState(project.templateDeedId ?? "");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [gq, setGq] = useState(project.name);
  const [gRows, setGRows] = useState<{ sno: number; hi: string; ward: string; plotRes: number; multiCom: number }[]>([]);
  async function findGuideline() {
    try {
      setGRows(await a.guidelineSearch.mutateAsync(gq));
    } catch (err) {
      setMsg({ text: await apiErrorMessage(err, t("coSaveError")), ok: false });
    }
  }
  async function save() {
    setMsg(null);
    try {
      await a.save.mutateAsync({ ...f, companyNumbers: numbers.split(/[,\s]+/).filter(Boolean) });
      setMsg({ text: t("coSaved"), ok: true });
    } catch (err) {
      setMsg({ text: await apiErrorMessage(err, t("coSaveError")), ok: false });
    }
  }
  async function suggest() {
    const id = deedRef.trim().split("/").filter(Boolean).pop() ?? "";
    setMsg(null);
    try {
      const s = await a.suggest.mutateAsync(id);
      setF({ ...f, template: s.template, templateDeedId: id });
      if (s.missing.length) setMsg({ text: t("coSuggestMissing", { m: s.missing.join(" ") }), ok: false });
    } catch (err) {
      setMsg({ text: await apiErrorMessage(err, t("coSaveError")), ok: false });
    }
  }
  const pair = (k: "devPermissions" | "maintenanceClauses", label: StringKey, rows: number) =>
    [0, 1].map((i) => (
      <label key={`${k}${i}`} className="modal-field">
        {t(label, { n: i + 1 })}
        {k === "maintenanceClauses" && i === 1 && ` (${t("coOptional")})`}
        {k === "maintenanceClauses" && maintForm(f[k][i] ?? "") && <span className="doc-sub"> — {t(maintForm(f[k][i] ?? "")!)}</span>}
        <textarea rows={rows} value={f[k][i] ?? ""} onChange={(e) => setF({ ...f, [k]: f[k].map((x, j) => (j === i ? e.target.value : x)) })} />
      </label>
    ));
  return (
    <div>
    <SetupFromDeeds projectId={project.id} f={f} setF={setF} />
    <div className="dr-form">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
        <label className="modal-field">
          {t("coSetupName")}
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <label className="modal-field">
          {t("coKind")}
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as "PLOT" | "SHOP" })}>
            <option value="PLOT">{t("coKindPLOT")}</option>
            <option value="SHOP">{t("coKindSHOP")}</option>
          </select>
        </label>
        <label className="modal-field">
          {t("coAliases")}
          <input value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} />
        </label>
        <label className="modal-field">
          {t("coWard")}
          <input value={f.ward} onChange={(e) => setF({ ...f, ward: e.target.value })} />
        </label>
        <label className="modal-field">
          {t("coSurvey")}
          <input value={f.surveyNos} onChange={(e) => setF({ ...f, surveyNos: e.target.value })} />
        </label>
        <label className="modal-field">
          {t("coVillage")}
          <input value={f.village} onChange={(e) => setF({ ...f, village: e.target.value })} />
        </label>
        <label className="modal-field">
          {t("coDeveloper")}
          <input value={f.developer} onChange={(e) => setF({ ...f, developer: e.target.value })} />
        </label>
        <label className="modal-field">
          {t("coGuidelineRateFallback")}
          <input type="number" min={0} value={f.guidelineRatePerSqm ?? ""} onChange={(e) => setF({ ...f, guidelineRatePerSqm: e.target.value === "" ? null : Number(e.target.value) })} />
        </label>
      </div>
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginTop: 10, fontSize: 14 }}>
        {f.kind === "PLOT" && (
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={f.hasBlocks ?? true} onChange={(e) => setF({ ...f, hasBlocks: e.target.checked })} />
            {t("coHasBlocks")}
          </label>
        )}
        {isOwner && (
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={f.ownerOnly ?? false} onChange={(e) => setF({ ...f, ownerOnly: e.target.checked })} />
            🔒 {t("coOwnerOnly")}
          </label>
        )}
      </div>
      <div style={{ fontWeight: 700, marginTop: 12 }}>{t("coGuidelineRow")}</div>
      <p className="doc-sub" style={{ margin: "2px 0 6px" }}>{f.guidelineSno ? `#${f.guidelineSno}` : t("coGuidelineNone")}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input className="dr-action-select" style={{ flex: "1 1 240px" }} value={gq} onChange={(e) => setGq(e.target.value)} />
        <button type="button" className="doc-btn" disabled={a.guidelineSearch.isPending || gq.trim().length < 3} onClick={findGuideline}>
          {t("coGuidelineFind")}
        </button>
      </div>
      {gRows.map((g) => (
        <div key={g.sno} style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 0", fontSize: 13 }}>
          <span style={{ flex: 1 }}>
            #{g.sno} {g.hi} (वार्ड {g.ward}) — ₹{g.plotRes}/वर्गमीटर{g.multiCom ? `, व्यावसायिक बहुमंजिला ₹${g.multiCom}` : ""}
          </span>
          <button type="button" className={f.guidelineSno === g.sno ? "btn-calc" : "doc-btn"} onClick={() => setF({ ...f, guidelineSno: g.sno })}>
            {t("coGuidelinePick")}
          </button>
        </div>
      ))}
      <div style={{ fontWeight: 700, marginTop: 12 }}>{t("coPartners")}</div>
      {f.partners.map((p, i) => (
        <div key={p.key} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label className="modal-field" style={{ flex: "0 1 140px" }}>
            {t("coPartnerLabel")}
            <input value={p.label} onChange={(e) => setF({ ...f, partners: f.partners.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
          </label>
          <label className="modal-field" style={{ flex: "1 1 360px" }}>
            {t("coPartnerText")}
            <textarea rows={3} value={p.text} onChange={(e) => setF({ ...f, partners: f.partners.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
          </label>
          <button type="button" className="doc-btn" style={{ alignSelf: "center" }} onClick={() => setF({ ...f, partners: f.partners.filter((_, j) => j !== i) })}>
            ✕
          </button>
        </div>
      ))}
      {pair("devPermissions", "coDevPermission", 2)}
      {pair("maintenanceClauses", "coMaintenance", 3)}
      <label className="modal-field">
        {t("coCompanyNumbers")}
        <input value={numbers} onChange={(e) => setNumbers(e.target.value)} />
      </label>
      <details style={{ marginTop: 12 }}>
        <summary style={{ fontWeight: 700, cursor: "pointer" }}>{t("coWording")}</summary>
        <p className="doc-sub">{t("coWordingHint")}</p>
        <label className="modal-field">
          {t("coWordingBuyer", { m: COLONY_BUYER_MARKERS.join(" ") })}
          <textarea rows={3} value={wording.buyer} onChange={(e) => setF({ ...f, wording: { ...wording, buyer: e.target.value } })} />
        </label>
        {MODES.map((m) => (
          <label key={m} className="modal-field" style={{ marginTop: 8 }}>
            {t("coWordingPayment", { mode: t(`coMode_${m}` as StringKey), m: COLONY_PAYMENT_MARKERS.join(" ") })}
            <input value={wording.payments[m] ?? ""} onChange={(e) => setF({ ...f, wording: { ...wording, payments: { ...wording.payments, [m]: e.target.value } } })} />
          </label>
        ))}
      </details>
      <div style={{ fontWeight: 700, marginTop: 12 }}>{t("coTemplate")}</div>
      <p className="doc-sub">{t("coTemplateHint")}</p>
      <p className="doc-sub">{t("coOwnHint")}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input className="dr-action-select" style={{ flex: "1 1 280px" }} placeholder={t("coFromDeed")} value={deedRef} onChange={(e) => setDeedRef(e.target.value)} />
        <button type="button" className="doc-btn" disabled={!deedRef.trim() || a.suggest.isPending} onClick={suggest}>
          {t("coSuggest")}
        </button>
      </div>
      <textarea rows={18} style={{ width: "100%", marginTop: 8, fontFamily: "inherit" }} value={f.template} onChange={(e) => setF({ ...f, template: e.target.value })} />
      <button type="button" className="btn-calc" style={{ marginTop: 10 }} disabled={a.save.isPending} onClick={save}>
        {t("coSaveProject")}
      </button>
      {msg && <p className={msg.ok ? "doc-sub" : "modal-error"}>{msg.text}</p>}
    </div>
    </div>
  );
}
