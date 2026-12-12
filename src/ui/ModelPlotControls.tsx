import { useEffect, useState } from "react";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { Fieldset } from "./common/Fieldset";
import { Select } from "./common/Select";
import { Toggle } from "./common/Toggle";
import { formatScale, scaleLabel, scalesForSystem, scaleSystemOf } from "../engine/scene/layout";
import { parseModelScale } from "../commands/layout/modelPlotCommand";
import type { ModelAreaKind } from "../commands/layout/modelPlotAreas";
import type { ModelScale } from "../engine/export/modelPlot";
import type { Quadrant } from "../engine/render3d/viewports";
import type { BaseUnit } from "../engine/units/units";

/**
 * The MODEL surface's own controls (added 2026-10-06) — what a sheet's dialog
 * has no counterpart for: WHICH part of the model, and at WHAT scale.
 *
 * ⚠⚠ **Draft-only, and deliberately not in `ui/common/`.** The four portable
 * plot files are under an IN-FLIGHT drift record until Redline ports them
 * (`plotDrift.test.ts`), so the model surface adds its controls HERE and reuses
 * the portable ones untouched — the presets, the printer, ink and lineweights,
 * the pen table, orientation, offset and the picture.
 */

/** ⚠ Explicit maps — a templated key is invisible to the orphan sweep. */
const AREA_LABEL: Record<ModelAreaKind, StringKey> = {
  last: "modelPlot.area.last",
  extents: "modelPlot.area.extents",
  display: "modelPlot.area.display",
  view: "modelPlot.area.view",
  pane: "modelPlot.area.pane",
  all4: "modelPlot.area.all4",
};

const QUADRANT_LABEL: Record<Quadrant, StringKey> = {
  topLeft: "vports.quadrant.topLeft",
  topRight: "vports.quadrant.topRight",
  bottomLeft: "vports.quadrant.bottomLeft",
  bottomRight: "vports.quadrant.bottomRight",
};

/** Plot area: the regions offered, the pane to plot, and the window pick. */
export function ModelAreaControls({
  id,
  kind,
  onKind,
  hasLast,
  lastDetail,
  fourUp,
  panes,
  pane,
  onPane,
  onPick,
  refusal,
}: {
  id?: string;
  kind: ModelAreaKind;
  onKind: (kind: ModelAreaKind) => void;
  /** Whether the drawing holds a last window — "Last window" is offered only then. */
  hasLast: boolean;
  /** "12 × 8 feet" for the last window. */
  lastDetail?: string;
  /** Whether the four-panel view is open — One pane and All four need it. */
  fourUp: boolean;
  /** The quadrants with a pane to plot. */
  panes: readonly Quadrant[];
  pane: Quadrant | undefined;
  onPane: (q: Quadrant) => void;
  /** Hide the dialog and take two corners on screen. */
  onPick: () => void;
  /** Why the chosen area cannot plot, if it cannot. */
  refusal: string | null;
}) {
  const kinds: ModelAreaKind[] = [
    ...(hasLast ? (["last"] as const) : []),
    "extents",
    "display",
    "view",
    ...(fourUp ? (["pane", "all4"] as const) : []),
  ];
  return (
    <Fieldset {...(id ? { id } : {})} title={t("plot.plotArea")} command="PLOT">
      <label className="frow">
        <span>{t("plot.whatToPlotLabel")}</span>
      </label>
      <Select
        ariaLabel={t("plot.whatToPlot")}
        value={kind}
        options={kinds.map((k) => ({ value: k, label: t(AREA_LABEL[k]) }))}
        onChange={(k: string) => onKind(k as ModelAreaKind)}
      />
      {kind === "pane" && (
        <Select
          ariaLabel={t("modelPlot.aria.pane")}
          value={pane ?? ""}
          options={panes.map((q) => ({ value: q, label: t(QUADRANT_LABEL[q]) }))}
          onChange={(q: string) => onPane(q as Quadrant)}
        />
      )}
      <p className="hint">
        {kind === "last" && lastDetail ? lastDetail : t(AREA_HINT[kind])}
      </p>
      {!fourUp && <p className="hint">{t("modelPlot.hint.fourUp", { vports: "VPORTS 4" })}</p>}
      {/* ⚠ Picking hides the dialog: the corners are taken ON the drawing,
          where the drafter can see what they frame. */}
      <button className="btn" onClick={onPick}>
        {hasLast ? t("modelPlot.btn.pickAnother") : t("modelPlot.btn.pick")}
      </button>
      {refusal && <p style={{ color: "var(--danger, #d05a5a)" }}>{refusal}</p>}
    </Fieldset>
  );
}

const AREA_HINT: Record<ModelAreaKind, StringKey> = {
  last: "modelPlot.hint.last",
  extents: "modelPlot.hint.extents",
  display: "modelPlot.hint.display",
  view: "modelPlot.hint.view",
  pane: "modelPlot.hint.pane",
  all4: "modelPlot.hint.all4",
};

/** The paper — a named stock, never "the sheet": model space has none. */
export function ModelPaperControls({
  id,
  paperNames,
  paperName,
  onPaperName,
}: {
  id?: string;
  paperNames: readonly string[];
  paperName: string;
  onPaperName: (name: string) => void;
}) {
  return (
    <Fieldset {...(id ? { id } : {})} title={t("plot.paperSize")}>
      <Select
        ariaLabel={t("plot.paperToPlotOnto")}
        value={paperName}
        options={paperNames.map((n) => ({ value: n, label: n }))}
        onChange={(n: string) => onPaperName(n)}
      />
    </Fieldset>
  );
}

const FIT = "fit";
const CUSTOM = "custom";
/** The typed keyword for a fitted scale — canonical in every language (§8.1). */
const FIT_KEYWORD = "Fit";

/**
 * The plot scale: FIT, a standard scale, or one typed.
 *
 * ⚠⚠ **A fitted plot's scale is SHOWN, as a figure**, under the control — the
 * reason §13.1a refused model plotting was a fit whose scale nobody could say.
 */
export function ModelScaleControls({
  id,
  scale,
  onScale,
  base,
  stated,
}: {
  id?: string;
  scale: ModelScale;
  onScale: (scale: ModelScale) => void;
  base: BaseUnit;
  /** What it plots at — every tile's scale, formatted. Null when it cannot plot. */
  stated: string | null;
}) {
  const listed = scalesForSystem(scaleSystemOf(base)).map((s) => s.ratio);
  const isListed = scale.kind === "ratio" && listed.includes(scale.ratio);
  const [typing, setTyping] = useState(scale.kind === "ratio" && !isListed);
  const [typed, setTyped] = useState(scale.kind === "ratio" ? formatScale(scale.ratio) : "");
  // ⚠ An unlisted scale arriving from outside shows in the box; typing into
  // the box sets the same value back, so this does not fight the drafter.
  const ratio = scale.kind === "ratio" ? scale.ratio : 0;
  useEffect(() => {
    if (ratio > 0 && !scalesForSystem(scaleSystemOf(base)).some((s) => s.ratio === ratio)) {
      setTyped((was) => (parseModelScale(was)?.kind === "ratio" ? was : formatScale(ratio)));
    }
  }, [ratio, base]);
  const value = scale.kind === "fit" ? FIT : typing || !isListed ? CUSTOM : String(scale.ratio);
  const bad = typing && typed.trim() !== "" && !parseModelScale(typed);
  return (
    <Fieldset {...(id ? { id } : {})} title={t("plot.plotScale")}>
      <Toggle
        label={t("plot.fitToPaper")}
        ariaLabel={t("plot.fitToPaper")}
        checked={scale.kind === "fit"}
        title={t("modelPlot.tip.fit")}
        onChange={(next) => {
          setTyping(false);
          onScale(next ? { kind: "fit" } : { kind: "ratio", ratio: listed.find((r) => r <= 1) ?? 1 });
        }}
      />
      {scale.kind !== "fit" && (
        <Select
          ariaLabel={t("plot.plotScale")}
          value={value}
          options={[
            ...listed.map((r) => ({ value: String(r), label: scaleLabel(r) })),
            { value: CUSTOM, label: t("modelPlot.scale.custom") },
          ]}
          onChange={(v: string) => {
            if (v === CUSTOM) {
              setTyping(true);
              return;
            }
            setTyping(false);
            onScale({ kind: "ratio", ratio: Number(v) });
          }}
        />
      )}
      {scale.kind !== "fit" && (typing || !isListed) && (
        <label className="frow" style={{ marginTop: 6 }}>
          <span>{t("modelPlot.scale.typedLabel")}</span>
          <input
            aria-label={t("modelPlot.scale.typed")}
            value={typed}
            placeholder="1:48"
            onChange={(e) => {
              setTyped(e.target.value);
              const parsed = parseModelScale(e.target.value);
              if (parsed && parsed.kind === "ratio") onScale(parsed);
            }}
          />
        </label>
      )}
      {bad && <p style={{ color: "var(--danger, #d05a5a)" }}>{t("modelPlot.validate.scale", { fit: FIT_KEYWORD })}</p>}
      <p className="hint" style={{ fontWeight: 700 }}>
        {stated ? t("modelPlot.scale.stated", { scale: stated }) : ""}
      </p>
    </Fieldset>
  );
}
