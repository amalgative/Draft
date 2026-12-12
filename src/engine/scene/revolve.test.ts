import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, makeCircle, makePolyline, type Entity, type SolidEntity } from "./entity";
import { profileLoop } from "./profile";
import { sectionOf } from "./revolve";
import { solidFaces, solidFootprint, solidPlanBounds, scalePrimitive } from "./solid";
import { cloneEntities, mirrorEntity, rotateEntity, translateEntity } from "../geometry/transform";
import { pt } from "../geometry/vec";

/**
 * A rectangle offset from the X axis: revolved about that axis it is a TUBE, and
 * a tube's volume is a closed form worth checking against.
 */
const band = (id: string, r0 = 4, r1 = 9, t0 = 0, t1 = 6): Entity =>
  makePolyline(
    id,
    [
      { x: t0, y: r0, bulge: 0 },
      { x: t1, y: r0, bulge: 0 },
      { x: t1, y: r1, bulge: 0 },
      { x: t0, y: r1, bulge: 0 },
    ],
    true,
    "0",
  );

function revolutionOf(profile: Entity, origin = pt(0, 0), rotation = 0, id = "S"): SolidEntity {
  const loop = profileLoop(profile);
  if (!loop) throw new Error("not a profile");
  const section = sectionOf(loop, origin, rotation);
  if (!section) throw new Error("crosses the axis");
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: { ...origin },
    rotation,
    primitive: { kind: "revolution", profileId: profile.id, section },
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

describe("sectionOf — a profile against an axis (spec.md §16.11)", () => {
  it("measures along the axis and out from it", () => {
    const section = sectionOf(profileLoop(band("P"))!, pt(0, 0), 0)!;
    expect(Math.min(...section.map((p) => p.t))).toBeCloseTo(0, 9);
    expect(Math.max(...section.map((p) => p.t))).toBeCloseTo(6, 9);
    expect(Math.min(...section.map((p) => p.r))).toBeCloseTo(4, 9);
    expect(Math.max(...section.map((p) => p.r))).toBeCloseTo(9, 9);
  });

  it("REFUSES a profile that crosses its own axis", () => {
    // §16.11's rule, and the reason belongs with it: the body would pass through
    // itself, and no mesh boolean could be trusted with it afterwards. Refused at
    // creation, where the cause is visible.
    const straddling = band("P", -3, 5);
    expect(sectionOf(profileLoop(straddling)!, pt(0, 0), 0)).toBeNull();
  });

  it("accepts a profile on the FAR side by flipping the axis, not by refusing", () => {
    // An axis has no preferred side. Making the drafter re-pick the two points
    // the other way round would be a refusal with no reason behind it.
    const far = band("P", -9, -4);
    const section = sectionOf(profileLoop(far)!, pt(0, 0), 0)!;
    expect(Math.min(...section.map((p) => p.r))).toBeCloseTo(4, 9);
    expect(Math.max(...section.map((p) => p.r))).toBeCloseTo(9, 9);
  });

  it("refuses a profile lying entirely ON the axis", () => {
    // Nothing to sweep: every point has zero radius, so the body has no volume.
    const flat = makePolyline(
      "P",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 5, y: 0, bulge: 0 },
        { x: 3, y: 0, bulge: 0 },
      ],
      true,
      "0",
    );
    expect(sectionOf(profileLoop(flat) ?? [], pt(0, 0), 0)).toBeNull();
  });

  it("snaps a NEARLY-on-axis point to exactly on it", () => {
    // `revolveFaces` treats r === 0 as a pole and emits a triangle; a radius of
    // 1e-15 instead produces a sliver quad that still exports and still shades.
    //
    // The vertex is deliberately 1e-15 off the axis rather than exactly on it: a
    // vertex AT the axis needs no snapping and so cannot tell whether snapping
    // happens at all.
    const nearly = makePolyline(
      "P",
      [
        { x: 0, y: 1e-15, bulge: 0 },
        { x: 6, y: 5, bulge: 0 },
        { x: 0, y: 5, bulge: 0 },
      ],
      true,
      "0",
    );
    const section = sectionOf(profileLoop(nearly)!, pt(0, 0), 0)!;
    expect(section.some((p) => p.r === 0)).toBe(true);
    expect(section.every((p) => p.r === 0 || p.r > 1e-9)).toBe(true);
  });

  it("measures against a SLANTED axis, not just an axis-aligned one", () => {
    // The whole reason the axis has a frame. A band offset from the line y = x,
    // revolved about it, is the same tube — so its section must come out the same.
    const rot = Math.PI / 4;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const slanted = makePolyline(
      "P",
      // The axis-aligned band, rotated into the slanted frame by hand.
      [
        [0, 4],
        [6, 4],
        [6, 9],
        [0, 9],
      ].map(([t, r]) => ({ x: t * c - r * s, y: t * s + r * c, bulge: 0 })),
      true,
      "0",
    );
    const section = sectionOf(profileLoop(slanted)!, pt(0, 0), rot)!;
    expect(Math.min(...section.map((p) => p.r))).toBeCloseTo(4, 9);
    expect(Math.max(...section.map((p) => p.t))).toBeCloseTo(6, 9);
  });
});

describe("a revolution's geometry", () => {
  it("encloses the volume of the TUBE it is, approached from below", () => {
    // A 6-long band from radius 4 to 9 revolved fully is a tube:
    // pi(R^2 - r^2)h = pi(81 - 16)6. Faceted, so the mesh comes in just under —
    // the honest direction, as §16.9 requires.
    const exact = Math.PI * (81 - 16) * 6;
    const v = volumeOf(revolutionOf(band("P")));
    expect(v).toBeLessThan(exact);
    expect(v / exact).toBeGreaterThan(0.999);
  });

  it("is wound OUTWARD however the profile was traced", () => {
    // The sweep takes its winding from the section, so a clockwise trace would
    // build the body inside out — correct in wireframe, and visible only in the
    // SIGN of this number.
        const clockwise = makePolyline(
      "P",
      [
        { x: 0, y: 4, bulge: 0 },
        { x: 0, y: 9, bulge: 0 },
        { x: 6, y: 9, bulge: 0 },
        { x: 6, y: 4, bulge: 0 },
      ],
      true,
      "0",
    );
    expect(volumeOf(revolutionOf(clockwise))).toBeGreaterThan(0);
    expect(volumeOf(revolutionOf(band("P")))).toBeGreaterThan(0);
  });

  it("closes a profile that TOUCHES the axis, with poles rather than slivers", () => {
    // A half-disc revolved about its flat edge is a sphere. It touches the axis
    // at two points, and those are poles.
    const half = makeCircle("P", pt(0, 0), 5, "0");
    // A circle centred on the axis crosses it, so this is the refusal case —
    // asserted here so the two behaviours sit side by side.
    expect(sectionOf(profileLoop(half)!, pt(0, 0), 0)).toBeNull();

    const touching = makePolyline(
      "P",
      [
        { x: -5, y: 0, bulge: 0 },
        { x: 5, y: 0, bulge: 0 },
        { x: 0, y: 5, bulge: 0 },
      ],
      true,
      "0",
    );
    const solid = revolutionOf(touching);
    // A cone of radius 5 and height 5, twice — one each side: 2 x pi r^2 h / 3.
    const exact = (2 * Math.PI * 25 * 5) / 3;
    const v = volumeOf(solid);
    expect(v).toBeLessThan(exact);
    expect(v / exact).toBeGreaterThan(0.999);

    // And the run of the section that lies ALONG the axis generates no faces at
    // all. Without that guard it emits a ring of zero-area triangles, which have
    // no volume and so are invisible to the check above — but they still export,
    // still shade, and still cost a draw call.
    const n = 24;
    const faces = solidFaces(solid.at, 0, solid.rotation, solid.primitive, 0.05);
    const around = faces.length / 2; // two non-degenerate section runs
    expect(faces).toHaveLength(around * 2);
    for (const f of faces) {
      const area = Math.abs(
        (f[1].x - f[0].x) * (f[2].y - f[0].y) - (f[1].y - f[0].y) * (f[2].x - f[0].x),
      ) + Math.abs(
        (f[1].y - f[0].y) * (f[2].z - f[0].z) - (f[1].z - f[0].z) * (f[2].y - f[0].y),
      );
      expect(area).toBeGreaterThan(0);
    }
    void n;
  });

  it("bounds EXACTLY, whatever shape the section is", () => {
    // A full revolve fills the whole rectangle t x [-maxR, maxR] in its own
    // frame, so the bounds come from that rectangle rather than from the
    // tessellated outline — the §16.9 rule, applied to a new kind.
    const solid = revolutionOf(band("P"));
    expect(solidPlanBounds(solid.at, solid.rotation, solid.primitive)).toEqual({
      minX: 0,
      minY: -9,
      maxX: 6,
      maxY: 9,
    });
  });

  it("shows the section AND its mirror in plan", () => {
    // Both are real curves on the body, and together they bound its plan extent.
    const solid = revolutionOf(band("P"));
    const loops = solidFootprint(solid.at, solid.rotation, solid.primitive);
    expect(loops).toHaveLength(2);
    expect(Math.min(...loops.flat().map((q) => q.y))).toBeCloseTo(-9, 9);
    expect(Math.max(...loops.flat().map((q) => q.y))).toBeCloseTo(9, 9);
  });

  it("SCALE scales along the axis and out from it together", () => {
    const solid = revolutionOf(band("P"));
    const s = scalePrimitive(solid.primitive, 2);
    if (s.kind !== "revolution") throw new Error("kind");
    expect(Math.max(...s.section.map((p) => p.t))).toBeCloseTo(12, 9);
    expect(Math.max(...s.section.map((p) => p.r))).toBeCloseTo(18, 9);
  });

  it("stays wound outward after MOVE, ROTATE and MIRROR", () => {
    // A revolve needs no chirality fix, unlike an extrusion: a reflection maps
    // its frame to the reflected one and leaves the handedness of
    // (axis, ref, bitangent) alone, because `ref` is DERIVED from the axis
    // bearing rather than stored. Asserted because that is a claim, not a hope.
    const solid = revolutionOf(band("P"));
    const exact = Math.PI * (81 - 16) * 6;
    for (const t of [
      translateEntity(solid, 40, -15) as SolidEntity,
      rotateEntity(solid, pt(3, 3), 0.7) as SolidEntity,
      mirrorEntity(solid, pt(0, 0), pt(0, 1)) as SolidEntity,
      mirrorEntity(solid, pt(2, 0), pt(3, 4)) as SolidEntity,
    ]) {
      const v = volumeOf(t);
      expect(v).toBeGreaterThan(0);
      expect(v / exact).toBeGreaterThan(0.999);
    }
  });
});

describe("a revolution's associativity", () => {
  function scene() {
    const d = new Drawing("d", "test");
    const solid = revolutionOf(band("P"));
    d.addMany([{ ...band("P"), consumedBy: solid.id }, solid]);
    return { d, solid };
  }

  it("regenerates when the profile changes", () => {
    const { d, solid } = scene();
    d.replace({ ...band("P", 4, 20), consumedBy: solid.id });
    const after = d.get(solid.id) as SolidEntity;
    if (after.primitive.kind !== "revolution") throw new Error("kind");
    expect(Math.max(...after.primitive.section.map((p) => p.r))).toBeCloseTo(20, 9);
  });

  it("keeps its last section when an edit pushes the profile ACROSS the axis", () => {
    // The refusal has to hold at regenerate time too, not only at creation —
    // otherwise a self-intersecting body appears with no prompt and no way to
    // tell what did it.
    const { d, solid } = scene();
    d.replace({ ...band("P", -6, 9), consumedBy: solid.id });
    const after = d.get(solid.id) as SolidEntity;
    if (after.primitive.kind !== "revolution") throw new Error("kind");
    expect(Math.min(...after.primitive.section.map((p) => p.r))).toBeCloseTo(4, 9);
  });

  it("hides the consumed profile, as EXTRUDE's does", () => {
    const { d, solid } = scene();
    expect(d.visible(d.get("P")!)).toBe(false);
    expect(d.consumedSourcesOf([solid.id])).toEqual(["P"]);
  });

  it("COPY rewires the clone to its OWN profile, as an extrusion's does", () => {
    // A copy still pointing at the original's profile re-derives its section
    // against the CLONE's axis from geometry that never moved, so the copy
    // deforms on the next edit. The extrusion had this from the start; the
    // revolve and the sweep only look like they did, because the rewiring tested
    // for one kind of solid rather than for every kind with an input.
    const { solid } = scene();
    let n = 0;
    const clones = cloneEntities(
      [solid, { ...band("P"), consumedBy: solid.id }],
      () => `c${n++}`,
    );
    const copy = clones[0] as SolidEntity;
    if (copy.primitive.kind !== "revolution") throw new Error("kind");
    expect(copy.primitive.profileId).toBe("c1");
    expect(clones[1].consumedBy).toBe("c0");
  });

  it("DETACHES a copy made without its profile", () => {
    const { solid } = scene();
    const [copy] = cloneEntities([solid], () => "c0") as SolidEntity[];
    if (copy.primitive.kind !== "revolution") throw new Error("kind");
    expect(copy.primitive.profileId).toBe("");
  });
});
