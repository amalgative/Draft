// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../scene/drawing";
import { CommandSession } from "../../commands/session";
import { DEFAULT_APPEARANCE, makeLine, makePolyline } from "../scene/entity";
import { DEFAULT_SECTION_BOX, type SceneLightSpec } from "../render3d/lightingRig";
import {
  applySectionBoxHandleDrag,
  hitSceneLight,
  hitScreenHandle,
  sceneLightMarkerSegments,
  sectionBoxHandles,
  sectionBoxWireframeEdges,
  type SceneBounds3,
} from "../render3d/renderGizmos";
import {
  buildMepTeeEntities,
  buildSlopedMepPoints,
  detectMepTees,
  extractMepRouteFromSelection,
  type MepRun,
} from "./mepSystems";
import { appendSurveySpotCsv, extractPadFromSelection } from "./siteCivil";
import {
  buildCabinet3DEntities,
  buildCabinetFootprintPreview,
  CABINET_PRESETS,
} from "./millwork";
import {
  applyTitleblockToAllLayouts,
  REVISION_STAMP_GENERATED_BY,
  stampRevisionOnAllLayouts,
  TITLEBLOCK_GENERATED_BY,
} from "../scene/titleblockBuilder";
import { historyFor } from "../commands/historyFor";
import { clearWorkspaceCanvasTool, getWorkspaceCanvasTool } from "../../state/workspaceCanvasTool";
import { MepPanel } from "../../ui/panels/MepPanel";
import { SitePanel } from "../../ui/panels/SitePanel";
import { MillworkPanel } from "../../ui/panels/MillworkPanel";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: React.ReactElement): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  clearWorkspaceCanvasTool();
});

function makeSession(drawing: Drawing) {
  return new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
}

describe("Track 3 — Render 3D gizmos", () => {
  const bounds: SceneBounds3 = { minX: 0, minY: 0, minZ: 0, maxX: 1000, maxY: 800, maxZ: 500 };

  it("produces 12 edges, 6 clamped handles, and hit-tests cleanly", () => {
    const box = { ...DEFAULT_SECTION_BOX, enabled: true, minX: 0.1, maxX: 0.9, minY: 0.2, maxY: 0.8, minZ: 0.1, maxZ: 0.9 };
    expect(sectionBoxWireframeEdges(box, bounds)).toHaveLength(12);
    const handles = sectionBoxHandles(box, bounds);
    expect(handles).toHaveLength(6);

    const moved = applySectionBoxHandleDrag(box, bounds, "x", 1, -5000);
    expect(moved.maxX).toBeCloseTo(box.minX + 0.04, 5);

    const proj = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y });
    const hit = hitScreenHandle(handles, proj, { x: 100, y: 400 }, 10);
    expect(hit?.axis).toBe("x");
    expect(hit?.sign).toBe(-1);
  });

  it("builds point, spot, and area light marker segments and hits light markers", () => {
    const mk = (kind: SceneLightSpec["kind"], x: number): SceneLightSpec => ({
      id: kind,
      name: kind,
      kind,
      enabled: true,
      x,
      y: 20,
      z: 30,
      color: 0xffffff,
      intensity: 1,
      distance: 10,
      angleDeg: 35,
    });
    const pt = mk("point", 10);
    const sp = mk("spot", 50);
    const ar = mk("area", 90);
    expect(sceneLightMarkerSegments(pt, 2)).toHaveLength(5);
    expect(sceneLightMarkerSegments(sp, 2)).toHaveLength(8);
    expect(sceneLightMarkerSegments(ar, 2)).toHaveLength(7);

    const proj = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y });
    expect(hitSceneLight([pt, sp, ar], proj, { x: 52, y: 21 }, 12)?.id).toBe("spot");
  });
});

describe("Track 3 — MEP click-to-route & tee detection", () => {
  it("extracts sloped route from connected lines or polyline and detects tee junctions", () => {
    const drawing = new Drawing("mep-t3", "MEP");
    const l1 = { ...makeLine("l1", { x: 0, y: 0 }, { x: 2000, y: 0 }, "0"), ...DEFAULT_APPEARANCE };
    const l2 = { ...makeLine("l2", { x: 2000, y: 0 }, { x: 2000, y: 1000 }, "0"), ...DEFAULT_APPEARANCE };
    drawing.add(l1);
    drawing.add(l2);
    drawing.setSelection(["l2", "l1"]);

    const pts = extractMepRouteFromSelection(drawing, 3000, 2);
    expect(pts).toHaveLength(3);
    expect(pts![2]!.z).toBeCloseTo(3000 - 3000 * 0.02, 2);

    const sloped = buildSlopedMepPoints([{ x: 0, y: 0 }, { x: 1000, y: 0 }], 2500, 1);
    expect(sloped[1]!.z).toBeCloseTo(2490, 3);

    const main: MepRun = {
      id: "r1",
      name: "main",
      system: "supplyAir",
      profile: "rect",
      sizeMm: 300,
      points: [{ x: 0, y: 0, z: 2750 }, { x: 4000, y: 0, z: 2750 }],
    };
    const branch: MepRun = {
      id: "r2",
      name: "branch",
      system: "supplyAir",
      profile: "rect",
      sizeMm: 200,
      points: [{ x: 2000, y: 0, z: 2750 }, { x: 2000, y: 1500, z: 2750 }],
    };
    const tees = detectMepTees([main, branch]);
    expect(tees).toHaveLength(1);
    expect(buildMepTeeEntities(tees, "0")).toHaveLength(1);
  });

  it("toggles MepPanel click-to-route banner and routes from selected polyline", () => {
    const drawing = new Drawing("mep-ui", "MepUi");
    const poly = {
      ...makePolyline("p1", [{ x: 0, y: 0, bulge: 0 }, { x: 1500, y: 0, bulge: 0 }, { x: 1500, y: 900, bulge: 0 }], false, "0"),
      ...DEFAULT_APPEARANCE,
    };
    drawing.add(poly);
    drawing.setSelection(["p1"]);
    const el = mount(createElement(MepPanel, { drawing, session: makeSession(drawing) }));

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="mep-route-canvas-btn"]')!.click());
    expect(getWorkspaceCanvasTool()?.kind).toBe("mepRoute");
    expect(el.querySelector('[data-testid="mep-route-banner"]')).not.toBeNull();

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="mep-route-selection-btn"]')!.click());
    expect([...drawing.modelSpace().all()].some((e) => e.generatedBy === "workspace:mep")).toBe(true);
  });
});

describe("Track 3 — Site grading pad & spot elevation picking", () => {
  it("extracts grading pad from selection, appends survey CSV, and arms tools in SitePanel", () => {
    const drawing = new Drawing("site-t3", "Site");
    const padPoly = {
      ...makePolyline("pad", [
        { x: 5000, y: 4000, bulge: 0 },
        { x: 15000, y: 4000, bulge: 0 },
        { x: 15000, y: 12000, bulge: 0 },
        { x: 5000, y: 12000, bulge: 0 },
      ], true, "0"),
      ...DEFAULT_APPEARANCE,
    };
    drawing.add(padPoly);
    drawing.setSelection(["pad"]);

    const extracted = extractPadFromSelection(drawing, 102.5);
    expect(extracted).toEqual({ minX: 5000, minY: 4000, maxX: 15000, maxY: 12000, elevation: 102.5 });
    expect(appendSurveySpotCsv("0,0,100", 1234.4, 5678.9, 101.256, "SP1")).toBe("0,0,100\n1234,5679,101.26,SP1");

    const el = mount(createElement(SitePanel, { drawing, session: makeSession(drawing) }));
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="site-draw-pad-btn"]')!.click());
    expect(getWorkspaceCanvasTool()?.kind).toBe("sitePad");

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="site-pick-spot-btn"]')!.click());
    expect(getWorkspaceCanvasTool()?.kind).toBe("siteSpot");

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="site-pad-from-sel-btn"]')!.click());
    expect(el.querySelector('[data-testid="site-results-card"]')).not.toBeNull();
  });
});

describe("Track 3 — Millwork on-canvas placement & rotation", () => {
  it("rotates placed cabinet solids with unique ID prefixes and shows WorkspaceHeader", () => {
    const spec = CABINET_PRESETS[0]!;
    const rotated = buildCabinet3DEntities(spec, "0", { x: 1000, y: 500 }, { idPrefix: "cab1", rotationDeg: 90 });
    expect(rotated.every((e) => e.id.startsWith("mw:cab1:"))).toBe(true);
    expect(rotated[0]!.rotation).toBeCloseTo(Math.PI / 2, 5);

    const preview = buildCabinetFootprintPreview(spec, { x: 0, y: 0 }, 90);
    expect(preview.corners).toHaveLength(4);
    expect(preview.corners[1]!.y).toBeCloseTo(spec.width, 3);

    const drawing = new Drawing("mw-t3", "Millwork");
    const el = mount(createElement(MillworkPanel, { drawing, session: makeSession(drawing) }));
    expect(el.querySelector('[data-testid="millwork-workspace-header"]')).not.toBeNull();
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="millwork-place-canvas-btn"]')!.click());
    expect(getWorkspaceCanvasTool()?.kind).toBe("millworkPlace");
  });
});

describe("Track 3 — Sheets batch titleblock & revision stamp", () => {
  it("applies titleblock and revision stamp across multiple layouts with single undo", () => {
    const drawing = new Drawing("sheet-t3", "Sheets");
    drawing.addLayout("A-101", { width: 420, height: 297 });
    drawing.addLayout("A-102", { width: 420, height: 297 });
    drawing.addLayout("A-103", { width: 420, height: 297 });
    expect(drawing.layouts().length).toBeGreaterThanOrEqual(3);

    const tbCount = applyTitleblockToAllLayouts(
      drawing,
      {
        layout: "right",
        paperWidth: 420,
        paperHeight: 297,
        projectName: "Canal House",
        projectNumber: "2401",
        sheetNumber: "A-101",
        sheetTitle: "Plan",
        clientName: "Client",
        scale: "1:100",
        drawnBy: "AB",
        issueDate: "2026-12-22",
      },
      "0",
    );
    expect(tbCount).toBe(drawing.layouts().length);
    for (const l of drawing.layouts()) {
      expect([...l.space.all()].some((e) => e.generatedBy === TITLEBLOCK_GENERATED_BY)).toBe(true);
    }

    const revCount = stampRevisionOnAllLayouts(drawing, "Rev 2", "2026-12-22", "Permit set", "0");
    expect(revCount).toBe(drawing.layouts().length);
    for (const l of drawing.layouts()) {
      expect([...l.space.all()].some((e) => e.generatedBy === REVISION_STAMP_GENERATED_BY)).toBe(true);
    }

    historyFor(drawing).undo();
    for (const l of drawing.layouts()) {
      expect([...l.space.all()].some((e) => e.generatedBy === REVISION_STAMP_GENERATED_BY)).toBe(false);
    }
  });
});
