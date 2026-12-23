import { useRef, useState } from "react";
import { COLONY_MAX_PHOTOS } from "@sampada/shared";
import { useWaT } from "../whatsapp/waI18n";

/** What came of the photos, for the person to look at. */
export interface PhotoRead {
  notes: string[];
  missing: string[];
  /** The price was filled with the total of the payments, this much (nobody said it). */
  sum: number | null;
}

/**
 * The top of the sale form: Aadhaar cards, payment proofs or the company's
 * paper fill it in. The photos are read by the server and not kept.
 */
export function PhotoFill({ ready, reading, read, error, onFiles }: { ready: boolean; reading: number; read: PhotoRead | null; error: string | null; onFiles: (files: File[]) => void }) {
  const { t } = useWaT();
  const photos = useRef<HTMLInputElement>(null);
  const pdf = useRef<HTMLInputElement>(null);
  const [tooMany, setTooMany] = useState(false);
  const take = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    setTooMany(files.length > COLONY_MAX_PHOTOS);
    if (files.length && files.length <= COLONY_MAX_PHOTOS) onFiles(files);
  };
  return (
    <section
      aria-label={t("coPhotoTitle")}
      style={{ border: "1.5px dashed var(--accent)", borderRadius: "var(--radius-sm)", background: "var(--accent-soft)", padding: 12, display: "grid", gap: 8 }}
    >
      <div style={{ fontWeight: 800, color: "var(--fg)" }}>📷 {t("coPhotoTitle")}</div>
      <div style={{ fontSize: 13, color: "var(--fg)" }}>{t("coPhotoHint")}</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn-calc" disabled={!ready || reading > 0} style={!ready || reading > 0 ? { opacity: 0.55 } : undefined} onClick={() => photos.current?.click()}>
          {read ? t("coPhotoMore") : t("coPhotoPick")}
        </button>
        <button type="button" className="doc-btn" disabled={!ready || reading > 0} style={!ready || reading > 0 ? { opacity: 0.55 } : undefined} onClick={() => pdf.current?.click()}>
          {t("coPhotoPdf")}
        </button>
        {/* Photos alone: a phone then opens its gallery / camera, not the file list. */}
        <input ref={photos} type="file" accept="image/*" multiple hidden onChange={take} data-testid="colony-photos" />
        <input ref={pdf} type="file" accept="application/pdf" multiple hidden onChange={take} />
        {!ready && <span style={{ fontSize: 13, color: "var(--fg)" }}>{t("coPhotoPlotFirst")}</span>}
      </div>
      <div role="status" aria-live="polite" style={{ display: "grid", gap: 6, fontSize: 13.5, color: "var(--fg)" }}>
        {reading > 0 && <b>⏳ {t("coPhotoReading", { n: reading })}</b>}
        {tooMany && <span className="modal-error">{t("coPhotoTooMany", { n: COLONY_MAX_PHOTOS })}</span>}
        {!reading && error && <span className="modal-error">{error}</span>}
        {!reading && read && (
          <>
            <b>✅ {t("coPhotoDone")}</b>
            {[...(read.sum ? [t("coPhotoSum", { t: read.sum.toLocaleString("en-IN") })] : []), ...read.notes].map((n) => (
              <span key={n}>⚠️ {n}</span>
            ))}
            {read.missing.length > 0 && (
              <span>
                <b>{t("coPhotoMissing")}:</b> {read.missing.join(", ")}
              </span>
            )}
          </>
        )}
      </div>
      <div className="doc-sub" style={{ margin: 0, fontSize: 12 }}>
        🔒 {t("coPhotoKept")}
      </div>
    </section>
  );
}
