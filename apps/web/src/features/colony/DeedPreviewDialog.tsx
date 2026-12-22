import { useState } from "react";
import type { ColonyDeedPreview } from "@sampada/shared";
import { useWaT } from "../whatsapp/waI18n";

const inr = (n: number) => n.toLocaleString("en-IN");

/** The deed of a sale as it would be made: what is still blank, the duty, the text. Nothing is saved. */
export function DeedPreviewDialog({ preview, onClose }: { preview: ColonyDeedPreview; onClose: () => void }) {
  const { t } = useWaT();
  const [copied, setCopied] = useState(false);
  const d = preview.duty;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card--deed" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 style={{ fontSize: 16 }}>{preview.title}</h3>
          <button className="modal-close" onClick={onClose} aria-label={t("coCancel")}>
            ✕
          </button>
        </div>
        <div className="deed-modal-body">
          {preview.blanks.length > 0 && (
            <p className="modal-error" style={{ margin: "0 0 14px" }}>
              ⚠️ {t("coPreviewBlanks")}: {preview.blanks.join(", ")}
            </p>
          )}
          {d && (
            <p className="doc-sub" style={{ margin: "0 0 14px" }}>
              <b>{t("coPreviewDuty", { g: inr(d.guideline), s: inr(d.stampDuty), r: inr(d.registration), p: d.allWomen ? "1%" : "3%", t: inr(d.total) })}</b>
              <br />
              {d.how} — {t("coPreviewDutyNote")}
            </p>
          )}
          <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.75, fontSize: 15, textAlign: "justify" }}>{preview.content}</div>
        </div>
        <div className="deed-modal-foot">
          <button
            type="button"
            className="btn-calc"
            onClick={async () => {
              await navigator.clipboard.writeText(preview.content);
              setCopied(true);
            }}
          >
            {copied ? t("coCopied") : t("coCopy")}
          </button>
          <button type="button" className="doc-btn" onClick={onClose}>
            {t("coCancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
