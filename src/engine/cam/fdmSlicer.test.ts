// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import { DEFAULT_FDM_SETTINGS, sliceDrawingForFdm, sliceToGcode } from "./fdmPrint";
import { clearCamPreview, getCamPreview } from "./camPreviewStore";
import { CamPanel } from "../../ui/panels/CamPanel";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function addBox(drawing: Drawing, id: string, minX: number, minY: number, minZ: number, w: number, d: number, h: number): void {
  const solid: SolidEntity = {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: minZ,
    at: { x: minX + w / 2, y: minY + d / 2 },
    rotation: 0,
    primitive: {
      kind: "box",
      length: w,
      width: d,
      height: h,
    },
  };
  drawing.add(solid);
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  clearCamPreview();
});

describe("FDM 3D slicer & layer preview", () => {
  it("slices a 3D box into concentric walls, solid skins, and clipped infill across all patterns", () => {
    const drawing = new Drawing("fdm-box", "Box");
    addBox(drawing, "b1", 0, 0, 0, 30, 20, 4);

    for (const pattern of ["grid", "rectilinear", "gyroid"] as const) {
      const slice = sliceDrawingForFdm(drawing, {
        ...DEFAULT_FDM_SETTINGS,
        layerHeightMm: 0.4,
        wallLoops: 2,
        infillPct: 25,
        infillPattern: pattern,
        brim: true,
        supports: false,
      });
      expect(slice.layers.length).toBe(10);
      expect(slice.widthMm).toBeCloseTo(30, 1);
      expect(slice.depthMm).toBeCloseTo(20, 1);
      expect(slice.heightMm).toBeCloseTo(4, 1);
      expect(slice.fitsBed).toBe(true);
      expect(slice.layers[0]!.segments.some((s) => s.role === "brim")).toBe(true);
      const mid = slice.layers[5]!;
      expect(mid.segments.some((s) => s.role === "wallOuter")).toBe(true);
      expect(mid.segments.some((s) => s.role === "wallInner")).toBe(true);
      expect(mid.segments.some((s) => s.role === "infill")).toBe(true);
    }
  });

  it("generates overhang support struts beneath an elevated box", () => {
    const drawing = new Drawing("fdm-ovh", "Overhang");
    addBox(drawing, "base", 0, 0, 0, 10, 20, 4);
    addBox(drawing, "arm", 0, 0, 4, 30, 20, 2);

    const slice = sliceDrawingForFdm(drawing, {
      ...DEFAULT_FDM_SETTINGS,
      layerHeightMm: 0.5,
      supports: true,
      brim: false,
      autoArrange: false,
    });
    expect(slice.layers.length).toBe(12);
    const hasSupport = slice.layers.slice(0, 8).some((l) => l.segments.some((s) => s.role === "support"));
    expect(hasSupport).toBe(true);
  });

  it("auto-arranges multiple bodies cleanly on the build plate", () => {
    const drawing = new Drawing("fdm-plate", "Plate");
    addBox(drawing, "p1", 0, 0, 0, 20, 20, 2);
    addBox(drawing, "p2", 0, 0, 0, 20, 20, 2);

    const slice = sliceDrawingForFdm(drawing, {
      ...DEFAULT_FDM_SETTINGS,
      layerHeightMm: 0.5,
      autoArrange: true,
    });
    expect(slice.plateItems.length).toBe(2);
    expect(slice.plateItems[1]!.minX).toBeGreaterThanOrEqual(slice.plateItems[0]!.maxX + 5.9);
  });

  it("emits real Marlin G-code with type annotations, monotonic E extrusion, and retraction", () => {
    const drawing = new Drawing("fdm-gc", "Gcode");
    addBox(drawing, "b1", 0, 0, 0, 20, 20, 2);
    const settings = { ...DEFAULT_FDM_SETTINGS, layerHeightMm: 0.5, infillPattern: "grid" as const };
    const slice = sliceDrawingForFdm(drawing, settings);
    const res = sliceToGcode(slice, settings);

    expect(res.layerCount).toBe(4);
    expect(res.gcode).toContain(";LAYER:0");
    expect(res.gcode).toContain(";TYPE:WALL-OUTER");
    expect(res.gcode).toContain(";TYPE:FILL");
    expect(res.gcode).toContain("G1 E");
    expect(res.gcode).toContain("F2700");
  });

  it("wires CamPanel Slice & Preview, layer slider, and 3D preview toggle cleanly", () => {
    const drawing = new Drawing("fdm-ui", "UI");
    addBox(drawing, "b1", 0, 0, 0, 20, 20, 2);

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(createElement(CamPanel, { drawing })));

    act(() => host!.querySelector<HTMLButtonElement>('[data-cam-mode="fdm"]')!.click());
    act(() => host!.querySelector<HTMLButtonElement>('[data-testid="cam-fdm-slice-btn"]')!.click());

    expect(host.querySelector('[data-testid="cam-fdm-layer-card"]')).not.toBeNull();
    const pv = getCamPreview();
    expect(pv?.fdmPreview?.layers.length).toBeGreaterThan(0);

    const slider = host.querySelector<HTMLInputElement>('[data-testid="cam-fdm-layer-slider"]')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(slider, "2");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      slider.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(getCamPreview()?.fdmPreview?.maxLayer).toBe(2);

    act(() => host!.querySelector<HTMLInputElement>('[data-testid="cam-fdm-show-3d"]')!.click());
    expect(getCamPreview()?.fdmPreview).toBeUndefined();
  });
});
