import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, gripPoints, type DimensionEntity, type Entity } from "../scene/entity";
import { makeDimensionFields, type DimType } from "../scene/dimension";
import { applyGripStretch, gripRoles } from "../geometry/gripEdit";
import { mirrorEntity } from "../geometry/transform";
import { dimensionGeometry, measurementKind } from "./geometry";
import { exportDxf } from "../export/dxf";
import { importDxf } from "../../io/dxfImport";
import { dwgDimensionEntity } from "../../io/dwgImport";
import type { DwgDimension } from "../../io/convert/dwg";
import { pt, type Point } from "../geometry/vec";

/**
 * A dimension's grips (spec.md §6.11, §8.5) — reported 2026-10-30: *"when you
 * select a dimension it only has the height grip. there should be 2 for the two
 * width points, 2 for the height that are locked to each other, 1 for the dim
 * text."*
 *
 * ⚠ Through a real `Drawing`, so the text grip is where the text is DRAWN — the
 * position the recompute caches (`cachedTextAt`) — and not merely where the
 * headless fallback would put it.
 */

let ids = 0;
function placed(
  dimType: DimType,
  o1: Point,
  o2: Point,
  linePoint: Point,
  opts: Parameters<typeof makeDimensionFields>[4] = {},
): { drawing: Drawing; dim: DimensionEntity } {
  const drawing = new Drawing("d", "D");
  const id = `dim${++ids}`;
  drawing.add({
    id,
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields(dimType, o1, o2, linePoint, opts),
  } as Entity);
  return { drawing, dim: drawing.get(id) as DimensionEntity };
}

/** Commit an edit the way a grip drag does, and read back what the drawing holds. */
function commit(drawing: Drawing, e: Entity | null): DimensionEntity {
  expect(e, "the drag was refused").not.toBeNull();
  drawing.replace(e!);
  return drawing.get(e!.id) as DimensionEntity;
}

function drawn(drawing: Drawing, d: DimensionEntity) {
  const style = drawing.dimStyleFor(d);
  return dimensionGeometry(d, style, drawing.formatMeasurement(d.measurement, style, measurementKind(d)))!;
}

const near = (a: Point, b: Point, tol = 1e-9) =>
  Math.hypot(a.x - b.x, a.y - b.y) <= tol;

describe("a LINEAR dimension has the five grips a drafter reaches for", () => {
  it("the two measured points, the two ends of the dimension line, and the text", () => {
    const { dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" });
    const g = gripPoints(dim);
    expect(g).toHaveLength(5);
    expect(g[0]).toEqual(pt(0, 0));
    expect(g[1]).toEqual(pt(40, 0));
    // ⛔ The line ENDS — where the extension lines meet the dimension line —
    // and not the placement click, which landed at x = 17.
    expect(g[2]).toEqual(pt(0, 10));
    expect(g[3]).toEqual(pt(40, 10));
    expect(gripRoles(dim)).toEqual(["endpoint", "endpoint", "dimensionLine", "dimensionLine", "dimensionText"]);
  });

  it("the text grip is on the TEXT — over the middle of the line, above it — not on the line", () => {
    const { drawing, dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" });
    const text = gripPoints(dim)[4];
    const style = drawing.dimStyleFor(dim);
    expect(text.x).toBeCloseTo(20, 9);
    // The default style sets the text ABOVE the line by its gap; its middle is
    // half a text height higher again.
    expect(text.y).toBeGreaterThan(10 + style.textGap);
    expect(text.y).toBeLessThan(10 + style.textGap + style.textHeight * 1.5);
  });
});

describe("the two line-end grips are ONE parameter", () => {
  for (const index of [2, 3]) {
    it(`dragging end ${index - 1} moves the whole line, and the other end comes with it`, () => {
      const { drawing, dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" });
      const after = commit(drawing, applyGripStretch(dim, index, pt(index === 2 ? 3 : 44, 25)));
      const g = gripPoints(after);
      expect(g[2]).toEqual(pt(0, 25));
      expect(g[3]).toEqual(pt(40, 25));
      // The measured points and the number are untouched.
      expect(g[0]).toEqual(pt(0, 0));
      expect(g[1]).toEqual(pt(40, 0));
      expect(after.measurement).toBe(40);
      // ⚠ The ALONG-the-line part of the drag is not the line's to take: the
      // ends stay where the extension lines are.
      expect(after.textAlong).toBeUndefined();
    });
  }

  it("an ALIGNED dimension's line moves across its own direction", () => {
    const { drawing, dim } = placed("aligned", pt(0, 0), pt(30, 40), pt(-8, 6));
    const [, , e1] = gripPoints(dim);
    // Five more across the line (its normal is (-0.8, 0.6)), and some along it.
    const to = { x: e1.x - 4 + 3, y: e1.y + 3 + 4 };
    const after = commit(drawing, applyGripStretch(dim, 2, to));
    const g = gripPoints(after);
    expect(near(g[2], { x: -8 - 4, y: 6 + 3 })).toBe(true);
    expect(near(g[3], { x: 30 - 8 - 4, y: 40 + 6 + 3 })).toBe(true);
    expect(after.measurement).toBeCloseTo(50, 9);
  });
});

describe("the measured-point grips re-measure", () => {
  it("dragging the second width point to x = 55 measures 55, and detaches that end", () => {
    const { drawing, dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), {
      axis: "horizontal",
      ref2: { entityId: "gone", gripIndex: 0 },
    });
    const after = commit(drawing, applyGripStretch(dim, 1, pt(55, 3)));
    expect(after.origin2).toEqual(pt(55, 3));
    expect(after.ref2).toBeUndefined();
    expect(after.measurement).toBe(55);
    // The line ends follow the new point; the line stays where it was.
    expect(gripPoints(after)[3]).toEqual(pt(55, 10));
  });
});

describe("the TEXT grip moves the text — along the line, and the line with it", () => {
  it("dragged along the line, the label goes where it is dropped and the line stays", () => {
    const { drawing, dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" });
    const from = gripPoints(dim)[4];
    const after = commit(drawing, applyGripStretch(dim, 4, { x: 30, y: from.y }));
    expect(after.textAlong).toBeCloseTo(0.75, 9);
    expect(after.linePoint.y).toBe(10);
    // ⚠ Through the DRAWING: the text is drawn at x = 30 and its grip is there.
    expect(drawn(drawing, after).text.at.x).toBeCloseTo(30, 9);
    expect(gripPoints(after)[4].x).toBeCloseTo(30, 9);
    expect(gripPoints(after)[4].y).toBeCloseTo(from.y, 9);
  });

  it("dragged OFF the line, the dimension line comes with it (the reference application's default)", () => {
    const { drawing, dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" });
    const from = gripPoints(dim)[4];
    const after = commit(drawing, applyGripStretch(dim, 4, { x: from.x, y: from.y + 5 }));
    expect(after.linePoint.y).toBeCloseTo(15, 9);
    expect(near(gripPoints(after)[2], pt(0, 15))).toBe(true);
    // The grip lands exactly where it was dropped, so the drag is direct.
    expect(near(gripPoints(after)[4], { x: from.x, y: from.y + 5 })).toBe(true);
    expect(after.measurement).toBe(40);
  });

  it("dragged PAST an extension line, the dimension line is drawn out to reach it", () => {
    const { drawing, dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" });
    const from = gripPoints(dim)[4];
    const after = commit(drawing, applyGripStretch(dim, 4, { x: 60, y: from.y }));
    expect(after.textAlong).toBeCloseTo(1.5, 9);
    const g = drawn(drawing, after);
    expect(g.text.at.x).toBeCloseTo(60, 9);
    const reach = Math.max(...g.dimLine.flatMap(([a, b]) => [a.x, b.x]));
    // Under the whole label: past its middle.
    expect(reach).toBeGreaterThan(60);
  });

  it("a moved label survives a MOVE of the dimension — it is a fraction of the line, not a point", () => {
    const { drawing, dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" });
    const from = gripPoints(dim)[4];
    const placedText = commit(drawing, applyGripStretch(dim, 4, { x: 10, y: from.y }));
    // The move grip of a whole dimension: drag the measured points by stretching
    // both — the same as MOVE, through the entity's own translate.
    const moved = commit(drawing, { ...placedText, origin1: pt(100, 0), origin2: pt(140, 0), linePoint: pt(117, 10) });
    expect(drawn(drawing, moved).text.at.x).toBeCloseTo(110, 9);
  });
});

describe("the other kinds' grips", () => {
  it("ANGULAR: both leg points, the vertex, the arc, the text", () => {
    const { drawing, dim } = placed("angular", pt(10, 0), pt(0, 10), pt(7.0710678118654755, 7.0710678118654755), {
      vertex: pt(0, 0),
    });
    const g = gripPoints(dim);
    expect(g).toHaveLength(5);
    expect(gripRoles(dim)).toEqual(["endpoint", "endpoint", "endpoint", "dimensionLine", "dimensionText"]);
    expect(g[2]).toEqual(pt(0, 0));
    // The arc grip moves the arc out to radius 20, and keeps the sweep.
    const out = commit(drawing, applyGripStretch(dim, 3, pt(20 / Math.SQRT2, 20 / Math.SQRT2)));
    expect(Math.hypot(out.linePoint.x, out.linePoint.y)).toBeCloseTo(20, 9);
    expect(out.measurement).toBeCloseTo(Math.PI / 2, 12);
    // The text grip slides the label round to a quarter of the sweep.
    const text = gripPoints(out)[4];
    const r = Math.hypot(text.x, text.y);
    const quarter = (Math.PI / 2) * 0.25;
    const after = commit(drawing, applyGripStretch(out, 4, pt(r * Math.cos(quarter), r * Math.sin(quarter))));
    expect(after.textAlong).toBeCloseTo(0.25, 9);
    expect(after.measurement).toBeCloseTo(Math.PI / 2, 12);
    const at = drawn(drawing, after).text.at;
    expect(Math.atan2(at.y, at.x)).toBeCloseTo(quarter, 9);
  });

  it("ANGULAR text moved, then MIRRORED: it stays at the same place on the mirrored arc", () => {
    const { drawing, dim } = placed("angular", pt(10, 0), pt(0, 10), pt(7, 7), { vertex: pt(0, 0) });
    const withText = commit(drawing, { ...dim, textAlong: 0.25 });
    const before = drawn(drawing, withText).text.at;
    const mirrored = commit(drawing, mirrorEntity(withText, pt(0, 0), pt(0, 1)));
    const after = drawn(drawing, mirrored).text.at;
    expect(after.x).toBeCloseTo(-before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it("RADIUS: the arrowhead on the curve, and the text", () => {
    const { drawing, dim } = placed("radial", pt(10, 0), pt(10, 0), pt(20, 0), { vertex: pt(0, 0) });
    const g = gripPoints(dim);
    expect(g).toHaveLength(2);
    expect(g[0]).toEqual(pt(10, 0));
    expect(gripRoles(dim)).toEqual(["dimensionLine", "dimensionText"]);
    // The curve grip turns the dimension round the centre; the radius holds.
    const turned = commit(drawing, applyGripStretch(dim, 0, pt(0, 3)));
    expect(near(gripPoints(turned)[0], pt(0, 10))).toBe(true);
    expect(near(turned.linePoint, pt(0, 20))).toBe(true);
    expect(turned.measurement).toBeCloseTo(10, 12);
    // The text grip carries the label (the placement point) by the drag.
    const t = gripPoints(turned)[1];
    const moved = commit(drawing, applyGripStretch(turned, 1, { x: t.x + 4, y: t.y + 2 }));
    expect(near(moved.linePoint, pt(4, 22))).toBe(true);
  });

  it("DIAMETER: the same two", () => {
    const { dim } = placed("diameter", pt(10, 0), pt(10, 0), pt(20, 0), { vertex: pt(0, 0) });
    expect(gripPoints(dim)).toHaveLength(2);
    expect(gripRoles(dim)).toEqual(["dimensionLine", "dimensionText"]);
  });

  it("ORDINATE: the feature point, the leader end, the text", () => {
    const { drawing, dim } = placed("ordinate", pt(12, 5), pt(0, 0), pt(12, 20), { axis: "horizontal" });
    const g = gripPoints(dim);
    expect(g).toHaveLength(3);
    expect(g[0]).toEqual(pt(12, 5));
    expect(g[1]).toEqual(pt(12, 20));
    expect(gripRoles(dim)).toEqual(["endpoint", "dimensionLine", "dimensionText"]);
    const feature = commit(drawing, applyGripStretch(dim, 0, pt(15, 5)));
    expect(feature.measurement).toBe(15);
    const end = commit(drawing, applyGripStretch(feature, 1, pt(15, 30)));
    expect(end.linePoint).toEqual(pt(15, 30));
    const t = gripPoints(end)[2];
    const text = commit(drawing, applyGripStretch(end, 2, { x: t.x, y: t.y + 3 }));
    expect(text.linePoint).toEqual(pt(15, 33));
  });

  it("the kinds not reshaped here keep their three stored points", () => {
    const { dim } = placed("leader", pt(0, 0), pt(5, 5), pt(10, 5), { textOverride: "NOTE" });
    expect(gripPoints(dim)).toEqual([pt(0, 0), pt(5, 5), pt(10, 5)]);
    expect(gripRoles(dim)).toEqual(["endpoint", "endpoint", "vertex"]);
  });
});

describe("every kind: a role for every grip, and every grip drags", () => {
  const specimens: [string, () => DimensionEntity][] = [
    ["linear", () => placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" }).dim],
    ["aligned", () => placed("aligned", pt(0, 0), pt(30, 40), pt(-8, 6)).dim],
    ["angular", () => placed("angular", pt(10, 0), pt(0, 10), pt(7, 7), { vertex: pt(0, 0) }).dim],
    ["arclength", () => placed("arclength", pt(10, 0), pt(0, 10), pt(9, 9), { vertex: pt(0, 0) }).dim],
    ["radial", () => placed("radial", pt(10, 0), pt(10, 0), pt(20, 0), { vertex: pt(0, 0) }).dim],
    ["diameter", () => placed("diameter", pt(10, 0), pt(10, 0), pt(5, 0), { vertex: pt(0, 0) }).dim],
    ["ordinate", () => placed("ordinate", pt(12, 5), pt(0, 0), pt(12, 20), { axis: "horizontal" }).dim],
  ];
  for (const [kind, make] of specimens) {
    it(kind, () => {
      const dim = make();
      const points = gripPoints(dim);
      expect(points.length).toBeGreaterThan(1);
      expect(gripRoles(dim)).toHaveLength(points.length);
      points.forEach((p, i) => {
        const moved = applyGripStretch(dim, i, { x: p.x + 0.25, y: p.y + 0.5 });
        expect(moved, `grip ${i} of a ${kind} answered nothing`).not.toBeNull();
      });
    });
  }
});

describe("a moved label round-trips through DXF as group 11", () => {
  function roundTrip(textAlong: number | undefined): DimensionEntity {
    const { drawing, dim } = placed("linear", pt(0, 0), pt(40, 0), pt(17, 10), { axis: "horizontal" });
    if (textAlong !== undefined) commit(drawing, { ...dim, textAlong });
    let n = 0;
    const back = importDxf(exportDxf(drawing).text, () => `r${++n}`);
    const dims = back.entities.filter((e): e is DimensionEntity => e.type === "dimension");
    expect(dims).toHaveLength(1);
    return dims[0];
  }

  it("moved to a quarter of the line, it comes back at a quarter", () => {
    expect(roundTrip(0.25).textAlong).toBeCloseTo(0.25, 9);
  });

  it("past the second extension line, it comes back past it", () => {
    expect(roundTrip(1.4).textAlong).toBeCloseTo(1.4, 9);
  });

  it("⚠ text the style placed comes back placed by the style — not frozen", () => {
    expect(roundTrip(undefined).textAlong).toBeUndefined();
  });
});

describe("the DWG reader takes the same moved label, by its own flag", () => {
  const record = (flags: number, textMidpoint: [number, number]) =>
    ({
      first: [0, 0, 0],
      second: [100, 0, 0],
      definition: [100, 10, 0],
      rotation: 0,
      measurement: 100,
      userText: "",
      textMidpoint,
      flags,
    }) as unknown as DwgDimension;
  const read = (flags: number, at: [number, number]) =>
    dwgDimensionEntity(record(flags, at), false, "0", () => "d1") as DimensionEntity;

  it("`Flags 1` bit 0 CLEAR is a user-positioned text: its station is the label's", () => {
    expect(read(0, [25, 12]).textAlong).toBeCloseTo(0.25, 12);
  });

  it("bit 0 SET is the style's text, wherever its midpoint says", () => {
    expect(read(1, [25, 12]).textAlong).toBeUndefined();
  });

  it("a user-positioned text at the MIDDLE is not a moved one", () => {
    expect(read(0, [50, 12]).textAlong).toBeUndefined();
  });
});
