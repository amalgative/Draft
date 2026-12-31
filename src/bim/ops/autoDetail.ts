/**
 * Automated 1:10 Architectural Construction Detail Generator (`AUTODETAIL` / `bim.autoDetail`).
 *
 * Inspects the active BIM model's real exterior wall assembly layers, foundation
 * footings, roof overhang/pitch, and window build-outs to generate 4 standard
 * `1:10` construction detail views populated with hatched `DetailOverlayAnnotation`s
 * (`filledRegion`, `insulation`, `detailLine`, `breakLine`, `calloutNote`), and
 * places all 4 details in a `2×2` grid on sheet `A501 — Architectural Details`.
 */

import type { Point } from "../../engine/geometry/vec";
import type { ElementModel } from "../element/model";
import {
  FOUNDATION_THICKNESS_PARAMETER,
  FOUNDATION_WIDTH_PARAMETER,
} from "../element/foundation";
import { roofOverhang, roofSlope, roofThickness } from "../element/roof";
import { LAYERS_PARAMETER, readLayers, totalThickness, type WallLayer } from "../element/wallType";
import type { DetailOverlayAnnotation } from "../views/annotation";
import {
  alreadyPlaced,
  makeSheet,
  SHEET_SIZES,
  TITLEBLOCK_FIELDS,
  type SheetSize,
} from "../views/sheet";
import { makeView } from "../views/view";

export const DETAIL_PRESETS = [
  "allDetails",
  "wallToFoundation",
  "boxedEave",
  "windowSill",
  "parapetCoping",
] as const;

export type DetailPreset = (typeof DETAIL_PRESETS)[number];

export interface AutoDetailOptions {
  readonly preset?: DetailPreset;
  readonly sheetSize?: SheetSize;
}

export interface AutoDetailResult {
  readonly sheetId: string;
  readonly sheetNumber: string;
  readonly viewsCreated: number;
  readonly annotationsCreated: number;
  readonly viewIds: readonly string[];
}

interface AssemblySummary {
  readonly wallLayers: readonly WallLayer[];
  readonly wallThicknessMm: number;
  readonly extMaterial: string;
  readonly footingWidthMm: number;
  readonly footingDepthMm: number;
  readonly roofOverhangMm: number;
  readonly roofThickMm: number;
  readonly roofPitchDeg: number;
}

function summarizeModelAssemblies(model: ElementModel): AssemblySummary {
  let wallLayers: readonly WallLayer[] = [
    { function: "finish", material: "Brick", thickness: 100, priority: 5 },
    { function: "thermal", material: "Mineral Wool", thickness: 60, priority: 3 },
    { function: "structure", material: "Concrete", thickness: 140, priority: 1 },
    { function: "finish", material: "Gypsum", thickness: 15, priority: 5 },
  ];
  for (const el of model.elements()) {
    if (el.category !== "wall" || el.parameters.elevatorCoreTag) continue;
    const raw = el.parameters[LAYERS_PARAMETER] ?? model.type(el.typeId)?.values[LAYERS_PARAMETER];
    if (raw !== undefined) {
      const parsed = readLayers(raw);
      if (parsed.layers.length >= 2) {
        wallLayers = parsed.layers;
        break;
      }
    }
  }
  const wallThicknessMm = Math.max(150, totalThickness(wallLayers));
  const extMaterial = wallLayers[0]?.material ?? "Brick";

  let footingWidthMm = 700;
  let footingDepthMm = 350;
  for (const el of model.elements()) {
    if (el.category !== "foundation") continue;
    const ty = model.type(el.typeId);
    const w = Number(el.parameters[FOUNDATION_WIDTH_PARAMETER] ?? ty?.values[FOUNDATION_WIDTH_PARAMETER] ?? 700);
    const d = Number(el.parameters[FOUNDATION_THICKNESS_PARAMETER] ?? ty?.values[FOUNDATION_THICKNESS_PARAMETER] ?? 350);
    if (Number.isFinite(w) && w >= 300) footingWidthMm = w;
    if (Number.isFinite(d) && d >= 200) footingDepthMm = d;
    break;
  }

  let roofOverhangMm = 450;
  let roofThickMm = 250;
  let roofPitchDeg = 28;
  for (const el of model.elements()) {
    if (el.category !== "roof" || el.parameters.dormerTag) continue;
    roofOverhangMm = Math.max(250, roofOverhang(model, el));
    roofThickMm = Math.max(180, roofThickness(model, el));
    const s = roofSlope(model, el);
    if (s > 0.01) roofPitchDeg = Math.round((s * 180) / Math.PI);
    break;
  }

  return {
    wallLayers,
    wallThicknessMm,
    extMaterial,
    footingWidthMm,
    footingDepthMm,
    roofOverhangMm,
    roofThickMm,
    roofPitchDeg,
  };
}

function addOverlay(
  model: ElementModel,
  viewId: string,
  detailKind: DetailOverlayAnnotation["detailKind"],
  points: readonly Point[],
  extra?: Partial<Omit<DetailOverlayAnnotation, "kind" | "id" | "viewId" | "detailKind" | "points">>,
): void {
  const ann: DetailOverlayAnnotation = {
    kind: "detail",
    id: model.mint(),
    viewId,
    detailKind,
    points,
    ...extra,
  };
  model.addAnnotation(ann);
}

function addCallout(
  model: ElementModel,
  viewId: string,
  points: readonly Point[],
  noteText: string,
): void {
  addOverlay(model, viewId, "calloutNote", points, { label: noteText });
}

function rectLoop(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

function populateWallToFoundationDetail(
  model: ElementModel,
  viewId: string,
  asm: AssemblySummary,
): number {
  let n = 0;
  const fw = asm.footingWidthMm;
  const fd = asm.footingDepthMm;
  const wt = asm.wallThicknessMm;
  const stemW = Math.max(220, wt);

  // Concrete strip footing (hatched)
  addOverlay(model, viewId, "filledRegion", rectLoop(-fw * 0.5, -fd - 500, fw * 0.5, -500), {
    pattern: "hatch",
    color: "#6b7280",
    label: `Concrete Strip Footing ${fw}x${fd}mm`,
  });
  n++;
  // Foundation stem wall
  addOverlay(model, viewId, "filledRegion", rectLoop(-stemW * 0.5, -500, stemW * 0.5, 0), {
    pattern: "hatch",
    color: "#7c8594",
  });
  n++;
  // Interior slab-on-grade + gravel bed
  addOverlay(model, viewId, "filledRegion", rectLoop(stemW * 0.5, -150, stemW * 0.5 + 550, 0), {
    pattern: "hatch",
    color: "#9ca3af",
  });
  n++;
  // Wall layers stacked horizontally across wall thickness
  let curX = -wt * 0.5;
  for (const layer of asm.wallLayers) {
    const nextX = curX + layer.thickness;
    if (layer.function === "thermal") {
      addOverlay(
        model,
        viewId,
        "insulation",
        [
          { x: (curX + nextX) * 0.5, y: 0 },
          { x: (curX + nextX) * 0.5, y: 720 },
        ],
        { widthMm: Math.max(40, layer.thickness), color: "#d97706" },
      );
    } else {
      addOverlay(model, viewId, "filledRegion", rectLoop(curX, 0, nextX, 720), {
        pattern: layer.function === "structure" ? "hatch" : "solid",
        color: layer.function === "finish" ? "#b45309" : "#4b5563",
      });
    }
    n++;
    curX = nextX;
  }
  // Base flashing + weep screed line & grade line
  addOverlay(
    model,
    viewId,
    "detailLine",
    [
      { x: -wt * 0.5 - 30, y: 20 },
      { x: -wt * 0.5, y: 20 },
      { x: -wt * 0.5, y: 140 },
    ],
    { color: "#0284c7" },
  );
  n++;
  addOverlay(
    model,
    viewId,
    "breakLine",
    [
      { x: -wt * 0.5 - 80, y: 720 },
      { x: wt * 0.5 + 80, y: 720 },
    ],
    { color: "#111827" },
  );
  n++;
  // Callout leader notes
  addOverlay(
    model,
    viewId,
    "calloutNote",
    [
      { x: -wt * 0.5, y: 380 },
      { x: -wt * 0.5 - 260, y: 460 },
    ],
    { label: `${asm.extMaterial} Veneer + ${wt}mm Composite Wall` },
  );
  addOverlay(
    model,
    viewId,
    "calloutNote",
    [
      { x: -fw * 0.3, y: -500 - fd * 0.5 },
      { x: -fw * 0.5 - 220, y: -520 },
    ],
    { label: `${fw}x${fd}mm Reinforced Concrete Footing` },
  );
  addCallout(
    model,
    viewId,
    [
      { x: stemW * 0.5 + 240, y: -75 },
      { x: stemW * 0.5 + 480, y: 140 },
    ],
    "150mm Slab-on-Grade over 10mil Vapor Retarder",
  );
  n += 3;
  return n;
}

function populateBoxedEaveDetail(
  model: ElementModel,
  viewId: string,
  asm: AssemblySummary,
): number {
  let n = 0;
  const ov = asm.roofOverhangMm;
  const rt = asm.roofThickMm;
  const wt = asm.wallThicknessMm;
  const slopeRad = (asm.roofPitchDeg * Math.PI) / 180;
  const rise = ov * Math.tan(slopeRad);

  // Exterior wall top + double top plate
  addOverlay(model, viewId, "filledRegion", rectLoop(0, -520, wt, 0), {
    pattern: "hatch",
    color: "#6b7280",
  });
  addOverlay(model, viewId, "filledRegion", rectLoop(40, -76, wt - 20, 0), {
    pattern: "solid",
    color: "#92400e",
  });
  n += 2;
  // Sloped roof rafter deck polygon
  const deck: Point[] = [
    { x: -ov, y: -rise },
    { x: wt + 320, y: (wt + 320) * Math.tan(slopeRad) },
    { x: wt + 320, y: (wt + 320) * Math.tan(slopeRad) + rt },
    { x: -ov, y: -rise + rt },
  ];
  addOverlay(model, viewId, "filledRegion", deck, { pattern: "hatch", color: "#475569" });
  n++;
  // Rafter cavity batt insulation
  addOverlay(
    model,
    viewId,
    "insulation",
    [
      { x: 20, y: 90 },
      { x: wt + 280, y: 90 + (wt + 260) * Math.tan(slopeRad) },
    ],
    { widthMm: 140, color: "#d97706" },
  );
  n++;
  // Horizontal vented soffit + vertical fascia board + K-style gutter
  addOverlay(model, viewId, "filledRegion", rectLoop(-ov, -rise - 25, 0, -rise), {
    pattern: "solid",
    color: "#e2e8f0",
  });
  addOverlay(model, viewId, "filledRegion", rectLoop(-ov - 28, -rise - 25, -ov, -rise + rt), {
    pattern: "solid",
    color: "#334155",
  });
  addOverlay(
    model,
    viewId,
    "detailLine",
    [
      { x: -ov - 28, y: -rise + rt - 30 },
      { x: -ov - 145, y: -rise + rt - 30 },
      { x: -ov - 130, y: -rise + rt - 135 },
      { x: -ov - 28, y: -rise + rt - 135 },
    ],
    { color: "#0284c7" },
  );
  n += 3;
  // Break lines + callouts
  addOverlay(model, viewId, "breakLine", [{ x: -40, y: -520 }, { x: wt + 40, y: -520 }]);
  addOverlay(
    model,
    viewId,
    "calloutNote",
    [
      { x: -ov * 0.5, y: -rise - 15 },
      { x: -ov - 240, y: -rise - 220 },
    ],
    { label: `${ov}mm Vented Boxed Eave Soffit + Aluminum Fascia` },
  );
  addOverlay(
    model,
    viewId,
    "calloutNote",
    [
      { x: -ov - 110, y: -rise + rt - 80 },
      { x: -ov - 310, y: -rise + rt + 110 },
    ],
    { label: `K-Style Gutter + Drip Edge (${asm.roofPitchDeg} deg Pitch)` },
  );
  n += 3;
  return n;
}

function populateWindowSillDetail(
  model: ElementModel,
  viewId: string,
  asm: AssemblySummary,
): number {
  let n = 0;
  const wt = asm.wallThicknessMm;
  // Wall below sill
  addOverlay(model, viewId, "filledRegion", rectLoop(0, -480, wt, 0), {
    pattern: "hatch",
    color: "#6b7280",
  });
  // Sloped masonry / stone sill projection
  addOverlay(
    model,
    viewId,
    "filledRegion",
    [
      { x: -55, y: -25 },
      { x: 110, y: 0 },
      { x: 110, y: 55 },
      { x: -55, y: 38 },
    ],
    { pattern: "solid", color: "#94a3b8" },
  );
  // Thermally broken aluminum window sill frame + double Low-E IGU glazing
  addOverlay(model, viewId, "filledRegion", rectLoop(85, 55, 195, 130), {
    pattern: "solid",
    color: "#334155",
  });
  addOverlay(model, viewId, "filledRegion", rectLoop(125, 130, 155, 420), {
    pattern: "solid",
    color: "#38bdf8",
  });
  // Stainless sill pan flashing with back dam + drip kerf
  addOverlay(
    model,
    viewId,
    "detailLine",
    [
      { x: -60, y: 35 },
      { x: 198, y: 54 },
      { x: 198, y: 92 },
    ],
    { color: "#0284c7" },
  );
  // Interior wood stool & apron trim
  addOverlay(model, viewId, "filledRegion", rectLoop(195, 45, wt + 45, 78), {
    pattern: "solid",
    color: "#92400e",
  });
  addOverlay(model, viewId, "breakLine", [{ x: -60, y: -480 }, { x: wt + 60, y: -480 }]);
  addCallout(
    model,
    viewId,
    [
      { x: 140, y: 260 },
      { x: -240, y: 320 },
    ],
    "Double-Glazed Low-E IGU in Thermally Broken Frame",
  );
  addCallout(
    model,
    viewId,
    [
      { x: -30, y: 20 },
      { x: -260, y: -120 },
    ],
    "Sloped Sill + Continuous Stainless Sill Pan Flashing",
  );
  n += 9;
  return n;
}

function populateParapetCopingDetail(
  model: ElementModel,
  viewId: string,
  asm: AssemblySummary,
): number {
  let n = 0;
  const wt = Math.max(220, asm.wallThicknessMm);
  // Parapet wall stem
  addOverlay(model, viewId, "filledRegion", rectLoop(0, -320, wt, 650), {
    pattern: "hatch",
    color: "#6b7280",
  });
  // Flat roof slab + tapered polyiso insulation + cant strip
  addOverlay(model, viewId, "filledRegion", rectLoop(wt, -200, wt + 520, 0), {
    pattern: "hatch",
    color: "#475569",
  });
  addOverlay(
    model,
    viewId,
    "insulation",
    [
      { x: wt + 20, y: 65 },
      { x: wt + 500, y: 65 },
    ],
    { widthMm: 120, color: "#d97706" },
  );
  // Sloped wood nailer + metal coping cap with drip edges both sides
  addOverlay(model, viewId, "filledRegion", rectLoop(-15, 650, wt + 15, 695), {
    pattern: "solid",
    color: "#92400e",
  });
  addOverlay(
    model,
    viewId,
    "detailLine",
    [
      { x: -40, y: 620 },
      { x: -40, y: 715 },
      { x: wt + 40, y: 735 },
      { x: wt + 40, y: 640 },
    ],
    { color: "#0284c7" },
  );
  // TPO/EPDM membrane up-turn + counterflashing reglet
  addOverlay(
    model,
    viewId,
    "detailLine",
    [
      { x: wt + 520, y: 130 },
      { x: wt + 80, y: 130 },
      { x: wt, y: 210 },
      { x: wt, y: 650 },
    ],
    { color: "#111827" },
  );
  addOverlay(model, viewId, "breakLine", [{ x: -40, y: -320 }, { x: wt + 520, y: -320 }]);
  addCallout(
    model,
    viewId,
    [
      { x: wt * 0.5, y: 725 },
      { x: -240, y: 800 },
    ],
    "Sloped Prefinished Metal Parapet Coping w/ Cleat",
  );
  addCallout(
    model,
    viewId,
    [
      { x: wt + 220, y: 130 },
      { x: wt + 360, y: 380 },
    ],
    "TPO Membrane Upturn over Tapered Polyiso + Cant Strip",
  );
  n += 9;
  return n;
}

/** Generate 1:10 architectural construction detail views and place them on sheet `A501`. */
export function generateArchitecturalDetails(
  model: ElementModel,
  opts?: AutoDetailOptions,
): AutoDetailResult {
  const preset: DetailPreset = opts?.preset ?? "allDetails";
  const sheetSize: SheetSize = opts?.sheetSize ?? "ARCH_D";
  const paper = SHEET_SIZES[sheetSize];
  const asm = summarizeModelAssemblies(model);

  const specs: readonly {
    readonly key: Exclude<DetailPreset, "allDetails">;
    readonly title: string;
    readonly fx: number;
    readonly fy: number;
    readonly populate: (m: ElementModel, vid: string, a: AssemblySummary) => number;
  }[] = [
    {
      key: "wallToFoundation",
      title: "Detail 1 - Wall to Foundation (1:10)",
      fx: 0.27,
      fy: 0.72,
      populate: populateWallToFoundationDetail,
    },
    {
      key: "boxedEave",
      title: "Detail 2 - Boxed Eave & Gutter (1:10)",
      fx: 0.73,
      fy: 0.72,
      populate: populateBoxedEaveDetail,
    },
    {
      key: "windowSill",
      title: "Detail 3 - Window Sill & Flashing (1:10)",
      fx: 0.27,
      fy: 0.28,
      populate: populateWindowSillDetail,
    },
    {
      key: "parapetCoping",
      title: "Detail 4 - Parapet Coping & Roof Edge (1:10)",
      fx: 0.73,
      fy: 0.28,
      populate: populateParapetCopingDetail,
    },
  ];

  const activeSpecs =
    preset === "allDetails" ? specs : specs.filter((s) => s.key === preset);

  // Ensure titleblock + A501 sheet
  let tb = model.titleblocks()[0];
  if (!tb) {
    tb = {
      id: model.mint(),
      name: "Standard Architectural Titleblock",
      size: sheetSize,
      fields: [...TITLEBLOCK_FIELDS],
    };
    model.addTitleblock(tb);
  }
  let sheet = model.sheets().find((s) => s.number === "A501");
  if (!sheet) {
    sheet = makeSheet(model.mint(), "A501", "Architectural Details");
    sheet.titleblockId = tb.id;
    model.addSheet(sheet);
  }

  let viewsCreated = 0;
  let annotationsCreated = 0;
  const viewIds: string[] = [];

  for (const spec of activeSpecs) {
    let view = model.views().find((v) => v.name === spec.title);
    if (!view) {
      view = makeView(model.mint(), spec.title, "section");
      view.scale = 10;
      view.detailLevel = "fine";
      model.addView(view);
      viewsCreated++;
      annotationsCreated += spec.populate(model, view.id, asm);
    }
    viewIds.push(view.id);
    if (!alreadyPlaced(model.sheets(), view.id)) {
      sheet.viewports.push({
        id: model.mint(),
        viewId: view.id,
        at: { x: paper.width * spec.fx, y: paper.height * spec.fy },
        showTitle: true,
      });
    }
  }

  return {
    sheetId: sheet.id,
    sheetNumber: sheet.number,
    viewsCreated,
    annotationsCreated,
    viewIds,
  };
}
