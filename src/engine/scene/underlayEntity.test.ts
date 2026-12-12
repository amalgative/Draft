import { describe, expect, it } from "vitest";
import { entityBounds, flatten, gripPoints, hitTest, intersectsBox } from "./entity";
import { placedCorners } from "./underlay";
import {
  characteristicPoints,
  DEFAULT_SNAPS,
  nearestOn,
  perpendicularOn,
  type SnapSettings,
} from "../snap/snap";
import type { UnderlayEntity } from "./entity";

/**
 * §7.5b's underlay as an ENTITY — the answers the 16 compiler-named files give.
 *
 * ⚠ Each of these was a decision with an argument, and an argument that nothing
 * runs is a comment. The three that matter most are here: it is picked by its
 * FRAME, it offers NO snap, and it flattens to NOTHING.
 */

const U: UnderlayEntity = {
  id: "u",
  layerId: "0",
  color: "#ffffff",
  lineweight: 0.25,
  linetype: "Continuous",
  type: "underlay",
  source: { path: "/p.pdf", page: 1 },
  at: { x: 0, y: 0 },
  rotation: 0,
  scale: 1,
  size: { width: 40, height: 20 },
  fade: 0.5,
};

describe("§7.5b the underlay entity", () => {
  it("bounds to its placed page, and rotating GROWS the box", () => {
    const b = entityBounds(U);
    expect([b.minX, b.minY, b.maxX, b.maxY]).toEqual([0, 0, 40, 20]);
    // A rotated page's axis-aligned box is strictly larger — an implementation
    // that boxed `size` without placing it would return 40x20 here too.
    const turned = entityBounds({ ...U, rotation: 0.5 });
    expect(turned.maxX - turned.minX).toBeGreaterThan(40);
  });

  it("⚠ bounds WITHOUT opening the file, which is why `size` is stored", () => {
    // §7.5's rule applied to extents: a drawing whose reference server is down
    // does not rearrange itself. Nothing in this file has a reader, a painter or
    // a path that resolves — and the bounds are still exact, because `size` was
    // recorded at attach. That is the whole reason it is a stored FACT rather
    // than something derived on demand.
    expect(entityBounds(U)).toEqual({ minX: 0, minY: 0, maxX: 40, maxY: 20 });
  });

  it("⚠⚠ is picked by its FRAME and NOT by its interior", () => {
    // The decision this entity turns on. An underlay usually covers everything
    // the drafter is working over; picking by interior would mean every click on
    // empty space selects the background and tracing would be unusable.
    expect(hitTest(U, { x: 20, y: 10 }, 0.5), "dead centre must NOT pick").toBe(false);
    expect(hitTest(U, { x: 20, y: 0.1 }, 0.5), "on the bottom edge must pick").toBe(true);
    expect(hitTest(U, { x: 0, y: 0 }, 0.5), "a corner must pick").toBe(true);
    expect(hitTest(U, { x: 20, y: 25 }, 0.5), "well outside must not pick").toBe(false);
  });

  it("⚠ crossing selection follows the same rule as picking", () => {
    // A box wholly INSIDE the page touches no edge, so it does not catch the
    // underlay — matching `hitTest`. The two disagreeing is how an object comes
    // to be selected by a drag and not by a click on the same spot.
    expect(intersectsBox(U, { minX: 15, minY: 8, maxX: 25, maxY: 12 })).toBe(false);
    expect(intersectsBox(U, { minX: -5, minY: -5, maxX: 5, maxY: 5 })).toBe(true);
  });

  it("⚠⚠ FLATTENS TO NOTHING — the no-snap ruling, delivered for free", () => {
    // `flatten` answers "what PATH does this draw", and an underlay draws paint.
    // Twelve modules consume it, and this one answer is what keeps every one of
    // them correct without being told underlays exist.
    expect(flatten(U, 0.01)).toEqual([]);
  });

  it("⚠⚠ offers NO snap of any kind — deliberately, not unbuilt", () => {
    // §7.5b: "a drafter cannot snap to an underlay's content, and this is
    // deliberate rather than unbuilt". All three snap paths must agree; a
    // characteristic point would put a marker on a corner that then refuses to
    // be snapped to, which is worse than offering nothing.
    // ⚠ EVERY snap kind turned on, not the defaults: the claim is that there is
    // nothing to offer, and a settings object with a kind switched off would
    // produce the same empty list for the wrong reason.
    const all: SnapSettings = Object.fromEntries(
      Object.keys(DEFAULT_SNAPS).map((k) => [k, true]),
    ) as SnapSettings;
    expect(characteristicPoints(U, all)).toEqual([]);
    expect(nearestOn(U, { x: 5, y: 5 })).toBeNull();
    expect(perpendicularOn(U, { x: 5, y: 5 })).toEqual([]);
  });

  it("grips are the four placed corners, in placement order", () => {
    expect(gripPoints(U)).toEqual(placedCorners(U));
    expect(gripPoints(U)).toHaveLength(4);
  });
});
