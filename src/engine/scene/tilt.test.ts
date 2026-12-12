import { describe, expect, it } from "vitest";
import {
  isUpright,
  tiltAbout,
  tiltThen,
  type SolidPrimitive,
} from "./solid";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
  hitTest,
  flatten,
  solidEdgesOf,
  solidFacesOf,
  type SolidEntity,
} from "./entity";
import {
  cloneEntities,
  mirrorEntity,
  rotateEntity,
  scaleEntity,
  translateEntity,
} from "../geometry/transform";
import { pt } from "../geometry/vec";

/**
 * A solid's 3D orientation (spec.md §16.13).
 *
 * The field is one line; what it has to leave undisturbed is the whole of §16.
 * These tests are mostly about that — that an upright body is byte-for-byte what
 * it always was, and that a tilted one is right in every view rather than in the
 * one that was looked at.
 */

const BOX: SolidPrimitive = { kind: "box", length: 10, width: 6, height: 4 };

const solid = (over: Partial<SolidEntity> = {}): SolidEntity => ({
  id: "S",
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: BOX,
  ...over,
});

/** Signed volume of a face set — closed, outward and the right size, in one number. */
function volumeOf(faces: readonly { x: number; y: number; z: number }[][]): number {
  let v = 0;
  for (const f of faces) {
    for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [f[0], f[i], f[i + 1]];
      v +=
        (a.x * (b.y * c.z - b.z * c.y) -
          a.y * (b.x * c.z - b.z * c.x) +
          a.z * (b.x * c.y - b.y * c.x)) /
        6;
    }
  }
  return v;
}

const QUARTER = Math.PI / 2;

describe("the quaternion", () => {
  it("composes, which an axis and an angle could not", () => {
    // The reason the field is a quaternion. A quarter turn about X then one
    // about Y is a third rotation about neither axis, and there is nowhere to
    // write that down as a pair.
    const x = tiltAbout({ x: 1, y: 0, z: 0 }, QUARTER);
    const y = tiltAbout({ x: 0, y: 1, z: 0 }, QUARTER);
    const both = tiltThen(x, y);
    expect(isUpright(both)).toBe(false);
    // (1,0,0) --X--> (1,0,0) --Y--> (0,0,-1): the composition takes it there in
    // one step, which is what "then" has to mean.
    const s = solid({ tilt: both, primitive: { kind: "box", length: 2, width: 2, height: 2 } });
    expect(volumeOf(solidFacesOf(s))).toBeCloseTo(8, 9);
  });

  it("stays a UNIT quaternion however many times it is composed", () => {
    // An un-normalised quaternion SCALES the body it turns, which reads as a
    // rounding error until a drafter has rotated something twenty times and it
    // is visibly the wrong size.
    let q = tiltAbout({ x: 1, y: 2, z: 3 }, 0.4);
    for (let i = 0; i < 50; i++) q = tiltThen(q, tiltAbout({ x: 3, y: -1, z: 2 }, 0.37));
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 12);
    expect(volumeOf(solidFacesOf(solid({ tilt: q })))).toBeCloseTo(10 * 6 * 4, 6);

    // And it RESCUES one that arrives off the unit sphere — from a hand-edited
    // file, or from a caller that built one itself. Composing with the identity
    // is the shortest way to ask.
    const stretched = tiltThen({ x: 0, y: 0, z: 0.6, w: 0.6 }, { x: 0, y: 0, z: 0, w: 1 });
    expect(Math.hypot(stretched.x, stretched.y, stretched.z, stretched.w)).toBeCloseTo(1, 12);
    expect(volumeOf(solidFacesOf(solid({ tilt: stretched })))).toBeCloseTo(10 * 6 * 4, 6);
  });

  it("treats absent and identity as the same thing", () => {
    expect(isUpright(undefined)).toBe(true);
    expect(isUpright({ x: 0, y: 0, z: 0, w: 1 })).toBe(true);
    expect(isUpright(tiltAbout({ x: 0, y: 0, z: 1 }, 0.1))).toBe(false);
    // A zero-length axis is not a rotation, and must not become a NaN one.
    expect(isUpright(tiltAbout({ x: 0, y: 0, z: 0 }, 1))).toBe(true);
  });
});

describe("an UPRIGHT solid is untouched by any of this", () => {
  it("keeps the exact plan outline it always had", () => {
    // The whole risk of the change: every §16.10 primitive's plan outline is
    // EXACT, and deriving it from faces instead would quietly make a cylinder's
    // bounds tessellated. An upright body must not go near the new path.
    const cyl = solid({ primitive: { kind: "cylinder", radius: 5, height: 10 } });
    expect(entityBounds(cyl)).toEqual({ minX: -5, minY: -5, maxX: 5, maxY: 5 });
    // Exact: a tessellated outline would fall inside the true circle by the
    // sagitta, and the R-tree would index it smaller than it draws.
    expect(hitTest(cyl, pt(5, 0), 1e-9)).toBe(true);
  });

  it("carries no field at all", () => {
    // Sparse, as `elevation` is: a drawing of upright bodies is byte-for-byte
    // what it was before tilting existed.
    expect(JSON.stringify(solid())).not.toContain("tilt");
  });
});

describe("a TILTED solid", () => {
  const tipped = () => solid({ tilt: tiltAbout({ x: 1, y: 0, z: 0 }, QUARTER) });

  it("keeps its volume, closed and wound outward", () => {
    expect(volumeOf(solidFacesOf(tipped()))).toBeCloseTo(10 * 6 * 4, 9);
  });

  it("turns about its OWN base point, so it does not also move", () => {
    // A drafter who tips a column expects it to stay where it is standing. The
    // body is deliberately away from the origin AND off the ground: at the
    // origin, turning about the world and turning about itself are the same
    // thing, and that is exactly the bug this has to be able to see.
    const away = solid({
      at: pt(200, -80),
      elevation: 30,
      tilt: tiltAbout({ x: 1, y: 0, z: 0 }, QUARTER),
    });
    const pts = solidFacesOf(away).flat();
    expect(Math.min(...pts.map((p) => p.x))).toBeCloseTo(195, 9);
    expect(Math.max(...pts.map((p) => p.x))).toBeCloseTo(205, 9);
    // Tipped about its own base, the body still touches the level it stood on.
    expect(Math.min(...pts.map((p) => p.z))).toBeCloseTo(27, 9);
    expect(Math.max(...pts.map((p) => p.z))).toBeCloseTo(33, 9);
    // ...and it still stands over the point it stood on.
    expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(-80, 9);
  });

  it("reports the PLAN extent of the body it now is", () => {
    // No primitive's parameter any more: the box was 10 × 6 in plan and is now
    // 10 × 4, and only the geometry knows.
    const b = entityBounds(tipped());
    expect(b.maxX - b.minX).toBeCloseTo(10, 9);
    expect(b.maxY - b.minY).toBeCloseTo(4, 9);
  });

  it("draws and picks by its SILHOUETTE, not by its untilted outline", () => {
    const s = tipped();
    const plan = flatten(s, 0.01);
    expect(plan.length).toBeGreaterThan(0);
    const xs = plan.flat().map((p) => p.x);
    const ys = plan.flat().map((p) => p.y);
    expect(Math.max(...xs)).toBeCloseTo(5, 6);
    // Tipped a quarter turn about X, the body's height folds into −y: what was
    // 4 tall and 6 deep is now 4 deep, running from the base point backwards.
    expect(Math.max(...ys)).toBeCloseTo(0, 6);
    expect(Math.min(...ys)).toBeCloseTo(-4, 6);
    // A click on the tilted outline hits; one where the UPRIGHT outline used to
    // be, three units out in y, does not.
    expect(hitTest(s, pt(5, 0), 0.05)).toBe(true);
    expect(hitTest(s, pt(0, 3), 0.05)).toBe(false);
  });

  it("draws edges in 3D that agree with its faces", () => {
    const s = tipped();
    const edgeZ = solidEdgesOf(s).flat().map((p) => p.z);
    const faceZ = solidFacesOf(s).flat().map((p) => p.z);
    expect(Math.max(...edgeZ)).toBeCloseTo(Math.max(...faceZ), 9);
    expect(Math.min(...edgeZ)).toBeCloseTo(Math.min(...faceZ), 9);
  });
});

describe("a tilted solid under the 2D transforms", () => {
  const tipped = (over: Partial<SolidEntity> = {}) =>
    solid({ tilt: tiltAbout({ x: 1, y: 0, z: 0 }, QUARTER), ...over });

  it("MOVES and SCALES without changing which way it leans", () => {
    const s = tipped();
    expect((translateEntity(s, 40, -20) as SolidEntity).tilt).toEqual(s.tilt);
    expect((scaleEntity(s, pt(0, 0), 3) as SolidEntity).tilt).toEqual(s.tilt);
    expect(volumeOf(solidFacesOf(scaleEntity(s, pt(0, 0), 3) as SolidEntity))).toBeCloseTo(
      10 * 6 * 4 * 27,
      6,
    );
  });

  it("ROTATES about world Z by composing, not by adding to its plan bearing", () => {
    // `rotation` is applied BEFORE the tilt, so adding to it turns the body about
    // an axis that has since been tipped somewhere else. The body is 10 × 4 in
    // plan; a quarter turn about Z must make it 4 × 10.
    const turned = rotateEntity(tipped(), pt(0, 0), QUARTER) as SolidEntity;
    const b = entityBounds(turned);
    expect(b.maxX - b.minX).toBeCloseTo(4, 6);
    expect(b.maxY - b.minY).toBeCloseTo(10, 6);
    expect(volumeOf(solidFacesOf(turned))).toBeCloseTo(10 * 6 * 4, 6);
  });

  it("MIRRORS to a body leaning the other way", () => {
    // A reflection is not a rotation, so the tilt has to be conjugated rather
    // than carried. Left alone, a mirrored tilted body leans the SAME way as its
    // original — the one thing a mirror must never do.
    const leaning = solid({ tilt: tiltAbout({ x: 0, y: 1, z: 0 }, 0.4) });
    const top = (e: SolidEntity) => {
      const pts = solidFacesOf(e).flat();
      const highest = Math.max(...pts.map((p) => p.z));
      return pts.filter((p) => Math.abs(p.z - highest) < 1e-9)[0].x;
    };
    // Leaning about +Y tips the top toward +X; mirrored in the Y axis it must
    // tip toward −X by the same amount.
    const m = mirrorEntity(leaning, pt(0, 0), pt(0, 1)) as SolidEntity;
    expect(top(m)).toBeCloseTo(-top(leaning), 6);
    expect(volumeOf(solidFacesOf(m))).toBeCloseTo(10 * 6 * 4, 6);
  });

  it("is DEEP-COPIED by a clone, so turning one body cannot turn the other", () => {
    const s = tipped();
    let n = 0;
    const [copy] = cloneEntities([s], () => `c${n++}`) as SolidEntity[];
    expect(copy.tilt).toEqual(s.tilt);
    expect(copy.tilt).not.toBe(s.tilt);
  });

  it("stays wound OUTWARD through a mirror, which the volume's SIGN is the test of", () => {
    const m = mirrorEntity(tipped(), pt(3, 1), pt(7, 9)) as SolidEntity;
    expect(volumeOf(solidFacesOf(m))).toBeGreaterThan(0);
  });
});
