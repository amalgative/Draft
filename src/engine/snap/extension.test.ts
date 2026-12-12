import { describe, expect, test } from "vitest";
import { acquire, extensionPoint, MAX_ACQUIRED, type Acquisition } from "./extension";
import { findSnap, DEFAULT_SNAPS, type SnapSettings } from "./snap";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import { makeArc, makeCircle, makeLine, makePolyline, makeSpline } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * §2.5's EXTENSION object snap — "listed and **not built**" since the section
 * was written.
 *
 * ⚠ **The property that makes this type different from every other one is that
 * the cursor is NOWHERE NEAR any geometry.** Every other snap answers "what
 * characteristic point of this entity is under the aperture"; this one fires out
 * in empty space, along a curve's imaginary continuation. So the tests that
 * matter most are the ones that put the cursor far from everything and still
 * expect an answer — and the ones that check it refuses to answer BACKWARDS,
 * where the geometry actually is.
 */
const L = "0";

const near = (a: { x: number; y: number }, b: { x: number; y: number }, tol = 1e-9) =>
  Math.hypot(a.x - b.x, a.y - b.y) < tol;

/** A straight polyline vertex. `bulge` is required on the type, not optional. */
const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });

describe("a LINE's extension", () => {
  const line = makeLine("1", pt(0, 0), pt(10, 0), L);

  test("continues beyond the end the cursor came from", () => {
    const p = extensionPoint(line, pt(10, 0), pt(25, 3));
    expect(p).not.toBeNull();
    // The projection onto the ray: along x, back to the line's own y.
    expect(near(p!, pt(25, 0))).toBe(true);
  });

  test("and beyond the OTHER end, in the other direction", () => {
    // ⚠ The pair that stops "beyond the end" meaning "in +X". A line has two
    // ends and the acquired one decides which way the ray points.
    const p = extensionPoint(line, pt(0, 0), pt(-14, -2));
    expect(near(p!, pt(-14, 0))).toBe(true);
  });

  test("refuses a cursor BACK ALONG the line", () => {
    // ⚠ A projection that lands on the entity is not an extension of it; it is
    // the NEAREST snap, which exists, is its own tier and is off by default.
    // Returning it here would hand a drafter a Nearest they never enabled.
    expect(extensionPoint(line, pt(10, 0), pt(4, 1))).toBeNull();
    // And exactly AT the endpoint, where the projection is zero.
    expect(extensionPoint(line, pt(10, 0), pt(10, 5))).toBeNull();
  });

  test("refuses a point that is not one of its ends", () => {
    // The midpoint is a snap type, and it is not somewhere a line continues from.
    expect(extensionPoint(line, pt(5, 0), pt(25, 0))).toBeNull();
  });

  test("a diagonal line extends along ITSELF, not along an axis", () => {
    // ⚠ The fixture that stops every test above from passing on a build that
    // returned `{ x: cursor.x, y: endpoint.y }`. Every line so far is horizontal,
    // where those two are the same answer.
    const d = makeLine("2", pt(0, 0), pt(3, 4), L);
    const p = extensionPoint(d, pt(3, 4), pt(6, 8));
    expect(near(p!, pt(6, 8))).toBe(true);
    // A cursor off the ray projects ONTO it rather than being taken as given.
    const off = extensionPoint(d, pt(3, 4), pt(6 + 4, 8 - 3));
    expect(near(off!, pt(6, 8))).toBe(true);
  });
});

describe("a POLYLINE's extension", () => {
  const open = makePolyline("1", [v(0, 0), v(10, 0), v(10, 10)], false, L);

  test("continues off either FREE END, along the span that reaches it", () => {
    expect(near(extensionPoint(open, pt(10, 10), pt(9, 25))!, pt(10, 25))).toBe(true);
    expect(near(extensionPoint(open, pt(0, 0), pt(-6, 2))!, pt(-6, 0))).toBe(true);
  });

  test("an INTERIOR vertex has no extension", () => {
    // ⚠ Not an omission: an interior vertex has geometry on both sides, so
    // "beyond" names nothing. A build that extended from it would produce a ray
    // through the middle of the polyline.
    expect(extensionPoint(open, pt(10, 0), pt(25, 0))).toBeNull();
  });

  test("a CLOSED polyline has none at all", () => {
    const shut = makePolyline("2", [v(0, 0), v(10, 0), v(10, 10)], true, L);
    expect(extensionPoint(shut, pt(0, 0), pt(-6, 0))).toBeNull();
    expect(extensionPoint(shut, pt(10, 10), pt(10, 25))).toBeNull();
  });

  test("a BULGED end span is refused rather than extended as its chord", () => {
    // ⚠ §2.5 forbids a marker that lies about what it found. The chord is not
    // the curve — a straight ray would leave a curved wall at the wrong angle,
    // and the drafter would have no way to see that it had.
    const curved = makePolyline(
      "3",
      [v(0, 0, 0.5), v(10, 0), v(10, 10)],
      false,
      L,
    );
    expect(extensionPoint(curved, pt(0, 0), pt(-6, 0))).toBeNull();
    // The straight end still works, so this is about the SPAN and not about the
    // polyline carrying a bulge anywhere.
    expect(extensionPoint(curved, pt(10, 10), pt(10, 25))).not.toBeNull();
  });
});

describe("an ARC's extension follows the CIRCLE, not the tangent", () => {
  // A quarter arc, centre at the origin, radius 10, sweeping CCW from East to
  // North. Its extension runs on round the remaining three quarters.
  const arc = makeArc("1", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, L);

  test("continues round past the END", () => {
    // Cursor out at 135°, well off the circle: the answer is ON the circle.
    const p = extensionPoint(arc, pt(0, 10), pt(-20, 20));
    expect(p).not.toBeNull();
    expect(Math.hypot(p!.x, p!.y)).toBeCloseTo(10, 9);
    expect(Math.atan2(p!.y, p!.x)).toBeCloseTo((3 * Math.PI) / 4, 9);
    // ⚠ And it is NOT on the tangent, which at (0, 10) runs along −X: a tangent
    // build would answer y = 10, and the circle answers y = 10/√2.
    expect(p!.y).toBeCloseTo(10 / Math.SQRT2, 9);
  });

  test("continues round back past the START", () => {
    // The other end, going clockwise: a cursor at −45°.
    const p = extensionPoint(arc, pt(10, 0), pt(20, -20));
    expect(Math.atan2(p!.y, p!.x)).toBeCloseTo(-Math.PI / 4, 9);
  });

  test("stops where the arc's OWN geometry begins again", () => {
    // ⚠ Past that the "extension" is the arc itself, and a point there would be
    // an Endpoint or a Nearest wearing the wrong label. A cursor at 45° is on
    // the arc's own sweep.
    expect(extensionPoint(arc, pt(0, 10), pt(20, 20))).toBeNull();
    expect(extensionPoint(arc, pt(10, 0), pt(20, 20))).toBeNull();
  });

  test("a FULL circle has no end to extend past", () => {
    const full = makeArc("2", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: 0 }, L);
    expect(extensionPoint(full, pt(10, 0), pt(20, 20))).toBeNull();
    // And a CIRCLE, which is a different entity type with no ends at all.
    expect(extensionPoint(makeCircle("3", pt(0, 0), 10, L), pt(10, 0), pt(20, 20))).toBeNull();
  });

  test("refuses a point that is not one of its ends", () => {
    // Its midpoint is at 45°, which is on the arc.
    const mid = pt(10 / Math.SQRT2, 10 / Math.SQRT2);
    expect(extensionPoint(arc, mid, pt(-20, 20))).toBeNull();
  });
});

describe("what has no extension", () => {
  test("a SPLINE, because extrapolating one invents curvature", () => {
    const s = makeSpline("1", { points: [pt(0, 0), pt(5, 5), pt(10, 0)], closed: false }, L);
    expect(extensionPoint(s, pt(10, 0), pt(20, 0))).toBeNull();
  });
});

describe("acquisition", () => {
  const a = (id: string, x: number): Acquisition => ({ at: pt(x, 0), entityId: id });

  test("keeps the most recent, newest first", () => {
    const got = acquire(acquire([], a("1", 0)), a("2", 5));
    expect(got.map((g) => g.entityId)).toEqual(["2", "1"]);
  });

  test("drops the oldest past the cap", () => {
    let list: readonly Acquisition[] = [];
    for (let i = 0; i < MAX_ACQUIRED + 2; i++) list = acquire(list, a(String(i), i));
    expect(list).toHaveLength(MAX_ACQUIRED);
    expect(list[list.length - 1].entityId).toBe(String(2));
  });

  test("re-acquiring MOVES an endpoint to the front rather than duplicating it", () => {
    // ⚠ Without this, a drafter checking their aim by returning to an endpoint
    // evicts the other acquisition with a second copy of this one — and the
    // whole reason to keep two is finding where two extensions meet.
    let list = acquire(acquire([], a("1", 0)), a("2", 5));
    list = acquire(list, a("1", 0));
    expect(list.map((g) => g.entityId)).toEqual(["1", "2"]);
  });

  test("the SAME entity at a DIFFERENT end is a second acquisition", () => {
    // A line has two ends and both are legitimately acquired at once — matching
    // on the entity alone would make the second replace the first.
    const list = acquire(acquire([], a("1", 0)), a("1", 10));
    expect(list).toHaveLength(2);
  });
});

describe("through the snap engine", () => {
  const settings: SnapSettings = { ...DEFAULT_SNAPS };

  function drawingWithLine() {
    const d = new Drawing("d", "D");
    d.setLayers(defaultLayers());
    d.add(makeLine("1", pt(0, 0), pt(10, 0), L));
    return d;
  }

  test("fires where the R-tree finds NOTHING — which no other snap can do", () => {
    // ⚠ The claim the whole feature rests on. `findSnap` used to return null the
    // moment its aperture box was empty, so this type was unreachable by
    // construction; the acquisition pass runs before that early-out.
    const d = drawingWithLine();
    const got = findSnap(d, {
      cursor: pt(30, 0.2),
      aperture: 1,
      enabled: settings,
      acquired: [{ at: pt(10, 0), entityId: "1" }],
    });
    expect(got?.kind).toBe("extension");
    expect(near(got!.point, pt(30, 0))).toBe(true);
    // The control: the same cursor with nothing acquired finds nothing at all.
    expect(findSnap(d, { cursor: pt(30, 0.2), aperture: 1, enabled: settings })).toBeNull();
  });

  test("still obeys the APERTURE — an acquisition is not a licence to snap anywhere", () => {
    const d = drawingWithLine();
    const far = findSnap(d, {
      cursor: pt(30, 5),
      aperture: 1,
      enabled: settings,
      acquired: [{ at: pt(10, 0), entityId: "1" }],
    });
    expect(far).toBeNull();
  });

  test("loses to an ENDPOINT, which is what a drafter aiming at one means", () => {
    // Near the acquired end the two compete: the extension point and the
    // endpoint are both within the aperture, and tier decides.
    const d = drawingWithLine();
    const got = findSnap(d, {
      cursor: pt(10.3, 0.1),
      aperture: 1,
      enabled: settings,
      acquired: [{ at: pt(10, 0), entityId: "1" }],
    });
    expect(got?.kind).toBe("endpoint");
  });

  test("BEATS Nearest, so a stray curve beside the ray cannot steal the pick", () => {
    // ⚠ The first version of this fixture put a line CROSSING the extension, and
    // it was vacuous twice over: the crossing made an INTERSECTION, which beats
    // Nearest whatever Extension's tier is. This one only passes NEAR — no
    // crossing, and long enough that its own midpoint and endpoints stay outside
    // the aperture, so the only thing it can offer is a Nearest.
    const d = drawingWithLine();
    d.add(makeLine("2", pt(25, 0.6), pt(31, 0.6), L));
    const got = findSnap(d, {
      cursor: pt(30, 0.2),
      aperture: 1,
      enabled: { ...settings, nearest: true },
      acquired: [{ at: pt(10, 0), entityId: "1" }],
    });
    expect(got?.kind).toBe("extension");
  });

  test("is off when the drafter turns it off", () => {
    const d = drawingWithLine();
    expect(
      findSnap(d, {
        cursor: pt(30, 0.2),
        aperture: 1,
        enabled: { ...settings, extension: false },
        acquired: [{ at: pt(10, 0), entityId: "1" }],
      }),
    ).toBeNull();
  });

  const extending = (d: Drawing) =>
    findSnap(d, {
      cursor: pt(30, 0.2),
      aperture: 1,
      enabled: settings,
      acquired: [{ at: pt(10, 0), entityId: "1" }],
    });

  test("an acquisition whose entity has GONE contributes nothing", () => {
    // Erasing the line under an acquisition is ordinary: the ray goes with it
    // rather than hanging in space pointing at nothing.
    const d = drawingWithLine();
    expect(extending(d)?.kind).toBe("extension");
    d.remove(["1"]);
    expect(extending(d)).toBeNull();
  });

  test("nor does one whose entity is HIDDEN", () => {
    // ⚠ A separate claim from "gone", and a mutation found that nothing tested
    // it: §2.5's aperture only ever considers VISIBLE geometry, so an extension
    // off a frozen layer would be the one snap in the engine that fires from
    // something the drafter cannot see.
    const d = drawingWithLine();
    d.setLayers(defaultLayers().map((l) => (l.id === L ? { ...l, on: false } : l)));
    expect(extending(d)).toBeNull();

    const frozen = drawingWithLine();
    frozen.setLayers(defaultLayers().map((l) => (l.id === L ? { ...l, frozen: true } : l)));
    expect(extending(frozen)).toBeNull();
  });

  test("carries the ENTITY back, so the lead-line knows where to start", () => {
    // The dashed line to the acquired endpoint is the only thing on screen that
    // says where an extension point came from, and the view finds its origin by
    // matching this id.
    const d = drawingWithLine();
    const got = findSnap(d, {
      cursor: pt(30, 0.2),
      aperture: 1,
      enabled: settings,
      acquired: [{ at: pt(10, 0), entityId: "1" }],
    });
    expect(got?.entityId).toBe("1");
  });
});
