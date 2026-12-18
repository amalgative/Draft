import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { syncEmitted } from "../element/sync";
import { readScheduleStatusDocument } from "../io/scheduleStatus";
import {
  getBimState,
  scheduleDateRangeForDoc,
  setScheduleColourUnknown,
  setScheduleScrubDate,
  setScheduleStatusDocument,
  subscribeBimState,
} from "../state/bimDocumentStore";

export function BimSchedule4DPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const doc = state.scheduleStatus;
  const range = scheduleDateRangeForDoc(doc);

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
                  setScheduleScrubDate(drawing, e.target.value || null);
                  syncEmitted(drawing, state.model, "4D Scrub");
                }}
              />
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
