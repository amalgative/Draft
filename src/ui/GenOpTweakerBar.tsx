import { useEffect, useState } from "react";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import type { Drawing } from "../engine/scene/drawing";
import {
  clearLastGenOp,
  getLastGenOp,
  subscribeLastGenOp,
  type LastGenOpRecord,
} from "../state/lastGenOpStore";

/**
 * Compact live post-run tweaker bar for generative commands (`SCATTER3D`,
 * `ROOFGEN`, `TOPOSITE`). Lets drafters swap presets/seasons, step spacing or
 * pitch, or reseed in place with 1 click.
 */
export function GenOpTweakerBar({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [rec, setRec] = useState<LastGenOpRecord | null>(() => getLastGenOp(drawing.id));

  useEffect(() => {
    setRec(getLastGenOp(drawing.id));
    return subscribeLastGenOp(() => setRec(getLastGenOp(drawing.id)));
  }, [drawing.id]);

  if (!rec) return null;

  const stepDown = () => {
    if (!rec.onNumeric || rec.numericValue === undefined || rec.numericStep === undefined) return;
    const min = rec.numericMin ?? 0;
    rec.onNumeric(Math.max(min, rec.numericValue - rec.numericStep));
  };
  const stepUp = () => {
    if (!rec.onNumeric || rec.numericValue === undefined || rec.numericStep === undefined) return;
    const max = rec.numericMax ?? 99999;
    rec.onNumeric(Math.min(max, rec.numericValue + rec.numericStep));
  };

  return (
    <div
      data-testid="gen-op-tweaker-bar"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderTop: "1px solid var(--border)",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-panel)",
        fontSize: 10.5,
        flexWrap: "wrap",
      }}
    >
      <span style={{ color: "var(--accent)", fontWeight: 600 }}>{rec.commandName}</span>
      <span style={{ color: "var(--text-dim)" }}>{rec.summary}</span>

      {rec.presetOptions && rec.onPreset && (
        <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
          {rec.presetOptions.map((opt) => {
            const active = rec.presetValue === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`gen-tweak-preset-${opt.value}`}
                onClick={() => rec.onPreset?.(opt.value)}
                style={{
                  padding: "2px 6px",
                  borderRadius: 3,
                  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                  background: active
                    ? "color-mix(in srgb, var(--accent) 18%, transparent)"
                    : "var(--bg)",
                  color: active ? "var(--accent)" : "var(--text)",
                  cursor: "pointer",
                  fontSize: 10,
                }}
              >
                {opt.chip}
              </button>
            );
          })}
        </div>
      )}

      {rec.onNumeric && rec.numericValue !== undefined && (
        <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
          {rec.numericLabel && (
            <span style={{ color: "var(--text-dim)" }}>{rec.numericLabel}:</span>
          )}
          <button type="button" onClick={stepDown} style={pillBtn}>
            -
          </button>
          <span style={{ color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>
            {`${rec.numericValue}${rec.numericUnit ?? ""}`}
          </span>
          <button type="button" onClick={stepUp} style={pillBtn}>
            +
          </button>
        </div>
      )}

      {rec.canReseed && rec.onReseed && (
        <button
          type="button"
          data-testid="gen-tweak-reseed"
          onClick={() => rec.onReseed?.()}
          style={pillBtn}
        >
          {t("genTweaker.reseed")}
        </button>
      )}

      <span style={{ flex: 1 }} />
      <button
        type="button"
        aria-label={t("genTweaker.dismiss")}
        onClick={() => clearLastGenOp(drawing.id)}
        style={pillBtn}
      >
        ×
      </button>
    </div>
  );
}

const pillBtn: React.CSSProperties = {
  padding: "2px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10,
};
