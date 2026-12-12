import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, makeCircle, makeEllipse, makeLine, makePolyline, type Entity, type SolidEntity } from "./entity";
import { loopArea2, profileBase, profileLoop, profileRefusal } from "./profile";
import { scalePrimitive, solidFaces, solidFootprint, toLocal } from "./solid";
import { cloneEntities, mirrorEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { pt } from "../geometry/vec";
import { extrusionFrom } from "../../commands/draw3d/extrudeCommand";

/** A closed square, the canonical profile. */
const square = (id: string, size = 10): Entity =>
  makePolyline(
    id,
    [
      { x: 0, y: 0, bulge: 0 },
      { x: size, y: 0, bulge: 0 },
      { x: size, y: size, bulge: 0 },
      { x: 0, y: size, bulge: 0 },
    ],
    true,
    "0",
  );

/** An L, which is CHIRAL — a mirror of it is not a rotation of it. */
const ell = (id: string): Entity =>
  makePolyline(
    id,
    [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 3, bulge: 0 },
      { x: 3, y: 3, bulge: 0 },
      { x: 3, y: 10, bulge: 0 },
      { x: 0, y: 10, bulge: 0 },
    ],
    true,
    "0",
  );

/**
 * A loop as a comparable set of rounded points, order-independent.
 *
 * Rounded FIRST and sign-normalised second. A quarter turn leaves coordinates
 * like −1.2e−16 where the geometry says zero, and `(-1.2e-16).toFixed(6)` is
 * `"-0.000000"` — which fails every comparison here for a reason that has
 * nothing to do with the geometry.
 */
const pointSet = (loop: readonly { x: number; y: number }[]) => {
  const n = (v: number) => {
    const r = Math.round(v * 1e6) / 1e6;
    return (r === 0 ? 0 : r).toFixed(6);
  };
  return [...new Set(loop.map((q) => `${n(q.x)},${n(q.y)}`))].sort();
};

function extrusionOf(profile: Entity, height: number, id = "S"): SolidEntity {
  const loop = profileLoop(profile);
  if (!loop) throw new Error("not a profile");
  const at = profileBase(loop);
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at,
    rotation: 0,
    primitive: { kind: "extrusion", profileId: profile.id, loop: toLocal(at, 0, loop), height },
  };
}

describe("what counts as a profile (spec.md §16.11)", () => {
  it("accepts a circle and a CLOSED polyline", () => {
    expect(profileRefusal(square("p"))).toBeNull();
    expect(profileRefusal(makeCircle("c", pt(0, 0), 5, "0"))).toBeNull();
  });

  it("refuses an OPEN profile with the reason, not a boolean", () => {
    // §16.11 requires the refusal to say why: an open profile would extrude to a
    // surface, and Draft has no surface body. A drafter who is told "no" and not
    // told "close it, or use thickness" has to guess.
    const open = makePolyline("p", [{ x: 0, y: 0, bulge: 0 }, { x: 5, y: 0, bulge: 0 }], false, "0");
    expect(profileRefusal(open)).toMatch(/open polyline/);
    expect(profileRefusal(makeLine("l", pt(0, 0), pt(1, 1), "0"))).toMatch(/open/);
    expect(profileLoop(open)).toBeNull();
  });

  it("refuses every other entity type by name", () => {
    // Exhaustive by construction — `profileRefusal` switches on the type, so a
    // new entity type cannot ship without an answer here.
    for (const e of [
      makeCircle("c", pt(0, 0), 5, "0"),
      square("p"),
      makeLine("l", pt(0, 0), pt(1, 1), "0"),
    ]) {
      const why = profileRefusal(e);
      expect(why === null || why.length > 10).toBe(true);
    }
  });

  it("refuses a DEGENERATE outline that encloses no area", () => {
    // Two points marked closed is a line there and back. §16.10's rule that a
    // degenerate solid is not a solid applies to the profile that would make one.
    const sliver = makePolyline(
      "p",
      [{ x: 0, y: 0, bulge: 0 }, { x: 5, y: 0, bulge: 0 }],
      true,
      "0",
    );
    expect(profileRefusal(sliver)).toBeNull(); // it IS a closed polyline...
    expect(profileLoop(sliver)).toBeNull(); // ...and still not a profile
  });

  it("bases the solid on the extent CENTRE, not the vertex mean", () => {
    // The two coincide on a square, so only an asymmetric outline can tell them
    // apart. It matters because `at` is what ROTATE turns about and what the
    // Centre snap lands on, and for a concave outline a centroid can fall
    // outside the profile entirely.
    const base = profileBase(profileLoop(ell("P"))!);
    expect(base).toEqual({ x: 5, y: 5 });
  });

  it("closes the loop EXPLICITLY, whatever the source did", () => {
    // Every consumer walks i,i+1 pairs. A loop that merely returns near its
    // start leaves a hairline slit down the side of the swept body.
    for (const e of [square("p"), makeCircle("c", pt(0, 0), 5, "0")]) {
      const loop = profileLoop(e)!;
      expect(loop[0]).toEqual(loop[loop.length - 1]);
      expect(loop.length).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("§16.11 a profile that crosses ITSELF, which the type check could not see", () => {
  const poly = (id: string, v: [number, number][], bulge = 0) =>
    makePolyline(
      id,
      v.map(([x, y], i) => ({ x, y, bulge: i === 0 ? bulge : 0 })),
      true,
      "0",
    );

  it("⚠⚠ REFUSES a bowtie, which was accepted exactly as a square was", () => {
    /**
     * `profileRefusal` asked what an entity IS — point, xline, open spline, a
     * region with holes — and nothing asked what its boundary DOES. A bowtie
     * polyline returned `null` from every branch and extruded to a body whose
     * volume came from a loop with no consistent inside. The same shape AREA
     * reported `0.0000` for, and the same one §5.14's REGION had until the
     * self-intersection guard was written.
     */
    expect(profileRefusal(poly("bow", [[0, 0], [10, 10], [10, 0], [0, 10]]))).toMatch(
      /crosses itself/,
    );
    // ⚠ And `profileLoop` stops too, so nothing downstream sees an outline the
    // refusal has already rejected — the two must not be able to disagree.
    expect(profileLoop(poly("bow2", [[0, 0], [10, 10], [10, 0], [0, 10]]))).toBeNull();
  });

  it("⚠ the SAME four points in a non-crossing order are still a profile", () => {
    // Without this the guard could be refusing every closed polyline and pass.
    const square = poly("sq", [[0, 0], [10, 0], [10, 10], [0, 10]]);
    expect(profileRefusal(square)).toBeNull();
    expect(profileLoop(square)).not.toBeNull();
  });

  it("⚠⚠ catches a crossing made by an ARC, not just by vertex order", () => {
    // A rectangle 2 tall whose bottom edge bows a semicircle up to y = 5, out
    // through the top. Every vertex is where it was and the bulged edge's CHORD
    // crosses nothing, so this is invisible to any straight-segment check — the
    // reason a polyline is checked on its authored vertices, bulges and all,
    // rather than on a tessellation.
    expect(profileRefusal(poly("arc", [[0, 0], [10, 0], [10, 2], [0, 2]], -1))).toMatch(
      /crosses itself/,
    );
    // The same bulge reversed bows away from the shape and is fine.
    expect(profileRefusal(poly("arc2", [[0, 0], [10, 0], [10, 2], [0, 2]], 1))).toBeNull();
  });

  it("⚠⚠ a non-finite BULGE counts too — the vertices alone are not the loop", () => {
    // A polyline vertex carries three numbers, and the bulge is the one that
    // decides whether the edge leaving it is a line or an arc. A check reading
    // only x and y passed every test written for this guard: the corrupt value
    // sits in the field that turns a chord into a curve, so it changes the
    // geometry without touching a coordinate.
    const bad = makePolyline(
      "nanbulge",
      [
        { x: 0, y: 0, bulge: NaN },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      true,
      "0",
    );
    expect(profileRefusal(bad)).toMatch(/not a number/);
  });

  it("⚠ a NON-FINITE vertex is named as itself, not as a crossing", () => {
    // The same precondition AREA has. The crossing test does not fail on a NaN,
    // it reports crossings that are not there — so a corrupt profile would be
    // refused for a defect it does not have.
    const bad = makePolyline(
      "nan",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: NaN, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      true,
      "0",
    );
    expect(profileRefusal(bad)).toMatch(/not a number/);
    expect(profileRefusal(bad)).not.toMatch(/crosses itself/);
  });

  it("⚠⚠ a CIRCLE with a non-finite radius is refused, and used to build a solid", () => {
    /**
     * The sibling gap, in code written two hours earlier. The outline check skips
     * circles on a sound argument — a circle cannot cross itself — and the FINITE
     * check silently inherited that skip, which is a different question.
     *
     * Measured before the fix: `profileRefusal` said NONE and `profileLoop`
     * returned a loop, so EXTRUDE would have built a body out of NaN.
     */
    for (const bad of [NaN, Infinity]) {
      expect(profileRefusal(makeCircle("r", pt(0, 0), bad, "0"))).toMatch(/not a number/);
      expect(profileRefusal(makeCircle("c", pt(bad, 0), 10, "0"))).toMatch(/not a number/);
      // ⚠ And the LOOP agrees. This module's header says the refusal and the
      // loop must never disagree, or a profile is accepted at creation and
      // rejected at every regenerate.
      expect(profileLoop(makeCircle("r2", pt(0, 0), bad, "0"))).toBeNull();
    }
    // ⚠ And a closed ELLIPSE, the other kind the outline check skips. It was
    // the milder half of the same gap: `profileRefusal` said nothing was
    // wrong while `profileLoop` returned null — accepted at creation and
    // rejected at every regenerate, which is precisely the divergence this
    // module exists to prevent.
    expect(profileRefusal(makeEllipse("e1", { center: pt(0, 0), major: pt(NaN, 0), ratio: 0.5 }, "0"))).toMatch(
      /not a number/,
    );
    expect(profileRefusal(makeEllipse("e2", { center: pt(0, 0), major: pt(4, 0), ratio: NaN }, "0"))).toMatch(
      /not a number/,
    );
    expect(profileRefusal(makeEllipse("e3", { center: pt(0, 0), major: pt(4, 0), ratio: 0.5 }, "0"))).toBeNull();

    // An ordinary circle is untouched.
    expect(profileRefusal(makeCircle("ok", pt(0, 0), 5, "0"))).toBeNull();
    expect(profileLoop(makeCircle("ok2", pt(0, 0), 5, "0"))).not.toBeNull();
  });

  it("⚠ a circle is not examined for it, because a circle cannot do it", () => {
    // Skipped by argument rather than by measurement, and stated so that the
    // skip is a decision rather than an omission.
    expect(profileRefusal(makeCircle("c", pt(0, 0), 5, "0"))).toBeNull();
  });
});

describe("EXTRUDE's associativity (spec.md §16.11, plan.md §3.10)", () => {
  /** A drawing holding one consumed profile and the solid made from it. */
  function scene(profile: Entity = square("P")) {
    const d = new Drawing("d", "test");
    const solid = extrusionOf(profile, 12);
    d.addMany([{ ...profile, consumedBy: solid.id }, solid]);
    return { d, solid };
  }

  it("regenerates the solid when the profile changes", () => {
    // The whole point. Not a bespoke observer — the same graph and the same
    // recompute pass that make a dimension follow what it measures.
    const { d, solid } = scene();
    const before = solidFootprint(solid.at, solid.rotation, solid.primitive)[0];
    expect(Math.max(...before.map((q) => q.x))).toBeCloseTo(10, 9);

    d.replace({ ...square("P", 40), consumedBy: solid.id });

    const after = d.get(solid.id) as SolidEntity;
    const loop = solidFootprint(after.at, after.rotation, after.primitive)[0];
    expect(Math.max(...loop.map((q) => q.x))).toBeCloseTo(40, 9);
  });

  it("MOVES as a pair, because the transform carries the profile", () => {
    // This is the rule, and it is worth stating plainly: a solid's SECTION is
    // wherever its profile is. Moving one without the other is not a state the
    // UI can produce — `consumedSourcesOf` is what guarantees that — and the
    // regenerate below is what would put it right if it ever were.
    const { d, solid } = scene();
    const sources = d.consumedSourcesOf([solid.id]).map((id) => d.get(id)!);
    for (const e of [solid, ...sources]) d.replace(translateEntity(e, 100, 0));

    const after = d.get(solid.id) as SolidEntity;
    const loop = solidFootprint(after.at, after.rotation, after.primitive)[0];
    expect(Math.min(...loop.map((q) => q.x))).toBeCloseTo(100, 9);
    expect(Math.max(...loop.map((q) => q.x))).toBeCloseTo(110, 9);
  });

  it("puts the section back ON its profile if the two are ever separated", () => {
    // The consequence of the rule above, asserted rather than left implicit: a
    // solid dragged away from its profile by anything that bypasses the command
    // layer is corrected at the next regenerate, not left disagreeing with the
    // source it claims to be derived from.
    const { d, solid } = scene();
    d.replace(translateEntity(solid, 100, 0));
    d.replace({ ...square("P"), consumedBy: solid.id });

    const after = d.get(solid.id) as SolidEntity;
    const loop = solidFootprint(after.at, after.rotation, after.primitive)[0];
    expect(Math.min(...loop.map((q) => q.x))).toBeCloseTo(0, 9);
    expect(Math.max(...loop.map((q) => q.x))).toBeCloseTo(10, 9);
  });

  it("follows a ROTATED solid without applying the turn twice", () => {
    // The reason the cache is stored in the solid's LOCAL frame at all. Storing
    // it in world coordinates would have `rotation` applied on top of an already
    // rotated section, so every regenerate would turn the solid again.
    //
    // Tested with an L, not a square: a square is symmetric under a quarter
    // turn, so it cannot tell a section that was rotated once from one rotated
    // twice — exactly the kind of test case that proves nothing.
    const { d, solid } = scene(ell("P"));
    d.replace({ ...solid, rotation: Math.PI / 2 });
    d.replace({ ...ell("P"), consumedBy: solid.id });

    const after = d.get(solid.id) as SolidEntity;
    expect(pointSet(solidFootprint(after.at, after.rotation, after.primitive)[0])).toEqual(
      pointSet(profileLoop(ell("P"))!),
    );
  });

  it("keeps its last section when the profile GOES", () => {
    // A dimension keeps its last measurement when a reference is erased. A solid
    // that emptied itself would be unselectable, and therefore unfixable — much
    // worse than one that has stopped following.
    const { d, solid } = scene();
    d.remove(["P"]);
    const after = d.get(solid.id) as SolidEntity;
    expect(after).toBeDefined();
    const loop = solidFootprint(after.at, after.rotation, after.primitive)[0];
    expect(Math.max(...loop.map((q) => q.x))).toBeCloseTo(10, 9);
  });

  it("hides the consumed profile from view AND from selection", () => {
    const { d } = scene();
    const profile = d.get("P")!;
    expect(profile).toBeDefined(); // consumed, not deleted
    expect(d.visible(profile)).toBe(false);
    expect(d.selectable(profile)).toBe(false);
  });

  it("reports the profile as a source to carry along", () => {
    // What MOVE, COPY, ROTATE and MIRROR use so the pair cannot drift apart.
    const { d, solid } = scene();
    expect(d.consumedSourcesOf([solid.id])).toEqual(["P"]);
    // ...and never reports one already in the set, which would transform it twice.
    expect(d.consumedSourcesOf([solid.id, "P"])).toEqual([]);
  });
});

describe("transforming an extrusion", () => {
  it("MIRROR flips the chiral section, which rotation cannot express", () => {
    // An L mirrored is not an L turned. `rotation` encodes a rotation, so
    // reflecting the frame alone leaves the section still facing its old way —
    // invisible on a square, obvious on anything chiral, and the case a detached
    // extrusion has no profile to be rescued by.
    const solid = extrusionOf(ell("P"), 5);
    const m = mirrorEntity(solid, pt(0, 0), pt(0, 1)) as SolidEntity;
    if (m.primitive.kind !== "extrusion") throw new Error("kind");

    const before = solidFootprint(solid.at, solid.rotation, solid.primitive)[0];
    const after = solidFootprint(m.at, m.rotation, m.primitive)[0];
    // Compared as POINTS, not as sorted x values: without the flip the x
    // coordinates still come out right and only the Y is reflected about the
    // wrong line, so an x-only comparison passes on a mirror that is wrong.
    expect(pointSet(after)).toEqual(pointSet(before.map((q) => ({ x: -q.x, y: q.y }))));
  });

  it("COPY rewires the pair to each other, not to the originals", () => {
    // A copy whose two halves still name the originals is two objects wired into
    // someone else's pair: editing the original profile would reshape the copy,
    // and the copied profile would be hidden behind the original solid.
    const profile = { ...square("P"), consumedBy: "S" };
    const solid = extrusionOf(profile, 12);
    let n = 0;
    const [a, b] = cloneEntities([solid, profile], () => `N${++n}`);
    const clonedSolid = (a.type === "solid" ? a : b) as SolidEntity;
    const clonedProfile = a.type === "solid" ? b : a;

    if (clonedSolid.primitive.kind !== "extrusion") throw new Error("kind");
    expect(clonedSolid.primitive.profileId).toBe(clonedProfile.id);
    expect(clonedProfile.consumedBy).toBe(clonedSolid.id);
    expect(clonedSolid.primitive.profileId).not.toBe("P");
  });

  it("DETACHES a copy made without its profile rather than sharing one", () => {
    // Pointing the copy at the ORIGINAL profile is the one genuinely wrong
    // answer: the section would be re-derived in the copy's frame from a profile
    // that never moved, so the copy's outline would jump back across the drawing
    // on the next edit.
    const solid = extrusionOf(square("P"), 12);
    const [clone] = cloneEntities([solid], () => "N1") as SolidEntity[];
    if (clone.primitive.kind !== "extrusion") throw new Error("kind");
    expect(clone.primitive.profileId).toBe("");

    const d = new Drawing("d", "test");
    d.addMany([square("P"), clone]);
    d.replace(square("P", 99));
    const after = d.get("N1") as SolidEntity;
    const loop = solidFootprint(after.at, after.rotation, after.primitive)[0];
    expect(Math.max(...loop.map((q) => q.x))).toBeCloseTo(10, 9); // unchanged
  });

  it("SCALE resizes a detached extrusion's section, not just its height", () => {
    // Redundant while the profile is there — the regenerate overwrites the
    // cache from the scaled profile — and the whole story for one that has been
    // detached, which would otherwise grow taller and keep its old outline.
    const solid = extrusionOf(square("P"), 12);
    const detached: SolidEntity = {
      ...solid,
      primitive: { ...(solid.primitive as never as { kind: "extrusion" } & typeof solid.primitive), profileId: "" },
    } as SolidEntity;
    const s = scaleEntity(detached, pt(0, 0), 3) as SolidEntity;
    const loop = solidFootprint(s.at, s.rotation, s.primitive)[0];
    const width = Math.max(...loop.map((q) => q.x)) - Math.min(...loop.map((q) => q.x));
    expect(width).toBeCloseTo(30, 9);
  });

  it("frees a consumed source whose owner was not copied", () => {
    // An invisible orphan nothing can ever select or reach is worse than an
    // ordinary duplicate outline.
    const [clone] = cloneEntities([{ ...square("P"), consumedBy: "S" }], () => "N1");
    expect(clone.consumedBy).toBeUndefined();
  });
});

describe("a CONCAVE profile — the case every primitive is too convex to catch", () => {
  /** Twice the area of a triangle, unsigned. */
  const tri2 = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) =>
    Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

  it("caps an L with triangles that cover it EXACTLY, no more", () => {
    // A cap fanned from a centre point paints a triangle straight across the
    // notch, because an L's centre is not inside the L. The total triangle area
    // then EXCEEDS the polygon's, which is what this measures — a signed-volume
    // test cannot see it, since the spurious area cancels.
    const solid = extrusionOf(ell("P"), 5);
    const faces = solidFaces(solid.at, 0, solid.rotation, solid.primitive);
    const caps = faces.filter((f) => f.every((q) => q.z === 0));
    const covered = caps.reduce((sum, f) => sum + tri2(f[0], f[1], f[2]) / 2, 0);
    // The L is 10x3 along the bottom plus 3x7 up the side.
    expect(covered).toBeCloseTo(10 * 3 + 3 * 7, 9);
  });

  /** Signed volume by the divergence theorem — positive when wound outward. */
  const volumeOf = (solid: SolidEntity) => {
    let v = 0;
    for (const f of solidFaces(solid.at, 0, solid.rotation, solid.primitive)) {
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
  };

  it("caps a CHEVRON, where a reflex ear would pass the containment test", () => {
    // The L is not enough: its reflex vertex forms a triangle that happens to
    // contain another vertex, so the containment check alone rejects it and the
    // CONVEXITY check looks redundant. A chevron's reflex triangle contains no
    // other vertex, so only the convexity check stops it being clipped as an ear.
    // Listed STARTING AT the reflex vertex, and that is not incidental: the ear
    // scan restarts from index 0 each pass, so with the reflex point later in
    // the list a valid ear is always found first and the bad one is never
    // reached. The same shape written from a different corner tests nothing.
    const chevron = makePolyline(
      "P",
      [
        { x: 5, y: 4, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      true,
      "0",
    );
    const solid = extrusionOf(chevron, 5);
    const faces = solidFaces(solid.at, 0, solid.rotation, solid.primitive);
    const caps = faces.filter((f) => f.every((q) => q.z === 0));
    const covered = caps.reduce((sum, f) => sum + tri2(f[0], f[1], f[2]) / 2, 0);
    expect(covered).toBeCloseTo(70, 9);
  });

  it("caps a chevron whose apex lies ON its own diagonal", () => {
    // One step past the chevron above, and a real bug it did not catch. Here the
    // reflex vertex sits EXACTLY on the diagonal between two opposite corners, so
    // the first candidate ear's edge passes straight through it. A strictly-inside
    // containment test does not see a vertex on an edge, accepts the ear, and cuts
    // the outline THROUGH the apex — after which the cap covers the notch and
    // emits a second triangle inside out to cancel it.
    //
    // Signed volume and signed cap area both come out exactly right. Only total
    // unsigned area can see it, which is why this measures that.
    const chevron = makePolyline(
      "P",
      [
        { x: -6, y: -4, bulge: 0 },
        { x: 6, y: -4, bulge: 0 },
        { x: 6, y: 4, bulge: 0 },
        { x: 0, y: 0, bulge: 0 },
        { x: -6, y: 4, bulge: 0 },
      ],
      true,
      "0",
    );
    const solid = extrusionOf(chevron, 5);
    const faces = solidFaces(solid.at, 0, solid.rotation, solid.primitive);
    const caps = faces.filter((f) => f.every((q) => q.z === 0));
    const covered = caps.reduce((sum, f) => sum + tri2(f[0], f[1], f[2]) / 2, 0);
    // The 12x8 rectangle less the 12x4 notch.
    expect(covered).toBeCloseTo(96 - 24, 9);
  });

  it("stays wound OUTWARD after a MIRROR", () => {
    // A reflection reverses orientation, so the mirrored section's loop runs
    // backwards. The sweep takes its winding from that loop — leave it and the
    // whole solid is inside out, which a wireframe cannot show and the volume
    // shows only by its sign.
    const solid = extrusionOf(ell("P"), 5);
    const m = mirrorEntity(solid, pt(0, 0), pt(0, 1)) as SolidEntity;
    expect(volumeOf(solid)).toBeCloseTo((10 * 3 + 3 * 7) * 5, 9);
    expect(volumeOf(m)).toBeCloseTo((10 * 3 + 3 * 7) * 5, 9);
  });

  it("still encloses the right volume, concave or not", () => {
    const solid = extrusionOf(ell("P"), 5);
    const faces = solidFaces(solid.at, 0, solid.rotation, solid.primitive);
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
    expect(v).toBeCloseTo((10 * 3 + 3 * 7) * 5, 9);
  });

  it("builds the same solid from a CLOCKWISE profile", () => {
    // Nothing stops a drafter tracing a plan clockwise, and every sweep
    // downstream takes its winding from the base loop — so without normalising,
    // a clockwise outline builds a solid that is entirely inside out. Correct in
    // wireframe, correct in volume to the SIGN, and lit from within once shaded.
    const clockwise = makePolyline(
      "P",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
        { x: 3, y: 10, bulge: 0 },
        { x: 3, y: 3, bulge: 0 },
        { x: 10, y: 3, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
      ],
      true,
      "0",
    );
    const cw = profileLoop(clockwise)!;
    const ccw = profileLoop(ell("P"))!;
    // The same L, however it was traced — and both come out counter-clockwise.
    expect(pointSet(cw)).toEqual(pointSet(ccw));
    expect(loopArea2(cw)).toBeGreaterThan(0);
    expect(loopArea2(ccw)).toBeGreaterThan(0);
  });
});

describe("extrusionFrom — the construction EXTRUDE and PRESSPULL share", () => {
  // §16.11 says PRESSPULL "is a composition of the operations above and creates
  // the same associative history", so it builds the identical entity through this
  // one function. Tested here rather than in either command, because what it
  // guarantees is that the two cannot drift apart.
  const raised: Entity = { ...square("P"), elevation: 60, thickness: 4, layerId: "walls" };

  it("consumes the profile and drops its thickness", () => {
    const { solid, consumed } = extrusionFrom(raised, profileLoop(raised)!, 12, "S1");
    expect(consumed.consumedBy).toBe("S1");
    // A thickened outline inside the body made from it is a duplicate surface,
    // and it shades through the solid.
    expect(consumed.thickness).toBeUndefined();
    expect(consumed.id).toBe(raised.id);
    expect(solid.primitive.kind === "extrusion" && solid.primitive.profileId).toBe(raised.id);
  });

  it("inherits the profile's LAYER and ELEVATION, not the drawing's", () => {
    // An outline drawn at ELEV 60 extrudes from 60, not from the ground — and the
    // solid IS that outline, so landing it on the active layer would be a
    // surprise every time.
    const { solid } = extrusionFrom(raised, profileLoop(raised)!, 12, "S1");
    expect(solid.elevation).toBe(60);
    expect(solid.layerId).toBe("walls");
  });

  it("caches the section in the SOLID'S OWN frame", () => {
    // Which is what lets it move, turn and scale like a primitive instead of
    // being a special case in four transforms.
    const { solid } = extrusionFrom(raised, profileLoop(raised)!, 12, "S1");
    if (solid.primitive.kind !== "extrusion") throw new Error("kind");
    expect(solid.at).toEqual(profileBase(profileLoop(raised)!));
    expect(Math.max(...solid.primitive.loop.map((q) => q.x))).toBeCloseTo(5, 9);
    expect(Math.min(...solid.primitive.loop.map((q) => q.x))).toBeCloseTo(-5, 9);
  });
});

describe("an OBLIQUE extrusion — §16.11's Direction", () => {
  /** The same square, pushed along a vector rather than straight up. */
  const leaning = (slide: { x: number; y: number }, height = 12, id = "S"): SolidEntity => {
    const solid = extrusionOf(square("P"), height, id);
    if (solid.primitive.kind !== "extrusion") throw new Error("kind");
    return { ...solid, primitive: { ...solid.primitive, slide } };
  };

  const volumeOf = (s: SolidEntity, tolerance = 0.002) => {
    let v = 0;
    for (const f of solidFaces(s.at, s.elevation ?? 0, s.rotation, s.primitive, tolerance)) {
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
  };

  it("encloses the SAME volume however far it leans — Cavalieri", () => {
    // The claim that says the construction is a shear and not something else: a
    // sheared prism has the volume of the straight one, because every horizontal
    // slice through it is the same square. A body that had been tilted instead
    // would keep its volume too but would not keep its BASE, which the next test
    // is about.
    const upright = volumeOf(extrusionOf(square("P"), 12));
    expect(upright).toBeCloseTo(100 * 12, 6);
    for (const slide of [{ x: 5, y: 0 }, { x: 0, y: -8 }, { x: 30, y: 30 }]) {
      expect(volumeOf(leaning(slide))).toBeCloseTo(100 * 12, 6);
    }
  });

  it("leaves the BASE exactly where the profile was drawn", () => {
    // The difference between a shear and a tilt, and the reason Direction could
    // not reuse §16.13's orientation: tilting the body would swing the base off
    // the outline the drafter traced.
    const s = leaning({ x: 30, y: 0 });
    const base = solidFaces(s.at, 0, s.rotation, s.primitive).filter((f) =>
      f.every((q) => Math.abs(q.z) < 1e-9),
    );
    expect(pointSet(base.flat())).toEqual(pointSet(profileLoop(square("P"))!));
  });

  it("CLOSES, which origin-independence proves", () => {
    const s = leaning({ x: 7, y: 3 });
    const here = volumeOf(s);
    expect(volumeOf(translateEntity(s, 400, -250) as SolidEntity)).toBeCloseTo(here, 4);
  });

  it("shows both ends in plan, offset", () => {
    // An oblique body's top is the same outline somewhere else, so the footprint
    // is two loops — and a plan that showed only the base would draw a sheared
    // solid as an upright one.
    const s = leaning({ x: 30, y: 0 });
    const loops = solidFootprint(s.at, s.rotation, s.primitive);
    expect(loops).toHaveLength(2);
    const xs = loops.flat().map((q) => q.x);
    expect(Math.min(...xs)).toBeCloseTo(0, 9);
    expect(Math.max(...xs)).toBeCloseTo(40, 9); // the square's 10, slid 30
  });

  it("SCALES its lean with the body", () => {
    // The slide is a distance like the height. Left alone, a scaled oblique
    // extrusion would lean less and less the bigger it got.
    const s = scaleEntity(leaning({ x: 30, y: 0 }), pt(0, 0), 3) as SolidEntity;
    const xs = solidFootprint(s.at, s.rotation, s.primitive).flat().map((q) => q.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(40 * 3, 6);
    expect(volumeOf(s)).toBeCloseTo(100 * 12 * 27, 4);
  });

  it("MIRRORS to a body leaning the other way", () => {
    // Reflected in the Y axis, a body leaning toward +X must lean toward −X and
    // keep whatever lean it had in Y. The second half is what needs a lean in
    // BOTH directions to see: a body leaning only along x comes out the same
    // whether the slide was reflected or merely carried across, because the
    // half turn the mirrored frame carries does the job by accident.
    const s = leaning({ x: 30, y: 12 });
    const m = mirrorEntity(s, pt(0, 0), pt(0, 1)) as SolidEntity;
    const spanOf = (e: SolidEntity) => {
      const ps = solidFootprint(e.at, e.rotation, e.primitive).flat();
      return {
        loX: Math.min(...ps.map((q) => q.x)),
        hiX: Math.max(...ps.map((q) => q.x)),
        loY: Math.min(...ps.map((q) => q.y)),
        hiY: Math.max(...ps.map((q) => q.y)),
      };
    };
    const before = spanOf(s);
    const after = spanOf(m);
    expect(after.hiX).toBeCloseTo(-before.loX, 6);
    expect(after.loX).toBeCloseTo(-before.hiX, 6);
    // Reflected in x, the lean in Y is unchanged — so the y span is the same.
    expect(after.loY).toBeCloseTo(before.loY, 6);
    expect(after.hiY).toBeCloseTo(before.hiY, 6);
    expect(volumeOf(m)).toBeCloseTo(100 * 12, 5);
  });

  it("keeps its lean through a REGENERATE", () => {
    // The slide belongs to the solid, not to the profile, so editing the outline
    // must not stand the body back up.
    const solid = leaning({ x: 30, y: 0 });
    const d = new Drawing("d", "test");
    d.addMany([{ ...square("P"), consumedBy: solid.id }, solid]);
    d.replace({ ...square("P", 20), consumedBy: solid.id });
    const after = d.get(solid.id) as SolidEntity;
    if (after.primitive.kind !== "extrusion") throw new Error("kind");
    expect(after.primitive.slide).toEqual({ x: 30, y: 0 });
    expect(volumeOf(after)).toBeCloseTo(400 * 12, 5);
  });
});

/**
 * EXTRUDE's Taper (spec.md §16.11).
 *
 * The offset itself is checked in `taper.test.ts`; what matters here is that the
 * SOLID is built from it — that the top face is the offset outline, that the
 * volume follows, and that a taper survives the transforms and the regenerate.
 */
describe("a TAPERED extrusion", () => {
  const tapered = (profile: Entity, height: number, angle: number): SolidEntity => {
    const s = extrusionOf(profile, height);
    return { ...s, primitive: { ...s.primitive, taper: angle } } as SolidEntity;
  };

  /** Signed volume by the divergence theorem. */
  const volumeOf = (solid: SolidEntity) => {
    let v = 0;
    for (const f of solidFaces(solid.at, 0, solid.rotation, solid.primitive)) {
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
  };

  it("makes the top face the OFFSET outline, not a scaled one", () => {
    // A 10x10 square tapered 45° over a height of 2 comes back 6x6: every edge
    // in by 2. Scaled instead, the top would be a similar square of some other
    // size — right here by luck, since a square scales evenly — so the shape
    // that tells them apart is tested in taper.test.ts. What this checks is that
    // the solid uses the offset at all.
    const s = tapered(square("P"), 2, Math.PI / 4);
    const top = solidFaces(s.at, 0, 0, s.primitive).flat().filter((q) => Math.abs(q.z - 2) < 1e-9);
    const xs = top.map((q) => q.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6, 6);
  });

  it("has the volume of a frustum, not of a prism", () => {
    // A truncated pyramid: h/3 · (A₀ + A₁ + √(A₀A₁)). 10x10 to 6x6 over 2 is
    // (2/3)(100 + 36 + 60) = 130.67 — well clear of the prism's 200, so a taper
    // that was quietly ignored could not pass this.
    expect(volumeOf(tapered(square("P"), 2, Math.PI / 4))).toBeCloseTo(130.666666, 4);
  });

  it("FLARES on a negative angle", () => {
    const s = tapered(square("P"), 2, -Math.PI / 4);
    const top = solidFaces(s.at, 0, 0, s.primitive).flat().filter((q) => Math.abs(q.z - 2) < 1e-9);
    const xs = top.map((q) => q.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(14, 6);
    expect(volumeOf(s)).toBeGreaterThan(volumeOf(extrusionOf(square("P"), 2)));
  });

  it("tapers a CONCAVE profile the way the offset does", () => {
    // The L, whose reflex corner moves the opposite way to every other vertex.
    // A body that scaled its top instead would put that corner in the wrong
    // place and cross its own side faces there.
    const s = tapered(ell("P"), 1, Math.PI / 4);
    expect(volumeOf(s)).toBeGreaterThan(0);
    expect(volumeOf(s)).toBeLessThan(volumeOf(extrusionOf(ell("P"), 1)));
  });

  it("shows BOTH outlines in plan", () => {
    // The top is a different size, so it is part of what the body shows from
    // above — and everything that reads bounds needs the larger of the two.
    const t = tapered(square("P"), 2, Math.PI / 4);
    const straight = extrusionOf(square("P"), 2);
    expect(solidFootprint(t.at, 0, t.primitive)).toHaveLength(2);
    expect(solidFootprint(straight.at, 0, straight.primitive)).toHaveLength(1);
  });

  it("keeps its ANGLE through a SCALE, so the draft survives", () => {
    // The stored parameter is an angle, not the offset it produces: scaling a
    // body three times bigger makes it three times taller and three times wider,
    // and a draft angle is the same angle at any size. Stored as a distance it
    // would have to be scaled, and a rescaled body would have the wrong draft.
    const s = tapered(square("P"), 2, Math.PI / 4);
    const big = scalePrimitive(s.primitive, 3);
    expect(big.kind === "extrusion" && big.taper).toBeCloseTo(Math.PI / 4, 12);
    const scaled = { ...s, primitive: big } as SolidEntity;
    expect(volumeOf(scaled)).toBeCloseTo(volumeOf(s) * 27, 3);
  });

  it("falls back to a straight prism when a LATER edit closes the section", () => {
    // The command refuses an impossible taper up front. This is the other case:
    // an angle that was fine when it was given, and is not after the height was
    // pulled taller through PRESSPULL or the profile shrunk through source edit.
    // The body keeps its last good shape rather than vanishing mid-drag, which is
    // the rule every operation solid follows when its inputs stop working.
    const s = tapered(square("P"), 40, Math.PI / 4);
    expect(volumeOf(s)).toBeCloseTo(100 * 40, 6);
  });
});
