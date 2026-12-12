import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { signedVolume } from "./threeDmBrep";
import { loadKernel } from "../engine/scene/boolean";
import type { Entity, SolidEntity } from "../engine/scene/entity";
import type { ImportedParams } from "../engine/scene/solid";

/**
 * ⛔⛔ DXF MESHES, read by Draft and measured by ezdxf (spec.md §13.2).
 *
 * `tools/ezdxfMeshOracle.py` WRITES the drawing with ezdxf 1.4.4 and records
 * what ezdxf's own mesh tools say each object is. Draft reads the same bytes.
 * ⚠ So the layout of every record — the polyface's face records, the polygon
 * mesh's vertex order, the MESH face list — is another implementation's, and
 * the expected triangles, boxes, closedness and volumes are ezdxf's
 * `MeshDiagnose`, never Draft's output. The script's header says the two places
 * that are not independent: the 3DFACE joining (ezdxf has no such rule — the
 * oracle is the box the faces were written from) and the polygon mesh's closed
 * flags (ezdxf's own builder ignores them; the oracle reads them through
 * ezdxf's `is_n_closed`).
 */

type Expected = {
  layer?: string;
  triangles: number;
  min: number[];
  max: number[];
  closed: boolean;
  /** ezdxf's `surface_area()` — present for the four records ezdxf measures. */
  area?: number;
  volume?: number | null;
  hidden?: boolean;
  color?: string;
  level?: number;
};
const oracle = JSON.parse(
  readFileSync(new URL("../../fixtures/ezdxf-meshes.json", import.meta.url), "utf8") as string,
) as { expected: Record<string, Expected> & { twoBoxes: Expected[] } };
const E = oracle.expected;

let result: ReturnType<typeof importDxf>;
beforeAll(async () => {
  // ⚠ A mesh's plan outline is projected by the manifold kernel; the import
  // row loads it first, and so must a test that looks at plans.
  await loadKernel();
  const text = readFileSync(new URL("../../fixtures/ezdxf-meshes.dxf", import.meta.url), "utf8") as string;
  let n = 0;
  result = importDxf(text, () => `m${n++}`);
}, 120_000);

const solids = (): SolidEntity[] => result.entities.filter((e: Entity): e is SolidEntity => e.type === "solid");
const params = (s: SolidEntity) => s.primitive as ImportedParams;
function box(s: SolidEntity) {
  const v = params(s).mesh.verts;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, v[i + k]!);
      hi[k] = Math.max(hi[k]!, v[i + k]!);
    }
  return { lo, hi };
}
function areaOf(m: { verts: number[]; tris: number[] }): number {
  let a = 0;
  const v = m.verts;
  for (let i = 0; i < m.tris.length; i += 3) {
    const [p, q, r] = [m.tris[i]! * 3, m.tris[i + 1]! * 3, m.tris[i + 2]! * 3];
    const u = [v[q]! - v[p]!, v[q + 1]! - v[p + 1]!, v[q + 2]! - v[p + 2]!];
    const w = [v[r]! - v[p]!, v[r + 1]! - v[p + 1]!, v[r + 2]! - v[p + 2]!];
    a += Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) / 2;
  }
  return a;
}
/** The one body whose box starts at `min` — found by the ORACLE's box, not by order. */
function bodyAt(min: number[]): SolidEntity {
  const hit = solids().filter((s) => box(s).lo.every((x, k) => Math.abs(x - min[k]!) < 1e-9));
  expect(hit, `no single body at ${min}`).toHaveLength(1);
  return hit[0]!;
}
function agrees(s: SolidEntity, e: Expected) {
  const p = params(s);
  expect(p.mesh.tris.length / 3, "triangles").toBe(e.triangles);
  const b = box(s);
  b.lo.forEach((x, k) => expect(x).toBeCloseTo(e.min[k]!, 9));
  b.hi.forEach((x, k) => expect(x).toBeCloseTo(e.max[k]!, 9));
  expect(p.closed, "closed").toBe(e.closed);
  /**
   * ⚠ The AREA, because the box cannot see a grid read the wrong way round:
   * mutation-found, a polygon mesh read column-major has the same points, the
   * same box and the same triangle count, and a different surface.
   */
  if (e.area !== undefined) expect(areaOf(p.mesh)).toBeCloseTo(e.area, 9);
  // ⚠ Positive: a closed body wound inside out would read as a negative volume.
  if (e.volume != null) expect(signedVolume(p.mesh)).toBeCloseTo(e.volume, 9);
  if (e.layer) expect(s.layerId).toBe(e.layer);
}

describe("⛔⛔ every mesh record ezdxf wrote arrives as the mesh ezdxf measures", () => {
  it("nothing is refused, broken, or left in `unsupported`", () => {
    expect([...result.unsupported]).toEqual([]);
    expect([...result.skippedCauses]).toEqual([]);
    // box + two boxes + quad + polyface + polymesh + tube + two MESHes
    expect(solids()).toHaveLength(9);
    expect(result.meshes.placed).toBe(9);
    expect(result.meshes.triangles).toBe(
      E.box.triangles + 24 + E.quad.triangles + E.polyface.triangles + E.polymesh.triangles +
        E.tube.triangles + E.mesh.triangles + E.smoothed.triangles,
    );
  });

  it("⛔ twelve 3DFACEs become ONE closed box with an inside — Draft's own export's shape", () => {
    const s = bodyAt(E.box.min);
    agrees(s, E.box);
    // ⚠ The manifold kernel built it: a closed body has a plan.
    expect(params(s).plan.length).toBeGreaterThan(0);
  });

  it("⛔ one run of faces holding two boxes becomes TWO bodies, not one", () => {
    for (const e of E.twoBoxes) agrees(bodyAt(e.min), e);
  });

  it("the faces that lost their one-at-a-time identity are counted — and a lone face is not", () => {
    // 12 + 24 joined; the lone quad kept its identity.
    expect(result.meshes.facesJoined).toBe(36);
  });

  it("a lone quad keeps its own colour, and its invisible edge is reported", () => {
    const s = bodyAt(E.quad.min);
    agrees(s, E.quad);
    expect(s.color).toBe(E.quad.color);
    expect(result.meshes.hiddenEdges).toBe(1);
  });

  it("⛔ a POLYFACE is the closed cube ezdxf measures, not a path through its vertices", () => {
    agrees(bodyAt(E.polyface.min), E.polyface);
  });

  it("⛔ a POLYGON mesh is its M × N grid of cells", () => {
    agrees(bodyAt(E.polymesh.min), E.polymesh);
  });

  it("⛔ a polygon mesh closed in N (70 & 32) gets its wrap-around column", () => {
    agrees(bodyAt(E.tube.min), E.tube);
  });

  it("⛔ a MESH is its level-0 cage; one with a smoothing level is placed and REPORTED", () => {
    agrees(bodyAt(E.mesh.min), E.mesh);
    agrees(bodyAt(E.smoothed.min), E.smoothed);
    expect(result.meshes.smoothed).toBe(1);
  });

  it("every body takes the layer the file names — so it shades in the layer's colour", () => {
    const layers = new Set(solids().map((s) => s.layerId));
    expect([...layers].sort()).toEqual(["FACES", "MESHES"]);
    expect(result.layers.find((l) => l.id === "FACES")?.color).toBe("#ff0000");
  });
});
