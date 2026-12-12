import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { readSab } from "./acisSab";
import { acisToStep } from "./acisBrep";
import { dwgSolidEntities } from "./dwgSolids";
import { dwgHoldsAcisModels } from "./dwgImport";
import { readDwgAcDs } from "./convert/dwgAcDs";
import { signedVolume } from "./threeDmBrep";
import { loadKernel } from "../engine/scene/boolean";
import type { Entity, SolidEntity } from "../engine/scene/entity";
import { box, cylinder, halfCylinder, polyhedron, sab, sphere, ptr, int, pos } from "./__fixtures__/acisSab";
import {
  assembleDwgSection,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "./convert/dwg";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";

/**
 * ⛔⛔ DWG 3D SOLIDS — the ACIS model, through the STEP door's mesher.
 *
 * ## ⚠⚠ The oracles are NOT the reader's own output
 *
 * A box's volume is its dimensions multiplied, a cylinder's πr²h, a sphere's
 * 4/3πr³; a box moved by a transform lands where the transform's arithmetic
 * puts it, worked by hand below. Each is written from the SHAPE the fixture
 * asked for, never from what the importer returned.
 *
 * ⚠⚠ **And each is built so the WRONG reading fails.** The box stores three of
 * its six planes pointing IN, with a `reversed` sense (the reference
 * application writes both kinds): read the sense logical backwards and half its
 * faces turn inside out, which no closed box survives. The transform is a
 * quarter turn whose row and column readings put the box on opposite sides of
 * an axis.
 */

let n = 0;
const ids = () => `s${++n}`;
const place = (bytes: Uint8Array, mmPerUnit: number | null = 1) => dwgSolidEntities(bytes, "t.dwg", "L", ids, mmPerUnit);

/**
 * The area of a circle's inscribed polygon over the circle's, when no chord
 * sits further than `chord` from the arc — the bound a faceted cylinder's volume
 * must meet. ⚠ From the tolerance `dwgSolids.ts` states (0.5% of the radius,
 * floored at 0.05 mm), not from what the mesher returned.
 */
const inscribed = (r: number): number => {
  const chord = Math.max(0.05, 0.005 * r);
  const theta = 2 * Math.acos(1 - chord / r);
  return Math.sin(theta) / theta;
};

const solidsOf = (es: readonly Entity[]) => es.filter((e): e is SolidEntity => e.type === "solid");
const meshOf = (s: SolidEntity) => (s.primitive as { mesh: { verts: number[]; tris: number[] } }).mesh;
function bounds(m: { verts: number[] }) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.verts.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, m.verts[i + k]!);
      hi[k] = Math.max(hi[k]!, m.verts[i + k]!);
    }
  return { lo, hi };
}

beforeAll(async () => {
  // ⚠ A solid's plan outline is projected by the manifold kernel — the import
  // row loads it first (`readDwgInto`), and so must a test that looks at plans.
  await loadKernel();
}, 120_000);

describe("⛔ readSab — the binary model", () => {
  it("reads the header the SAT format document describes", () => {
    const m = readSab(box([0, 0, 0], [1, 1, 1]));
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect(m.value.magic).toBe("ASM BinaryFile4");
    expect(m.value.version).toBe(22300);
    expect(m.value.millimetresPerUnit).toBe(25.4);
    expect(m.value.resabs).toBe(1e-6);
    expect(m.value.records[0]!.type).toBe("asmheader");
    expect(m.value.records[1]!.type).toBe("body");
    expect(m.value.records.filter((r) => r.type === "face")).toHaveLength(6);
    expect(m.value.records.filter((r) => r.type === "plane-surface")).toHaveLength(6);
  });

  it("⚠⚠ is ALL OR NOTHING: no end marker, a truncation or an unknown tag each refuse the model", () => {
    const whole = box([0, 0, 0], [1, 1, 1]);
    expect(readSab(sab([], { end: false }))).toEqual({ ok: false, refusal: "noEndMarker" });
    expect(readSab(whole.subarray(0, whole.length - 30)).ok).toBe(false);
    const odd = whole.slice();
    // The first record's tag, after the 31-byte header, made one nobody knows.
    odd[31] = 0x05;
    expect(readSab(odd)).toEqual({ ok: false, refusal: "unknownTag" });
    expect(readSab(new TextEncoder().encode("not a model at all"))).toEqual({ ok: false, refusal: "notSab" });
  });

  it("reads the older ACIS magic as well as the ASM one", () => {
    expect(readSab(sab([], { magic: "ACIS BinaryFile" })).ok).toBe(true);
  });
});

describe("⛔⛔ a solid arrives the shape and size its model says", () => {
  it("⚠⚠ a box: its volume is its dimensions multiplied, and it points OUTWARD", () => {
    const placed = place(box([100, 200, 0], [110, 220, 30]));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const [solid] = solidsOf(placed.value.entities);
    expect(solid).toBeDefined();
    const mesh = meshOf(solid!);
    // 10 × 20 × 30, exactly: a box's planar faces triangulate without error.
    expect(signedVolume(mesh)).toBeCloseTo(6000, 6);
    expect(bounds(mesh)).toEqual({ lo: [100, 200, 0], hi: [110, 220, 30] });
    expect(placed.value.triangles).toBe(12);
  });

  it("⚠⚠ the SAME box with every face stored forward is the same box — the sense is read, not assumed", () => {
    // The control for the one above: no reversed faces. If both pass, the
    // reader honours the sense rather than happening to match one convention.
    const placed = place(
      polyhedron({
        vertices: [[0, 0, 0], [2, 0, 0], [2, 3, 0], [0, 3, 0], [0, 0, 4], [2, 0, 4], [2, 3, 4], [0, 3, 4]],
        faces: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]],
      }),
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(signedVolume(meshOf(solidsOf(placed.value.entities)[0]!))).toBeCloseTo(24, 6);
  });

  it("⚠⚠ a cylinder — sine 0, two circles and no seam, as the reference application writes a column: πr²h", () => {
    const r = 36;
    const h = 480;
    const placed = place(cylinder([6916.8, 24761.9, 0], r, h));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const [solid] = solidsOf(placed.value.entities);
    const v = signedVolume(meshOf(solid!));
    // A faceted circle is INSIDE the true one: below πr²h, and by no more than
    // the chord tolerance allows.
    expect(v).toBeGreaterThanOrEqual(inscribed(r) * Math.PI * r * r * h * (1 - 1e-9));
    expect(v).toBeLessThanOrEqual(Math.PI * r * r * h);
    const b = bounds(meshOf(solid!));
    expect(b.lo[2]).toBe(0);
    expect(b.hi[2]).toBe(h);
    expect(b.hi[0]).toBeCloseTo(6916.8 + r, 6);
    // ⚠ The exact surfaces travel: a cylinder stays a cylinder of this radius.
    const faces = (solid!.primitive as { faces?: { surface: { kind: string; radius?: number } }[] }).faces ?? [];
    expect(faces.map((f) => f.surface.kind).sort()).toEqual(["cylinder", "plane", "plane"]);
    expect(faces.find((f) => f.surface.kind === "cylinder")!.surface.radius).toBe(r);
  });

  it("⚠⚠ a HALF cylinder — an arc runs one way round, so direction is shape: πr²h/2 on the y ≥ 0 side", () => {
    /**
     * ⚠ The fixture that catches a flipped coedge or edge sense: every other
     * shape here survives one, because a box's loops and a column's full
     * circles are oriented by the kernel whichever way they run. An arc run
     * backwards is the OTHER half of its circle — measured on the library model,
     * the two bodies shaped like this were the only ones a flipped coedge
     * sense lost.
     */
    const r = 6;
    const h = 20;
    const placed = place(halfCylinder(r, h));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const mesh = meshOf(solidsOf(placed.value.entities)[0]!);
    const v = signedVolume(mesh);
    const exact = (Math.PI * r * r * h) / 2;
    expect(v).toBeGreaterThanOrEqual(inscribed(r) * exact * (1 - 1e-9));
    expect(v).toBeLessThanOrEqual(exact * (1 + 1e-9));
    const b = bounds(mesh);
    expect(b.lo[1]).toBeCloseTo(0, 9);
    // The arc's crown need not be a vertex: within one chord of r, never beyond it.
    expect(b.hi[1]).toBeGreaterThanOrEqual(r - Math.max(0.05, 0.005 * r) - 1e-9);
    expect(b.hi[1]).toBeLessThanOrEqual(r + 1e-9);
    expect([b.lo[0], b.hi[0], b.lo[2], b.hi[2]]).toEqual([-r, r, 0, h]);
  });

  it("⚠⚠ a whole sphere — one face, no loop, as 44 of the library model's bodies are: 4/3πr³", () => {
    const r = 120;
    const placed = place(sphere([4743.6, 23265.4, 240], r));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const v = signedVolume(meshOf(solidsOf(placed.value.entities)[0]!));
    expect(v).toBeGreaterThan(0.98 * (4 / 3) * Math.PI * r ** 3);
    expect(v).toBeLessThanOrEqual((4 / 3) * Math.PI * r ** 3);
  });

  it("⚠⚠ the transform is ROW-VECTOR: p·R + t, so a quarter turn lands on the side the arithmetic says", () => {
    /**
     * rows (0,1,0), (−1,0,0), (0,0,1). Row reading: x' = −y, y' = x — the box
     * [0,10]×[0,20] goes to x' ∈ [−20,0], y' ∈ [0,10], then + (1000, 500, 0).
     * The COLUMN reading would give x' ∈ [0,20], y' ∈ [−10,0]: the other side.
     * Measured on the library model: of 153 rotating transforms, the row reading
     * puts every body between z = −32 and 452 and the column reading between
     * −54,243 and 16,180.
     */
    const placed = place(
      box([0, 0, 0], [10, 20, 5], { transform: { rows: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], t: [1000, 500, 0] } }),
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const mesh = meshOf(solidsOf(placed.value.entities)[0]!);
    const b = bounds(mesh);
    expect(b.lo.map((x) => Math.round(x * 1e9) / 1e9)).toEqual([980, 500, 0]);
    expect(b.hi.map((x) => Math.round(x * 1e9) / 1e9)).toEqual([1000, 510, 5]);
    expect(signedVolume(mesh)).toBeCloseTo(1000, 6);
  });

  it("⚠⚠ edges stored AGAINST their lines give the same box — the edge sense is honoured", () => {
    const placed = place(box([0, 0, 0], [3, 4, 5], { reverseEdges: true }));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const mesh = meshOf(solidsOf(placed.value.entities)[0]!);
    expect(signedVolume(mesh)).toBeCloseTo(60, 6);
    expect(bounds(mesh)).toEqual({ lo: [0, 0, 0], hi: [3, 4, 5] });
  });

  it("⚠ a cylinder whose base circle carries a FINITE interval reads the same — the interval is skipped whole", () => {
    const placed = place(cylinder([0, 0, 0], 5, 10, { finiteBase: true }));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const v = signedVolume(meshOf(solidsOf(placed.value.entities)[0]!));
    expect(v).toBeGreaterThanOrEqual(inscribed(5) * Math.PI * 25 * 10 * (1 - 1e-9));
    expect(v).toBeLessThanOrEqual(Math.PI * 25 * 10);
  });

  it("⚠⚠ a single-sided shell with a FREE EDGE is a surface, not a solid with a hole in it", () => {
    // A box with no lid. Every face claims one side; the edges say it is open.
    const placed = place(
      polyhedron({
        vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
        faces: [[0, 3, 2, 1], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]],
      }),
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.value.entities.map((e) => e.type)).toEqual(["surface"]);
  });

  it("⚠⚠ a CLOSED shell of double-sided faces is still a surface — a sheet that happens to close has no inside", () => {
    // Every edge is used twice, so only the faces' own `double` says it is a
    // sheet. All 600 faces of the library model's 18 surfaces are double-sided.
    const placed = place(box([0, 0, 0], [1, 1, 1], { doubleSided: true }));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.value.entities.map((e) => e.type)).toEqual(["surface"]);
  });

  it("⚠ a double-sided shell is a SURFACE, not a solid with no inside", () => {
    const placed = place(
      polyhedron({ vertices: [[0, 0, 0], [5, 0, 0], [5, 5, 0], [0, 5, 0]], faces: [[0, 1, 2, 3]], doubleSided: true }),
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.value.entities.map((e) => e.type)).toEqual(["surface"]);
  });
});

describe("⛔⛔ what is not read is REFUSED BY NAME — never placed wrong, never silent", () => {
  it("a spline surface → `surfaces`", () => {
    expect(place(box([0, 0, 0], [1, 1, 1], { surfaceType: "spline-surface" }))).toEqual({ ok: false, refusal: "surfaces" });
  });

  it("a torus record whose fields are not a torus's (a plane's, here) → `surfaces`", () => {
    expect(place(box([0, 0, 0], [1, 1, 1], { surfaceType: "torus-surface" }))).toEqual({ ok: false, refusal: "surfaces" });
  });

  it("⚠ a cone (sine ≠ 0) whose rims sit on NEITHER cone its record allows → `surfaces` (true cones that fit: `dwgSolidsCurved.test.ts`)", () => {
    expect(place(cylinder([0, 0, 0], 5, 10, { sin: 0.2 }))).toEqual({ ok: false, refusal: "surfaces" });
  });

  it("an interpolated curve → `curves`", () => {
    expect(place(box([0, 0, 0], [1, 1, 1], { curveType: "intcurve-curve" }))).toEqual({ ok: false, refusal: "curves" });
  });

  it("⚠ a reflecting transform → `structure`: none in the witness file", () => {
    const refl = box([0, 0, 0], [1, 1, 1], {
      transform: { rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0], reflect: true },
    });
    expect(place(refl)).toEqual({ ok: false, refusal: "structure" });
  });

  it("a model that is not a SAB at all → `notStored`; a damaged one → `structure`", () => {
    expect(place(new TextEncoder().encode("400 0 1 0"))).toEqual({ ok: false, refusal: "notStored" });
    const whole = box([0, 0, 0], [1, 1, 1]);
    expect(place(whole.subarray(0, whole.length - 30))).toEqual({ ok: false, refusal: "structure" });
  });

  it("⚠ a body with no lump is `structure`, not an empty success", () => {
    const bytes = sab([{ type: "body", fields: [ptr(-1), int(-1), ptr(-1), ptr(-1), ptr(-1), ptr(-1)] }]);
    const step = readSab(bytes);
    expect(step.ok).toBe(true);
    if (step.ok) expect(acisToStep(step.value).ok).toBe(false);
    expect(place(bytes)).toEqual({ ok: false, refusal: "structure" });
  });

  it("⚠⚠ a face whose plane is not where its edges are is `mesh` — never a box with a hole", () => {
    // Face 0's plane moved 5 off its own edges: the kernel cannot place that
    // face, and a body missing a face has no inside.
    expect(place(box([0, 0, 0], [10, 10, 10], { displacePlane: 5 }))).toEqual({ ok: false, refusal: "mesh" });
  });

  it("⚠ a dangling pointer is `structure`", () => {
    const bytes = sab([
      { type: "body", fields: [ptr(-1), int(-1), ptr(-1), ptr(99), ptr(-1), ptr(-1)] },
      { type: "point", fields: [ptr(-1), int(-1), ptr(-1), pos([0, 0, 0])] },
    ]);
    expect(place(bytes)).toEqual({ ok: false, refusal: "structure" });
  });
});

/**
 * ⛔⛔ THE WITNESS — the library model, committed as a fixture with the owner's
 * consent on 2026-09-24 (`fixtures/dwg/PROVENANCE.md`). It ALWAYS runs.
 *
 * ⚠ **The cheap half.** Seven of its 749 models, one per kind the file holds,
 * placed through `dwgSolidEntities` straight from the data storage section —
 * the WHOLE import runs once, through the drafter's own door, in
 * `readDwgSolids.test.ts`. Every measured claim in `dwgAcDs.ts`, `acisSab.ts`
 * and `acisBrep.ts` came from this file, and these are where they are held on
 * every machine.
 *
 * ⚠⚠ **The placement oracle is the reference application's, not ours**: the
 * header's EXTMIN/EXTMAX are the extents it computed over model space. Every body
 * here must lie inside them.
 */
const LIBRARY = "fixtures/dwg/library-sketch-solids-AC1032.dwg";

/** The smallest model of each kind in the file — chosen by a census of all 749. */
const KINDS: readonly { handle: number; what: string; type: "solid" | "surface" }[] = [
  { handle: 0x11665, what: "a whole sphere (one face, no loop)", type: "solid" },
  { handle: 0x10fc0, what: "a column: cylinder, two caps, two circles", type: "solid" },
  { handle: 0x10f97, what: "a planar solid", type: "solid" },
  { handle: 0x10f87, what: "a planar solid under a ROTATING transform", type: "solid" },
  { handle: 0x11561, what: "planes, a cylinder, circles and lines together", type: "solid" },
  { handle: 0x11387, what: "a planar extruded surface (double-sided)", type: "surface" },
  { handle: 0x10eff, what: "a curved extruded surface", type: "surface" },
];

describe("⛔⛔ witness: the library model, one model of each kind (always runs)", () => {
  const bytes = new Uint8Array(readFileSync(LIBRARY));
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const page = pages.find((p) => p.number === system.sectionMapId)!;
  const sections = readDwgSectionMap(bytes, page.address)!;
  const section = (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
  const header = readDwgHeaderSection(section("AcDb:Header"), "AC1032").section.values;
  const extMin = header.EXTMIN as number[];
  const extMax = header.EXTMAX as number[];
  const records = readDwgAcDs(section("AcDb:AcDsPrototype_1b"))!;

  it("⚠⚠ the data storage section holds 750 records: 749 ACIS models and the thumbnail", () => {
    expect(records).toHaveLength(750);
    const sab = records.filter((r) => readSab(r.data).ok);
    expect(sab).toHaveLength(749);
    // ⚠ Two of them are 427,149 bytes and come through `blob01` pages.
    expect(records.filter((r) => r.data.length === 427_149)).toHaveLength(2);
  });

  it.each(KINDS)("$what ($handle) is placed as a $type inside the reference application's extents", ({ handle, type }) => {
    const model = records.find((r) => r.handle === handle)!;
    expect(model, `no model under handle ${handle.toString(16)}`).toBeDefined();
    const placed = place(model.data, 25.4);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.value.entities.map((e) => e.type)).toEqual([type]);
    const e = placed.value.entities[0]!;
    const faces = (e.type === "solid" ? (e.primitive as { faces?: unknown[] }).faces : (e as { faces?: unknown[] }).faces) ?? [];
    expect(faces.length).toBeGreaterThan(0);
    if (e.type === "solid") {
      const mesh = meshOf(e as SolidEntity);
      expect(signedVolume(mesh)).toBeGreaterThan(0);
      expect((e.primitive as { plan: unknown[] }).plan.length).toBeGreaterThan(0);
      const b = bounds(mesh);
      for (let k = 0; k < 3; k++) {
        expect(b.lo[k]).toBeGreaterThanOrEqual(extMin[k]! - 1e-6);
        expect(b.hi[k]).toBeLessThanOrEqual(extMax[k]! + 1e-6);
      }
    }
  });

  it("⚠⚠ the sphere is the sphere its model states — 4/3πr³ for r = 120, at z 120…360", () => {
    const placed = place(records.find((r) => r.handle === 0x11665)!.data, 25.4);
    if (!placed.ok) throw new Error(placed.refusal);
    const mesh = meshOf(solidsOf(placed.value.entities)[0]!);
    const v = signedVolume(mesh);
    expect(v).toBeGreaterThan(0.98 * (4 / 3) * Math.PI * 120 ** 3);
    expect(v).toBeLessThanOrEqual((4 / 3) * Math.PI * 120 ** 3);
    const b = bounds(mesh);
    expect(b.lo[2]).toBeGreaterThan(119);
    expect(b.hi[2]).toBeLessThan(361);
  });
});

describe("⛔ a drawing with no solid does not ask for the kernel", () => {
  it("dwgHoldsAcisModels is false for bytes that are not a drawing at all", () => {
    expect(dwgHoldsAcisModels(new Uint8Array(64))).toBe(false);
  });
});
