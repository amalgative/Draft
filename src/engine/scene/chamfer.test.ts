import { describe, expect, it } from "vitest";
import {
  chamferSolidMesh,
  chamferTopology,
  edgeAtPoint,
  edgeInWorld,
  edgesOfChamferFace,
  facesOfChamferEdge,
  kernelChamfersRoundEdges,
  kernelFrameShift,
  mapChamferRefusal,
  meshVolume,
  mirroredChamferSelection,
  ROUND_SECTORS,
  type ChamferRefusal,
  type ChamferTopology,
} from "./chamfer";
import { solidFaces, type SolidPrimitive } from "./solid";
import { DEFAULT_APPEARANCE, type SolidEntity } from "./entity";
import { filletSolidMesh } from "./fillet";
import { runUnless } from "../../testing/privateFixtures";
import { KERNEL_CHAMFERS_ROUND_EDGES, NEEDS_FLAT_ONLY_KERNEL, NEEDS_ROUND_EDGES } from "../../testing/roundEdgeKernel";
// The installed kernel's chamfer, as TEXT: resolved like any import, so it is the kernel
// this suite runs against wherever `node_modules` lives.
import KERNEL_CHAMFER_SOURCE from "@amalgative/geometry-kernel/src/fillet/chamferMesh.ts?raw";

/**
 * §16.13's CHAMFER on a solid, through the kernel's `chamferMesh`.
 *
 * ⚠⚠ **Every volume below is checked against a HAND calculation**, not against
 * the kernel's own answer — a check that read the kernel twice would agree with
 * any bevel it made. And each one is chosen so that SWAPPING the two distances
 * changes the answer: a box edge's removed prism `d1·d2/2·L` is symmetric in
 * the two, so it cannot see the base/other order, and the cases that can are
 * the point of this file.
 */

const box = (length: number, width: number, height: number): SolidPrimitive =>
  ({ kind: "box", length, width, height }) as SolidPrimitive;

const ok = <T,>(r: { ok: true; value: T } | { ok: false; refusal: ChamferRefusal }): T => {
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.refusal)}`);
  return r.value;
};

const refusalOf = (r: { ok: boolean; refusal?: ChamferRefusal }): ChamferRefusal | undefined => r.refusal;

/** Every undirected edge of a mesh used by exactly two triangles: closed. */
function closed(m: { tris: number[] }): boolean {
  const n = new Map<string, number>();
  for (let t = 0; t < m.tris.length; t += 3) {
    for (let i = 0; i < 3; i++) {
      const a = m.tris[t + i];
      const b = m.tris[t + ((i + 1) % 3)];
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      n.set(k, (n.get(k) ?? 0) + 1);
    }
  }
  return [...n.values()].every((c) => c === 2);
}

const vertexSet = (verts: number[]): Set<string> => {
  const r = (x: number) => (Math.round(x * 1e6) / 1e6 + 0).toString();
  const s = new Set<string>();
  for (let i = 0; i < verts.length; i += 3) s.add(`${r(verts[i])},${r(verts[i + 1])},${r(verts[i + 2])}`);
  return s;
};

describe("the kernel's bodies sit in Draft's frame", () => {
  /**
   * ⚠⚠ The kernel builds a wedge from its CORNER and Draft from its centre. A
   * chamfered wedge that landed (L/2, W/2) away from its source would pass every
   * volume test below, so the corner SETS are compared, kind by kind.
   */
  const KINDS: SolidPrimitive[] = [
    box(40, 30, 20),
    { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive,
    { kind: "pyramid", sides: 5, radius: 10, topRadius: 4, height: 12 } as SolidPrimitive,
    { kind: "pyramid", sides: 4, radius: 10, topRadius: 0, height: 12 } as SolidPrimitive,
    {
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
  ];
  for (const p of KINDS) {
    it(`${p.kind}: the tagged corners are Draft's own corners`, () => {
      const topo = ok(chamferTopology(p));
      const draft = new Set<string>();
      for (const f of solidFaces({ x: 0, y: 0 }, 0, 0, p, 0.01)) {
        for (const q of f) draft.add(`${q.x},${q.y},${q.z}`);
      }
      const r = (x: number) => Math.round(x * 1e6) / 1e6 + 0;
      const norm = (s: Iterable<string>) =>
        new Set([...s].map((k) => k.split(",").map((v) => r(Number(v))).join(",")));
      const kernel = norm(topo.positions.map((q) => `${q.x},${q.y},${q.z}`));
      expect(kernel).toEqual(norm(draft));
    });
  }

  it("⚠ the wedge is the only kind moved, and by half its length and width", () => {
    expect(kernelFrameShift({ kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive)).toEqual({
      x: -20,
      y: -15,
      z: 0,
    });
    expect(kernelFrameShift(box(40, 30, 20))).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe("volumes against hand calculations", () => {
  it("box: one edge removes d1·d2/2·L", () => {
    // Edge +x+z runs along Y, so its length is the WIDTH.
    const made = ok(chamferSolidMesh(box(40, 30, 20), "+z", ["+x+z"], 3, 5));
    expect(made.volume).toBeCloseTo(40 * 30 * 20 - (3 * 5) / 2 * 30, 9);
    expect(closed(made.mesh)).toBe(true);
  });

  it("⚠⚠ box: dBase is measured ACROSS THE BASE FACE and dOther across the other", () => {
    // The volume above is symmetric in the two distances and cannot see them
    // swapped. The CORNERS can: on the top (+z, the base) the bevel starts 3 in
    // from x = 20, and on the +x face it starts 5 down from z = 20.
    const made = ok(chamferSolidMesh(box(40, 30, 20), "+z", ["+x+z"], 3, 5));
    const v = vertexSet(made.mesh.verts);
    expect(v.has("17,15,20")).toBe(true);
    expect(v.has("20,15,15")).toBe(true);
    expect(v.has("20,15,17")).toBe(false);
  });

  it("⚠ box: base +x instead of +z puts the distances on the other faces", () => {
    const made = ok(chamferSolidMesh(box(40, 30, 20), "+x", ["+x+z"], 3, 5));
    const v = vertexSet(made.mesh.verts);
    expect(v.has("20,15,17")).toBe(true);
    expect(v.has("15,15,20")).toBe(true);
  });

  it("box: a Loop of the top removes a·b·(L+W) − 4a²b/3 — asymmetric in a and b", () => {
    // At depth u below the top the horizontal inset is a(1 − u/b), so the
    // removed volume is ∫₀ᵇ [LW − (L − 2w)(W − 2w)] du with w = a(1 − u/b).
    const [L, W, a, b] = [40, 30, 3, 5];
    const expected = a * b * (L + W) - (4 * a * a * b) / 3; // 990
    const made = ok(chamferSolidMesh(box(L, W, 20), "+z", "loop", a, b));
    expect(made.volume).toBeCloseTo(L * W * 20 - expected, 9);
    // And swapped it is a different body — the reason this case exists.
    const swapped = ok(chamferSolidMesh(box(L, W, 20), "+z", "loop", b, a));
    expect(swapped.volume).toBeCloseTo(L * W * 20 - (a * b * (L + W) - (4 * b * b * a) / 3), 9);
    expect(Math.abs(made.volume - swapped.volume)).toBeGreaterThan(1);
  });

  it("wedge: the upright edge at the high end, clipped by the slope", () => {
    // Edge -x|-y is vertical, at the wedge's tall end. Its bevel is a prism of
    // cross-section a·b/2 (a along the length, b along the width) whose top is
    // the slope z = H(1 − x/L) — so the removed volume is H·(a·b/2)·(1 − x̄/L)
    // with the triangle's centroid x̄ = a/3. Base -x: dBase lies across the -x
    // face, i.e. along the WIDTH, so b = dBase and a = dOther.
    const [L, W, H, dBase, dOther] = [40, 30, 20, 4, 6];
    const wedge = { kind: "wedge", length: L, width: W, height: H } as SolidPrimitive;
    const full = (L * W * H) / 2;
    const removed = (a: number, b: number) => H * ((a * b) / 2) * (1 - a / (3 * L));
    const made = ok(chamferSolidMesh(wedge, "-x", ["-x|-y"], dBase, dOther));
    expect(made.volume).toBeCloseTo(full - removed(dOther, dBase), 9); // 228 removed
    expect(closed(made.mesh)).toBe(true);
    // ⚠ Swapped, 232 would be removed: the order is visible in the volume.
    expect(Math.abs(removed(dOther, dBase) - removed(dBase, dOther))).toBeGreaterThan(3);
  });

  it("wedge: the bevelled body stays where the wedge was (centred, not cornered)", () => {
    const wedge = { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive;
    const made = ok(chamferSolidMesh(wedge, "-x", ["-x|-y"], 4, 6));
    const xs = made.mesh.verts.filter((_, i) => i % 3 === 0);
    const ys = made.mesh.verts.filter((_, i) => i % 3 === 1);
    expect(Math.min(...xs)).toBeCloseTo(-20, 9);
    expect(Math.max(...xs)).toBeCloseTo(20, 9);
    expect(Math.min(...ys)).toBeCloseTo(-15, 9);
    expect(Math.max(...ys)).toBeCloseTo(15, 9);
  });

  it("pyramid (a hexagonal prism, top radius = radius): a base edge, ends cut by the 120° neighbours", () => {
    // Base edge base|s0 has length s = R. The bevel's cross-section has legs
    // dBase (across the base) and dOther (up the upright side); at depth y
    // across the base the neighbouring sides, at 60° to the edge, have widened
    // it to s + 2y/√3. So removed = ∫₀^dBase dOther(1 − y/dBase)(s + 2y/√3) dy
    //                              = dOther·dBase·s/2 + dOther·dBase²/(3√3).
    const [R, H, dBase, dOther] = [10, 12, 2, 3];
    const p = { kind: "pyramid", sides: 6, radius: R, topRadius: R, height: H } as SolidPrimitive;
    const full = ((3 * Math.sqrt(3)) / 2) * R * R * H;
    const removed = (b: number, o: number) => (o * b * R) / 2 + (o * b * b) / (3 * Math.sqrt(3));
    const made = ok(chamferSolidMesh(p, "base", ["base|s0"], dBase, dOther));
    expect(made.volume).toBeCloseTo(full - removed(dBase, dOther), 9);
    expect(closed(made.mesh)).toBe(true);
    expect(Math.abs(removed(dBase, dOther) - removed(dOther, dBase))).toBeGreaterThan(0.3);
  });

  it("frustum: a Loop of the base, sliced by hand — the bevelled square at each height", () => {
    // A square frustum (circumradius a at the base, b at the top, height h) has
    // a square section of apothem side(z) = m0 − (m0 − m1)·z/h. A base Loop's
    // four bevels mitre exactly at the corners, so below the bevel's top the
    // section is still a square, of apothem bevel(z) — the line through the
    // base setback (m0 − dBase, 0) and the side setback dOther up the slant,
    // (m0 − dOther·cosθ, dOther·sinθ). Both are LINEAR in z, and for a linear
    // f the integral of the area 4f² over a span L is 4L(f₀² + f₀f₁ + f₁²)/3.
    const [a, b, h] = [10, 6, 8];
    const p = { kind: "pyramid", sides: 4, radius: a, topRadius: b, height: h } as SolidPrimitive;
    const m0 = a / Math.SQRT2;
    const m1 = b / Math.SQRT2;
    const theta = Math.atan2(h, m0 - m1); // the interior angle at a base edge
    const sliced = (dBase: number, dOther: number): number => {
      const z1 = dOther * Math.sin(theta);
      const sideAt = (z: number) => m0 - ((m0 - m1) * z) / h;
      const prism = (L: number, f0: number, f1: number) => (4 * L * (f0 * f0 + f0 * f1 + f1 * f1)) / 3;
      return prism(z1, m0 - dBase, sideAt(z1)) + prism(h - z1, sideAt(z1), m1);
    };
    const made = ok(chamferSolidMesh(p, "base", "loop", 1, 1.5));
    expect(closed(made.mesh)).toBe(true);
    expect(made.volume).toBeCloseTo(sliced(1, 1.5), 9);
    // ⚠ And the order shows: swapped, the body is measurably different.
    expect(Math.abs(sliced(1, 1.5) - sliced(1.5, 1))).toBeGreaterThan(0.5);
  });

  it("convex extrusion: an edge of a rectangular profile removes d1·d2/2·L", () => {
    const p = {
      kind: "extrusion",
      profileId: "p",
      loop: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 8 },
        { x: 0, y: 8 },
      ],
      height: 5,
    } as SolidPrimitive;
    // s0 is the wall from corner 0 to corner 1 — y = 0, 10 long.
    const made = ok(chamferSolidMesh(p, "+z", ["+z|s0"], 1, 2));
    expect(made.volume).toBeCloseTo(10 * 8 * 5 - ((1 * 2) / 2) * 10, 9);
    expect(closed(made.mesh)).toBe(true);
    // ⚠ The base distance is across the top: y = 1 on the top, z = 3 on the wall.
    const v = vertexSet(made.mesh.verts);
    expect(v.has("0,1,5")).toBe(true);
    expect(v.has("0,0,3")).toBe(true);
  });

  it("convex extrusion with a slanted wall: the general profile is exact too", () => {
    // A right trapezoid; wall s1 from (10,0) to (12,6) is not axis-aligned. Its
    // vertical edge with s0 is chamfered with base s0: the removed prism runs
    // the full height with cross-section ½·d1·d2·sin(interior angle).
    const loop = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 12, y: 6 },
      { x: 0, y: 6 },
    ];
    const p = { kind: "extrusion", profileId: "p", loop, height: 5 } as SolidPrimitive;
    const area = 0.5 * Math.abs(loop.reduce((s, q, i) => {
      const r = loop[(i + 1) % loop.length];
      return s + q.x * r.y - r.x * q.y;
    }, 0));
    const interior = Math.PI - Math.atan2(6, 2); // angle at (10,0) inside the profile
    const [d1, d2] = [1, 1.5];
    const made = ok(chamferSolidMesh(p, "s0", ["s0|s1"], d1, d2));
    expect(made.volume).toBeCloseTo(area * 5 - 0.5 * d1 * d2 * Math.sin(interior) * 5, 9);
  });
});

describe("Next and Loop are the kernel's answers", () => {
  it("an edge's two faces are the ones it separates", () => {
    expect([...ok(facesOfChamferEdge(box(40, 30, 20), "+x+z"))].sort()).toEqual(["+x", "+z"]);
  });

  it("a face's Loop is all four of its edges, and chamfering it equals listing them", () => {
    const loop = ok(edgesOfChamferFace(box(40, 30, 20), "+z"));
    expect([...loop].sort()).toEqual(["+x+z", "+y+z", "-x+z", "-y+z"]);
    const a = ok(chamferSolidMesh(box(40, 30, 20), "+z", "loop", 2, 3));
    const b = ok(chamferSolidMesh(box(40, 30, 20), "+z", loop, 2, 3));
    expect(a.volume).toBeCloseTo(b.volume, 12);
  });
});

const ROUND: [string, SolidPrimitive][] = [
  ["cylinder", { kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive],
  ["cone", { kind: "cone", radius: 5, topRadius: 2, height: 10 } as SolidPrimitive],
  ["revolution", { kind: "revolution", profileId: "p", section: [{ t: 0, r: 1 }, { t: 2, r: 1 }, { t: 2, r: 0 }, { t: 0, r: 0 }] } as unknown as SolidPrimitive],
];

/**
 * ⚠ The kernel pinned before the switch to the public one (`83a6704`) refuses every rim
 * as a gap, and Draft maps that refusal — it does not pre-refuse a round kind itself.
 * After the switch this block never runs (`src/testing/roundEdgeKernel.ts`).
 */
runUnless(NEEDS_FLAT_ONLY_KERNEL).describe("the kernel pinned before the switch refuses round edges, in Draft's words", () => {
  for (const [name, p] of ROUND) {
    it(`${name} → chamferSolid.refuse.notPrimitive (the KERNEL's gap, mapped)`, () => {
      expect(refusalOf(chamferTopology(p))?.key).toBe("chamferSolid.refuse.notPrimitive");
    });
  }

  it("⚠ the kind in a gap sentence is DRAFT's name, not the kernel's 'chamfered cylinder'", () => {
    expect(chamferTopology({ kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive)).toMatchObject({
      ok: false,
      refusal: { kind: "cylinder" },
    });
  });
});

describe("every refusal is Draft's, mapped — never the kernel's key", () => {
  const cases: [string, SolidPrimitive, ChamferRefusal["key"]][] = [
    ["sweep (Draft's own gap list)", { kind: "sweep" } as unknown as SolidPrimitive, "chamferSolid.refuse.notPrimitive"],
    ["sphere (no edge, ever)", { kind: "sphere", radius: 5 } as SolidPrimitive, "chamferSolid.refuse.hasNoEdge"],
    ["torus", { kind: "torus", radius: 5, tube: 1 } as unknown as SolidPrimitive, "chamferSolid.refuse.hasNoEdge"],
    ["boolean (a mesh)", { kind: "boolean", op: "union", operandIds: [], mesh: { verts: [], tris: [] }, plan: [] } as unknown as SolidPrimitive, "chamferSolid.refuse.isMesh"],
    ["fillet (a mesh)", { kind: "fillet", sourceId: "a", radius: 1, mesh: { verts: [], tris: [] }, plan: [] } as SolidPrimitive, "chamferSolid.refuse.isMesh"],
    ["chamfer (Draft's kind, still a mesh)", { kind: "chamfer", sourceId: "a", base: "+z", edges: [], dBase: 1, dOther: 1, mesh: { verts: [], tris: [] }, plan: [] } as SolidPrimitive, "chamferSolid.refuse.isMesh"],
    ["a concave extrusion", { kind: "extrusion", profileId: "p", loop: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 }], height: 3 } as SolidPrimitive, "chamferSolid.refuse.concave"],
    ["a tapered extrusion", { kind: "extrusion", profileId: "p", loop: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], height: 3, taper: 0.1 } as SolidPrimitive, "chamferSolid.refuse.notPrimitive"],
  ];
  for (const [name, p, key] of cases) {
    it(`${name} → ${key}`, () => {
      expect(refusalOf(chamferTopology(p))?.key).toBe(key);
    });
  }

  it("an edge off the base face, and a name the body does not have", () => {
    expect(refusalOf(chamferSolidMesh(box(40, 30, 20), "+z", ["-x-z"], 1, 1))?.key).toBe(
      "chamferSolid.refuse.edgeNotOnBase",
    );
    expect(refusalOf(chamferSolidMesh(box(40, 30, 20), "+z", ["nonsense"], 1, 1))?.key).toBe(
      "chamferSolid.refuse.edgeNotOnBase",
    );
  });

  it("an empty selection", () => {
    expect(refusalOf(chamferSolidMesh(box(40, 30, 20), "+z", [], 1, 1))?.key).toBe("chamferSolid.refuse.noEdge");
  });

  it("a bevel that would cut a face away, with BOTH distances", () => {
    const r = refusalOf(chamferSolidMesh(box(40, 30, 20), "+z", ["+x+z"], 45, 5));
    expect(r).toEqual({ key: "chamferSolid.refuse.tooLarge", dBase: 45, dOther: 5 });
  });

  it("a distance that is not positive, Draft's check first and the kernel's mapped behind it", () => {
    expect(refusalOf(chamferSolidMesh(box(4, 3, 2), "+z", ["+x+z"], 0, 1))?.key).toBe(
      "chamferSolid.refuse.distanceNotPositive",
    );
    expect(mapChamferRefusal({ key: "geometry.refuse.filletRadiusNotPositive" }, box(4, 3, 2)).key).toBe(
      "chamferSolid.refuse.distanceNotPositive",
    );
  });

  it("⚠ each kernel key lands on its OWN sentence — the table is not a passthrough", () => {
    const p = box(4, 3, 2);
    const table: [string, ChamferRefusal["key"]][] = [
      ["geometry.refuse.filletSolidIsMesh", "chamferSolid.refuse.isMesh"],
      ["geometry.refuse.filletSolidNotPrimitive", "chamferSolid.refuse.notPrimitive"],
      ["geometry.refuse.filletSolidHasNoEdge", "chamferSolid.refuse.hasNoEdge"],
      ["geometry.refuse.filletSolidUnknownKind", "chamferSolid.refuse.unknownKind"],
      ["geometry.refuse.filletConcaveEdgeUnsupported", "chamferSolid.refuse.concave"],
      ["geometry.refuse.filletEdgeNotFound", "chamferSolid.refuse.edgeNotOnBase"],
      ["geometry.refuse.filletEdgeNotSelected", "chamferSolid.refuse.noEdge"],
      ["geometry.refuse.filletWouldSelfIntersect", "chamferSolid.refuse.tooLarge"],
      ["geometry.refuse.filletRadiusNotPositive", "chamferSolid.refuse.distanceNotPositive"],
    ];
    // ⚠ With distances: `tooLarge` quotes them, and without any it cannot be said.
    const d = { dBase: 1, dOther: 2 };
    for (const [kernel, draft] of table) expect(mapChamferRefusal({ key: kernel }, p, d).key).toBe(draft);
  });

  it("⚠ an UNMAPPED kernel key is drift, reported as unknownKind with Draft's kind", () => {
    expect(mapChamferRefusal({ key: "geometry.refuse.somethingNew" }, box(4, 3, 2))).toEqual({
      key: "chamferSolid.refuse.unknownKind",
      kind: "box",
    });
  });

  it("⚠ the kernel's ONE concave key is two sentences: an extrusion's profile, a revolution's rim", () => {
    const rev = ROUND[2]![1];
    expect(mapChamferRefusal({ key: "geometry.refuse.filletConcaveEdgeUnsupported" }, rev).key).toBe("chamferSolid.refuse.concaveRim");
    expect(mapChamferRefusal({ key: "geometry.refuse.filletConcaveEdgeUnsupported" }, box(4, 3, 2)).key).toBe("chamferSolid.refuse.concave");
  });

  it("⚠ a round solid with no usable radius is refused by Draft as one it cannot hand over, on either kernel", () => {
    // A cylinder read from a damaged file: no radius to size its rims from.
    expect(refusalOf(chamferTopology({ kind: "cylinder", height: 10 } as unknown as SolidPrimitive))).toEqual({
      key: "chamferSolid.refuse.unknownKind",
      kind: "cylinder",
    });
  });
});

/**
 * ⚠⚠ **Every refusal the installed kernel's chamfer can raise lands on a sentence of
 * Draft's** — `regionRefusalCoverage`'s rule for the chamfer. The kernel's source is read
 * (its `refuse(...)` CALLS, comments stripped) and each key is put through Draft's map:
 * one that comes back `unknownKind` would reach the drafter as drift. So a kernel bump
 * that adds a refusal fails HERE, before a drafter is told their cylinder is a kind
 * nobody has heard of.
 */
describe("⚠⚠ no chamfer refusal of the installed kernel reaches the drafter unmapped", () => {
  const raised = (): string[] => {
    const code = KERNEL_CHAMFER_SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    return [...new Set([...code.matchAll(/refuse\(\s*"(geometry\.refuse\.[a-zA-Z]+)"/g)].map((m) => m[1]!))].sort();
  };

  it("⚠ the scan reads the kernel — an empty one would pass vacuously", () => {
    expect(raised().length).toBeGreaterThanOrEqual(5);
    expect(raised()).toContain("geometry.refuse.filletWouldSelfIntersect");
  });

  it("every key `chamferMesh.ts` raises is mapped onto Draft's own", () => {
    const d = { dBase: 1, dOther: 2 };
    const unmapped = raised().filter(
      (k) => mapChamferRefusal({ key: k }, box(4, 3, 2), d).key === "chamferSolid.refuse.unknownKind",
    );
    expect(unmapped).toEqual([]);
  });

  it("⚠ and the MESH refusal the public kernel now gives a chamfered body is mapped as a mesh", () => {
    // `filletDraftSolid({kind: "chamfer"})` refuses `filletSolidIsMesh` on ea9a1c7, where
    // 83a6704 said `filletSolidUnknownKind`. Draft refuses a chamfer as a mesh before the
    // kernel is asked (`kernelSolidFor`, and `fillet.ts`), and the map agrees with it.
    expect(mapChamferRefusal({ key: "geometry.refuse.filletSolidIsMesh" }, box(4, 3, 2)).key).toBe("chamferSolid.refuse.isMesh");
  });
});

/** How many sectors a round topology's rims are cut into: the segments of its first edge. */
const sectorsOf = (topo: ChamferTopology): number => topo.edges.filter((e) => e.id === topo.edges[0]!.id).length;

/**
 * A faceted body of revolution's volume, as a share of the true one: every section of it
 * is a regular N-gon inscribed in the true circle, so the whole is `N·sin(2π/N) / 2π` of
 * the smooth body — exactly, whatever the profile.
 */
const faceted = (n: number): number => (n * Math.sin((2 * Math.PI) / n)) / (2 * Math.PI);

const entity = (primitive: SolidPrimitive, extra: Partial<SolidEntity> = {}): SolidEntity => ({
  id: "s",
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: { x: 0, y: 0 },
  rotation: 0,
  primitive,
  ...extra,
});

const CYL = { kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive;
/** A tube: section r 3..5, t 0..10, stored closed as REVOLVE stores it. */
const TUBE = {
  kind: "revolution",
  profileId: "p",
  section: [{ t: 0, r: 3 }, { t: 10, r: 3 }, { t: 10, r: 5 }, { t: 0, r: 5 }, { t: 0, r: 3 }],
} as unknown as SolidPrimitive;

it("⚠ Draft's own answer to 'can the kernel chamfer a round edge' agrees with the kernel's, asked directly", () => {
  expect(kernelChamfersRoundEdges()).toBe(KERNEL_CHAMFERS_ROUND_EDGES);
});

runUnless(NEEDS_ROUND_EDGES).describe("⚠⚠ round edges: the rims of cylinders, cones and revolutions", () => {
  it("every rim lies on the circle Draft draws it on — a revolution's along local X", () => {
    const on = (p: SolidPrimitive, id: string, test: (q: { x: number; y: number; z: number }) => boolean) => {
      const topo = ok(chamferTopology(p));
      const corners = topo.edges.filter((e) => e.id === id).flatMap((e) => [...e.segment]).map((i) => topo.positions[i]!);
      expect(corners.length).toBeGreaterThan(0);
      expect(corners.every(test), `${p.kind} ${id}`).toBe(true);
    };
    const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
    on(CYL, "-z", (q) => close(Math.hypot(q.x, q.y), 5) && close(q.z, 0));
    on(CYL, "+z", (q) => close(Math.hypot(q.x, q.y), 5) && close(q.z, 10));
    on(ROUND[1]![1], "+z", (q) => close(Math.hypot(q.x, q.y), 2) && close(q.z, 10));
    // Section t 0..2 at r 1: the rims are at x = 0 and x = 2, radius 1 about the X axis.
    on(ROUND[2]![1], "r0", (q) => close(q.x, 0) && close(Math.hypot(q.y, q.z), 1));
    on(ROUND[2]![1], "r1", (q) => close(q.x, 2) && close(Math.hypot(q.y, q.z), 1));
  });

  it("⚠⚠ a rim is ROUND_SECTORS segments at every size — a count, so it cannot run away", () => {
    for (const radius of [5e-3, 5, 5e4]) {
      const topo = ok(chamferTopology({ kind: "cylinder", radius, height: 2 * radius } as SolidPrimitive));
      expect(topo.edges.filter((e) => e.id === "+z").length, `radius ${radius}`).toBe(ROUND_SECTORS);
    }
  });

  it("⚠⚠ cylinder, top rim: base +z puts dBase ACROSS THE TOP — Pappus, by hand, and swapped is another body", () => {
    // The cut triangle at the corner (r, h): legs dBase along the top, dOther down the
    // side; its centroid is dBase/3 in from the rim, so it sweeps 2π(r − dBase/3)·dBase·dOther/2.
    const [r, h] = [5, 10];
    const removed = (across: number, down: number) => Math.PI * (r - across / 3) * across * down;
    const top = ok(chamferSolidMesh(CYL, "+z", ["+z"], 1, 2));
    const n = sectorsOf(top.topology);
    expect(n).toBe(ROUND_SECTORS);
    expect(top.volume).toBeCloseTo(faceted(n) * (Math.PI * r * r * h - removed(1, 2)), 9);
    expect(closed(top.mesh)).toBe(true);
    // Base `side`: dBase (1) is now DOWN the side and dOther (2) across the top.
    const side = ok(chamferSolidMesh(CYL, "side", ["+z"], 1, 2));
    expect(side.volume).toBeCloseTo(faceted(n) * (Math.PI * r * r * h - removed(2, 1)), 9);
    expect(Math.abs(top.volume - side.volume)).toBeGreaterThan(0.5);
  });

  it("frustum, bottom rim: the slanted side, by hand — and the narrower body is cut into fewer sectors", () => {
    // Corner (5, 0); the side runs to (2, 10). dBase 1 in along the base, dOther 1.5 up the side.
    const [dB, dO] = [1, 1.5];
    const s = Math.hypot(3, 10);
    const up = { r: 5 - (dO * 3) / s, z: (dO * 10) / s };
    const area = 0.5 * Math.abs(-dB * up.z);
    const centroid = (5 + (5 - dB) + up.r) / 3;
    const full = (Math.PI * 10 * (25 + 10 + 4)) / 3;
    const made = ok(chamferSolidMesh(ROUND[1]![1], "-z", ["-z"], dB, dO));
    const n = sectorsOf(made.topology);
    expect(n).toBeLessThan(ROUND_SECTORS);
    expect(made.volume).toBeCloseTo(faceted(n) * (full - 2 * Math.PI * centroid * area), 9);
  });

  it("tube, INNER bottom rim: base s3 (the bottom ring) sweeps the cut outward from r = 3", () => {
    const [dB, dO] = [0.5, 2];
    const made = ok(chamferSolidMesh(TUBE, "s3", ["r0"], dB, dO));
    const removed = Math.PI * (3 + dB / 3) * dB * dO;
    expect(made.volume).toBeCloseTo(faceted(ROUND_SECTORS) * (Math.PI * (25 - 9) * 10 - removed), 9);
    expect(closed(made.mesh)).toBe(true);
  });

  it("Next and Loop: a rim's two faces, and every rim of the side", () => {
    expect([...ok(facesOfChamferEdge(CYL, "+z"))].sort()).toEqual(["+z", "side"]);
    expect([...ok(edgesOfChamferFace(CYL, "side"))].sort()).toEqual(["+z", "-z"]);
    const loop = ok(chamferSolidMesh(CYL, "side", "loop", 1, 1));
    const listed = ok(chamferSolidMesh(CYL, "side", ["-z", "+z"], 1, 1));
    expect(loop.volume).toBeCloseTo(listed.volume, 9);
    // Both rims: twice one rim's cut.
    expect(loop.volume).toBeCloseTo(faceted(ROUND_SECTORS) * (Math.PI * 250 - 2 * Math.PI * (5 - 1 / 3)), 9);
  });

  it("a distance past the face is refused with BOTH distances, in Draft's sentence", () => {
    expect(refusalOf(chamferSolidMesh(CYL, "+z", ["+z"], 6, 1))).toEqual({ key: "chamferSolid.refuse.tooLarge", dBase: 6, dOther: 1 });
    expect(refusalOf(chamferSolidMesh(CYL, "side", ["+z"], 11, 1))).toEqual({ key: "chamferSolid.refuse.tooLarge", dBase: 11, dOther: 1 });
  });

  it("⚠ a revolution's INSIDE rim is refused as one — and only that rim", () => {
    // An L: a shaft r 2 for t 0..10 on a collar r 5 for t 0..4. The corner (t 4, r 2) turns inward.
    const L = {
      kind: "revolution",
      profileId: "p",
      section: [{ t: 0, r: 0 }, { t: 10, r: 0 }, { t: 10, r: 2 }, { t: 4, r: 2 }, { t: 4, r: 5 }, { t: 0, r: 5 }],
    } as unknown as SolidPrimitive;
    const topo = ok(chamferTopology(L));
    const refused = [...new Set(topo.edges.map((e) => e.id))].flatMap((id) => {
      const faces = ok(facesOfChamferEdge(L, id));
      const r = refusalOf(chamferSolidMesh(L, faces[0], [id], 0.1, 0.1));
      return r ? [{ id, key: r.key }] : [];
    });
    expect(refused.map((r) => r.key)).toEqual(["chamferSolid.refuse.concaveRim"]);
    // ⚠ And it IS the inward corner: on the circle of radius 2 at x = 4.
    const corner = topo.edges.find((e) => e.id === refused[0]!.id)!;
    const q = topo.positions[corner.segment[0]]!;
    expect(q.x).toBeCloseTo(4, 9);
    expect(Math.hypot(q.y, q.z)).toBeCloseTo(2, 9);
  });

  describe("⚠⚠ a point on a rim picks the rim — as a circle, never a corner", () => {
    const tol = 0.01;
    // ⚠ A getter, not a value: vitest runs this body to COLLECT the tests even where the
    // block is skipped, and on a kernel that refuses round edges there is no topology.
    const topoOf = () => ok(chamferTopology(CYL));
    const at = (r: number, a: number, z: number) => ({ x: r * Math.cos(a), y: r * Math.sin(a), z });

    it("anywhere along it — ON a kernel corner too, which the box rule called a corner", () => {
      for (const a of [0, 0.3, 1, 2.5, (2 * Math.PI * 7) / ROUND_SECTORS]) {
        expect(edgeAtPoint(entity(CYL), topoOf(), at(5, a, 10), tol), `angle ${a}`).toMatchObject({ kind: "edge", id: "+z" });
        expect(edgeAtPoint(entity(CYL), topoOf(), at(5, a, 0), tol)).toMatchObject({ kind: "edge", id: "-z" });
      }
    });

    it("⚠⚠ the middle of an OCTAGON's side — the coarsest rim Draft draws — is still on the rim", () => {
      // What the 3D pane hands over when a far-away cylinder is drawn as 8 segments.
      const mid = at(5 * Math.cos(Math.PI / 8), Math.PI / 8, 10);
      expect(edgeAtPoint(entity(CYL), topoOf(), mid, tol)).toMatchObject({ kind: "edge", id: "+z" });
    });

    it("CONTROL: off the rim by more than the pick's tolerance is nothing", () => {
      expect(edgeAtPoint(entity(CYL), topoOf(), at(5 + 2 * tol, 1, 10), tol)).toEqual({ kind: "none" });
      expect(edgeAtPoint(entity(CYL), topoOf(), at(5, 1, 10 + 2 * tol), tol)).toEqual({ kind: "none" });
      expect(edgeAtPoint(entity(CYL), topoOf(), at(5, 1, 5), tol)).toEqual({ kind: "none" });
      // Inside the top by more than an octagon's sag: on the cap, not its rim.
      expect(edgeAtPoint(entity(CYL), topoOf(), at(5 * Math.cos(Math.PI / 8) - 2 * tol, 1, 10), tol)).toEqual({ kind: "none" });
    });

    it("where the solid stands: moved, turned and raised", () => {
      const e = entity(CYL, { at: { x: 100, y: 50 }, rotation: Math.PI / 3, elevation: 7 });
      expect(edgeAtPoint(e, topoOf(), { x: 100 + 5 * Math.cos(2), y: 50 + 5 * Math.sin(2), z: 17 }, tol)).toMatchObject({ kind: "edge", id: "+z" });
      expect(edgeAtPoint(e, topoOf(), { x: 5 * Math.cos(2), y: 5 * Math.sin(2), z: 10 }, tol)).toEqual({ kind: "none" });
    });

    it("a revolution's rims are round its X axis; of a tube's inner and outer rims, the nearer", () => {
      const t = ok(chamferTopology(TUBE));
      const onRing = (x: number, r: number) => ({ x, y: r * Math.cos(0.7), z: r * Math.sin(0.7) });
      const ids = (x: number, r: number) => edgeAtPoint(entity(TUBE), t, onRing(x, r), tol);
      // r0 inner bottom, r1 inner top, r2 outer top, r3 outer bottom.
      expect([ids(0, 3), ids(10, 3), ids(10, 5), ids(0, 5)].map((h) => (h.kind === "edge" ? h.id : h.kind))).toEqual(["r0", "r1", "r2", "r3"]);
    });

    it("⚠ the highlight is the WHOLE rim, every segment of it", () => {
      const segs = edgeInWorld(entity(CYL), topoOf(), "+z");
      expect(segs.length).toBe(ROUND_SECTORS);
      expect(segs.flat().every((q) => Math.abs(Math.hypot(q.x, q.y) - 5) < 1e-9 && Math.abs(q.z - 10) < 1e-9)).toBe(true);
    });
  });

  describe("⚠⚠ MIRROR re-finds a round chamfer's names — by what a reflection keeps", () => {
    it("a cylinder's: every name is its own reflection, and is FOUND, not carried", () => {
      expect(mirroredChamferSelection(CYL, CYL, false, "side", ["+z"])).toEqual({ base: "side", edges: ["+z"] });
      expect(mirroredChamferSelection(CYL, CYL, false, "-z", ["-z"])).toEqual({ base: "-z", edges: ["-z"] });
    });

    it("⚠ a tube's inner rim, which shares its centre with the outer one at the same end", () => {
      expect(mirroredChamferSelection(TUBE, TUBE, false, "s3", ["r0"])).toEqual({ base: "s3", edges: ["r0"] });
      expect(mirroredChamferSelection(TUBE, TUBE, false, "s0", ["r0", "r1"])).toEqual({ base: "s0", edges: ["r0", "r1"] });
    });

    it("⚠ the base is looked for among the RIM's faces: two faces of one body can look alike to a reflection", () => {
      // A ring with a groove turned in its outside: the bore (r 2, t 0..10) and the groove's
      // floor (r 4, t 2.5..7.5) have the same area, 40π, and the same centroid, on the axis
      // at t 5 — nothing a reflection keeps tells them apart. The bore's bottom rim does.
      const grooved = {
        kind: "revolution",
        profileId: "p",
        section: [[0, 2], [10, 2], [10, 6], [7.5, 6], [7.5, 4], [2.5, 4], [2.5, 6], [0, 6]].map(([t, r]) => ({ t, r })),
      } as unknown as SolidPrimitive;
      const topo = ok(chamferTopology(grooved));
      const look = (face: string) => {
        let [area, x] = [0, 0];
        topo.triangles.forEach((tri, i) => {
          if (topo.faceOf[i] !== face) return;
          const [a, b, c] = tri.map((k) => topo.positions[k]!);
          const u = { x: b!.x - a!.x, y: b!.y - a!.y, z: b!.z - a!.z };
          const v = { x: c!.x - a!.x, y: c!.y - a!.y, z: c!.z - a!.z };
          const s = Math.hypot(u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x) / 2;
          area += s;
          x += (s * (a!.x + b!.x + c!.x)) / 3;
        });
        return { area, x: x / area };
      };
      // The fixture's premise, measured: bore s0 and groove floor s4 look alike.
      expect(look("s4").area).toBeCloseTo(look("s0").area, 9);
      expect(look("s4").x).toBeCloseTo(look("s0").x, 9);
      expect(mirroredChamferSelection(grooved, grooved, false, "s0", ["r0"])).toEqual({ base: "s0", edges: ["r0"] });
    });

    it("CONTROL: a box's names still move with the reflection", () => {
      expect(mirroredChamferSelection(box(40, 30, 20), box(40, 30, 20), false, "+z", ["-y+z"])).toEqual({ base: "+z", edges: ["+y+z"] });
    });
  });
});

describe("a chamfered body, filleted", () => {
  it("is a MESH to FILLET as well — not drift", () => {
    const made = ok(chamferSolidMesh(box(4, 3, 2), "+z", ["+x+z"], 0.5, 0.5));
    const p = {
      kind: "chamfer",
      sourceId: "a",
      base: "+z",
      edges: ["+x+z"],
      dBase: 0.5,
      dOther: 0.5,
      mesh: made.mesh,
      plan: [],
    } as SolidPrimitive;
    expect(filletSolidMesh(p, 0.1)).toEqual({ ok: false, refusal: { key: "filletSolid.refuse.isMesh" } });
  });
});

describe("meshVolume", () => {
  it("a 2-unit cube's volume, from a mesh written by hand", () => {
    // The instrument every volume above rests on, proven on a body that owes
    // nothing to the kernel: an outward-wound cube, 0..2 on each axis.
    const cube = {
      verts: [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0, 0, 0, 2, 2, 0, 2, 2, 2, 2, 0, 2, 2],
      tris: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
    };
    expect(meshVolume(cube)).toBeCloseTo(8, 12);
  });

  it("⚠ a distance at the modelling tolerance is refused as too large — pinned", () => {
    // Pinned, not endorsed: the kernel's clip treats a setback within its
    // epsilon of a corner as reaching it, so 1e-9 reads as "cuts a face away".
    // The command never offers so small a probe (`tiny` is 1e-3 of the base
    // distance). If this starts passing the kernel has changed; delete the pin.
    expect(refusalOf(chamferSolidMesh(box(2, 2, 2), "+z", ["+x+z"], 1e-9, 1e-9))?.key).toBe(
      "chamferSolid.refuse.tooLarge",
    );
  });
});
