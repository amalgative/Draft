import { describe, it, expect } from "vitest";
import { DEFAULT_APPEARANCE, type SolidEntity } from "./entity";
import { massPropertiesOf, solidMassProperties, regionMassPropertiesOf } from "./massProperties";
import { regionNetArea } from "./regionArea";
import { geometricCentreOf } from "../geometry/centroid";
import type { PolyVertex, RegionEntity } from "./entity";

/**
 * §6.12's MASSPROP, checked against bodies whose properties are known by hand
 * rather than by running the code and recording what it said.
 *
 * ⚠ A measurement test that asserts the output of the thing it measures is a
 * change detector wearing a lab coat. Every figure below is arithmetic done from
 * the primitive's own parameters — a 4×4×4 box has volume 64 and surface area
 * 96 whatever this module thinks.
 */

const box = (over: Partial<SolidEntity> = {}): SolidEntity => ({
  id: "B",
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: { x: 0, y: 0 },
  rotation: 0,
  primitive: { kind: "box", length: 4, width: 4, height: 4 },
  ...over,
});

describe("solidMassProperties", () => {
  it("measures a box a drafter could check by hand", () => {
    const m = solidMassProperties(box());
    expect(m.volume).toBeCloseTo(64, 6);
    expect(m.surfaceArea).toBeCloseTo(96, 6);
    expect(m.count).toBe(1);
  });

  it("puts the centroid at the centre of volume, not at the base point", () => {
    // `at` is a corner-or-centre convention the primitive owns; what matters is
    // that the centroid sits half a height up, because that is the fact a
    // drafter is asking for and the one an origin-relative integral gets wrong.
    const m = solidMassProperties(box());
    const midZ = (m.min.z + m.max.z) / 2;
    expect(m.centroid.z).toBeCloseTo(midZ, 6);
    expect(m.centroid.x).toBeCloseTo((m.min.x + m.max.x) / 2, 6);
    expect(m.centroid.y).toBeCloseTo((m.min.y + m.max.y) / 2, 6);
  });

  it("⚠ is independent of where the origin is — the integral's own invariant", () => {
    // The divergence theorem takes the origin as every tetrahedron's apex, so a
    // body far from it accumulates enormous signed terms that must cancel. This
    // is the check that says they do; without it a sign error hides at (0,0).
    const near = solidMassProperties(box({ at: { x: 0, y: 0 } }));
    const far = solidMassProperties(box({ at: { x: 10_000, y: -7_500 } }));
    expect(far.volume).toBeCloseTo(near.volume, 6);
    expect(far.surfaceArea).toBeCloseTo(near.surfaceArea, 6);
    // and the centroid MOVES with the body, by exactly the offset
    expect(far.centroid.x - near.centroid.x).toBeCloseTo(10_000, 4);
    expect(far.centroid.y - near.centroid.y).toBeCloseTo(-7_500, 4);
  });

  it("reports volume ABSOLUTE, so a downward body is not negative", () => {
    // §16.10 extrudes downward with a negative height, which is a real thing a
    // drafter can make and not a broken mesh.
    const down = solidMassProperties(
      box({ primitive: { kind: "box", length: 4, width: 4, height: -4 } }),
    );
    expect(down.volume).toBeCloseTo(64, 6);
  });

  it("gives a flat body the bounding-box centre rather than dividing by zero", () => {
    const flat = solidMassProperties(
      box({ primitive: { kind: "box", length: 4, width: 4, height: 0 } }),
    );
    expect(flat.volume).toBeCloseTo(0, 9);
    expect(Number.isFinite(flat.centroid.x)).toBe(true);
    expect(Number.isFinite(flat.centroid.z)).toBe(true);
  });
});

describe("massPropertiesOf — a selection", () => {
  it("sums volumes and counts what it measured", () => {
    const m = massPropertiesOf([box({ id: "A" }), box({ id: "B", at: { x: 100, y: 0 } })])!;
    expect(m.volume).toBeCloseTo(128, 6);
    expect(m.count).toBe(2);
  });

  it("weights the centroid by volume, so a big body pulls it", () => {
    const small = box({ id: "S", at: { x: 0, y: 0 } });
    const big = box({
      id: "L",
      at: { x: 100, y: 0 },
      primitive: { kind: "box", length: 8, width: 8, height: 8 },
    });
    const m = massPropertiesOf([small, big])!;
    const parts = [solidMassProperties(small), solidMassProperties(big)];
    // 64 against 512 — the centroid must sit near the larger body, and the
    // plain mean of the two centres is the wrong answer this test exists to
    // exclude.
    const plainMean = (parts[0].centroid.x + parts[1].centroid.x) / 2;
    expect(m.centroid.x).toBeGreaterThan(plainMean);
    const weighted =
      (parts[0].centroid.x * 64 + parts[1].centroid.x * 512) / 576;
    expect(m.centroid.x).toBeCloseTo(weighted, 4);
  });

  it("takes the union of the bounding boxes", () => {
    const m = massPropertiesOf([box({ id: "A" }), box({ id: "B", at: { x: 100, y: 0 } })])!;
    const a = solidMassProperties(box({ id: "A" }));
    const b = solidMassProperties(box({ id: "B", at: { x: 100, y: 0 } }));
    expect(m.min.x).toBeCloseTo(Math.min(a.min.x, b.min.x), 6);
    expect(m.max.x).toBeCloseTo(Math.max(a.max.x, b.max.x), 6);
  });

  it("⚠ answers NULL for nothing, rather than a zeroed record", () => {
    // A zero volume is a legitimate measurement of a flat body. Nothing measured
    // is not a measurement, and the two must not have the same shape or a
    // caller reports 0 for a selection it never looked at.
    expect(massPropertiesOf([])).toBeNull();
  });
});

describe("§6.12 the degenerate test is a RATIO, not an absolute volume", () => {
  const box = (id: string, s: number, x: number): SolidEntity =>
    ({
      id, type: "solid", layerId: "0", ...DEFAULT_APPEARANCE,
      at: { x, y: 0 }, rotation: 0, elevation: 0,
      primitive: { kind: "box", length: s, width: s, height: s },
    }) as unknown as SolidEntity;

  it("⚠⚠ a SMALL pair still gets a volume-weighted centroid, not a plain mean", () => {
    /**
     * `DEGENERATE` was an absolute `1e-12` cubic drawing units, and its own
     * comment said it was "not a tuned tolerance". Anything compared against a
     * quantity rather than a ratio is one, and it carries whatever unit
     * `$INSUNITS` gives it.
     *
     * Measured before the fix — a box beside a tenth-scale one 100 units away:
     *
     *   s = 1e-4    centroid.x =  0.100   volume-weighted
     *   s = 5e-5    centroid.x = 50.000   *** plain mean ***
     *   s = 1e-5    centroid.x = 50.000   *** plain mean ***
     *
     * A tiny box 100 units away counted as much as the large one, and MASSPROP's
     * whole output is numbers a drafter writes down.
     */
    for (const s of [1, 1e-3, 1e-4, 5e-5, 1e-5]) {
      const m = massPropertiesOf([box("a", s, 0), box("b", s / 10, 100)]);
      expect(m, `s = ${s}`).not.toBeNull();
      // The big box is at 0 and holds 99.9% of the volume; the weighted centroid
      // sits essentially on it. A plain mean would sit at 50.
      expect(m!.centroid.x, `s = ${s}`).toBeLessThan(1);
    }
  });

  it("⚠ and a FLAT body still falls back, which is the case the test exists for", () => {
    // The fix must not work by making the fallback unreachable. A zero-height
    // body has a real bounding box and no volume, so the ratio is zero and the
    // plain mean is the only answer available.
    const flat = massPropertiesOf([
      {
        id: "f", type: "solid", layerId: "0", ...DEFAULT_APPEARANCE,
        at: { x: 0, y: 0 }, rotation: 0, elevation: 0,
        primitive: { kind: "box", length: 10, width: 10, height: 0 },
      } as unknown as SolidEntity,
    ]);
    expect(flat).not.toBeNull();
    expect(flat!.volume).toBeCloseTo(0, 9);
    expect(Number.isFinite(flat!.centroid.x)).toBe(true);
    expect(Number.isFinite(flat!.centroid.y)).toBe(true);
    expect(Number.isFinite(flat!.centroid.z)).toBe(true);
  });
});

/**
 * §6.12's MASSPROP for §5.14's REGIONS.
 *
 * ⚠ **Every assertion here is a PROPERTY rather than an expected value**, and
 * that is deliberate after a day of fixtures that agreed with the wrong answer.
 * A hand-computed number records what I expected the area of a holed rectangle
 * to be; translation-equivariance, additivity and agreement with the snap that
 * reports the same quantity are statements a wrong implementation cannot satisfy
 * by being consistently wrong.
 */
describe("§6.12 MASSPROP measures a region", () => {
  const loop = (pts: [number, number][], bulges: number[] = []): PolyVertex[] =>
    pts.map(([x, y], i) => ({ x, y, bulge: bulges[i] ?? 0 }));

  const region = (loops: PolyVertex[][], id = "r"): RegionEntity =>
    ({
      id,
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      type: "region",
      loops,
    }) as unknown as RegionEntity;

  const RECT = loop([
    [0, 0],
    [20, 0],
    [20, 5],
    [0, 5],
  ]);
  /** A hole wound against the outer loop, off-centre so it moves the centroid. */
  const HOLE = loop([
    [2, 1],
    [2, 3],
    [6, 3],
    [6, 1],
  ]);
  /** A circle of radius 5 as two half-turn bulges — exact, not tessellated. */
  const CIRCLE = loop(
    [
      [-5, 0],
      [5, 0],
    ],
    [1, 1],
  );

  const shift = (l: PolyVertex[], dx: number, dy: number): PolyVertex[] =>
    l.map((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));

  it("⚠ its AREA is the net area and its CENTROID is the Geometric Centre snap's", () => {
    const r = region([RECT, HOLE]);
    const m = regionMassPropertiesOf([r])!;
    // ⚠ One definition, so the palette and the §2.5 marker cannot disagree about
    // where a plate balances.
    expect(m.area).toBeCloseTo(regionNetArea(r.loops), 12);
    expect(m.centroid!.x).toBeCloseTo(geometricCentreOf(r)!.x, 12);
    expect(m.centroid!.y).toBeCloseTo(geometricCentreOf(r)!.y, 12);
    expect(m.count).toBe(1);
  });

  /**
   * ⚠⚠ **TRANSLATION EQUIVARIANCE**, which no wrong-but-consistent implementation
   * satisfies: moving a shape moves its centroid by the same vector and changes
   * neither its area nor its perimeter. `farFromOrigin.test.ts` records why this
   * is not automatic in doubles — eight of Draft's area accumulators once failed
   * exactly here, a box of volume 8 measuring 2.67e9.
   */
  it.each([0, 1e3, 1e6, 1e7])("⚠⚠ is translation-equivariant at an offset of %p", (d) => {
    const here = regionMassPropertiesOf([region([RECT, HOLE])])!;
    const there = regionMassPropertiesOf([region([shift(RECT, d, d), shift(HOLE, d, d)])])!;
    expect(there.area).toBeCloseTo(here.area, 6);
    expect(there.perimeter).toBeCloseTo(here.perimeter, 6);
    expect(there.centroid!.x - d).toBeCloseTo(here.centroid!.x, 6);
    expect(there.centroid!.y - d).toBeCloseTo(here.centroid!.y, 6);
  });

  /**
   * ⚠⚠ **ADDITIVITY over a selection**, and the centroid must be AREA-WEIGHTED
   * rather than the mean of the centroids — which is the same trap `combine`
   * records, and is only visible when the two regions differ in size.
   */
  it("⚠⚠ two regions add, and the centroid is weighted by AREA not by count", () => {
    const big = region([RECT], "a");
    const small = region([shift(loop([[0, 0], [2, 0], [2, 2], [0, 2]]), 100, 0)], "b");
    const m = regionMassPropertiesOf([big, small])!;
    const aBig = regionNetArea(big.loops);
    const aSmall = regionNetArea(small.loops);
    expect(m.area).toBeCloseTo(aBig + aSmall, 9);
    expect(m.count).toBe(2);
    const expected =
      (aBig * geometricCentreOf(big)!.x + aSmall * geometricCentreOf(small)!.x) / (aBig + aSmall);
    expect(m.centroid!.x).toBeCloseTo(expected, 9);
    // ⚠ And explicitly NOT the unweighted mean, which the fixture is sized to
    // separate: 100 is the big region's own area, the small one's is 4.
    const unweighted = (geometricCentreOf(big)!.x + geometricCentreOf(small)!.x) / 2;
    expect(Math.abs(m.centroid!.x - unweighted)).toBeGreaterThan(10);
  });

  it("⚠⚠ the PERIMETER is exact under arcs, and INCLUDES the holes", () => {
    // A circle of radius 5 has circumference 2 pi 5 — from the arc terms alone,
    // since a two-vertex chord polygon has no length worth the name.
    expect(regionMassPropertiesOf([region([CIRCLE])])!.perimeter).toBeCloseTo(2 * Math.PI * 5, 9);
    // A hole ADDS edge while it SUBTRACTS area: opposite, and both correct.
    const plain = regionMassPropertiesOf([region([RECT])])!;
    const holed = regionMassPropertiesOf([region([RECT, HOLE])])!;
    expect(holed.perimeter).toBeGreaterThan(plain.perimeter);
    expect(holed.area).toBeLessThan(plain.area);
  });

  /**
   * ⚠ Bounds take EVERY loop, which changes nothing for a well-formed region and
   * boxes what a malformed one actually covers — the same argument `entityBounds`
   * records for §5.14, and the mutant that survived there read only `loops[0]`.
   */
  it("⚠ its BOUNDS cover every loop, including a hole that escapes its boundary", () => {
    const escaped = region([RECT, shift(HOLE, 40, 0)]);
    const m = regionMassPropertiesOf([escaped])!;
    expect(m.max.x).toBeGreaterThan(40);
  });

  it("⚠ no regions is null, not a zero — a selection with none measured nothing", () => {
    expect(regionMassPropertiesOf([])).toBeNull();
  });

  /**
   * ⚠⚠ A centroid divided out of zero area is an infinity presented as a
   * position, which §2.5 calls the clearest possible case of a marker lying. A
   * hole exactly as large as its outer loop has no centre of area.
   */
  it("⚠⚠ a region whose hole consumes it has NO centroid, rather than an infinity", () => {
    const m = regionMassPropertiesOf([region([RECT, [...RECT].reverse()])])!;
    expect(m.centroid).toBeNull();
    expect(Number.isFinite(m.perimeter)).toBe(true);
  });
});
