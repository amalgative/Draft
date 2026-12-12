import { describe, expect, it } from "vitest";
import {
  BY_BLOCK,
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  entityBounds,
  type BlockRefEntity,
  type Entity,
  type EntityId,
} from "./entity";
import { makeBlockRefFields, type BlockDefinition } from "./block";
import {
  drawnBlockParts,
  flattenBlockRef,
  isSimilarity,
  placedExactly,
  transformEntityParts,
} from "./blockGeometry";
import { resolveAppearance, resolveOwners } from "./appearance";
import { effectiveTextStyle, defaultTextStyles } from "./textStyle";
import { applyToPoint, compose, fromTRS, type Mat } from "../geometry/mat";
import { ellipsePointAt } from "../geometry/ellipse";
import { makeLayer, type Layer } from "./layer";
import { characteristicPoints, DEFAULT_SNAPS } from "../snap/snap";
import { pt, type Point } from "../geometry/vec";

/**
 * §7.4's block reference under a NON-UNIFORM scale, per entity type, and its
 * layer-0 and ByBlock rules — the model half of `blockRefPaint.test.ts`.
 *
 * ⚠⚠ **Every map here is a genuine STRETCH, and most are also turned and
 * shifted**, because a uniform scale is the one input where the old
 * decomposition (`Math.hypot` as a uniform factor) and the right answer agree.
 * The expected values are computed from the MAP — a point on the source pushed
 * through `applyToPoint` — never from the code under test, so a wrong per-type
 * rule cannot agree with itself.
 */

/** A deterministic stream, so a failure names the same case on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** A battery of stretched, turned, shifted maps — mirrored ones included. */
function maps(count = 40): Mat[] {
  const r = rng(7);
  const out: Mat[] = [];
  for (let i = 0; i < count; i++) {
    const sx = (0.3 + 3 * r()) * (r() < 0.2 ? -1 : 1);
    const sy = 0.3 + 3 * r();
    out.push(fromTRS(pt(20 * r() - 10, 20 * r() - 10), 2 * Math.PI * r(), { x: sx, y: sy }));
  }
  // ⚠ And a composed one: a turned child inside a stretched parent — a SHEAR.
  out.push(compose(fromTRS(pt(1, 1), Math.PI / 6, 1), fromTRS(pt(3, -2), 0.3, { x: 2, y: 1 })));
  return out;
}

const near = (p: Point, q: Point, scale = 1) =>
  Math.hypot(p.x - q.x, p.y - q.y) <= 1e-9 * Math.max(1, scale, Math.hypot(q.x, q.y));

describe("the per-type maths is the MAP's, point for point", () => {
  it("⚠⚠ a circle becomes an ELLIPSE whose every point is the circle's point, mapped", () => {
    const c = makeCircle("c" as EntityId, pt(2, -1), 1.5, "0");
    for (const m of maps()) {
      const parts = transformEntityParts(c, m);
      expect(parts).toHaveLength(1);
      const e = parts[0];
      // ⚠ Non-vacuity: no map in the battery is a similarity, so every one of
      // them has to take the ellipse path.
      expect(isSimilarity({ ...m, e: 0, f: 0 })).toBe(false);
      expect(e.type).toBe("ellipse");
      if (e.type !== "ellipse") continue;
      // Every mapped circle point lies ON the ellipse: its implicit equation in
      // the ellipse's own frame is 1.
      const a = Math.hypot(e.major.x, e.major.y);
      const b = a * e.ratio;
      const u = { x: e.major.x / a, y: e.major.y / a };
      for (let k = 0; k < 12; k++) {
        const t = (k / 12) * 2 * Math.PI;
        const q = applyToPoint(m, pt(2 + 1.5 * Math.cos(t), -1 + 1.5 * Math.sin(t)));
        const d = { x: q.x - e.center.x, y: q.y - e.center.y };
        const x = d.x * u.x + d.y * u.y;
        const y = -d.x * u.y + d.y * u.x;
        expect((x / a) ** 2 + (y / b) ** 2).toBeCloseTo(1, 9);
      }
    }
  });

  it("⚠⚠ an arc becomes an elliptical ARC with the mapped ENDPOINTS, sweeping through the mapped MIDPOINT", () => {
    const arc = makeArc("a" as EntityId, { center: pt(1, 2), radius: 2, startAngle: 0.3, endAngle: 2.1 }, "0");
    const on = (t: number) => pt(1 + 2 * Math.cos(t), 2 + 2 * Math.sin(t));
    for (const m of maps()) {
      const [e] = transformEntityParts(arc, m);
      if (e.type !== "ellipse") continue; // a similarity keeps it an arc — covered elsewhere
      const s = ellipsePointAt(e, e.startParam!);
      const t = ellipsePointAt(e, e.endParam!);
      const [a, b] = [applyToPoint(m, on(0.3)), applyToPoint(m, on(2.1))];
      // ⚠ A reflection reverses the sweep, so the ends may swap — the CCW rule.
      expect((near(s, a, 10) && near(t, b, 10)) || (near(s, b, 10) && near(t, a, 10))).toBe(true);
      // The mapped midpoint is on the drawn side, not the complementary arc.
      const mid = applyToPoint(m, on(1.2));
      let sweep = e.endParam! - e.startParam!;
      while (sweep <= 0) sweep += 2 * Math.PI;
      let best = Infinity;
      for (let k = 0; k <= 400; k++) {
        const q = ellipsePointAt(e, e.startParam! + (sweep * k) / 400);
        best = Math.min(best, Math.hypot(q.x - mid.x, q.y - mid.y));
      }
      expect(best).toBeLessThan(0.05);
    }
  });

  it("⚠ a polyline's ARC span is split out as an elliptical arc, its straight runs stay polylines, and the chain is continuous", () => {
    const pl = makePolyline(
      "p" as EntityId,
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 4, y: 0, bulge: 0.5 },
        { x: 8, y: 0, bulge: 0 },
        { x: 8, y: 2, bulge: 0 },
      ],
      false,
      "0",
    );
    const m = fromTRS(pt(3, -2), 0.35, { x: 2, y: 1 });
    const parts = transformEntityParts(pl, m);
    expect(parts.map((p) => p.type)).toEqual(["polyline", "ellipse", "polyline"]);
    const [a, e, b] = parts;
    if (a.type !== "polyline" || e.type !== "ellipse" || b.type !== "polyline") throw new Error("types");
    // Continuity: each piece starts where the last ended, at the MAPPED vertex.
    expect(near(a.vertices[1], applyToPoint(m, pt(4, 0)))).toBe(true);
    const ends = [ellipsePointAt(e, e.startParam!), ellipsePointAt(e, e.endParam!)];
    expect(ends.some((q) => near(q, applyToPoint(m, pt(4, 0)), 10))).toBe(true);
    expect(ends.some((q) => near(q, applyToPoint(m, pt(8, 0)), 10))).toBe(true);
    expect(near(b.vertices[0], applyToPoint(m, pt(8, 0)))).toBe(true);
  });

  it("⚠ a WIDE bulged polyline stays ONE polyline — its width would fall off split arcs", () => {
    const pl = { ...makePolyline("p" as EntityId, [{ x: 0, y: 0, bulge: 1 }, { x: 4, y: 0, bulge: 0 }], false, "0"), width: 0.5 };
    const parts = transformEntityParts(pl, fromTRS(pt(0, 0), 0, { x: 2, y: 1 }));
    expect(parts).toHaveLength(1);
    expect(parts[0].type).toBe("polyline");
    // √det: an area-preserving width, since a stretch has no single factor.
    expect((parts[0] as { width?: number }).width).toBeCloseTo(0.5 * Math.SQRT2, 12);
  });

  it("⚠⚠ a TEXT's frame is the MAPPED frame: its baseline and up-stroke land where the map sends them", () => {
    // The glyph frame Draft draws (`effectiveTextStyle`, `textRenderer`): one
    // text-height along the baseline is `h·w·x̂`, one up is `h·(w·tanφ·x̂ + ŷ)`.
    const frame = (t: Extract<Entity, { type: "text" }>) => {
      const s = effectiveTextStyle(defaultTextStyles()[0], t);
      const x = pt(Math.cos(t.rotation), Math.sin(t.rotation));
      const y = pt(-x.y, x.x);
      const tan = Math.tan((s.obliqueAngle * Math.PI) / 180);
      return {
        along: pt(t.height * s.widthFactor * x.x, t.height * s.widthFactor * x.y),
        up: pt(t.height * (s.widthFactor * tan * x.x + y.x), t.height * (s.widthFactor * tan * x.y + y.y)),
      };
    };
    const t0 = { ...makeText("t" as EntityId, pt(1, 1), "AB", 2, "0"), rotation: 0.4 };
    for (const m of maps()) {
      if (m.a * m.d - m.b * m.c < 0) continue; // a mirror keeps text readable — `mirrorEntity`'s rule, not a frame map
      const [t] = transformEntityParts(t0, m);
      if (t.type !== "text") throw new Error("text");
      const want = frame(t0);
      const lin = (v: Point) => pt(v.x * m.a + v.y * m.c, v.x * m.b + v.y * m.d);
      const got = frame(t);
      expect(near(got.along, lin(want.along), 10)).toBe(true);
      expect(near(got.up, lin(want.up), 10)).toBe(true);
      expect(near(t.at, applyToPoint(m, t0.at), 10)).toBe(true);
    }
  });

  it("⚠ a stretch that composes back to 1 leaves NO field — the fields stay sparse", () => {
    const t0 = makeText("t" as EntityId, pt(0, 0), "AB", 1, "0");
    const [wide] = transformEntityParts(t0, fromTRS(pt(0, 0), 0, { x: 2, y: 1 }));
    const [back] = transformEntityParts(wide, fromTRS(pt(0, 0), 0, { x: 0.5, y: 1 }));
    expect("stretch" in back || "lean" in back).toBe(false);
  });
});

describe("a NESTED reference under a stretch", () => {
  const leaf: BlockDefinition = {
    id: "SQ",
    name: "SQ",
    basePoint: pt(0, 0),
    entities: [makeLine("l" as EntityId, pt(0, 0), pt(10, 0), "0")],
  };
  const lookup = (id: string) => (id === "SQ" ? leaf : undefined);
  const ref = (rotation: number): BlockRefEntity =>
    ({ id: "n", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("SQ", pt(1, 1), { rotation }) }) as BlockRefEntity;
  const stretch = fromTRS(pt(3, -2), 0.35, { x: 2, y: 1 });

  it("⚠ square to the stretch, it stays a REFERENCE with per-axis scale — what EXPLODE keeps", () => {
    const parts = transformEntityParts(ref(Math.PI / 2), stretch, lookup);
    expect(parts.map((p) => p.type)).toEqual(["blockref"]);
    const placed = parts[0] as BlockRefEntity;
    // Its line lands where the composed map sends it.
    const [l] = flattenBlockRef(placed, lookup);
    if (l.type !== "line") throw new Error("line");
    const m = compose(fromTRS(pt(1, 1), Math.PI / 2, 1), stretch);
    expect(near(l.b, applyToPoint(m, pt(10, 0)), 10)).toBe(true);
  });

  it("⚠⚠ turned 30° inside it — a SHEAR — it is EXPANDED, and the line is exact", () => {
    const parts = transformEntityParts(ref(Math.PI / 6), stretch, lookup);
    expect(parts.map((p) => p.type)).toEqual(["line"]);
    const l = parts[0];
    if (l.type !== "line") throw new Error("line");
    const m = compose(fromTRS(pt(1, 1), Math.PI / 6, 1), stretch);
    expect(near(l.a, applyToPoint(m, pt(0, 0)), 10)).toBe(true);
    expect(near(l.b, applyToPoint(m, pt(10, 0)), 10)).toBe(true);
    // ⚠ The re-decomposed answer ezdxf 1.4.4 gives is 20 long here; the map's is 18.03.
    expect(Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y)).toBeCloseTo(Math.hypot(2 * 10 * Math.cos(Math.PI / 6), 10 * Math.sin(Math.PI / 6)), 9);
  });
});

describe("placedExactly names what a stretch approximates, and nothing else", () => {
  const stretch = fromTRS(pt(0, 0), 0.2, { x: 2, y: 1 });
  const uniform = fromTRS(pt(0, 0), 0.2, 2);
  const mirror = fromTRS(pt(0, 0), 0.2, { x: -2, y: 2 });
  const region = {
    id: "r",
    type: "region",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    loops: [[{ x: -1, y: 0, bulge: 1 }, { x: 1, y: 0, bulge: 1 }]],
  } as Entity;
  const cases: [string, Entity, boolean][] = [
    ["circle", makeCircle("c" as EntityId, pt(0, 0), 1, "0"), true],
    ["text", makeText("t" as EntityId, pt(0, 0), "A", 1, "0"), true],
    ["bulged region", region, false],
    ["wide polyline", { ...makePolyline("p" as EntityId, [{ x: 0, y: 0, bulge: 0 }, { x: 1, y: 0, bulge: 0 }], false, "0"), width: 1 }, false],
    ["held-tangent spline", { id: "s", type: "spline", layerId: "0", ...DEFAULT_APPEARANCE, points: [pt(0, 0), pt(1, 1), pt(2, 0)], closed: false, startTangent: 0 } as Entity, false],
  ];
  for (const [name, e, exact] of cases) {
    it(`${name}: ${exact ? "exact" : "APPROXIMATE"} under a stretch, exact under a similarity or a mirror`, () => {
      expect(placedExactly(e, stretch)).toBe(exact);
      expect(placedExactly(e, uniform)).toBe(true);
      expect(placedExactly(e, mirror)).toBe(true);
    });
  }
});

describe("§7.4's LAYER-0 rule and ByBlock, in the walk", () => {
  const layers: Layer[] = [
    { ...makeLayer("0"), color: "#d8dce3" },
    makeLayer("RED", "#ff0000"),
    makeLayer("OWN", "#0000ff"),
  ];
  const layerOf = (id: string) => layers.find((l) => l.id === id);
  const inner: BlockDefinition = {
    id: "IN",
    name: "IN",
    basePoint: pt(0, 0),
    entities: [
      makeLine("zero" as EntityId, pt(0, 0), pt(1, 0), "0"),
      { ...makeLine("bb" as EntityId, pt(0, 1), pt(1, 1), "OWN"), color: BY_BLOCK } as Entity,
    ],
  };
  const outer: BlockDefinition = {
    id: "OUT",
    name: "OUT",
    basePoint: pt(0, 0),
    entities: [{ id: "n", layerId: "0", ...DEFAULT_APPEARANCE, color: "#ff00ff", ...makeBlockRefFields("IN", pt(0, 0)) } as Entity],
  };
  const lookup = (id: string) => (id === "IN" ? inner : id === "OUT" ? outer : undefined);
  const top = { id: "r", layerId: "RED", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("OUT", pt(0, 0)) } as BlockRefEntity;

  it("⚠⚠ a layer-0 part two levels down is drawn ON the outer reference's layer", () => {
    const parts = flattenBlockRef(top, lookup);
    expect(parts.map((p) => p.layerId)).toEqual(["RED", "OWN"]);
  });

  it("⚠ a reference on layer 0 leaves its layer-0 parts on layer 0", () => {
    const onZero = { ...top, layerId: "0" };
    expect(flattenBlockRef(onZero, lookup).map((p) => p.layerId)).toEqual(["0", "OWN"]);
  });

  it("⚠⚠ ByBlock resolves through the INNER reference, and the owners say which", () => {
    const parts = drawnBlockParts(top, lookup);
    expect(parts.map((p) => p.owners.map((o) => o.id))).toEqual([["r", "n"], ["r", "n"]]);
    const defaults = { color: "#ffffff", lineweight: 0.25 };
    const colours = parts.map(({ part, owners }) =>
      resolveAppearance(part, layerOf(part.layerId), defaults, resolveOwners(owners, layerOf, defaults)).color,
    );
    expect(colours).toEqual(["#ff0000", "#ff00ff"]);
  });

  it("⚠ ByBlock inside a ByBlock reference reaches the outer one", () => {
    const blockInner = { ...outer, entities: [{ ...outer.entities[0], color: BY_BLOCK } as Entity] };
    const lk = (id: string) => (id === "IN" ? inner : id === "OUT" ? blockInner : undefined);
    const parts = drawnBlockParts({ ...top, color: "#00ff00" }, lk);
    const defaults = { color: "#ffffff", lineweight: 0.25 };
    const bb = parts[1];
    expect(resolveAppearance(bb.part, layerOf(bb.part.layerId), defaults, resolveOwners(bb.owners, layerOf, defaults)).color).toBe("#00ff00");
  });
});

it("⚠⚠ SNAPPING offers the stretched circle's quadrants — not the old square's", () => {
  // `snap.ts` had a walk of its own that placed `def.entities` by the uniform
  // decomposition; it goes through `flattenBlockRef` now, so a marker lands on
  // what is drawn. {x:2, y:1} at (5, 5): quadrants at (7, 5) and (5, 6).
  const def: BlockDefinition = { id: "C", name: "C", basePoint: pt(0, 0), entities: [makeCircle("c" as EntityId, pt(0, 0), 1, "0")] };
  const r = { id: "r", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("C", pt(5, 5), { scale: { x: 2, y: 1 } }) } as BlockRefEntity;
  const quads = characteristicPoints(r, { ...DEFAULT_SNAPS, quadrant: true }, () => def)
    .filter((c) => c.kind === "quadrant")
    .map((c) => `${+c.point.x.toFixed(9)},${+c.point.y.toFixed(9)}`)
    .sort();
  expect(quads).toEqual(["3,5", "5,4", "5,6", "7,5"]);
});

it("⚠ a HATCH under a stretch: its loops map exactly, its pattern turns with the x-axis and scales by √det", () => {
  const hatch = {
    id: "h",
    type: "hatch",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    patternName: "ANSI31",
    patternScale: 1,
    patternAngle: 0,
    patternOrigin: pt(0, 0),
    islandMode: "normal",
    boundaryIds: [],
    loops: [[pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 1)]],
  } as unknown as Entity;
  const m = fromTRS(pt(3, 4), Math.PI / 6, { x: 2, y: 1 });
  const [h] = transformEntityParts(hatch, m);
  if (h.type !== "hatch") throw new Error("hatch");
  expect(near(h.loops[0][2], applyToPoint(m, pt(1, 1)))).toBe(true);
  expect(h.patternAngle).toBeCloseTo(Math.PI / 6, 12);
  expect(h.patternScale).toBeCloseTo(Math.SQRT2, 12);
});

it("the bounds of a stretched circle are the ellipse's, not the old square's", () => {
  const def: BlockDefinition = { id: "C", name: "C", basePoint: pt(0, 0), entities: [makeCircle("c" as EntityId, pt(0, 0), 1, "0")] };
  const r = { id: "r", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("C", pt(5, 5), { scale: { x: 2, y: 1 } }) } as BlockRefEntity;
  const b = entityBounds(flattenBlockRef(r, () => def)[0]);
  expect(b.maxX - b.minX).toBeCloseTo(4, 12);
  expect(b.maxY - b.minY).toBeCloseTo(2, 12);
});
