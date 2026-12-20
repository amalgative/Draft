import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { detectBimClashes } from "../element/clash";
import { exportBimClashesToBcf3 } from "../io/bcf3";
import { auditModelSpecs } from "../element/specLink";
import { isMuted, severityOf } from "../element/issue";
import { sortedIssues } from "../element/issues";
import { elementOfEmitted } from "../element/solve";
import {
  clearBimClashes,
  clearBimSpecAudit,
  getBimState,
  muteBimIssue,
  setBimClashes,
  setBimSpecAudit,
  subscribeBimState,
  unmuteBimIssue,
} from "../state/bimDocumentStore";

export function BimIssuesPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [checking, setChecking] = useState(false);
  const [bcfNotice, setBcfNotice] = useState<string | null>(null);
  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const mutes = state.model.allMutes();
  const list = sortedIssues(state.issues, mutes);
  const clashes = state.clashes;
  const specFindings = state.specAudit;

  const selectElements = (targets: readonly string[]) => {
    const want = new Set(targets);
    const ids: string[] = [];
    for (const ent of drawing.modelSpace().all()) {
      const owner = elementOfEmitted(ent);
      if (owner && want.has(owner)) ids.push(ent.id);
    }
    if (ids.length > 0) drawing.setSelection(ids);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8 }}>
      <div style={{ display: "flex", gap: 6, marginBottom: 2 }}>
        <button
          type="button"
          disabled={checking}
          style={clashBtnStyle}
          onClick={() => {
            setChecking(true);
            void detectBimClashes(state.model)
              .then((found) => setBimClashes(drawing, found))
              .finally(() => setChecking(false));
          }}
        >
          {checking ? "..." : t("bim.issues.clashCheck")}
        </button>
        <button
          type="button"
          style={clashBtnStyle}
          onClick={() => {
            const report = auditModelSpecs(state.model);
            setBimSpecAudit(drawing, report.findings);
          }}
        >
          {t("bim.issues.specAudit")}
        </button>
        <button
          type="button"
          data-testid="bim-issues-bcf3-export"
          title={t("bim.bcf3.heading")}
          style={clashBtnStyle}
          onClick={() => {
            const json = exportBimClashesToBcf3(
              clashes,
              list,
              state.model.project.name || "Amalgative",
            );
            try {
              if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                const blob = new Blob([json], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "bim-issues.bcf.json";
                a.click();
                URL.revokeObjectURL(url);
              }
            } catch {
              // Headless/jsdom environments may omit createObjectURL
            }
            setBcfNotice(t("bim.bcf3.exported", { count: clashes.length + list.length }));
          }}
        >
          {t("bim.bcf3.export")}
        </button>
        {(clashes.length > 0 || specFindings.length > 0) && (
          <button
            type="button"
            style={clashBtnStyle}
            onClick={() => {
              clearBimClashes(drawing);
              clearBimSpecAudit(drawing);
            }}
          >
            {t("bim.issues.clearClashes")}
          </button>
        )}
      </div>

      {bcfNotice && (
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{bcfNotice}</div>
      )}

      {list.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
          {t("bim.issues.none")}
        </div>
      ) : (
        list.map((issue, i) => {
          const muted = isMuted(mutes, issue);
          const sev = severityOf(issue.kind);
          return (
            <div
              key={[issue.kind, issue.subject ?? i].join(":")}
              style={{
                padding: "6px 8px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                opacity: muted ? 0.55 : 1,
                fontSize: 11.5,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span
                  style={{
                    fontWeight: 600,
                    color: sev === "error" ? "var(--danger)" : "var(--accent)",
                    textTransform: "uppercase",
                    fontSize: 10,
                  }}
                >
                  {sev}
                </span>
                <button
                  type="button"
                  style={{
                    fontSize: 10.5,
                    padding: "1px 6px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "transparent",
                    color: "var(--text)",
                    cursor: "pointer",
                  }}
                  onClick={() =>
                    muted ? unmuteBimIssue(drawing, issue) : muteBimIssue(drawing, issue)
                  }
                >
                  {muted ? t("bim.issues.unmute") : t("bim.issues.mute")}
                </button>
              </div>
              <div style={{ marginTop: 3, color: "var(--text)" }}>{issue.message}</div>
            </div>
          );
        })
      )}

      {clashes.length > 0 && (
        <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
            {t("bim.issues.clashesHeading")} ({clashes.length})
          </div>
          {clashes.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => selectElements([c.elementA, c.elementB])}
              style={{
                textAlign: "left",
                padding: "6px 8px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                fontSize: 11.5,
                cursor: "pointer",
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 10, color: "var(--danger)", textTransform: "uppercase" }}>
                CLASH
              </div>
              <div style={{ marginTop: 2 }}>{c.summary}</div>
            </button>
          ))}
        </div>
      )}

      {specFindings.length > 0 && (
        <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
            {t("bim.issues.specHeading")} ({specFindings.length})
          </div>
          {specFindings.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => selectElements(f.elementIds)}
              style={{
                textAlign: "left",
                padding: "6px 8px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                fontSize: 11.5,
                cursor: f.elementIds.length > 0 ? "pointer" : "default",
              }}
            >
              <div
                style={{
                  fontWeight: 600,
                  fontSize: 10,
                  color: f.severity === "error" ? "var(--danger)" : "var(--accent)",
                  textTransform: "uppercase",
                }}
              >
                {f.severity}
              </div>
              <div style={{ marginTop: 2 }}>{f.message}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const clashBtnStyle: React.CSSProperties = {
  flex: 1,
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11.5,
};
