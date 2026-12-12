import { describe, expect, it } from "vitest";
import { boundaryAtPoint, boundaryEdges } from "./boundary";
import { signedArea } from "./arrangement";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../scene/entity";
import { pt, type Point } from "../geometry/vec";

/**
 * ⛔⛔ **A CONSTRUCTION LINE CAN BOUND A HATCH (spec.md §5.9).**
 *
 * §5.9 refused this for years, in one sentence: *"§7.6 walks closed loops, and an
 * infinite line closes nothing."* Every word about the line is true. The claim is
 * still wrong, because **§7.6's walker never asks a curve to close** — it builds a
 * planar arrangement, splits every edge at its crossings and keeps the BOUNDED
 * faces. Closure is a property of the arrangement, not of any one input.
 *
 * ⚠⚠ `entity.ts`'s `flatten` still returns nothing for an xline, and that stays
 * right: trim, fillet, join and the 3D pane would each take a clipped stand-in for
 * real geometry. **The walker is the one consumer insensitive to the clip**, so
 * the exception is narrow and lives in `boundaryEdges`.
 */

const LAYER = "0";
const xline = (id: string, at: Point, dir: Point, ray?: boolean): Entity => ({
  id,
  type: "xline",
  at,
  dir,
  ...(ray ? { ray: true } : {}),
  layerId: LAYER,
  ...DEFAULT_APPEARANCE,
});

/** Two walls meeting at a peak — a wedge that encloses nothing on its own. */
const walls = (k = 1): Entity[] => [
  makeLine("w1", pt(0, 0), pt(10 * k, 10 * k), LAYER),
  makeLine("w2", pt(20 * k, 0), pt(10 * k, 10 * k), LAYER),
];

/**
 * The area of the region found at `p`, or null when none encloses it.
 *
 * ⚠ `include` defaults to TRUE here and FALSE in `boundaryEdges` itself. The
 * production default is the drafter-facing ruling; this file is about the
 * geometry, and every case below would otherwise read as "off" and pass for the
 * wrong reason. The gate's own default is asserted in its own block.
 */
const areaAt = (entities: Entity[], p: Point, include = true): number | null => {
  const r = boundaryAtPoint(boundaryEdges(entities, undefined, include), p);
  if (!("loops" in r)) return null;
  return Math.abs(signedArea(r.loops[0]));
};

describe("⛔⛔ a construction line closes a region the walker can find", () => {
  /**
   * ⚠ The control FIRST, so the assertion below cannot pass by the walker finding
   * some region that was there all along. Two lines meeting at a point enclose
   * nothing, and this is what the feature has to change.
   */
  it("⚠ CONTROL — the two walls alone enclose nothing", () => {
    expect(areaAt(walls(), pt(10, 3))).toBeNull();
  });

  it("⛔⛔ an XLINE across their feet encloses the triangle they make", () => {
    const area = areaAt([...walls(), xline("x", pt(0, 0), pt(1, 0))], pt(10, 3));
    // ½ × 20 × 10, exactly. An approximate answer here would mean the stand-in
    // moved a crossing, which is the whole thing that must not happen.
    expect(area, "the construction line contributed no edge").toBeCloseTo(100, 6);
  });

  /**
   * ⛔⛔ **THE CLAIM THAT MAKES THE STAND-IN LEGITIMATE.** A face is fixed by where
   * edges CROSS, so moving the far end of an infinite line's stand-in must change
   * nothing. Here the whole figure is scaled instead — if the extent were a
   * CONSTANT rather than derived from the drawing, one of these would fail.
   */
  it("⛔⛔ the same figure at six magnitudes gives the same area, scaled", () => {
    for (const k of [1e-3, 1, 1e3, 1e5, 1e6, 1e7]) {
      const area = areaAt([...walls(k), xline("x", pt(0, 0), pt(1, 0))], pt(10 * k, 3 * k));
      expect(area, `lost the region at scale ${k} — is the extent a constant?`).not.toBeNull();
      expect(area! / (100 * k * k), `wrong area at scale ${k}`).toBeCloseTo(1, 6);
    }
  });

  /** ⚠ An xline is not required to pass through anything — only to cross. */
  it("⚠ a SLANTED construction line cuts the wedge at a smaller region", () => {
    // y = 5 would halve the wedge's height; the region below the peak is a
    // trapezium, so simply asserting "not 100" is the honest check here.
    const area = areaAt([...walls(), xline("x", pt(0, 5), pt(1, 0))], pt(10, 7));
    expect(area).not.toBeNull();
    expect(area!).toBeLessThan(100);
    expect(area!).toBeGreaterThan(0);
  });
});

describe("⚠ a RAY has one end, and the walker respects it", () => {
  it("⛔ a ray pointing ALONG the feet encloses the triangle", () => {
    const area = areaAt([...walls(), xline("r", pt(-5, 0), pt(1, 0), true)], pt(10, 3));
    expect(area).toBeCloseTo(100, 6);
  });

  /**
   * ⛔⛔ The half that a naive "treat it as a long segment" would get wrong: a ray
   * aimed AWAY from the region is not there at all, and must not close anything.
   */
  it("⛔⛔ a ray pointing AWAY from the walls encloses nothing", () => {
    const area = areaAt([...walls(), xline("r", pt(-5, 0), pt(-1, 0), true)], pt(10, 3));
    expect(area, "a ray was used as though it ran both ways").toBeNull();
  });

  it("⚠ a ray STARTING inside the span still closes what lies beyond its start", () => {
    // Starts at x=5 heading +x, so it crosses the right wall but not the left.
    // Nothing is enclosed, because the left side is open.
    expect(areaAt([...walls(), xline("r", pt(5, 0), pt(1, 0), true)], pt(10, 3))).toBeNull();
  });
});

describe("⚠ construction lines with nothing else", () => {
  /**
   * ⚠⚠ **The case that a region box built only from finite geometry would fail.**
   * Three xlines and not one other entity: the box has to come from where they
   * cross EACH OTHER, or there is no region to clip them to and the answer is
   * silently nothing.
   */
  it("⛔⛔ three XLINES alone enclose the triangle they make", () => {
    const tri = [
      xline("a", pt(0, 0), pt(1, 0)),
      xline("b", pt(0, 0), pt(Math.SQRT1_2, Math.SQRT1_2)),
      xline("c", pt(20, 0), pt(-Math.SQRT1_2, Math.SQRT1_2)),
    ];
    expect(areaAt(tri, pt(10, 3)), "the mutual crossings were not used").toBeCloseTo(100, 4);
  });

  it("⚠ one alone encloses nothing, and does not throw", () => {
    expect(areaAt([xline("a", pt(0, 0), pt(1, 0))], pt(10, 3))).toBeNull();
  });

  it("⚠ two PARALLEL ones enclose nothing — a strip is not bounded", () => {
    const strip = [xline("a", pt(0, 0), pt(1, 0)), xline("b", pt(0, 10), pt(1, 0))];
    expect(areaAt(strip, pt(10, 5))).toBeNull();
  });
});

describe("⚠ what must NOT change", () => {
  /**
   * ⚠⚠ The regression this could actually cause: the second pass runs for every
   * pick, and a mistake in it would corrupt ordinary boundaries that have no
   * construction line anywhere near them.
   */
  it("⛔ an ordinary closed figure is unaffected", () => {
    const box = [
      makeLine("a", pt(0, 0), pt(10, 0), LAYER),
      makeLine("b", pt(10, 0), pt(10, 10), LAYER),
      makeLine("c", pt(10, 10), pt(0, 10), LAYER),
      makeLine("d", pt(0, 10), pt(0, 0), LAYER),
    ];
    expect(areaAt(box, pt(5, 5))).toBeCloseTo(100, 9);
  });

  it("⚠ and adding a construction line that misses it entirely changes nothing", () => {
    const box = [
      makeLine("a", pt(0, 0), pt(10, 0), LAYER),
      makeLine("b", pt(10, 0), pt(10, 10), LAYER),
      makeLine("c", pt(10, 10), pt(0, 10), LAYER),
      makeLine("d", pt(0, 10), pt(0, 0), LAYER),
    ];
    const far = xline("x", pt(0, 1000), pt(1, 0));
    expect(areaAt([...box, far], pt(5, 5))).toBeCloseTo(100, 9);
  });

  /** ⚠ Vacuity — without this the suite could pass by emitting no edges at all. */
  it("⚠ the gatherer really emits an edge for a construction line", () => {
    const without = boundaryEdges(walls(), undefined, true).length;
    const withIt = boundaryEdges(
      [...walls(), xline("x", pt(0, 0), pt(1, 0))],
      undefined,
      true,
    ).length;
    expect(withIt, "no stand-in segment was produced").toBe(without + 1);
  });
});

/**
 * ⛔⛔ **HPXLINE — AND THE GATE IS TESTED IN BOTH DIRECTIONS.**
 *
 * A gate that is permanently SHUT passes every "it refuses" test there is, and a
 * feature wired to a switch nothing can open is indistinguishable from a feature
 * that was never wired at all. So each of these has its opposite beside it.
 *
 * ⚠ Off is the shipped default and is NOT the more correct answer — §7.6 says
 * everything visible contributes, and other CAD programs agree. It is off because
 * construction lines are scaffolding and this changes what EXISTING drawings do.
 * Decided 2026-09-17.
 */
describe("⛔⛔ HPXLINE gates it, and defaults to OFF", () => {
  const figure = [...walls(), xline("x", pt(0, 0), pt(1, 0))];

  it("⛔⛔ OFF — the construction line contributes nothing", () => {
    expect(areaAt(figure, pt(10, 3), false), "the gate let it through when shut").toBeNull();
  });

  it("⛔⛔ ON — the same figure encloses the triangle", () => {
    expect(areaAt(figure, pt(10, 3), true), "the gate is shut in BOTH positions").toBeCloseTo(
      100,
      6,
    );
  });

  /**
   * ⛔⛔ **The default is the ruling, so it is asserted rather than assumed.**
   * Called with no third argument at all — which is how every caller that has not
   * been told about construction lines reaches this.
   */
  it("⛔⛔ a caller that does not ask gets the OFF behaviour", () => {
    expect(boundaryEdges(figure).length, "not asking must mean off").toBe(
      boundaryEdges(walls()).length,
    );
    const r = boundaryAtPoint(boundaryEdges(figure), pt(10, 3));
    expect("loops" in r, "an unaware caller silently gained a boundary").toBe(false);
  });

  it("⚠ and the drawing-level default agrees with the parameter's", async () => {
    const { Drawing } = await import("../scene/drawing");
    const d = new Drawing("d", "D");
    expect(d.hatchConstruction, "the two defaults disagree — one of them is a lie").toBe(false);
    d.hatchConstruction = true;
    expect(d.hatchConstruction).toBe(true);
  });
});
