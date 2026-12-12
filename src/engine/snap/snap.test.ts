import { describe, expect, test } from "vitest";
import { dist, pt } from "../geometry/vec";
import { Drawing } from "../scene/drawing";
import { makeArc, makeCircle, makeLine, makePolyline, makeText, DEFAULT_APPEARANCE, type Entity } from "../scene/entity";
import { makeHatchFields } from "../scene/hatch";
import { characteristicPoints, DEFAULT_SNAPS, findSnap, perpendicularOn, snapLabel, tangentsOn, type SnapSettings } from "./snap";
import { applyOrtho, applyPolar, constrain, type ConstraintSettings } from "./constrain";

const all = (over: Partial<SnapSettings> = {}): SnapSettings => ({
  endpoint: true,
  midpoint: true,
  center: true,
  quadrant: true,
  node: true,
  insert: true,
  intersection: true,
  // §16.6's apparent intersection is a 3D-pane type: the 2D engine never produces
  // one, and this file's fixtures say so by leaving it off, as the defaults do.
  apparent: false,
  perpendicular: true,
  tangent: true,
  // §2.5's geometric centre — a closed REGION's area centroid. Most fixtures here
  // are lines and arcs, which bound none, so it changes nothing for them; the
  // closed-polyline cases below are where it has an answer to give.
  gcenter: true,
  // §2.5's parallel needs a base point AND an acquired reference, so it is inert
  // in every fixture here that supplies neither.
  parallel: true,
  // §2.5's EXTENSION cannot fire without an acquisition, so leaving it ON here
  // changes no existing answer — every fixture in this file passes none.
  extension: true,
  nearest: true,
  ...over,
});

const only = (k: keyof SnapSettings): SnapSettings =>
  ({ ...Object.fromEntries(Object.keys(DEFAULT_SNAPS).map((x) => [x, false])), [k]: true }) as SnapSettings;

function drawingWith(...build: ((d: Drawing) => void)[]): Drawing {
  const d = new Drawing("d1", "Drawing1");
  for (const b of build) b(d);
  return d;
}

const line = (ax: number, ay: number, bx: number, by: number) => (d: Drawing) =>
  d.add(makeLine(d.nextId(), pt(ax, ay), pt(bx, by), d.activeLayer));

describe("snap types", () => {
  test("endpoint beats midpoint when the cursor is near an end", () => {
    const d = drawingWith(line(0, 0, 10, 0));
    const s = findSnap(d, { cursor: pt(0.3, 0.2), aperture: 1, enabled: all() });
    expect(s?.kind).toBe("endpoint");
    expect(s?.point).toEqual(pt(0, 0));
  });

  test("midpoint is found at the middle", () => {
    const d = drawingWith(line(0, 0, 10, 0));
    const s = findSnap(d, { cursor: pt(5.2, 0.1), aperture: 1, enabled: all() });
    expect(s?.kind).toBe("midpoint");
    expect(s?.point).toEqual(pt(5, 0));
  });

  test("centre and quadrant snaps on a circle", () => {
    const d = drawingWith((x) => x.add(makeCircle(x.nextId(), pt(0, 0), 5, x.activeLayer)));
    expect(findSnap(d, { cursor: pt(0.2, 0.1), aperture: 1, enabled: all() })?.kind).toBe("center");
    const q = findSnap(d, { cursor: pt(5.1, 0.2), aperture: 1, enabled: all() });
    expect(q?.kind).toBe("quadrant");
    expect(q?.point.x).toBeCloseTo(5, 9);
  });

  test("an arc offers only the quadrants its sweep reaches", () => {
    // Quarter arc, East to North: quadrants at 0 and 90 are on it; 180 and 270
    // are not, and offering them would snap to a point that is not on the arc.
    const d = drawingWith((x) =>
      x.add(
        makeArc(x.nextId(), { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, x.activeLayer),
      ),
    );
    expect(findSnap(d, { cursor: pt(10.1, 0.1), aperture: 1, enabled: only("quadrant") })).toBeTruthy();
    expect(findSnap(d, { cursor: pt(-10.1, 0.1), aperture: 1, enabled: only("quadrant") })).toBeNull();
  });

  test("intersection of two crossing lines", () => {
    const d = drawingWith(line(0, 0, 10, 0), line(5, -5, 5, 5));
    const s = findSnap(d, { cursor: pt(5.2, 0.2), aperture: 1, enabled: only("intersection") });
    expect(s?.kind).toBe("intersection");
    expect(s?.point.x).toBeCloseTo(5, 9);
    expect(s?.point.y).toBeCloseTo(0, 9);
  });

  test("no intersection is reported where segments do not actually cross", () => {
    // The infinite lines meet at (5,0) but neither segment reaches it.
    const d = drawingWith(line(0, 0, 1, 0), line(5, 2, 5, 5));
    expect(findSnap(d, { cursor: pt(5, 0), aperture: 2, enabled: only("intersection") })).toBeNull();
  });

  test("perpendicular needs a base point and drops the foot onto the line", () => {
    const d = drawingWith(line(0, 0, 10, 0));
    const base = pt(3, 7);
    // Without a base point there is nothing to be perpendicular to.
    expect(findSnap(d, { cursor: pt(3, 0.2), aperture: 1, enabled: only("perpendicular") })).toBeNull();
    const s = findSnap(d, {
      cursor: pt(3.1, 0.2),
      aperture: 1,
      enabled: only("perpendicular"),
      basePoint: base,
    });
    expect(s?.kind).toBe("perpendicular");
    expect(s?.point.x).toBeCloseTo(3, 9);
    expect(s?.point.y).toBeCloseTo(0, 9);
  });

  /**
   * ⚠⚠ **A LINE is a SEGMENT, and it used to offer a foot on its infinite
   * extension.** With the pick out past the end, a line answered (50,0) — forty
   * units beyond it, in empty space — while a POLYLINE of the same two points
   * answered null. Every sibling withholds: polyline and region do, an arc
   * withholds off its sweep, an ellipse off its own, and a spline is not offered
   * at all. §5.6 says it plainly — "an endpoint is not a perpendicular foot" —
   * and §2.5 forbids a marker that lies about what it found. XLINE and RAY are
   * Draft's infinite entities and are answered by their own case.
   *
   * ⚠ The polyline is the CONTROL, and it is the instrument that found this:
   * asking only "does a line answer something" passes on the broken version.
   */
  test("⚠⚠ perpendicular is WITHHELD past the end of a line, as it is for a polyline", () => {
    const seg = [pt(0, 0), pt(10, 0)] as const;
    const asLine = drawingWith(line(0, 0, 10, 0));
    const asPoly = drawingWith((x) =>
      x.add(
        makePolyline(
          x.nextId(),
          seg.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
          false,
          x.activeLayer,
        ),
      ),
    );
    // The foot of this pick lands at x = 50, four line-lengths past the end.
    const q = {
      cursor: pt(50, 5),
      aperture: 60,
      enabled: only("perpendicular"),
      basePoint: pt(50, 5),
    };
    expect(findSnap(asLine, q)).toBeNull();
    expect(findSnap(asPoly, q)).toBeNull();

    // ⚠ And the in-span foot is untouched — the fix must withhold, not refuse.
    const inside = {
      cursor: pt(5, 3),
      aperture: 60,
      enabled: only("perpendicular"),
      basePoint: pt(5, 3),
    };
    expect(findSnap(asLine, inside)?.point.x).toBeCloseTo(5, 9);
    expect(findSnap(asPoly, inside)?.point.x).toBeCloseTo(5, 9);
  });

  test("tangent from outside a circle, and none from inside", () => {
    const d = drawingWith((x) => x.add(makeCircle(x.nextId(), pt(0, 0), 5, x.activeLayer)));
    const outside = pt(13, 0);
    const s = findSnap(d, {
      // Tangent point for r=5, d=13 is at angle ±acos(5/13) ≈ ±67.4°.
      cursor: pt(5 * Math.cos(1.176), 5 * Math.sin(1.176)),
      aperture: 1.5,
      enabled: only("tangent"),
      basePoint: outside,
    });
    expect(s?.kind).toBe("tangent");
    // The tangent point must satisfy the right-angle condition.
    expect(dist(s!.point, pt(0, 0))).toBeCloseTo(5, 6);
    const v1 = { x: s!.point.x - 0, y: s!.point.y - 0 };
    const v2 = { x: outside.x - s!.point.x, y: outside.y - s!.point.y };
    expect(Math.abs(v1.x * v2.x + v1.y * v2.y)).toBeLessThan(1e-6);

    // From inside there is no tangent at all.
    const inside = pt(1, 0);
    expect(
      findSnap(d, { cursor: pt(5, 0), aperture: 2, enabled: only("tangent"), basePoint: inside }),
    ).toBeNull();
  });

  test("nearest lands on the curve", () => {
    const d = drawingWith((x) => x.add(makeCircle(x.nextId(), pt(0, 0), 5, x.activeLayer)));
    const s = findSnap(d, { cursor: pt(4.4, 0), aperture: 1, enabled: only("nearest") });
    expect(s?.kind).toBe("nearest");
    expect(dist(s!.point, pt(0, 0))).toBeCloseTo(5, 9);
  });

  test("polyline vertices and bulged-span midpoints are snappable", () => {
    const d = drawingWith((x) =>
      x.add(
        makePolyline(
          x.nextId(),
          [
            { x: 0, y: 0, bulge: 1 },
            { x: 10, y: 0, bulge: 0 },
          ],
          false,
          x.activeLayer,
        ),
      ),
    );
    expect(findSnap(d, { cursor: pt(0.2, 0.1), aperture: 1, enabled: only("endpoint") })?.point).toEqual(pt(0, 0));
    // Semicircle apex, not the chord midpoint.
    const m = findSnap(d, { cursor: pt(5, -4.8), aperture: 1, enabled: only("midpoint") });
    expect(m?.point.y).toBeCloseTo(-5, 6);
  });
});

describe("snap priority", () => {
  test("nearest never beats a real characteristic point", () => {
    // The failure this guards: Nearest returns a point ON the line, which is
    // nearly always closer to the cursor than that line's endpoint. Ranking by
    // distance alone would make Nearest swallow every other snap type.
    const d = drawingWith(line(0, 0, 10, 0));
    // Cursor slightly above the line and close to the endpoint. Nearest would be
    // (0.4, 0) at distance 0.30; endpoint is (0,0) at distance 0.50.
    const s = findSnap(d, { cursor: pt(0.4, 0.3), aperture: 2, enabled: all() });
    expect(s?.kind).toBe("endpoint");
  });

  test("distance still decides within a tier", () => {
    const d = drawingWith(line(0, 0, 10, 0));
    // Both endpoints are in aperture; the nearer must win.
    const s = findSnap(d, { cursor: pt(9.5, 0), aperture: 20, enabled: only("endpoint") });
    expect(s?.point).toEqual(pt(10, 0));
  });

  test("an override forces one type and ignores the toggles", () => {
    const d = drawingWith(line(0, 0, 10, 0));
    // Endpoint would normally win here; the override demands midpoint.
    const s = findSnap(d, {
      cursor: pt(0.2, 0),
      aperture: 20,
      enabled: only("endpoint"),
      override: "midpoint",
    });
    expect(s?.kind).toBe("midpoint");
    expect(s?.point).toEqual(pt(5, 0));
  });

  test("nothing outside the aperture is offered", () => {
    const d = drawingWith(line(0, 0, 10, 0));
    expect(findSnap(d, { cursor: pt(0, 5), aperture: 0.5, enabled: all() })).toBeNull();
  });
});

describe("ortho", () => {
  test("dominant axis wins", () => {
    const base = pt(0, 0);
    expect(applyOrtho(base, pt(10, 2)).point).toEqual(pt(10, 0));
    expect(applyOrtho(base, pt(2, 10)).point).toEqual(pt(0, 10));
    expect(applyOrtho(base, pt(-10, 3)).point).toEqual(pt(-10, 0));
    expect(applyOrtho(base, pt(3, -10)).point).toEqual(pt(0, -10));
  });

  test("reports the locked direction", () => {
    expect(applyOrtho(pt(0, 0), pt(10, 1)).angle).toBeCloseTo(0, 9);
    expect(applyOrtho(pt(0, 0), pt(-10, 1)).angle).toBeCloseTo(Math.PI, 9);
  });
});

describe("polar", () => {
  test("snaps to the increment when within the threshold", () => {
    // 46° with a 15° increment snaps to 45°.
    const base = pt(0, 0);
    const cursor = pt(Math.cos(46 * (Math.PI / 180)) * 10, Math.sin(46 * (Math.PI / 180)) * 10);
    const r = applyPolar(base, cursor, 15, 5);
    expect(r).toBeTruthy();
    expect(r!.angle).toBeCloseTo(45 * (Math.PI / 180), 6);
    // Distance along the ray is preserved so the cursor slides, not jumps.
    expect(dist(base, r!.point)).toBeCloseTo(10, 6);
  });

  test("leaves the cursor free outside the threshold", () => {
    const cursor = pt(Math.cos(52 * (Math.PI / 180)) * 10, Math.sin(52 * (Math.PI / 180)) * 10);
    expect(applyPolar(pt(0, 0), cursor, 15, 3)).toBeNull();
  });

  test("handles the wrap at ±180°", () => {
    // 179° should snap to 180° with a 15° increment, not fail on the wrap.
    const cursor = pt(Math.cos(179 * (Math.PI / 180)) * 10, Math.sin(179 * (Math.PI / 180)) * 10);
    const r = applyPolar(pt(0, 0), cursor, 15, 5);
    expect(r).toBeTruthy();
    expect(Math.abs(Math.abs(r!.angle) - Math.PI)).toBeLessThan(1e-6);
  });
});

describe("the constraint pipeline", () => {
  const settings = (over: Partial<ConstraintSettings> = {}): ConstraintSettings => ({
    gridSnap: false,
    snapSpacing: 1,
    ortho: false,
    polar: false,
    polarIncrement: 15,
    polarThreshold: 5,
    osnap: true,
    snaps: all({ nearest: false }),
    ...over,
  });

  test("object snap OVERRIDES ortho", () => {
    // The precedence rule from spec.md §1.2 that matters most: with Ortho on, a
    // cursor inside an endpoint's aperture must still land on the endpoint. A
    // drafter must be able to grab geometry without reaching for F8 first.
    const d = drawingWith(line(0, 10, 10, 10));
    const r = constrain(d, pt(9.8, 9.8), 1, settings({ ortho: true }), pt(0, 0));
    expect(r.snap?.kind).toBe("endpoint");
    expect(r.point).toEqual(pt(10, 10));
    // Ortho from (0,0) would have forced y = 0; the snap won instead.
    expect(r.point.y).not.toBe(0);
  });

  test("ortho applies when no snap is in range", () => {
    const d = drawingWith(line(0, 100, 10, 100));
    const r = constrain(d, pt(10, 2), 1, settings({ ortho: true }), pt(0, 0));
    expect(r.snap).toBeNull();
    expect(r.point).toEqual(pt(10, 0));
    expect(r.trackingAngle).toBeCloseTo(0, 9);
  });

  test("grid snap rounds when nothing else applies", () => {
    const d = drawingWith();
    const r = constrain(d, pt(3.4, 7.6), 1, settings({ gridSnap: true, snapSpacing: 1 }), null);
    expect(r.point).toEqual(pt(3, 8));
  });

  test("shift inverts ortho in both directions", () => {
    const d = drawingWith();
    const base = pt(0, 0);
    // Ortho off + shift held = engaged.
    const on = constrain(d, pt(10, 2), 1, settings({ ortho: false }), base, true);
    expect(on.point).toEqual(pt(10, 0));
    // Ortho on + shift held = suspended.
    const off = constrain(d, pt(10, 2), 1, settings({ ortho: true }), base, true);
    expect(off.point).toEqual(pt(10, 2));
  });

  test("osnap disabled means no snapping at all", () => {
    const d = drawingWith(line(0, 0, 10, 0));
    const r = constrain(d, pt(0.1, 0.1), 1, settings({ osnap: false }), null);
    expect(r.snap).toBeNull();
    expect(r.point).toEqual(pt(0.1, 0.1));
  });

  test("an override works even with osnap globally off", () => {
    // Shift+right-click must function as a deferred override regardless of the
    // master toggle (spec.md §2.5).
    const d = drawingWith(line(0, 0, 10, 0));
    const r = constrain(d, pt(0.2, 0.1), 1, settings({ osnap: false }), null, false, "endpoint");
    expect(r.snap?.kind).toBe("endpoint");
  });

  test('a "none" override suppresses snapping even with osnap ON', () => {
    // The override menu's None entry (spec.md §2.5). It is NOT the same as
    // clearing the override: with OSNAP on — which is when a drafter reaches for
    // None — clearing would leave the endpoint snap firing, so None would be a
    // no-op precisely when it is wanted.
    const d = drawingWith(line(0, 0, 10, 0));
    const armed = constrain(d, pt(0.2, 0.1), 1, settings(), null, false, "none");
    expect(armed.snap).toBeNull();
    expect(armed.point).toEqual(pt(0.2, 0.1));

    // Same cursor, same drawing, no override: the endpoint takes it. Without
    // this half the test above would pass even if snapping were broken outright.
    const unarmed = constrain(d, pt(0.2, 0.1), 1, settings(), null, false, null);
    expect(unarmed.snap?.kind).toBe("endpoint");

    // HONEST NOTE, so nobody "simplifies" the guard away on the strength of this
    // test: removing `override !== "none"` from constrain does NOT fail here.
    // The behaviour is over-determined — findSnap given "none" builds an enabled
    // map with every real kind false and returns null anyway. What actually pins
    // the guard is the TYPE CHECKER: it is the narrowing that lets a
    // SnapOverride be passed to a SnapKind parameter, so `npm run build` fails
    // without it. Verified by mutation, 2026-07-25.
  });

  test("a type override beats a higher-priority snap in range", () => {
    // Endpoint outranks midpoint (tier 1 vs tier 2), so forcing midpoint has to
    // defeat the tier system, not merely filter ties. The cursor sits nearer the
    // endpoint to make the point.
    const d = drawingWith(line(0, 0, 10, 0));
    const forced = constrain(d, pt(4.6, 0.1), 5, settings(), null, false, "midpoint");
    expect(forced.snap?.kind).toBe("midpoint");
    expect(forced.point).toEqual(pt(5, 0));

    const free = constrain(d, pt(4.6, 0.1), 5, settings(), null, false, null);
    expect(free.snap?.kind).toBe("endpoint");
  });

  test("without a base point ortho and polar are inert", () => {
    const d = drawingWith();
    const r = constrain(d, pt(3.7, 2.2), 1, settings({ ortho: true, polar: true }), null);
    expect(r.point).toEqual(pt(3.7, 2.2));
    expect(r.trackingAngle).toBeNull();
  });
});

describe("the INSERTION snap (spec.md §2.5, §14 gap 10)", () => {
  test("finds a BLOCK REFERENCE's insertion point", () => {
    // The point the reference is positioned by, and the one another should line
    // up with. Its CONTENTS still offer nothing — that needs the definition
    // table, and half of §14 gap 10 remains.
    const d = new Drawing("d", "t");
    d.setBlock({ id: "B", name: "B", basePoint: pt(0, 0), entities: [] });
    d.add({
      id: "R",
      type: "blockref",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      definitionId: "B",
      at: pt(7, 3),
      rotation: 0,
      scale: { x: 1, y: 1 },
    });
    const got = findSnap(d, { cursor: pt(7.2, 3.1), aperture: 2, enabled: DEFAULT_SNAPS });
    expect(got?.kind).toBe("insert");
    expect(got?.point).toEqual({ x: 7, y: 3 });
  });

  test("BEATS Nearest, which would otherwise swallow it", () => {
    // An insertion point is an AUTHORED position, so it is tiered with endpoints
    // rather than with the derived snaps. Nearest returns a point ON a curve and
    // is almost always closer, so without the tiering a label sitting on a line
    // could never be snapped to.
    const d = new Drawing("d", "t");
    d.add(makeLine("L", pt(-10, 0), pt(10, 0), "0"));
    d.add(makeText("T", pt(0, 0), "x", 2, "0"));
    const got = findSnap(d, {
      cursor: pt(0.3, 0.2),
      aperture: 3,
      enabled: { ...DEFAULT_SNAPS, nearest: true },
    });
    expect(got?.kind).toBe("insert");
  });

  test("is offered as its own OVERRIDE, not borrowed from a neighbour", () => {
    // §2.5's rule that a marker must not lie about what it found is the whole
    // reason this is a distinct kind: forcing Insertion must find the insertion
    // point and nothing else.
    const d = new Drawing("d", "t");
    d.add(makeLine("L", pt(0, 0), pt(10, 0), "0"));
    d.add(makeText("T", pt(1, 0), "x", 2, "0"));
    const got = findSnap(d, {
      cursor: pt(0.4, 0),
      aperture: 3,
      enabled: DEFAULT_SNAPS,
      override: "insert",
    });
    expect(got?.kind).toBe("insert");
    expect(got?.point).toEqual({ x: 1, y: 0 });
  });

  test("snaps to a block's CONTENTS, placed", () => {
    // The other half of §14 gap 10. A door symbol's hinge is an ENDPOINT of the
    // geometry inside the definition, and reaching it is routine drafting — so
    // the reference's own insertion point was never the whole answer.
    const d = new Drawing("d", "t");
    d.setBlock({
      id: "B",
      name: "B",
      basePoint: pt(0, 0),
      entities: [makeLine("inner", pt(0, 0), pt(4, 0), "0")],
    });
    d.add({
      id: "R",
      type: "blockref",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      definitionId: "B",
      at: pt(10, 10),
      rotation: 0,
      scale: { x: 1, y: 1 },
    });
    // The inner line's far endpoint lands at (14, 10) once placed.
    const got = findSnap(d, { cursor: pt(13.8, 10.1), aperture: 1, enabled: DEFAULT_SNAPS });
    expect(got?.kind).toBe("endpoint");
    expect(got?.point.x).toBeCloseTo(14, 9);
    expect(got?.point.y).toBeCloseTo(10, 9);
  });

  test("follows the reference's ROTATION and SCALE", () => {
    // The contents are placed, not merely offset — a snap that ignored the
    // reference's transform would put a marker where the geometry is not, which
    // is the failure §2.5 forbids in its most literal form.
    const d = new Drawing("d", "t");
    d.setBlock({
      id: "B",
      name: "B",
      basePoint: pt(0, 0),
      entities: [makeLine("inner", pt(0, 0), pt(4, 0), "0")],
    });
    d.add({
      id: "R",
      type: "blockref",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      definitionId: "B",
      at: pt(0, 0),
      rotation: Math.PI / 2,
      scale: { x: 2, y: 2 },
    });
    // Turned a quarter and doubled, the far endpoint is at (0, 8).
    const got = findSnap(d, { cursor: pt(0.2, 7.9), aperture: 1, enabled: DEFAULT_SNAPS });
    expect(got?.kind).toBe("endpoint");
    expect(got?.point.x).toBeCloseTo(0, 6);
    expect(got?.point.y).toBeCloseTo(8, 6);
  });

  test("reports the REFERENCE as the owner, not the definition's entity", () => {
    // A definition's entities are not in the drawing, so an id pointing at one
    // would dangle for every consumer that looks the owner up.
    const d = new Drawing("d", "t");
    d.setBlock({
      id: "B",
      name: "B",
      basePoint: pt(0, 0),
      entities: [makeLine("inner", pt(0, 0), pt(4, 0), "0")],
    });
    d.add({
      id: "R",
      type: "blockref",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      definitionId: "B",
      at: pt(0, 0),
      rotation: 0,
      scale: { x: 1, y: 1 },
    });
    const got = findSnap(d, { cursor: pt(3.9, 0.1), aperture: 1, enabled: DEFAULT_SNAPS });
    expect(got?.entityId).toBe("R");
  });

  test("survives a CYCLIC definition loaded from a file", () => {
    // `setBlock` refuses a definition that would cycle, so the normal door into
    // the table cannot produce one — an earlier version of this test used it and
    // therefore proved nothing, passing whether or not the walk was capped.
    //
    // `setBlocks` is the FILE-LOAD door and does not check: it replaces the table
    // wholesale. So a malformed file can put a cycle in front of this walk, and
    // without the depth cap it would not return.
    const d = new Drawing("d", "t");
    d.setBlocks([
      {
        id: "B",
        name: "B",
        basePoint: pt(0, 0),
        entities: [
          makeLine("inner", pt(0, 0), pt(4, 0), "0"),
          {
            id: "self",
            type: "blockref",
            layerId: "0",
            ...DEFAULT_APPEARANCE,
            definitionId: "B",
            at: pt(1, 0),
            rotation: 0,
            scale: { x: 1, y: 1 },
          },
        ],
      },
    ]);
    d.add({
      id: "R",
      type: "blockref",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      definitionId: "B",
      at: pt(0, 0),
      rotation: 0,
      scale: { x: 1, y: 1 },
    });
    const got = findSnap(d, { cursor: pt(3.9, 0.1), aperture: 1, enabled: DEFAULT_SNAPS });
    expect(got?.kind).toBe("endpoint");
  });

  test("the block table itself refuses a cycle at the normal door", () => {
    // Which is why the cap is defence at a boundary rather than the only guard.
    const d = new Drawing("d", "t");
    expect(
      d.setBlock({
        id: "B",
        name: "B",
        basePoint: pt(0, 0),
        entities: [
          {
            id: "self",
            type: "blockref",
            layerId: "0",
            ...DEFAULT_APPEARANCE,
            definitionId: "B",
            at: pt(0, 0),
            rotation: 0,
            scale: { x: 1, y: 1 },
          },
        ],
      }),
    ).toBe(false);
  });

  test("labels itself the way other CAD programs do", () => {
    expect(snapLabel("insert")).toBe("Insertion");
  });
});

/**
 * §2.5's GEOMETRIC CENTRE, through the ENGINE rather than through the maths.
 *
 * `centroid.test.ts` proves the arithmetic — the L-shape, the bulged circle, the
 * hatch islands. These prove the wiring, which is a different claim and the one
 * that was actually at risk: a producer can be exactly right and still be
 * unreachable because the kind never reaches `characteristicPoints`, or because
 * it loses a tier contest it should win.
 */
describe("the geometric centre snap", () => {
  const lShape = (d: Drawing) =>
    d.add(
      makePolyline(
        d.nextId(),
        [
          { ...pt(0, 0), bulge: 0 },
          { ...pt(6, 0), bulge: 0 },
          { ...pt(6, 2), bulge: 0 },
          { ...pt(2, 2), bulge: 0 },
          { ...pt(2, 6), bulge: 0 },
          { ...pt(0, 6), bulge: 0 },
        ],
        true,
        d.activeLayer,
      ),
    );

  test("fires at the AREA centroid, not the middle of the extent", () => {
    // (2.2, 2.2) by hand — see `centroid.test.ts`. The bounds centre is (3, 3),
    // which is 1.13 away, so an aperture of 0.5 around the true answer cannot be
    // satisfied by the wrong one: this asserts WHICH point, not merely that some
    // point came back.
    const d = drawingWith(lShape);
    const s = findSnap(d, { cursor: pt(2.3, 2.1), aperture: 0.5, enabled: only("gcenter") });
    expect(s?.kind).toBe("gcenter");
    expect(s?.point.x).toBeCloseTo(2.2, 9);
    expect(s?.point.y).toBeCloseTo(2.2, 9);
    expect(findSnap(d, { cursor: pt(3, 3), aperture: 0.5, enabled: only("gcenter") })).toBeNull();
  });

  test("an ENDPOINT still beats it — tier 0 over tier 1", () => {
    // The L's corner at (2,2) and its centroid at (2.2,2.2) are a quarter of a
    // unit apart, so a wide aperture puts both in the running at once. A drafter
    // aiming at the corner must get the corner.
    const d = drawingWith(lShape);
    const s = findSnap(d, { cursor: pt(2.05, 2.05), aperture: 1, enabled: all() });
    expect(s?.kind).toBe("endpoint");
    expect(s?.point).toEqual(pt(2, 2));
  });

  test("an OPEN polyline offers none — it bounds no region", () => {
    const d = drawingWith((x) =>
      x.add(
        makePolyline(
          x.nextId(),
          [
            { ...pt(0, 0), bulge: 0 },
            { ...pt(6, 0), bulge: 0 },
            { ...pt(6, 6), bulge: 0 },
          ],
          false,
          x.activeLayer,
        ),
      ),
    );
    // Anywhere inside the triangle it would enclose if it were closed.
    for (const c of [pt(4, 2), pt(3, 1), pt(5, 4)]) {
      expect(findSnap(d, { cursor: c, aperture: 3, enabled: only("gcenter") })).toBeNull();
    }
  });

  test("a HATCH offers its centroid and still offers no outline", () => {
    // The one entity that can answer this and nothing else: §7.6 knows which
    // loops are islands, and its boundary entities — which are not in this
    // drawing — are what would otherwise carry the edges.
    const d = drawingWith((x) =>
      x.add({
        id: x.nextId(),
        layerId: x.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...makeHatchFields(
          [],
          [
            [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)],
            [pt(1, 1), pt(3, 1), pt(3, 3), pt(1, 3)],
          ],
        ),
      }),
    );
    // Outer 100 at (5,5) less island 4 at (2,2) → 5.125, both axes.
    const s = findSnap(d, { cursor: pt(5.2, 5.2), aperture: 0.5, enabled: all() });
    expect(s?.kind).toBe("gcenter");
    expect(s?.point.x).toBeCloseTo(5.125, 9);
    // Its outline is still not snappable — the corner of the outer loop offers
    // nothing, which is the rule this entity had before and keeps.
    expect(findSnap(d, { cursor: pt(0.1, 0.1), aperture: 1, enabled: all() })).toBeNull();
  });

  test("the override forces it, and forcing it where there is none finds nothing", () => {
    const d = drawingWith(lShape);
    // Shift+right-click Geometric centre, then pick at the L's own corner: the
    // override ignores the toggles and the tiers alike, so the centroid wins a
    // contest the endpoint would otherwise take.
    const forced = findSnap(d, {
      cursor: pt(2.05, 2.05),
      aperture: 1,
      enabled: all(),
      override: "gcenter",
    });
    expect(forced?.kind).toBe("gcenter");
    const none = drawingWith(line(0, 0, 10, 0));
    expect(
      findSnap(none, { cursor: pt(5, 0), aperture: 5, enabled: all(), override: "gcenter" }),
    ).toBeNull();
  });
});

/**
 * §2.5's PARALLEL through the ENGINE — `parallel.test.ts` proves the geometry,
 * these prove it can be reached.
 *
 * ⚠⚠ The case that matters most is the one in EMPTY SPACE. Parallel answers a
 * point on a track through the base point, which is nowhere near any entity, so
 * the R-tree finds nothing there — and `findSnap` has an early-out on an empty
 * neighbourhood that made EXTENSION unreachable by construction until somebody
 * noticed. This is the same trap two types later, and it is asserted rather than
 * hoped for.
 */
describe("the parallel snap", () => {
  const wall = (d: Drawing) =>
    d.add(makeLine(d.nextId(), pt(0, 20), pt(10, 20), d.activeLayer));
  const eastRef = [{ dir: pt(1, 0), entityId: "e1" }];

  test("offers a point on the track through the base point", () => {
    const d = drawingWith(wall);
    const s = findSnap(d, {
      cursor: pt(7, 0.4),
      aperture: 1,
      enabled: all(),
      basePoint: pt(0, 0),
      parallelRefs: eastRef,
    });
    expect(s?.kind).toBe("parallel");
    expect(s?.point.x).toBeCloseTo(7, 9);
    expect(s?.point.y).toBeCloseTo(0, 9);
  });

  test("⚠ fires where there is NO GEOMETRY — the early-out trap", () => {
    // An EMPTY drawing: nothing for the R-tree to return, which is exactly the
    // condition that made Extension unreachable. If the early-out ran before the
    // parallel candidates were built, this would be null.
    const d = drawingWith();
    const s = findSnap(d, {
      cursor: pt(40, 0.5),
      aperture: 1,
      enabled: all(),
      basePoint: pt(0, 0),
      parallelRefs: eastRef,
    });
    expect(s?.kind).toBe("parallel");
    expect(s?.point.x).toBeCloseTo(40, 9);
  });

  test("needs BOTH a base point and a reference", () => {
    const d = drawingWith();
    const q = { cursor: pt(40, 0.5), aperture: 1, enabled: all() };
    expect(findSnap(d, { ...q, parallelRefs: eastRef })).toBeNull();
    expect(findSnap(d, { ...q, basePoint: pt(0, 0) })).toBeNull();
  });

  test("an ENDPOINT under the cursor still beats it — tier 0 over tier 2", () => {
    // The wall's own end sits on the track, so both are in the running at once.
    // A drafter aiming at the corner must get the corner.
    const d = drawingWith(wall);
    const s = findSnap(d, {
      cursor: pt(0.2, 20.2),
      aperture: 1,
      enabled: all(),
      basePoint: pt(0, 0),
      parallelRefs: [{ dir: pt(0, 1), entityId: "e1" }],
    });
    expect(s?.kind).toBe("endpoint");
  });

  test("offers nothing AT the base point, where the drafter already is", () => {
    const d = drawingWith();
    expect(
      findSnap(d, {
        cursor: pt(0, 0),
        aperture: 1,
        enabled: all(),
        basePoint: pt(0, 0),
        parallelRefs: eastRef,
      }),
    ).toBeNull();
  });
});

/**
 * §6.10's ARRAY, in the snap engine.
 *
 * ⚠⚠ **An array offered NOTHING, and a block reference offers everything.** The
 * two are the same shape of object — one entity standing for many copies of some
 * geometry — and `case "blockref"` has recursed into its definition since §14's
 * gap 10, on the argument that "a door symbol's hinge is an endpoint of the
 * geometry inside the definition, and snapping to it is routine". Every word of
 * that is true of an arrayed door. Measured before the fix: an array resolving
 * to four items answered no endpoint, no centre, no quadrant and no midpoint.
 *
 * ⚠ `characteristicPoints` handles 14 of the `Entity` union's 17 members and a
 * missing case does not fail `tsc`, because the switch is followed by a return.
 * `region` was one of the three; this is the second. `xline` is the third and is
 * a DECISION rather than an omission — an infinite line arguably has no
 * characteristic point — so it is left alone and recorded.
 *
 * ⚠⚠ **The members are DELIBERATELY DIFFERENT — a line and a CIRCLE.** An array
 * of identical squares cannot tell which member owns a snap point, which is the
 * same blindness a square has about which vertex owns a bulge. And the columns
 * are spaced far enough apart that the two PLACEMENTS are distinguishable too:
 * a grid whose items overlap could not say which copy answered.
 */
/**
 * §5.9's construction lines in the snap engine: one entity type, two answers.
 *
 * ⚠⚠ **A RAY's START was unsnappable.** `characteristicPoints` had no `case
 * "xline"` at all, so a ray offered `nearest` and nothing else — its own origin,
 * the single point the entity uniquely owns, could not be snapped to. A drafter
 * who draws a ray from a corner and wants to come back to it could not.
 *
 * ⚠⚠ **They were one case because `closestOnXLine` serves both**, which is right
 * for NEAREST — "what point on this is closest" — and wrong for characteristic
 * points, where the question is "what does this entity HAVE". An xline is
 * infinite both ways and has none. **Two cases sharing an implementation is not
 * two cases sharing an answer.**
 *
 * ⚠ The xline's emptiness is now a stated decision rather than a fallthrough,
 * and the RAY is the control that says so: `[]` and "no case" are
 * indistinguishable from the return value alone, which is exactly how §5.14's
 * region went unsnappable for a day.
 */
/**
 * §2.5's PERPENDICULAR: the CURSOR chooses the span, the BASE defines the foot.
 *
 * ⚠⚠ **`perpendicularOnSegments` returned the ONE foot nearest the base, which
 * threw away the only thing the drafter had said.** A perpendicular pick means
 * "drop a foot from my previous point onto THAT edge" — and the edge is named by
 * the cursor, because the aperture is around the cursor and the entity under it
 * is the one indicated. Distance from the base names nothing the drafter chose.
 *
 * Measured on the fixture below before the change: it answered `(40, 14)`, the
 * upright's foot, **13.7 units from the cursor**, and `findSnap` then discarded
 * it for falling outside the aperture — so the drafter pointed at an edge and
 * received **nothing at all**.
 *
 * ⚠ **No curvature is involved**, which is not what anyone expected: two
 * straight spans are enough. The array case merely inherited it, and fixing it
 * in `perpendicularOnSegments` gives every polyline, region and array the fix at
 * once — the same argument that made `loopMoment` an extraction.
 *
 * ⚠⚠ **The fix is to stop choosing here, not to pass the cursor down.**
 * `tangentsOn` — the function immediately beside this one at BOTH call sites —
 * has always returned every candidate and let `findSnap` rank by aperture and
 * cursor distance. The function that cannot know the cursor stops deciding, and
 * the one that already decides needed no new argument.
 */
describe("§2.5 PERPENDICULAR offers every foot, and the cursor picks", () => {
  /** Horizontal (0,0)→(40,0), then upright (40,0)→(40,20). */
  const bent = (): Drawing => {
    const d = new Drawing("d", "test");
    d.add(
      makePolyline(
        "P",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 40, y: 0, bulge: 0 },
          { x: 40, y: 20, bulge: 0 },
        ],
        false,
        d.activeLayer,
      ),
    );
    return d;
  };

  /**
   * ⚠ The base is chosen so BOTH feet are genuinely valid and the WRONG one is
   * nearer it. From (35,14): the horizontal's foot is (35,0), 14 away and inside
   * its span; the upright's is (40,14), 5 away and also inside. A base whose
   * horizontal foot fell off the end would reproduce the same silence for an
   * entirely different reason — which is what this fixture did on its first
   * attempt, and the symptom looked identical.
   */
  const BASE = pt(35, 14);

  test("⚠⚠ it returns BOTH feet, rather than choosing by distance from the base", () => {
    const poly = bent().get("P")!;
    const feet = perpendicularOn(poly, BASE);
    expect(feet).toHaveLength(2);
    expect(feet.map((f) => [f.x, f.y])).toEqual(
      expect.arrayContaining([
        [35, 0],
        [40, 14],
      ]),
    );
  });

  test("⚠⚠ and the drafter pointing at the STRAIGHT span gets its foot, not silence", () => {
    const s = findSnap(bent(), {
      cursor: pt(35, 0.3),
      aperture: 1.5,
      enabled: only("perpendicular"),
      basePoint: BASE,
    });
    expect(s?.kind, "the pick returned nothing at all").toBe("perpendicular");
    expect(s?.point.x).toBeCloseTo(35, 9);
    expect(s?.point.y).toBeCloseTo(0, 9);
  });

  test("⚠ and pointing at the UPRIGHT still gets the upright's — both are reachable", () => {
    const s = findSnap(bent(), {
      cursor: pt(39.8, 14),
      aperture: 1.5,
      enabled: only("perpendicular"),
      basePoint: BASE,
    });
    expect(s?.kind).toBe("perpendicular");
    expect(s?.point.x).toBeCloseTo(40, 9);
    expect(s?.point.y).toBeCloseTo(14, 9);
  });

  /**
   * ⚠ Offering more candidates must not offer a WRONG one: a foot off the end of
   * every span is still withheld, which is the containment rule the line case
   * was fixed to obey earlier today.
   */
  test("⚠ a foot off the end of every span is still withheld", () => {
    const poly = bent().get("P")!;
    // From far left, the horizontal's foot is at x = -20, outside its span; the
    // upright's is at y = 5 but x = 40, also a projection off to the side.
    expect(perpendicularOn(poly, pt(-20, 9)).map((f) => [f.x, f.y])).toEqual([[40, 9]]);
  });
});

describe("§5.9 a RAY offers its start; an XLINE offers nothing", () => {
  const construction = (ray: boolean): Drawing => {
    const d = new Drawing("d", "test");
    d.add({
      id: "X",
      type: "xline",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(5, 5),
      dir: pt(1, 0),
      ...(ray ? { ray: true } : {}),
    } as unknown as Entity);
    return d;
  };
  const endpointAt = (d: Drawing) =>
    findSnap(d, { cursor: pt(5.2, 5.1), aperture: 1, enabled: only("endpoint") });

  test("⚠⚠ a RAY offers its START as an endpoint — it offered none", () => {
    const s = endpointAt(construction(true));
    expect(s?.kind).toBe("endpoint");
    expect(s?.point).toEqual(pt(5, 5));
  });

  test("⚠⚠ an XLINE offers none, and the RAY above is the control that it is DECIDED", () => {
    // Same entity type, same coordinates, same aperture — only `ray` differs. An
    // empty answer here cannot be a missing case, because the case answers next
    // door.
    expect(endpointAt(construction(false))).toBeNull();
  });

  test("⚠ neither offers a midpoint or a centre — an infinite line has no middle", () => {
    for (const ray of [true, false]) {
      const d = construction(ray);
      for (const kind of ["midpoint", "center", "quadrant"] as const) {
        expect(findSnap(d, { cursor: pt(5.2, 5.1), aperture: 1, enabled: only(kind) })).toBeNull();
      }
    }
  });

  /**
   * ⚠ NEAREST is unchanged for both, and that is the point of the split: the
   * implementation they share still serves them both, and only the
   * characteristic-point question was answered separately.
   */
  test("⚠ and NEAREST still answers for both, from the shared implementation", () => {
    for (const ray of [true, false]) {
      const s = findSnap(construction(ray), {
        cursor: pt(9, 5.2),
        aperture: 1,
        enabled: only("nearest"),
      });
      expect(s?.kind).toBe("nearest");
      expect(s?.point.y).toBeCloseTo(5, 9);
    }
  });
});

describe("§6.10 an ARRAY snaps to its items", () => {
  const arrayScene = (): Drawing => {
    const d = new Drawing("d", "test");
    const line = { ...makeLine("L", pt(0, 0), pt(2, 0), "0"), consumedBy: "A" } as Entity;
    const circ = { ...makeCircle("C", pt(0, 4), 1, "0"), consumedBy: "A" } as Entity;
    d.addMany([
      line,
      circ,
      {
        id: "A",
        type: "array",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        at: pt(1, 2),
        sourceIds: ["L", "C"],
        params: {
          kind: "rectangular",
          columns: 2,
          rows: 1,
          columnSpacing: 20,
          rowSpacing: 5,
          angle: 0,
        },
        placements: [],
      } as unknown as Entity,
    ]);
    return d;
  };

  const at = (d: Drawing, kind: keyof SnapSettings, cursor: ReturnType<typeof pt>) =>
    findSnap(d, { cursor, aperture: 0.6, enabled: only(kind) });

  test("⚠⚠ the FIRST placement's line offers its endpoint — it offered none", () => {
    const s = at(arrayScene(), "endpoint", pt(0, 0));
    expect(s?.kind).toBe("endpoint");
    expect(s?.point.x).toBeCloseTo(0, 9);
  });

  test("⚠⚠ and the SECOND placement's too, 20 along — not just the source's own", () => {
    const s = at(arrayScene(), "endpoint", pt(20, 0));
    expect(s?.kind).toBe("endpoint");
    expect(s?.point.x).toBeCloseTo(20, 9);
  });

  test("⚠ the CIRCLE member offers a centre and a quadrant, which the line cannot", () => {
    const d = arrayScene();
    expect(at(d, "center", pt(20, 4))?.point.x).toBeCloseTo(20, 9);
    expect(at(d, "quadrant", pt(21, 4))?.point.x).toBeCloseTo(21, 9);
  });

  /**
   * ⚠⚠ The candidate carries the ARRAY's id, exactly as a block reference's
   * contents carry the reference's. The items are TRANSIENT — never in the
   * entity table, never in the spatial index — so an id naming one would dangle
   * the moment anything tried to select or re-read it.
   */
  test("⚠⚠ every candidate names the ARRAY, never one of its transient items", () => {
    const s = at(arrayScene(), "endpoint", pt(20, 0));
    expect(s?.entityId).toBe("A");
  });

  /**
   * ⚠ A caller that cannot resolve items gets nothing rather than a guess —
   * `snap3d` passes no resolver, so an array is inert there, and that is the
   * honest answer rather than a marker over geometry it cannot place.
   */
  /**
   * §2.5's NEAREST and PERPENDICULAR on an array.
   *
   * ⚠⚠ **`nearestOn`'s null carried a RECORDED reason that had stopped being
   * true.** It read: "an array's geometry belongs to its sources and needs the
   * drawing to resolve, which this module does not have… Snapping to array ITEMS
   * is a real loss and is recorded in spec.md rather than faked". Correct when
   * written, and false once the items arrived as a RESOLVER — no drawing needed.
   * The sibling that invalidated it is `characteristicPoints`' own array case,
   * landed an hour earlier: the same shape as `gcenter`'s tessellation argument,
   * except this time the code that outdated the reason was mine.
   *
   * ⚠⚠ **`perpendicularOn` grouped `array` with `solid` under ONE reason that
   * only fitted the solid.** A footprint's four edges are genuinely ambiguous
   * without a pick; an array's items each answer for themselves exactly as they
   * do outside one. Two cases sharing a `return null` is not two cases sharing a
   * reason.
   */
  test("⚠⚠ NEAREST finds the item nearest the cursor, on either placement", () => {
    const d = arrayScene();
    // The line source spans x 0..2; the second placement puts a copy at 20..22.
    expect(at(d, "nearest", pt(1, 0.2))?.point.x).toBeCloseTo(1, 6);
    const far = at(d, "nearest", pt(21, 0.2));
    expect(far?.kind).toBe("nearest");
    expect(far?.point.x, "answered the source's copy, not the placed one").toBeCloseTo(21, 6);
  });

  test("⚠ NEAREST reaches the CIRCLE member too, which the line cannot answer for", () => {
    // On the second circle's rim, which is centred (20,4) with radius 1.
    const s = at(arrayScene(), "nearest", pt(20, 5.2));
    expect(s?.kind).toBe("nearest");
    expect(s?.point.y).toBeCloseTo(5, 6);
  });

  /**
   * ⚠⚠ **A LINE-ONLY array here, and the reason is a real limitation rather
   * than fixture convenience.** `perpendicularOn` receives the BASE point and
   * never the cursor, so it must choose among its items by distance from the
   * BASE — which is exactly what `perpendicularOnSegments` already does across a
   * polyline's spans. With a circle member in range the circle's foot is nearer
   * the base, wins, and then falls outside the cursor's aperture, so the drafter
   * gets nothing at all. That is pre-existing behaviour inherited unchanged, not
   * something this case introduced, and it is reported rather than quietly
   * altered: choosing by cursor instead would be a §2.5 decision about what a
   * perpendicular pick means.
   */
  test("⚠⚠ PERPENDICULAR drops a foot onto an arrayed line — it offered none", () => {
    const d = new Drawing("d", "test");
    d.addMany([
      { ...makeLine("L", pt(0, 0), pt(2, 0), "0"), consumedBy: "A" } as Entity,
      {
        id: "A", type: "array", layerId: "0", ...DEFAULT_APPEARANCE,
        at: pt(1, 0), sourceIds: ["L"],
        params: { kind: "rectangular", columns: 2, rows: 1, columnSpacing: 20, rowSpacing: 5, angle: 0 },
        placements: [],
      } as unknown as Entity,
    ]);
    const s = findSnap(d, {
      cursor: pt(21, 0.2),
      aperture: 0.6,
      enabled: only("perpendicular"),
      basePoint: pt(21, 3),
    });
    expect(s?.kind).toBe("perpendicular");
    // ⚠ The SECOND placement's copy, 20 along — not the source's own.
    expect(s?.point.x).toBeCloseTo(21, 6);
    expect(s?.point.y).toBeCloseTo(0, 6);
    expect(s?.entityId, "the foot must name the ARRAY, not a transient item").toBe("A");
  });

  /**
   * ⚠⚠ A perpendicular foot is DERIVED, so its own coordinates can be small
   * while the span it came from reaches far — which is exactly the case the
   * four-ulp representability floor exists for. An arrayed line inherits that
   * floor through `perpendicularOnSegments` rather than needing its own, and
   * this says so rather than assuming it.
   */
  test("⚠⚠ and it survives survey coordinates, through the floor it inherits", () => {
    for (const ox of [0, 1e6, 1e7, 1e8]) {
      const d = new Drawing("d", "test");
      d.addMany([
        { ...makeLine("L", pt(ox, 0), pt(ox + 10, 0), "0"), consumedBy: "A" } as Entity,
        {
          id: "A", type: "array", layerId: "0", ...DEFAULT_APPEARANCE,
          at: pt(ox + 5, 0), sourceIds: ["L"],
          params: { kind: "rectangular", columns: 2, rows: 1, columnSpacing: 100, rowSpacing: 5, angle: 0 },
          placements: [],
        } as unknown as Entity,
      ]);
      const s = findSnap(d, {
        cursor: pt(ox + 104, 0.3),
        aperture: 4,
        enabled: only("perpendicular"),
        basePoint: pt(ox + 104, 6),
      });
      expect(s, `no foot at an offset of ${ox}`).not.toBeNull();
      expect(s!.point.x - ox).toBeCloseTo(104, 6);
    }
  });

  /**
   * §2.5's TANGENT on an array — the LAST of the four snap paths to learn about
   * one, after `characteristicPoints`, `nearestOn` and `perpendicularOn`.
   *
   * ⚠⚠ An arrayed CIRCLE had no tangent at all. `tangentsOn` returned `[]` for
   * every type but `circle` and `arc`, so the shape §14's gap 10 already settled
   * for a block reference — one entity standing for many copies offers what the
   * copies offer — stopped at the array.
   *
   * ⚠ The fixture's members are a line and a CIRCLE on purpose: only the circle
   * can answer a tangent, so a result proves the walk reached the right member
   * rather than merely reaching one.
   */
  test("⚠⚠ TANGENT reaches an arrayed circle, on the SECOND placement too", () => {
    const d = arrayScene();
    // The circles are centred (0,4) and (20,4), radius 1. From well below the
    // second one, its two tangents sit near it and nowhere near the first.
    const from = pt(20, -6);
    const tans = tangentsOn(d.get("A")!, from, (x) =>
      x.type === "array" ? d.arrayItems(x) : [],
    );
    // Two per circle, two circles.
    expect(tans).toHaveLength(4);
    const near = tans.filter((p) => Math.abs(p.x - 20) < 2);
    expect(near, "the second placement's circle offered no tangent").toHaveLength(2);
    // ⚠ A tangent point is at the circle's radius from its centre, and the line
    // to it is perpendicular to the radius — asserted rather than assumed, so a
    // walk that returned the wrong points could not pass on a count.
    for (const p of near) {
      expect(Math.hypot(p.x - 20, p.y - 4), "not on the circle").toBeCloseTo(1, 9);
      const toCentre = { x: 20 - p.x, y: 4 - p.y };
      const toFrom = { x: from.x - p.x, y: from.y - p.y };
      expect(toCentre.x * toFrom.x + toCentre.y * toFrom.y, "not tangent").toBeCloseTo(0, 9);
    }
  });

  test("⚠ and it reaches the drafter through findSnap, not just the function", () => {
    const d = arrayScene();
    const from = pt(20, -6);
    // A cursor near one of the second circle's tangent points.
    const s = findSnap(d, {
      cursor: pt(19.1, 3.7),
      aperture: 0.8,
      enabled: only("tangent"),
      basePoint: from,
    });
    expect(s?.kind).toBe("tangent");
    expect(s?.entityId, "must name the ARRAY, not a transient item").toBe("A");
  });

  test("⚠ without a resolver an array offers nothing, rather than guessing", () => {
    const d = arrayScene();
    const arr = d.get("A")!;
    expect(characteristicPoints(arr, all(), (id) => d.block(id))).toEqual([]);
  });
});

/**
 * §2.5's TANGENT is a property of a SPAN, not of an entity (Draft PM's ruling).
 *
 * ⚠⚠ **A polyline with a curved span offered NO tangent**, while the identical
 * arc standing alone offered two. A snap that silently does not fire is a working
 * snap that appears broken. `tangentsOn` was the LAST of the four snap paths
 * still reading whole entities — `characteristicPoints`, `nearestOn` and
 * `perpendicularOn` have all walked spans for some time, which is the sibling
 * question answered before the fix rather than after it.
 *
 * ⚠ **The cursor picks the span and this function is never told the cursor**, so
 * every arc span's tangents are returned and `findSnap` ranks them — the same
 * resolution `perpendicularOnSegments` reached, and the reason neither needed a
 * new argument.
 */
describe("§2.5 TANGENT answers per SPAN, not per entity", () => {
  /**
   * ⚠⚠ A LINE span and an ARC span in one entity, because the ruling's second
   * half — "a line span produces none" — cannot be expressed by an all-arc
   * polyline. The arc is `bulge: -1`: a POSITIVE bulge sweeps counter-clockwise,
   * which from (10,0) to (20,0) passes BELOW the axis, so -1 is the upper
   * semicircle and the one a base point above can see.
   */
  const bent = () =>
    makePolyline(
      "P",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: -1 },
        { x: 20, y: 0, bulge: 0 },
      ],
      false,
      "0",
    ) as Entity;
  /** The same arc standing alone — the control that says what the answer IS. */
  const circle = () => makeCircle("C", pt(15, 0), 5, "0") as Entity;
  const round3 = (ps: readonly { x: number; y: number }[]) =>
    ps.map((p) => [+p.x.toFixed(6), +p.y.toFixed(6)]).sort();

  test("⚠⚠ an arc SPAN answers exactly what the same arc answers alone", () => {
    const from = pt(15, 20);
    // ⚠ No hand-computed number: the standalone circle IS the expected value, so
    // a version that got both equally wrong could not pass.
    expect(round3(tangentsOn(bent(), from))).toEqual(round3(tangentsOn(circle(), from)));
    expect(tangentsOn(bent(), from)).toHaveLength(2);
  });

  test("⚠⚠ a LINE span produces NOTHING — not the nearest endpoint", () => {
    // An all-straight polyline has only line spans, so anything returned here is
    // a point the ruling forbids offering.
    const straight = makePolyline(
      "S",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      false,
      "0",
    ) as Entity;
    expect(tangentsOn(straight, pt(15, 20))).toEqual([]);
  });

  test("⚠ and with the base nearest the LINE span, no answer lies ON that span", () => {
    // Directly above the line span, which runs y = 0 from x = 0 to 10.
    const got = tangentsOn(bent(), pt(5, 20));
    for (const p of got) {
      const onLineSpan = Math.abs(p.y) < 1e-9 && p.x >= 0 && p.x <= 10;
      expect(onLineSpan, `answered a point on the straight span: ${p.x},${p.y}`).toBe(false);
    }
  });

  /**
   * ⚠⚠ Filtered to the span's OWN SWEEP. A tangent to the circle an arc lies on,
   * at an angle the span never reaches, is a point on no geometry the drafter can
   * see — the same rule the standalone `arc` case applies. With the bulge
   * POSITIVE the span is the LOWER semicircle, so a base point above it has no
   * tangent on the span at all even though the circle has two.
   */
  test("⚠⚠ a tangent the SPAN does not reach is withheld, though the circle has one", () => {
    const lower = makePolyline(
      "L",
      [
        { x: 10, y: 0, bulge: 1 },
        { x: 20, y: 0, bulge: 0 },
      ],
      false,
      "0",
    ) as Entity;
    const from = pt(15, 20);
    // The circle has two tangents from here; the lower span reaches neither.
    expect(tangentsOn(circle(), from)).toHaveLength(2);
    expect(tangentsOn(lower, from)).toEqual([]);
  });

  test("⚠ a base INSIDE the arc's circle has no tangent, as for a circle", () => {
    expect(tangentsOn(bent(), pt(15, 2))).toEqual([]);
  });

  /**
   * ⚠ §5.14's REGION carries its loops as `PolyVertex[]` on exactly a polyline's
   * terms, so it gets the same answer from the same walk — a circle written as
   * two half-turn bulges reaches both tangents between its two spans.
   */
  test("⚠ a REGION's loops answer per span too", () => {
    const region = {
      id: "R",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      type: "region",
      loops: [
        [
          { x: 10, y: 0, bulge: 1 },
          { x: 20, y: 0, bulge: 1 },
        ],
      ],
    } as unknown as Entity;
    expect(round3(tangentsOn(region, pt(15, 20)))).toEqual(round3(tangentsOn(circle(), pt(15, 20))));
  });

  /**
   * ⚠⚠ DRIVEN, because the function answering is worth nothing if the door
   * throws the answer away — the mutant that caught exactly this on `AREA`'s
   * region branch. The cursor is what picks the span, so this is also the
   * assertion that the ranking reaches the right one.
   */
  test("⚠⚠ and it reaches the drafter: the cursor picks the arc span", () => {
    const d = new Drawing("d", "test");
    d.add(bent());
    const want = tangentsOn(bent(), pt(15, 20))[0]!;
    const s = findSnap(d, {
      cursor: pt(want.x + 0.1, want.y + 0.1),
      aperture: 0.8,
      enabled: only("tangent"),
      basePoint: pt(15, 20),
    });
    expect(s?.kind).toBe("tangent");
    expect(s?.point.x).toBeCloseTo(want.x, 9);
    expect(s?.point.y).toBeCloseTo(want.y, 9);
  });
});
