import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { failureText } from "../../failureText";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { currentDraftSpace, onDraftSpaceChange } from "../../commands/version/draftSpaceCommand";
import { syncEmitted } from "../element/sync";
import { buildSpecTakeoff } from "../element/specLink";
import { exportLinks } from "../io/quantityLink";
import { NOT_IN_DOCUMENT, readScheduleStatusDocument } from "../io/scheduleStatus";
import {
  build4DSequencePackage,
  link4DPhasingToSheet,
  push4DPackageToDraftSpace,
} from "../views/schedule4dSheet";
import { SCHEDULE_COLOURS, summarize4DStatus } from "../views/scheduleColour";
import { elementOfEmitted } from "../element/solve";
import { Select } from "../../ui/common/Select";
import { computeCranePoseAtProgress, planCraneLogistics } from "../ops/craneLogistics";
import {
  getBimState,
  notifyBimState,
  scheduleDateRangeForDoc,
  setScheduleColourUnknown,
  setScheduleScrubDate,
  setScheduleStatusDocument,
  subscribeBimState,
} from "../state/bimDocumentStore";

function parseIsoDayMs(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addIsoDays(iso: string, days: number): string {
  const ms = parseIsoDayMs(iso) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function BimSchedule4DPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [pushingSpace, setPushingSpace] = useState(false);
  useEffect(() => {
    const u1 = subscribeBimState(drawing, () => bump((n) => n + 1));
    const u2 = onDraftSpaceChange(() => bump((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);

  const state = getBimState(drawing);
  const doc = state?.scheduleStatus ?? null;
  const range = scheduleDateRangeForDoc(doc);
  const totalDays = range ? Math.max(0, Math.round((parseIsoDayMs(range.last) - parseIsoDayMs(range.first)) / 86_400_000)) : 0;
  const activeDate = range ? (state?.scrubDate ?? doc?.dataDate ?? range.first) : null;
  const currentDay = range && activeDate
    ? Math.max(0, Math.min(totalDays, Math.round((parseIsoDayMs(activeDate) - parseIsoDayMs(range.first)) / 86_400_000)))
    : 0;

  useEffect(() => {
    if (!playing || !range || !state) return;
    if (totalDays <= 0) {
      setPlaying(false);
      return;
    }
    const stepDays = Math.max(1, Math.round(totalDays / 30));
    const intervalMs = Math.max(120, Math.round(650 / speed));
    const timer = window.setInterval(() => {
      const curState = getBimState(drawing);
      const curDoc = curState?.scheduleStatus;
      if (!curState || !curDoc) {
        setPlaying(false);
        return;
      }
      const curIso = curState.scrubDate ?? curDoc.dataDate ?? range.first;
      const curOffset = Math.max(0, Math.round((parseIsoDayMs(curIso) - parseIsoDayMs(range.first)) / 86_400_000));
      const nextOffset = curOffset + stepDays;
      if (nextOffset >= totalDays) {
        setScheduleScrubDate(drawing, range.last);
        syncEmitted(drawing, curState.model, "4D Scrub");
        setPlaying(false);
      } else {
        setScheduleScrubDate(drawing, addIsoDays(range.first, nextOffset));
        syncEmitted(drawing, curState.model, "4D Scrub");
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playing, drawing, range?.first, range?.last, totalDays, state, speed]);

  if (!state) return null;

  const summary4d = doc
    ? summarize4DStatus(state.model, doc, { date: activeDate ?? undefined, colourUnknown: true })
    : null;
  const selectByElementIds = (ids: readonly string[]) => {
    const idSet = new Set(ids);
    const matching = new Set<string>();
    for (const ent of drawing.modelSpace().all()) {
      const owner = elementOfEmitted(ent);
      if (owner && idSet.has(owner)) matching.add(ent.id);
    }
    drawing.setSelection(matching);
  };
  const jumpToDay = (nextIso: string) => {
    setPlaying(false);
    setScheduleScrubDate(drawing, nextIso);
    syncEmitted(drawing, state.model, "4D Scrub");
  };

  const handleExportTakeoff = () => {
    const takeoff = buildSpecTakeoff(state.model);
    const linksDoc = exportLinks(state.model, state.model.quantityLinks());
    const payload = {
      format: "amalgative-spec-quantities" as const,
      schemaVersion: 1 as const,
      project: { name: state.model.project.name, number: state.model.project.number },
      takeoff,
      links: linksDoc.links,
    };
    const slug = (state.model.project.name || "project")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "project";
    const fileName = `${slug}-takeoff.amqty.json`;
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const blob = new Blob([JSON.stringify(payload, null, 2) + "\n"], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    }
    setNotice(t("bim.schedule4d.takeoffDone", { fileName }));
  };

  const onFilePick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const parsed = readScheduleStatusDocument(await file.text());
    if ("refused" in parsed) {
      setError(parsed.refused);
      return;
    }
    setScheduleStatusDocument(drawing, parsed.document);
    syncEmitted(drawing, state.model, "4D Schedule");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 8, fontSize: 12 }}>
      <label
        style={{
          display: "inline-flex",
          justifyContent: "center",
          padding: "5px 8px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg-panel)",
          cursor: "pointer",
          fontSize: 11.5,
        }}
      >
        {t("bim.schedule4d.import")}
        <input
          type="file"
          accept=".amsts,.json"
          style={{ display: "none" }}
          onChange={(e) => {
            void onFilePick(e.target.files?.[0]).catch(() => {});
          }}
        />
      </label>

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button
          type="button"
          style={{
            padding: "4px 8px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
            color: "var(--text)",
            cursor: "pointer",
            fontSize: 11,
          }}
          onClick={handleExportTakeoff}
        >
          {t("bim.schedule4d.exportTakeoff")}
        </button>
      </div>
      {notice && <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{notice}</div>}
      {error && <div style={{ color: "var(--danger)", fontSize: 11 }}>{error}</div>}

      {!doc ? (
        <div style={{ color: "var(--text-dim)", fontSize: 11.5 }}>{t("bim.schedule4d.empty")}</div>
      ) : (
        <>
          <div style={{ fontWeight: 600 }}>
            {doc.project.name} ({doc.entries.length})
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5 }}>
            <input
              type="checkbox"
              checked={state.colourUnknown}
              onChange={(e) => {
                setScheduleColourUnknown(drawing, e.target.checked);
                syncEmitted(drawing, state.model, "4D Schedule Unknown");
              }}
            />
            {t("bim.schedule4d.colourUnknown")}
          </label>
          {summary4d && (
            <div data-testid="bim-4d-analytics" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                <span style={{ fontWeight: 600 }}>{t("bim.schedule4d.progress")}</span>
                <span>{String(summary4d.percentComplete) + "%"}</span>
              </div>
              <div
                data-testid="bim-4d-progress-bar"
                style={{
                  display: "flex",
                  height: 8,
                  borderRadius: 4,
                  overflow: "hidden",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                {summary4d.total > 0 && (
                  <>
                    <div style={{ flexGrow: summary4d.complete, background: SCHEDULE_COLOURS.complete }} />
                    <div style={{ flexGrow: summary4d.inProgress, background: SCHEDULE_COLOURS.inProgress }} />
                    <div style={{ flexGrow: summary4d.notStarted, background: SCHEDULE_COLOURS.notStarted }} />
                    <div style={{ flexGrow: summary4d.unknown, background: SCHEDULE_COLOURS[NOT_IN_DOCUMENT] }} />
                  </>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
                {(
                  [
                    ["complete", t("bim.schedule4d.pill.complete"), summary4d.complete, SCHEDULE_COLOURS.complete],
                    ["inProgress", t("bim.schedule4d.pill.inProgress"), summary4d.inProgress, SCHEDULE_COLOURS.inProgress],
                    ["notStarted", t("bim.schedule4d.pill.notStarted"), summary4d.notStarted, SCHEDULE_COLOURS.notStarted],
                    [NOT_IN_DOCUMENT, t("bim.schedule4d.pill.unknown"), summary4d.unknown, SCHEDULE_COLOURS[NOT_IN_DOCUMENT]],
                  ] as const
                ).map(([key, label, count, color]) => (
                  <button
                    key={key}
                    type="button"
                    data-testid={`bim-4d-pill-${key}`}
                    onClick={() => selectByElementIds(summary4d.idsByStatus[key])}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      minWidth: 0,
                      padding: "3px 6px",
                      borderRadius: 3,
                      border: `1px solid ${color}`,
                      background: "var(--bg)",
                      color: "var(--text)",
                      cursor: "pointer",
                      fontSize: 10.5,
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
                    <span style={{ fontWeight: 600 }}>{count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {range && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <button
                type="button"
                data-testid="bim-4d-link-sheet"
                style={{
                  padding: "4px 8px",
                  borderRadius: 3,
                  border: "1px solid var(--accent)",
                  background: "var(--bg-panel)",
                  color: "var(--accent)",
                  fontWeight: 600,
                  cursor: "pointer",
                  fontSize: 11,
                }}
                onClick={() => {
                  const res = link4DPhasingToSheet(state.model, doc, activeDate ?? doc.dataDate ?? range.first);
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Link4DSheet");
                  setNotice(t("bim.schedule4d.linkedSheet", { sheet: res.sheet.number }));
                  bus.emit("dialog:bimSheetComposer", { sheetId: res.sheet.id });
                }}
              >
                {t("bim.schedule4d.linkSheet")}
              </button>
              <button
                type="button"
                data-testid="bim-4d-export-package"
                style={{
                  padding: "4px 8px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  color: "var(--text)",
                  cursor: "pointer",
                  fontSize: 11,
                }}
                onClick={() => {
                  const pkg = build4DSequencePackage(state.model, doc, activeDate ?? doc.dataDate ?? range.first);
                  const slug = (state.model.project.name || "project")
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/(^-|-$)/g, "") || "project";
                  const fileName = `${slug}-4d-package.json`;
                  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                    try {
                      const blob = new Blob([JSON.stringify(pkg, null, 2) + "\n"], { type: "application/json" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = fileName;
                      a.click();
                      URL.revokeObjectURL(url);
                    } catch {
                      // Headless/jsdom environments may omit createObjectURL
                    }
                  }
                  setNotice(t("bim.schedule4d.packageExported", { fileName }));
                }}
              >
                {t("bim.schedule4d.exportPackage")}
              </button>
              {currentDraftSpace() && (
                <button
                  type="button"
                  data-testid="bim-4d-push-space"
                  disabled={pushingSpace}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 3,
                    border: "1px solid var(--accent)",
                    background: "var(--bg-panel)",
                    color: "var(--accent)",
                    cursor: "pointer",
                    fontSize: 11,
                  }}
                  onClick={() => {
                    const space = currentDraftSpace();
                    if (!space) return;
                    setPushingSpace(true);
                    void push4DPackageToDraftSpace(
                      state.model,
                      doc,
                      space,
                      activeDate ?? doc.dataDate ?? range.first,
                    )
                      .then((asset) => {
                        setNotice(t("bim.schedule4d.pushedSpace", { name: asset.name }));
                      })
                      .catch((err) => {
                        setError(failureText(err));
                      })
                      .finally(() => setPushingSpace(false));
                  }}
                >
                  {t("bim.schedule4d.pushSpace")}
                </button>
              )}
              <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
                {state.scrubDate ?? doc.dataDate ?? range.first} ({range.first} .. {range.last})
              </span>
              <input
                type="date"
                min={range.first}
                max={range.last}
                value={state.scrubDate ?? doc.dataDate ?? range.first}
                onChange={(e) => {
                  setPlaying(false);
                  setScheduleScrubDate(drawing, e.target.value || null);
                  syncEmitted(drawing, state.model, "4D Scrub");
                }}
              />
              {totalDays > 0 && (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
                    <button type="button" style={transportBtn} onClick={() => jumpToDay(range.first)}>
                      {t("bim.schedule4d.jumpStart")}
                    </button>
                    <button
                      type="button"
                      style={transportBtn}
                      onClick={() => jumpToDay(addIsoDays(range.first, Math.max(0, currentDay - 7)))}
                    >
                      -7d
                    </button>
                    <button
                      type="button"
                      style={transportBtn}
                      onClick={() => {
                        if (!playing && currentDay >= totalDays) {
                          setScheduleScrubDate(drawing, range.first);
                          syncEmitted(drawing, state.model, "4D Scrub");
                        }
                        setPlaying((p) => !p);
                      }}
                    >
                      {playing ? t("bim.schedule4d.pause") : t("bim.schedule4d.play")}
                    </button>
                    <button
                      type="button"
                      style={transportBtn}
                      onClick={() => jumpToDay(addIsoDays(range.first, Math.min(totalDays, currentDay + 7)))}
                    >
                      +7d
                    </button>
                    <button
                      type="button"
                      style={transportBtn}
                      onClick={() => jumpToDay(doc.dataDate ?? range.first)}
                    >
                      {t("bim.schedule4d.jumpData")}
                    </button>
                    <button type="button" style={transportBtn} onClick={() => jumpToDay(range.last)}>
                      {t("bim.schedule4d.jumpEnd")}
                    </button>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 72px", gap: 6, alignItems: "center" }}>
                    <input
                      type="range"
                      min={0}
                      max={totalDays}
                      value={currentDay}
                      aria-label={t("bim.schedule4d.scrubTimeline")}
                      onChange={(e) => {
                        setPlaying(false);
                        const offset = Number(e.target.value) || 0;
                        setScheduleScrubDate(drawing, addIsoDays(range.first, offset));
                        syncEmitted(drawing, state.model, "4D Scrub");
                      }}
                      style={{ minWidth: 0, width: "100%" }}
                    />
                    <Select
                      ariaLabel={t("bim.schedule4d.speed")}
                      value={String(speed)}
                      options={["0.5", "1", "2", "4"].map((v) => ({
                        value: v,
                        label: `${v}×`,
                      }))}
                      onChange={(v) => setSpeed(Number(v) || 1)}
                    />
                  </div>
                </>
              )}
            </div>
          )}
          <button
            type="button"
            style={{
              padding: "4px 8px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
            onClick={() => {
              setPlaying(false);
              setScheduleStatusDocument(drawing, null);
              syncEmitted(drawing, state.model, "Clear 4D Schedule");
            }}
          >
            {t("bim.schedule4d.clear")}
          </button>

          {/* 4D Crane Assembly Sync Card */}
          {(() => {
            const progress01 = totalDays > 0 ? currentDay / totalDays : 0;
            let seq = 1;
            const craneReport = planCraneLogistics(state.model, () => `cr-4d-${seq++}`, "Tower45m");
            const pose = computeCranePoseAtProgress(craneReport, progress01);
            const slewDeg = Math.round(((pose.boomAzimuthRad * 180) / Math.PI) * 10) / 10;
            return (
              <div
                data-testid="bim-4d-crane-sync"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                  padding: 6,
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  fontSize: 10.5,
                }}
              >
                <div style={{ fontWeight: 600, color: "var(--accent)" }}>
                  {t("bim.schedule4d.craneHeading")}
                </div>
                <div style={{ color: "var(--text)" }}>{pose.activePickLabel}</div>
                <div style={{ color: "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}>
                  {`Slew ${slewDeg}° · R ${pose.trolleyRadiusM.toFixed(1)} m · Hook ${(pose.hookZMm / 1000).toFixed(1)} m · ${pose.utilizationPct.toFixed(0)}%`}
                </div>
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
}

const transportBtn: React.CSSProperties = {
  minWidth: 0,
  padding: "3px 4px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10.5,
};
