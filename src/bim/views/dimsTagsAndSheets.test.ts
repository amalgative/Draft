import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { defaultLevels } from "../element/datum/level";
import { syncEmitted } from "../element/sync";
import { makeView } from "./view";
import { makeSheet } from "./sheet";
import { annotateView } from "./annotate";
import {
  createGridChain,
  createWallFaceDimension,
  createWallOpeningChain,
  equalizeChain,
  tagAllInView,
} from "./dimTools";
import { resolveReference } from "./annotation";
import { applyListeningDim, computeListeningDims } from "../element/listeningDims";
import { publishSheetSet } from "./publish";
import {
  BUILTIN_TITLEBLOCK_PRESETS,
  parseTitleblockPreset,
  serializeTitleblockPreset,
} from "../../engine/scene/titleblockPreset";
import { titleblockGeometry } from "../../engine/scene/titleblockBuilder";
import { ModelDocumentSchema, fromDocument, toDocument } from "../io/ambd";
import type { DimensionEntity, PolylineEntity } from "../../engine/scene/entity";

function makeModel() {
  const model = new ElementModel(new IdMinter("dts"));
  const levels = defaultLevels(() => model.mint());
  for (const l of levels) model.addLevel(l);
  const l0 = levels[0]!;
  const wallType = model.mint();
  model.addType({ id: wallType, category: "wall", name: "200 Wall", parameters: [], values: { thickness: 200 } });
  const doorType = model.mint();
  model.addType({ id: doorType, category: "door", name: "D1", parameters: [], values: { width: 900, height: 2100 } });
  const winType = model.mint();
  model.addType({ id: winType, category: "window", name: "W1", parameters: [], values: { width: 1200, height: 1200 } });

  const g1 = model.mint();
  model.addGrid({
    id: g1,
    name: "A",
    sequence: "letter",
    start: { x: 0, y: -1000 },
    end: { x: 0, y: 6000 },
    bubbleStart: true,
    bubbleEnd: false,
    bottomLevelId: null,
    topLevelId: null,
  });
  const g2 = model.mint();
  model.addGrid({
    id: g2,
    name: "B",
    sequence: "letter",
    start: { x: 4000, y: -1000 },
    end: { x: 4000, y: 6000 },
    bubbleStart: true,
    bubbleEnd: false,
    bottomLevelId: null,
    topLevelId: null,
  });

  const w1 = model.mint();
  model.addElement({
    id: w1,
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
    parameters: {},
  });
  const w2 = model.mint();
  model.addElement({
    id: w2,
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 0, y: 4000 }, end: { x: 6000, y: 4000 } },
    parameters: {},
  });

  const d1 = model.mint();
  model.addElement({
    id: d1,
    category: "door",
    typeId: doorType,
    host: { kind: "element", id: w1 },
    level: l0.id,
    parameters: { distance: 1200 },
  });
  const win1 = model.mint();
  model.addElement({
    id: win1,
    category: "window",
    typeId: winType,
    host: { kind: "element", id: w1 },
    level: l0.id,
    parameters: { distance: 4200 },
  });

  const plan = makeView("v-plan", "L0 Plan", "plan", l0.id);
  model.addView(plan);
  model.setActiveView(plan.id);
  return { model, l0, plan, w1, w2, d1, win1, g1, g2 };
}

describe("BIM dimensions, shaped tags, listening dims & sheets studio", () => {
  it("resolves wall faces and grids, builds chains, and equalizes openings with EQ without override warning", () => {
    const { model, plan, w1, w2, d1, win1 } = makeModel();

    const fLeft = resolveReference(model, { elementId: w1, at: "faceLeft" })!;
    const fRight = resolveReference(model, { elementId: w1, at: "faceRight" })!;
    expect(fLeft.y).toBeCloseTo(100, 4);
    expect(fRight.y).toBeCloseTo(-100, 4);

    const faceDim = createWallFaceDimension(model, plan.id, w1, w2);
    expect(faceDim).not.toBeNull();
    expect(faceDim!.from).toEqual({ elementId: w1, at: "faceLeft" });
    expect(faceDim!.to).toEqual({ elementId: w2, at: "faceRight" });

    const gridDims = createGridChain(model, plan.id);
    expect(gridDims).toHaveLength(1);

    const chain = createWallOpeningChain(model, plan.id, w1);
    expect(chain).toHaveLength(3);
    const chainId = chain[0]!.chainId!;
    const eq = equalizeChain(model, plan.id, chainId);
    expect(eq.equalized).toBe(true);
    expect(eq.updated).toBe(2);
    expect(model.element(d1)?.parameters.distance).toBeCloseTo(2000, 4);
    expect(model.element(win1)?.parameters.distance).toBeCloseTo(4000, 4);

    const ann = annotateView(model, plan);
    const eqDims = ann.entities.filter(
      (e): e is DimensionEntity => e.type === "dimension" && e.textOverride === "EQ",
    );
    expect(eqDims).toHaveLength(3);
    expect(ann.issues.filter((i) => i.kind === "orphanedDimension")).toHaveLength(0);

    // .ambd round-trip preserves widened references, chainId, equalize, and tag shapes
    tagAllInView(model, plan);
    const dto = toDocument(model, "dts");
    const parsed = ModelDocumentSchema.parse(dto);
    const reloaded = fromDocument(parsed);
    expect(reloaded.model.annotations(plan.id).some((a) => a.kind === "dimension" && a.equalize)).toBe(true);
    expect(reloaded.model.annotations(plan.id).some((a) => a.kind === "tag" && a.shape === "auto")).toBe(true);
  });

  it("computes and applies temporary listening dimensions on walls and openings", () => {
    const { model, w1, d1 } = makeModel();

    const wallDims = computeListeningDims(model, new Set([w1]));
    const lenDim = wallDims.find((d) => d.kind === "wallLength")!;
    const w2wDim = wallDims.find((d) => d.kind === "wallToWall")!;
    expect(lenDim.valueMm).toBeCloseTo(6000, 3);
    expect(w2wDim.valueMm).toBeCloseTo(3800, 3);

    expect(applyListeningDim(model, lenDim, 7500).ok).toBe(true);
    expect((model.element(w1)?.location as { kind: "line"; start: { x: number }; end: { x: number } }).end.x).toBeCloseTo(7500, 3);

    expect(applyListeningDim(model, w2wDim, 4800).ok).toBe(true);
    const updatedW2w = computeListeningDims(model, new Set([w1])).find((d) => d.kind === "wallToWall")!;
    expect(updatedW2w.valueMm).toBeCloseTo(4800, 3);

    const doorDims = computeListeningDims(model, new Set([d1]));
    expect(doorDims).toHaveLength(2);
    const fromStart = doorDims.find((d) => d.kind === "openingFromStart")!;
    expect(applyListeningDim(model, fromStart, 2500).ok).toBe(true);
    expect(model.element(d1)?.parameters.distance).toBeCloseTo(2500, 3);
  });

  it("auto-tags visible elements once with shaped polyline frames and sequential marks", () => {
    const { model, plan, d1, win1 } = makeModel();
    const first = tagAllInView(model, plan);
    expect(first.created.length).toBeGreaterThanOrEqual(4);
    expect(model.element(d1)?.parameters.mark).toBe("D1");
    expect(model.element(win1)?.parameters.mark).toBe("W1");

    const second = tagAllInView(model, plan);
    expect(second.created).toHaveLength(0);
    expect(second.skipped).toBeGreaterThanOrEqual(4);

    const ann = annotateView(model, plan);
    const frames = ann.entities.filter(
      (e): e is PolylineEntity => e.type === "polyline" && e.id.endsWith(":frame"),
    );
    expect(frames.length).toBeGreaterThanOrEqual(4);
  });

  it("round-trips .amtb presets, rejects invalid presets, and draws revision schedule in titleblockGeometry", () => {
    const base = BUILTIN_TITLEBLOCK_PRESETS[0]!;
    const json = serializeTitleblockPreset(base);
    const parsed = parseTitleblockPreset(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.preset.id).toBe(base.id);

    expect(parseTitleblockPreset("{bad").ok).toBe(false);
    expect(parseTitleblockPreset(JSON.stringify({ ...base, version: 99 })).ok).toBe(false);

    const geom = titleblockGeometry({
      layout: "right",
      paperWidth: 841,
      paperHeight: 594,
      projectName: "Canal House",
      projectNumber: "P-10",
      sheetNumber: "A101",
      sheetTitle: "Floor Plan",
      clientName: "Civic Trust",
      scale: "1:100",
      drawnBy: "LR",
      issueDate: "2026-12-18",
      showRevisionSchedule: true,
      revisions: [{ number: "R1", date: "2026-12-18", description: "Permit Issue" }],
    });
    expect(geom.texts.some((t) => t.content === "REV")).toBe(true);
    expect(geom.texts.some((t) => t.content === "Permit Issue")).toBe(true);
  });

  it("publishes multi-sheet PDF sets with /Outlines bookmarks and /UseOutlines", async () => {
    const { model, plan } = makeModel();
    model.addTitleblock({
      id: "tb1",
      name: "Standard A1",
      size: "A1",
      fields: ["sheetNumber", "sheetName", "projectName", "revision"],
    });
    model.project.name = "Canal Library";
    model.addRevision({
      id: "rev1",
      number: "R1",
      date: "2026-12-18",
      description: "Initial issue",
      issuedBy: "LR",
      issued: true,
    });
    model.addCloud({
      id: "cl1",
      viewId: plan.id,
      revisionId: "rev1",
      from: { x: 0, y: 0 },
      to: { x: 1000, y: 1000 },
    });
    const s1 = makeSheet("s1", "A101", "Level 0 Plan");
    s1.titleblockId = "tb1";
    s1.viewports.push({ id: "vp1", viewId: plan.id, at: { x: 420, y: 297 }, showTitle: true });
    const s2 = makeSheet("s2", "A102", "Notes");
    s2.titleblockId = "tb1";
    model.addSheet(s1);
    model.addSheet(s2);

    const drawing = new Drawing("set-d", "Set");
    drawing.setLayers(defaultLayers());
    syncEmitted(drawing, model, "Init");

    const res = await publishSheetSet(drawing, model, [s1, s2], []);
    expect(res.refusal).toBeNull();
    expect(res.bookmarkCount).toBe(2);
    expect(res.pdf).not.toBeNull();
    const loaded = await PDFDocument.load(res.pdf!);
    expect(loaded.catalog.lookup(PDFName.of("Outlines"))).toBeDefined();
    expect(loaded.catalog.get(PDFName.of("PageMode"))).toBe(PDFName.of("UseOutlines"));
  });
});
