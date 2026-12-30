import type { StringKey } from "../../i18n/catalog";

export interface GraphRecipeDef {
  readonly id:
    | "louverScreen"
    | "roofTruss"
    | "stairStringer"
    | "mountingPlate"
    | "enclosureBox"
    | "radialRibs"
    | "attractorFacade"
    | "structuralBay"
    | "waffleFabrication"
    | "siteMassing"
    | "structuralFrame";
  readonly titleKey: StringKey;
  readonly descKey: StringKey;
  readonly code: string;
}

export const GRAPH_RECIPES: readonly GraphRecipeDef[] = [
  {
    id: "louverScreen",
    titleKey: "graphRecipe.louverScreen.title",
    descKey: "graphRecipe.louverScreen.desc",
    code: [
      "zero = number(value: 0) @ 40,40",
      "w = number(value: 1200) @ 40,110",
      "slatH = number(value: 45) @ 40,180",
      "stepY = number(value: 120) @ 40,250",
      "p0 = point(x: zero.value, y: zero.value) @ 240,60",
      "p1 = point(x: w.value, y: slatH.value) @ 240,150",
      "slat = rectangle(corner: p0.point, opposite: p1.point) @ 440,100",
      "v = vector(dx: zero.value, dy: stepY.value) @ 440,220",
      "row = array(curve: slat.curve, step: v.vector, count: 10) @ 660,130",
      "out = draw(curve: row.curve) @ 880,130",
    ].join("\n"),
  },
  {
    id: "roofTruss",
    titleKey: "graphRecipe.roofTruss.title",
    descKey: "graphRecipe.roofTruss.desc",
    code: [
      "zero = number(value: 0) @ 40,40",
      "halfSpan = number(value: 2400) @ 40,110",
      "span = number(value: 4800) @ 40,180",
      "rise = number(value: 1400) @ 40,250",
      "pL = point(x: zero.value, y: zero.value) @ 240,40",
      "pR = point(x: span.value, y: zero.value) @ 240,120",
      "pPeak = point(x: halfSpan.value, y: rise.value) @ 240,200",
      "pMid = point(x: halfSpan.value, y: zero.value) @ 240,280",
      "chord = line(start: pL.point, end: pR.point) @ 460,40",
      "rafterL = line(start: pL.point, end: pPeak.point) @ 460,120",
      "rafterR = line(start: pPeak.point, end: pR.point) @ 460,200",
      "king = line(start: pMid.point, end: pPeak.point) @ 460,280",
      "d1 = draw(curve: chord.curve) @ 700,40",
      "d2 = draw(curve: rafterL.curve) @ 700,120",
      "d3 = draw(curve: rafterR.curve) @ 700,200",
      "d4 = draw(curve: king.curve) @ 700,280",
    ].join("\n"),
  },
  {
    id: "stairStringer",
    titleKey: "graphRecipe.stairStringer.title",
    descKey: "graphRecipe.stairStringer.desc",
    code: [
      "zero = number(value: 0) @ 40,40",
      "treadRun = number(value: 280) @ 40,110",
      "riserH = number(value: 180) @ 40,180",
      "treadThick = number(value: 40) @ 40,250",
      "p0 = point(x: zero.value, y: zero.value) @ 240,60",
      "p1 = point(x: treadRun.value, y: treadThick.value) @ 240,150",
      "tread = rectangle(corner: p0.point, opposite: p1.point) @ 440,100",
      "stepVec = vector(dx: treadRun.value, dy: riserH.value) @ 440,220",
      "flight = array(curve: tread.curve, step: stepVec.vector, count: 8) @ 660,130",
      "out = draw(curve: flight.curve) @ 880,130",
    ].join("\n"),
  },
  {
    id: "mountingPlate",
    titleKey: "graphRecipe.mountingPlate.title",
    descKey: "graphRecipe.mountingPlate.desc",
    code: [
      "zero = number(value: 0) @ 40,40",
      "plateW = number(value: 240) @ 40,100",
      "plateH = number(value: 120) @ 40,160",
      "inset = number(value: 20) @ 40,220",
      "holeR = number(value: 8) @ 40,280",
      "spanX = number(value: 200) @ 40,340",
      "p0 = point(x: zero.value, y: zero.value) @ 260,60",
      "p1 = point(x: plateW.value, y: plateH.value) @ 260,130",
      "plate = rectangle(corner: p0.point, opposite: p1.point) @ 480,90",
      "hCenter = point(x: inset.value, y: inset.value) @ 260,230",
      "hole = circle(centre: hCenter.point, radius: holeR.value) @ 480,230",
      "dxVec = vector(dx: spanX.value, dy: zero.value) @ 480,320",
      "holes = array(curve: hole.curve, step: dxVec.vector, count: 2) @ 690,260",
      "outPlate = draw(curve: plate.curve) @ 890,90",
      "outHoles = draw(curve: holes.curve) @ 890,260",
    ].join("\n"),
  },
  {
    id: "enclosureBox",
    titleKey: "graphRecipe.enclosureBox.title",
    descKey: "graphRecipe.enclosureBox.desc",
    code: [
      "zero = number(value: 0) @ 40,40",
      "wall = number(value: 8) @ 40,100",
      "outerL = number(value: 160) @ 40,160",
      "outerW = number(value: 100) @ 40,220",
      "outerH = number(value: 60) @ 40,280",
      "innerL = number(value: 144) @ 40,340",
      "innerW = number(value: 84) @ 40,400",
      "p0 = point(x: zero.value, y: zero.value) @ 260,80",
      "shell = box(at: p0.point, length: outerL.value, width: outerW.value, height: outerH.value) @ 480,140",
      "cavityRaw = box(at: p0.point, length: innerL.value, width: innerW.value, height: outerH.value) @ 480,280",
      "shift = vector3(dx: wall.value, dy: wall.value, dz: wall.value) @ 480,390",
      "cavity = solidMove(solid: cavityRaw.solid, by: shift.vector) @ 700,300",
      "body = boolean(a: shell.solid, b: cavity.solid, op: \"subtract\") @ 920,210",
      "out = draw(solid: body.solid) @ 1120,210",
    ].join("\n"),
  },
  {
    id: "radialRibs",
    titleKey: "graphRecipe.radialRibs.title",
    descKey: "graphRecipe.radialRibs.desc",
    code: [
      "zero = number(value: 0) @ 40,40",
      "innerR = number(value: 60) @ 40,110",
      "outerR = number(value: 220) @ 40,180",
      "stepDeg = number(value: 30) @ 40,250",
      "c = point(x: zero.value, y: zero.value) @ 250,40",
      "pA = point(x: innerR.value, y: zero.value) @ 250,120",
      "pB = point(x: outerR.value, y: zero.value) @ 250,200",
      "rib = line(start: pA.point, end: pB.point) @ 460,150",
      "degs = series(start: zero.value, step: stepDeg.value, count: 12) @ 250,280",
      "angs = angle(degrees: degs.values) @ 460,280",
      "ribs = rotate(curve: rib.curve, centre: c.point, angle: angs.angle) @ 680,200",
      "out = draw(curve: ribs.curve) @ 900,200",
    ].join("\n"),
  },
  {
    id: "attractorFacade",
    titleKey: "graphRecipe.attractorFacade.title",
    descKey: "graphRecipe.attractorFacade.desc",
    code: [
      "zero = number(value: 0) @ 40,40 [group:Grid]",
      "tx = number(value: 2200) @ 40,200 [group:Attractor]",
      "ty = number(value: 1500) @ 40,290 [group:Attractor]",
      "origin = point(x: zero.value, y: zero.value) @ 240,40 [group:Grid]",
      "focus = point(x: tx.value, y: ty.value) @ 240,235 [group:Attractor]",
      "grid = subdividePanel(corner: origin.point, width: 4800, height: 3200, cols: 6, rows: 4, gap: 35) @ 460,40 [group:Grid]",
      "att = attractor(point: grid.center, target: focus.point, minDist: 100, maxDist: 2800, minVal: 0.25, maxVal: 0.95, falloff: 1.4) @ 700,235 [group:Attractor]",
      "panels = scale(curve: grid.curve, centre: grid.center, factor: att.value) @ 940,135",
      "out = draw(curve: panels.curve) @ 1160,135",
    ].join("\n"),
  },
  {
    id: "structuralBay",
    titleKey: "graphRecipe.structuralBay.title",
    descKey: "graphRecipe.structuralBay.desc",
    code: [
      "x0 = number(value: 0) @ 40,40 [group:Structure]",
      "bayX = number(value: 6000) @ 40,130 [group:Structure]",
      "bayY = number(value: 4500) @ 40,220 [group:Structure]",
      "pA = point(x: x0.value, y: x0.value) @ 240,40 [group:Structure]",
      "pB = point(x: bayX.value, y: x0.value) @ 240,145 [group:Structure]",
      "pC = point(x: bayX.value, y: bayY.value) @ 240,250 [group:Structure]",
      "cols = bimColumnFromPoint(point: pA.point, width: 400, depth: 400, height: 3200, baseElevation: 0) @ 470,40 [group:Structure]",
      "span = line(start: pA.point, end: pB.point) @ 470,180 [group:Structure]",
      "beam = bimBeamFromCurve(curve: span.curve, width: 300, depth: 500, elevation: 3200) @ 700,180 [group:Structure]",
      "footprint = rectangle(corner: pA.point, opposite: pC.point) @ 470,360 [group:Envelope]",
      "slab = bimFloorFromCurve(curve: footprint.curve, thickness: 250, elevation: 0) @ 700,360 [group:Envelope]",
      "wall = bimWallFromCurve(curve: span.curve, height: 3200, thickness: 200, baseElevation: 0) @ 700,500 [group:Envelope]",
      "outC = draw(solid: cols.solid) @ 960,40",
      "outB = draw(solid: beam.solid) @ 960,180",
      "outS = draw(solid: slab.solid) @ 960,360",
      "outW = draw(solid: wall.solid) @ 960,500",
    ].join("\n"),
  },
  {
    id: "waffleFabrication",
    titleKey: "graphRecipe.waffleFabrication.title",
    descKey: "graphRecipe.waffleFabrication.desc",
    code: [
      "zero = number(value: 0) @ 20,40 [group:Mass]",
      "w = number(value: 600) @ 20,120 [group:Mass]",
      "d = number(value: 400) @ 20,200 [group:Mass]",
      "h = number(value: 220) @ 20,280 [group:Mass]",
      "p0 = point(x: zero.value, y: zero.value) @ 220,60 [group:Mass]",
      "p1 = point(x: w.value, y: d.value) @ 220,160 [group:Mass]",
      "base = rectangle(corner: p0.point, opposite: p1.point) @ 420,110 [group:Mass]",
      "body = extrude(curve: base.curve, height: h.value) @ 640,110 [group:Mass]",
      "ribs = ribContour(solid: body.solid, axis: \"both\", count: 4, slotDepth: 0.5, materialThickness: 12, gap: 20) @ 220,360 [group:Fab]",
      "nest = nestingPack(panels: ribs.ribs, sheetWidth: 2440, sheetHeight: 1220, spacing: 15, margin: 20, allowRotate: true) @ 480,360 [group:Fab]",
      "etch = labelEtch(panels: nest.nested, prefix: \"R\", height: 32, start: 1) @ 740,360 [group:Fab]",
      "outParts = draw(curve: nest.nested) @ 980,260",
      "outSheet = draw(curve: nest.sheets) @ 980,360",
      "outEtch = draw(curve: etch.labels) @ 980,460",
    ].join("\n"),
  },
  {
    id: "siteMassing",
    titleKey: "graphRecipe.siteMassing.title",
    descKey: "graphRecipe.siteMassing.desc",
    code: [
      "zero = number(value: 0) @ 20,40 [group:Lot]",
      "lotW = number(value: 32000) @ 20,120 [group:Lot]",
      "lotD = number(value: 24000) @ 20,200 [group:Lot]",
      "p0 = point(x: zero.value, y: zero.value) @ 220,60 [group:Lot]",
      "p1 = point(x: lotW.value, y: lotD.value) @ 220,160 [group:Lot]",
      "lot = rectangle(corner: p0.point, opposite: p1.point) @ 420,110 [group:Lot]",
      "env = setbackEnvelope(lot: lot.curve, setback: 3000, maxHeight: 21600, stepbackZ: 10800, stepback: 2500) @ 640,60 [group:Massing]",
      "stack = floorPlateStack(footprint: env.footprint, floors: 6, floorHeight: 3600, slabThickness: 250, taperPct: 12) @ 640,220 [group:Massing]",
      "carbon = embodiedCarbonKg(solids: stack.slabs, material: \"concrete\") @ 900,260 [group:Metrics]",
      "outEnv = draw(solid: env.envelope) @ 920,60",
      "outSlabs = draw(solid: stack.slabs) @ 920,160",
    ].join("\n"),
  },
  {
    id: "structuralFrame",
    titleKey: "graphRecipe.structuralFrame.title",
    descKey: "graphRecipe.structuralFrame.desc",
    code: [
      "zero = number(value: 0) @ 20,40 [group:Frame]",
      "span = number(value: 8000) @ 20,120 [group:Frame]",
      "bayD = number(value: 5000) @ 20,200 [group:Frame]",
      "p0 = point(x: zero.value, y: zero.value) @ 220,40 [group:Frame]",
      "p1 = point(x: span.value, y: zero.value) @ 220,130 [group:Frame]",
      "p2 = point(x: span.value, y: bayD.value) @ 220,220 [group:Frame]",
      "bay = rectangle(corner: p0.point, opposite: p2.point) @ 440,120 [group:Frame]",
      "sup = supportPoint(point: p0.point, fixity: \"pinned\") @ 440,280 [group:Loads]",
      "load = pointLoad(point: p1.point, fzKn: -60) @ 440,380 [group:Loads]",
      "fea = frameAnalyze(members: bay.curve, supports: sup.support, loadAt: load.at, loadKn: load.loadKn, material: \"steel\", depthMm: 300, widthMm: 150, uniformLoadKnM: 12) @ 700,140 [group:Analysis]",
      "heat = beamUtilization(members: bay.curve, utilizationPct: fea.utilizationPct, sectionMm: 180, limitPct: 100) @ 960,140 [group:Analysis]",
      "outHeat = draw(curve: heat.heatmap, solid: heat.tubes) @ 1200,140",
    ].join("\n"),
  },
] as const;

export function getGraphRecipe(id: GraphRecipeDef["id"]): GraphRecipeDef | undefined {
  return GRAPH_RECIPES.find((r) => r.id === id);
}
