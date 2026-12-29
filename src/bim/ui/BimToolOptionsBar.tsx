/**
 * Floating contextual **BIM Tool Options Bar** (companion to `BimPlacementBar`).
 * Appears for non-placement canvas tools (`bim.grid`, `bim.trim`, `bim.split`,
 * `bim.align`, `bim.match`, `bim.offset`, `bim.mirror`, `bim.beamSystem`,
 * `bim.foundation`, `bim.brace`, `bim.structural`, `bim.dim`) with one-click
 * Modify tool switching, related manager jumps, and an Esc/Cancel trigger.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import { bus } from "../../ipc/bus";
import { registry } from "../../commands/registry";
import { Select } from "../../ui/common/Select";
import { isImperialUnit } from "../../commands/file/newBimOptions";
import { unitsOf } from "../../state/documents";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { getBimState } from "../state/bimDocumentStore";
import {
  getBimToolOptions,
  subscribeBimToolOptions,
  updateBimToolOptions,
} from "../state/placementOptions";

const OFFSET_PRESETS_MM = [200, 500, 1000, 3000] as const;
const OFFSET_PRESETS_IMP: readonly (readonly [number, string])[] = [
  [152, '6"'],
  [305, "1'"],
  [610, "2'"],
  [3048, "10'"],
];

const MODIFY_TOOLS: readonly (readonly [string, StringKey])[] = [
  ["bim.trim", "cmd.bim.trim.title"],
  ["bim.split", "cmd.bim.split.title"],
  ["bim.align", "cmd.bim.align.title"],
  ["bim.match", "cmd.bim.match.title"],
  ["bim.offset", "cmd.bim.offset.title"],
  ["bim.mirror", "cmd.bim.mirror.title"],
];

const MODIFY_SET = new Set<string>(MODIFY_TOOLS.map(([id]) => id));

const TOOL_HINTS: Readonly<Record<string, StringKey>> = {
  "bim.grid": "bim.prompt.startPoint",
  "bim.join": "bim.prompt.pickJunction",
  "bim.trim": "bim.modify.prompt.pickFirstWall",
  "bim.split": "bim.modify.prompt.pickSplitPoint",
  "bim.align": "bim.modify.prompt.pickAlignRef",
  "bim.match": "bim.modify.prompt.pickMatchSource",
  "bim.offset": "bim.modify.prompt.pickWallToOffset",
  "bim.mirror": "bim.modify.prompt.mirrorAxisStart",
  "bim.attachRoof": "bim.roof.refuse.noWalls",
  "bim.roofTrim": "bim.roof.prompt.trimKind",
  "bim.beamSystem": "cmd.bim.beamSystem.title",
  "bim.foundation": "cmd.bim.foundation.title",
  "bim.brace": "cmd.bim.brace.title",
  "bim.structural": "cmd.bim.structural.title",
  "bim.dim": "bim.dim.promptMode",
};

export function BimToolOptionsBar({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession | null;
}) {
  useLanguage();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [toolOpts, setToolOpts] = useState(() => getBimToolOptions(drawing.id));

  useEffect(() => {
    const sync = () => {
      const cmd = session?.activeCommand?.id ?? null;
      setActiveId(cmd && cmd in TOOL_HINTS ? cmd : null);
    };
    sync();
    return bus.on("session:state", sync);
  }, [session]);

  useEffect(() => {
    setToolOpts(getBimToolOptions(drawing.id));
    return subscribeBimToolOptions(() => setToolOpts(getBimToolOptions(drawing.id)));
  }, [drawing.id]);

  useEffect(() => {
    if (activeId !== "bim.mirror" && activeId !== "bim.grid") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "BUTTON")) return;
      e.preventDefault();
      if (activeId === "bim.mirror") {
        const cur = getBimToolOptions(drawing.id);
        updateBimToolOptions({ mirrorCopy: !cur.mirrorCopy }, drawing.id);
      } else {
        const cur = getBimToolOptions(drawing.id);
        if (cur.gridBubbleStart && cur.gridBubbleEnd) {
          updateBimToolOptions({ gridBubbleStart: true, gridBubbleEnd: false }, drawing.id);
        } else if (cur.gridBubbleStart) {
          updateBimToolOptions({ gridBubbleStart: false, gridBubbleEnd: true }, drawing.id);
        } else {
          updateBimToolOptions({ gridBubbleStart: true, gridBubbleEnd: true }, drawing.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeId, drawing.id]);

  if (!activeId || !getBimState(drawing)) return null;
  const hintKey = TOOL_HINTS[activeId];
  const hint = hintKey ? t(hintKey) : "";
  const isModify = MODIFY_SET.has(activeId);

  return (
    <div
      data-testid="bim-tool-options-bar"
      role="toolbar"
      style={{
        position: "fixed",
        top: 90,
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 8,
        padding: "5px 12px",
        background: "var(--bg-panel)",
        border: "1px solid var(--accent)",
        borderRadius: 6,
        boxShadow: "0 4px 16px rgba(0,0,0,0.28)",
        fontSize: 11,
        color: "var(--text)",
        maxWidth: "calc(100% - 24px)",
        zIndex: 60,
        pointerEvents: "auto",
      }}
    >
      <span style={{ fontWeight: 700, color: "var(--accent)", textTransform: "uppercase", fontSize: 10 }}>
        {activeId.replace("bim.", "")}
      </span>
      {isModify && (
        <div data-testid="bim-modify-switcher" style={{ display: "inline-flex", gap: 3 }}>
          {MODIFY_TOOLS.map(([id, labelKey]) => (
            <button
              key={id}
              type="button"
              data-testid={`bim-modify-switch-${id.replace("bim.", "")}`}
              aria-pressed={activeId === id}
              onClick={() => {
                if (!session || activeId === id) return;
                const def = registry.get(id);
                if (def) {
                  session.cancel();
                  void session.run(def).catch(() => {});
                }
              }}
              style={{
                padding: "2px 6px",
                borderRadius: 3,
                border: activeId === id ? "1px solid var(--accent)" : "1px solid var(--border)",
                background:
                  activeId === id
                    ? "color-mix(in srgb, var(--accent) 18%, transparent)"
                    : "var(--bg)",
                color: activeId === id ? "var(--accent)" : "var(--text)",
                fontSize: 10,
                cursor: "pointer",
              }}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
      )}
      {activeId === "bim.offset" && (() => {
        const imperial = isImperialUnit(unitsOf(drawing).baseUnit);
        return (
        <div data-testid="bim-tool-opt-offset-group" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, color: "var(--text-dim)" }}>
            {t("bim.placement.offset")}
            <input
              type="number"
              data-testid="bim-tool-opt-offset"
              aria-label={t("bim.modify.prompt.offsetDistance")}
              value={imperial ? Math.round((toolOpts.offsetDistanceMm / 25.4) * 10) / 10 : toolOpts.offsetDistanceMm}
              min={imperial ? 1 : 10}
              step={imperial ? 1 : 50}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!Number.isFinite(v) || v <= 0) return;
                const mm = imperial ? Math.round(v * 25.4) : v;
                if (mm >= 10) updateBimToolOptions({ offsetDistanceMm: mm }, drawing.id);
              }}
              style={inlineNumInput}
            />
            {imperial ? "in" : "mm"}
          </label>
          {(imperial
            ? OFFSET_PRESETS_IMP
            : OFFSET_PRESETS_MM.map((mm) => [mm, String(mm)] as const)
          ).map(([mm, label]) => (
            <button
              key={mm}
              type="button"
              data-testid={`bim-tool-opt-offset-${mm}`}
              aria-pressed={toolOpts.offsetDistanceMm === mm}
              style={{
                ...miniBtn,
                borderColor: toolOpts.offsetDistanceMm === mm ? "var(--accent)" : "var(--border)",
                color: toolOpts.offsetDistanceMm === mm ? "var(--accent)" : "var(--text)",
              }}
              onClick={() => updateBimToolOptions({ offsetDistanceMm: mm }, drawing.id)}
            >
              {label}
            </button>
          ))}
          {session && (
            <button
              type="button"
              data-testid="bim-tool-opt-offset-apply"
              style={{ ...miniBtn, borderColor: "var(--accent)", color: "var(--accent)" }}
              onClick={() => session.submitText?.(String(toolOpts.offsetDistanceMm))}
            >
              {t("bim.toolOptions.applyOffset")}
            </button>
          )}
        </div>
        );
      })()}
      {activeId === "bim.mirror" && (
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, cursor: "pointer" }}>
          <input
            type="checkbox"
            data-testid="bim-tool-opt-mirror-copy"
            checked={toolOpts.mirrorCopy}
            onChange={(e) => updateBimToolOptions({ mirrorCopy: e.target.checked }, drawing.id)}
          />
          {t("cmd.modify.copy.title")}
        </label>
      )}
      {activeId === "bim.grid" && (
        <div data-testid="bim-tool-opt-grid-group" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span data-testid="bim-tool-opt-grid-seq" style={{ minWidth: 74 }}>
            <Select
              ariaLabel={t("bim.levelsModal.title")}
              value={toolOpts.gridSequence}
              options={[
                { value: "auto", label: t("bim.gridOpt.auto") },
                { value: "number", label: [1, 2, 3].join(", ") },
                { value: "letter", label: ["A", "B", "C"].join(", ") },
              ]}
              onChange={(v) =>
                updateBimToolOptions(
                  { gridSequence: v as "auto" | "number" | "letter" },
                  drawing.id,
                )
              }
            />
          </span>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 10, cursor: "pointer" }}>
            <input
              type="checkbox"
              data-testid="bim-tool-opt-grid-bubble-start"
              checked={toolOpts.gridBubbleStart}
              onChange={(e) => updateBimToolOptions({ gridBubbleStart: e.target.checked }, drawing.id)}
            />
            {t("bim.gridOpt.start")}
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 10, cursor: "pointer" }}>
            <input
              type="checkbox"
              data-testid="bim-tool-opt-grid-bubble-end"
              checked={toolOpts.gridBubbleEnd}
              onChange={(e) => updateBimToolOptions({ gridBubbleEnd: e.target.checked }, drawing.id)}
            />
            {t("bim.gridOpt.end")}
          </label>
        </div>
      )}
      <span style={{ color: "var(--text-dim)" }}>{hint}</span>
      {activeId === "bim.grid" && (
        <button
          type="button"
          style={miniBtn}
          onClick={() => bus.emit("dialog:bimLevels", undefined)}
        >
          {t("bim.levelsModal.title")}
        </button>
      )}
      {activeId === "bim.roofTrim" && session && (
        <div data-testid="bim-roof-trim-mode-group" style={{ display: "inline-flex", gap: 3 }}>
          {(
            [
              ["fascia", t("bim.roof.addFascia"), "fascia"],
              ["gutter", t("bim.roof.addGutter"), "gutter"],
              ["soffit", "soffit", "soffit"],
            ] as const
          ).map(([id, label, kindText]) => (
            <button
              key={id}
              type="button"
              data-testid={"bim-roof-trim-mode-" + id}
              style={miniBtn}
              onClick={() => session.submitText?.(kindText)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {activeId === "bim.attachRoof" && (
        <button
          type="button"
          style={miniBtn}
          onClick={() => {
            if (!session) return;
            const def = registry.get("bim.roofTrim");
            if (def) {
              session.cancel();
              void session.run(def).catch(() => {});
            }
          }}
        >
          {t("cmd.bim.roofTrim.title")}
        </button>
      )}
      {activeId === "bim.dim" && session && (
        <div data-testid="bim-dim-mode-group" style={{ display: "inline-flex", gap: 3 }}>
          {(
            [
              ["chain", "bim.placement.chain", "Chain"],
              ["grid", "cmd.bim.grid.title", "Grid"],
              ["face", "bim.placement.tool.wall", "Face"],
              ["eq", "bim.dim.eqBtn", "Eq"],
            ] as const
          ).map(([id, labelKey, modeText]) => (
            <button
              key={id}
              type="button"
              data-testid={"bim-dim-mode-" + id}
              style={miniBtn}
              onClick={() => session.submitText?.(modeText)}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
      )}
      {activeId === "bim.dim" && (
        <button
          type="button"
          style={miniBtn}
          onClick={() => bus.emit("dialog:bimTagAll", undefined)}
        >
          {t("bim.quickDialogs.applyTags")}
        </button>
      )}
      {(activeId === "bim.beamSystem" || activeId === "bim.foundation" || activeId === "bim.brace") && (
        <button
          type="button"
          style={miniBtn}
          onClick={() => bus.emit("dialog:bimAssembly", { category: "beam" })}
        >
          {t("bim.assembly.modalTitle")}
        </button>
      )}
      {session && (
        <button
          type="button"
          data-testid="bim-tool-options-cancel"
          style={miniBtn}
          onClick={() => session.cancel()}
        >
          Esc
        </button>
      )}
    </div>
  );
}

const inlineNumInput: React.CSSProperties = {
  width: 58,
  padding: "1px 4px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 10,
  fontVariantNumeric: "tabular-nums",
};

const miniBtn: React.CSSProperties = {
  padding: "2px 7px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 10,
  cursor: "pointer",
};
