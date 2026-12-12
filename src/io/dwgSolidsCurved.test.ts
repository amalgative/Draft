import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { readSab, type AcisModel, type AcisRecord } from "./acisSab";
import { acisToStep, TORUS_TRIANGLES } from "./acisBrep";
import { acisModelEntities, closesOutward } from "./dwgSolids";
import { readStepOnce } from "./stepSurfaces";
import { readDwgAcDs } from "./convert/dwgAcDs";
import { assembleDwgSection, readDwgPageMap, readDwgSectionMap, readDwgSystemHeader } from "./convert/dwg";
import { signedVolume } from "./threeDmBrep";
import { loadKernel } from "../engine/scene/boolean";
import type { Entity } from "../engine/scene/entity";
import {
  frustum,
  planeFields,
  pointedCone,
  ringSolid,
  slantedColumn,
  torusFields,
  tube,
  wholeTorus,
} from "./__fixtures__/acisSab";

/**
 * ⛔⛔ CURVED SOLIDS FROM A DWG OR DXF — cones, tori and ellipses, and the
 * cylinder whose normal points at its axis.
 *
 * ## ⚠⚠ What is witnessed and what is not
 *
 * - **A cylinder with a NEGATIVE cosine** — WITNESSED: two walls in the
 *   library model (3DSOLIDs `30C98`, `30CA4`), refused until 2026-10-02 as
 *   "true cones". Held below on the committed 2018 save.
 * - **A true cone, a torus, an ellipse that is not a circle** — NOT
 *   witnessed: no file here holds one. Each is read so that a wrong reading
 *   REFUSES rather than places: the face's own vertices must lie on the
 *   surface written (and decide which way a cone opens), and a body holding
 *   one must mesh consistently oriented and positive (`closesOutward`).
 *
 * ## ⚠⚠ The oracles are the SHAPES
 *
 * A frustum's volume is πh(r0² + r0·r1 + r1²)/3, a torus's 2π²Rr², a tube's
 * π(R² − r²)h; a point's distance from a cone or torus is computed here from
 * the fixture's own dimensions, never from what the reader returned. Deviation
 * is checked by REFINEMENT, not against one threshold: as the tolerance
 * halves, the worst distance must fall and stay within each tolerance.
 */

beforeAll(async () => {
  await loadKernel();
}, 120_000);

let n = 0;
const id = () => `c${++n}`;
const sabModel = (bytes: Uint8Array): AcisModel => {
  const r = readSab(bytes);
  if (!r.ok) throw new Error("fixture did not read");
  return r.value;
};
const place = (x: Uint8Array | AcisModel) => acisModelEntities(x instanceof Uint8Array ? sabModel(x) : x, "", "L", id, 1);
type Mesh = { verts: number[]; tris: number[] };
const meshOf = (e: Entity): Mesh => (e as unknown as { primitive: { mesh: Mesh } }).primitive.mesh;
const facesOf = (e: Entity): { surface: { kind: string }; mesh: Mesh }[] =>
  (e as unknown as { primitive: { faces: { surface: { kind: string }; mesh: Mesh }[] } }).primitive.faces;

/** Every vertex and every triangle's centroid of a mesh — the centroid is where a chord sags most. */
function samples(m: Mesh): [number, number, number][] {
  const out: [number, number, number][] = [];
  const v = (i: number): [number, number, number] => [m.verts[3 * i]!, m.verts[3 * i + 1]!, m.verts[3 * i + 2]!];
  for (let i = 0; i < m.verts.length / 3; i++) out.push(v(i));
  for (let t = 0; t + 2 < m.tris.length; t += 3) {
    const [a, b, c] = [v(m.tris[t]!), v(m.tris[t + 1]!), v(m.tris[t + 2]!)];
    out.push([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]);
  }
  return out;
}

/** Distance from the frustum's side about +z: radius r0 at z 0, r1 at z h. */
const coneDistance = (r0: number, r1: number, h: number) => (p: [number, number, number]) =>
  Math.abs(h * (Math.hypot(p[0], p[1]) - r0) - (r1 - r0) * p[2]) / Math.hypot(h, r1 - r0);
/** Distance from a torus about +z through `c`. */
const torusDistance = (c: [number, number, number], R: number, r: number) => (p: [number, number, number]) =>
  Math.abs(Math.hypot(Math.hypot(p[0] - c[0], p[1] - c[1]) - R, p[2] - c[2]) - r);

/** The worst distance of the curved face's mesh from its analytic surface, meshed at `chord`. */
function worstAt(bytes: Uint8Array, chord: number, kind: string, distance: (p: [number, number, number]) => number): number {
  const step = acisToStep(sabModel(bytes));
  if (!step.ok) throw new Error(`refused: ${JSON.stringify(step.refusal)}`);
  const read = readStepOnce(step.value.text, "", chord);
  if (!read?.ok) throw new Error("did not read");
  const face = read.value.faces.faces.find((f) => (f.surface as { kind: string }).kind === kind);
  if (!face) throw new Error(`no ${kind} face`);
  return Math.max(...samples(face.mesh).map(distance));
}

describe("⛔⛔ witness: the two walls whose inner cylinder's normal points at its axis (always runs)", () => {
  const bytes = new Uint8Array(readFileSync("fixtures/dwg/library-final-model-AC1032.dwg"));
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const page = pages.find((p) => p.number === system.sectionMapId)!;
  const sections = readDwgSectionMap(bytes, page.address)!;
  const records = readDwgAcDs(
    assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:AcDsPrototype_1b")!)!,
  )!;
  const wall = (handle: number) => sabModel(records.find((r) => r.handle === handle)!.data);

  it.each([0x30c98, 0x30ca4])("%s is placed, closed the right way out, with a positive volume", (handle) => {
    const placed = acisModelEntities(wall(handle), "", "L", id, 25.4);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const m = meshOf(placed.value.entities[0]!);
    expect(closesOutward(m)).toBe(true);
    expect(signedVolume(m)).toBeGreaterThan(0);
  });

  it.each([0x30c98, 0x30ca4])("⚠ the control, %s: with the cosine read as +1, the inner face points INTO the wall", (handle) => {
    // The same model with every cylinder's cosine forced positive, in memory —
    // the reading before 2026-10-02 would have had to place it this way.
    const m = wall(handle);
    const forced: AcisModel = {
      ...m,
      records: m.records.map((r): AcisRecord => {
        if (r.type !== "cone-surface") return r;
        // centre, axis, major, ratio, two infinite ends, sin, cos.
        const f = [...r.fields];
        const cos = f[10];
        if (cos?.t === "double" && cos.v < 0) f[10] = { t: "double", v: -cos.v };
        return { ...r, fields: f };
      }),
    };
    const step = acisToStep(forced);
    expect(step.ok).toBe(true);
    if (!step.ok) return;
    const read = readStepOnce(step.value.text, "", 0.5)!;
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(closesOutward(read.value.bodies.solids[0]!.mesh)).toBe(false);
  });
});

describe("⛔ a tube: the negative cosine, by its volume", () => {
  it("π(R² − r²)h, closed outward", () => {
    const placed = place(tube(84, 60, 48));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const m = meshOf(placed.value.entities[0]!);
    expect(closesOutward(m)).toBe(true);
    const v = signedVolume(m);
    const exact = Math.PI * (84 ** 2 - 60 ** 2) * 48;
    expect(Math.abs(v - exact) / exact).toBeLessThan(0.02);
  });
});

describe("⛔⛔ a true cone (frustum): placed as its shape, whichever way its record is stated", () => {
  const r0 = 30;
  const r1 = 12;
  const h = 40;
  const exact = (Math.PI * h * (r0 * r0 + r0 * r1 + r1 * r1)) / 3;
  const combos = [
    ["stated from the base, sine +", { base: "bottom-up", sinSign: 1 }],
    ["stated from the base, sine −", { base: "bottom-up", sinSign: -1 }],
    ["stated from the top, sine +", { base: "top-down", sinSign: 1 }],
    ["stated from the top, sine −", { base: "top-down", sinSign: -1 }],
  ] as const;

  it.each(combos)("%s: its volume, closed outward", (_what, opts) => {
    const placed = place(frustum(r0, r1, h, opts));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const m = meshOf(placed.value.entities[0]!);
    expect(closesOutward(m)).toBe(true);
    expect(Math.abs(signedVolume(m) - exact) / exact).toBeLessThan(0.02);
    const kinds = facesOf(placed.value.entities[0]!).map((f) => f.surface.kind).sort();
    expect(kinds).toEqual(["cone", "plane", "plane"]);
  });

  it("⚠⚠ REFINEMENT: as the chord halves, the cone's worst distance falls, and stays inside each chord", () => {
    const d = coneDistance(r0, r1, h);
    const chords = [0.4, 0.2, 0.1, 0.05];
    const worst = chords.map((c) => worstAt(frustum(r0, r1, h), c, "cone", d));
    for (let i = 0; i < chords.length; i++) expect(worst[i]).toBeLessThanOrEqual(chords[i]! * (1 + 1e-9));
    for (let i = 1; i < chords.length; i++) expect(worst[i]).toBeLessThan(worst[i - 1]!);
  });

  it("⚠ a pointed cone — every vertex on its base, so which way it opens is not in the face — is REFUSED", () => {
    expect(place(pointedCone(10, 20))).toEqual({ ok: false, refusal: "surfaces" });
  });

  it("⚠ a frustum whose top circle is on NEITHER cone its record allows is refused", () => {
    // Top radius 12 stated, but a half-angle for top radius 20.
    const bytes = ringSolidFrustumWithAngleOf(30, 12, 20, 40);
    expect(place(bytes)).toEqual({ ok: false, refusal: "surfaces" });
  });
});

describe("⛔⛔ a torus", () => {
  const c: [number, number, number] = [100, -50, 7];
  const R = 20;
  const r = 4;
  const exact = 2 * Math.PI ** 2 * R * r * r;

  it.each([
    ["minor radius positive, face forward", false],
    ["minor radius NEGATIVE, face reversed — the same solid", true],
  ])("%s: 2π²Rr², closed outward", (_what, inward) => {
    const placed = place(wholeTorus(c, R, r, { inward }));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const m = meshOf(placed.value.entities[0]!);
    expect(closesOutward(m)).toBe(true);
    expect(Math.abs(signedVolume(m) - exact) / exact).toBeLessThan(0.02);
  });

  it("⚠⚠ REFINEMENT: as the chord halves, the torus's worst distance falls, and stays inside each chord", () => {
    const d = torusDistance(c, R, r);
    const chords = [0.2, 0.1, 0.05, 0.025];
    const worst = chords.map((ch) => worstAt(wholeTorus(c, R, r), ch, "torus", d));
    for (let i = 0; i < chords.length; i++) expect(worst[i]).toBeLessThanOrEqual(chords[i]! * (1 + 1e-9));
    for (let i = 1; i < chords.length; i++) expect(worst[i]).toBeLessThan(worst[i - 1]!);
  });

  it("⛔ the control: stated inside out (minor positive, face reversed), it is REFUSED, never placed inside out", () => {
    const bytes = ringSolid({
      curves: [],
      faces: [{ surface: { type: "torus-surface", fields: torusFields(c, [0, 0, 1], R, r, [1, 0, 0]) }, loops: [], reversed: true }],
    });
    expect(place(bytes)).toEqual({ ok: false, refusal: "surfaces" });
  });

  it("⚠ a torus face whose rim is NOT on the tube is refused as a surface, before the kernel sees it", () => {
    // A rim circle 3 outside the torus's outer equator — its vertex is off the tube.
    const rim = R + r + 3;
    const bytes = ringSolid({
      curves: [{ centre: c, normal: [0, 0, 1], major: [rim, 0, 0], ratio: 1, vertex: [c[0] + rim, c[1], c[2]] }],
      faces: [
        { surface: { type: "torus-surface", fields: torusFields(c, [0, 0, 1], R, r, [1, 0, 0]) }, loops: [[0, false]] },
        { surface: { type: "plane-surface", fields: planeFields(c, [0, 0, -1], [1, 0, 0]) }, loops: [[0, true]] },
      ],
    });
    expect(place(bytes)).toEqual({ ok: false, refusal: "surfaces" });
  });

  it("⚠ major and minor read the other way round — a tube wider than its ring — is refused", () => {
    expect(place(wholeTorus(c, 4, 20))).toEqual({ ok: false, refusal: "surfaces" });
  });

  it.each([
    [10_000, 1],
    [1_000, 1],
    [100, 0.5],
  ])("⛔⛔ a thin, wide ring (%s by %s) is BOUNDED: no more than TORUS_TRIANGLES", (ring, tubeR) => {
    // Ring 10,000, tube 1. MEASURED 2026-10-02: the kernel meshes a whole torus
    // on a SQUARE grid, sized by the ring, so a chord sized by the tube gave
    // 2,000,000 triangles and took 70 s. The bound now assumes that grid.
    const placed = place(wholeTorus([0, 0, 0], ring, tubeR));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.value.triangles).toBeLessThanOrEqual(TORUS_TRIANGLES * 1.1);
    expect(placed.value.triangles).toBeGreaterThan(TORUS_TRIANGLES / 10);
  });
});

describe("⛔ an ellipse that is not a circle: a column cut at a slant", () => {
  const r = 10;
  const h = 30;
  const theta = Math.PI / 6;
  it("πr²h (the slant is symmetric about the centre), closed outward", () => {
    const placed = place(slantedColumn(r, h, theta));
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const m = meshOf(placed.value.entities[0]!);
    expect(closesOutward(m)).toBe(true);
    const exact = Math.PI * r * r * h;
    expect(Math.abs(signedVolume(m) - exact) / exact).toBeLessThan(0.02);
  });

  it("⚠ an ellipse whose vertex is not on it is refused as a curve", () => {
    // The rim's major axis stated 10% long: its vertex, at the end of the true
    // major axis, is then inside the ellipse, not on it.
    const bytes = slantedColumnWithMajorScaled(r, h, theta, 1.1);
    expect(place(bytes)).toEqual({ ok: false, refusal: "curves" });
  });
});

/** A frustum r0 → r1 over h whose cone record states the half-angle of r0 → `rAngle`. */
function ringSolidFrustumWithAngleOf(r0: number, r1: number, rAngle: number, h: number): AcisModel {
  const good = frustum(r0, r1, h);
  const m = sabModel(good);
  const slant = Math.hypot(rAngle - r0, h);
  return rewrite(m, "cone-surface", (f) => {
    f[9] = { t: "double", v: Math.abs(rAngle - r0) / slant };
    f[10] = { t: "double", v: h / slant };
  });
}

/** The slanted column with the rim's major axis scaled by `k`. */
function slantedColumnWithMajorScaled(r: number, h: number, theta: number, k: number): AcisModel {
  const m = sabModel(slantedColumn(r, h, theta));
  let seen = 0;
  return rewrite(m, "ellipse-curve", (f) => {
    // The second ellipse record is the slanted rim.
    const major = f[5];
    if (seen++ === 1 && major?.t === "vector") f[5] = { t: "vector", v: [major.v[0] * k, major.v[1] * k, major.v[2] * k] };
  });
}

/** The model with one record type's fields edited in memory. */
function rewrite(m: AcisModel, type: string, edit: (f: AcisRecord["fields"][number][]) => void): AcisModel {
  return {
    ...m,
    records: m.records.map((r) => {
      if (r.type !== type) return r;
      const f = [...r.fields];
      edit(f);
      return { ...r, fields: f };
    }),
  };
}
