import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { syncEmitted } from "../element/sync";
import { buildSpecTakeoff } from "../element/specLink";
import { exportLinks } from "../io/quantityLink";
import { readScheduleStatusDocument } from "../io/scheduleStatus";
import {
  getBimState,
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
  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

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
    }, 650);
    return () => window.clearInterval(timer);
  }, [playing, drawing, range?.first, range?.last, totalDays, state]);

  if (!state) return null;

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
          {range && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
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
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <button
                    type="button"
                    style={{
                      padding: "3px 8px",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      background: "var(--bg-panel)",
                      color: "var(--text)",
                      cursor: "pointer",
                      fontSize: 11,
                    }}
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
                    style={{ flex: 1 }}
                  />
                </div>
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
        </>
      )}
    </div>
  );
}
