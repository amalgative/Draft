import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { failureText } from "../../failureText";
import { focusWorldPoint3d } from "../../ui/viewports/studioFocus";
import { detectBimClashes, type BimClash } from "../element/clash";
import {
  cameraTargetFromBcf3Viewpoint,
  exportBimClashesToBcf3,
  parseBcf3Topics,
  publishBcf3TopicsToServer,
  type Bcf3Topic,
} from "../io/bcf3";
import { currentDraftSpace } from "../../commands/version/draftSpaceCommand";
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
  const [bcfOpen, setBcfOpen] = useState(false);
  const [bcfText, setBcfText] = useState("");
  const [bcfTopics, setBcfTopics] = useState<Bcf3Topic[]>([]);
  const [bcfPushing, setBcfPushing] = useState(false);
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

  const focusClash = (c: BimClash) => {
    selectElements([c.elementA, c.elementB]);
    bus.emit("view:zoomWindow", {
      minX: c.at.x - 1500,
      minY: c.at.y - 1500,
      maxX: c.at.x + 1500,
      maxY: c.at.y + 1500,
    });
    focusWorldPoint3d(c.at, 2600);
  };

  const promoteClashToBcf = (c: BimClash) => {
    const raw = exportBimClashesToBcf3(
      [c],
      [],
      state.model.project.name || "Amalgative",
    );
    const parsed = parseBcf3Topics(raw);
    if (!parsed.ok || parsed.topics.length === 0) {
      setBcfNotice(t("bim.bcf3.importFailed", { error: parsed.ok ? "empty" : parsed.error }));
      return;
    }
    setBcfTopics((prev) => {
      const existingTitles = new Set(prev.map((tp) => tp.title));
      const added = parsed.topics.filter((tp) => !existingTitles.has(tp.title));
      return added.length > 0 ? [...prev, ...added] : prev;
    });
    setBcfNotice(t("bim.bcf3.imported", { count: parsed.topics.length }));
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
              .catch(() => {})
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
        <button
          type="button"
          data-testid="bim-issues-bcf3-import-toggle"
          style={clashBtnStyle}
          onClick={() => setBcfOpen((v) => !v)}
        >
          {t("bim.bcf3.import")}
        </button>
        <button
          type="button"
          data-testid="bim-issues-open-coord"
          style={clashBtnStyle}
          onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "coordination" })}
        >
          {t("coordStudio.openStudio")}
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

      {bcfOpen && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            padding: 6,
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
          }}
        >
          <textarea
            data-testid="bim-issues-bcf3-input"
            rows={3}
            value={bcfText}
            placeholder={t("bim.bcf3.importPlaceholder")}
            onChange={(e) => setBcfText(e.target.value)}
            style={{
              width: "100%",
              boxSizing: "border-box",
              fontSize: 11,
              fontFamily: "monospace",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              padding: 4,
            }}
          />
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              data-testid="bim-issues-bcf3-apply-import"
              style={clashBtnStyle}
              onClick={() => {
                const parsed = parseBcf3Topics(bcfText);
                if (!parsed.ok) {
                  setBcfNotice(t("bim.bcf3.importFailed", { error: parsed.error }));
                  return;
                }
                setBcfTopics(parsed.topics);
                setBcfNotice(t("bim.bcf3.imported", { count: parsed.topics.length }));
              }}
            >
              {t("bim.bcf3.import")}
            </button>
            <button
              type="button"
              data-testid="bim-issues-bcf3-push"
              disabled={bcfPushing}
              style={clashBtnStyle}
              onClick={() => {
                const ctx = currentDraftSpace();
                if (!ctx) {
                  setBcfNotice(t("bim.bcf3.importFailed", { error: "disconnected" }));
                  return;
                }
                const payload =
                  bcfTopics.length > 0
                    ? bcfTopics
                    : (() => {
                        const raw = exportBimClashesToBcf3(
                          clashes,
                          list,
                          state.model.project.name || "Amalgative",
                        );
                        const p = parseBcf3Topics(raw);
                        return p.ok ? p.topics : [];
                      })();
                setBcfPushing(true);
                void publishBcf3TopicsToServer(
                  ctx.baseUrl,
                  ctx.ticket,
                  ctx.spaceId,
                  payload,
                )
                  .then((res) => {
                    if (res.ok) {
                      setBcfNotice(t("bim.bcf3.pushed", { count: res.synced }));
                    } else {
                      setBcfNotice(t("bim.bcf3.importFailed", { error: res.error }));
                    }
                  })
                  .catch((err) => {
                    setBcfNotice(t("bim.bcf3.importFailed", { error: failureText(err) }));
                  })
                  .finally(() => setBcfPushing(false));
              }}
            >
              {t("bim.bcf3.pushServer")}
            </button>
          </div>
        </div>
      )}

      {bcfTopics.length > 0 && (
        <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
            {t("bim.bcf3.topicsHeading")} ({bcfTopics.length})
          </div>
          {bcfTopics.map((topic) => {
            const vp = topic.viewpoints[0];
            const guids = vp?.components.selection.map((s) => s.ifc_guid) ?? [];
            const topicText = topic.title;
            return (
              <div
                key={topic.guid}
                style={{
                  padding: "6px 8px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  fontSize: 11.5,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 10, color: "var(--accent)", textTransform: "uppercase" }}>
                    {topic.topic_type} · {topic.topic_status}
                  </div>
                  <div style={{ marginTop: 2 }}>{topicText}</div>
                </div>
                <button
                  type="button"
                  data-testid={`bim-bcf3-focus-${topic.guid}`}
                  style={{ ...clashBtnStyle, flex: "0 0 auto" }}
                  onClick={() => {
                    if (guids.length > 0) selectElements(guids);
                    if (vp?.perspective_camera) {
                      bus.emit("view3d:focusCamera", cameraTargetFromBcf3Viewpoint(vp));
                    }
                  }}
                >
                  {t("bim.bcf3.focusCamera")}
                </button>
              </div>
            );
          })}
        </div>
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
            <div
              key={c.id}
              data-testid={`bim-clash-row-${c.id}`}
              onClick={() => focusClash(c)}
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
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span style={{ fontWeight: 600, fontSize: 10, color: "var(--danger)", textTransform: "uppercase" }}>
                  CLASH
                </span>
                <button
                  type="button"
                  data-testid={`bim-clash-to-bcf-${c.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    promoteClashToBcf(c);
                  }}
                  style={{
                    fontSize: 10,
                    padding: "1px 6px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  {t("bim.issues.createBcf")}
                </button>
              </div>
              <div style={{ marginTop: 2 }}>{c.summary}</div>
            </div>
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
