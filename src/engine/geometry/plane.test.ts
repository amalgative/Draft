import { describe, expect, it } from "vitest";
import {
  canonicalNormal,
  EDGE_ON_LIMIT,
  isEdgeOn,
  isWorldNormal,
  place,
  planeFrame,
  planPickOnPlane,
  planProjection,
  sameNormal,
  unplace,
  WORLD_NORMAL,
  type Point3,
} from "./plane";
import { pt } from "./vec";

/**
 * The entity plane (spec.md §16.1, `plan.md` 4.10).
 *
 * The fixtures below are deliberately NOT axis-aligned wherever an axis-aligned
 * one could pass by accident — a 45° plane's two in-plane axes have equal
 * foreshortening, so a test on one would not see the two being swapped.
 */
const near = (a: number, b: number, tol = 1e-12) => expect(Math.abs(a - b)).toBeLessThan(tol);
const n3 = (x: number, y: number, z: number): Point3 => ({ x, y, z });
const unit = (x: number, y: number, z: number): Point3 => {
  const l = Math.hypot(x, y, z);
  return n3(x / l, y / l, z / l);
};

describe("the arbitrary axis algorithm", () => {
  it("gives the world plane the world axes, exactly", () => {
    // §16.3's promise made literal: a 2D drawing's plane is the identity, and
    // "exactly" is the word that matters — a frame off by 1e-17 would make
    // every stored coordinate drift on the first placement.
    const f = planeFrame(WORLD_NORMAL);
    expect(f.x).toEqual({ x: 1, y: 0, z: 0 });
    expect(f.y).toEqual({ x: 0, y: 1, z: 0 });
    expect(f.z).toEqual({ x: 0, y: 0, z: 1 });
  });

  it("takes its X from the world Y axis near the POLE and from world Z elsewhere", () => {
    // The single branch in the algorithm, and the whole of its subtlety. Just
    // inside the 1/64 window the seed is world Y; just outside it is world Z,
    // and the derived X swings about a quarter turn — which is the
    // discontinuity `plan.md` 4.10 admits rather than hides.
    const inside = planeFrame(unit(1 / 128, 0, 1));
    const outside = planeFrame(unit(1 / 32, 0, 1));
    near(inside.x.x, 1, 1e-3);
    near(outside.x.y, 1, 1e-3);
  });

  it("is right-handed: x cross y is the normal", () => {
    for (const n of [unit(1, 0, 0), unit(0, -1, 1), unit(0.3, -0.7, 0.2), n3(0, 0, -1)]) {
      const f = planeFrame(n);
      const cx = f.x.y * f.y.z - f.x.z * f.y.y;
      const cy = f.x.z * f.y.x - f.x.x * f.y.z;
      const cz = f.x.x * f.y.y - f.x.y * f.y.x;
      near(cx, f.z.x, 1e-12);
      near(cy, f.z.y, 1e-12);
      near(cz, f.z.z, 1e-12);
    }
  });

  it("puts a vertical plane's Y up the world Z axis", () => {
    // A normal pointing east is the wall a drafter reaches for first, and it is
    // the case that makes "in-plane Y" mean something: the wall's own up.
    const f = planeFrame(n3(1, 0, 0));
    expect(f.x).toEqual({ x: 0, y: 1, z: 0 });
    expect(f.y).toEqual({ x: 0, y: 0, z: 1 });
  });
});

describe("place and unplace", () => {
  it("round-trips a point through any plane", () => {
    for (const n of [WORLD_NORMAL, unit(1, 0, 0), unit(0.2, -0.5, 0.84), n3(0, 0, -1)]) {
      const f = planeFrame(n);
      for (const p of [pt(0, 0), pt(13, -4.5), pt(-1e5, 7)]) {
        const back = unplace(place(p, f, 3.25), f);
        near(back.point.x, p.x, 1e-6);
        near(back.point.y, p.y, 1e-6);
        near(back.elevation, 3.25, 1e-9);
      }
    }
  });

  it("is the identity on the world plane, so a 2D drawing pays nothing", () => {
    const f = planeFrame(WORLD_NORMAL);
    expect(place(pt(7, -2), f, 5)).toEqual({ x: 7, y: -2, z: 5 });
  });

  it("sweeps elevation along the plane's OWN normal, which is §16.8's sentence", () => {
    // A wall plane facing east: raising the elevation moves EAST, not up. Get
    // this wrong and a thickened entity on a roof grows vertically rather than
    // perpendicular to the roof.
    const f = planeFrame(n3(1, 0, 0));
    const p = place(pt(0, 0), f, 4);
    near(p.x, 4);
    near(p.y, 0);
    near(p.z, 0);
  });
});

describe("the plan projection", () => {
  it("has the NORMAL'S Z as its determinant", () => {
    // The fact the whole feature rests on: the columns are the in-plane axes and
    // x cross y is the normal, so |n.z| is the area foreshortening and the map
    // is singular exactly when the plane is vertical.
    for (const n of [WORLD_NORMAL, unit(1, 1, 3), unit(0.2, -0.5, 0.84), unit(1, 0, 0)]) {
      const f = planeFrame(n);
      const m = planProjection(f, 0);
      near(m.a * m.d - m.b * m.c, f.z.z, 1e-12);
    }
  });

  it("does NOT shear away from the pole, because the derived X is horizontal", () => {
    // Worth stating because the obvious expectation is the opposite one. Away
    // from the pole the algorithm takes X from `Wz × N`, which is perpendicular
    // to world Z and therefore has no Z of its own — so X projects to ITSELF,
    // at full length, and Y (being perpendicular to X in the plane, and X being
    // horizontal) projects perpendicular to it. The plan image of a tilted
    // plane is a pure anisotropic SCALE: one axis untouched, the other
    // foreshortened by exactly |n.z|.
    //
    // It does not weaken the case for projecting a circle to an ELLIPSE — a
    // scale of 1 by 0.87 is still not a similarity — but it does mean the
    // conjugate diameters `transformEllipse` is handed are already the axes in
    // the common case, so Rytz's construction has nothing to recover.
    const n = unit(0.4, 0.3, 0.87);
    const f = planeFrame(n);
    const m = planProjection(f, 0);
    near(m.a * m.c + m.b * m.d, 0, 1e-12);
    near(Math.hypot(m.a, m.b), 1, 1e-12);
    near(Math.hypot(m.c, m.d), Math.abs(n.z), 1e-12);
  });

  it("DOES shear near the pole, where X is taken from the world Y axis instead", () => {
    // The other branch, and the one that makes the general affine treatment in
    // `scene/project.ts` necessary rather than merely tidy: `Wy × N` is
    // perpendicular to world Y, not to world Z, so its X carries a Z component
    // and the two projected axes stop being perpendicular.
    //
    // The normal needs a Y component to show it: with `n.y` zero the derived Y
    // comes out as world +Y and the pair is square again by accident — a
    // fixture that could not see what it claimed, and the second one in this
    // file to be caught the same way.
    const f = planeFrame(unit(1 / 128, 1 / 128, 1));
    const m = planProjection(f, 0);
    expect(Math.abs(m.a * m.c + m.b * m.d)).toBeGreaterThan(1e-9);
  });

  it("moves a tilted plane's points sideways as its elevation rises", () => {
    // And does NOT move a flat one's, which is why ELEV has never had to be part
    // of the plan conversation before.
    const tilted = planProjection(planeFrame(unit(0, -1, 1)), 10);
    const flat = planProjection(planeFrame(WORLD_NORMAL), 10);
    expect(Math.hypot(tilted.e, tilted.f)).toBeGreaterThan(1);
    expect(Math.hypot(flat.e, flat.f)).toBe(0);
  });
});

describe("picking onto the plane from a top view", () => {
  it("inverts the projection, so a picked point projects back to the cursor", () => {
    const f = planeFrame(unit(0.2, -0.4, 0.9));
    const m = planProjection(f, 2.5);
    const cursor = pt(31, -12);
    const onPlane = planPickOnPlane(cursor, f, 2.5)!;
    expect(onPlane).not.toBeNull();
    near(onPlane.x * m.a + onPlane.y * m.c + m.e, cursor.x, 1e-9);
    near(onPlane.x * m.b + onPlane.y * m.d + m.f, cursor.y, 1e-9);
  });

  it("refuses an EDGE-ON plane rather than returning an unbounded number", () => {
    expect(planPickOnPlane(pt(1, 1), planeFrame(n3(1, 0, 0)), 0)).toBeNull();
    expect(isEdgeOn(n3(1, 0, 0))).toBe(true);
    // Just the safe side of the limit still answers — the threshold is a
    // decision about usefulness, not a numerical guard, so it must not be so
    // wide that ordinary steep planes fall into it.
    const steep = unit(1, 0, EDGE_ON_LIMIT * 4);
    expect(isEdgeOn(steep)).toBe(false);
    expect(planPickOnPlane(pt(1, 1), planeFrame(steep), 0)).not.toBeNull();
  });
});

describe("canonical normals, which is what makes coplanarity exact", () => {
  it("snaps a turn that should have landed on an axis", () => {
    // `cos(π/2)` is 6.1e-17, not zero. Left alone, `UCS X 90` then `UCS X -90`
    // would come back to a plane that is not the plan by any exact test, and
    // TRIM would refuse to cut a drawing against itself.
    const drifted = n3(0, Math.cos(Math.PI / 2), 1 - 1e-16);
    expect(isWorldNormal(canonicalNormal(drifted))).toBe(true);
  });

  it("leaves a genuinely tilted normal alone", () => {
    const n = unit(0.1, 0.2, 0.97);
    const c = canonicalNormal(n);
    near(c.x, n.x, 1e-15);
    near(c.z, n.z, 1e-15);
    expect(isWorldNormal(c)).toBe(false);
  });

  it("treats an OPPOSITE normal as a different plane, deliberately", () => {
    // Geometrically the same plane; not the same frame. Its derived X and its
    // elevation both run the other way, so two entities that disagreed about it
    // would disagree about what their own coordinates mean.
    expect(sameNormal(WORLD_NORMAL, n3(0, 0, -1))).toBe(false);
    expect(planeFrame(n3(0, 0, -1)).x).not.toEqual(planeFrame(WORLD_NORMAL).x);
  });
});
