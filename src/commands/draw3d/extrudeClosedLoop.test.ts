import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { rectangleCommand, polylineCommand } from "../draw/polyline";
import { circleCommand } from "../draw/circle";
import { regionCommand } from "../draw/regionCommand";
import { selectCommand } from "../modify/selectCommand";
import { extrudeCommand } from "./extrudeCommand";
import { pressPullCommand } from "./pressPullCommand";
import { filletSolidCommand } from "./filletCommand";
import { chamferSolidCommand } from "./chamferCommand";
import { boxCommand } from "./boxCommand";
import { cylinderCommand } from "./cylinderCommand";
import { coneCommand } from "./coneCommand";
import { pyramidCommand } from "./pyramidCommand";
import { wedgeCommand } from "./wedgeCommand";
import { filletLimit } from "../../engine/geometry/filletLimit";
import { chamferTopology, facesOfChamferEdge, meshVolume, chamferSolidMesh } from "../../engine/scene/chamfer";
import { filletSolidMesh, kernelLoop } from "../../engine/scene/fillet";
import { solidTopology } from "../../engine/render3d/subobject";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import { setChamferDistances } from "../modify/filletCommands";
import { makeLine, solidFacesOf, type SolidEntity } from "../../engine/scene/entity";
import { solidFootprint, type ChamferParams, type ExtrusionParams, type FilletParams, type SolidPrimitive } from "../../engine/scene/solid";
import { massPropertiesOf } from "../../engine/scene/massProperties";
import { loopArea2 } from "../../engine/scene/profile";
import { dwgPolyfaceOf } from "../../io/dwgPolyface";
import { pt, type Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * ⚠⚠ **FILLET refused every solid EXTRUDE made, and CHAMFER SOLID mis-read
 * them** — found by the MIRROR agent driving RECTANGLE, EXTRUDE 12, FILLET 1 on
 * 2026-10-03, which echoed *"This solid has no size in at least one direction"*.
 *
 * Draft stores an extrusion's loop CLOSED (its first point written again at the
 * end) and the kernel reads a loop MODULO its length, so the repeated point
 * crossed the seam as a side of length zero. Every FILLET and CHAMFER test in
 * the repository built its extrusion by hand with an OPEN loop — the kernel's
 * form, which no command stores — so all of them passed.
 *
 * ⚠ So everything here goes through the REAL commands: the profile is DRAWN,
 * EXTRUDE makes the solid, and FILLET or CHAMFER SOLID is driven at it. And
 * every volume is checked against a hand derivation that does not share the
 * kernel's terms (`steinerPrism`, `rimChamferLoss`).
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, session, echoes };
}

/**
 * Run a command, type each line, then cancel what is left. `keep` skips the
 * cancel — SELECT's selection is the noun the next command takes (§4.1), and a
 * cancel clears it.
 */
async function drive(session: CommandSession, def: CommandDef, lines: readonly string[], keep = false) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  if (!keep) session.cancel();
  await settle();
  await running;
}

const selectAll = (session: CommandSession) => drive(session, selectCommand, ["all", ""], true);

const live = (d: Drawing): SolidEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);

const only = (d: Drawing): SolidEntity => {
  const s = live(d);
  if (s.length !== 1) throw new Error(`expected one live solid, found ${s.length}`);
  return s[0]!;
};

const extrusionOf = (e: SolidEntity): ExtrusionParams => {
  if (e.primitive.kind !== "extrusion") throw new Error(`not an extrusion: ${e.primitive.kind}`);
  return e.primitive;
};

afterEach(() => {
  setSubobjectSelection(null);
  setChamferDistances(0, 0);
});

// ── The profiles, each made by the command a drafter would use ──────────────

interface Made {
  readonly drawing: Drawing;
  readonly session: CommandSession;
  readonly echoes: string[];
  readonly solid: SolidEntity;
}

/** Draw with `draw`, then EXTRUDE everything to `height` (§4.1 noun-verb). */
async function extruded(draw: (s: CommandSession, d: Drawing) => Promise<void>, height: number): Promise<Made> {
  const { drawing, session, echoes } = harness();
  await draw(session, drawing);
  await selectAll(session);
  await drive(session, extrudeCommand, [String(height)]);
  return { drawing, session, echoes, solid: only(drawing) };
}

/** A 100 × 50 RECTANGLE from the origin. */
const rectangle = (s: CommandSession) => drive(s, rectangleCommand, ["0,0", "100,50"]);

/** A convex pentagon — a house end — as a POLYLINE closed with Close. */
const HOUSE = [pt(0, 0), pt(80, 0), pt(80, 30), pt(40, 60), pt(0, 30)];
const house = (s: CommandSession) =>
  drive(s, polylineCommand, [...HOUSE.map((q) => `${q.x},${q.y}`), "Close"]);

/** A CIRCLE of radius 20 about (50, 50). */
const circle = (s: CommandSession) => drive(s, circleCommand, ["50,50", "20"]);

/** A REGION made from a 100 × 50 rectangle. */
const region = async (s: CommandSession) => {
  await rectangle(s);
  await selectAll(s);
  await drive(s, regionCommand, []);
};

// ── Hand derivations, deliberately NOT the kernel's ─────────────────────────

/** Interior angle at each corner of a CCW convex loop (open form). */
function interiorAngles(open: readonly Point[]): number[] {
  const n = open.length;
  return open.map((b, i) => {
    const a = open[(i + n - 1) % n]!;
    const c = open[(i + 1) % n]!;
    const u = { x: a.x - b.x, y: a.y - b.y };
    const v = { x: c.x - b.x, y: c.y - b.y };
    return Math.acos((u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)));
  });
}

function areaPerimeter(open: readonly Point[]): { A: number; P: number } {
  let A = 0;
  let P = 0;
  for (let i = 0; i < open.length; i++) {
    const a = open[i]!;
    const b = open[(i + 1) % open.length]!;
    A += a.x * b.y - b.x * a.y;
    P += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return { A: Math.abs(A) / 2, P };
}

/**
 * A convex prism with EVERY edge rounded at `r`, as a Minkowski sum: the prism
 * shrunk by `r` on every face, then grown by a ball of radius `r` (Steiner).
 *
 *     V = v + S·r + (π/2·p + π·h)·r² + 4/3·π·r³
 *
 * where the shrunk prism has section area `a = A − P·r + K·r²`, perimeter
 * `p = P − 2K·r` (`K = Σ cot(θᵢ/2)`), height `h = H − 2r`, volume `v = a·h` and
 * surface `S = 2a + p·h`. The `r²` term is the edges' quarter-turns: each rim of
 * length `p` turns through π/2, and the uprights' exterior angles sum to 2π.
 *
 * ⚠ Independent of the kernel's formula, which rounds the SECTION first and
 * subtracts the rims — the two agree only if both are right.
 */
function steinerPrism(open: readonly Point[], H: number, r: number): number {
  const { A, P } = areaPerimeter(open);
  const K = interiorAngles(open).reduce((s, th) => s + 1 / Math.tan(th / 2), 0);
  const a = A - P * r + K * r * r;
  const p = P - 2 * K * r;
  const h = H - 2 * r;
  return a * h + (2 * a + p * h) * r + ((Math.PI / 2) * p + Math.PI * h) * r * r + (4 / 3) * Math.PI * r ** 3;
}

/**
 * The material a chamfer of the WHOLE top rim removes: `dTop` in across the top,
 * `dSide` down the walls. At depth `t` below the top the section is the loop
 * offset inward by `s = (dSide − t)·dTop/dSide`, of area `A − P·s + K·s²`, so
 *
 *     loss = ∫₀^dSide (P·s − K·s²) dt = P·dTop·dSide/2 − K·dTop²·dSide/3.
 */
function rimChamferLoss(open: readonly Point[], dTop: number, dSide: number): number {
  const { P } = areaPerimeter(open);
  const K = interiorAngles(open).reduce((s, th) => s + 1 / Math.tan(th / 2), 0);
  return (P * dTop * dSide) / 2 - (K * dTop * dTop * dSide) / 3;
}

/** The stored loop in world plan, open — what the hand derivations take. */
const worldOpen = (e: SolidEntity): Point[] => {
  const loop = extrusionOf(e).loop;
  return loop.slice(0, -1).map((q) => ({ x: q.x + e.at.x, y: q.y + e.at.y }));
};

// ── What EXTRUDE stores ─────────────────────────────────────────────────────

const PROFILES: readonly { name: string; draw: (s: CommandSession, d: Drawing) => Promise<void>; sides: number | null }[] = [
  { name: "RECTANGLE", draw: rectangle, sides: 4 },
  { name: "closed POLYLINE", draw: house, sides: 5 },
  { name: "CIRCLE", draw: circle, sides: null },
  { name: "REGION", draw: region, sides: 4 },
];

describe("what EXTRUDE stores — the closed form this defect lived in", () => {
  it.each(PROFILES)("⚠ $name: the loop is stored CLOSED, first point repeated exactly", async ({ draw, sides }) => {
    const { solid } = await extruded(draw, 12);
    const loop = extrusionOf(solid).loop;
    // ⚠ Pinned, so a change to the stored form is a decision this test names
    // rather than one that happens: `solid.ts`'s `ringFaces` needs it closed.
    expect(loop[loop.length - 1]).toEqual(loop[0]);
    if (sides !== null) expect(loop).toHaveLength(sides + 1);
    // …and the kernel's form is one shorter.
    expect(kernelLoop(loop)).toHaveLength(loop.length - 1);
  });

  it("⚠ PRESSPULL on a bounded area stores it closed too (`regionSolid`'s `closeLoop`)", async () => {
    const { drawing, session } = harness();
    const c = [pt(0, 0), pt(40, 0), pt(40, 30), pt(0, 30)];
    c.forEach((q, i) => drawing.add(makeLine(drawing.nextId(), q, c[(i + 1) % 4]!, drawing.activeLayer)));
    await drive(session, pressPullCommand, ["5,5", "10"]);
    const loop = extrusionOf(only(drawing)).loop;
    expect(loop).toHaveLength(5);
    expect(loop[4]).toEqual(loop[0]);
  });
});

// ── FILLET ──────────────────────────────────────────────────────────────────

describe("⚠⚠ FILLET rounds what EXTRUDE made, to the hand-derived volume", () => {
  it.each(PROFILES)("$name, EXTRUDE 12, FILLET 1", async ({ draw }) => {
    const made = await extruded(draw, 12);
    const open = worldOpen(made.solid);
    await selectAll(made.session);
    await drive(made.session, filletSolidCommand, ["1"]);

    const fillet = only(made.drawing);
    expect(fillet.primitive.kind, made.echoes.slice(-1)[0]).toBe("fillet");
    const p = fillet.primitive as FilletParams;
    expect(p.sourceId).toBe(made.solid.id);
    // The mesh is a polyhedron within the kernel's tolerance of the true round,
    // so it is held to that tolerance's order — 1e-4 of the body.
    const expected = steinerPrism(open, 12, 1);
    expect(Math.abs(meshVolume(p.mesh) - expected) / expected).toBeLessThan(1e-4);
    // ⚠ And the kernel's closed form to the digit, which the mesh cannot give.
    const exact = filletSolidMesh(made.solid.primitive, 1);
    expect(exact.ok).toBe(true);
    if (exact.ok) expect(exact.volume).toBeCloseTo(expected, 6);
  });

  it("⚠ the rectangle's number, written out: 98·48·10 + 12328 + 156π + 4π/3", async () => {
    // The Steiner terms for the inner box 98 × 48 × 10, by hand — so the helper
    // above is itself checked against arithmetic nobody can share a bug with.
    const made = await extruded(rectangle, 12);
    const exact = filletSolidMesh(made.solid.primitive, 1);
    expect(exact.ok).toBe(true);
    if (!exact.ok) return;
    const byHand = 98 * 48 * 10 + 2 * (98 * 48 + 48 * 10 + 98 * 10) + Math.PI * 156 + (4 / 3) * Math.PI;
    expect(exact.volume).toBeCloseTo(byHand, 6);
    expect(steinerPrism(worldOpen(made.solid), 12, 1)).toBeCloseTo(byHand, 9);
  });

  it("the CIRCLE's fillet removes what the round cylinder's does (Pappus)", async () => {
    // A cylinder R 20 with both rims rounded at 1: each rim loses the
    // corner-minus-quarter-disc, area (1 − π/4), turned about the axis at its
    // centroid's radius R − r·(10 − 3π)/(12 − 3π).
    //
    // ⚠ The REMOVAL is compared, not the volume. `profileLoop` facets a circle
    // at `SECTION_TOLERANCE` (R/200), which gives a radius-20 circle 32 sides
    // and an area 0.64% under πR² — measured; a whole-volume check here first
    // failed on exactly that, which is the profile's facetting and not FILLET.
    const made = await extruded(circle, 12);
    const exact = filletSolidMesh(made.solid.primitive, 1);
    expect(exact.ok).toBe(true);
    if (!exact.ok) return;
    const { A } = areaPerimeter(worldOpen(made.solid));
    const removed = A * 12 - exact.volume;
    const rc = 20 - (10 - 3 * Math.PI) / (12 - 3 * Math.PI);
    const round = 2 * 2 * Math.PI * rc * (1 - Math.PI / 4);
    // Measured 4.9e-4 apart (53.359 against 53.333): the 32-gon's rim is not
    // the circle's, and rounding its 32 corners in plan takes a little more.
    expect(Math.abs(removed - round) / round).toBeLessThan(2e-3);
  });
});

// ── CHAMFER SOLID ───────────────────────────────────────────────────────────

/** Typed lines that pick `edge` at `world` and make `+z` the base surface. */
function onTop(solid: SolidEntity, edge: string, world: string): string[] {
  const faces = facesOfChamferEdge(solid.primitive, edge);
  if (!faces.ok) throw new Error(`no faces for ${edge}: ${faces.refusal.key}`);
  return faces.value[0] === "+z" ? [world, ""] : [world, "Next", ""];
}

describe("⚠⚠ CHAMFER SOLID bevels what EXTRUDE made, to the hand-derived volume", () => {
  it("RECTANGLE: the +x top edge, 3 across the top and 2 down the side", async () => {
    const made = await extruded(rectangle, 12);
    await drive(made.session, chamferSolidCommand, [...onTop(made.solid, "+z|s1", "100,25,12"), "3", "2", ""]);
    const p = only(made.drawing).primitive as ChamferParams;
    expect(p.kind, made.echoes.slice(-1)[0]).toBe("chamfer");
    expect(p).toMatchObject({ base: "+z", edges: ["+z|s1"], dBase: 3, dOther: 2 });
    // A triangular prism 3 × 2 / 2 along the 50-long edge.
    expect(meshVolume(p.mesh)).toBeCloseTo(100 * 50 * 12 - 3 * 50, 9);
  });

  it.each(PROFILES)("$name: Loop chamfers the WHOLE top rim", async ({ draw }) => {
    const made = await extruded(draw, 12);
    const open = worldOpen(made.solid);
    // The first side's top edge, picked at its midpoint.
    const a = open[0]!;
    const b = open[1]!;
    const at = `${(a.x + b.x) / 2},${(a.y + b.y) / 2},12`;
    await drive(made.session, chamferSolidCommand, [...onTop(made.solid, "+z|s0", at), "1.5", "2", "Loop", ""]);
    const p = only(made.drawing).primitive as ChamferParams;
    expect(p.kind, made.echoes.slice(-1)[0]).toBe("chamfer");
    expect(p.base).toBe("+z");
    // Every side's top edge, and no phantom.
    const n = open.length;
    expect([...p.edges].sort()).toEqual(Array.from({ length: n }, (_, i) => `+z|s${i}`).sort());
    const { A } = areaPerimeter(open);
    expect(meshVolume(p.mesh)).toBeCloseTo(A * 12 - rimChamferLoss(open, 1.5, 2), 6);
  });
});

// ── The topology the kernel names ───────────────────────────────────────────

describe("the faces and edges of an extruded rectangle", () => {
  it("⚠ Draft's own topology has SIX faces, twelve edges and eight corners", async () => {
    const { solid } = await extruded(rectangle, 12);
    const topo = solidTopology(solid, 0.01);
    expect(topo.faces).toHaveLength(6);
    expect(topo.edges).toHaveLength(12);
    expect(topo.vertices).toHaveLength(8);
  });

  it("⚠⚠ the kernel's has the same: -z, +z and s0…s3, with NO phantom s4", async () => {
    const { solid } = await extruded(rectangle, 12);
    const topo = chamferTopology(solid.primitive);
    expect(topo.ok).toBe(true);
    if (!topo.ok) return;
    const faces = [...new Set(topo.value.faceOf)].sort();
    expect(faces).toEqual(["+z", "-z", "s0", "s1", "s2", "s3"]);
    // Every face borders exactly four edges, and every edge two faces.
    expect(topo.value.edges).toHaveLength(12);
    for (const f of faces) {
      expect(topo.value.edges.filter((e) => e.id.split("|").includes(f)), f).toHaveLength(4);
    }
  });

  it("⚠ side s{i} is the wall from loop[i] to loop[i+1], in the stored loop's numbering", async () => {
    // Dropping the LAST point leaves every other index where it was, so a
    // chamfer saved naming `+z|s1` names the same wall either side of the fix.
    const { solid } = await extruded(rectangle, 12);
    const topo = chamferTopology(solid.primitive);
    if (!topo.ok) throw new Error(topo.refusal.key);
    const loop = extrusionOf(solid).loop;
    for (let i = 0; i < 4; i++) {
      const a = loop[i]!;
      const b = loop[i + 1]!;
      const tris = topo.value.triangles.filter((_, k) => topo.value.faceOf[k] === `s${i}`);
      const pts = tris.flat().map((k) => topo.value.positions[k]!);
      // Every corner of the wall lies on the vertical plane through a and b.
      const nx = -(b.y - a.y);
      const ny = b.x - a.x;
      for (const q of pts) expect(Math.abs((q.x - a.x) * nx + (q.y - a.y) * ny)).toBeLessThan(1e-9);
      expect(pts.length).toBeGreaterThan(0);
    }
  });
});

// ── Draft's own consumers, which want the loop CLOSED ───────────────────────

describe("⚠ Draft's own side reads the CLOSED loop, and is right to", () => {
  /**
   * Every Draft-side consumer of an extrusion — the 3D pane, booleans,
   * INTERFERE, SLICE, FLATSHOT, MASSPROP, the DXF and DWG writers — reads
   * `solidFacesOf`, whose `ringFaces` walks `i + 1 < base.length`. So the
   * kernel seam is the ONE place that wants the open form, and the stored form
   * stays closed. These hold the closed side to its numbers, and show what
   * storing the loop open would do to it.
   */
  it("an extruded rectangle has six faces, none of them empty — what every writer meshes", async () => {
    const { solid } = await extruded(rectangle, 12);
    const faces = solidFacesOf(solid);
    const polyface = dwgPolyfaceOf(faces);
    if (typeof polyface === "string") throw new Error(polyface);
    // Four quads of wall and two quad caps; eight welded corners.
    expect(polyface.faces).toHaveLength(6);
    expect(polyface.vertices).toHaveLength(8);
  });

  it("MASSPROP: 100·50·12 and 2·5000 + 300·12, exactly", async () => {
    const { solid } = await extruded(rectangle, 12);
    const m = massPropertiesOf([solid])!;
    expect(m.volume).toBeCloseTo(60000, 9);
    expect(m.surfaceArea).toBeCloseTo(13600, 9);
  });

  it("the plan footprint is the closed rectangle, all four sides drawn", async () => {
    const { solid } = await extruded(rectangle, 12);
    const [plan] = solidFootprint(solid.at, solid.rotation, solid.primitive);
    expect(plan![plan!.length - 1]).toEqual(plan![0]);
    expect(Math.abs(loopArea2(plan!)) / 2).toBeCloseTo(5000, 9);
  });

  it("⚠⚠ why EXTRUDE does not store it OPEN: the same loop, opened, loses a wall on Draft's side", async () => {
    // The trade-off measured rather than argued. Opening the stored loop would
    // fix the kernel seam and break every reader above — and every saved file
    // already holds the closed form.
    const { solid } = await extruded(rectangle, 12);
    const p = extrusionOf(solid);
    const opened = { ...solid, primitive: { ...p, loop: p.loop.slice(0, -1) } } as SolidEntity;
    expect(solidFacesOf(opened).length).toBeLessThan(solidFacesOf(solid).length);
    expect(massPropertiesOf([opened])!.volume).not.toBeCloseTo(60000, 3);
  });
});

// ── A downward body — fixed by fix/066-extrude-tilted ───────────────────────

/** The z range of a mesh, and whether it encloses positive volume (faces OUT). */
function zRange(m: { verts: readonly number[] }): [number, number] {
  const zs = m.verts.filter((_, i) => i % 3 === 2);
  return [Math.min(...zs), Math.max(...zs)];
}

describe("⚠⚠ a DOWNWARD body fillets and chamfers like an upward one", () => {
  /**
   * ⚠ This was a PIN until fix/066-extrude-tilted: EXTRUDE −12 then FILLET 1
   * told the drafter *"This solid has no size in at least one direction"* about
   * a 100 × 50 × 12 slab. Draft's own `filletLimit` read `height > 0` and so did
   * the kernel; the body is now rounded as its upright twin and mirrored back in
   * its base plane (`uprightTwin`, `filletSolidMesh`).
   *
   * Held to the SAME hand derivations as the upward tests above — Steiner for
   * the prisms, Pappus for the circle — plus where the body is: between the
   * profile's plane (z 0) and 12 BELOW it, and wound outward. A mirror without
   * the winding reversed passes the volume's magnitude and fails its sign; a
   * shift instead of a mirror lands at [0, 12].
   */
  it.each(PROFILES)("$name, EXTRUDE −12, FILLET 1: Steiner's volume, below the profile", async ({ name, draw }) => {
    const made = await extruded(draw, -12);
    expect(extrusionOf(made.solid).height).toBe(-12);
    const open = worldOpen(made.solid);
    await selectAll(made.session);
    await drive(made.session, filletSolidCommand, ["1"]);

    const fillet = only(made.drawing);
    expect(fillet.primitive.kind, made.echoes.slice(-1)[0]).toBe("fillet");
    const p = fillet.primitive as FilletParams;
    const [lo, hi] = zRange(p.mesh);
    expect(lo).toBeCloseTo(-12, 9);
    expect(hi).toBeCloseTo(0, 9);
    const v = meshVolume(p.mesh);
    expect(v).toBeGreaterThan(0);
    if (name === "CIRCLE") {
      // Pappus, as the upward circle above: the removal, not the volume, and
      // from the kernel's closed form, since the mesh's facets cut the round.
      const exact = filletSolidMesh(made.solid.primitive, 1);
      expect(exact.ok).toBe(true);
      if (!exact.ok) return;
      const { A } = areaPerimeter(open);
      const rc = 20 - (10 - 3 * Math.PI) / (12 - 3 * Math.PI);
      const round = 2 * 2 * Math.PI * rc * (1 - Math.PI / 4);
      expect(Math.abs(A * 12 - exact.volume - round) / round).toBeLessThan(2e-3);
    } else {
      const expected = steinerPrism(open, 12, 1);
      expect(Math.abs(v - expected) / expected).toBeLessThan(1e-4);
    }
  });

  it("⚠ the slab's number written out, as upward: 98·48·10 + 12328 + 156π + 4π/3", async () => {
    const made = await extruded(rectangle, -12);
    const exact = filletSolidMesh(made.solid.primitive, 1);
    expect(exact.ok).toBe(true);
    if (!exact.ok) return;
    const byHand = 98 * 48 * 10 + 2 * (98 * 48 + 48 * 10 + 98 * 10) + Math.PI * 156 + (4 / 3) * Math.PI;
    expect(exact.volume).toBeCloseTo(byHand, 6);
  });

  it("the downward fillet is the upward one mirrored in the profile's plane, vertex for vertex", async () => {
    // The placement, stated as the construction: the same rectangle extruded
    // +12 and −12, filleted through the command.
    const meshOf = async (h: number) => {
      const made = await extruded(rectangle, h);
      await selectAll(made.session);
      await drive(made.session, filletSolidCommand, ["1"]);
      return (only(made.drawing).primitive as FilletParams).mesh;
    };
    const [up, down] = [await meshOf(12), await meshOf(-12)];
    expect(down.verts.length).toBe(up.verts.length);
    expect(down.verts.map((v, i) => (i % 3 === 2 ? -v : v))).toEqual(up.verts);
    expect(meshVolume(down)).toBeCloseTo(meshVolume(up), 9);
  });

  it("RECTANGLE, EXTRUDE −12, CHAMFER SOLID on the FAR end's +x edge: 3 by 2 off that edge", async () => {
    // The kernel names the far cap `+z` whichever way the body was built, so
    // the edge at z −12 is `+z|s1`; the bevel must be THERE, not at the base.
    const made = await extruded(rectangle, -12);
    await drive(made.session, chamferSolidCommand, [...onTop(made.solid, "+z|s1", "100,25,-12"), "3", "2", ""]);
    const p = only(made.drawing).primitive as ChamferParams;
    expect(p.kind, made.echoes.slice(-1)[0]).toBe("chamfer");
    expect(meshVolume(p.mesh)).toBeCloseTo(100 * 50 * 12 - 3 * 50, 9);
    const vs = Array.from({ length: p.mesh.verts.length / 3 }, (_, i) => ({
      x: p.mesh.verts[3 * i]!,
      z: p.mesh.verts[3 * i + 2]!,
    }));
    // The +x wall (local x 50 — the mesh is about the base centre) no longer
    // reaches the far cap, and the far cap no longer reaches it: 2 down the
    // side and 3 across the cap.
    expect(Math.min(...vs.filter((q) => q.x > 50 - 1e-9).map((q) => q.z))).toBeCloseTo(-10, 9);
    expect(Math.max(...vs.filter((q) => q.z < -12 + 1e-9).map((q) => q.x))).toBeCloseTo(47, 9);
    expect(zRange(p.mesh)).toEqual([-12, 0]);
  });

  it.each(PROFILES)("$name, EXTRUDE −12: Loop chamfers the whole FAR rim", async ({ draw }) => {
    const made = await extruded(draw, -12);
    const open = worldOpen(made.solid);
    const a = open[0]!;
    const b = open[1]!;
    const at = `${(a.x + b.x) / 2},${(a.y + b.y) / 2},-12`;
    await drive(made.session, chamferSolidCommand, [...onTop(made.solid, "+z|s0", at), "1.5", "2", "Loop", ""]);
    const p = only(made.drawing).primitive as ChamferParams;
    expect(p.kind, made.echoes.slice(-1)[0]).toBe("chamfer");
    const { A } = areaPerimeter(open);
    expect(meshVolume(p.mesh)).toBeCloseTo(A * 12 - rimChamferLoss(open, 1.5, 2), 6);
    const [lo, hi] = zRange(p.mesh);
    expect([lo, hi].map((z) => Math.round(z * 1e9) / 1e9)).toEqual([-12, 0]);
  });

  /**
   * ⚠ Not only EXTRUDE: every height prompt takes a signed answer, so BOX,
   * CYLINDER, CONE, PYRAMID and WEDGE make downward bodies too — and all five
   * refused FILLET the same way (the wedge alone reached the kernel, which
   * happened to accept it). Each is held to its upward twin made by the same
   * command, mirrored, and to its own volume where one is written by hand.
   */
  const DOWNWARD: { name: string; cmd: CommandDef; at: (h: number) => string[]; byHand?: number }[] = [
    {
      name: "BOX",
      cmd: boxCommand,
      at: (h) => ["0,0", "40,30", String(h)],
      byHand: 38 * 28 * 18 + 2 * (38 * 28 + 28 * 18 + 38 * 18) + Math.PI * (38 + 28 + 18) + (4 / 3) * Math.PI,
    },
    {
      name: "CYLINDER",
      cmd: cylinderCommand,
      at: (h) => ["0,0", "6", String(h)],
      // Pappus: two rims, each losing (1 − π/4) turned at its centroid's radius.
      byHand: Math.PI * 36 * 20 - 2 * 2 * Math.PI * (6 - (10 - 3 * Math.PI) / (12 - 3 * Math.PI)) * (1 - Math.PI / 4),
    },
    { name: "CONE", cmd: coneCommand, at: (h) => ["0,0", "10", String(h)] },
    { name: "PYRAMID", cmd: pyramidCommand, at: (h) => ["0,0", "5", "10", String(h)] },
    { name: "WEDGE", cmd: wedgeCommand, at: (h) => ["0,0", "40,30", String(h)] },
  ];
  it.each(DOWNWARD)("$name −20, FILLET 1: its upward twin mirrored, faced out", async ({ cmd, at, byHand }) => {
    const filleted = async (h: number) => {
      const { drawing, session, echoes } = harness();
      await drive(session, cmd, at(h));
      await selectAll(session);
      await drive(session, filletSolidCommand, ["1"]);
      const s = only(drawing);
      expect(s.primitive.kind, echoes.slice(-1)[0]).toBe("fillet");
      return (s.primitive as FilletParams).mesh;
    };
    const [up, down] = [await filleted(20), await filleted(-20)];
    expect(down.verts.map((v, i) => (i % 3 === 2 ? -v : v))).toEqual(up.verts);
    expect(meshVolume(down)).toBeGreaterThan(0);
    expect(meshVolume(down)).toBeCloseTo(meshVolume(up), 9);
    expect(zRange(down)[1]).toBeCloseTo(0, 9);
    if (byHand !== undefined) expect(Math.abs(meshVolume(down) - byHand) / byHand).toBeLessThan(2e-3);
  });

  it("⚠ FILLET's radius limit is the twin's: BOX −20 is limited by its 20, not refused", () => {
    expect(filletLimit({ kind: "box", length: 40, width: 30, height: -20 } as SolidPrimitive)).toEqual({ kind: "limit", max: 10 });
    expect(filletLimit({ kind: "cylinder", radius: 6, height: -10 } as SolidPrimitive)).toEqual({ kind: "limit", max: 5 });
    // And a radius past it is refused by Draft's number, as upward.
    const r = filletSolidMesh({ kind: "box", length: 40, width: 30, height: -20 } as SolidPrimitive, 11);
    expect(r.ok ? null : r.refusal).toEqual({ key: "filletSolid.refuse.radiusTooLarge", asked: 11, limit: 10 });
  });
});

// ── The census: both loop forms, every route into the kernel ────────────────

describe("⚠⚠ census — an OPEN and a CLOSED loop are one solid to every kernel route", () => {
  /**
   * The fixture styles the repository's FILLET and CHAMFER tests used were all
   * OPEN; EXTRUDE stores CLOSED. The closed form here is TAKEN FROM EXTRUDE, not
   * written by hand, so this cannot drift from what the command stores; the
   * open form is it with the last point removed; and the near-closed form is
   * what a loop carried through arithmetic looks like.
   */
  const styles = async (draw: (s: CommandSession, d: Drawing) => Promise<void>) => {
    const { solid } = await extruded(draw, 12);
    const closed = extrusionOf(solid);
    const loop = closed.loop;
    const last = loop[loop.length - 1]!;
    return {
      closed: closed as SolidPrimitive,
      open: { ...closed, loop: loop.slice(0, -1) } as SolidPrimitive,
      nearlyClosed: { ...closed, loop: [...loop.slice(0, -1), { x: last.x + 1e-12, y: last.y }] } as SolidPrimitive,
    };
  };

  it.each(PROFILES)("$name", async ({ draw }) => {
    const s = await styles(draw);
    const forms = [s.open, s.closed, s.nearlyClosed];

    // FILLET's two kernel calls.
    const fillets = forms.map((p) => filletSolidMesh(p, 1));
    for (const f of fillets) expect(f.ok, f.ok ? "" : f.refusal.key).toBe(true);
    const vols = fillets.map((f) => (f.ok ? f.volume : Number.NaN));
    expect(vols[1]).toBe(vols[0]);
    expect(vols[2]).toBeCloseTo(vols[0]!, 6);

    // CHAMFER's topology, and its mesh.
    const topos = forms.map((p) => chamferTopology(p));
    const faceSets = topos.map((o) => (o.ok ? [...new Set(o.value.faceOf)].sort() : o.refusal.key));
    expect(faceSets[1]).toEqual(faceSets[0]);
    expect(faceSets[2]).toEqual(faceSets[0]);
    const bevels = forms.map((p) => chamferSolidMesh(p, "+z", "loop", 1, 1));
    for (const b of bevels) expect(b.ok, b.ok ? "" : b.refusal.key).toBe(true);
    const bv = bevels.map((b) => (b.ok ? b.value.volume : Number.NaN));
    expect(bv[1]).toBeCloseTo(bv[0]!, 9);
    expect(bv[2]).toBeCloseTo(bv[0]!, 6);
  });
});
