// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { setBimState } from "../state/bimDocumentStore";
import { fromDocument, toDocument } from "../io/ambd";
import { exportModelToIfc4 } from "../io/ifcExport";
import { BimFamiliesPanel } from "../ui/BimFamiliesPanel";
import { BimViewsPanel } from "../ui/BimViewsPanel";
import { annotateView } from "../views/annotate";
import { resolveSpotText, type SpotAnnotation } from "../views/annotation";
import { filterAdmits, resolveView } from "../views/query";
import { revisionSchedule, revisionsOnSheet, sheetsCitingRevision } from "../views/revision";
import { makeSheet } from "../views/sheet";
import {
  applyCustomViewTemplate,
  applyTemplateToViews,
  captureViewTemplate,
  makeView,
} from "../views/view";
import {
  createDefaultCustomFamily,
  parseAmfam,
  serializeAmfam,
  type CustomFamilyDef,
} from "./customFamily";
import { allFamiliesForModel, placeFamilyComponent } from "./family";
import { IdMinter } from "./ids";
import { ElementModel } from "./model";
import { SLAB_SLOPE_PARAMETER, writeSlabSlope } from "./slabSlope";
import { regenerate } from "./solve";
import { syncEmitted } from "./sync";

const P = (x: number, y: number) => ({ x, y });

function mount(node: React.ReactElement): { el: HTMLElement; unmount: () => void } {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(node));
  return {
    el,
    unmount: () => {
      act(() => root.unmount());
      el.remove();
    },
  };
}

function click(el: Element | null): void {
  expect(el).not.toBeNull();
  act(() => {
    (el as HTMLElement).click();
  });
}

describe("BIM 3.0 Phase C — Custom Families, Rule Filters, View Templates, Spots & Revisions", () => {
  it("serializes, parses, places, emits, persists (.ambd), and exports (.ifc) custom .amfam families", () => {
    const base = createDefaultCustomFamily(
      "lab-hood",
      "Fume Hood 1800",
      "equipment",
      1800,
      900,
      2200,
      "IfcAirTerminal",
    );
    const custom: CustomFamilyDef = {
      ...base,
      solids3D: [
        ...base.solids3D,
        { kind: "cylinder", cx: 0, cy: 0, z: 2200, radius: 150, height: 300 },
      ],
      connectors: [
        { id: "exh1", kind: "duct", x: 0, y: 0, z: 2500, diameterMm: 300 },
      ],
    };

    const json = serializeAmfam([custom]);
    const parsed = parseAmfam(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.families[0]?.id).toBe("lab-hood");
    expect(parsed.families[0]?.connectors).toHaveLength(1);
    expect(parseAmfam("{not json").ok).toBe(false);

    const model = new ElementModel(new IdMinter("cf"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    model.addCustomFamily(custom);

    expect(allFamiliesForModel(model, "equipment").some((f) => f.id === "lab-hood")).toBe(true);
    const placed = placeFamilyComponent(model, "lab-hood", P(2000, 1500), { levelId: l1 });
    expect("element" in placed).toBe(true);

    const regen = regenerate(model);
    const elId = "element" in placed ? placed.element.id : "";
    expect(regen.entities.filter((e) => e.type === "solid" && e.id.startsWith(`${elId}:s`)).length).toBe(2);
    expect(regen.entities.some((e) => e.id === `${elId}:conn:exh1`)).toBe(true);

    const restored = fromDocument(toDocument(model, "CustomFam"));
    expect(restored.model.customFamily("lab-hood")?.name).toBe("Fume Hood 1800");

    const ifc = exportModelToIfc4(model);
    expect(ifc.step).toContain("Pset_AmalgativeFamily");
    expect(ifc.step).toContain("IfcAirTerminal");
    expect(ifc.step).toContain("'ConnectorCount'");

    const drawing = new Drawing("d-cf", "FamUI");
    setBimState(drawing, model);
    syncEmitted(drawing, model, "Init");
    const m = mount(<BimFamiliesPanel drawing={drawing} />);
    expect(m.el.querySelector('[data-testid="bim-amfam-bar"]')).not.toBeNull();
    expect(m.el.querySelector('[data-testid="bim-family-card-lab-hood"]')).not.toBeNull();
    m.unmount();
  });

  it("evaluates rule-based view filters and captures/applies reusable custom View Templates", () => {
    const model = new ElementModel(new IdMinter("rf"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const l2 = model.mint();
    model.addLevel({ id: l2, name: "L2", elevation: 3000, story: true, generatesPlan: true });
    const p1 = makeView(model.mint(), "L1 Plan", "plan", l1);
    const p2 = makeView(model.mint(), "L2 Plan", "plan", l2);
    model.addView(p1);
    model.addView(p2);
    model.setActiveView(p1.id);

    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "FireWall", parameters: [], values: {} });
    const wFire = model.mint();
    const wStd = model.mint();
    model.addElement({
      id: wFire,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(0, 0), end: P(4000, 0) },
      parameters: { height: 3000, fireRating: "2 hr" },
    });
    model.addElement({
      id: wStd,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(0, 3000), end: P(4000, 3000) },
      parameters: { height: 3000, fireRating: "0 hr" },
    });

    const fireFilter = {
      id: "flt-fire",
      name: "Fire >= 2 hr",
      categories: ["wall" as const],
      typeIds: [],
      rules: [
        { parameter: "fireRating", operator: "gte" as const, value: 2 },
        { parameter: "typeName", operator: "contains" as const, value: "fire" },
      ],
      matchMode: "all" as const,
      hide: false,
    };
    model.addFilter(fireFilter);
    expect(filterAdmits(fireFilter, model.element(wFire)!, model)).toBe(true);
    expect(filterAdmits(fireFilter, model.element(wStd)!, model)).toBe(false);

    p1.overrides = [{ target: { kind: "filter", filterId: "flt-fire" }, lineColor: "#ef4444" }];
    const resolved = resolveView(model, p1, model.filters(), null);
    expect(resolved.graphics.get(wFire)?.lineColor).toBe("#ef4444");
    expect(resolved.graphics.get(wStd)).toBeUndefined();

    // Capture & apply View Template across plans + .ambd round-trip.
    p1.scale = 50;
    p1.detailLevel = "fine";
    p1.pocheStyle = "solid";
    const tpl = captureViewTemplate("tpl-fire", "Fire Strategy", p1, "none");
    model.addViewTemplate(tpl);
    expect(applyTemplateToViews(model.views(), tpl)).toBe(2);
    expect(p2.scale).toBe(50);
    expect(p2.pocheStyle).toBe("solid");
    applyCustomViewTemplate(p2, tpl);
    expect(p2.overrides).toHaveLength(1);

    const restored = fromDocument(toDocument(model, "Templates"));
    expect(restored.model.viewTemplate("tpl-fire")?.name).toBe("Fire Strategy");
    expect(restored.model.filters()[0]?.rules).toHaveLength(2);
  });

  it("resolves live spot annotations, links revision clouds to sheets, and renders Views UI", () => {
    const model = new ElementModel(new IdMinter("sp"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 3000, story: true, generatesPlan: true });
    const plan = makeView(model.mint(), "L1 Plan", "plan", l1);
    model.addView(plan);
    model.setActiveView(plan.id);

    const ft = model.mint();
    model.addType({ id: ft, category: "floor", name: "Slab", parameters: [], values: {} });
    const fl = model.mint();
    model.addElement({
      id: fl,
      category: "floor",
      typeId: ft,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "boundary", points: [P(0, 0), P(5000, 0), P(5000, 4000), P(0, 4000)] },
      parameters: {
        [SLAB_SLOPE_PARAMETER]: writeSlabSlope({
          kind: "arrow",
          tail: P(0, 2000),
          head: P(5000, 2000),
          tailOffset: 0,
          headOffset: 100,
        }),
      },
    });

    const spotElev: SpotAnnotation = {
      kind: "spot",
      id: model.mint(),
      viewId: plan.id,
      spotKind: "elevation",
      at: P(2500, 2000),
      elementId: fl,
    };
    const spotCoord: SpotAnnotation = {
      kind: "spot",
      id: model.mint(),
      viewId: plan.id,
      spotKind: "coordinate",
      at: P(1200, 3400),
    };
    const spotSlope: SpotAnnotation = {
      kind: "spot",
      id: model.mint(),
      viewId: plan.id,
      spotKind: "slope",
      at: P(2500, 2000),
      elementId: fl,
    };
    model.addAnnotation(spotElev);
    model.addAnnotation(spotCoord);
    model.addAnnotation(spotSlope);

    expect(resolveSpotText(model, spotElev, plan)).toBe("EL +3050 mm");
    expect(resolveSpotText(model, spotCoord, plan)).toBe("E 1200 / N 3400 mm");
    expect(resolveSpotText(model, spotSlope, plan)).toBe("2.0%");

    const annotated = annotateView(model, plan);
    expect(annotated.entities.some((e) => e.id === `${spotElev.id}:spot:ring`)).toBe(true);
    expect(annotated.entities.some((e) => e.id === `${spotSlope.id}:spot:txt`)).toBe(true);

    // Revision cloud -> sheet linking
    const sh = makeSheet(model.mint(), "A101", "First Floor Plan");
    sh.viewports.push({ id: model.mint(), viewId: plan.id, at: P(100, 100), showTitle: true });
    model.addSheet(sh);
    const revId = model.mint();
    model.addRevision({
      id: revId,
      number: "R1",
      date: "2026-12-19",
      description: "Entry redesign",
      issuedBy: "LR",
      issued: false,
    });
    model.addCloud({
      id: model.mint(),
      viewId: plan.id,
      revisionId: revId,
      from: P(0, 0),
      to: P(2000, 1500),
    });

    expect(sheetsCitingRevision(revId, model.sheets(), model.clouds()).map((s) => s.number)).toEqual(["A101"]);
    const onSheet = revisionsOnSheet(sh, model.clouds(), model.revisions());
    expect(revisionSchedule(onSheet)).toContain("R1");

    // .ambd round-trip preserves spot annotations
    const restored = fromDocument(toDocument(model, "Spots"));
    expect(restored.model.annotations(plan.id).filter((a) => a.kind === "spot")).toHaveLength(3);

    // Views panel Phase C controls
    const drawing = new Drawing("d-pc", "ViewsPC");
    setBimState(drawing, model);
    syncEmitted(drawing, model, "Init");
    const m = mount(<BimViewsPanel drawing={drawing} />);
    expect(m.el.querySelector('[data-testid="bim-view-template-save"]')).not.toBeNull();
    expect(m.el.querySelector('[data-testid="bim-rule-filters-section"]')).not.toBeNull();
    click(m.el.querySelector('[data-testid="bim-spot-add-elevation"]'));
    expect(model.annotations(plan.id).filter((a) => a.kind === "spot")).toHaveLength(4);
    click(m.el.querySelector('[data-testid="bim-revision-add-cloud"]'));
    expect(model.clouds()).toHaveLength(2);
    m.unmount();
  });
});
