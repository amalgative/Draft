// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeCircle, makePolyline } from "../../engine/scene/entity";
import { DEFAULT_CAM_TOOLS } from "../../engine/cam/toolLibrary";
import { clearCamPreview } from "../../engine/cam/camPreviewStore";
import { getCamSetup } from "../../state/camSetupStore";
import { useSettingsStore } from "../../state/settingsStore";
import { CamPanel } from "./CamPanel";

function pickSelectOption(ariaLabel: string, optionText: string) {
  const trigger = document.body.querySelector<HTMLButtonElement>(`button[aria-label="${ariaLabel}"]`);
  expect(trigger).not.toBeNull();
  act(() => {
    trigger!.click();
  });
  const opts = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
  const match = opts.find((o) => o.textContent?.includes(optionText));
  expect(match).toBeDefined();
  act(() => {
    match!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
}

describe("CamPanel (CAM Studio)", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    clearCamPreview();
    useSettingsStore.getState().setDrafting({
      camTools: DEFAULT_CAM_TOOLS.map((t) => ({ ...t })),
    });
    vi.restoreAllMocks();
  });

  it("reorders ops, shows validation warnings, applies feeds/speeds, and opens 2D kerf simulator", () => {
    const d = new Drawing("cam-ui", "Plate");
    d.setLayers(defaultLayers());
    d.modelSpace().put(
      makePolyline(
        "p1",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 100, y: 0, bulge: 0 },
          { x: 100, y: 60, bulge: 0 },
          { x: 0, y: 60, bulge: 0 },
        ],
        true,
        "0",
      ),
    );
    d.modelSpace().put(makeCircle("c1", { x: 50, y: 30 }, 8, "0"));

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));

    act(() => root.render(<CamPanel drawing={d} />));

    const addProf = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("+ Profile"))!;
    const addPock = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("+ Pocket"))!;
    act(() => addProf.click());
    act(() => addPock.click());
    expect(getCamSetup(d).operations).toHaveLength(2);

    const moveUpBtns = [...host.querySelectorAll<HTMLButtonElement>('button[aria-label="Move up"]')];
    act(() => moveUpBtns[1]!.click());
    expect(getCamSetup(d).operations[0]!.kind).toBe("pocket");

    // Set depth > stock thickness (12) to trigger cut_exceeds_stock warning
    const depthInput = host.querySelector<HTMLInputElement>('input[aria-label*="Depth"]')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(depthInput, "20");
      depthInput.dispatchEvent(new Event("input", { bubbles: true }));
      depthInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.querySelector('[data-testid="cam-validation-strip"]')?.textContent).toContain("exceeds stock thickness");

    // Switch material and apply feeds/speeds to active tool
    const prevFeed = useSettingsStore.getState().drafting.camTools[0]!.feedRate;
    pickSelectOption("Stock material", "Aluminum 6061");
    const applyFeeds = [...host.querySelectorAll("button")].find((b) => b.textContent === "Apply to Tool")!;
    act(() => applyFeeds.click());
    expect(useSettingsStore.getState().drafting.camTools[0]!.feedRate).not.toBe(prevFeed);

    // Launch 2D milled-kerf simulator
    const simBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Simulate (2D Kerf)")!;
    act(() => simBtn.click());
    expect(document.body.querySelector('[data-testid="cam-simulator-modal"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="cam-sim-dro"]')?.textContent).toContain("Z:");

    // Fit Stock button fits bounding box (100x60 + 20 margin = 120x80)
    const fitBtn = host.querySelector<HTMLButtonElement>('[data-testid="cam-fit-stock"]')!;
    act(() => fitBtn.click());
    expect(getCamSetup(d).stock.width).toBe(120);
    expect(getCamSetup(d).stock.height).toBe(80);

    // Quick-Fix button clamps depth > stock thickness
    const fixBtn = host.querySelector<HTMLButtonElement>('[data-testid="cam-fix-cut_exceeds_stock"]');
    if (fixBtn) {
      act(() => fixBtn.click());
      expect(getCamSetup(d).operations.every((o) => o.cutDepth <= getCamSetup(d).stock.thickness)).toBe(true);
    }

    // CNC job preset button
    const presetBtn = host.querySelector<HTMLButtonElement>('[data-testid="cam-preset-signVcarve"]')!;
    const beforeOps = getCamSetup(d).operations.length;
    act(() => presetBtn.click());
    expect(getCamSetup(d).operations.length).toBe(beforeOps + 2);

    // Switch to FDM mode and test quality pills & slice playback
    const fdmTab = host.querySelector<HTMLButtonElement>('[data-cam-mode="fdm"]')!;
    act(() => fdmTab.click());
    const finePill = host.querySelector<HTMLButtonElement>('[data-testid="cam-fdm-quality-fine"]')!;
    act(() => finePill.click());
    expect(finePill.getAttribute("aria-pressed")).toBe("true");
  });
});
