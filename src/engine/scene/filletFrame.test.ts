import { describe, expect, it } from "vitest";
import { filletSolidMesh, fromKernelFrame, kernelFrameShift } from "./fillet";
import { profilePoint, solidFaces, type SolidPrimitive } from "./solid";

/**
 * §16.13: a filleted body lands where its source was — every kind FILLET takes.
 *
 * ⚠⚠ **Volume and area cannot see a body in the wrong place**: a rigid motion
 * keeps both. Until 2026-10-03 a filleted wedge sat (L/2, W/2) off its source
 * and a filleted revolution stood on end, and every volume in `fillet.test.ts`
 * passed. So the bounding boxes are compared, kind by kind, in Draft's frame —
 * the frame of Draft's own `solidFaces`, which is what the drafter saw before.
 *
 * ⚠ **The allowance is per kind, and DERIVED, not tuned.** Rounding an edge of
 * dihedral angle θ pulls the body in by r/sin(θ/2) − r at most; the bound here
 * is r/sin(θ/2) — one r more, for the corner blends — with θ the solid's
 * SHARPEST edge. *"The source minus the radius"* is not enough and was not the
 * test: the wedge's thin end is 26.6° and recedes 3.24 r. Measured shrinks, in
 * r, identical at r = 1 and r = 0.25 (proportional, so the bound travels): box
 * 0, cylinder 0, cones 0.48 and 0.62, wedge 3.24, pentagonal frustum 0.84,
 * square pyramid 1.48, extrusion 0.32, revolutions 0. A body moved by L/2, or
 * turned on end, misses by far more than any of them.
 */

const deg = (d: number) => (d * Math.PI) / 180;
const rev = (pts: [number, number][]): SolidPrimitive =>
  ({
    kind: "revolution",
    profileId: "p",
    section: pts.map(([t, r]) => profilePoint({ alongAxis: t, outFromAxis: r })),
  }) as SolidPrimitive;

const CASES: { p: SolidPrimitive; sharpest: number; why: string }[] = [
  { p: { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive, sharpest: deg(90), why: "right angles" },
  { p: { kind: "cylinder", radius: 6, height: 10 } as SolidPrimitive, sharpest: deg(90), why: "its rims" },
  { p: { kind: "cone", radius: 10, topRadius: 2, height: 20 } as SolidPrimitive, sharpest: Math.atan2(20, 8), why: "its base rim" },
  { p: { kind: "cone", radius: 10, topRadius: 0, height: 20 } as SolidPrimitive, sharpest: Math.atan2(20, 10), why: "its base rim" },
  { p: { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive, sharpest: Math.atan2(20, 40), why: "the thin end" },
  {
    p: { kind: "pyramid", sides: 5, radius: 10, topRadius: 4, height: 12 } as SolidPrimitive,
    // The base edges: the apothem shrinks by 6·cos 36° over the height of 12.
    sharpest: Math.atan2(12, 6 * Math.cos(deg(36))),
    why: "its base edges",
  },
  {
    p: { kind: "pyramid", sides: 4, radius: 10, topRadius: 0, height: 12 } as SolidPrimitive,
    sharpest: Math.atan2(12, 10 * Math.cos(deg(45))),
    why: "its base edges",
  },
  {
    p: {
      kind: "extrusion",
      profileId: "p",
      loop: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 12, y: 6 },
        { x: 0, y: 8 },
      ],
      height: 5,
    } as SolidPrimitive,
    // The profile's sharpest corner, at (0, 8): between (12, −2) and (0, −8).
    sharpest: Math.acos(16 / (Math.hypot(12, 2) * 8)),
    why: "a profile corner",
  },
  // A solid section from the axis out: Draft lays its axis along local +X.
  { p: rev([[2, 0], [12, 0], [12, 5], [2, 5]]), sharpest: deg(90), why: "its rims" },
  // A tube: off the axis, so the hole is a frame check as well.
  { p: rev([[0, 3], [10, 3], [10, 6], [0, 6]]), sharpest: deg(90), why: "its rims" },
];

type Box = [number, number, number, number, number, number];
const bounds = (pts: readonly { x: number; y: number; z: number }[]): Box => [
  Math.min(...pts.map((q) => q.x)),
  Math.max(...pts.map((q) => q.x)),
  Math.min(...pts.map((q) => q.y)),
  Math.max(...pts.map((q) => q.y)),
  Math.min(...pts.map((q) => q.z)),
  Math.max(...pts.map((q) => q.z)),
];
const vertices = (verts: readonly number[]) => {
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < verts.length; i += 3) out.push({ x: verts[i], y: verts[i + 1], z: verts[i + 2] });
  return out;
};

/**
 * `got` lies inside `src`, and within `allow` of every side of it — and so is
 * centred on it to within `allow / 2`, which is asserted as well so a failure
 * reads as the defect it is. Exported in spirit: the command test repeats it.
 */
function expectLandsOn(got: Box, src: Box, allow: number, slack: number): void {
  for (let i = 0; i < 6; i++) {
    const inward = i % 2 === 0 ? got[i] - src[i] : src[i] - got[i];
    expect(inward, `side ${i}: ${got[i]} against ${src[i]}`).toBeGreaterThanOrEqual(-slack);
    expect(inward, `side ${i}: ${got[i]} against ${src[i]}`).toBeLessThanOrEqual(allow);
  }
  for (const a of [0, 2, 4]) {
    const off = Math.abs((got[a] + got[a + 1]) / 2 - (src[a] + src[a + 1]) / 2);
    expect(off, `centre, axis ${a / 2}`).toBeLessThanOrEqual(allow / 2);
  }
}

describe("§16.13 a filleted body lands where its source was — every kind", () => {
  for (const r of [1, 0.25]) {
    for (const { p, sharpest, why } of CASES) {
      it(`${p.kind} ${JSON.stringify(p).slice(16, 56)}…, r = ${r}: inside it, within r/sin(θ/2) of each side (${why})`, () => {
        const src = bounds(solidFaces({ x: 0, y: 0 }, 0, 0, p, 1e-4).flat());
        const out = filletSolidMesh(p, r);
        if (!out.ok) throw new Error(`refused: ${out.refusal.key}`);
        // Outward slack: the kernel's vertices sit ON the true surface and
        // Draft's faces are a polygon within 1e-4 of it — relative to the size.
        const slack = 1e-4 * Math.max(src[1] - src[0], src[3] - src[2], src[5] - src[4]);
        expectLandsOn(bounds(vertices(out.mesh.verts)), src, r / Math.sin(sharpest / 2), slack);
      });
    }
  }
});

describe("§16.13 the frame map, by itself", () => {
  it("⚠ moves only the wedge, and by half its length and width", () => {
    const wedge = { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive;
    expect(kernelFrameShift(wedge)).toEqual({ x: -20, y: -15, z: 0 });
    expect(fromKernelFrame(wedge, { x: 0, y: 0, z: 0 })).toEqual({ x: -20, y: -15, z: 0 });
    for (const p of CASES.map((c) => c.p).filter((q) => q.kind !== "wedge" && q.kind !== "revolution")) {
      expect(fromKernelFrame(p, { x: 1, y: 2, z: 3 })).toEqual({ x: 1, y: 2, z: 3 });
    }
  });

  it("⚠⚠ turns a revolution's axis from the kernel's +Z onto Draft's local +X, θ = 0 onto +Y", () => {
    const p = CASES.find((c) => c.p.kind === "revolution")!.p;
    // The kernel's axial z is Draft's t, along local +X.
    expect(fromKernelFrame(p, { x: 0, y: 0, z: 7 })).toEqual({ x: 7, y: 0, z: 0 });
    // The kernel's θ = 0 radial (+x) is Draft's `ref`, local +Y.
    expect(fromKernelFrame(p, { x: 5, y: 0, z: 0 })).toEqual({ x: 0, y: 5, z: 0 });
    // And its +y is Draft's bitangent, +Z: a PROPER rotation, so the winding
    // and the volume's sign survive. A reflection would put this at −Z.
    expect(fromKernelFrame(p, { x: 0, y: 5, z: 0 })).toEqual({ x: 0, y: 0, z: 5 });
  });
});
