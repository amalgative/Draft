// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeText } from "../../engine/scene/entity";
import { REDLINE_MARKUPS_LAYER } from "../../io/xfdfImport";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { BIM_MATERIAL_IDS } from "./materials";
import { fromDocument, toDocument } from "../io/ambd";
import { annotateView } from "../views/annotate";
import { makeView } from "../views/view";
import { buildOpeningElevationSpec } from "../views/openingElevationSvg";
import { setBimState } from "../state/bimDocumentStore";
import { syncEmitted } from "./sync";
import { BimSchedulesPanel } from "../ui/BimSchedulesPanel";
import { BimElementInspector } from "../ui/BimElementInspector";
import { BimViewsPanel } from "../ui/BimViewsPanel";
import { RedlineReviewSection } from "../../ui/panels/RedlineReviewSection";
import {
  promoteAllOpenRedlineMarkups,
  promoteRedlineMarkupToBimIssue,
} from "./redlineToIssue";
import { collectRedlineMarkups } from "../../io/redlineOverlay";

function setupBimDrawing() {
  const d = new Drawing("w5-bim", "Wave5");
  d.setLayers(defaultLayers());
  const m = new ElementModel(new IdMinter("w5"));
  m.addLevel({ id: "L1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  m.addType({
    id: "wt",
    category: "wall",
    name: "EXT-200",
    parameters: [],
    values: {
      layers: JSON.stringify([{ material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" }]),
    },
  });
  m.addType({
    id: "dt",
    category: "door",
    name: "D900 Oak",
    parameters: [],
    values: { width: 900, height: 2100, fireRating: "1 hr" },
  });
  m.addType({
    id: "wint",
    category: "window",
    name: "W1500 Glass",
    parameters: [],
    values: { width: 1500, height: 1400, sillHeight: 900 },
  });
  m.addElement({
    id: "w1",
    category: "wall",
    typeId: "wt",
    host: { kind: "level", id: "L1" },
    level: "L1",
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
    parameters: { height: 3000 },
  });
  m.addElement({
    id: "d1",
    category: "door",
    typeId: "dt",
    host: { kind: "element", id: "w1" },
    level: "L1",
    parameters: { distance: 1500, mark: "D-101" },
  });
  m.addElement({
    id: "win1",
    category: "window",
    typeId: "wint",
    host: { kind: "element", id: "w1" },
    level: "L1",
    parameters: { distance: 4000, mark: "W-201" },
  });
  const plan = makeView("v1", "L1 Plan", "plan", "L1");
  plan.scale = 100;
  m.addView(plan);
  m.setActiveView(plan.id);
  setBimState(d, m);
  syncEmitted(d, m, "Init");
  return { d, m, plan };
}

describe("BIM Wave 5 polish & Redline-to-BIM", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
  });

  it("round-trips all 5 view-owned 2D detail overlays through .ambd and emits scaled geometry", () => {
    const { m, plan } = setupBimDrawing();
    const kinds = [
      { id: "ov1", detailKind: "detailLine" as const, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] },
      { id: "ov2", detailKind: "filledRegion" as const, points: [{ x: 0, y: 0 }, { x: 1000, y: 800 }], pattern: "hatch" as const },
      { id: "ov3", detailKind: "insulation" as const, points: [{ x: 0, y: 200 }, { x: 2000, y: 200 }], widthMm: 100 },
      { id: "ov4", detailKind: "breakLine" as const, points: [{ x: 0, y: 500 }, { x: 1500, y: 500 }] },
      { id: "ov5", detailKind: "calloutNote" as const, points: [{ x: 100, y: 100 }, { x: 900, y: 700 }], label: "FLASHING" },
    ];
    for (const k of kinds) {
      m.addAnnotation({ kind: "detail", viewId: plan.id, ...k });
    }

    const res = annotateView(m, plan);
    expect(res.entities.length).toBeGreaterThanOrEqual(8);
    expect(res.entities.some((e) => e.id === "ov1:dline")).toBe(true);
    expect(res.entities.some((e) => e.id === "ov2:freg:border")).toBe(true);
    expect(res.entities.some((e) => e.id === "ov3:insul")).toBe(true);
    expect(res.entities.some((e) => e.id === "ov4:break")).toBe(true);
    expect(res.entities.some((e) => e.id === "ov5:cn:txt")).toBe(true);

    const dto = toDocument(m, "Wave5");
    const reloaded = fromDocument(JSON.parse(JSON.stringify(dto)));
    const overlays = reloaded.model.annotations(plan.id).filter((a) => a.kind === "detail");
    expect(overlays).toHaveLength(5);
  });

  it("builds door/window elevation specs and toggles graphical elevations in BimSchedulesPanel", () => {
    const { d, m } = setupBimDrawing();
    const doorSpec = buildOpeningElevationSpec(m, m.element("d1")!);
    expect(doorSpec?.mark).toBe("D-101");
    expect(doorSpec?.widthMm).toBe(900);
    expect(doorSpec?.circles.length).toBeGreaterThan(0);

    const winSpec = buildOpeningElevationSpec(m, m.element("win1")!);
    expect(winSpec?.mark).toBe("W-201");
    expect(winSpec?.sillMm).toBe(900);

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));

    act(() => root.render(<BimSchedulesPanel drawing={d} />));
    const toggle = host.querySelector<HTMLButtonElement>('[data-testid="bim-schedule-elevations-toggle"]')!;
    expect(toggle).not.toBeNull();
    act(() => toggle.click());
    expect(host.querySelector('[data-testid="bim-schedule-elevations-grid"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="bim-elev-card-d1"]')).not.toBeNull();
  });

  it("supports Quick Model Search, Category Isolate/Show All, and Detail Overlay buttons", () => {
    const { d, m, plan } = setupBimDrawing();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));

    act(() => root.render(<BimElementInspector drawing={d} />));
    const search = host.querySelector<HTMLInputElement>('[data-testid="bim-quick-search"]')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(search, "D-101");
      search.dispatchEvent(new Event("input", { bubbles: true }));
      search.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.querySelector('[data-testid="bim-quick-search-results"]')?.textContent).toContain("D-101");

    // Select door entity and isolate its category
    const doorEnt = [...d.all()].find((e) => e.generatedBy === "element:d1");
    expect(doorEnt).toBeDefined();
    act(() => d.setSelection([doorEnt!.id]));
    const isoBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-isolate-category"]')!;
    act(() => isoBtn.click());
    expect(plan.filterIds).toContain("filter:isolate");
    const showAllBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-show-all-categories"]')!;
    act(() => showAllBtn.click());
    expect(plan.filterIds).not.toContain("filter:isolate");

    // Mount BimViewsPanel and insert an insulation overlay
    act(() => root.render(<BimViewsPanel drawing={d} />));
    const addInsul = host.querySelector<HTMLButtonElement>('[data-testid="bim-detail-add-insulation"]');
    if (addInsul) {
      act(() => addInsul.click());
      expect(m.annotations(plan.id).some((a) => a.kind === "detail" && a.detailKind === "insulation")).toBe(true);
    }
  });

  it("promotes Redline markups into deduplicated BIM Issues", () => {
    const { d } = setupBimDrawing();
    d.addLayer({ id: "rl", name: REDLINE_MARKUPS_LAYER, color: "#ef4444", on: true, frozen: false, locked: false, plot: true, linetype: "Continuous", lineweight: 0.25 });
    d.modelSpace().put(makeText("mk1", { x: 1000, y: 2000 }, "Check door swing", 200, "rl"));
    d.modelSpace().put(makeText("mk2", { x: 3000, y: 2000 }, "Move mullion", 200, "rl"));

    const markups = collectRedlineMarkups(d);
    expect(markups).toHaveLength(2);
    expect(promoteRedlineMarkupToBimIssue(d, markups[0]!)).toBe(true);
    // Duplicate ignored
    expect(promoteRedlineMarkupToBimIssue(d, markups[0]!)).toBe(false);
    // Promote remaining
    expect(promoteAllOpenRedlineMarkups(d, markups)).toBe(1);

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));
    act(() => root.render(<RedlineReviewSection drawing={d} />));
    expect(host.querySelector('[data-testid="redline-send-all-bim"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="redline-to-bim-mk1"]')).not.toBeNull();
  });
});
