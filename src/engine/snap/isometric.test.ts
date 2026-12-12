import { describe, expect, it } from "vitest";
import {
  applyIsoOrtho,
  isoAxes,
  ISO_U,
  ISO_V,
  nextIsoplane,
  snapIsometric,
} from "./isometric";
import { constrain, type ConstraintSettings } from "./constrain";
import { pt } from "../geometry/vec";
import { DEFAULT_SNAPS } from "./snap";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";

/**
 * §2.3's ISOMETRIC drafting.
 *
 * The claim under test is the one §2.3 makes about what it is NOT: "a grid on
 * three axes at 30° rather than a square one turned, which is a different
 * lattice and not a frame". So the assertions are about the LATTICE being
 * rhombic — a rotated square grid would pass a surprising number of loose tests,
 * and every one below is chosen to tell the two apart.
 */

const S = 1;

describe("the lattice", () => {
  it("has its two axes 120° apart, not 90°", () => {
    // The whole difference from a rotated square grid, in one number.
    const dot = ISO_U.x * ISO_V.x + ISO_U.y * ISO_V.y;
    expect(Math.acos(dot) * (180 / Math.PI)).toBeCloseTo(120, 9);
  });

  it("⚠ contains the VERTICAL as `u + v`, which is what makes it iso paper", () => {
    // The claim the third family of grid lines rests on. If the vertical were an
    // independent direction, the vertical lines would pass BETWEEN the snap
    // points rather than through them.
    expect(ISO_U.x + ISO_V.x).toBeCloseTo(0, 12);
    expect(ISO_U.y + ISO_V.y).toBeCloseTo(1, 12);
  });

  it("rounds onto lattice points, which are NOT on a square grid", () => {
    // (0.9, 0.55) is nearest the lattice point u = (0.866, 0.5). A square snap
    // at the same spacing would answer (1, 1) — a point this lattice does not
    // contain at all.
    const p = snapIsometric(pt(0.9, 0.55), S);
    expect(p.x).toBeCloseTo(ISO_U.x, 9);
    expect(p.y).toBeCloseTo(ISO_U.y, 9);
  });

  it("keeps the origin, and every lattice point, exactly where it is", () => {
    // A point already ON the lattice must not move — the property that says the
    // rounding is a projection rather than a nudge.
    for (const [i, j] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [3, -2],
      [-4, 5],
    ]) {
      const exact = pt(i * ISO_U.x + j * ISO_V.x, i * ISO_U.y + j * ISO_V.y);
      const back = snapIsometric(exact, S);
      expect(back.x).toBeCloseTo(exact.x, 9);
      expect(back.y).toBeCloseTo(exact.y, 9);
    }
  });

  it("lands on the VERTICAL lattice points, an axis a rhombic basis reaches", () => {
    // (0.02, 0.98) is nearest u + v = (0, 1).
    const p = snapIsometric(pt(0.02, 0.98), S);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(1, 9);
  });

  it("scales with the spacing", () => {
    const p = snapIsometric(pt(1.8, 1.1), 2);
    expect(p.x).toBeCloseTo(2 * ISO_U.x, 9);
    expect(p.y).toBeCloseTo(2 * ISO_U.y, 9);
  });

  it("refuses a spacing of zero rather than dividing by it", () => {
    expect(snapIsometric(pt(3, 4), 0)).toEqual(pt(3, 4));
    expect(snapIsometric(pt(3, 4), -1)).toEqual(pt(3, 4));
  });
});

describe("the three isoplanes", () => {
  it("gives TOP the two 30° axes and no vertical", () => {
    // The naming rule §2.3 states: the planes are FACES OF A CUBE, so the top
    // face is the rhombus of the two diagonals and has no vertical edge.
    const [a, b] = isoAxes("top");
    expect(a).toEqual(ISO_U);
    expect(b).toEqual(ISO_V);
  });

  it("gives LEFT and RIGHT one diagonal each, plus the vertical", () => {
    expect(isoAxes("left")).toEqual([ISO_V, { x: 0, y: 1 }]);
    expect(isoAxes("right")).toEqual([ISO_U, { x: 0, y: 1 }]);
  });

  it("cycles Left → Top → Right → Left", () => {
    expect(nextIsoplane("left")).toBe("top");
    expect(nextIsoplane("top")).toBe("right");
    expect(nextIsoplane("right")).toBe("left");
  });
});

describe("Ortho on an isometric grid (§2.4 read in the plane's axes)", () => {
  it("locks to whichever of the plane's two axes the drag is along", () => {
    // On the RIGHT plane the axes are 30° and vertical. A drag mostly upward
    // takes the vertical; one mostly along 30° takes that.
    const up = applyIsoOrtho(pt(0, 0), pt(0.1, 5), "right");
    expect(up.point.x).toBeCloseTo(0, 9);
    expect(up.point.y).toBeCloseTo(5, 9);

    const along = applyIsoOrtho(pt(0, 0), pt(5, 2.6), "right");
    expect(along.point.y / along.point.x).toBeCloseTo(Math.tan(Math.PI / 6), 6);
  });

  it("⚠ offers a DIFFERENT pair on a different plane, which is the whole point", () => {
    // The same drag, on the LEFT plane, must take the 150° axis rather than the
    // 30° one — a fixture that only ever tested one plane could not tell the
    // isoplane was being read at all.
    const right = applyIsoOrtho(pt(0, 0), pt(5, 2.6), "right");
    const left = applyIsoOrtho(pt(0, 0), pt(-5, 2.6), "left");
    expect(right.point.x).toBeGreaterThan(0);
    expect(left.point.x).toBeLessThan(0);
  });

  it("slides ALONG the lock rather than jumping to a fixed distance", () => {
    // The projection, not the axis times some constant: a drag twice as far
    // along the axis lands twice as far out.
    const near = applyIsoOrtho(pt(0, 0), pt(1, 0.57), "right");
    const far = applyIsoOrtho(pt(0, 0), pt(2, 1.14), "right");
    expect(Math.hypot(far.point.x, far.point.y)).toBeCloseTo(
      2 * Math.hypot(near.point.x, near.point.y),
      6,
    );
  });

  it("reports the direction TRAVELLED, not the axis's own bearing", () => {
    // ⚠ A tracking vector drawn at the axis's bearing points away from the
    // cursor for half of every drag.
    const backwards = applyIsoOrtho(pt(0, 0), pt(-5, -2.6), "right");
    expect(Math.abs(backwards.angle)).toBeGreaterThan(Math.PI / 2);
  });
});

describe("through the constraint pipeline", () => {
  /** An empty drawing: object snap is off, so nothing in it can interfere. */
  const emptyDrawing = () => {
    const d = new Drawing("d", "d");
    d.setLayers(defaultLayers());
    return d;
  };
  const run = (
    cursor: ReturnType<typeof pt>,
    basePoint: ReturnType<typeof pt> | null,
    settings: ConstraintSettings,
  ) => constrain(emptyDrawing(), cursor, 0.1, settings, basePoint, false);

  const base: ConstraintSettings = {
    gridSnap: true,
    snapSpacing: 1,
    ortho: false,
    polar: false,
    polarIncrement: 15,
    polarThreshold: 7.5,
    osnap: false,
    snaps: DEFAULT_SNAPS,
  };

  it("rounds to the ISOMETRIC lattice when the style is on", () => {
    const r = run(pt(0.9, 0.55), null, { ...base, isometric: true });
    expect(r.point.x).toBeCloseTo(ISO_U.x, 9);
    expect(r.point.y).toBeCloseTo(ISO_U.y, 9);
  });

  it("rounds SQUARE when it is off — the vacuity guard for the test above", () => {
    const r = run(pt(0.9, 0.55), null, base);
    expect(r.point).toEqual(pt(1, 1));
  });

  it("⚠ makes ORTHO use the isoplane too, not just the grid", () => {
    // §2.3's half-a-feature trap: a drafter who turned on an isometric grid and
    // found Ortho still locking horizontally would have a lattice they cannot
    // draw on.
    const r = run(pt(5, 2.6), pt(0, 0), {
      ...base,
      gridSnap: false,
      ortho: true,
      isometric: true,
      isoplane: "right",
    });
    expect(r.point.y / r.point.x).toBeCloseTo(Math.tan(Math.PI / 6), 6);
  });

  it("leaves Ortho square when the style is off", () => {
    const r = run(pt(5, 2.6), pt(0, 0), { ...base, gridSnap: false, ortho: true });
    expect(r.point).toEqual(pt(5, 0));
  });

  it("defaults to the LEFT plane when the style is on and none was given", () => {
    // Absent must mean something rather than throwing: a settings object from
    // before this feature existed still has to constrain.
    const r = run(pt(-5, 2.6), pt(0, 0), {
      ...base,
      gridSnap: false,
      ortho: true,
      isometric: true,
    });
    expect(r.point.x).toBeLessThan(0);
  });
});
