// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { makeCircle, makePolyline } from "../../engine/scene/entity";
import { CommandSession } from "../../commands/session";
import { addDocument, resetDocuments, serveDocuments, setUnitsOf, type DraftDocument } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { SettingsPanel } from "../../ui/SettingsPanel";
import { CamPanel } from "../../ui/panels/CamPanel";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { DISTANCE_PARAMETER, WIDTH_PARAMETER } from "../element/opening";
import { elementOfEmitted } from "../element/solve";
import { syncEmitted } from "../element/sync";
import { setBimState } from "../state/bimDocumentStore";
import { openFamilyInCanvasTab, resetFamilyEdits } from "../state/familyEditSession";
import { makeView } from "./view";
import { BimSchedulesPanel } from "../ui/BimSchedulesPanel";
import { BimViewsPanel } from "../ui/BimViewsPanel";
import { BimFamilyEditBanner } from "../ui/BimFamilyEditBanner";
import { BimElementInspector } from "../ui/BimElementInspector";

function renderDom(el: React.ReactElement): { host: HTMLDivElement; root: Root } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(el));
  return { host, root };
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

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

function serveFixture() {
  let n = 0;
  serveDocuments((_scaffolding, named): DraftDocument => {
    const d = new Drawing(`w10-ui-${++n}`, named ?? `W10-${n}`);
    d.setLayers(defaultLayers());
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing: d, session };
  });
}

function setupRichBimDrawing() {
  const drawing = new Drawing("w10-bim", "W10 BIM");
  drawing.setLayers(defaultLayers());
  setUnitsOf(drawing, { ...DEFAULT_UNITS, baseUnit: "millimeters" });
  const model = new ElementModel(new IdMinter("w10"));
  const l0 = "w10-L0";
  model.addLevel({ id: l0, name: "L1", elevation: 0, story: true, generatesPlan: true });
  const plan = makeView("w10-V1", "L1 Plan", "plan", l0);
  model.addView(plan);
  model.setActiveView(plan.id);

  model.addGrid({ id: "gA", name: "A", start: { x: 0, y: -500 }, end: { x: 0, y: 4000 }, sequence: "letter", bubbleStart: true, bubbleEnd: true, bottomLevelId: null, topLevelId: null });
  model.addGrid({ id: "g1", name: "1", start: { x: -500, y: 0 }, end: { x: 4000, y: 0 }, sequence: "number", bubbleStart: true, bubbleEnd: true, bottomLevelId: null, topLevelId: null });

  model.addType({ id: "wt1", category: "wall", name: "200 Wall", parameters: [], values: { thickness: 200, height: 3000 } });
  model.addType({ id: "dt1", category: "door", name: "D900", parameters: [], values: { [WIDTH_PARAMETER]: 900, height: 2100 } });
  model.addType({ id: "bt1", category: "beam", name: "W12x26", parameters: [], values: { width: 165, depth: 310 } });
  model.addType({ id: "ct1", category: "column", name: "W10x33", parameters: [], values: { width: 200, depth: 250, height: 3000 } });

  model.addElement({
    id: "w1",
    category: "wall",
    typeId: "wt1",
    host: { kind: "level", id: l0 },
    level: l0,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
    parameters: { height: 3000 },
  });
  model.addElement({
    id: "d1",
    category: "door",
    typeId: "dt1",
    host: { kind: "element", id: "w1" },
    level: l0,
    parameters: { [DISTANCE_PARAMETER]: 2000, [WIDTH_PARAMETER]: 900, mark: "D1" },
  });
  model.addElement({
    id: "b1",
    category: "beam",
    typeId: "bt1",
    host: { kind: "level", id: l0 },
    level: l0,
    location: { kind: "line", start: { x: 0, y: 2000 }, end: { x: 4000, y: 2000 } },
    parameters: {},
  });
  model.addElement({
    id: "c1",
    category: "column",
    typeId: "ct1",
    host: { kind: "level", id: l0 },
    level: l0,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 0, y: 0 } },
    parameters: {},
  });

  setBimState(drawing, model);
  syncEmitted(drawing, model, "Init");
  return { drawing, model, l0, plan };
}

describe("Wave 10 UI wiring", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    resetFamilyEdits();
    resetDocuments();
    useSettingsStore.getState().setDrafting({ pluginFolder: "" });
    vi.restoreAllMocks();
  });

  it("BimSchedulesPanel renders Quantity Takeoff preset, live rate edits, and CSV export", () => {
    const { drawing } = setupRichBimDrawing();
    const { host, root } = renderDom(<BimSchedulesPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    pickSelectOption("Doors", "Quantity Takeoff & Cost");
    const summary = host.querySelector('[data-testid="bim-takeoff-summary"]');
    expect(summary).not.toBeNull();
    const beforeTotal = host.querySelector('[data-testid="bim-takeoff-grand-total"]')?.textContent ?? "";

    const doorRate = host.querySelector<HTMLInputElement>('[data-testid="bim-takeoff-rate-door"]')!;
    setInputValue(doorRate, "2000");
    const afterTotal = host.querySelector('[data-testid="bim-takeoff-grand-total"]')?.textContent ?? "";
    expect(afterTotal).not.toBe(beforeTotal);

    const csvBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-schedule-takeoff-csv"]')!;
    act(() => csvBtn.click());
    expect(host.textContent).toContain("Exported quantity takeoff CSV.");
  });

  it("BimViewsPanel generates and activates a structural framing plan", () => {
    const { drawing, model } = setupRichBimDrawing();
    const { host, root } = renderDom(<BimViewsPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    const btn = host.querySelector<HTMLButtonElement>('[data-testid="bim-views-framing-plan"]')!;
    act(() => btn.click());
    const active = model.activeView();
    expect(active?.name).toBe("L1-Framing");
    expect(model.annotations().some((a) => a.viewId === active?.id)).toBe(true);
  });

  it("BimFamilyEditBanner evaluates parametric formulas and reports invalid syntax", () => {
    serveFixture();
    const hostDrawing = new Drawing("w10-fam-host", "Host");
    hostDrawing.setLayers(defaultLayers());
    setBimState(hostDrawing, new ElementModel(new IdMinter("fh")));
    const hostSession = new CommandSession(hostDrawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    addDocument({ drawing: hostDrawing, session: hostSession });
    const famTab = openFamilyInCanvasTab(hostDrawing)!;
    expect(famTab).not.toBeNull();

    const { host, root } = renderDom(<BimFamilyEditBanner drawing={famTab} />);
    cleanups.push(() => act(() => root.unmount()));

    const toggle = host.querySelector<HTMLButtonElement>('[data-testid="bim-family-formulas-toggle"]')!;
    act(() => toggle.click());
    expect(host.querySelector('[data-testid="bim-family-formulas-row"]')).not.toBeNull();

    const wInput = host.querySelector<HTMLInputElement>('[data-testid="bim-family-stretch-w"]')!;
    setInputValue(wInput, "1200");
    const dFormula = host.querySelector<HTMLInputElement>('[data-testid="bim-family-formula-d"]')!;
    setInputValue(dFormula, "width * 0.5");

    const applyBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-family-apply-formulas"]')!;
    act(() => applyBtn.click());
    expect(host.querySelector<HTMLInputElement>('[data-testid="bim-family-stretch-d"]')?.value).toBe("600");
    expect(host.querySelector('[data-testid="bim-family-formula-error"]')).toBeNull();

    setInputValue(dFormula, "unknownVar + 1");
    act(() => applyBtn.click());
    expect(host.querySelector('[data-testid="bim-family-formula-error"]')?.textContent).toContain("Formula error:");
  });

  it("BimElementInspector performs lateral shift in section view on hosted doors", () => {
    const { drawing, model } = setupRichBimDrawing();
    const elev = {
      ...makeView("w10-EL", "South Elevation", "elevation"),
      elevationDirection: "south" as const,
    };
    model.addView(elev);
    model.setActiveView(elev.id);
    syncEmitted(drawing, model, "SwitchEl");

    const doorEnt = [...drawing.modelSpace().all()].find((e) => elementOfEmitted(e) === "d1")!;
    expect(doorEnt).toBeDefined();
    drawing.setSelection([doorEnt.id]);

    const { host, root } = renderDom(<BimElementInspector drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    expect(host.querySelector('[data-testid="bim-section-lateral-bar"]')).not.toBeNull();
    const plusBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-section-lateral-plus"]')!;
    act(() => plusBtn.click());
    expect(model.element("d1")?.parameters[DISTANCE_PARAMETER]).toBe(2050);
    expect(host.querySelector('[data-testid="bim-section-lateral-notice"]')?.textContent).toContain("2050");
  });

  it("CamPanel FDM tab packs multiple parts onto the build plate", () => {
    const d = new Drawing("w10-cam", "Multi");
    d.setLayers(defaultLayers());
    d.modelSpace().put(
      makePolyline(
        "p1",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 40, y: 0, bulge: 0 },
          { x: 40, y: 30, bulge: 0 },
          { x: 0, y: 30, bulge: 0 },
        ],
        true,
        "0",
      ),
    );
    d.modelSpace().put(makeCircle("c1", { x: 80, y: 20 }, 15, "0"));

    const { host, root } = renderDom(<CamPanel drawing={d} />);
    cleanups.push(() => act(() => root.unmount()));

    const fdmTab = host.querySelector<HTMLButtonElement>('[data-cam-mode="fdm"]')!;
    act(() => fdmTab.click());

    const packBtn = host.querySelector<HTMLButtonElement>('[data-testid="cam-fdm-pack-plate"]')!;
    act(() => packBtn.click());
    const summary = host.querySelector('[data-testid="cam-fdm-pack-summary"]')?.textContent ?? "";
    expect(summary).toContain("Packed: 2");
  });

  it("SettingsPanel runs plugin diagnostics scan without throwing", async () => {
    const d = new Drawing("w10-settings", "Settings");
    d.setLayers(defaultLayers());
    const stubSession = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const { host, root } = renderDom(
      <SettingsPanel open openGroup={{ group: "AI & Plugins", at: Date.now() }} onClose={() => {}} session={stubSession} />,
    );
    cleanups.push(() => act(() => root.unmount()));

    const pluginsTab = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === "Plugins",
    );
    expect(pluginsTab).toBeDefined();
    act(() => pluginsTab!.click());
    const scanBtn = host.querySelector<HTMLButtonElement>('[data-testid="settings-plugins-scan"]');
    expect(scanBtn).not.toBeNull();
    await act(async () => {
      scanBtn!.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.querySelector('[data-testid="settings-plugins-diagnostics"]')?.textContent).toContain("Plugin scan: no-folder");
  });
});
