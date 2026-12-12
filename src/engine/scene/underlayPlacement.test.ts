import { describe, expect, it } from "vitest";
import {
  pageCorners,
  pageRectOf,
  placePagePoint,
  placedCorners,
  placementFromAxes,
  unplacePagePoint,
} from "./underlay";
import { mirrorEntity } from "../geometry/transform";
import type { UnderlayEntity } from "./entity";

/**
 * §7.5b's PLACEMENT — the map between a page and the world, in both directions.
 *
 * ⚠ Six consumers read it: bounds, hit-testing, crossing selection, grips, the
 * renderer and extraction. That is `Drawing.displayed`'s rule — what is drawn,
 * what is bounded and what is clicked cannot disagree — so the map is worth
 * testing as a map rather than through six switches.
 *
 * ⚠⚠ **Every case here is ROTATED and most are MIRRORED**, deliberately. An
 * axis-aligned unmirrored page agrees with almost any wrong implementation: a
 * transposed matrix, a negated rotation and a forgotten flip all reproduce it
 * exactly. The fixtures are the ones that can tell those apart.
 */

const base: UnderlayEntity = {
  id: "u",
  layerId: "0",
  color: "#ffffff",
  lineweight: 0.25,
  linetype: "Continuous",
  type: "underlay",
  source: { path: "/p.pdf", page: 1 },
  at: { x: 5, y: 7 },
  rotation: 0.6,
  scale: 2.5,
  // ⚠ 40 by 20 — NOT square, so a width/height swap is visible.
  size: { width: 40, height: 20 },
  fade: 0.5,
};

/** The placements a wrong implementation is most likely to agree with by luck. */
const PLACEMENTS: UnderlayEntity[] = [
  base,
  { ...base, mirrored: true },
  { ...base, rotation: 0 },
  { ...base, rotation: 0, mirrored: true },
  { ...base, rotation: -2.2, scale: 0.125 },
  { ...base, rotation: Math.PI, mirrored: true, at: { x: -30, y: 12 } },
];

const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol;

describe("§7.5b page space and world space", () => {
  it("⚠⚠ unplace inverts place, for every placement including mirrored", () => {
    const probes = [
      { x: 0, y: 0 },
      { x: 40, y: 20 },
      { x: 13.5, y: 6.25 },
      { x: -4, y: 31 },
    ];
    for (const e of PLACEMENTS) {
      for (const p of probes) {
        const back = unplacePagePoint(e, placePagePoint(e, p));
        expect(near(back.x, p.x), `x for ${JSON.stringify(e.rotation)}`).toBe(true);
        expect(near(back.y, p.y)).toBe(true);
      }
    }
  });

  it("⚠ placedCorners IS place applied to pageCorners — one map, not two", () => {
    // The six consumers all call `placedCorners`; extraction calls
    // `unplacePagePoint`. If those drifted apart, an underlay would extract from
    // somewhere other than where it draws, and nothing else would notice.
    for (const e of PLACEMENTS) {
      const direct = pageCorners(e.size).map((p) => placePagePoint(e, p));
      placedCorners(e).forEach((c, i) => {
        expect(near(c.x, direct[i].x)).toBe(true);
        expect(near(c.y, direct[i].y)).toBe(true);
      });
    }
  });

  it("⚠⚠ a MIRRORED page is a reflection, not a rotation", () => {
    // The distinguishing property: reflection reverses handedness. A "mirror"
    // implemented as a rotation preserves it, looks plausible on a symmetric
    // fixture, and is the defect §7.4's comment records shipping on 76 of
    // the real drawings' block references.
    const handedness = (e: UnderlayEntity): number => {
      const o = placePagePoint(e, { x: 0, y: 0 });
      const x = placePagePoint(e, { x: 1, y: 0 });
      const y = placePagePoint(e, { x: 0, y: 1 });
      return Math.sign((x.x - o.x) * (y.y - o.y) - (x.y - o.y) * (y.x - o.x));
    };
    expect(handedness({ ...base, mirrored: false })).toBe(1);
    expect(handedness({ ...base, mirrored: true })).toBe(-1);
  });

  it("⚠⚠ MIRROR flips handedness, and mirroring twice is the identity", () => {
    // Two properties in one, because each catches what the other cannot: a
    // no-op MIRROR satisfies "twice is the identity" perfectly, and a
    // rotation-instead-of-reflection satisfies it too.
    const axisA = { x: 0, y: 0 };
    const axisB = { x: 1, y: 2 };
    for (const e of PLACEMENTS) {
      const once = mirrorEntity(e, axisA, axisB) as UnderlayEntity;
      expect(once.mirrored ?? false, "handedness must change").not.toBe(e.mirrored ?? false);
      const twice = mirrorEntity(once, axisA, axisB) as UnderlayEntity;
      // Compared through the MAP rather than field by field: two placements can
      // describe the same page with rotations differing by 2*pi.
      for (const p of [
        { x: 0, y: 0 },
        { x: 40, y: 20 },
        { x: 7, y: 3 },
      ]) {
        const a = placePagePoint(e, p);
        const b = placePagePoint(twice, p);
        expect(near(a.x, b.x, 1e-9), "x after two mirrors").toBe(true);
        expect(near(a.y, b.y, 1e-9), "y after two mirrors").toBe(true);
      }
    }
  });

  it("⚠ placementFromAxes recovers what placePagePoint used", () => {
    for (const e of PLACEMENTS) {
      const o = placePagePoint(e, { x: 0, y: 0 });
      const x = placePagePoint(e, { x: 1, y: 0 });
      const y = placePagePoint(e, { x: 0, y: 1 });
      const got = placementFromAxes(
        { x: x.x - o.x, y: x.y - o.y },
        { x: y.x - o.x, y: y.y - o.y },
      );
      expect(got.mirrored).toBe(e.mirrored ?? false);
      // Angles compared as directions — 2*pi apart is the same placement.
      expect(near(Math.cos(got.rotation), Math.cos(e.rotation))).toBe(true);
      expect(near(Math.sin(got.rotation), Math.sin(e.rotation))).toBe(true);
    }
  });

  it("⚠ pageRectOf is EXACT at rotation 0, and encloses when rotated", () => {
    const square = { ...base, rotation: 0, scale: 2 };
    // World (5,7)-(45,47) is page (0,0)-(20,20) at scale 2.
    const exact = pageRectOf(square, { x: 5, y: 7 }, { x: 45, y: 47 });
    expect(near(exact.minX, 0)).toBe(true);
    expect(near(exact.minY, 0)).toBe(true);
    expect(near(exact.maxX, 20)).toBe(true);
    expect(near(exact.maxY, 20)).toBe(true);

    // Rotated, the same world rectangle covers MORE page than it did — which is
    // the stated limitation, asserted so that "fixing" it silently fails here.
    const turned = pageRectOf({ ...square, rotation: 0.4 }, { x: 5, y: 7 }, { x: 45, y: 47 });
    expect(turned.maxX - turned.minX).toBeGreaterThan(20);
    expect(turned.maxY - turned.minY).toBeGreaterThan(20);
  });
});
