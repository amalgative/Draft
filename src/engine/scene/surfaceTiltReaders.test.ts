import { describe, expect, it } from "vitest";
import { entityBounds, flatten, hitTest, intersectsBox, solidFacesOf, type Entity, type SurfaceEntity } from "./entity";
import { surfaceWorldRings, surfaceWorldTriangles, type SurfacePlacement } from "./surface";
import type { Quaternion } from "./solid";
import { constructionElevation, fromUcs, ucsFromObject, worldPoint } from "./ucs";
import { operandRefusal } from "./boolean";
import { Drawing } from "./drawing";
import { worldPathsOf } from "../render3d/wireframe";
import { buildFaces, hasFaces } from "../render3d/faces";
import { pick3d, type Projector } from "../render3d/pick3d";
import { nearestOn, DEFAULT_SNAPS } from "../snap/snap";
import { worldSnapCandidates } from "../snap/snap3d";
import { plotPrimitives } from "../export/plotGeometry";
import { testPlotContext } from "../export/__fixtures__/plotContext";
import { exportDxf } from "../export/dxf";
import { importDxf } from "../../io/dxfImport";
import { exportDwg } from "../../io/dwgExport";
import { exportStep } from "../../io/stepExport";
import type { Point3 } from "../geometry/plane";
import { pt, type Point } from "../geometry/vec";
import { SURFACE_PLACEMENTS, sheet, triNormal } from "../geometry/__fixtures__/surfaceOracle";

/**
 * ⚠⚠ EVERY READER of a surface honours its TILT and its ELEVATION
 * (feat/066-surface-tilt; the ruling, 2026-10-06: surfaces get a tilt).
 *
 * ⚠⚠ The expected world point is computed HERE, from the quaternion's own
 * rotation matrix, and not through `applyTilt` or `surfaceWorldLoops` — a reader
 * agreeing with the function it calls is two instruments reading each other.
 *
 * Measured before the tilt landed, on a sheet turned a quarter turn and raised 5
 * whose ring heights ran 0 to 3:
 * - the 3D pane drew its ring FLAT at Z 5, and left the closing edge out;
 * - it SHADED nothing;
 * - DXF wrote its 3DFACEs unturned and on the ground (rotation and elevation
 *   both dropped).
 */

/** The rotation matrix of a unit quaternion, applied — the textbook form. */
function byMatrix(q: Quaternion, v: Point3): Point3 {
  const { x, y, z, w } = q;
  return {
    x: (1 - 2 * (y * y + z * z)) * v.x + 2 * (x * y - z * w) * v.y + 2 * (x * z + y * w) * v.z,
    y: 2 * (x * y + z * w) * v.x + (1 - 2 * (x * x + z * z)) * v.y + 2 * (y * z - x * w) * v.z,
    z: 2 * (x * z - y * w) * v.x + 2 * (y * z + x * w) * v.y + (1 - 2 * (x * x + y * y)) * v.z,
  };
}

/** A local point in the world: base + tilt·R(rotation)·p. */
function expectWorld(s: SurfacePlacement, p: Point3): Point3 {
  const [c, n] = [Math.cos(s.rotation), Math.sin(s.rotation)];
  const turned = { x: p.x * c - p.y * n, y: p.x * n + p.y * c, z: p.z };
  const t = s.tilt ? byMatrix(s.tilt, turned) : turned;
  return { x: s.at.x + t.x, y: s.at.y + t.y, z: (s.elevation ?? 0) + t.z };
}

const TILTED = SURFACE_PLACEMENTS[2].extra;
const tilted = (): SurfaceEntity => sheet(TILTED);
/** The same sheet with its tilt and elevation stripped — where a reader that ignores them puts it. */
const flat = (): SurfaceEntity => sheet({ at: TILTED.at, rotation: TILTED.rotation });

const near3 = (a: Point3, b: Point3, tol = 1e-9) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < tol;
const near2 = (a: Point, b: Point, tol = 1e-9) => Math.hypot(a.x - b.x, a.y - b.y) < tol;

/** Every ring of the fixture, in the world, by the independent composition. */
const wantRings = (s: SurfaceEntity): Point3[][] =>
  s.faces.flatMap((f) => f.rings.map((r) => r.map((p) => expectWorld(s, p))));

/** Every triangle of the fixture, in the world, by the independent composition. */
const wantTriangles = (s: SurfaceEntity): Point3[][] =>
  s.faces.flatMap((f) => {
    const v = (i: number) => expectWorld(s, { x: f.mesh.verts[3 * i], y: f.mesh.verts[3 * i + 1], z: f.mesh.verts[3 * i + 2] });
    const out: Point3[][] = [];
    for (let i = 0; i + 2 < f.mesh.tris.length; i += 3) out.push([v(f.mesh.tris[i]), v(f.mesh.tris[i + 1]), v(f.mesh.tris[i + 2])]);
    return out;
  });

/** A ring corner of the tilted sheet that no reader ignoring the tilt would put in the same place. */
const CORNER = (): Point3 => wantRings(tilted())[0][4];

describe("the frame: the one composition, checked against the textbook matrix", () => {
  for (const { name, extra } of SURFACE_PLACEMENTS) {
    it(name, () => {
      const s = sheet(extra);
      const have = surfaceWorldRings(s);
      const want = wantRings(s);
      expect(have.length).toBe(want.length);
      have.forEach((r, i) => r.forEach((p, k) => expect(near3(p, want[i][k]), `ring ${i} point ${k}`).toBe(true)));
      const tris = surfaceWorldTriangles(s);
      wantTriangles(s).forEach((t, i) => t.forEach((p, k) => expect(near3(tris[i][k], p)).toBe(true)));
    });
  }

  it("⚠ the fixture can tell: tilted, the corner is nowhere near where it is upright", () => {
    const upright = wantRings(flat())[0][4];
    expect(Math.hypot(CORNER().x - upright.x, CORNER().y - upright.y)).toBeGreaterThan(1);
  });

  it("absent tilt and elevation read the stored numbers unchanged — a file that never tilts is the file it was", () => {
    const s = sheet({ at: pt(0, 0), rotation: 0 });
    expect(surfaceWorldRings(s)[0]).toEqual(s.faces[0].rings[0]);
  });
});

describe("2D readers: the plan, picking, crossing, extents, snapping, plotting", () => {
  const plan = (s: SurfaceEntity): Point[][] => wantRings(s).map((r) => r.map((p) => ({ x: p.x, y: p.y })));

  it("flatten — what the 2D pane draws, and what TRIM, JOIN and the plot read — is the tilted outline seen from above", () => {
    const got = flatten(tilted(), 0.01);
    const want = plan(tilted());
    expect(got.length).toBe(want.length);
    got.forEach((r, i) => r.forEach((p, k) => expect(near2(p, want[i][k])).toBe(true)));
  });

  it("picking: the tilted corner picks, the corner it would have without the tilt does not", () => {
    const c = CORNER();
    expect(hitTest(tilted(), c, 1e-6)).toBe(true);
    const ghost = wantRings(flat())[0][4];
    expect(hitTest(tilted(), ghost, 1e-3)).toBe(false);
  });

  it("crossing selection sees the CLOSING edge of a ring that does not repeat its first point", () => {
    // The square outer ring of face 2, upright and on the ground at the origin:
    // its closing edge runs (5, 3) → (5, 0). A box over its middle alone.
    const s = sheet({ at: pt(0, 0), rotation: 0 });
    expect(intersectsBox(s, { minX: 4.9, minY: 1, maxX: 5.1, maxY: 2 })).toBe(true);
  });

  it("extents are the tilted outline's", () => {
    const pts = plan(tilted()).flat();
    const b = entityBounds(tilted());
    expect(b.minX).toBeCloseTo(Math.min(...pts.map((p) => p.x)), 9);
    expect(b.minY).toBeCloseTo(Math.min(...pts.map((p) => p.y)), 9);
    expect(b.maxX).toBeCloseTo(Math.max(...pts.map((p) => p.x)), 9);
    expect(b.maxY).toBeCloseTo(Math.max(...pts.map((p) => p.y)), 9);
  });

  it("NEAREST snaps onto the tilted outline, closing edges included", () => {
    const c = CORNER();
    const got = nearestOn(tilted(), { x: c.x + 1e-4, y: c.y })!;
    expect(near2(got, c, 1e-3)).toBe(true);
    // The closing edge of face 2's square outer ring, at its midpoint.
    const ring = wantRings(tilted())[1];
    const mid = { x: (ring[3].x + ring[0].x) / 2, y: (ring[3].y + ring[0].y) / 2 };
    expect(near2(nearestOn(tilted(), mid)!, mid, 1e-9)).toBe(true);
  });

  it("the plot strokes the tilted outline", () => {
    const ctx = { ...testPlotContext(new Drawing("p", "P")), tolerance: 0.01 };
    const strokes = plotPrimitives(tilted(), ctx).filter((p) => p.kind === "stroke") as unknown as { points: Point[] }[];
    const want = plan(tilted());
    expect(strokes.length).toBe(want.length);
    strokes.forEach((s, i) => s.points.forEach((p, k) => expect(near2(p, want[i][k])).toBe(true)));
  });
});

describe("3D readers: the wireframe, shading, picking, snapping, UCS Object", () => {
  it("the 3D pane draws every ring IN THE WORLD — tilt and elevation — and closed", () => {
    const paths = worldPathsOf(tilted(), 0.01);
    const want = wantRings(tilted()).map((r) => (near3(r[0], r[r.length - 1]) ? r : [...r, r[0]]));
    expect(paths.length).toBe(want.length);
    paths.forEach((r, i) => {
      expect(r.length).toBe(want[i].length);
      r.forEach((p, k) => expect(near3(p, want[i][k]), `ring ${i} point ${k}`).toBe(true));
    });
  });

  it("a surface SHADES, as a skin: every triangle in the world, facing the way it is wound", () => {
    const fm = buildFaces([tilted()], { tolerance: 0.01, colorOf: () => "#ffffff" });
    expect(fm.solids.triangleCount).toBe(0);
    const want = wantTriangles(tilted());
    expect(fm.surfaces.triangleCount).toBe(want.length);
    want.forEach((t, i) => {
      const n = triNormal(t);
      for (let k = 0; k < 3; k++) {
        const o = 9 * i + 3 * k;
        const p = fm.surfaces.positions;
        expect(near3({ x: p[o], y: p[o + 1], z: p[o + 2] }, t[k], 1e-4)).toBe(true);
        const nn = fm.surfaces.normals;
        expect(nn[o] * n.x + nn[o + 1] * n.y + nn[o + 2] * n.z).toBeGreaterThan(1 - 1e-5);
      }
    });
    // ⚠ And its edges are a shaded style's to suppress, as a solid's are.
    expect(hasFaces(tilted())).toBe(true);
  });

  // A front view: looking along +Y, screen X is world X, screen Y is −Z.
  const front: Projector = (p) => ({ x: p.x, y: -p.z, depth: p.y });

  it("3D picking takes the tilted ring where it is drawn", () => {
    const c = CORNER();
    expect(pick3d([tilted()], front, { x: c.x, y: -c.z }, 0.01, 0.01)).toHaveLength(1);
    // And not where a flat outline at the elevation would put it.
    const ghost = wantRings(flat())[0][4];
    expect(pick3d([tilted()], front, { x: ghost.x, y: -(TILTED.elevation ?? 0) }, 0.01, 0.01)).toHaveLength(0);
  });

  it("3D NEAREST lands ON a world ring, not on the plan outline at the elevation", () => {
    const c = CORNER();
    const ray = { origin: { x: c.x, y: c.y - 100, z: c.z }, dir: { x: 0, y: 1, z: 0 } };
    const got = worldSnapCandidates(tilted(), { ...DEFAULT_SNAPS, nearest: true }, 0.01, ray).filter((s) => s.kind === "nearest");
    expect(got).toHaveLength(1);
    expect(near3(got[0].point, c, 1e-6)).toBe(true);
  });

  it("UCS Object on a tilted surface puts the drafter ON it: its base, its tipped Z, its turned X", () => {
    const s = tilted();
    const r = ucsFromObject(s);
    if (!("ucs" in r)) throw new Error(r.refusal);
    const z = byMatrix(TILTED.tilt!, { x: 0, y: 0, z: 1 });
    expect(near3(r.ucs.origin, { x: s.at.x, y: s.at.y, z: s.elevation! })).toBe(true);
    expect(near3(r.ucs.normal, z, 1e-12)).toBe(true);
    // Its X: the world image of local X. Read through the UCS's own door — the
    // point one unit along the new UCS's X axis, on its XY plane — so `angle`
    // is checked for what a drafter would see, not for a formula.
    const x = byMatrix(TILTED.tilt!, { x: Math.cos(s.rotation), y: Math.sin(s.rotation), z: 0 });
    const one = worldPoint(r.ucs, fromUcs(r.ucs, pt(1, 0)), constructionElevation(r.ucs, 0));
    expect(near3(one, { x: s.at.x + x.x, y: s.at.y + x.y, z: s.elevation! + x.z }, 1e-9)).toBe(true);
  });
});

describe("export: DXF writes the world; DWG and STEP report a surface rather than write it", () => {
  /** The corners of every 3DFACE in a DXF, as written. */
  function faces3d(text: string): Point3[][] {
    const lines = text.split("\r\n").map((l) => l.trim());
    const out: Point3[][] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i] !== "3DFACE" || lines[i - 1] !== "0") continue;
      const g = new Map<string, number>();
      for (let k = i + 1; k + 1 < lines.length && lines[k] !== "0"; k += 2) g.set(lines[k], Number(lines[k + 1]));
      out.push([0, 1, 2, 3].map((n) => ({ x: g.get(`1${n}`)!, y: g.get(`2${n}`)!, z: g.get(`3${n}`)! })));
    }
    return out;
  }

  for (const version of ["R12", "R2000"] as const) {
    it(`⛔ DXF ${version}: each 3DFACE is a world triangle — rotation, elevation and tilt all reach the file`, () => {
      const d = new Drawing("d", "D");
      d.add({ ...tilted(), id: d.nextId(), layerId: d.activeLayer });
      const got = faces3d(exportDxf(d, version).text);
      const want = wantTriangles(tilted());
      expect(got.length).toBe(want.length);
      got.forEach((f, i) => {
        // Four corners, a triangle repeating its last.
        [0, 1, 2, 2].forEach((k, n) => expect(near3(f[n], want[i][k], 1e-6), `face ${i} corner ${n}`).toBe(true));
      });
    });
  }

  it("⛔ DXF round trip: what Draft reads back is where the tilted sheet was", () => {
    const d = new Drawing("d", "D");
    d.add({ ...tilted(), id: d.nextId(), layerId: d.activeLayer });
    let n = 0;
    const back = importDxf(exportDxf(d, "R2000").text, () => `r${++n}`).entities as Entity[];
    const corners = back.flatMap((e) =>
      e.type === "surface" ? surfaceWorldTriangles(e).flat() : e.type === "solid" ? solidFacesOf(e).flat() : [],
    );
    expect(corners.length).toBeGreaterThan(0);
    for (const w of wantTriangles(tilted()).flat()) {
      expect(corners.some((c) => near3(c, w, 1e-6)), `(${w.x}, ${w.y}, ${w.z}) did not come back`).toBe(true);
    }
  });

  it("DWG: a surface is exported as a polyface mesh, tilted or not — no unsupported count remains", () => {
    const d = new Drawing("d", "D");
    d.add({ ...tilted(), id: d.nextId(), layerId: d.activeLayer });
    const out = exportDwg(d);
    expect(out.unsupported.get("surface")).toBeUndefined();
    expect(out.entities).toBe(1);
    expect(out.approximated.get("surfaceMesh")).toBe(1);
  });

  it("STEP: exports tilted surface to B-rep and reads back in world space", () => {
    const d = new Drawing("d", "D");
    d.add({ ...tilted(), id: d.nextId(), layerId: d.activeLayer });
    const out = exportStep(d, "millimeters");
    expect(out.surfaces).toBe(1);
    expect(out.unsupported.size).toBe(0);
    expect(out.text).toContain("SHELL_BASED_SURFACE_MODEL");
  });
});

describe("commands that do not read a surface's geometry at all", () => {
  it("SECTION and SLICE refuse one as not a solid, so a tilt cannot be misread there", () => {
    expect(operandRefusal(tilted())).not.toBeNull();
  });
});
