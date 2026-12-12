import { beforeAll, describe, expect, it } from "vitest";
import { importThreeDm, type ThreeDmImportResult, type ThreeDmLike } from "./threeDmImport";
import { exportThreeDm, type ThreeDmWriteLike } from "./threeDmExport";
import { mergeThreeDm } from "../commands/file/mergeThreeDm";
import { loadKernel } from "../engine/scene/boolean";
import { Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import {
  DEFAULT_APPEARANCE,
  solidFacesOf,
  type EntityId,
  type SolidEntity,
} from "../engine/scene/entity";
import type { ImportedParams } from "../engine/scene/solid";
import type { CommandDef } from "../commands/types";

/**
 * ⛔⛔ **A 3DM MESH ARRIVES — and so Draft reads back its own 3DM export.**
 *
 * `3DMOUT` writes every solid as a `Mesh` (`solidMesh`, a documented loss), and
 * until 2026-09-23 the reader put every `Mesh` in `unsupported`: a Draft →
 * 3DM → Draft round trip of a drawing of solids came back EMPTY, with *"Not
 * imported: Mesh (6)"* (the 0.6.4 drive test, D5).
 *
 * ## ⚠⚠ The oracle is the SOLID, not the importer
 *
 * The triangle count and the bounding box are computed from the entity that
 * went OUT — `solidFacesOf`, the same tessellator the writer calls — and never
 * from anything the reader returned. A second oracle is the 3DM library reading the
 * written bytes itself: the file must hold what Draft meant to write, and the
 * import must hold what the file holds.
 *
 * ⚠ The body sits FAR from the origin (x ≈ 12 346 mm) on purpose. A mesh vertex
 * written in single precision moves by up to half a float32 ulp — 0.49 µm there
 * — which at the origin is invisible to every tolerance a test would pick.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

let reader: ThreeDmLike;
let writer: ThreeDmWriteLike;
let raw: Raw;

beforeAll(async () => {
  const { loadThreeDm, loadThreeDmWriter } = await import("./threeDmLoader");
  reader = await loadThreeDm();
  writer = await loadThreeDmWriter();
  raw = reader as Raw;
  // ⚠ A closed body's plan outline is projected by the manifold kernel.
  await loadKernel();
}, 120_000);

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `k${++n}` as EntityId;
};

/** Written export tolerance — `threeDmExport.ts`'s `TOLERANCE`, which is private. */
const EXPORT_TOLERANCE = 0.005;

/**
 * A cylinder far from the origin, turned and raised — every one of the three
 * placement fields non-trivial, so a vertex dropped back into the solid's own
 * frame would move the box.
 */
function cylinder(): SolidEntity {
  return {
    id: "c1" as EntityId,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: { x: 12345.678, y: -9876.54321 },
    elevation: 3.25,
    rotation: 0.3,
    primitive: { kind: "cylinder", radius: 7.5, height: 20 },
  } as SolidEntity;
}

/** The fan `threeDmExport.ts`'s `meshOf` writes: n − 2 triangles per face. */
function sourceTriangles(e: SolidEntity): number {
  return solidFacesOf(e, EXPORT_TOLERANCE).reduce((n, f) => n + Math.max(0, f.length - 2), 0);
}

interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

function sourceBox(e: SolidEntity): Box {
  const pts = solidFacesOf(e, EXPORT_TOLERANCE).flat();
  return boxOf(pts.flatMap((p) => [p.x, p.y, p.z]));
}

function boxOf(verts: readonly number[]): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, verts[i]!);
    max[i % 3] = Math.max(max[i % 3]!, verts[i]!);
  }
  return { min, max };
}

/** The largest disagreement between two boxes, in whatever unit both are in. */
const boxGap = (a: Box, b: Box): number =>
  Math.max(...[0, 1, 2].flatMap((i) => [Math.abs(a.min[i]! - b.min[i]!), Math.abs(a.max[i]! - b.max[i]!)]));

const scaled = (b: Box, k: number): Box => ({
  min: b.min.map((v) => v * k) as Box["min"],
  max: b.max.map((v) => v * k) as Box["max"],
});

const drawingOf = (e: SolidEntity): Drawing => {
  const d = new Drawing("d", "mesh round trip");
  d.addMany([e]);
  return d;
};

const importedOf = (r: ThreeDmImportResult): ImportedParams[] =>
  r.entities
    .filter((e): e is SolidEntity => e.type === "solid")
    .map((e) => e.primitive as ImportedParams)
    .filter((p) => p.kind === "imported");

/**
 * ⚠ **The round-trip tolerance, with its unit and its reason.** 1e-9 mm at
 * coordinates of 1.2e4 mm is about 500 double-precision ulps — room for the
 * unit multiply and nothing else. A float32 vertex misses it by five orders of
 * magnitude, which is the point of putting the body where it is.
 */
const ROUND_TRIP_MM = 1e-9;

describe("⛔⛔ D5 — a Draft solid → 3DMOUT → IMPORT comes back", () => {
  it("⛔⛔ with the same triangle count and the same bounding box, mm → mm", () => {
    const e = cylinder();
    const out = exportThreeDm(drawingOf(e), writer, "millimeters");
    expect(out.approximated.get("solidMesh"), "the premise: the solid went out as a mesh").toBe(1);

    // ⚠ The second oracle: the 3DM library's own reading of Draft's bytes.
    const file = raw.File3dm.fromByteArray(out.bytes!);
    const m = file.objects().get(0).geometry();
    expect(m.objectType, "the premise: a Mesh object").toBe(raw.ObjectType.Mesh);
    expect(m.faces().triangleCount, "the file holds the fan the writer meant").toBe(sourceTriangles(e));

    const back = importThreeDm(out.bytes!, ids(), reader, "round.3dm", "millimeters");
    expect([...back.unsupported], "a Mesh is no longer refused").toEqual([]);
    const bodies = importedOf(back);
    expect(bodies, "one solid out, one body back").toHaveLength(1);
    const body = bodies[0]!;
    expect(body.mesh.tris.length / 3, "triangle count").toBe(sourceTriangles(e));
    const gap = boxGap(boxOf(body.mesh.verts), sourceBox(e));
    expect(gap, `bounding box, mm — off by ${gap}`).toBeLessThanOrEqual(ROUND_TRIP_MM);
    expect(body.closed, "a cylinder is watertight after the exact weld").toBe(true);
    expect(body.plan.length, "a closed body has a plan outline").toBeGreaterThan(0);
    expect(back.units).toMatchObject({ file: "Millimeters", converted: true, factor: 1 });
    expect(back.meshes).toMatchObject({ placed: 1, triangles: sourceTriangles(e), open: 0 });
  }, 60_000);

  it("⛔ and at the DRAWING's size: an inch export imported into millimetres is 25.4× — never read back", () => {
    const e = cylinder();
    const out = exportThreeDm(drawingOf(e), writer, "inches");
    const back = importThreeDm(out.bytes!, ids(), reader, "round.3dm", "millimeters");
    expect(back.units).toMatchObject({ file: "Inches", converted: true, factor: 25.4 });
    const body = importedOf(back)[0]!;
    expect(body, "the body arrived").toBeDefined();
    expect(body.mesh.tris.length / 3).toBe(sourceTriangles(e));
    // ⚠ The truth is the SOURCE box times the definition of the inch, stated
    // here — not the importer's own factor, which cannot catch itself.
    const want = scaled(sourceBox(e), 25.4);
    const gap = boxGap(boxOf(body.mesh.verts), want);
    expect(gap, `bounding box, mm — off by ${gap}`).toBeLessThanOrEqual(ROUND_TRIP_MM * 25.4);
  }, 60_000);

  it("⛔ lands in the drawing through IMPORT's merge, with a receipt that says what it is", () => {
    const e = cylinder();
    const out = exportThreeDm(drawingOf(e), writer, "millimeters");
    const d = new Drawing("d", "D");
    const { ctx, said } = context(d);
    expect(mergeThreeDm(ctx, importThreeDm(out.bytes!, () => ctx.nextId(), reader, "", "millimeters"))).toBe(
      true,
    );
    expect([...d.modelSpace().all()].map((x) => x.type)).toEqual(["solid"]);
    const texts = said.map((s) => s.text);
    expect(texts.some((t) => t.startsWith("Not imported")), texts.join("\n")).toBe(false);
    const receipt = said.find((s) => s.text.includes("mesh"));
    expect(receipt, texts.join("\n")).toBeDefined();
    expect(receipt!.severity).toBe("info");
    expect(receipt!.text).toBe(
      `1 mesh arrived as a mesh body of ${sourceTriangles(e)} triangles. A mesh has no exact surfaces, so the triangles are the geometry.`,
    );
  }, 60_000);
});

describe("⚠⚠ a mesh as a 3DM file stores one — quads, bad faces, layers, materials", () => {
  /** A 2×1 plate in the format's own terms: one quad and one triangle, double precision. */
  function plate(opts: { badFace?: boolean; normals?: boolean; unit?: string } = {}): Uint8Array {
    const f = new raw.File3dm();
    f.settings().modelUnitSystem = raw.UnitSystem[opts.unit ?? "Millimeters"];
    const steel = new raw.Material();
    steel.name = "Steel";
    f.materials().add(steel);
    for (const name of ["Default", "Plates"]) {
      const layer = new raw.Layer();
      layer.name = name;
      f.layers().add(layer);
    }
    const m = new raw.Mesh();
    const v = m.vertices();
    // ⚠ Not representable in float32: a reader asking `get()` rather than
    // `point3dAt()` hands back 0.10000000149011612.
    v.addPoint3d(0.1, 0, 0);
    v.addPoint3d(1, 0, 0);
    v.addPoint3d(1, 1, 0);
    v.addPoint3d(0.1, 1, 0);
    v.addPoint3d(2, 0.5, 0);
    m.faces().addQuadFace(0, 1, 2, 3);
    m.faces().addTriFace(1, 4, 2);
    if (opts.badFace) m.faces().addTriFace(0, 1, 99);
    if (opts.normals) m.normals().computeNormals();
    const a = new raw.ObjectAttributes();
    a.layerIndex = 1;
    a.name = "Plate";
    a.materialIndex = 0;
    a.materialSource = raw.ObjectMaterialSource.MaterialFromObject;
    f.objects().addMesh(m, a);
    return new Uint8Array(f.toByteArray());
  }

  it("⚠ a quad is two triangles, split a-b-c / a-c-d as the Brep reader splits a stored mesh", () => {
    const r = importThreeDm(plate(), ids(), reader, "p.3dm", "millimeters");
    const body = importedOf(r)[0]!;
    expect(body, "the mesh arrived").toBeDefined();
    expect(body.mesh.tris).toEqual([0, 1, 2, 0, 2, 3, 1, 4, 2]);
    expect(body.mesh.verts, "double precision, read as double").toEqual([
      0.1, 0, 0, 1, 0, 0, 1, 1, 0, 0.1, 1, 0, 2, 0.5, 0,
    ]);
    expect(body.name).toBe("Plate");
  });

  it("⚠ it keeps its layer and its own material, as every other 3DM object does", () => {
    const r = importThreeDm(plate(), ids(), reader, "p.3dm", "millimeters");
    const e = r.entities.find((x) => x.type === "solid")!;
    expect(e.layerId).toBe("Plates");
    expect(e.material, "the object's own material").toBe(r.materials[0]!.id);
  });

  it("⚠ an OPEN mesh is a body with no volume, and says so", () => {
    const r = importThreeDm(plate(), ids(), reader, "p.3dm", "millimeters");
    expect(importedOf(r)[0]!.closed).toBe(false);
    expect(r.meshes).toMatchObject({ placed: 1, triangles: 3, open: 1 });
    const { ctx, said } = context(new Drawing("d", "D"));
    mergeThreeDm(ctx, r);
    expect(said.some((s) => s.text.includes("do not close") && s.severity === "error")).toBe(true);
  });

  it("⚠ a face naming a vertex the mesh does not have is SKIPPED and counted, never read", () => {
    const r = importThreeDm(plate({ badFace: true }), ids(), reader, "p.3dm", "millimeters");
    const body = importedOf(r)[0]!;
    expect(body.mesh.tris, "the two good faces, and nothing from the bad one").toEqual([0, 1, 2, 0, 2, 3, 1, 4, 2]);
    expect(r.skipped.get("MeshFace")).toBe(1);
  });

  /**
   * ⚠ Found by mutation: placing an EMPTY body survived every test above, which
   * all had good faces. A mesh with nothing readable is not a body — it would
   * be a solid that draws nothing — so it is skipped, and the model says why.
   */
  it("⚠ a mesh whose every face is bad places NOTHING, and the census says so", () => {
    const f = new raw.File3dm();
    const m = new raw.Mesh();
    m.vertices().addPoint3d(0, 0, 0);
    m.vertices().addPoint3d(1, 0, 0);
    m.faces().addTriFace(0, 1, 7);
    f.objects().addMesh(m, null);
    const r = importThreeDm(new Uint8Array(f.toByteArray()), ids(), reader, "e.3dm", "millimeters");
    expect(r.entities, "no body made of nothing").toEqual([]);
    expect([...r.skipped]).toEqual([
      ["MeshFace", 1],
      ["Mesh", 1],
    ]);
    expect(r.meshes.placed).toBe(0);
    const { ctx, said } = context(new Drawing("d", "D"));
    expect(mergeThreeDm(ctx, r)).toBe(false);
    expect(said.map((s) => s.text)).toContain("Not read: Mesh (1) — malformed in the file.");
  });

  it("⚠ stored vertex normals are not kept — and the drafter is told", () => {
    const r = importThreeDm(plate({ normals: true }), ids(), reader, "p.3dm", "millimeters");
    expect(r.meshes.extras).toBe(1);
    const plain = importThreeDm(plate(), ids(), reader, "p.3dm", "millimeters");
    expect(plain.meshes.extras, "a mesh with nothing extra is not counted").toBe(0);
  });

  it("⛔ a mesh converts with everything else — a metre plate in a millimetre drawing", () => {
    const r = importThreeDm(plate({ unit: "Meters" }), ids(), reader, "p.3dm", "millimeters");
    const body = importedOf(r)[0]!;
    expect(body.mesh.verts.slice(0, 6)).toEqual([100, 0, 0, 1000, 0, 0]);
  });
});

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
