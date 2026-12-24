// @vitest-environment jsdom
/**
 * Comprehensive verification suite for BIM Tracks 2–5 (Wave 6):
 * - Track 2: Multi-view sheet PDF layer isolation, stair/railing/curtainWall grips, MEP auto-route & clash avoidance
 * - Track 3: Parametric `.amfam` type variants, family canvas stretch & variant creation, 12-family starter library
 * - Track 4: Callout/section/elevation back-referencing, live BIM sheet workspace tabs, batch DWG/DXF set export
 * - Track 5: Workset presence & conflict analysis, Redline overlay in Sheet Composer, Sequence 4D sheet linking
 */

import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeText, type ViewportEntity } from "../../engine/scene/entity";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { setBimState } from "../state/bimDocumentStore";
import { makeSheet, TITLEBLOCK_FIELDS, type Titleblock } from "./sheet";
import { makeView } from "./view";
import { buildMultiViewPlotDrawing, composeSheetLayout, publishSheet } from "./publish";
import { createCalloutView, resolveBackReference } from "./cdMarkers";
import { buildSheetPreview } from "./sheetComposer";
import {
  closeSheetTab,
  openSheetInWorkspaceTab,
  refreshSheetTab,
  resetSheetTabs,
  sheetTabFor,
} from "../state/sheetTabSession";
import { exportBimSheetSetToCad } from "./sheetExport";
import { bimGripsForSelection, dragLinearEnd, grabAt, movePointElement } from "../element/gesture";
import {
  autoRouteBimMepRun,
  createBimMepRun,
  MEP_ELEVATION_PARAMETER,
  resolveBimMepClashes,
} from "../element/mepBim";
import { parseAmfam, scaleCustomFamilyToVariant, serializeAmfam } from "../element/customFamily";
import {
  FAMILY_TYPE_ID_PARAMETER,
  emitFamilyEntities,
  placeFamilyComponent,
} from "../element/family";
import {
  importStarterFamilyIntoModel,
  STARTER_BIM_FAMILIES,
} from "../element/starterFamilyLibrary";
import {
  addFamilyTypeVariant,
  commitFamilyEdit,
  familyEditFor,
  openFamilyInCanvasTab,
  resetFamilyEdits,
  stretchFamilyEditDimensions,
} from "../state/familyEditSession";
import { analyzeWorksetPresence } from "../state/worksetSync";
import { link4DPhasingToSheet, SCHEDULE_4D_SHEET_NUMBER } from "./schedule4dSheet";
import type { ScheduleStatusDocument } from "../io/scheduleStatus";
import type { PeerMember } from "../../net/presenceState";
import {
  addDocument,
  closeDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { CommandSession } from "../../commands/session";
import { defaultLayers } from "../../engine/scene/layer";
import { BUILTIN_TITLEBLOCK_PRESETS } from "../../engine/scene/titleblockPreset";
import { REDLINE_MARKUPS_LAYER } from "../../io/xfdfImport";
import { makeLayer } from "../../engine/scene/layer";
import { collectRedlineMarkups, toggleRedlineMarkupResolved } from "../../io/redlineOverlay";
import { promoteRedlineMarkupToBimIssue } from "../element/redlineToIssue";

function makeFixture() {
  let n = 0;
  serveDocuments((_scaffolding, named): DraftDocument => {
    const d = new Drawing(`tab-${++n}`, named ?? `Drawing${n}`);
    d.setLayers(defaultLayers());
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing: d, session };
  });
  const minter = new IdMinter("t25");
  const model = new ElementModel(minter);
  Object.assign(model.project, {
    name: "Wave 6 Pavilion",
    number: "2601",
    clientName: "Acme Corp",
    issueDate: "2026-12-23",
    drawnBy: "LR",
    checkedBy: "LR",
  });
  const lvl = minter.next();
  model.addLevel({ id: lvl, name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  const drawing = new Drawing("host-w6", "Wave 6 Host");
  drawing.setLayers(defaultLayers());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  addDocument({ drawing, session });
  setBimState(drawing, model);
  return { minter, model, lvl, drawing, docId: drawing.id };
}

afterEach(() => {
  resetFamilyEdits();
  resetSheetTabs();
  resetDocuments();
});

describe("Track 2 — multi-view PDF, direct grips & MEP auto-route/clash avoidance", () => {
  it("isolates multiple viewports onto per-view vp-view:* layers with frozen overrides and titleblock preset", async () => {
    const { minter, model, lvl, drawing, docId } = makeFixture();
    const plan = makeView(minter.next(), "Plan L1", "plan", lvl);
    plan.scale = 50;
    model.addView(plan);
    const callout = createCalloutView(
      model,
      plan,
      "Entry Detail",
      { minX: 0, minY: 0, maxX: 2000, maxY: 2000 },
      20,
    );
    const tb: Titleblock = {
      id: minter.next(),
      name: "A1",
      size: "A1",
      fields: [...TITLEBLOCK_FIELDS],
    };
    model.addTitleblock(tb);
    const sheet = makeSheet(minter.next(), "A-101", "Plans & Detail");
    sheet.titleblockId = tb.id;
    sheet.viewports.push(
      { id: minter.next(), viewId: plan.id, at: { x: 250, y: 320 }, widthMm: 360, heightMm: 280, showTitle: true },
      { id: minter.next(), viewId: callout.id, at: { x: 640, y: 320 }, widthMm: 280, heightMm: 240, showTitle: true },
    );
    model.addSheet(sheet);

    const { plotDrawing, viewLayerMap } = buildMultiViewPlotDrawing(drawing, model, [sheet]);
    expect(viewLayerMap.size).toBe(2);
    const planInfo = viewLayerMap.get(plan.id)!;
    const calloutInfo = viewLayerMap.get(callout.id)!;
    expect(plotDrawing.layers().some((l) => l.id === planInfo.layerId)).toBe(true);
    expect(plotDrawing.layers().some((l) => l.id === calloutInfo.layerId)).toBe(true);
    expect(calloutInfo.target).toEqual({ x: 1000, y: 1000 });

    const composed = composeSheetLayout(model, sheet, {
      viewLayerMap,
      titleblockPreset: BUILTIN_TITLEBLOCK_PRESETS[2],
    });
    const vps = [...composed.layout.space.all()].filter(
      (e): e is ViewportEntity => e.type === "viewport",
    );
    expect(vps.length).toBe(2);
    expect(vps[0]!.layerOverrides?.[calloutInfo.layerId]?.frozen).toBe(true);
    expect(vps[1]!.layerOverrides?.[planInfo.layerId]?.frozen).toBe(true);

    const res = await publishSheet(drawing, model, sheet, [], {
      titleblockPreset: BUILTIN_TITLEBLOCK_PRESETS[2],
    });
    expect(res.pdf).not.toBeNull();
    expect(res.refusal).toBeNull();
    if (docId) closeDocument(docId);
  });

  it("exposes direct grips for curtainWall, stair, and polyline railing", () => {
    const { minter, model, lvl, docId } = makeFixture();
    const cwId = minter.next();
    const cwType = minter.next();
    model.addType({ id: cwType, category: "curtainWall", name: "CW", parameters: [], values: {} });
    model.addElement({
      id: cwId,
      category: "curtainWall",
      typeId: cwType,
      host: { kind: "level", id: lvl },
      level: lvl,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });

    const railId = minter.next();
    const railType = minter.next();
    model.addType({ id: railType, category: "railing", name: "Rail", parameters: [], values: {} });
    model.addElement({
      id: railId,
      category: "railing",
      typeId: railType,
      host: { kind: "level", id: lvl },
      level: lvl,
      location: {
        kind: "polyline",
        points: [
          { x: 0, y: 2000 },
          { x: 3000, y: 2000 },
          { x: 3000, y: 4000 },
        ],
      },
      parameters: {},
    });

    const grips = bimGripsForSelection(model, new Set([cwId, railId]));
    expect(grips.filter((g) => g.elementId === cwId && g.kind === "linearEnd").length).toBe(2);
    expect(grips.filter((g) => g.elementId === railId && g.kind === "pointMove").length).toBe(3);

    const grabCw = grabAt(model, { x: 4000, y: 0 }, 100);
    expect(grabCw?.kind).toBe("linearEnd");
    const dragRes = dragLinearEnd(model, grabCw as Extract<typeof grabCw, { kind: "linearEnd" }>, { x: 5200, y: 0 });
    expect("feedback" in dragRes).toBe(true);
    const cwLoc = model.element(cwId)?.location;
    expect(cwLoc?.kind).toBe("line");
    if (cwLoc?.kind === "line") {
      expect(cwLoc.end.x).toBe(5200);
    }

    const tooShort = dragLinearEnd(model, { kind: "linearEnd", elementId: cwId, at: "end" }, { x: 50, y: 0 });
    expect("refused" in tooShort).toBe(true);

    const grabRail = grabAt(model, { x: 3000, y: 2000 }, 100);
    expect(grabRail?.kind).toBe("pointMove");
    const moveRes = movePointElement(
      model,
      grabRail as Extract<typeof grabRail, { kind: "pointMove" }>,
      { x: 3400, y: 2100 },
    );
    expect("feedback" in moveRes).toBe(true);
    if (docId) closeDocument(docId);
  });

  it("auto-routes MEP runs around columns and resolves crossing elevation clashes", () => {
    const { minter, model, lvl, docId } = makeFixture();
    const colType = minter.next();
    model.addType({
      id: colType,
      category: "column",
      name: "Col 400",
      parameters: [],
      values: { width: 400, depth: 400 },
    });
    model.addElement({
      id: minter.next(),
      category: "column",
      typeId: colType,
      host: { kind: "level", id: lvl },
      level: lvl,
      location: { kind: "line", start: { x: 2000, y: 0 }, end: { x: 2000, y: 0 } },
      parameters: { width: 400, depth: 400 },
    });

    const segments = autoRouteBimMepRun(model, {
      start: { x: 0, y: 0 },
      end: { x: 4000, y: 2000 },
      levelId: lvl,
      system: "supply_air",
      shape: "rect",
      widthMm: 400,
      heightMm: 250,
    });
    expect(segments.length).toBeGreaterThanOrEqual(2);

    const duct = createBimMepRun(model, {
      start: { x: 0, y: 5000 },
      end: { x: 4000, y: 5000 },
      levelId: lvl,
      system: "supply_air",
      shape: "rect",
      widthMm: 400,
      heightMm: 250,
      elevationMm: 2400,
    })!;
    const conduit = createBimMepRun(model, {
      start: { x: 2000, y: 3000 },
      end: { x: 2000, y: 7000 },
      levelId: lvl,
      system: "conduit",
      shape: "round",
      diameterMm: 100,
      elevationMm: 2400,
    })!;
    const res = resolveBimMepClashes(model);
    expect(res.adjusted).toBeGreaterThanOrEqual(1);
    expect(Number(conduit.parameters[MEP_ELEVATION_PARAMETER])).toBeLessThan(
      Number(duct.parameters[MEP_ELEVATION_PARAMETER]),
    );
    if (docId) closeDocument(docId);
  });
});

describe("Track 3 — parametric .amfam variants, canvas stretch & 12-family starter library", () => {
  it("loads 12 curated starter families with type variants and round-trips through .amfam JSON", () => {
    expect(STARTER_BIM_FAMILIES.length).toBe(12);
    const { model, docId } = makeFixture();
    const imported = importStarterFamilyIntoModel(model, "starter-conference-table");
    expect(imported).not.toBeNull();
    expect(imported!.types!.length).toBe(3);

    const json = serializeAmfam([imported!]);
    const parsed = parseAmfam(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.families[0]!.types?.length).toBe(3);
    }

    const scaled = scaleCustomFamilyToVariant(imported!, imported!.types![2]!);
    expect(scaled.widthMm).toBe(4200);

    const placed = placeFamilyComponent(model, imported!.id, { x: 0, y: 0 }, {
      familyTypeId: imported!.types![2]!.id,
    });
    expect("element" in placed).toBe(true);
    if ("element" in placed) {
      expect(placed.element.parameters[FAMILY_TYPE_ID_PARAMETER]).toBe(imported!.types![2]!.id);
      const emitted = emitFamilyEntities(model, placed.element);
      expect(emitted.entities.length).toBeGreaterThan(0);
    }
    if (docId) closeDocument(docId);
  });

  it("supports stretching and adding type variants inside a live family edit canvas tab", () => {
    const { drawing, model, docId } = makeFixture();
    const editDrawing = openFamilyInCanvasTab(drawing);
    expect(editDrawing).not.toBeNull();
    expect(familyEditFor(editDrawing!.id)).toBeDefined();

    expect(stretchFamilyEditDimensions(editDrawing!, 1800, 900, 1100)).toBe(true);
    const variant = addFamilyTypeVariant(editDrawing!.id, 2400, 1000, 1100, "XL");
    expect(variant?.name).toBe("XL");

    const saved = commitFamilyEdit(editDrawing!.id);
    expect(saved.ok).toBe(true);
    expect(saved.def?.widthMm).toBe(1800);
    expect(saved.def?.types?.length).toBe(1);
    expect(model.customFamily(saved.def!.id)?.types?.[0]?.widthMm).toBe(2400);
    if (docId) closeDocument(docId);
  });
});

describe("Track 4 — back-references, live BIM sheet tabs & batch DWG/DXF set export", () => {
  it("resolves back-references, opens/refreshes live sheet tabs, and exports a multi-sheet DXF/DWG set", () => {
    const { minter, model, lvl, drawing, docId } = makeFixture();
    const plan = makeView(minter.next(), "Ground Plan", "plan", lvl);
    model.addView(plan);
    const detail = createCalloutView(
      model,
      plan,
      "Wall Detail",
      { minX: 0, minY: 0, maxX: 1500, maxY: 1500 },
      10,
    );
    const tb: Titleblock = {
      id: minter.next(),
      name: "A1",
      size: "A1",
      fields: [...TITLEBLOCK_FIELDS],
    };
    model.addTitleblock(tb);
    const s1 = makeSheet(minter.next(), "A-101", "Plans");
    s1.titleblockId = tb.id;
    s1.viewports.push({ id: minter.next(), viewId: plan.id, at: { x: 400, y: 310 }, widthMm: 500, heightMm: 350, showTitle: true });
    model.addSheet(s1);

    const s2 = makeSheet(minter.next(), "A-501", "Details");
    s2.titleblockId = tb.id;
    s2.viewports.push({ id: minter.next(), viewId: detail.id, at: { x: 400, y: 310 }, widthMm: 500, heightMm: 350, showTitle: true });
    model.addSheet(s2);

    const backRef = resolveBackReference(model, detail);
    expect(backRef).toEqual({ sheetNumber: "A-101", viewportIndex: 1 });
    const preview = buildSheetPreview(model, s2);
    expect(preview.viewports[0]?.backRefText).toContain("1/A-101");

    const tabDrawing = openSheetInWorkspaceTab(drawing, s2.id);
    expect(tabDrawing).not.toBeNull();
    expect(sheetTabFor(tabDrawing!.id)?.sheetNumber).toBe("A-501");
    expect(refreshSheetTab(tabDrawing!.id)).toBe(true);
    expect(closeSheetTab(tabDrawing!.id)).toBe(true);

    const dxfSet = exportBimSheetSetToCad(drawing, model, [s1, s2], [], "dxf");
    expect(dxfSet.refusal).toBeNull();
    expect(dxfSet.bytes).not.toBeNull();
    expect(dxfSet.bytes!.length).toBeGreaterThan(100);
    if (docId) closeDocument(docId);
  });
});

describe("Track 5 — workset presence/conflicts, Redline overlay & 4D sheet linking", () => {
  it("detects workset conflicts across live collaborators", () => {
    const worksets = [
      {
        id: "ws-arch",
        name: "Architecture",
        discipline: "architecture" as const,
        owner: "Alice",
        color: "#38bdf8",
        levelIds: [],
        elementIds: [],
        lockedBy: "Alice",
      },
    ];
    const peers: PeerMember[] = [
      {
        clientId: "p1",
        presence: { name: "Bob", color: "#f97316", worksetId: "ws-arch" },
      },
    ];
    const info = analyzeWorksetPresence(worksets, peers, "Alice").get("ws-arch")!;
    expect(info.activePeers).toEqual(["Bob"]);
    expect(info.conflict).toBe(true);
  });

  it("supports resolving and promoting Redline markups and linking 4D phasing to S4D-01", () => {
    const { model, drawing, docId } = makeFixture();
    const layer = makeLayer(REDLINE_MARKUPS_LAYER, "#ef4444");
    drawing.addLayer(layer);
    drawing.modelSpace().put(makeText("rm-1", { x: 100, y: 100 }, "Check header height", 200, layer.id));

    const items = collectRedlineMarkups(drawing);
    expect(items.length).toBe(1);
    expect(toggleRedlineMarkupResolved(drawing, "rm-1")).toBe(true);
    expect(collectRedlineMarkups(drawing)[0]?.resolved).toBe(true);
    expect(promoteRedlineMarkupToBimIssue(drawing, items[0]!)).toBe(true);

    const doc: ScheduleStatusDocument = {
      schemaVersion: 1,
      project: { name: "Wave 6 Pavilion", number: "2601" },
      dataDate: "2026-12-23",
      entries: [],
    };
    const linked = link4DPhasingToSheet(model, doc, "2026-12-23");
    expect(linked.sheet.number).toBe(SCHEDULE_4D_SHEET_NUMBER);
    expect(linked.note.label).toContain("2026-12-23");
    if (docId) closeDocument(docId);
  });
});
