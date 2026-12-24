import type { StringKey } from "../../i18n/catalog";

export interface GraphRecipeDef {
  readonly id:
    | "louverScreen"
    | "roofTruss"
    | "stairStringer"
    | "mountingPlate"
    | "enclosureBox"
    | "radialRibs";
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
] as const;

export function getGraphRecipe(id: GraphRecipeDef["id"]): GraphRecipeDef | undefined {
  return GRAPH_RECIPES.find((r) => r.id === id);
}
