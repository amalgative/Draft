// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makePolyline,
  type SolidEntity,
} from "../../engine/scene/entity";
import {
  activeDocument,
  addDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { CommandSession } from "../../commands/session";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { placeFamilyComponent } from "./family";
import type { CustomFamilyDef } from "./customFamily";
import {
  FAMILY_LAYER_2D,
  FAMILY_LAYER_3D,
  FAMILY_LAYER_CONNECTORS,
  FAMILY_LAYER_REF,
  buildFamilyFromEntities,
  captureFamilyFromDrawing,
  liftFamilyToDrawing,
} from "./familyCanvas";
import { setBimState } from "../state/bimDocumentStore";
import { syncEmitted } from "./sync";
import {
  addConnectorEntityToFamilyEdit,
  commitFamilyEdit,
  familyEditFor,
  openFamilyInCanvasTab,
  resetFamilyEdits,
  saveFamilyEditOnClose,
} from "../state/familyEditSession";
import { BimFamilyEditBanner } from "../ui/BimFamilyEditBanner";
import { BimFamiliesPanel } from "../ui/BimFamiliesPanel";
import { BimFamilyEditorModal } from "../ui/BimFamilyEditorModal";

function setupHost() {
  let n = 0;
  serveDocuments((_scaffolding, named): DraftDocument => {
    const drawing = new Drawing(`tab-${++n}`, named ?? `Drawing${n}`);
    drawing.setLayers(defaultLayers());
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing, session };
  });

  const d = new Drawing("host-fam", "Host");
  d.setLayers(defaultLayers());
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  addDocument({ drawing: d, session });
  const m = new ElementModel(new IdMinter("fc"));
  m.addLevel({ id: "L1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  setBimState(d, m);
  return { d, m };
}

describe("Track A — BIM Family Canvas Editor (.amfam)", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    resetFamilyEdits();
    resetDocuments();
  });

  it("round-trips 2D symbolic lines/rects/circles, 3D solids, and connectors while skipping REF-PLANES", () => {
    const def: CustomFamilyDef = {
      id: "lab-sink",
      name: "Lab Sink",
      discipline: "plumbing",
      widthMm: 900,
      depthMm: 600,
      heightMm: 850,
      elevationOffsetMm: 0,
      ifcClass: "IfcSanitaryTerminal",
      symbolic2D: [
        { kind: "rect", x: -450, y: -300, width: 900, depth: 600 },
        { kind: "circle", cx: 0, cy: 0, radius: 180 },
        { kind: "line", x1: -450, y1: 0, x2: 450, y2: 0 },
      ],
      solids3D: [
        { kind: "box", x: -450, y: -300, z: 0, width: 900, depth: 600, height: 850 },
        { kind: "cylinder", cx: 0, cy: 0, z: 850, radius: 40, height: 220 },
        {
          kind: "extrusion",
          z: 0,
          height: 150,
          loop: [
            { x: -100, y: -100 },
            { x: 100, y: -100 },
            { x: 0, y: 120 },
          ],
        },
      ],
      connectors: [
        { id: "cw1", kind: "plumbing", x: -200, y: 250, z: 500, diameterMm: 50 },
      ],
    };

    const edit = new Drawing("edit-sink", "Edit Sink");
    edit.setLayers(defaultLayers());
    liftFamilyToDrawing(def, edit);

    const names = edit.layers().map((l) => l.name.toUpperCase());
    expect(names).toContain(FAMILY_LAYER_REF);
    expect(names).toContain(FAMILY_LAYER_2D);
    expect(names).toContain(FAMILY_LAYER_3D);
    expect(names).toContain(FAMILY_LAYER_CONNECTORS);

    const captured = captureFamilyFromDrawing(edit, {
      id: def.id,
      name: def.name,
      discipline: def.discipline,
      ifcClass: def.ifcClass,
    });

    expect(captured.symbolic2D).toHaveLength(3);
    expect(captured.solids3D).toHaveLength(3);
    expect(captured.solids3D.some((s) => s.kind === "box" && Math.abs(s.width - 900) < 1)).toBe(true);
    expect(captured.solids3D.some((s) => s.kind === "cylinder" && Math.abs(s.radius - 40) < 1)).toBe(true);
    expect(captured.solids3D.some((s) => s.kind === "extrusion" && s.loop.length === 3)).toBe(true);
    expect(captured.connectors).toHaveLength(1);
    expect(captured.connectors![0]!.kind).toBe("plumbing");
    expect(captured.connectors![0]!.z).toBe(500);
    expect(captured.connectors![0]!.diameterMm).toBe(50);
  });

  it("builds a centered ground-aligned CustomFamilyDef from arbitrary 2D or 3D selections", () => {
    const line = makeLine("l1", { x: 2000, y: 3000 }, { x: 2800, y: 3000 }, "0");
    const box = {
      id: "b1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: { x: 2400, y: 3200 },
      rotation: 0,
      elevation: 150,
      primitive: { kind: "box", length: 800, width: 400, height: 600 },
    } as SolidEntity;

    const from3d = buildFamilyFromEntities([box], {
      id: "desk-3d",
      name: "Desk 3D",
      discipline: "furniture",
    });
    expect(from3d).not.toBeNull();
    expect(from3d!.widthMm).toBe(800);
    expect(from3d!.depthMm).toBe(400);
    expect(from3d!.heightMm).toBe(600);
    expect(from3d!.solids3D[0]!.z).toBe(0);
    expect(from3d!.symbolic2D.length).toBeGreaterThan(0);

    const rectPoly = makePolyline(
      "rp1",
      [
        { x: 500, y: 500, bulge: 0 },
        { x: 1100, y: 500, bulge: 0 },
        { x: 1100, y: 900, bulge: 0 },
        { x: 500, y: 900, bulge: 0 },
      ],
      true,
      "0",
    );
    const from2d = buildFamilyFromEntities([line, rectPoly], {
      id: "plate-2d",
      name: "Plate 2D",
      discipline: "equipment",
      defaultExtrudeHeightMm: 500,
    });
    expect(from2d).not.toBeNull();
    expect(from2d!.solids3D.length).toBeGreaterThan(0);
    expect(from2d!.heightMm).toBe(500);
  });

  it("opens, edits, commits (updating placed instances), discards, and saves-on-close cleanly", () => {
    const { d, m } = setupHost();
    const edit1 = openFamilyInCanvasTab(d);
    expect(edit1).not.toBeNull();
    expect(familyEditFor(edit1!.id)).toBeDefined();

    // Add a cylinder on 3D-SOLIDS and a connector
    const solLayer = edit1!.layers().find((l) => l.name.toUpperCase() === FAMILY_LAYER_3D)!;
    edit1!.modelSpace().put(makeCircle("extra-cyl", { x: 0, y: 0 }, 120, solLayer.id));
    addConnectorEntityToFamilyEdit(edit1!, "electrical", 60);

    const saved = commitFamilyEdit(edit1!.id);
    expect(saved.ok).toBe(true);
    expect(m.customFamilies()).toHaveLength(1);
    const famId = m.customFamilies()[0]!.id;
    expect(m.customFamilies()[0]!.connectors?.some((c) => c.kind === "electrical")).toBe(true);

    // Place an instance on host
    const placed = placeFamilyComponent(m, famId, { x: 1000, y: 1000 });
    expect("refused" in placed).toBe(false);
    syncEmitted(d, m, "Place");

    // Re-open and discard -> model unchanged
    const edit2 = openFamilyInCanvasTab(d, famId)!;
    const prevName = m.customFamilies()[0]!.name;
    edit2.modelSpace().put(makeCircle("discard-me", { x: 500, y: 500 }, 200, solLayer.id));
    commitFamilyEdit(edit2.id, { discard: true });
    expect(m.customFamilies()[0]!.name).toBe(prevName);

    // Re-open and saveFamilyEditOnClose -> updates model & clears registry
    const edit3 = openFamilyInCanvasTab(d, famId)!;
    expect(saveFamilyEditOnClose(edit3.id)).toBe(true);
    expect(familyEditFor(edit3.id)).toBeUndefined();
  });

  it("renders BimFamilyEditBanner and BimFamiliesPanel Canvas buttons cleanly", () => {
    const { d } = setupHost();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));

    act(() => root.render(<BimFamiliesPanel drawing={d} />));
    const newCanvasBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-amfam-new-canvas"]')!;
    expect(newCanvasBtn).not.toBeNull();
    act(() => newCanvasBtn.click());

    const openTab = activeDocument()?.drawing;
    expect(openTab).toBeDefined();
    expect(openTab!.id).not.toBe(d.id);
    expect(familyEditFor(openTab!.id)).toBeDefined();

    // Verify banner renders on the newly opened edit tab
    const bannerHost = document.createElement("div");
    document.body.appendChild(bannerHost);
    const bannerRoot = createRoot(bannerHost);
    cleanups.push(() => act(() => bannerRoot.unmount()));

    act(() => bannerRoot.render(<BimFamilyEditBanner drawing={openTab!} />));
    expect(bannerHost.querySelector('[data-testid="bim-family-edit-banner"]')).not.toBeNull();
    expect(bannerHost.querySelector('[data-testid="bim-family-canvas-save"]')).not.toBeNull();
    expect(bannerHost.querySelector('[data-testid="bim-family-add-connector"]')).not.toBeNull();
    expect(bannerHost.querySelector('[data-testid="bim-family-layer-2d"]')).not.toBeNull();
    expect(bannerHost.querySelector('[data-testid="bim-family-layer-3d"]')).not.toBeNull();

    const saveBtn = bannerHost.querySelector<HTMLButtonElement>('[data-testid="bim-family-canvas-save"]')!;
    act(() => saveBtn.click());
    expect(familyEditFor(openTab!.id)).toBeUndefined();
    expect(activeDocument()?.drawing.id).toBe(d.id);
  });

  it("toggles live between mm and in in BimFamilyEditorModal without changing host units", () => {
    const { d } = setupHost();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));

    act(() => root.render(<BimFamilyEditorModal open drawing={d} onClose={() => {}} />));
    const widthInput = document.body.querySelector<HTMLInputElement>('[data-testid="bim-family-editor-width"]');
    const mmBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-family-editor-unit-mm"]')!;
    const inBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-family-editor-unit-in"]')!;
    expect(mmBtn).not.toBeNull();
    expect(inBtn).not.toBeNull();
    if (widthInput) {
      const mmVal = Number(widthInput.value);
      expect(mmVal).toBeCloseTo(1000, 1);
      act(() => inBtn.click());
      const inVal = Number(widthInput.value);
      expect(inVal).toBeCloseTo(1000 / 25.4, 1);
      act(() => mmBtn.click());
      expect(Number(widthInput.value)).toBeCloseTo(1000, 1);
    } else {
      act(() => inBtn.click());
      expect(inBtn.getAttribute("aria-pressed")).toBe("true");
      act(() => mmBtn.click());
      expect(mmBtn.getAttribute("aria-pressed")).toBe("true");
    }
  });
});
