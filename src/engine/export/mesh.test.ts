import { describe, expect, it } from "vitest";
import { exportObj, exportStl } from "./mesh";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeCircle, type SolidEntity } from "../scene/entity";
import type { SolidPrimitive } from "../scene/solid";
import { pt } from "../geometry/vec";

/**
 * STL and OBJ export (spec.md §16.16).
 *
 * The claims worth testing are the ones a receiving program depends on: that the
 * file parses, that it describes the body Draft has rather than a similar one,
 * and that the winding survives — a mesh handed over inside out renders black and
 * prints hollow, and nothing in the file itself says so.
 */

const solid = (id: string, p: SolidPrimitive, at = pt(0, 0), elevation?: number): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at,
  rotation: 0,
  elevation,
  primitive: p,
});

const BOX: SolidPrimitive = { kind: "box", length: 10, width: 6, height: 4 };

function withSolids(...solids: SolidEntity[]): Drawing {
  const d = new Drawing("d", "test");
  d.addMany(solids);
  return d;
}

/** Every triangle in an ASCII STL, as its three vertices. */
function stlTriangles(text: string): [number, number, number][][] {
  const out: [number, number, number][][] = [];
  let current: [number, number, number][] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t.startsWith("outer loop")) current = [];
    else if (t.startsWith("vertex")) {
      const [x, y, z] = t.split(/\s+/).slice(1).map(Number);
      current.push([x, y, z]);
    } else if (t.startsWith("endloop")) out.push(current);
  }
  return out;
}

/** Signed volume of a triangle soup — positive when every normal points out. */
function volumeOf(tris: readonly [number, number, number][][]): number {
  let v = 0;
  for (const [a, b, c] of tris) {
    v +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) -
        a[1] * (b[0] * c[2] - b[2] * c[0]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
  }
  return v;
}

describe("STL export", () => {
  it("writes a parseable file with the body's own volume, wound OUTWARD", () => {
    // One number that says the mesh closed, that every normal points out, and
    // that the body is the size its parameters claim — the same check every
    // solid in this project is held to, applied to what actually leaves.
    const { text, report } = exportStl(withSolids(solid("A", BOX)));
    expect(text.startsWith("solid ")).toBe(true);
    // ⚠ The DRAWING's name, which is now the default — see `exportStl`. This
    // read `endsolid amalgative` while the product name was the default, and
    // that default is exactly what let two export routes disagree.
    expect(text.trimEnd().endsWith("endsolid test")).toBe(true);
    const tris = stlTriangles(text);
    expect(tris).toHaveLength(12); // six quads, fanned
    expect(tris.every((t) => t.length === 3)).toBe(true);
    expect(volumeOf(tris)).toBeCloseTo(10 * 6 * 4, 6);
    expect(report.triangles).toBe(12);
    expect(report.solids).toBe(1);
  });

  it("writes a facet normal that AGREES with the winding", () => {
    // The format requires one and most readers ignore it — but a reader that
    // trusts it and finds it backwards shades the model inside out, which is
    // exactly the failure nothing else in the file would reveal.
    const { text } = exportStl(withSolids(solid("A", BOX)));
    const facets = text
      .split("facet normal ")
      .slice(1)
      .map((chunk) => {
        const n = chunk.split("\n")[0].trim().split(/\s+/).map(Number);
        const verts = stlTriangles(chunk.slice(0, chunk.indexOf("endfacet")))[0];
        return { n, verts };
      });
    for (const { n, verts } of facets) {
      const [a, b, c] = verts;
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const cx = u[1] * v[2] - u[2] * v[1];
      const cy = u[2] * v[0] - u[0] * v[2];
      const cz = u[0] * v[1] - u[1] * v[0];
      const len = Math.hypot(cx, cy, cz);
      expect(n[0]).toBeCloseTo(cx / len, 5);
      expect(n[1]).toBeCloseTo(cy / len, 5);
      expect(n[2]).toBeCloseTo(cz / len, 5);
    }
  });

  it("carries a solid's ELEVATION, not just its plan position", () => {
    const { text } = exportStl(withSolids(solid("A", BOX, pt(0, 0), 60)));
    const zs = stlTriangles(text).flat().map((v) => v[2]);
    expect(Math.min(...zs)).toBeCloseTo(60, 6);
    expect(Math.max(...zs)).toBeCloseTo(64, 6);
  });

  it("writes ONE solid block however many bodies there are", () => {
    // STL has no concept of separate objects, and readers disagree about what to
    // do with several blocks in one file. A printer wants one mesh.
    const { text, report } = exportStl(
      withSolids(solid("A", BOX), solid("B", BOX, pt(100, 0))),
    );
    expect(text.match(/^solid /gm)).toHaveLength(1);
    expect(report.solids).toBe(2);
    expect(volumeOf(stlTriangles(text))).toBeCloseTo(2 * 10 * 6 * 4, 5);
  });

  it("tessellates a curve finely enough to leave the building", () => {
    // §16.9's promise that a solid can be regenerated finer ENDS at the export:
    // nobody downstream can re-tessellate it. A cylinder that left at the pane's
    // working tolerance would print visibly faceted.
    const { text } = exportStl(withSolids(solid("A", { kind: "cylinder", radius: 5, height: 10 })));
    const tris = stlTriangles(text);
    // Measured as the tolerance itself rather than as a volume ratio: an
    // inscribed polygon is always a fixed fraction under whatever its sagitta,
    // so a volume threshold would be a number picked to pass. What the tolerance
    // promises is that no point of the mesh is further than 0.005 inside the
    // true surface, and that is checkable.
    // Measured across the RIM, between vertices that are neighbours on the
    // circle. Every vertex of a tessellated circle sits exactly on it whatever
    // the tolerance, so vertex radii say nothing about how round the mesh is —
    // the sagitta lives halfway between two neighbours. Taking every triangle
    // edge would not do either: the caps are ear-clipped, so some of their edges
    // are chords straight across the disc.
    const rim = [...new Set(tris.flat().filter((v) => Math.abs(v[2]) < 1e-9).map(String))]
      .map((k) => k.split(",").map(Number))
      .sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    let worst = 5;
    for (let i = 0; i < rim.length; i++) {
      const a = rim[i];
      const b = rim[(i + 1) % rim.length];
      worst = Math.min(worst, Math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2));
    }
    expect(rim.length).toBeGreaterThan(8);
    expect(worst).toBeGreaterThan(5 - 0.005);
    // The file's own precision is six decimals, so nothing reads back further
    // outside the true surface than that.
    expect(Math.max(...tris.flat().map(([x, y]) => Math.hypot(x, y)))).toBeLessThan(5 + 1e-5);
    // ...and it comes in UNDER, which is §16.9's honest direction.
    expect(volumeOf(tris)).toBeLessThan(Math.PI * 25 * 10);
  });

  it("reports what a mesh cannot carry", () => {
    const { report } = exportStl(withSolids(solid("A", BOX)));
    expect(report.degraded.join(" ")).toMatch(/parametric definition/);
    expect(report.degraded.join(" ")).toMatch(/units/);
  });

  it("leaves out solids that are not DRAWN", () => {
    // The case that matters is a boolean: its operands are consumed into the
    // result and hidden, and exporting them as well would hand a printer the
    // cut body AND both halves it was cut from, overlapping.
    const d = new Drawing("d", "test");
    d.addMany([
      { ...solid("A", BOX), consumedBy: "R" },
      { ...solid("B", BOX, pt(2, 0)), consumedBy: "R" },
      solid("R", BOX, pt(1, 0)),
    ]);
    const { report, text } = exportStl(d);
    expect(report.solids).toBe(1);
    expect(volumeOf(stlTriangles(text))).toBeCloseTo(10 * 6 * 4, 5);
  });

  it("says nothing was lost when nothing was exported", () => {
    // A drawing with no solids has lost nothing, and reporting a loss anyway is
    // how a report stops being read.
    const empty = new Drawing("d", "test");
    empty.addMany([makeCircle("C", pt(0, 0), 5, "0")]);
    const { report } = exportStl(empty);
    expect(report.solids).toBe(0);
    expect(report.degraded).toEqual([]);
  });
});

describe("OBJ export", () => {
  it("WELDS its vertices and keeps each face's own shape", () => {
    // Where OBJ earns its place beside STL. A box has eight corners and six
    // faces; STL sends twenty-four vertices and twelve triangles because it has
    // no way to say two faces meet.
    const { text, report } = exportObj(withSolids(solid("A", BOX)));
    const vs = text.split("\n").filter((l) => l.startsWith("v "));
    const fs = text.split("\n").filter((l) => l.startsWith("f "));
    expect(vs).toHaveLength(8);
    expect(fs).toHaveLength(6);
    expect(fs.every((f) => f.split(/\s+/).length === 5)).toBe(true); // quads
    expect(report.triangles).toBe(12);
  });

  it("indexes from ONE, as the format requires", () => {
    // A zero index addresses the last vertex in readers that wrap negatives —
    // so an off-by-one here does not fail, it draws a different body.
    const { text } = exportObj(withSolids(solid("A", BOX)));
    const indices = text
      .split("\n")
      .filter((l) => l.startsWith("f "))
      .flatMap((l) => l.split(/\s+/).slice(1).map(Number));
    expect(Math.min(...indices)).toBe(1);
    expect(Math.max(...indices)).toBe(8);
  });

  it("keeps bodies apart, and keeps their indices global", () => {
    // One group per body so a reader can tell them apart — but OBJ's vertex list
    // is one list for the file, and restarting the numbering per group is the
    // classic way to write an OBJ that opens as a tangle.
    const { text } = exportObj(withSolids(solid("A", BOX), solid("B", BOX, pt(100, 0))));
    expect(text.split("\n").filter((l) => l.startsWith("o "))).toHaveLength(2);
    const vs = text.split("\n").filter((l) => l.startsWith("v "));
    expect(vs).toHaveLength(16);
    const indices = text
      .split("\n")
      .filter((l) => l.startsWith("f "))
      .flatMap((l) => l.split(/\s+/).slice(1).map(Number));
    expect(Math.max(...indices)).toBe(16);
  });

  it("describes the same body STL does", () => {
    // The two formats disagree about everything except the geometry, and that is
    // the part that has to match: triangulating OBJ's faces gives STL's volume.
    const drawing = withSolids(solid("A", { kind: "cylinder", radius: 5, height: 10 }));
    const obj = exportObj(drawing);
    const stl = exportStl(drawing);
    expect(obj.report.triangles).toBe(stl.report.triangles);

    const verts = obj.text
      .split("\n")
      .filter((l) => l.startsWith("v "))
      .map((l) => l.split(/\s+/).slice(1).map(Number) as [number, number, number]);
    const tris: [number, number, number][][] = [];
    for (const line of obj.text.split("\n").filter((l) => l.startsWith("f "))) {
      const idx = line.split(/\s+/).slice(1).map(Number);
      for (let i = 1; i + 1 < idx.length; i++) {
        tris.push([verts[idx[0] - 1], verts[idx[i] - 1], verts[idx[i + 1] - 1]]);
      }
    }
    expect(volumeOf(tris)).toBeCloseTo(volumeOf(stlTriangles(stl.text)), 6);
  });
});

/**
 * The properties a SLICER checks, which nothing here checked.
 *
 * ⚠ **This suite was already good** — volume, outward winding, normals agreeing
 * with the winding, STL and OBJ describing the same body — which is why the
 * handover's guess that this producer was unread turned out to be wrong. What it
 * did not cover is the property a 3D printer actually refuses on, and the shape
 * of body that would break it.
 *
 * Every case here was first checked by loading the real files in `trimesh`,
 * which agreed: watertight, consistently wound, right volume, in both formats.
 * These tests are that reader made permanent.
 */
describe("what a printer refuses on", () => {
  /** Every undirected edge, with how many triangles use it. */
  function edgeUse(text: string): Map<string, number> {
    const key = (a: number[], b: number[]) =>
      [a, b].map((p) => p.map((n) => n.toFixed(6)).join(",")).sort().join("|");
    const out = new Map<string, number>();
    for (const t of stlTriangles(text)) {
      for (let i = 0; i < 3; i++) {
        const k = key(t[i], t[(i + 1) % 3]);
        out.set(k, (out.get(k) ?? 0) + 1);
      }
    }
    return out;
  }

  it("writes a WATERTIGHT mesh — every edge shared by exactly two triangles", () => {
    // ⚠ The one a slicer rejects outright, and it is NOT implied by the volume
    // test above: a surface with a hole and a compensating fold can integrate to
    // the right volume and still be unprintable. `is_watertight` in `trimesh`
    // agreed with this for all five bodies tried.
    for (const p of [
      BOX,
      { kind: "cylinder", radius: 5, height: 8 } as SolidPrimitive,
      { kind: "cone", radius: 5, topRadius: 0, height: 9 } as SolidPrimitive,
    ]) {
      const { text } = exportStl(withSolids(solid("s", p)));
      const uses = [...edgeUse(text).values()];
      expect(uses.length).toBeGreaterThan(3); // vacuity: something was written
      expect(uses.filter((n) => n !== 2)).toEqual([]);
    }
  });

  it("a NON-CONVEX body's caps stay inside their own outline", () => {
    // ⚠⚠ **The case every existing test here misses**: a box and a cylinder are
    // convex, so a cap triangulated by fanning from one corner would pass all of
    // them. An L-shaped extrusion is where a fan puts triangles OUTSIDE the
    // profile — the mesh stays closed and the signed volume still comes out
    // right, because the parts outside cancel, so neither of those catches it.
    // The test is where the triangles ARE.
    const loop = [pt(0, 0), pt(10, 0), pt(10, 4), pt(4, 4), pt(4, 10), pt(0, 10), pt(0, 0)];
    const { text } = exportStl(
      withSolids(solid("s", { kind: "extrusion", profileId: "p", loop, height: 3 })),
    );

    const inside = (x: number, y: number): boolean => {
      let hit = false;
      for (let i = 0; i < loop.length - 1; i++) {
        const a = loop[i];
        const b = loop[i + 1];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
      }
      return hit;
    };

    const caps = stlTriangles(text).filter((t) => new Set(t.map((v) => v[2])).size === 1);
    expect(caps.length).toBeGreaterThan(0); // vacuity: the caps were found
    for (const t of caps) {
      const cx = (t[0][0] + t[1][0] + t[2][0]) / 3;
      const cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
      expect(inside(cx, cy)).toBe(true);
    }
  });

  it("welds on the WRITTEN coordinate, which is all the file can distinguish", () => {
    // The comment on `exportObj` used to say exact equality. It is the `num()`
    // text, so two corners closer than the written precision are one vertex —
    // and they have to be, or the file carries two identical `v` lines and a
    // reader sees a crack between faces that meet.
    const near = 1e-8;
    const { text } = exportObj(
      withSolids(solid("a", BOX), solid("b", BOX, pt(near, 0))),
    );
    const vs = text.split("\n").filter((l) => l.startsWith("v "));
    expect(vs).toHaveLength(8); // not 16: the second box lands on the first
    expect(new Set(vs).size).toBe(8);
  });
});
