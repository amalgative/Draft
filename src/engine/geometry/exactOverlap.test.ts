import { describe, expect, it } from "vitest";
import { overlapsExactlyAt, type HitAt } from "./exactOverlap";
import { hitTest, makeCircle, makeLine, type Entity } from "../scene/entity";
import { pt } from "./vec";

/**
 * §3.2's "exactly overlapping" — the ruling, 2026-10-07: cycling steps ONLY
 * through objects that exactly overlap. The definition and its reasons are in
 * `exactOverlap.ts`; these are the shapes it has to decide, at the pane's own
 * numbers (a 5 px pickbox and a 1 px grid) with one world unit to a pixel.
 *
 * The mounted version — clicks on a real pane — is in
 * `ui/pointerReliability.test.tsx`.
 */

const hit = (e: Entity): HitAt => (p, tol) => hitTest(e, p, tol);
const R = 5;
const PX = 1;
const line = (ax: number, ay: number, bx: number, by: number) =>
  makeLine("x", pt(ax, ay), pt(bx, by), "0");
const overlaps = (a: Entity, b: Entity, at = pt(50, 0)) =>
  overlapsExactlyAt(hit(a), hit(b), at, R, PX);

describe("what EXACTLY OVERLAPPING is", () => {
  it("duplicates do", () => {
    expect(overlaps(line(0, 0, 100, 0), line(0, 0, 100, 0))).toBe(true);
  });

  it("a duplicate a hair off (a DWG round trip) still does", () => {
    expect(overlaps(line(0, 0, 100, 0), line(1e-9, 3e-10, 100, -2e-10))).toBe(true);
  });

  it("a near-duplicate half a pixel off does — the same stroke on screen", () => {
    expect(overlaps(line(0, 0, 100, 0), line(0, 0.5, 100, 0.5), pt(50, 0.25))).toBe(true);
  });

  it("but two pixels off does not — a click can tell them apart", () => {
    expect(overlaps(line(0, 0, 100, 0), line(0, 2, 100, 2), pt(50, 1))).toBe(false);
  });

  it("⛔ crossing lines do NOT, clicked right on the crossing", () => {
    expect(overlaps(line(0, 0, 100, 0), line(50, -50, 50, 50))).toBe(false);
    // And at a shallow 30°.
    const s = Math.tan(Math.PI / 6);
    expect(overlaps(line(0, 0, 100, 0), line(0, -50 * s, 100, 50 * s))).toBe(false);
  });

  it("parallel lines 3 px apart do not — each is reachable a pixel or two off", () => {
    expect(overlaps(line(0, 0, 100, 0), line(0, 3, 100, 3), pt(50, 1.5))).toBe(false);
  });

  it("a short line lying on a long one does, even at its own end", () => {
    const short = line(40, 0, 60, 0);
    expect(overlaps(line(0, 0, 100, 0), short)).toBe(true);
    // 2 px inside the short one's end: the long one runs on past it, but the
    // short one is still nowhere the long one is not.
    expect(overlaps(line(0, 0, 100, 0), short, pt(58, 0))).toBe(true);
    // And in either order — the test is one-way, in whichever way holds.
    expect(overlaps(short, line(0, 0, 100, 0), pt(58, 0))).toBe(true);
  });

  it("a partial collinear overlap does inside the shared span, and not outside it", () => {
    const a = line(0, 0, 60, 0);
    const b = line(40, 0, 100, 0);
    expect(overlaps(a, b, pt(50, 0))).toBe(true);
    // At the shared span's ends: `b` starts at 40, so near 40 it is `b` that
    // lies on `a`; near 60 it is `a` that lies on `b`.
    expect(overlaps(a, b, pt(41, 0))).toBe(true);
    expect(overlaps(a, b, pt(59, 0))).toBe(true);
    // Outside it, one of them is not under the cursor at all.
    expect(overlaps(a, b, pt(20, 0))).toBe(false);
    expect(overlaps(a, b, pt(80, 0))).toBe(false);
  });

  it("two collinear lines meeting END TO END do not — a pixel either side picks each", () => {
    expect(overlaps(line(0, 0, 50, 0), line(50, 0, 100, 0), pt(50, 0))).toBe(false);
  });

  it("a line crossing a circle does not; a circle and its duplicate do", () => {
    // Centre (50, 10), radius 20: it crosses y = 0 at x = 50 ± √300.
    const c = makeCircle("c", pt(50, 10), 20, "0");
    const crossing = pt(50 + Math.sqrt(300), 0);
    expect(overlaps(line(0, 0, 100, 0), c, crossing)).toBe(false);
    expect(overlaps(c, makeCircle("d", pt(50, 10), 20, "0"), crossing)).toBe(true);
  });

  it("⚠ a line TANGENT to a large circle does, at the tangent point — one stroke there", () => {
    // The decision pinned rather than discovered later: a radius-20 circle
    // leaves its tangent by 5²/40 = 0.6 px across the pickbox, so within a
    // pixel the two are drawn as one stroke and neither is reachable apart
    // there. Measured first as a failure of the test above, whose circle was
    // tangent by mistake.
    const c = makeCircle("c", pt(50, 20), 20, "0");
    expect(overlaps(line(0, 0, 100, 0), c, pt(50, 0))).toBe(true);
    // A small circle curls away within the pickbox: not one stroke.
    expect(overlaps(line(0, 0, 100, 0), makeCircle("s", pt(50, 3), 3, "0"), pt(50, 0))).toBe(false);
  });

  it("nothing lies on anything vacuously: an entity away from the click overlaps nothing", () => {
    // The line at y = 20 is outside the pickbox; were absence counted as
    // lying-on, it would "overlap" every entity it was asked about.
    expect(overlaps(line(0, 20, 100, 20), line(0, 0, 100, 0), pt(50, 0))).toBe(false);
  });

  it("a non-positive pixel or radius answers no rather than looping or dividing", () => {
    const a = line(0, 0, 100, 0);
    expect(overlapsExactlyAt(hit(a), hit(a), pt(50, 0), R, 0)).toBe(false);
    expect(overlapsExactlyAt(hit(a), hit(a), pt(50, 0), 0, PX)).toBe(false);
  });
});
