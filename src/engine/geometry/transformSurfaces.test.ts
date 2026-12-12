import { describe, expect, it } from "vitest";
import {
  cloneEntities,
  mirrorEntity,
  mirrorEntityInWorld,
  reflectPoint,
  rotateEntity,
  rotateEntityInWorld,
  scaleEntityInWorld,
  translateEntityInWorld,
} from "./transform";
import { pt } from "./vec";
import type { Point3 } from "./plane";
import type { SurfaceEntity } from "../scene/entity";
import { surfaceWorldRings } from "../scene/surface";
import { tiltAbout } from "../scene/solid";
import { rotatedAboutX, rotatedAboutY, WORLD_UCS } from "../scene/ucs";
import { place, placementFor } from "./rigid";
import { placeEntities } from "../../commands/draw3d/alignCommands";
import { rotated } from "../../commands/draw3d/rotate3dCommand";
import { SURFACE_PLACEMENTS, sheet, surfaceMappedDefect } from "./__fixtures__/surfaceOracle";

/**
 * Every transform on a SURFACE, through the transform FUNCTIONS, measured with
 * the surface oracle (feat/066-surface-tilt).
 *
 * ⚠⚠ The ruling, 2026-10-06: **surfaces get a tilt.** A surface kept only a
 * position and a plan bearing, so a turn about a tilted axis had nowhere to be
 * stored: ROTATE on a tilted UCS sent it through the planar re-framing, which
 * turned its outline by some in-plane angle and wrote a `normal` nothing reads
 * (pinned as known-wrong in `mirrorSurface.test.ts` by fix/066-tilted-ucs-solids,
 * now re-aimed). It now carries a solid's `tilt`, composed the solid's way, and
 * every transform below is the true image of the source — rings point for
 * point, triangles corner for corner with their outward normals.
 *
 * ⚠ The commands are measured in `src/commands/tiltedUcsSurfaces.test.ts`. These
 * are the functions under them, so a change to how a command READS its picks
 * (fix/066-ucs-commands, in flight) cannot move what is measured here.
 */

const unit = (v: Point3): Point3 => {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};

/** The world rotation by `angle` about the axis through `o` along unit `k` (Rodrigues). */
const turnAbout = (o: Point3, k: Point3, angle: number) => (q: Point3): Point3 => {
  const v = { x: q.x - o.x, y: q.y - o.y, z: q.z - o.z };
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const d = k.x * v.x + k.y * v.y + k.z * v.z;
  const x = { x: k.y * v.z - k.z * v.y, y: k.z * v.x - k.x * v.z, z: k.x * v.y - k.y * v.x };
  return {
    x: o.x + v.x * c + x.x * s + k.x * d * (1 - c),
    y: o.y + v.y * c + x.y * s + k.y * d * (1 - c),
    z: o.z + v.z * c + x.z * s + k.z * d * (1 - c),
  };
};

/** The world reflection in the plane through `o` with unit normal `n`. */
const reflectIn = (o: Point3, n: Point3) => (q: Point3): Point3 => {
  const d = 2 * ((q.x - o.x) * n.x + (q.y - o.y) * n.y + (q.z - o.z) * n.z);
  return { x: q.x - d * n.x, y: q.y - d * n.y, z: q.z - d * n.z };
};

const ANGLE = 0.7;
const ROOF = rotatedAboutX(WORLD_UCS, Math.PI / 3);
const TILTED = rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4);
const AXES: { name: string; o: Point3; k: Point3 }[] = [
  { name: "a vertical axis (plan)", o: { x: 3, y: -4, z: 0 }, k: { x: 0, y: 0, z: 1 } },
  { name: "an oblique axis", o: { x: 3, y: -4, z: 2 }, k: unit({ x: 0.35, y: -0.25, z: 1 }) },
  { name: "a roof's normal (UCS turned 60° about X)", o: { x: 0, y: 0, z: 0 }, k: ROOF.normal },
  { name: "a tilted UCS's normal (about X, then Y)", o: { x: 2, y: 3, z: 4 }, k: TILTED.normal },
  { name: "a vertical axis pointing DOWN", o: { x: 3, y: -4, z: 1 }, k: { x: 0, y: 0, z: -1 } },
];

const rot = (src: SurfaceEntity, got: SurfaceEntity, m: (q: Point3) => Point3) =>
  surfaceMappedDefect(src, got, m, { reflection: false });
const ref = (src: SurfaceEntity, got: SurfaceEntity, m: (q: Point3) => Point3) =>
  surfaceMappedDefect(src, got, m, { reflection: true });

describe("⛔⛔ ROTATE gives the true image of a surface, about any axis", () => {
  for (const ax of AXES) {
    for (const { name, extra } of SURFACE_PLACEMENTS) {
      it(`about ${ax.name}: ${name}`, () => {
        const source = sheet(extra);
        const turned = rotateEntityInWorld(source, ax.o, ax.k, ANGLE) as SurfaceEntity;
        // Placed by its own frame, as a solid is: a plane normal on one is a
        // field nothing that draws a surface reads.
        expect(turned.normal).toBeUndefined();
        expect(rot(source, turned, turnAbout(ax.o, ax.k, ANGLE))).toBeNull();
        // ⚠ The faces are the FILE's numbers and a turn never rewrites them.
        expect(turned.faces).toEqual(source.faces);
      });
    }
  }

  it("in plan (`rotateEntity`), a TILTED surface turns about the world Z, not its tipped local Z", () => {
    const source = sheet(SURFACE_PLACEMENTS[2].extra);
    const turned = rotateEntity(source, pt(3, -4), ANGLE) as SurfaceEntity;
    expect(rot(source, turned, turnAbout({ x: 3, y: -4, z: 0 }, { x: 0, y: 0, z: 1 }, ANGLE))).toBeNull();
  });

  it("stores a bearing and no tilt where it ends up upright", () => {
    const source = sheet(SURFACE_PLACEMENTS[1].extra);
    const turned = rotateEntityInWorld(source, { x: 3, y: -4, z: 0 }, { x: 0, y: 0, z: -1 }, ANGLE) as SurfaceEntity;
    expect(turned.tilt).toBeUndefined();
    expect(turned.rotation).toBeCloseTo(source.rotation - ANGLE, 12);
    const k = unit({ x: 1, y: 2, z: 0.5 });
    const there = rotateEntityInWorld(source, { x: 0, y: 0, z: 0 }, k, ANGLE) as SurfaceEntity;
    expect(there.tilt).toBeDefined();
    const back = rotateEntityInWorld(there, { x: 0, y: 0, z: 0 }, k, -ANGLE) as SurfaceEntity;
    expect(back.tilt).toBeUndefined();
    expect(back.elevation).toBeCloseTo(source.elevation!, 9);
  });

  it("an upright surface on the ground, turned in plan, serialises as it always did", () => {
    // §16.1's rule: a drawing that never leaves the plan writes no new field.
    const source = sheet(SURFACE_PLACEMENTS[0].extra);
    const turned = rotateEntityInWorld(source, { x: 3, y: -4, z: 0 }, { x: 0, y: 0, z: 1 }, ANGLE);
    expect(Object.keys(turned).sort()).toEqual(Object.keys(source).sort());
  });
});

describe("⛔⛔ MIRROR gives the true mirror image of a surface, in any plane", () => {
  const PLANES: { name: string; a: Point3; b: Point3; axis: Point3 }[] = [
    { name: "a vertical plane (plan)", a: { x: 0, y: 0, z: 0 }, b: { x: 3, y: 7, z: 0 }, axis: { x: 0, y: 0, z: 1 } },
    { name: "a plane containing a roof's normal", a: { x: 1, y: 2, z: 0 }, b: { x: 4, y: 2.5, z: 1 }, axis: ROOF.normal },
    { name: "a plane containing a tilted UCS's normal", a: { x: 2, y: 3, z: 4 }, b: { x: 7, y: 1, z: 5 }, axis: TILTED.normal },
  ];
  for (const pl of PLANES) {
    for (const { name, extra } of SURFACE_PLACEMENTS) {
      it(`in ${pl.name}: ${name}`, () => {
        const source = sheet(extra);
        const got = mirrorEntityInWorld(source, pl.a, pl.b, pl.axis) as SurfaceEntity;
        const span = { x: pl.b.x - pl.a.x, y: pl.b.y - pl.a.y, z: pl.b.z - pl.a.z };
        const c = { x: span.y * pl.axis.z - span.z * pl.axis.y, y: span.z * pl.axis.x - span.x * pl.axis.z, z: span.x * pl.axis.y - span.y * pl.axis.x };
        expect(got.normal).toBeUndefined();
        expect(ref(source, got, reflectIn(pl.a, unit(c)))).toBeNull();
      });
    }
  }

  it("in plan (`mirrorEntity`), a TILTED surface leans the reflected way", () => {
    const source = sheet(SURFACE_PLACEMENTS[2].extra);
    const [a1, a2] = [pt(0, 0), pt(3, 7)];
    const got = mirrorEntity(source, a1, a2) as SurfaceEntity;
    expect(ref(source, got, (q) => ({ ...reflectPoint(q, a1, a2), z: q.z }))).toBeNull();
  });

  it("mirrored twice in a tilted plane it is the source again", () => {
    const source = sheet(SURFACE_PLACEMENTS[2].extra);
    const a = { x: 2, y: 3, z: 4 };
    const b = { x: 7, y: 1, z: 5 };
    const back = mirrorEntityInWorld(mirrorEntityInWorld(source, a, b, TILTED.normal), a, b, TILTED.normal) as SurfaceEntity;
    expect(rot(source, back, (q) => q)).toBeNull();
    expect(back.faces).toEqual(source.faces);
  });
});

describe("⛔ MOVE carries a surface, tilt and all, by any world vector", () => {
  for (const { name, extra } of SURFACE_PLACEMENTS) {
    it(name, () => {
      const source = sheet(extra);
      const d = { x: 5, y: -7, z: 3.25 };
      const got = translateEntityInWorld(source, d) as SurfaceEntity;
      expect(rot(source, got, (q) => ({ x: q.x + d.x, y: q.y + d.y, z: q.z + d.z }))).toBeNull();
      expect(got.tilt).toEqual(source.tilt);
    });
  }
});

describe("⛔ SCALE moves a surface's PLACEMENT and never resizes its faces", () => {
  // ⚠ The rule `scaleEntity` states: a surface's faces are the file's exact
  // geometry — a cylinder of a stated radius — so only where it STANDS scales.
  // The image is therefore a TRANSLATION, by the scaled base point's move, and
  // the tilt is untouched. Measured against that, since it is the behaviour.
  for (const { name, extra } of SURFACE_PLACEMENTS) {
    it(name, () => {
      const source = sheet(extra);
      const o = { x: 2, y: 3, z: 4 };
      const got = scaleEntityInWorld(source, o, 1.5) as SurfaceEntity;
      const base = { x: source.at.x, y: source.at.y, z: source.elevation ?? 0 };
      const d = { x: (base.x - o.x) * 0.5, y: (base.y - o.y) * 0.5, z: (base.z - o.z) * 0.5 };
      expect(rot(source, got, (q) => ({ x: q.x + d.x, y: q.y + d.y, z: q.z + d.z }))).toBeNull();
      expect(got.faces).toEqual(source.faces);
    });
  }
});

describe("⛔⛔ ROTATE3D's and ALIGN's transforms give the true image of a surface", () => {
  const axis = { through: { x: 2, y: 3, z: 4 }, direction: { x: 1, y: -0.5, z: 0.3 }, label: "the axis", picked: { x: 2, y: 3 } };
  for (const { name, extra } of SURFACE_PLACEMENTS) {
    it(`ROTATE3D (\`rotated\`): ${name}`, () => {
      const source = sheet(extra);
      const got = rotated(source, axis, tiltAbout(axis.direction, ANGLE)) as SurfaceEntity;
      expect(rot(source, got, turnAbout(axis.through, unit(axis.direction), ANGLE))).toBeNull();
    });

    it(`ALIGN, three pairs (\`placeEntities\`): ${name}`, () => {
      const source = sheet(extra);
      const pairs = [
        { from: { x: 0, y: 0, z: 0 }, to: { x: 10, y: 5, z: 2 } },
        { from: { x: 10, y: 0, z: 0 }, to: { x: 10, y: 15, z: 2 } },
        { from: { x: 0, y: 10, z: 0 }, to: { x: 10, y: 5, z: 12 } },
      ];
      const m = placementFor(pairs)!;
      const got = placeEntities([source], m)[0] as SurfaceEntity;
      expect(rot(source, got, (q) => place(q, m))).toBeNull();
    });
  }

  it("ALIGN turns a surface out of the plan by its TILT", () => {
    const m = placementFor([
      { from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 } },
      { from: { x: 10, y: 0, z: 0 }, to: { x: 0, y: 0, z: 10 } },
    ])!;
    // A turn out of the plan. ⚠ Nothing is refused since fix/066-small-five (a
    // line goes onto the turned plane), so the claim left to make is that a
    // surface keeps the turn in its own tilt rather than in a `normal`.
    const [got] = placeEntities([sheet()], m) as SurfaceEntity[];
    expect(got.tilt).toBeDefined();
    expect(got.normal).toBeUndefined();
  });
});

describe("COPY gives a surface its own tilt", () => {
  it("the clone carries an EQUAL tilt in a DIFFERENT object", () => {
    const source = sheet(SURFACE_PLACEMENTS[2].extra);
    let n = 0;
    const [copy] = cloneEntities([source], () => `c${++n}`) as SurfaceEntity[];
    expect(copy.tilt).toEqual(source.tilt);
    expect(copy.tilt).not.toBe(source.tilt);
    expect(surfaceWorldRings(copy)).toEqual(surfaceWorldRings(source));
  });

  it("an upright clone gains no tilt field", () => {
    let n = 0;
    const [copy] = cloneEntities([sheet()], () => `c${++n}`);
    expect("tilt" in copy).toBe(false);
  });
});
