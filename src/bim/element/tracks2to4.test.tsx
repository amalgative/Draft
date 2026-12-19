// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { makeLayer } from "../../engine/scene/layer";
import { makeText } from "../../engine/scene/entity";
import {
  buildTurntableAngles,
  SECTION_BOX_PRESETS,
  sectionBoxForPreset,
} from "../../engine/render3d/turntablePlan";
import {
  DEFAULT_CAM_TOOLS,
  mergeToolLibraries,
  parseToolLibrary,
  serializeToolLibrary,
} from "../../engine/cam/toolLibrary";
import {
  addCamOperation,
  clearCamSetup,
  duplicateCamOperation,
  getCamSetup,
} from "../../state/camSetupStore";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { syncEmitted } from "./sync";
import { summarize4DStatus } from "../views/scheduleColour";
import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  type SpecDocument,
} from "../io/amspec";
import { applyRecordSpecDiff, computeRecordSpecDiff } from "../io/recordHandoff";
import { SpecReconcileModal } from "../ui/SpecReconcileModal";
import { BimSchedule4DPanel } from "../ui/BimSchedule4DPanel";
import { setBimState, setScheduleStatusDocument } from "../state/bimDocumentStore";
import {
  collectRedlineMarkups,
  isRedlineOverlayVisible,
  REDLINE_RESOLVED_COLOR,
  redlineOverlayStats,
  setRedlineOverlayVisible,
  toggleRedlineMarkupResolved,
} from "../../io/redlineOverlay";
import { REDLINE_MARKUPS_COLOR, REDLINE_MARKUPS_LAYER } from "../../io/xfdfImport";
import { RedlineReviewSection } from "../../ui/panels/RedlineReviewSection";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

function mount(node: React.ReactElement): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
  return host;
}

describe("Track 2 — Render Section Box Presets, Turntable & CAM Tool Library", () => {
  it("returns normalized [0..1] section box presets and evenly spaced turntable angles", () => {
    expect(SECTION_BOX_PRESETS).toHaveLength(5);
    for (const p of SECTION_BOX_PRESETS) {
      const b = sectionBoxForPreset(p);
      expect(b.minX).toBeGreaterThanOrEqual(0);
      expect(b.maxX).toBeLessThanOrEqual(1);
      expect(b.minX).toBeLessThan(b.maxX);
      expect(b.minZ).toBeLessThan(b.maxZ);
    }
    expect(sectionBoxForPreset("topHalf").minZ).toBe(0.5);
    expect(sectionBoxForPreset("planSlice").maxZ).toBe(0.55);

    expect(buildTurntableAngles(4)).toEqual([0, 90, 180, 270]);
    expect(buildTurntableAngles(8)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(buildTurntableAngles(12)).toHaveLength(12);
  });

  it("serializes, parses, and merges CAM tool libraries and duplicates operations", () => {
    const json = serializeToolLibrary(DEFAULT_CAM_TOOLS);
    const parsed = parseToolLibrary(json);
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.tools).toHaveLength(DEFAULT_CAM_TOOLS.length);

    expect("error" in parseToolLibrary("{bad")).toBe(true);
    expect("error" in parseToolLibrary(JSON.stringify({ tools: [] }))).toBe(true);

    const merged = mergeToolLibraries(DEFAULT_CAM_TOOLS, [
      { ...DEFAULT_CAM_TOOLS[0]!, name: "Updated 3 mm" },
      {
        id: "vbit-60",
        name: "60° V-Bit",
        diameter: 6,
        stepoverPct: 30,
        stepDown: 1,
        feedRate: 600,
        plungeFeed: 200,
        spindleRpm: 18000,
        post: "grbl",
      },
    ]);
    expect(merged.added).toBe(1);
    expect(merged.updated).toBe(1);

    const drawing = new Drawing("dcam", "CAM");
    clearCamSetup(drawing);
    addCamOperation(drawing, {
      kind: "profile",
      name: "Cutout",
      toolId: "em-3mm",
      cutDepth: 12,
      stepoverPct: 40,
      tabsCount: 0,
      cutSide: "outside",
      enabled: true,
    });
    const opId = getCamSetup(drawing).operations[0]!.id;
    const afterDup = duplicateCamOperation(drawing, opId);
    expect(afterDup.operations).toHaveLength(2);
    expect(afterDup.operations[1]!.name).toBe("Cutout Copy");
    expect(afterDup.operations[1]!.id).not.toBe(opId);
  });
});

describe("Track 3 — Sequence 4D Studio, Record Diff Modal & Redline Review Overlay", () => {
  it("summarizes 4D schedule status and renders interactive progress bar & status pills", () => {
    const drawing = new Drawing("d4d", "4D");
    const model = new ElementModel(new IdMinter("s4d"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    model.addPhase({ id: "ph-1", name: "Substructure", order: 1 });
    model.addPhase({ id: "ph-2", name: "Envelope", order: 2 });
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "Wall", parameters: [], values: { thickness: 200 } });
    const w1 = model.mint();
    model.addElement({
      id: w1,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 3000, y: 0 } },
      parameters: { phaseCreated: "ph-1" },
    });
    const w2 = model.mint();
    model.addElement({
      id: w2,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 3000 }, end: { x: 3000, y: 3000 } },
      parameters: { phaseCreated: "ph-2" },
    });
    const w3 = model.mint();
    model.addElement({
      id: w3,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 6000 }, end: { x: 3000, y: 6000 } },
      parameters: {},
    });

    const doc = {
      format: "amalgative-schedule-status" as const,
      schemaVersion: 1 as const,
      project: { name: "Test 4D", number: "T-01" },
      dataDate: "2026-06-15",
      entries: [
        { kind: "phase" as const, key: "Substructure", start: "2026-05-01", finish: "2026-05-20", actualStart: "2026-05-01", actualFinish: "2026-05-20", status: "complete" as const, percentComplete: 100 },
        { kind: "phase" as const, key: "Envelope", start: "2026-06-01", finish: "2026-07-15", actualStart: "2026-06-02", actualFinish: null, status: "inProgress" as const, percentComplete: 50 },
      ],
    };

    const summary = summarize4DStatus(model, doc, { date: "2026-06-15" });
    expect(summary.complete).toBe(1);
    expect(summary.inProgress).toBe(1);
    expect(summary.unknown).toBe(1);
    expect(summary.percentComplete).toBe(33);

    setBimState(drawing, model);
    setScheduleStatusDocument(drawing, doc);
    syncEmitted(drawing, model, "Init 4D");

    const el = mount(<BimSchedule4DPanel drawing={drawing} />);
    expect(el.querySelector('[data-testid="bim-4d-progress-bar"]')).not.toBeNull();
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="bim-4d-pill-complete"]')!.click());
    expect(drawing.selected.size).toBeGreaterThan(0);
  });

  it("computes field-level Record .amspec diff, renders modal, and selectively applies", () => {
    const current: SpecDocument = {
      format: AMSPEC_FORMAT,
      schemaVersion: AMSPEC_SCHEMA_VERSION,
      classification: "csi-masterformat",
      project: { name: "P", number: "1" },
      items: [
        { id: "s1", code: "09 29 00", division: "09", title: "Gypsum Board", keynote: "GWB", status: "active", mode: "outline", metadata: {} },
        { id: "s2", code: "07 21 00", division: "07", title: "Thermal Insulation", keynote: "INS", status: "active", mode: "outline", metadata: {} },
        { id: "s3", code: "03 30 00", division: "03", title: "Local Cast Concrete", keynote: "", status: "active", mode: "outline", metadata: {} },
      ],
    };
    const incoming: SpecDocument = {
      format: AMSPEC_FORMAT,
      schemaVersion: AMSPEC_SCHEMA_VERSION,
      classification: "csi-masterformat",
      project: { name: "P", number: "1" },
      items: [
        { id: "s1", code: "09 29 00", division: "09", title: "Gypsum Board Type X", keynote: "GWB-X", status: "active", mode: "outline", metadata: {} },
        { id: "s2", code: "07 21 00", division: "07", title: "Thermal Insulation", keynote: "INS", status: "excluded", mode: "outline", metadata: {} },
        { id: "s4", code: "08 11 13", division: "08", title: "Hollow Metal Doors", keynote: "", status: "active", mode: "outline", metadata: {} },
      ],
    };

    const preview = computeRecordSpecDiff(current, incoming, new Set(["s2"]));
    expect(preview.entries.find((e) => e.id === "s1")?.kind).toBe("updated");
    expect(preview.entries.find((e) => e.id === "s2")?.kind).toBe("protected");
    expect(preview.entries.find((e) => e.id === "s3")?.kind).toBe("preserved");
    expect(preview.entries.find((e) => e.id === "s4")?.kind).toBe("added");

    let appliedIds: ReadonlySet<string> | null = null;
    const el = mount(
      <SpecReconcileModal
        open
        preview={preview}
        onCancel={() => {}}
        onApply={(ids) => {
          appliedIds = ids;
        }}
      />,
    );
    expect(el.querySelector('[data-testid="spec-reconcile-modal"]')).not.toBeNull();
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="spec-reconcile-apply"]')!.click());
    expect(appliedIds).not.toBeNull();

    // Selectively accept only s1 and s2 (skip s4)
    const applied = applyRecordSpecDiff(current, preview, new Set(["s1", "s2"]));
    expect(applied.summary.updated).toBe(2);
    expect(applied.summary.protectedIds).toContain("s2");
    expect(applied.merged.items.some((i) => i.id === "s3")).toBe(true);
    expect(applied.merged.items.some((i) => i.id === "s4")).toBe(false);
  });

  it("collects, toggles resolved state, and controls visibility of Redline markups", () => {
    const drawing = new Drawing("drl", "Redline");
    const layer = makeLayer(REDLINE_MARKUPS_LAYER, REDLINE_MARKUPS_COLOR);
    drawing.addLayer(layer);
    const layerId = drawing.layers().find((l) => l.name === REDLINE_MARKUPS_LAYER)!.id;
    const note = {
      ...makeText("mk1", { x: 100, y: 200 }, "Check door swing", 50, layerId),
      color: REDLINE_MARKUPS_COLOR,
    };
    drawing.add(note);

    const items = collectRedlineMarkups(drawing);
    expect(items).toHaveLength(1);
    expect(items[0]!.resolved).toBe(false);
    expect(redlineOverlayStats(items)).toEqual({ total: 1, open: 1, resolved: 0 });

    const el = mount(<RedlineReviewSection drawing={drawing} />);
    expect(el.querySelector('[data-testid="redline-markup-mk1"]')).not.toBeNull();
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="redline-toggle-mk1"]')!.click());
    expect(drawing.get("mk1")?.color).toBe(REDLINE_RESOLVED_COLOR);

    expect(toggleRedlineMarkupResolved(drawing, "mk1")).toBe(false);
    expect(drawing.get("mk1")?.color).toBe(REDLINE_MARKUPS_COLOR);

    expect(setRedlineOverlayVisible(drawing, false)).toBe(1);
    expect(isRedlineOverlayVisible(drawing)).toBe(false);
  });
});
