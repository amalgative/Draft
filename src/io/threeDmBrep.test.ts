import { beforeAll, describe, expect, it } from "vitest";
import { importThreeDm, type ThreeDmImportResult, type ThreeDmLike } from "./threeDmImport";
import { signedVolume } from "./threeDmBrep";
import { mergeThreeDm } from "../commands/file/mergeThreeDm";
import { loadKernel } from "../engine/scene/boolean";
import { solidMassProperties } from "../engine/scene/massProperties";
import { refusesVolume } from "../engine/scene/surface";
import { Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import type { EntityId, SolidEntity, SurfaceEntity } from "../engine/scene/entity";
import type { ImportedParams } from "../engine/scene/solid";
import type { CommandDef } from "../commands/types";

/**
 * ⛔⛔ BREPS FROM A `.3dm` — THE ALWAYS-RUNNING HALF (`threeDmBrep.ts`).
 *
 * Every Brep in every `.3dm` was refused until 2026-09-23. These models are
 * built IN MEMORY by the 3DM library, written to bytes and read back through
 * the drafter's own import, so they run on every machine; the McNeel models the
 * 3DM authoring application itself wrote are `threeDmBrepCorpus.test.ts`, which
 * skips without them.
 *
 * ## ⚠⚠ The oracles are NOT the reader's own output
 *
 * A box's volume is its dimensions multiplied; a cylinder's is πr²h; a mesh
 * lifted a known distance off its surface is that distance away. Each of those
 * is written here from the SHAPE the test asked for, never from what the
 * importer returned — a round trip compared to itself cannot see a field the
 * reader dropped.
 */

/** The binding as these tests build models with it — wider than the reader's view. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

let threeDm: ThreeDmLike;
let raw: Raw;

beforeAll(async () => {
  const { loadThreeDm } = await import("./threeDmLoader");
  threeDm = await loadThreeDm();
  raw = threeDm as Raw;
  // ⚠ The plan outline is projected by the manifold kernel — the import row
  // loads it first, and so must a test that means to see an outline.
  await loadKernel();
}, 120_000);

/** One model of the given objects, as the bytes a drafter's file would be. */
function modelOf(add: (objects: Raw, file: Raw) => void): Uint8Array {
  const file = new raw.File3dm();
  add(file.objects(), file);
  return new Uint8Array(file.toByteArray());
}

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `b${++n}` as EntityId;
};

const read = (bytes: Uint8Array): ThreeDmImportResult => importThreeDm(bytes, ids(), threeDm, "model.3dm", "unitless");

const solidsOf = (r: ThreeDmImportResult): SolidEntity[] =>
  r.entities.filter((e): e is SolidEntity => e.type === "solid");

const primitive = (s: SolidEntity): ImportedParams => s.primitive as ImportedParams;

function boundsOf(verts: readonly number[]): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, verts[i]!);
    max[i % 3] = Math.max(max[i % 3]!, verts[i]!);
  }
  return { min, max };
}

/** Edges used other than exactly twice, positions welded exactly — 0 is watertight. */
function openEdges(m: { verts: readonly number[]; tris: readonly number[] }): number {
  const key = new Map<string, number>();
  const id = (i: number): number => {
    const k = `${m.verts[i * 3]},${m.verts[i * 3 + 1]},${m.verts[i * 3 + 2]}`;
    if (!key.has(k)) key.set(k, key.size);
    return key.get(k)!;
  };
  const use = new Map<string, number>();
  for (let i = 0; i + 2 < m.tris.length; i += 3) {
    const t = [id(m.tris[i]!), id(m.tris[i + 1]!), id(m.tris[i + 2]!)];
    for (const [a, b] of [[t[0]!, t[1]!], [t[1]!, t[2]!], [t[2]!, t[0]!]] as const) {
      if (a === b) continue;
      const k = a < b ? `${a}:${b}` : `${b}:${a}`;
      use.set(k, (use.get(k) ?? 0) + 1);
    }
  }
  let bad = 0;
  for (const n of use.values()) if (n !== 2) bad++;
  return bad;
}

function context(drawing: Drawing) {
  const said: { text: string; severity?: string }[] = [];
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `m${++n}` as EntityId,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  return { ctx, said };
}

describe("⛔⛔ a closed Brep becomes a SOLID", () => {
  it("a box: one solid, six exact faces, and the box's volume EXACTLY", () => {
    const r = read(
      modelOf((o) => o.addBrep(raw.Brep.createFromBoundingBox(new raw.BoundingBox([0, 0, 0], [10, 20, 30])), null)),
    );
    expect([...r.unsupported], "a Brep is no longer refused").toEqual([]);
    const [solid, ...rest] = solidsOf(r);
    expect(rest).toEqual([]);
    const p = primitive(solid!);
    expect(p.kind).toBe("imported");
    expect(p.closed).toBe(true);
    expect(p.file).toBe("model.3dm");
    // ⚠ Every face keeps the file's own surface, in the form a STEP face uses.
    expect(p.faces?.length).toBe(6);
    for (const f of p.faces!) {
      expect((f.surface as { kind: string }).kind).toBe("nurbs");
      expect(f.rings.length, "a box face has one trimming ring").toBe(1);
    }
    // Planar faces: the mesh IS the surface, so the volume is exact.
    expect(solidMassProperties(solid!).volume).toBeCloseTo(6000, 9);
    expect(signedVolume(p.mesh), "faces point OUTWARD").toBeGreaterThan(0);
    expect(boundsOf(p.mesh.verts)).toEqual({ min: [0, 0, 0], max: [10, 20, 30] });
    expect(openEdges(p.mesh), "watertight under an exact weld").toBe(0);
    expect(p.plan.length, "the manifold kernel projected an outline").toBeGreaterThan(0);
    expect(r.breps.planFromEdges).toBe(0);
    expect(r.breps).toMatchObject({ placed: 1, faces: 6, fromFileMesh: 0, turnedOutward: 0 });
  });

  /**
   * ⚠⚠ **A RATIONAL surface, which is A3's case.** The cylinder's side is a
   * rational NURBS — weights of 1/√2 — so an undivided weight would put it at
   * the wrong radius; `surfaceOf` checks every face against the binding's own
   * evaluation and would REFUSE it, and this test would see a refusal.
   */
  it("a capped cylinder: its volume from BELOW, within the tolerance's own bound", () => {
    const r5 = 5;
    const h = 12;
    const r = read(
      modelOf((o) =>
        o.addBrep(raw.Brep.createFromCylinder(new raw.Cylinder(new raw.Circle(r5), h), true, true), null),
      ),
    );
    expect([...r.breps.refused]).toEqual([]);
    const [solid] = solidsOf(r);
    const p = primitive(solid!);
    expect(p.faces?.length).toBe(3);
    /**
     * ⚠ The kernel's `nurbs` variant carries `periods` since `e364a1f` (pin
     * `6f75b29`); a face built here must too. The wall is closed round the axis
     * in exactly ONE direction, and both caps are open.
     */
    const periods = p.faces!.map((f) => (f.surface as { periods?: { u: number | null; v: number | null } }).periods);
    expect(periods.every((q) => q !== undefined), "every face states its periods").toBe(true);
    const closedDirs = periods.map((q) => (q!.u === null ? 0 : 1) + (q!.v === null ? 0 : 1)).sort();
    expect(closedDirs).toEqual([0, 0, 1]);
    const exact = Math.PI * r5 * r5 * h;
    const got = solidMassProperties(solid!).volume;
    /**
     * An inscribed mesh of a convex body can only UNDER-measure it, and by no
     * more than its curved area times how far a triangle may sit from it.
     */
    const tess = 0.05; // a new archive is millimetres or unitless, and `brepToleranceOf` reads both as 0.05
    const area = 2 * Math.PI * r5 * h + 2 * Math.PI * r5 * r5;
    expect(got).toBeLessThan(exact);
    expect(exact - got).toBeLessThanOrEqual(area * tess);
    expect(openEdges(p.mesh), "the seam and both rims close").toBe(0);
    const b = boundsOf(p.mesh.verts);
    // The rims are sampled ON the circle, so the extents are the circle's own.
    for (const k of [0, 1]) {
      expect(b.min[k]).toBeCloseTo(-r5, 9);
      expect(b.max[k]).toBeCloseTo(r5, 9);
    }
    expect(b.min[2]).toBe(0);
    expect(b.max[2]).toBeCloseTo(h, 12);
  });

  /**
   * ⚠⚠ **A HOLE — the one boundary the kernel cannot be handed verbatim.**
   * `trimmedMesh` shares OUTER loops only, so an inner loop's vertices come
   * back a few ulps off the edge they belong to and `snapToEdges` puts them on
   * it. Without that the body is not watertight and has no outline.
   *
   * ⚠ An EXTRUSION, which is also the object type the 3DM authoring
   * application's box and cylinder commands make by default — so this is the
   * ordinary case, not a corner.
   */
  it("an extrusion with a hole: one solid, watertight, the hole's volume taken out", () => {
    const outline = new raw.Polyline(5);
    for (const q of [[0, 0, 0], [20, 0, 0], [20, 10, 0], [0, 10, 0], [0, 0, 0]]) outline.add(q[0], q[1], q[2]);
    const ex = raw.Extrusion.create(outline.toNurbsCurve(), 6, true);
    expect(ex.addInnerProfile(new raw.Circle([6, 5, 0], 2).toNurbsCurve())).toBe(true);
    const r = read(modelOf((o) => o.addExtrusion(ex, null)));
    expect([...r.unsupported]).toEqual([]);
    const [solid] = solidsOf(r);
    const p = primitive(solid!);
    expect(p.faces?.length, "four walls, two caps, and the bore").toBe(7);
    expect(openEdges(p.mesh), "the bore's rims close against the caps").toBe(0);
    expect(p.plan.length).toBeGreaterThan(0);
    const exact = (20 * 10 - Math.PI * 4) * 6;
    // ⚠ Not one-sided: the bore is CONCAVE, and an inscribed bore is too small.
    const curved = 2 * Math.PI * 2 * 6;
    expect(Math.abs(solidMassProperties(solid!).volume - exact)).toBeLessThanOrEqual(curved * 0.05);
    expect(signedVolume(p.mesh)).toBeGreaterThan(0);
  });
});

describe("⛔ an open Brep becomes a SURFACE", () => {
  it("a single surface object: a surface entity, which refuses a volume", () => {
    const s = raw.NurbsSurface.create(3, false, 2, 2, 2, 2);
    const pts = s.points();
    pts.set(0, 0, [0, 0, 0, 1]);
    pts.set(1, 0, [10, 0, 2, 1]);
    pts.set(0, 1, [0, 5, 0, 1]);
    pts.set(1, 1, [10, 5, -2, 1]);
    s.knotsU().set(0, 0);
    s.knotsU().set(1, 1);
    s.knotsV().set(0, 0);
    s.knotsV().set(1, 1);
    // ⚠ Carrying its OWN material: a sheet takes the same path a solid does,
    // and a mutation that dropped only the surface's survived every other test.
    const r = read(
      modelOf((o, file) => {
        const m = new raw.Material();
        m.name = "Glass";
        file.materials().add(m);
        const a = new raw.ObjectAttributes();
        a.materialIndex = 0;
        a.materialSource = raw.ObjectMaterialSource.MaterialFromObject;
        o.addSurface(s, a);
      }),
    );
    expect([...r.unsupported]).toEqual([]);
    const surfaces = r.entities.filter((e): e is SurfaceEntity => e.type === "surface");
    expect(surfaces.length).toBe(1);
    expect(refusesVolume(surfaces[0]!), "a sheet has no inside").toBe(true);
    expect(surfaces[0]!.faces.length).toBe(1);
    expect(surfaces[0]!.file).toBe("model.3dm");
    expect(surfaces[0]!.material, "the surface keeps its object's material").toBe(r.materials[0]!.id);
    // The twisted patch's corners, and nothing past them.
    const b = boundsOf(surfaces[0]!.faces[0]!.mesh.verts);
    expect(b).toEqual({ min: [0, 0, -2], max: [10, 5, 2] });
  });
});

describe("⛔⛔ a Brep that cannot be placed is REFUSED BY NAME AND REASON", () => {
  it("a sphere — trimmed at its poles, with no mesh in the file — says so", () => {
    const bytes = modelOf((o) => o.addBrep(raw.Brep.createFromSphere(new raw.Sphere([0, 0, 0], 4)), null));
    const r = read(bytes);
    expect(r.entities).toEqual([]);
    expect(Object.fromEntries([...r.breps.refused].map(([k, v]) => [k, Object.fromEntries(v)]))).toEqual({
      pole: { Brep: 1 },
    });
    const { ctx, said } = context(new Drawing("d", "D"));
    expect(mergeThreeDm(ctx, r)).toBe(false);
    expect(said.map((s) => s.text)).toContain(
      "Not imported: Brep (1) — a face is trimmed at a pole of its surface, and the 3DM file does not store a mesh for the whole body.",
    );
  });
});

describe("⛔ a refusal beside a placed body is still SAID", () => {
  /**
   * ⚠ The empty-model branch and the placed-model branch of the merge each
   * report refusals, and only one of them is reached by a model of nothing but
   * a sphere. A real model mixes the two.
   */
  it("a box and a sphere: the box is placed, and the sphere is named with its reason", () => {
    const r = read(
      modelOf((o) => {
        o.addBrep(raw.Brep.createFromBoundingBox(new raw.BoundingBox([0, 0, 0], [1, 1, 1])), null);
        o.addBrep(raw.Brep.createFromSphere(new raw.Sphere([5, 0, 0], 1)), null);
      }),
    );
    const { ctx, said } = context(new Drawing("d", "D"));
    expect(mergeThreeDm(ctx, r)).toBe(true);
    const text = said.map((s) => s.text);
    expect(text).toContain(
      "1 body arrived as a solid or a surface. Its faces keep their exact surfaces from the 3DM file and are drawn as triangles — the picture is an approximation and the geometry is not.",
    );
    expect(text).toContain(
      "Not imported: Brep (1) — a face is trimmed at a pole of its surface, and the 3DM file does not store a mesh for the whole body.",
    );
  });
});

describe("⚠⚠ the mesh tolerance is 0.05 mm IN THE FILE'S UNITS", () => {
  /**
   * The geometry is READ at the file's own numbers and converted afterwards
   * (A7), so the tolerance has to be stated in them: 0.05 file units would be
   * 1.27 mm on an inch model. `read` imports into a UNITLESS drawing, so the
   * deviations below are the read's own, unconverted. The
   * unit is read by NAME from the binding's enum — this is what says the name
   * and the arithmetic are both right.
   */
  it("the same cylinder, drawn in inches, is meshed 25.4 times finer", () => {
    // ⚠ r 0.5, not 5: a triangle count grows as √(r / tolerance), and at r 5
    // the inch mesh took 71–97 s on a loaded machine (a gate timed out at 60).
    // The last assertion below is what keeps a smaller cylinder honest.
    const cylinder = (unit: string): Uint8Array =>
      modelOf((o, file) => {
        file.settings().modelUnitSystem = raw.UnitSystem[unit];
        o.addBrep(raw.Brep.createFromCylinder(new raw.Cylinder(new raw.Circle(0.5), 1.2), true, true), null);
      });
    const worst = (bytes: Uint8Array): number =>
      Math.max(...primitive(solidsOf(read(bytes))[0]!).faces!.map((f) => f.worstDeviation));
    const mm = worst(cylinder("Millimeters"));
    const inch = worst(cylinder("Inches"));
    expect(mm).toBeLessThanOrEqual(0.05);
    expect(inch).toBeLessThanOrEqual(0.05 / 25.4);
    // ⚠ And the millimetre one is NOT that fine — or this proves nothing.
    expect(mm).toBeGreaterThan(0.05 / 25.4);
  });
});

describe("⛔ a mesh the FILE stores is drawn as stored, and its distance MEASURED", () => {
  /**
   * ⚠⚠ **`BrepFace.setMesh` takes `(mesh, type)` — the declaration says
   * `(type, mesh)`**, and the declared order throws `Cannot pass "[object
   * Object]" as a Mesh const*`. Measured on the 3DM library 8.32.2.
   *
   * The stored mesh is the cube grown by 0.2% about its centre, so every
   * corner sits 0.01 off each of its three faces: √3 × 0.01 from the nearest
   * point of the face it lies over, and every triangle's centroid 0.01 off its
   * plane. That number is the ORACLE, fixed before the reader ran.
   */
  function storedCube(): Uint8Array {
    const brep = raw.Brep.createFromBoundingBox(new raw.BoundingBox([0, 0, 0], [10, 10, 10]));
    const faces = brep.faces();
    const grow = (p: number[]): number[] => p.map((x) => 5 + (x - 5) * 1.002);
    for (let i = 0; i < faces.count; i++) {
      const face = faces.get(i);
      const s = face.underlyingSurface().toNurbsSurface();
      const du = s.domain(0);
      const dv = s.domain(1);
      const c = [
        s.pointAt(du[0], dv[0]),
        s.pointAt(du[1], dv[0]),
        s.pointAt(du[1], dv[1]),
        s.pointAt(du[0], dv[1]),
      ].map(grow);
      // Outward: the winding whose normal points away from the cube's centre.
      const n = [
        (c[1]![1]! - c[0]![1]!) * (c[2]![2]! - c[0]![2]!) - (c[1]![2]! - c[0]![2]!) * (c[2]![1]! - c[0]![1]!),
        (c[1]![2]! - c[0]![2]!) * (c[2]![0]! - c[0]![0]!) - (c[1]![0]! - c[0]![0]!) * (c[2]![2]! - c[0]![2]!),
        (c[1]![0]! - c[0]![0]!) * (c[2]![1]! - c[0]![1]!) - (c[1]![1]! - c[0]![1]!) * (c[2]![0]! - c[0]![0]!),
      ];
      const out = n[0]! * (c[0]![0]! - 5) + n[1]! * (c[0]![1]! - 5) + n[2]! * (c[0]![2]! - 5) > 0;
      const m = new raw.Mesh();
      for (const q of out ? c : [...c].reverse()) m.vertices().add(q[0], q[1], q[2]);
      m.faces().addTriFace(0, 1, 2);
      m.faces().addTriFace(0, 2, 3);
      expect(face.setMesh(m, raw.MeshType.Render)).toBe(true);
    }
    return modelOf((o) => o.addBrep(brep, null));
  }

  it("the file's triangles, not Draft's, and the measured distance is the one built in", () => {
    const r = read(storedCube());
    const [solid] = solidsOf(r);
    const p = primitive(solid!);
    expect(r.breps.fromFileMesh).toBe(1);
    expect(p.mesh.tris.length / 3, "two triangles a face, as stored").toBe(12);
    /**
     * ⚠ The mesh stored is 10.02 on a side: drawn as stored, not re-meshed.
     *
     * ⚠⚠ **In SINGLE precision** — a stored mesh's vertices are float32 in the
     * archive, as the logo's are (`2.9428300857543945`). Asserted to 1e-9 in
     * double, 10.02³ missed by 6.9e-5: the float32 rounding of ±0.01, cubed
     * over the side. So the oracle is rounded exactly as the archive rounds.
     */
    const lo = Math.fround(5 + (0 - 5) * 1.002);
    const hi = Math.fround(5 + (10 - 5) * 1.002);
    expect(solidMassProperties(solid!).volume).toBeCloseTo((hi - lo) ** 3, 9);
    // The farthest corner: whichever of the two rounded offsets is larger.
    expect(r.breps.fileMeshDeviation).toBeCloseTo(Math.sqrt(3) * Math.max(-lo, hi - 10), 12);
    // …and every face still carries the EXACT surface, not the stored mesh's.
    expect(p.faces?.every((f) => (f.surface as { kind: string }).kind === "nurbs")).toBe(true);

    const { ctx, said } = context(new Drawing("d", "D"));
    expect(mergeThreeDm(ctx, r)).toBe(true);
    const text = said.map((s) => s.text);
    expect(text).toContain(
      "1 body arrived as a solid or a surface. Its faces keep their exact surfaces from the 3DM file and are drawn as triangles — the picture is an approximation and the geometry is not.",
    );
    expect(text).toContain(
      "1 body is drawn with the mesh stored in the 3DM file rather than one Draft made; it lies within 0.017 of the exact surfaces, measured.",
    );
  });
});
