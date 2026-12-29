// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeCircle, makePolyline } from "../../engine/scene/entity";
import { CommandSession } from "../../commands/session";
import { bus } from "../../ipc/bus";
import { addDocument, resetDocuments, serveDocuments, setUnitsOf, type DraftDocument } from "../../state/documents";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { approvePlugin, pluginApprovals, revokeAllPlugins } from "../../plugins/pluginConsent";
import { getLightingState, resetLightingStateForTests } from "../../engine/render3d/lightingRig";
import { SettingsPanel } from "../../ui/SettingsPanel";
import { CamPanel } from "../../ui/panels/CamPanel";
import { RenderPanel } from "../../ui/panels/RenderPanel";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import {
  createDefaultCustomFamily,
  parseAmfam,
  serializeAmfam,
} from "../element/customFamily";
import { SPEC_ITEM_PARAMETER } from "../element/specLink";
import { createStarterSpecDocument } from "../io/csiStarter";
import { buildSubmittalPackageZip } from "../io/submittalPackage";
import { syncEmitted } from "../element/sync";
import { setBimState } from "../state/bimDocumentStore";
import { commitFamilyEdit, openFamilyInCanvasTab, resetFamilyEdits } from "../state/familyEditSession";
import { openSheetInWorkspaceTab, resetSheetTabs } from "../state/sheetTabSession";
import { makeSheet, TITLEBLOCK_FIELDS } from "./sheet";
import { makeView } from "./view";
import { BimFamilyEditBanner } from "../ui/BimFamilyEditBanner";
import { BimSchedulesPanel } from "../ui/BimSchedulesPanel";
import { BimViewsPanel } from "../ui/BimViewsPanel";
import { BimSpecPanel } from "../ui/BimSpecPanel";
import { BimSheetTabBanner } from "../ui/BimSheetTabBanner";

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
    const d = new Drawing(`w11-d-${++n}`, named ?? `W11-${n}`);
    d.setLayers(defaultLayers());
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing: d, session };
  });
}

function setupBim() {
  const drawing = new Drawing("w11-bim", "W11 Project");
  drawing.setLayers(defaultLayers());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const model = new ElementModel(new IdMinter("w11"));
  model.project.name = "Canal Test";
  model.project.number = "2026-11";
  const l0 = "w11-L0";
  model.addLevel({ id: l0, name: "L1", elevation: 0, story: true, generatesPlan: true });
  const plan = makeView("w11-V1", "L1 Plan", "plan", l0);
  model.addView(plan);
  model.setActiveView(plan.id);

  const spec = createStarterSpecDocument("Canal Test", "2026-11");
  model.setSpec(spec);
  const firstSpec = spec.items[0]!;

  model.addType({
    id: "wt1",
    category: "wall",
    name: "200 Wall",
    parameters: [],
    values: { thickness: 200, height: 3000, [SPEC_ITEM_PARAMETER]: firstSpec.id },
  });
  model.addElement({
    id: "w1",
    category: "wall",
    typeId: "wt1",
    host: { kind: "level", id: l0 },
    level: l0,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
    parameters: { height: 3000 },
  });

  setBimState(drawing, model);
  syncEmitted(drawing, model, "Init");
  return { drawing, session, model, l0, plan, firstSpec };
}

describe("Wave 11 polish (2A-2D)", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    resetFamilyEdits();
    resetSheetTabs();
    resetDocuments();
    resetLightingStateForTests();
    revokeAllPlugins();
    vi.restoreAllMocks();
  });

  it("persists parametric family formulas inside .amfam and across edit tab reopen", () => {
    const base = {
      ...createDefaultCustomFamily("f-form", "Table", "furniture", 1200, 600, 750),
      formulas: { depth: "width * 0.5", height: "width * 0.65" },
    };
    const parsed = parseAmfam(serializeAmfam([base]));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.families[0]?.formulas).toEqual({ depth: "width * 0.5", height: "width * 0.65" });
    }

    serveFixture();
    const { drawing, model } = setupBim();
    addDocument({
      drawing,
      session: new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }),
    });
    const famTab = openFamilyInCanvasTab(drawing)!;
    const { host, root } = renderDom(<BimFamilyEditBanner drawing={famTab} />);
    cleanups.push(() => act(() => root.unmount()));

    act(() => host.querySelector<HTMLButtonElement>('[data-testid="bim-family-formulas-toggle"]')!.click());
    setInputValue(host.querySelector<HTMLInputElement>('[data-testid="bim-family-formula-d"]')!, "width * 0.4");
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="bim-family-apply-formulas"]')!.click());

    const committed = commitFamilyEdit(famTab.id);
    expect(committed.ok).toBe(true);
    expect(committed.def?.formulas?.depth).toBe("width * 0.4");
    expect(model.customFamilies().find((f) => f.id === committed.def?.id)?.formulas?.depth).toBe("width * 0.4");
  });

  it("scales Quantity Takeoff totals with Economy and Commercial rate tiers", () => {
    const { drawing } = setupBim();
    const { host, root } = renderDom(<BimSchedulesPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    pickSelectOption("Doors", "Quantity Takeoff & Cost");
    const stdText = host.querySelector('[data-testid="bim-takeoff-grand-total"]')?.textContent ?? "";
    pickSelectOption("Rate tier", "Economy");
    const ecoText = host.querySelector('[data-testid="bim-takeoff-grand-total"]')?.textContent ?? "";
    pickSelectOption("Rate tier", "Commercial");
    const comText = host.querySelector('[data-testid="bim-takeoff-grand-total"]')?.textContent ?? "";
    expect(ecoText).not.toBe(stdText);
    expect(comText).not.toBe(stdText);
    expect(comText).not.toBe(ecoText);
  });

  it("supports section nudge/flip, elevation facing pills, and Submittal Package ZIP", () => {
    const { drawing, model } = setupBim();
    setUnitsOf(drawing, { ...DEFAULT_UNITS, baseUnit: "millimeters" });
    const sec = makeView("w11-S1", "Sec 1", "section");
    model.addView(sec);
    model.setActiveView(sec.id);

    const { host, root } = renderDom(<BimViewsPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    expect(host.querySelector('[data-testid="bim-views-section-controls"]')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="bim-views-section-nudge-plus"]')!.click());
    expect(sec.sectionCut?.start.y).toBe(250);
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="bim-views-section-flip"]')!.click());
    expect(sec.sectionCut?.flip).toBe(true);

    const elev = { ...makeView("w11-E1", "Elev 1", "elevation"), elevationDirection: "south" as const };
    model.addView(elev);
    act(() => {
      model.setActiveView(elev.id);
      syncEmitted(drawing, model, "Switch");
    });
    expect(host.querySelector('[data-testid="bim-views-elev-controls"]')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="bim-views-elev-dir-east"]')!.click());
    expect(elev.elevationDirection).toBe("east");

    const pkg = buildSubmittalPackageZip(model);
    expect(pkg.fileCount).toBe(6);
    expect(pkg.zip.byteLength).toBeGreaterThan(200);
    expect(new TextDecoder().decode(pkg.zip)).toContain("manifest.json");
    expect(new TextDecoder().decode(pkg.zip)).toContain("spec-book.amspec.json");
  });

  it("isolates spec-linked elements in BimSpecPanel and adjusts viewport scale on Live Sheet Tab", () => {
    serveFixture();
    const { drawing, session, model, plan } = setupBim();
    addDocument({ drawing, session });

    const { host: specHost, root: specRoot } = renderDom(<BimSpecPanel drawing={drawing} session={session} />);
    cleanups.push(() => act(() => specRoot.unmount()));
    const isoBtn = specHost.querySelector<HTMLButtonElement>('[data-testid="bim-spec-isolate-elements"]')!;
    act(() => isoBtn.click());
    expect(model.activeView()?.filterIds).toContain("filter:isolate");

    const tb = { id: model.mint(), name: "A1", size: "A1" as const, fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const sheet = makeSheet(model.mint(), "A101", "Plan");
    sheet.titleblockId = tb.id;
    sheet.viewports.push({ id: model.mint(), viewId: plan.id, at: { x: 420, y: 300 }, widthMm: 500, heightMm: 350, showTitle: true });
    model.addSheet(sheet);

    const sheetTab = openSheetInWorkspaceTab(drawing, sheet.id)!;
    const { host: shHost, root: shRoot } = renderDom(<BimSheetTabBanner drawing={sheetTab} />);
    cleanups.push(() => act(() => shRoot.unmount()));
    expect(shHost.querySelector('[data-testid="bim-sheet-tab-vp-scale"]')).not.toBeNull();
    pickSelectOption("Viewport scale", "1:50");
    expect(model.view(plan.id)?.scale).toBe(50);
  });

  it("supports FDM per-part overrides, Render quick looks/cameras, and Settings plugin revoke", () => {
    const d = new Drawing("w11-cam", "Parts");
    d.setLayers(defaultLayers());
    d.modelSpace().put(
      makePolyline("p1", [{ x: 0, y: 0, bulge: 0 }, { x: 30, y: 0, bulge: 0 }, { x: 30, y: 20, bulge: 0 }, { x: 0, y: 20, bulge: 0 }], true, "0"),
    );
    d.modelSpace().put(makeCircle("c1", { x: 60, y: 15 }, 10, "0"));

    const { host: camHost, root: camRoot } = renderDom(<CamPanel drawing={d} />);
    cleanups.push(() => act(() => camRoot.unmount()));
    act(() => camHost.querySelector<HTMLButtonElement>('[data-cam-mode="fdm"]')!.click());
    act(() => camHost.querySelector<HTMLButtonElement>('[data-testid="cam-fdm-pack-plate"]')!.click());
    expect(camHost.querySelector('[data-testid="cam-fdm-part-overrides"]')).not.toBeNull();
    setInputValue(camHost.querySelector<HTMLInputElement>('[data-testid="cam-fdm-part-infill-p1"]')!, "35");
    expect(camHost.querySelector<HTMLInputElement>('[data-testid="cam-fdm-part-infill-p1"]')?.value).toBe("35");

    const spy = vi.spyOn(bus, "emit");
    const { host: renHost, root: renRoot } = renderDom(<RenderPanel drawing={d} />);
    cleanups.push(() => act(() => renRoot.unmount()));
    act(() => renHost.querySelector<HTMLButtonElement>('[data-testid="render-look-clay-ao"]')!.click());
    expect(getLightingState().aoEnabled).toBe(true);
    act(() => renHost.querySelector<HTMLButtonElement>('[data-testid="render-cam-iso"]')!.click());
    expect(spy).toHaveBeenCalledWith("view:restore", expect.objectContaining({ name: "iso" }));

    approvePlugin("demo-plugin", "abc123");
    expect(pluginApprovals()).toHaveLength(1);
    const stubSession = new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    const { host: setHost, root: setRoot } = renderDom(
      <SettingsPanel open openGroup={{ group: "AI & Plugins", at: Date.now() }} onClose={() => {}} session={stubSession} />,
    );
    cleanups.push(() => act(() => setRoot.unmount()));
    const pluginsTab = [...setHost.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Plugins")!;
    act(() => pluginsTab.click());
    expect(setHost.querySelector('[data-testid="settings-plugins-approved-list"]')).not.toBeNull();
    act(() => setHost.querySelector<HTMLButtonElement>('[data-testid="settings-plugins-revoke-demo-plugin"]')!.click());
    expect(pluginApprovals()).toHaveLength(0);
  });
});
