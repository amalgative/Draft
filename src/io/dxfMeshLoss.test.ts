import { describe, expect, it } from "vitest";
import { importDxf } from "./dxfImport";

/**
 * ⛔⛔ **A MESH AND A 3D POLYLINE IMPORTED AS WRONG GEOMETRY, SILENTLY.**
 *
 * Measured 2026-09-18, before the fix:
 *
 * | input | became | reported |
 * |---|---|---|
 * | 3D polyline, z = 5 and 7 | flat polyline at z = 0 | `unsupported: []`, `skipped: 0` |
 * | polyface mesh, 3 vertices | flat 3-point polyline | `unsupported: []`, `skipped: 0` |
 *
 * ⚠⚠ The POLYLINE handler read groups 10, 20 and 42 and **never read 30**, and
 * masked `70 & 1` for closed while ignoring bit 8 (3D) and bit 64 (polyface).
 *
 * This module's own note on `1E400` says it best: *"Geometry silently moved
 * somewhere else is none of [the three channels], and it is worse than an absence
 * because an absence is visible."* A mesh drawn as a path through its vertex cloud
 * is exactly that.
 *
 * ⚠ Found by an agent surveying the SKP and RVT formats, not by anyone looking at DXF
 * — which is where Draft's own drawings actually come from.
 */
/**
 * ⚠⚠ **The VERTEX records carry their own group 70, because a real file's do.**
 *
 * A polyface mesh writes TWO kinds of vertex: coordinate records at `70 = 192`
 * (bits 128 + 64), and face records at `70 = 128` whose 71–74 index into them.
 * The first version of this fixture wrote neither — bare vertices with no flag at
 * all, a shape no drafter's file has.
 *
 * ⚠ The test was still SOUND, because routing is decided on the POLYLINE header's
 * flag and never on the vertices. But a fixture that cannot occur is the same
 * criticism this file levels at `skp.ts`: *it passes against Draft's own picture of
 * the format rather than against the format.* Raised by a peer session that built
 * the realistic shape independently, measured that it routes identically, and
 * offered it as hardening rather than as a defect — which is what it is.
 *
 * ▶ Closing the gap costs two lines and survives someone later moving the routing
 * off the header flag, which is exactly when a fictional fixture stops being sound.
 */
const dxf = (flag70: number, verts: [number, number, number][], faces: number[][] = []) =>
  [
    "0", "SECTION", "2", "ENTITIES",
    "0", "POLYLINE", "8", "0", "66", "1", "70", String(flag70),
    ...verts.flatMap(([x, y, z]) => [
      "0", "VERTEX", "8", "0", "10", String(x), "20", String(y), "30", String(z),
      // 192 = 128 (mesh vertex) + 64 (coordinates present) — a real polyface's.
      ...(flag70 & 64 ? ["70", "192"] : []),
    ]),
    // ⚠ Face records carry NO coordinates: 71–74 index the vertices above, which is
    // precisely why reading the run as a path is nonsense rather than approximate.
    ...faces.flatMap((f) => [
      "0", "VERTEX", "8", "0", "10", "0", "20", "0", "30", "0", "70", "128",
      ...f.flatMap((n, k) => [String(71 + k), String(n)]),
    ]),
    "0", "SEQEND", "0", "ENDSEC", "0", "EOF",
  ].join("\n");

const run = (text: string) => {
  let n = 0;
  return importDxf(text, () => `e${n++}`);
};

describe("⛔ a mesh is not a path", () => {
  /**
   * ⛔ **Refused as `unsupported` from 2026-09-18, BUILT from 2026-09-24**
   * (`dxfMesh.ts`). What these pin is the thing that never changed: a mesh's
   * vertex run is never a polyline. Both are now the mesh body they describe.
   */
  it("⛔⛔ a POLYFACE mesh becomes its faces — a mesh body, not a polyline", () => {
    // Four coordinate vertices and two triangular faces indexing them — the shape
    // the reference application actually writes, not a bare vertex run.
    const r = run(
      dxf(64, [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]], [[1, 2, 3], [1, 3, 4]]),
    );
    expect(r.entities.map((e) => e.type), "the mesh was drawn as a polyline again").toEqual(["solid"]);
    const mesh = (r.entities[0] as unknown as { primitive: { mesh: { tris: number[] } } }).primitive.mesh;
    expect(mesh.tris).toEqual([0, 1, 2, 0, 2, 3]);
    expect([...r.unsupported.keys()]).toEqual([]);
  });

  it("⛔ a POLYGON mesh (bit 16) whose vertices are not its M × N is broken, never a path", () => {
    // 71/72 are absent, so M × N is 0 × 0 and three vertices cannot be it.
    const r = run(dxf(16, [[0, 0, 0], [1, 0, 0], [1, 1, 0]]));
    expect(r.entities).toHaveLength(0);
    expect([...r.unsupported.keys()]).toEqual([]);
    expect(r.skipped).toBe(1);
  });
});

describe("⛔ a 3D polyline keeps its height or says it could not", () => {
  /**
   * ⛔⛔ The defect exactly: varying z has no representation in a `PolyVertex`, so
   * the only honest answers are "counted" or "carried". It used to be "flattened
   * and unreported".
   */
  it("⛔⛔ NON-PLANAR: nothing is drawn, and the loss is named", () => {
    const r = run(dxf(8, [[0, 0, 5], [10, 0, 7]]));
    expect(r.entities, "a non-planar run was flattened onto z=0").toHaveLength(0);
    expect([...r.unsupported.keys()]).toContain("POLYLINE (3D, non-planar)");
  });

  /**
   * ⚠ PLANAR is representable and must NOT be refused — a gate that rejects
   * everything passes the test above while losing usable drawings.
   */
  it("⛔⛔ PLANAR: it is drawn, at its own height", () => {
    const r = run(dxf(8, [[0, 0, 4], [10, 0, 4], [10, 10, 4]]));
    expect(r.entities, "a planar 3D polyline was refused").toHaveLength(1);
    const e = r.entities[0] as unknown as { elevation?: number; vertices: { x: number }[] };
    expect(e.elevation, "the shared z was dropped").toBe(4);
    expect(e.vertices).toHaveLength(3);
    expect([...r.unsupported.keys()]).toEqual([]);
  });

  /** ⚠ The ordinary case, which none of this may disturb. */
  it("⚠ a plain 2D polyline is untouched — no elevation invented", () => {
    const r = run(dxf(0, [[0, 0, 0], [5, 0, 0]]));
    expect(r.entities).toHaveLength(1);
    const e = r.entities[0] as unknown as { elevation?: number };
    expect(e.elevation ?? 0, "an elevation appeared from nowhere").toBe(0);
    expect(r.skipped).toBe(0);
  });
});
