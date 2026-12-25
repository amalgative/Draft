// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE } from "../scene/entity";
import { addCamOperation, clearCamSetup, getCamSetup } from "../../state/camSetupStore";
import { DEFAULT_CAM_TOOLS } from "./toolLibrary";
import { buildCamSimulation, exportStackGcode } from "./camSimulation";
import {
  buildVCarveDepthPasses,
  computeArcLeadInOut,
  computeChamferGeometry,
} from "./vcarveChamfer";
import { resetLightingStateForTests } from "../render3d/lightingRig";
import { RenderPanel } from "../../ui/panels/RenderPanel";
import { CamPanel } from "../../ui/panels/CamPanel";
import { CamSimulatorModal } from "../../ui/panels/CamSimulatorModal";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: React.ReactNode): HTMLElement {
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
  resetLightingStateForTests();
});

function makeSquareDrawing(id = "cam-p3"): Drawing {
  const d = new Drawing(id, "Square");
  d.add({
    id: "sq1",
    type: "polyline",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    closed: true,
    vertices: [
      { x: 0, y: 0, bulge: 0 },
      { x: 80, y: 0, bulge: 0 },
      { x: 80, y: 60, bulge: 0 },
      { x: 0, y: 60, bulge: 0 },
    ],
  });
  return d;
}

describe("Phase 3 — CAM 3.0 toolpaths & Render/CAM UI", () => {
  it("computes V-carve depth passes, chamfer geometry, and tangent arc lead-in/out", () => {
    const ch = computeChamferGeometry(2, 90);
    expect(ch.depthMm).toBeCloseTo(2);
    expect(ch.radialOffsetMm).toBeCloseTo(0.5);

    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
    ];
    const passes = buildVCarveDepthPasses(pts, 4, 90, 1.5);
    expect(passes).toHaveLength(3);
    expect(passes[0]!.z).toBeCloseTo(-1.5);
    expect(passes[2]!.z).toBeCloseTo(-4);
    expect(passes[2]!.widthAtTopMm).toBeCloseTo(8);

    const lead = computeArcLeadInOut(pts, 6, 1, 6);
    expect(lead.leadIn).toHaveLength(6);
    expect(lead.leadOut).toHaveLength(6);
  });

  it("simulates and exports V-carve, chamfer, and arc lead-in operations", () => {
    const d = makeSquareDrawing("cam-sim-p3");
    addCamOperation(d, {
      kind: "vcarve",
      name: "VCarve 1",
      enabled: true,
      toolId: DEFAULT_CAM_TOOLS[0]!.id,
      cutDepth: 3,
      stepoverPct: 45,
      tabsCount: 0,
      vBitAngleDeg: 60,
      leadInMode: "arc",
    });
    addCamOperation(d, {
      kind: "chamfer",
      name: "Chamfer 1",
      enabled: true,
      toolId: DEFAULT_CAM_TOOLS[0]!.id,
      cutDepth: 1.5,
      stepoverPct: 45,
      tabsCount: 0,
      vBitAngleDeg: 90,
      chamferWidthMm: 2,
    });
    const setup = getCamSetup(d);
    const tl = buildCamSimulation(d, setup, DEFAULT_CAM_TOOLS);
    expect(tl.segments.some((s) => s.opKind === "vcarve" && s.kind === "cut")).toBe(true);
    expect(tl.segments.some((s) => s.opKind === "chamfer" && s.kind === "cut")).toBe(true);
    expect(tl.totalSec).toBeGreaterThan(0);

    const g = exportStackGcode(d, setup, DEFAULT_CAM_TOOLS, "grbl", "millimeters");
    expect(g.opCount).toBe(2);
    expect(g.gcode).toContain("VCarve 1");
    expect(g.gcode).toContain("Chamfer 1");
    clearCamSetup(d);
  });

  it("renders RenderPanel scene lights, CamPanel V-Carve/Chamfer/Pick-Selected, and Split 2D+3D simulator", () => {
    const d = makeSquareDrawing("ui-p3");
    d.setSelection(["sq1"]);

    // RenderPanel scene lights
    const rHost = mount(<RenderPanel drawing={d} />);
    expect(rHost.querySelector('[data-testid="render-scene-lights"]')).not.toBeNull();
    expect(rHost.querySelectorAll("select")).toHaveLength(0);
    act(() => rHost.querySelector<HTMLButtonElement>('[data-testid="render-add-point"]')!.click());
    act(() => rHost.querySelector<HTMLButtonElement>('[data-testid="render-add-spot"]')!.click());
    expect(rHost.textContent).toContain("point-1");
    expect(rHost.textContent).toContain("spot-2");
    act(() => root?.unmount());
    host?.remove();

    // CamPanel V-Carve + Chamfer + Pick Selected
    const cHost = mount(<CamPanel drawing={d} />);
    expect(cHost.querySelectorAll("select")).toHaveLength(0);
    act(() => cHost.querySelector<HTMLButtonElement>('[data-testid="cam-add-vcarve"]')!.click());
    act(() => cHost.querySelector<HTMLButtonElement>('[data-testid="cam-add-chamfer"]')!.click());
    const op0 = getCamSetup(d).operations[0]!;
    act(() => cHost.querySelector<HTMLButtonElement>(`[data-testid="cam-pick-sel-${op0.id}"]`)!.click());
    expect(getCamSetup(d).operations[0]!.binding).toEqual({
      kind: "selection",
      entityIds: ["sq1"],
    });
    const tl = buildCamSimulation(d, getCamSetup(d), DEFAULT_CAM_TOOLS);
    act(() => root?.unmount());
    host?.remove();

    // CamSimulatorModal Split 2D+3D
    mount(
      <CamSimulatorModal
        open={true}
        timeline={tl}
        onExportGcode={() => {}}
        onClose={() => {}}
      />,
    );
    const splitBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="cam-sim-split-btn"]')!;
    act(() => splitBtn.click());
    expect(document.body.querySelector('[data-testid="cam-sim-split-3d-canvas"]')).not.toBeNull();
    clearCamSetup(d);
  });
});
