import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makePolyline,
  type Entity,
  type SolidEntity,
} from "./entity";
import { profileLoop, sectionFrame } from "./profile";
import { pathOf, pathRefusal } from "./sweep";
import { scalePrimitive, solidFaces, solidFootprint, solidPlanBounds, toLocal } from "./solid";
import { cloneEntities, mirrorEntity, rotateEntity, translateEntity } from "../geometry/transform";
import { pt, type Point } from "../geometry/vec";

/** A 4x4 square profile, area 16 — an easy number to check a volume against. */
const square = (id: string, half = 2): Entity =>
  makePolyline(
    id,
    [
      { x: -half, y: -half, bulge: 0 },
      { x: half, y: -half, bulge: 0 },
      { x: half, y: half, bulge: 0 },
      { x: -half, y: half, bulge: 0 },
    ],
    true,
    "0",
  );

/** A straight path along +X, of a known length. */
const straight = (id: string, len = 30): Entity =>
  makeLine(id, pt(0, 0), pt(len, 0), "0");

function sweepOf(
  profile: Entity,
  path: Entity,
  aligned = true,
  id = "S",
): SolidEntity {
  const loop = profileLoop(profile);
  const route = pathOf(path);
  if (!loop || !route) throw new Error("bad inputs");
  const at = { ...route.points[0] };
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at,
    rotation: 0,
    primitive: {
      kind: "sweep",
      profileId: profile.id,
      pathId: path.id,
      section: sectionFrame(loop, aligned),
      path: toLocal(at, 0, route.points),
      pathClosed: route.closed,
      aligned,
    },
  };
}

/** Signed volume by the divergence theorem — positive when wound outward. */
function volumeOf(solid: SolidEntity, tolerance = 0.002): number {
  let v = 0;
  for (const f of solidFaces(solid.at, 0, solid.rotation, solid.primitive, tolerance)) {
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

describe("pathOf — what counts as a sweep path (spec.md §16.11)", () => {
  it("accepts a line, an arc, a polyline and a circle", () => {
    expect(pathRefusal(straight("p"))).toBeNull();
    expect(pathRefusal(makeCircle("c", pt(0, 0), 5, "0"))).toBeNull();
    expect(pathRefusal(square("s"))).toBeNull();
  });

  it("refuses a solid, naming what a path is", () => {
    const solid = sweepOf(square("P"), straight("Q"));
    expect(pathRefusal(solid)).toMatch(/curve, not a body/);
  });

  it("detects a CLOSED path and drops the duplicated closing station", () => {
    // A closed path sweeps a ring with no ends, so whether it closes decides
    // both the wrap of the side faces and whether caps exist at all.
    const open = pathOf(straight("p"))!;
    expect(open.closed).toBe(false);
    expect(open.points).toHaveLength(2);

    const ring = pathOf(square("p"))!;
    expect(ring.closed).toBe(true);
    // Four corners, not five: the repeat would emit a zero-length segment, and a
    // zero-length segment has no tangent to build a frame from.
    expect(ring.points).toHaveLength(4);
  });

  it("drops repeated stations, which have no tangent", () => {
    // A zero-length tangent puts NaN through every vertex downstream, which is
    // much harder to diagnose than geometry that merely looks wrong.
    const doubled = makePolyline(
      "p",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
      ],
      false,
      "0",
    );
    const route = pathOf(doubled)!;
    expect(route.points).toHaveLength(2);
  });

  it("refuses something with no length at all", () => {
    const dot = makePolyline("p", [{ x: 3, y: 3, bulge: 0 }], false, "0");
    expect(pathOf(dot)).toBeNull();
    // A zero-length LINE is the case that actually reaches the dedupe and the
    // final length guard: `flatten` already drops consecutive duplicates from a
    // polyline, but it hands a line's two endpoints through untouched.
    expect(pathOf(makeLine("l", pt(7, 7), pt(7, 7), "0"))).toBeNull();
  });
});

describe("a sweep's geometry", () => {
  it("encloses section area x path length, for a straight path", () => {
    // The claim the whole construction rests on: a 4x4 profile down a 30 line is
    // a 16 x 30 bar. Exact, because neither the section nor the path is curved.
    expect(volumeOf(sweepOf(square("P"), straight("Q")))).toBeCloseTo(16 * 30, 6);
  });

  it("is wound OUTWARD, which no wireframe would show", () => {
    expect(volumeOf(sweepOf(square("P"), straight("Q")))).toBeGreaterThan(0);
  });

  it("stands the section PERPENDICULAR to the path when aligned", () => {
    // The difference between a pipe following a path and a disc smeared along it.
    // Aligned, a profile drawn in plan spans in Z; unaligned it stays flat.
    const alignedZ = solidFaces(
      pt(0, 0),
      0,
      0,
      sweepOf(square("P"), straight("Q"), true).primitive,
    )
      .flat()
      .map((q) => q.z);
    expect(Math.max(...alignedZ) - Math.min(...alignedZ)).toBeCloseTo(4, 9);

    const flatZ = solidFaces(
      pt(0, 0),
      0,
      0,
      sweepOf(square("P"), straight("Q"), false).primitive,
    )
      .flat()
      .map((q) => q.z);
    expect(Math.max(...flatZ) - Math.min(...flatZ)).toBeCloseTo(0, 9);
  });

  it("caps an open path and does NOT cap a closed one", () => {
    // A closed sweep is a ring: it has no ends, so capping it would put two
    // faces through the middle of the body.
    const open = sweepOf(square("P"), straight("Q"));
    const ring = sweepOf(square("P"), makeCircle("Q", pt(0, 0), 20, "0"));
    const sides = (s: SolidEntity) =>
      solidFaces(s.at, 0, s.rotation, s.primitive, 0.5).filter((f) => f.length === 4).length;
    const caps = (s: SolidEntity) =>
      solidFaces(s.at, 0, s.rotation, s.primitive, 0.5).filter((f) => f.length === 3).length;
    expect(caps(open)).toBe(4); // two ends, two triangles each
    expect(caps(ring)).toBe(0);
    expect(sides(ring)).toBeGreaterThan(sides(open));
  });

  it("a closed path sweeps a RING whose volume is section x centreline", () => {
    // Not exactly — the outside of a bend stretches and the inside compresses —
    // but a thin section around a large circle is close, and it must be POSITIVE
    // and near, not negative or wildly off.
    const ring = sweepOf(square("P", 1), makeCircle("Q", pt(0, 0), 40, "0"));
    const approx = 4 * (2 * Math.PI * 40);
    const v = volumeOf(ring);
    expect(v).toBeGreaterThan(0);
    expect(v / approx).toBeGreaterThan(0.99);
    expect(v / approx).toBeLessThan(1.01);

    // And it must actually CLOSE. A closed path whose side faces failed to wrap
    // from the last station back to the first leaves a ring with a slot cut out
    // of it — whose volume is barely different, but whose signed volume stops
    // being independent of where the origin is. That is the test.
    const moved = translateEntity(ring, 500, -300) as SolidEntity;
    expect(volumeOf(moved)).toBeCloseTo(v, 4);
  });

  it("SCALE takes the section and the path together", () => {
    // A sweep's size is the product of the two, so scaling one alone changes the
    // shape rather than the size: volume goes as the CUBE of a uniform scale, and
    // section-only would give the square.
    const s = sweepOf(square("P"), straight("Q"));
    const bigger: SolidEntity = { ...s, primitive: scalePrimitive(s.primitive, 2) };
    expect(volumeOf(bigger)).toBeCloseTo(16 * 30 * 8, 4);
  });

  it("takes the profile's SHAPE and ignores where it was drawn", () => {
    // §16.11: "the profile need not touch the path". The section is centred on
    // its own base point, so an outline drawn far from the path rides it all the
    // same — and a square centred on the origin cannot tell whether that
    // centring happens, which is why this one is drawn at (12, 12).
    const offset = makePolyline(
      "P",
      [
        { x: 10, y: 10, bulge: 0 },
        { x: 14, y: 10, bulge: 0 },
        { x: 14, y: 14, bulge: 0 },
        { x: 10, y: 14, bulge: 0 },
      ],
      true,
      "0",
    );
    const s = sweepOf(offset, straight("Q"));
    expect(volumeOf(s)).toBeCloseTo(16 * 30, 6);
    // Centred on the path, not sitting 12 units off it.
    expect(solidPlanBounds(s.at, s.rotation, s.primitive)).toEqual({
      minX: 0,
      minY: -2,
      maxX: 30,
      maxY: 2,
    });
  });

  it("MITRES a corner instead of kinking at it", () => {
    // Averaging the two segment directions bisects the corner. Without it the
    // section jumps orientation at the vertex and the body pinches.
    const bend = makePolyline(
      "Q",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 20, y: 0, bulge: 0 },
        { x: 20, y: 20, bulge: 0 },
      ],
      false,
      "0",
    );
    const s = sweepOf(square("P"), bend);
    // A mitred elbow encloses a bit more than two bars minus the shared corner;
    // what matters is that it is a single closed body of a sane size.
    const v = volumeOf(s);
    expect(v).toBeGreaterThan(16 * 30);
    expect(v).toBeLessThan(16 * 45);
  });

  it("bounds EXACTLY, from the two offset curves", () => {
    // At any station the body spans a straight segment in plan, so its extreme
    // along any direction is at one end of that segment. The two offsets
    // therefore contain every extreme — no tessellation involved.
    const s = sweepOf(square("P"), straight("Q"));
    expect(solidPlanBounds(s.at, s.rotation, s.primitive)).toEqual({
      minX: 0,
      minY: -2,
      maxX: 30,
      maxY: 2,
    });
  });

  it("shows both offset curves in plan", () => {
    const s = sweepOf(square("P"), straight("Q"));
    expect(solidFootprint(s.at, s.rotation, s.primitive)).toHaveLength(2);
  });

  it("stays wound outward through MOVE, ROTATE and MIRROR", () => {
    const s = sweepOf(square("P"), straight("Q"));
    for (const t of [
      translateEntity(s, 55, -20) as SolidEntity,
      rotateEntity(s, pt(4, 4), 0.9) as SolidEntity,
      mirrorEntity(s, pt(0, 0), pt(0, 1)) as SolidEntity,
    ]) {
      expect(volumeOf(t)).toBeCloseTo(16 * 30, 5);
    }
  });
});

describe("a sweep's associativity — TWO inputs through one graph", () => {
  function scene(aligned = true) {
    const d = new Drawing("d", "test");
    const solid = sweepOf(square("P"), straight("Q"), aligned);
    d.addMany([{ ...square("P"), consumedBy: solid.id }, straight("Q"), solid]);
    return { d, solid };
  }

  it("regenerates when the PROFILE changes", () => {
    const { d, solid } = scene();
    d.replace({ ...square("P", 5), consumedBy: solid.id });
    const after = d.get(solid.id) as SolidEntity;
    if (after.primitive.kind !== "sweep") throw new Error("kind");
    expect(Math.max(...after.primitive.section.map((q) => q.x))).toBeCloseTo(5, 9);
  });

  it("regenerates when the PATH changes — the second edge", () => {
    // A per-feature observer would have needed a second mechanism for this. The
    // graph took two ids and the same recompute pass did the rest.
    const { d, solid } = scene();
    d.replace(makeLine("Q", pt(0, 0), pt(80, 0), "0"));
    const after = d.get(solid.id) as SolidEntity;
    if (after.primitive.kind !== "sweep") throw new Error("kind");
    const world = after.primitive.path.map((q) => q.x + after.at.x);
    expect(Math.max(...world)).toBeCloseTo(80, 9);
  });

  it("COPY rewires the clone to its own PROFILE and keeps the shared PATH", () => {
    // Two inputs, two different right answers. The profile is consumed, so a copy
    // made without it has to detach or it deforms on the next edit. The path is
    // NOT consumed — it is visible drawing content that still exists — so the copy
    // goes on following it, which is what a drafter copying a handrail wants.
    const { solid } = scene();
    let n = 0;
    const clones = cloneEntities(
      [solid, { ...square("P"), consumedBy: solid.id }],
      () => `c${n++}`,
    );
    const copy = clones[0] as SolidEntity;
    if (copy.primitive.kind !== "sweep") throw new Error("kind");
    expect(copy.primitive.profileId).toBe("c1");
    expect(copy.primitive.pathId).toBe("Q");
  });

  it("consumes the profile and leaves the PATH visible", () => {
    // §16.11 consumes the profile and says nothing about the path — and a path is
    // usually drawing content in its own right. Leaving it visible is also the
    // one way a drafter can watch the association work today.
    const { d, solid } = scene();
    expect(d.visible(d.get("P")!)).toBe(false);
    expect(d.visible(d.get("Q")!)).toBe(true);
    expect(d.consumedSourcesOf([solid.id])).toEqual(["P"]);
  });
});

describe("a MIRRORED sweep (spec.md §16.13)", () => {
  /** An L — chiral, and the point of it: its tall leg sits to one side. */
  const ell = (id: string): Entity =>
    makePolyline(
      id,
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 4, y: 0, bulge: 0 },
        { x: 4, y: 1, bulge: 0 },
        { x: 1, y: 1, bulge: 0 },
        { x: 1, y: 4, bulge: 0 },
        { x: 0, y: 4, bulge: 0 },
      ],
      true,
      "0",
    );

  /** Where the body's HIGHEST material sits across the path. */
  const topSpan = (e: SolidEntity): [number, number] => {
    const vs = solidFaces(e.at, 0, e.rotation, e.primitive, 0.002).flat();
    const top = Math.max(...vs.map((q) => q.z));
    const at = vs.filter((q) => Math.abs(q.z - top) < 1e-9).map((q) => q.y);
    return [Math.min(...at), Math.max(...at)];
  };

  it("puts the section on the OTHER SIDE of the path", () => {
    // The claim a symmetric fixture cannot make, and the reason this one is an
    // L. Plan bounds cannot see it either: `sectionFrame` centres a section on
    // its own extent, so the across-range is symmetric whatever the shape sits
    // inside it — and the volume is unchanged by a reflection that is wrong.
    // Left unreflected, an L-shaped handrail mirrored across a stair came out
    // with its tall leg still to the same hand.
    const s = sweepOf(ell("P"), straight("Q"));
    const [loB, hiB] = topSpan(s);
    const [loA, hiA] = topSpan(mirrorEntity(s, pt(0, 0), pt(1, 0)) as SolidEntity);
    expect(loA).toBeCloseTo(-hiB, 6);
    expect(hiA).toBeCloseTo(-loB, 6);
    // And the span really is off-centre, or none of the above would mean much.
    expect(Math.abs(loB + hiB)).toBeGreaterThan(0.5);
  });

  it("reflects the PATH, not only the section", () => {
    // The straight path above runs along the mirror axis, so it is unchanged by
    // the reflection and cannot tell whether the path was reflected at all. A
    // BENT one can: this elbow turns +Y, and out of the mirror it must turn −Y.
    const bent = makePolyline(
      "B",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      false,
      "0",
    );
    const s = sweepOf(square("P"), bent);
    const before = solidPlanBounds(s.at, s.rotation, s.primitive);
    const after = solidPlanBounds(
      ...(() => {
        const m = mirrorEntity(s, pt(0, 0), pt(1, 0)) as SolidEntity;
        return [m.at, m.rotation, m.primitive] as const;
      })(),
    );
    expect(before.maxY).toBeGreaterThan(9);
    expect(after.minY).toBeCloseTo(-before.maxY, 6);
    expect(after.maxY).toBeCloseTo(-before.minY, 6);
  });

  it("stays wound OUTWARD, with an asymmetric section too", () => {
    // Reflecting the section reverses its winding, and the sweep's faces take
    // their outward direction from it — so the repair is not only to negate the
    // across-coordinate but to reverse the order. Without that the body is
    // correct in wireframe, negative in volume, and lit from within.
    const s = sweepOf(ell("P"), straight("Q"));
    const m = mirrorEntity(s, pt(0, 0), pt(1, 0)) as SolidEntity;
    expect(volumeOf(m)).toBeCloseTo(volumeOf(s), 5);
    expect(volumeOf(m)).toBeGreaterThan(0);
  });
});

/**
 * SWEEP's Base point, Scale and Twist (spec.md §16.11).
 *
 * All three are transformations of the SECTION in its own frame, so each is
 * checked by what it does to the BODY rather than by reading the parameter back:
 * a taper by volume, a base point by where the body sits relative to its path,
 * and a twist by where the section's own corners end up.
 */
describe("what a tapered or twisted sweep is", () => {
  /** A 4x4 square walked round in 48 short steps — fine enough to rule. */
  const dense = (id: string): Entity => {
    const corner = [
      [-2, -2],
      [2, -2],
      [2, 2],
      [-2, 2],
    ];
    const vs: { x: number; y: number; bulge: number }[] = [];
    for (let e = 0; e < 4; e++) {
      const [ax, ay] = corner[e];
      const [bx, by] = corner[(e + 1) % 4];
      for (let k = 0; k < 12; k++) {
        vs.push({ x: ax + ((bx - ax) * k) / 12, y: ay + ((by - ay) * k) / 12, bulge: 0 });
      }
    }
    return makePolyline(id, vs, true, "0");
  };

  const along = (extra: Partial<{ basePoint: Point; scale: number; twist: number }>) => {
    const s = sweepOf(square("P"), straight("Q"));
    return { ...s, primitive: { ...s.primitive, ...extra } } as SolidEntity;
  };

  it("SCALE tapers the section along the path", () => {
    // A 4x4 section swept 30 with the far end at half size is a frustum-ish
    // prism, and its volume follows the AREA, which goes as the square of the
    // factor: the mean of s(t)^2 over the run, times the section area and the
    // length. For s from 1 to 1/2 that is (1 + 1/2 + 1/4)/3 = 7/12.
    const v = volumeOf(along({ scale: 0.5 }));
    expect(v).toBeCloseTo(16 * 30 * (7 / 12), 1);
    // And smaller than the untapered body, which the mean alone would not prove.
    expect(v).toBeLessThan(volumeOf(along({})));
  });

  it("SCALE of 1 is exactly the sweep with no taper", () => {
    expect(volumeOf(along({ scale: 1 }))).toBeCloseTo(volumeOf(along({})), 9);
  });

  it("TWIST does not stretch the material: the volume is conserved", () => {
    // Twisting a prism turns every section without changing its area or its
    // spacing, so the volume is unchanged — the check that says the rotation is a
    // rotation and not a shear.
    //
    // Measured on a DENSE section, and that is not a fudge. A twisted sweep is a
    // ruled polyhedron, and the two triangulations of a twisted quad enclose
    // different volumes by a term LINEAR in the angle across it — so a 4-vertex
    // square loses a few percent no matter how finely the path is divided, while
    // a section fine enough for the ruled surface to model it keeps its volume to
    // a fraction of one. Testing the claim on the square would have been testing
    // the triangulation instead.
    const d = sweepOf(dense("D"), straight("Q"));
    const twisted = { ...d, primitive: { ...d.primitive, twist: Math.PI / 2 } } as SolidEntity;
    expect(volumeOf(d)).toBeCloseTo(16 * 30, 3);
    expect(volumeOf(twisted)).toBeGreaterThan(16 * 30 * 0.99);
    expect(volumeOf(twisted)).toBeLessThanOrEqual(16 * 30);
  });

  it("FACETS the twist, rather than turning through it in one step", () => {
    // A straight path has two stations, which describes an untwisted sweep
    // exactly — every cell is planar. Twisted, that same pair is one ruled cell
    // doing the whole turn: an antiprism, visibly faceted and a third short of
    // the volume. So a twist is faceted on §16.9's terms, like a cylinder.
    const one = along({ twist: Math.PI / 2 });
    const stations = new Set(
      solidFaces(one.at, 0, one.rotation, one.primitive, 0.002).flat().map((q) => q.x),
    );
    expect(stations.size).toBeGreaterThan(12);
    // An untwisted sweep along the same line gets no extra stations at all: the
    // subdivision is for the twist, and nothing else pays for it.
    const plain = new Set(
      solidFaces(along({}).at, 0, 0, along({}).primitive, 0.002).flat().map((q) => q.x),
    );
    expect(plain.size).toBe(2);
  });

  it("TWIST really does turn it — a quarter turn swaps the section's axes", () => {
    // Volume alone cannot tell a twist from nothing, so this measures the shape:
    // the 4x4 square starts 4 wide ACROSS the path and 4 tall, and at a quarter
    // turn its corners have swapped which is which. Taken at the FAR end, since
    // the near end is untwisted by definition.
    const far = (e: SolidEntity) => {
      const vs = solidFaces(e.at, 0, e.rotation, e.primitive, 0.002)
        .flat()
        .filter((q) => q.x > 29.9);
      return {
        y: Math.max(...vs.map((q) => q.y)) - Math.min(...vs.map((q) => q.y)),
        z: Math.max(...vs.map((q) => q.z)) - Math.min(...vs.map((q) => q.z)),
      };
    };
    // A 45° turn is the one that shows it unambiguously: a square turned an
    // eighth spans its DIAGONAL, 4*sqrt(2), in both directions. A quarter turn
    // would leave a square looking exactly like itself — the fixture cannot
    // distinguish that, and choosing 45° instead of 90° is the whole point.
    const spun = far(along({ twist: Math.PI / 4 }));
    expect(spun.y).toBeCloseTo(4 * Math.SQRT2, 3);
    expect(spun.z).toBeCloseTo(4 * Math.SQRT2, 3);
    const plain = far(along({}));
    expect(plain.y).toBeCloseTo(4, 6);
  });

  it("TWIST is spread by ARC LENGTH, not by station index", () => {
    // Two paths of the SAME shape and length, sampled utterly differently: one
    // line, and a polyline whose vertices bunch up near the start. Measured by
    // distance the two bodies are identical; measured by index the bunched one
    // does three quarters of its turning in the first tenth of its length.
    //
    // It matters because stations come from the path's own tessellation, and a
    // curved stretch carries far more of them per unit length than a straight
    // one — so "twist 90° along this path" would mean something different for
    // two paths a drafter cannot tell apart.
    const bunched = makePolyline(
      "B",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 1, y: 0, bulge: 0 },
        { x: 2, y: 0, bulge: 0 },
        { x: 3, y: 0, bulge: 0 },
        { x: 30, y: 0, bulge: 0 },
      ],
      false,
      "0",
    );
    const spanAt = (e: SolidEntity, x: number) => {
      const vs = solidFaces(e.at, 0, e.rotation, e.primitive, 0.002)
        .flat()
        .filter((q) => Math.abs(q.x - x) < 0.05);
      return Math.max(...vs.map((q) => q.y)) - Math.min(...vs.map((q) => q.y));
    };
    const many = sweepOf(square("P"), bunched);
    const b = { ...many, primitive: { ...many.primitive, twist: Math.PI / 4 } } as SolidEntity;
    // Three units along is a TENTH of the length but three quarters of the way
    // through the stations. By distance the section has turned 4.5° and spans
    // 4·(cos 4.5° + sin 4.5°) = 4.30; by index it would have turned 33.75° and
    // span 5.55. The two are not close, which is the point of the fixture.
    expect(spanAt(b, 3)).toBeCloseTo(4.301, 2);
    // And at the far end it has turned the full 45°, spanning the diagonal.
    expect(spanAt(b, 30)).toBeCloseTo(4 * Math.SQRT2, 3);
  });

  it("BASE POINT moves the body, not the path", () => {
    // The point of the profile that rides the path. Offsetting it by 3 across
    // moves the whole body 3 the other way relative to the path, and moves the
    // path not at all — the path is a different object and is not consumed.
    const plain = solidPlanBounds(along({}).at, 0, along({}).primitive);
    const moved = along({ basePoint: { x: 3, y: 0 } });
    const after = solidPlanBounds(moved.at, 0, moved.primitive);
    expect(after.minY).toBeCloseTo(plain.minY - 3, 6);
    expect(after.maxY).toBeCloseTo(plain.maxY - 3, 6);
    // Along the path, nothing changed: an across-offset is across only.
    expect(after.minX).toBeCloseTo(plain.minX, 6);
  });

  it("BASE POINT leaves the SIZE alone", () => {
    // It re-anchors; it does not scale. A body that shrank when its anchor moved
    // would mean the offset had been applied after the taper rather than before.
    const moved = along({ basePoint: { x: 3, y: 1 } });
    expect(volumeOf(moved)).toBeCloseTo(volumeOf(along({})), 6);
  });

  it("composes all three, and the anchor is what stays on the path", () => {
    // Scale about the anchor and turn about the anchor, so the anchored point is
    // the one that cannot move — which is what makes "base point" mean anything
    // once a taper and a twist are also in play. At the START of the path the
    // factor is 1 and the angle 0, so the anchor sits exactly on the first
    // station whatever the other two are.
    const all = along({ basePoint: { x: 1.5, y: 0.5 }, scale: 0.25, twist: Math.PI / 3 });
    const near = solidFaces(all.at, 0, all.rotation, all.primitive, 0.002)
      .flat()
      .filter((q) => Math.abs(q.x) < 1e-9);
    // The near ring is the section re-anchored and otherwise untouched, so the
    // anchor's own offset puts its extremes at −2−1.5 and 2−1.5 across.
    expect(Math.min(...near.map((q) => q.y))).toBeCloseTo(-3.5, 6);
    expect(Math.max(...near.map((q) => q.y))).toBeCloseTo(0.5, 6);
  });

  it("keeps the plan outline honest about a taper", () => {
    // The plan takes the across-extent PER STATION. Taken once for the whole
    // section, a body scaled to a tenth at its far end would still report a full
    // width there — and everything that reads bounds (zoom extents, window
    // selection, snapping) would believe it.
    const t = along({ scale: 0.1 });
    const b = solidPlanBounds(t.at, 0, t.primitive);
    expect(b.maxY).toBeCloseTo(2, 6);
    const [wide, narrow] = solidFootprint(t.at, 0, t.primitive);
    const spanAt = (loop: Point[], x: number) =>
      loop.filter((q) => Math.abs(q.x - x) < 0.01).map((q) => q.y);
    expect(Math.abs(spanAt(wide, 30)[0] ?? 0)).toBeCloseTo(0.2, 6);
    expect(Math.abs(spanAt(narrow, 0)[0] ?? 0)).toBeCloseTo(2, 6);
  });
});

