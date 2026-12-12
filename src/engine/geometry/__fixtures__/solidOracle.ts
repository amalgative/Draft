import { pt } from "../vec";
import { DEFAULT_APPEARANCE, solidFacesOf, type SolidEntity } from "../../scene/entity";
import { profilePoint, tiltAbout, type MeshCache, type Point3, type SolidPrimitive } from "../../scene/solid";
import { filletSolidMesh } from "../../scene/fillet";
import { chamferPlan, chamferSolidMesh } from "../../scene/chamfer";
import { reflectPoint } from "../transform";

/**
 * ⚠⚠ **The world-geometry ORACLE for a transform of a solid** — shared by the
 * MIRROR tests (`mirrorSolids.test.ts`, where it was written) and the ROTATE
 * ones (`rotateSolids.test.ts`, fix/066-tilted-ucs-solids).
 *
 * The oracle is the SOURCE's world geometry, mapped by the transform — never
 * the result's own fields. Three questions of it: the world VERTICES as a set;
 * the SURFACE, both ways, with every sample's nearest face facing the same way;
 * and the signed VOLUME, positive and equal. A body that is the right shape
 * wound inside out has every vertex in the right place and every normal
 * reversed, so the vertex set alone would pass it.
 *
 * ⚠ Every fixture is CHIRAL, or placed so that it is: an L-shaped profile, a
 * lean, a twist, a section off its axis. A symmetric fixture maps into itself
 * whatever the transform does with its handedness.
 */

/** Closed — the last point repeats the first, as every cached loop is. */
export const L_LOOP = [pt(0, 0), pt(12, 0), pt(12, 3), pt(4, 3), pt(4, 9), pt(0, 9), pt(0, 0)];

/** A closed L-prism as a raw mesh — the fixture for the kinds that ARE a mesh. */
export function lMesh(): MeshCache {
  const faces = solidFacesOf(solid({ kind: "extrusion", profileId: "p", loop: L_LOOP, height: 5 } as SolidPrimitive, {}));
  const verts: number[] = [];
  const tris: number[] = [];
  for (const f of faces) {
    const base = verts.length / 3;
    for (const q of f) verts.push(q.x, q.y, q.z);
    for (let k = 1; k + 1 < f.length; k++) tris.push(base, base + k, base + k + 1);
  }
  return { verts, tris };
}

/** The success half of a kernel outcome, or the fixture is wrong and says why. */
export function ok<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`fixture refused: ${JSON.stringify((r as { refusal?: unknown }).refusal)}`);
  return r as Extract<T, { ok: true }>;
}

const extrusionL = { kind: "extrusion", profileId: "p", loop: L_LOOP, height: 5 } as SolidPrimitive;
/**
 * ⚠ OPEN, for the kernel: it refuses the closed loop as degenerate — the
 * repeated point is a zero-length side. Measured 2026-10-03; every fillet test
 * in this repository hands it an open loop, which is how that went unseen.
 */
export const extrusionLOpen = { ...extrusionL, loop: L_LOOP.slice(0, -1) } as SolidPrimitive;
let filletL: SolidPrimitive | undefined;
/** Built once: the kernel run is the slow part, and the primitive is never written to. */
export const filletOfL = (): SolidPrimitive => {
  if (filletL) return filletL;
  const m = ok(filletSolidMesh(extrusionLOpen, 0.5)).mesh;
  return (filletL = { kind: "fillet", sourceId: "src", radius: 0.5, mesh: m, plan: chamferPlan(m) } as SolidPrimitive);
};
const chamferOf = (p: SolidPrimitive, base: string, edges: string[]): SolidPrimitive => {
  const m = ok(chamferSolidMesh(p, base, edges, 1, 2)).value.mesh;
  return { kind: "chamfer", sourceId: "src", base, edges, dBase: 1, dOther: 2, mesh: m, plan: chamferPlan(m) } as SolidPrimitive;
};
const box = { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive;

/** One chiral instance of every kind in `SolidPrimitive`. */
export const KINDS: { name: string; p: () => SolidPrimitive }[] = [
  { name: "box", p: () => box },
  { name: "cylinder", p: () => ({ kind: "cylinder", radius: 6, height: 10 }) as SolidPrimitive },
  { name: "cone", p: () => ({ kind: "cone", radius: 10, topRadius: 2, height: 20 }) as SolidPrimitive },
  { name: "pyramid (5 sides)", p: () => ({ kind: "pyramid", sides: 5, radius: 10, topRadius: 4, height: 12 }) as SolidPrimitive },
  { name: "pyramid (4 sides, apex)", p: () => ({ kind: "pyramid", sides: 4, radius: 10, topRadius: 0, height: 12 }) as SolidPrimitive },
  { name: "wedge", p: () => ({ kind: "wedge", length: 40, width: 30, height: 20 }) as SolidPrimitive },
  { name: "extrusion (L)", p: () => extrusionL },
  {
    name: "extrusion (L, slid and tapered)",
    p: () => ({ ...extrusionL, slide: pt(2, 3), taper: 0.05 }) as SolidPrimitive,
  },
  { name: "sphere", p: () => ({ kind: "sphere", radius: 7 }) as SolidPrimitive },
  { name: "torus", p: () => ({ kind: "torus", radius: 10, tubeRadius: 2 }) as SolidPrimitive },
  {
    name: "revolution (off its axis, uneven)",
    p: () =>
      ({
        kind: "revolution",
        profileId: "p",
        section: [
          [2, 1],
          [12, 1],
          [12, 6],
          [5, 3],
        ].map(([t, r]) => profilePoint({ alongAxis: t, outFromAxis: r })),
      }) as SolidPrimitive,
  },
  {
    name: "sweep (L section, bent path, twisted)",
    p: () =>
      ({
        kind: "sweep",
        profileId: "p",
        pathId: "q",
        section: [pt(-2, 0), pt(2, 0), pt(2, 1), pt(-1, 1), pt(-1, 4), pt(-2, 4)],
        path: [pt(0, 0), pt(20, 0), pt(30, 12)],
        pathClosed: false,
        aligned: true,
        twist: 0.4,
      }) as SolidPrimitive,
  },
  {
    name: "loft (L to offset square)",
    p: () =>
      ({
        kind: "loft",
        sections: [
          { id: "a", loop: L_LOOP, z: 0 },
          { id: "b", loop: [pt(3, 2), pt(9, 2), pt(9, 7), pt(3, 7), pt(3, 2)], z: 8 },
        ],
      }) as SolidPrimitive,
  },
  {
    name: "boolean (L mesh)",
    p: () => {
      const m = lMesh();
      return { kind: "boolean", op: "union", operandIds: ["a"], targets: 1, mesh: m, plan: chamferPlan(m) } as SolidPrimitive;
    },
  },
  { name: "fillet (of the L extrusion)", p: filletOfL },
  // ⚠ NOT `+x+z`: that edge lies across the plane a mirror flips in, so its
  // bevel is its own reflection and an unflipped mesh passes. `+y+z` does not.
  { name: "chamfer (one box edge, off the flip plane)", p: () => chamferOf(box, "+z", ["+y+z"]) },
  // The kernel bevels CONVEX bodies only, so a skewed quad rather than the L.
  {
    name: "chamfer (two edges of a skewed extrusion)",
    p: () =>
      chamferOf(
        { kind: "extrusion", profileId: "p", loop: [pt(0, 0), pt(10, 0), pt(12, 6), pt(0, 8)], height: 5 } as SolidPrimitive,
        "+z",
        ["+z|s1", "+z|s2"],
      ),
  },
  {
    name: "imported (L mesh)",
    p: () => {
      const m = lMesh();
      return { kind: "imported", mesh: m, plan: chamferPlan(m), file: "f.step", name: "L", closed: true } as SolidPrimitive;
    },
  },
];

export const TILT = tiltAbout({ x: 1, y: 0.3, z: 0.2 }, 0.6);

export function solid(p: SolidPrimitive, extra: Partial<SolidEntity>): SolidEntity {
  return { id: "s", type: "solid", layerId: "0", ...DEFAULT_APPEARANCE, at: pt(0, 0), rotation: 0, primitive: p, ...extra } as SolidEntity;
}

export const PLACEMENTS: { name: string; extra: Partial<SolidEntity> }[] = [
  { name: "upright", extra: { at: pt(100, 50), rotation: 0 } },
  { name: "turned 37°, raised", extra: { at: pt(100, 50), rotation: (37 * Math.PI) / 180, elevation: 7 } },
  { name: "turned 37°, tilted", extra: { at: pt(-30, 20), rotation: (37 * Math.PI) / 180, tilt: TILT } },
];

// ---------------------------------------------------------------- the oracle

export const sub3 = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** Newell's normal, unit — robust to a slightly non-planar quad. */
function normalOfFace(f: readonly Point3[]): Point3 | null {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < f.length; i++) {
    const a = f[i];
    const b = f[(i + 1) % f.length];
    x += (a.y - b.y) * (a.z + b.z);
    y += (a.z - b.z) * (a.x + b.x);
    z += (a.x - b.x) * (a.y + b.y);
  }
  const l = Math.hypot(x, y, z);
  return l > 1e-9 ? { x: x / l, y: y / l, z: z / l } : null;
}

/** The signed volume a face set encloses. Positive iff it is wound outward. */
export function signedVolume(faces: readonly Point3[][]): number {
  let six = 0;
  for (const f of faces) {
    for (let k = 1; k + 1 < f.length; k++) {
      const [a, b, c] = [f[0], f[k], f[k + 1]];
      six += a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x);
    }
  }
  return six / 6;
}

/** Points, bucketed for a near lookup. */
function nearIndex<T>(items: readonly T[], at: (t: T) => Point3, cell: number) {
  const key = (q: Point3) => [Math.floor(q.x / cell), Math.floor(q.y / cell), Math.floor(q.z / cell)];
  const grid = new Map<string, T[]>();
  for (const t of items) {
    const k = key(at(t)).join(",");
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(t);
  }
  return (q: Point3): T[] => {
    const [x, y, z] = key(q);
    const out: T[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) out.push(...(grid.get(`${x + i},${y + j},${z + k}`) ?? []));
    return out;
  };
}

const TOL = 1e-6;

/** Is every point of `a` within `TOL` of one of `b`, and every point of `b` of one of `a`? */
export function sameVertexSet(a: readonly Point3[], b: readonly Point3[]): string | null {
  const one = (from: readonly Point3[], to: readonly Point3[], label: string) => {
    const near = nearIndex(to, (q) => q, 1e-3);
    for (const q of from) {
      if (!near(q).some((r) => Math.hypot(r.x - q.x, r.y - q.y, r.z - q.z) < TOL * 100)) {
        return `${label} (${q.x.toFixed(4)}, ${q.y.toFixed(4)}, ${q.z.toFixed(4)}) has no partner`;
      }
    }
    return null;
  };
  return one(a, b, "mirrored vertex") ?? one(b, a, "reflected source vertex");
}

type Tri = { a: Point3; b: Point3; c: Point3; n: Point3 };

const dot3 = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
const add3 = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul3 = (a: Point3, k: number): Point3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });

/** Every face, fanned into triangles that carry their face's outward normal. */
function trianglesOf(faces: readonly Point3[][]): Tri[] {
  return faces.flatMap((f) => {
    const n = normalOfFace(f);
    if (!n) return [];
    const out: Tri[] = [];
    for (let k = 1; k + 1 < f.length; k++) out.push({ a: f[0], b: f[k], c: f[k + 1], n });
    return out;
  });
}

/** The closest point of triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
function closestOnTriangle(p: Point3, t: Tri): Point3 {
  const { a, b, c } = t;
  const ab = sub3(b, a);
  const ac = sub3(c, a);
  const ap = sub3(p, a);
  const d1 = dot3(ab, ap);
  const d2 = dot3(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub3(p, b);
  const d3 = dot3(ab, bp);
  const d4 = dot3(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add3(a, mul3(ab, d1 / (d1 - d3)));
  const cp = sub3(p, c);
  const d5 = dot3(ab, cp);
  const d6 = dot3(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add3(a, mul3(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    return add3(b, mul3(sub3(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  }
  const denom = 1 / (va + vb + vc);
  return add3(a, add3(mul3(ab, vb * denom), mul3(ac, vc * denom)));
}

/**
 * ⚠⚠ **Is the SURFACE of `a` the surface of `b`, facing the same way?** Every
 * sample of `a` — each triangle's corners, edge midpoints and centroid — must
 * lie within `tol` of a triangle of `b` whose outward normal agrees, and the
 * other way round.
 *
 * Triangulation-independent on purpose. A reflected L's cap is ear-clipped from
 * a loop the other way round, so its triangles are not the reflections of the
 * source's — the same face, cut differently — and a face-by-face match fails a
 * mirror that is exactly right. And a CURVED kind is faceted from a world-fixed
 * phase, so its facets cannot coincide with the reflection's: there `tol` is
 * the chord error, which is still far below anything a wrong handedness moves.
 *
 * The normal check is what sees a body wound INSIDE OUT, which has every point
 * in the right place: a sample lands on the right surface and the nearest
 * triangle there faces the other way.
 */
export function sameOrientedSurface(a: readonly Point3[][], b: readonly Point3[][], tol: number, cosMin: number): string | null {
  /**
   * Triangles bucketed by every cell their box (grown by `tol`) touches, so a
   * sample asks only its own cell. Every triangle within `tol` of a point is
   * in that point's cell, which is what keeps this an exact search and not a
   * sampled one.
   */
  const bucket = (tris: Tri[]) => {
    // Sized to the body, so a large flat face is not filed under thousands of
    // cells; keyed by number, since a hash collision only adds a candidate.
    const all = tris.flatMap((t) => [t.a, t.b, t.c]);
    const span = (k: "x" | "y" | "z") => Math.max(...all.map((q) => q[k])) - Math.min(...all.map((q) => q[k]));
    const cell = Math.max(Math.hypot(span("x"), span("y"), span("z")) / 24, 4 * tol, 1e-3);
    const key = (i: number, j: number, k: number) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
    const grid = new Map<number, Tri[]>();
    for (const t of tris) {
      const lo = (k: "x" | "y" | "z") => Math.floor((Math.min(t.a[k], t.b[k], t.c[k]) - tol) / cell);
      const hi = (k: "x" | "y" | "z") => Math.floor((Math.max(t.a[k], t.b[k], t.c[k]) + tol) / cell);
      for (let i = lo("x"); i <= hi("x"); i++)
        for (let j = lo("y"); j <= hi("y"); j++)
          for (let k = lo("z"); k <= hi("z"); k++) {
            const h = key(i, j, k);
            (grid.get(h) ?? grid.set(h, []).get(h)!).push(t);
          }
    }
    return (q: Point3): Tri[] => grid.get(key(Math.floor(q.x / cell), Math.floor(q.y / cell), Math.floor(q.z / cell))) ?? [];
  };
  const one = (from: Tri[], toAll: Tri[], label: string) => {
    const near = bucket(toAll);
    for (const t of from) {
      const samples = [
        t.a, t.b, t.c,
        mul3(add3(t.a, t.b), 0.5), mul3(add3(t.b, t.c), 0.5), mul3(add3(t.c, t.a), 0.5),
        mul3(add3(add3(t.a, t.b), t.c), 1 / 3),
      ];
      for (const s of samples) {
        let best = Infinity;
        let facing = false;
        for (const u of near(s)) {
          const q = closestOnTriangle(s, u);
          const d = Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z);
          if (d < tol && dot3(u.n, t.n) > cosMin) facing = true;
          best = Math.min(best, d);
        }
        if (best >= tol) return `${label} point (${s.x.toFixed(3)}, ${s.y.toFixed(3)}, ${s.z.toFixed(3)}) is more than ${tol} off the other surface`;
        if (!facing) return `${label} point (${s.x.toFixed(3)}, ${s.y.toFixed(3)}, ${s.z.toFixed(3)}) is on a surface that faces the other way`;
      }
    }
    return null;
  };
  const [ta, tb] = [trianglesOf(a), trianglesOf(b)];
  return one(ta, tb, "mirrored") ?? one(tb, ta, "reflected source");
}

/** The world reflection in the vertical plane through a1→a2. */
export const reflect3 = (a1: { x: number; y: number }, a2: { x: number; y: number }) => (q: Point3): Point3 => {
  const r = reflectPoint({ x: q.x, y: q.y }, a1, a2);
  return { x: r.x, y: r.y, z: q.z };
};

/**
 * What is wrong with `got` as the image of `source` under the world map `m` —
 * null when it is exactly that image.
 *
 * `reflection` says `m` reverses orientation, so each mapped face is wound
 * backwards and is re-reversed before it is compared; a rotation keeps the
 * winding and must NOT be reversed.
 *
 * `curved` kinds are faceted from a phase fixed in the WORLD (a cylinder's
 * facets start at world +X whatever its rotation), so their facets cannot
 * coincide with a mapped source's and their vertices are not compared as a set:
 * the surface is, to the chord error.
 */
export function mappedDefect(
  source: SolidEntity,
  got: SolidEntity,
  m: (q: Point3) => Point3,
  opts: { reflection: boolean; curved: boolean },
): string | null {
  const { reflection, curved } = opts;
  const tess = curved ? 0.01 : 0.05;
  const expected = solidFacesOf(source, tess).map((f) => (reflection ? f.map(m).reverse() : f.map(m)));
  const gotFaces = solidFacesOf(got, tess);
  const [v0, v1] = [signedVolume(expected), signedVolume(gotFaces)];
  return (
    (curved ? null : sameVertexSet(gotFaces.flat(), expected.flat())) ??
    sameOrientedSurface(gotFaces, expected, curved ? 0.05 : 1e-6, curved ? 0.9 : 1 - 1e-9) ??
    (v1 > 0 ? null : `signed volume ${v1} — inside out`) ??
    (Math.abs(v1 - v0) <= (curved ? 1e-2 : 1e-9) * Math.abs(v0) ? null : `volume ${v1} where the image encloses ${v0}`)
  );
}

/** The true mirror image — `mappedDefect` with a reflection. */
export const mirrorDefect = (source: SolidEntity, mirrored: SolidEntity, m: (q: Point3) => Point3, curved = false): string | null =>
  mappedDefect(source, mirrored, m, { reflection: true, curved });

/** Kinds faceted from a WORLD-fixed phase — compared as surfaces, not vertex sets. */
export const CURVED = new Set<SolidPrimitive["kind"]>(["cylinder", "cone", "sphere", "torus", "revolution"]);
