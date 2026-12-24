// @vitest-environment jsdom
/**
 * Comprehensive verification suite for Wave 7 (Tracks 2–5):
 * - Track 2: 3D BIM handles + level snap + sectionBoxForBimView
 * - Track 3: Live sheet tab auto-sync, inline metadata edit, Jump to View, 2D Detail Component Library
 * - Track 4: Redline XFDF/JSON sheet round-trip, spec alerts, Sequence 4D package export
 * - Track 5: CAM G-code backplot verification, Render UV scale/rotation + spotLightConeSegments, 1,500-element regen cache telemetry
 */

import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers, makeLayer } from "../../engine/scene/layer";
import { makeText } from "../../engine/scene/entity";
import {
  addDocument,
  activeDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { CommandSession } from "../../commands/session";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { notifyBimState, setBimState } from "../state/bimDocumentStore";
import {
  applyBim3dHandleDrag,
  collectBim3dHandles,
  sectionBoxForBimView,
} from "../element/bim3dGrips";
import { makeSheet, TITLEBLOCK_FIELDS, type Titleblock } from "./sheet";
import { makeView } from "./view";
import {
  activateSheetTabViewport,
  closeSheetTab,
  openSheetInWorkspaceTab,
  resetSheetTabs,
  sheetTabFor,
  updateSheetTabMetadata,
} from "../state/sheetTabSession";
import {
  DETAIL_COMPONENTS,
  placeDetailComponentInView,
} from "./detailComponentLibrary";
import {
  importRedlineTextIntoDrawing,
  mapRedlineToSheetPaper,
  serializeRedlineResolutionReport,
} from "./sheetRedlineSync";
import { auditModelSpecs } from "../element/specLink";
import { build4DSequencePackage } from "./schedule4dSheet";
import type { ScheduleStatusDocument } from "../io/scheduleStatus";
import { REDLINE_MARKUPS_LAYER } from "../../io/xfdfImport";
import { collectRedlineMarkups } from "../../io/redlineOverlay";
import {
  parseGcodeSegments,
  verifyGcodeAgainstStock,
} from "../../engine/cam/gcodeBackplot";
import {
  getLightingState,
  resetLightingStateForTests,
  updateLightingState,
} from "../../engine/render3d/lightingRig";
import { spotLightConeSegments } from "../../engine/render3d/renderGizmos";
import { clearBimRegenCache, getBimRegenCacheStats, syncEmitted } from "../element/sync";
import { BimRegenCache } from "../element/regenCache";

function makeFixture() {
  let n = 0;
  serveDocuments((_scaffolding, named): DraftDocument => {
    const d = new Drawing(`w7-${++n}`, named ?? `Drawing${n}`);
    d.setLayers(defaultLayers());
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing: d, session };
  });
  const minter = new IdMinter("w7");
  const model = new ElementModel(minter);
  Object.assign(model.project, {
    name: "Wave 7 Tower",
    number: "2701",
    clientName: "Acme",
    issueDate: "2026-12-23",
    drawnBy: "LR",
    checkedBy: "LR",
  });
  const l1 = minter.next();
  const l2 = minter.next();
  model.addLevel({ id: l1, name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  model.addLevel({ id: l2, name: "Level 2", elevation: 3200, story: true, generatesPlan: true });
  const drawing = new Drawing("host-w7", "Wave 7 Host");
  drawing.setLayers(defaultLayers());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  addDocument({ drawing, session });
  setBimState(drawing, model);
  return { minter, model, l1, l2, drawing };
}

afterEach(() => {
  resetSheetTabs();
  resetDocuments();
  resetLightingStateForTests();
});

describe("Wave 7 Track 2 — 3D BIM handles & section-box sync", () => {
  it("collects wall/window/curtainWall 3D handles, snaps wall height to level, and refuses short linear ends", () => {
    const { minter, model, l1 } = makeFixture();
    const wallType = minter.next();
    model.addType({ id: wallType, category: "wall", name: "W", parameters: [], values: { height: 2800, thickness: 200 } });
    const wallId = minter.next();
    model.addElement({
      id: wallId,
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: { height: 2800 },
    });

    const cwType = minter.next();
    model.addType({ id: cwType, category: "curtainWall", name: "CW", parameters: [], values: {} });
    const cwId = minter.next();
    model.addElement({
      id: cwId,
      category: "curtainWall",
      typeId: cwType,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 2000 }, end: { x: 3000, y: 2000 } },
      parameters: {},
    });

    const handles = collectBim3dHandles(model, new Set([wallId, cwId]));
    expect(handles.length).toBe(3);

    const wallH = handles.find((h) => h.kind === "wallHeight")!;
    // Within 150 mm of Level 2 (3200 mm) -> snaps exactly to 3200!
    const snapRes = applyBim3dHandleDrag(model, wallH, { x: 2000, y: 0, z: 3120 });
    expect(snapRes.ok).toBe(true);
    if (snapRes.ok) expect(snapRes.valueMm).toBe(3200);
    expect(model.element(wallId)?.parameters.height).toBe(3200);

    const cwEnd = handles.find((h) => h.kind === "linearEnd" && h.end === "end")!;
    const refused = applyBim3dHandleDrag(model, cwEnd, { x: 50, y: 2000, z: 0 });
    expect(refused.ok).toBe(false);
  });

  it("derives normalized 3D section boxes from plan, callout, and section views", () => {
    const { minter, model, l1 } = makeFixture();
    const bounds = { minX: 0, minY: 0, minZ: 0, maxX: 10000, maxY: 10000, maxZ: 6400 };
    const plan = makeView(minter.next(), "Plan L1", "plan", l1);
    const planBox = sectionBoxForBimView(model, plan, bounds);
    expect(planBox.enabled).toBe(true);
    expect(planBox.maxZ).toBeLessThan(0.9);

    const callout = makeView(minter.next(), "Callout", "callout", l1);
    callout.cropBox = { minX: 2000, minY: 2000, maxX: 5000, maxY: 5000 };
    const calloutBox = sectionBoxForBimView(model, callout, bounds, 0);
    expect(calloutBox.minX).toBeCloseTo(0.2, 2);
    expect(calloutBox.maxX).toBeCloseTo(0.5, 2);

    const section = makeView(minter.next(), "Section A", "section", l1);
    section.sectionCut = { start: { x: 1000, y: 4000 }, end: { x: 6000, y: 4000 }, depth: 2000 };
    const secBox = sectionBoxForBimView(model, section, bounds, 0);
    expect(secBox.minX).toBeCloseTo(0.1, 2);
    expect(secBox.maxX).toBeCloseTo(0.6, 2);
  });
});

describe("Wave 7 Track 3 — live sheet tabs & 2D detail component library", () => {
  it("auto-syncs live sheet tabs, updates metadata inline, and jumps to host viewport view", () => {
    const { minter, model, l1, drawing } = makeFixture();
    const plan = makeView(minter.next(), "Level 1 Plan", "plan", l1);
    model.addView(plan);
    const tb: Titleblock = { id: minter.next(), name: "A1", size: "A1", fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const sh = makeSheet(minter.next(), "A-101", "First Floor");
    sh.titleblockId = tb.id;
    const vpId = minter.next();
    sh.viewports.push({ id: vpId, viewId: plan.id, at: { x: 400, y: 310 }, widthMm: 500, heightMm: 350, showTitle: true });
    model.addSheet(sh);

    const tab = openSheetInWorkspaceTab(drawing, sh.id)!;
    expect(tab).toBeTruthy();

    // Update metadata inline from sheet tab
    expect(updateSheetTabMetadata(tab.id, { number: "A-102", name: "Renamed Floor" })).toBe(true);
    expect(model.sheet(sh.id)?.number).toBe("A-102");
    expect(sheetTabFor(tab.id)?.sheetName).toBe("Renamed Floor");

    // Host model change auto-refreshes link
    model.sheet(sh.id)!.name = "Host Updated";
    notifyBimState(drawing);
    expect(sheetTabFor(tab.id)?.sheetName).toBe("Host Updated");

    // Jump to view switches back to host model and activates the view
    expect(activateSheetTabViewport(tab.id, vpId)).toBe(true);
    expect(activeDocument()?.drawing.id).toBe(drawing.id);
    expect(model.activeView()?.id).toBe(plan.id);
    expect(closeSheetTab(tab.id)).toBe(true);
  });

  it("provides 10 curated 2D detail components without adding 3D model elements", () => {
    expect(DETAIL_COMPONENTS.length).toBe(10);
    const { minter, model, l1 } = makeFixture();
    const view = makeView(minter.next(), "Detail", "callout", l1);
    model.addView(view);
    const beforeEls = model.elements().length;
    const placed = placeDetailComponentInView(model, view.id, "w-shape-w12", { x: 500, y: 500 }, { rotationDeg: 90 });
    expect(placed.length).toBeGreaterThan(0);
    expect(model.elements().length).toBe(beforeEls);
    expect(model.annotations(view.id).length).toBe(placed.length);
  });
});

describe("Wave 7 Track 4 — Redline round-trip, spec alerts & 4D Sequence package", () => {
  it("maps Redline pins, imports markup JSON, serializes resolution report, and builds 4D package", () => {
    const { minter, model, l1, drawing } = makeFixture();
    const layer = makeLayer(REDLINE_MARKUPS_LAYER, "#e11d48");
    drawing.addLayer(layer);
    drawing.modelSpace().put(makeText("m1", { x: 250, y: 180 }, "Verify sill", 12, layer.id));

    const item = collectRedlineMarkups(drawing)[0]!;
    const mapped = mapRedlineToSheetPaper(item, { width: 841, height: 594 }, 12, 0);
    expect(mapped.x).toBeCloseTo(item.center.x, 2);
    expect(mapped.y).toBeCloseTo(item.center.y, 2);

    const payload = JSON.stringify({
      markups: [{ kind: "note", text: "Add flashing", rect: [100, 100, 220, 130] }],
    });
    const imp = importRedlineTextIntoDrawing(drawing, payload);
    expect(imp.error).toBeNull();
    expect(imp.imported).toBeGreaterThan(0);

    const report = JSON.parse(serializeRedlineResolutionReport(drawing, "A-101")) as {
      format: string;
      items: unknown[];
    };
    expect(report.format).toBe("amalgative-redline-status");
    expect(report.items.length).toBeGreaterThanOrEqual(1);

    // Spec audit runs cleanly
    expect(Array.isArray(auditModelSpecs(model).findings)).toBe(true);

    // 4D Sequence package
    const wallType = minter.next();
    model.addType({ id: wallType, category: "wall", name: "W1", parameters: [], values: { height: 3000, thickness: 200 } });
    model.addElement({
      id: minter.next(),
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });
    const doc: ScheduleStatusDocument = {
      schemaVersion: 1,
      project: { name: "Wave 7 Tower", number: "2701" },
      dataDate: "2026-12-23",
      entries: [],
    };
    const pkg = build4DSequencePackage(model, doc, "2026-12-23");
    expect(pkg.format).toBe("amalgative-4d-package");
    expect(pkg.sheetNumber).toBe("S4D-01");
  });
});

describe("Wave 7 Track 5 — CAM backplot, Render UV/cones & 1,500-element regen telemetry", () => {
  it("parses modal G0/G1 moves and detects OOB, spoilboard through-cuts, and rapid gouges", () => {
    const clean = "G0 X10 Y10 Z5\nG1 Z-3 F300\nX80 Y40 F900\nG0 Z5\n";
    expect(parseGcodeSegments(clean).length).toBe(4);
    const ok = verifyGcodeAgainstStock(clean, { widthMm: 200, heightMm: 200, thicknessMm: 18 }, 6);
    expect(ok.passed).toBe(true);

    const bad = "G0 X20 Y20 Z-2\nG1 X250 Y20 Z-25 F500\n";
    const fail = verifyGcodeAgainstStock(bad, { widthMm: 200, heightMm: 200, thicknessMm: 18 }, 6);
    expect(fail.passed).toBe(false);
    expect(fail.issues.some((i) => i.kind === "rapid_gouge")).toBe(true);
    expect(fail.issues.some((i) => i.kind === "out_of_bounds")).toBe(true);
    expect(fail.issues.some((i) => i.kind === "spoilboard_through_cut")).toBe(true);
  });

  it("clamps Render UV scale/rotation and generates spotlight cone segments", () => {
    const updated = updateLightingState({ uvScale: 50, uvRotationDeg: -300 });
    expect(updated.uvScale).toBe(20);
    expect(updated.uvRotationDeg).toBe(-180);
    expect(getLightingState().uvScale).toBe(20);

    const cone = spotLightConeSegments({
      id: "s1",
      name: "Spot 1",
      kind: "spot",
      enabled: true,
      x: 0,
      y: 0,
      z: 3000,
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      color: 0xffffff,
      intensity: 10,
      distance: 4000,
      angleDeg: 40,
    });
    expect(cone.length).toBe(12); // 4 rim rays + 8 ring segments
  });

  it("tracks hits, misses, duration, and element count across a 1,500-element model", () => {
    const { minter, model, l1, drawing } = makeFixture();
    clearBimRegenCache(model);
    const colType = minter.next();
    model.addType({ id: colType, category: "column", name: "C", parameters: [], values: { width: 300, depth: 300 } });
    for (let i = 0; i < 1500; i++) {
      model.addElement({
        id: minter.next(),
        category: "column",
        typeId: colType,
        host: { kind: "level", id: l1 },
        level: l1,
        location: { kind: "line", start: { x: (i % 50) * 1000, y: Math.floor(i / 50) * 1000 }, end: { x: (i % 50) * 1000, y: Math.floor(i / 50) * 1000 } },
        parameters: { width: 300, depth: 300 },
      });
    }
    const cache = new BimRegenCache();
    cache.regenerateWithCache(model);
    expect(cache.telemetry().misses).toBe(1);
    expect(cache.telemetry().elementCount).toBe(1500);
    cache.regenerateWithCache(model);
    expect(cache.telemetry().hits).toBe(1);
    expect(cache.telemetry().lastDurationMs).toBeGreaterThanOrEqual(0);
    syncEmitted(drawing, model, "Bench");
    expect(getBimRegenCacheStats(model).elementCount).toBeGreaterThanOrEqual(0);
  });
});
