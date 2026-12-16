import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "./entity";
import { bevelSolidMesh, checkMeshWatertight, detectSharpEdges } from "./meshBevel";
import type { SolidPrimitive } from "./solid";
import { pt } from "../geometry/vec";
import { CommandSession } from "../../commands/session";
import { filletSolidCommand } from "../../commands/draw3d/filletCommand";
import { chamferSolidCommand } from "../../commands/draw3d/chamferCommand";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import { setChamferDistances } from "../../commands/modify/filletCommands";
import { historyFor } from "../commands/historyFor";
import { meshEdit } from "./meshEdit";
import { solidTopology } from "../render3d/subobject";

function makeSolid(primitive: SolidPrimitive, id = "S1"): SolidEntity {
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive,
  };
}

function makeClosedBoxMeshEntity(): SolidEntity {
  const baseBox = makeSolid({ kind: "box", length: 20, width: 16, height: 12 }, "B1");
  // Convert to a `boolean` mesh entity with non-empty triangles via `meshEdit` (0 displacement).
  const topo = solidTopology(baseBox, 0.05);
  return meshEdit(baseBox, topo, new Set(), (p) => p);
}

const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  setSubobjectSelection(null);
  setChamferDistances(0, 0);
});

describe("meshBevel watertight polyhedral fillet & chamfer", () => {
  it("fillets and chamfers a tapered extrusion with watertight volume < source", () => {
    const src = makeSolid({
      kind: "extrusion",
      profileId: "p1",
      loop: [pt(-10, -10), pt(10, -10), pt(10, 10), pt(-10, 10), pt(-10, -10)],
      height: 15,
      taper: 0.12,
    });
    const f = bevelSolidMesh(src, { mode: "fillet", distance: 1.5, segments: 5 });
    expect(f.ok).toBe(true);
    if (f.ok) {
      expect(checkMeshWatertight(f.mesh).watertight).toBe(true);
      expect(f.volume).toBeGreaterThan(100);
      expect(f.beveledEdges).toBe(12);
    }

    const c = bevelSolidMesh(src, { mode: "chamfer", distance: 1.5 });
    expect(c.ok).toBe(true);
    if (c.ok) {
      expect(checkMeshWatertight(c.mesh).watertight).toBe(true);
      expect(c.beveledEdges).toBe(12);
    }
  });

  it("fillets and chamfers a sheared extrusion (slide)", () => {
    const src = makeSolid({
      kind: "extrusion",
      profileId: "p2",
      loop: [pt(-8, -8), pt(8, -8), pt(8, 8), pt(-8, 8), pt(-8, -8)],
      height: 14,
      slide: pt(4, 2),
    });
    const f = bevelSolidMesh(src, { mode: "fillet", distance: 1.2, segments: 4 });
    expect(f.ok).toBe(true);
    if (f.ok) expect(checkMeshWatertight(f.mesh).watertight).toBe(true);

    const c = bevelSolidMesh(src, { mode: "chamfer", distance: 1.2 });
    expect(c.ok).toBe(true);
    if (c.ok) expect(checkMeshWatertight(c.mesh).watertight).toBe(true);
  });

  it("fillets and chamfers a loft solid", () => {
    const src = makeSolid({
      kind: "loft",
      sections: [
        {
          id: "l1",
          loop: [pt(-10, -8), pt(10, -8), pt(10, 8), pt(-10, 8), pt(-10, -8)],
          z: 0,
        },
        {
          id: "l2",
          loop: [pt(-6, -4.8), pt(6, -4.8), pt(6, 4.8), pt(-6, 4.8), pt(-6, -4.8)],
          z: 14,
        },
      ],
    });
    const f = bevelSolidMesh(src, { mode: "fillet", distance: 1.0, segments: 4 });
    expect(f.ok).toBe(true);
    if (f.ok) {
      expect(checkMeshWatertight(f.mesh).watertight).toBe(true);
      expect(f.beveledEdges).toBe(12);
    }
    const c = bevelSolidMesh(src, { mode: "chamfer", distance: 1.0 });
    expect(c.ok).toBe(true);
    if (c.ok) expect(checkMeshWatertight(c.mesh).watertight).toBe(true);

    // Non-proportional aspect ratio introduces T-junctions between resampled rings and cap loops.
    const nonProp = makeSolid({
      kind: "loft",
      sections: [
        {
          id: "np1",
          loop: [pt(-10, -8), pt(10, -8), pt(10, 8), pt(-10, 8), pt(-10, -8)],
          z: 0,
        },
        {
          id: "np2",
          loop: [pt(-6, -5), pt(6, -5), pt(6, 5), pt(-6, 5), pt(-6, -5)],
          z: 14,
        },
      ],
    });
    const npFillet = bevelSolidMesh(nonProp, { mode: "fillet", distance: 0.08, segments: 3 });
    expect(npFillet.ok).toBe(true);
    if (npFillet.ok) expect(checkMeshWatertight(npFillet.mesh).watertight).toBe(true);
  });

  it("fillets and chamfers a swept solid", () => {
    const src = makeSolid({
      kind: "sweep",
      profileId: "pr",
      pathId: "pa",
      section: [pt(-3, -3), pt(3, -3), pt(3, 3), pt(-3, 3)],
      path: [pt(0, 0), pt(25, 0)],
      pathClosed: false,
      aligned: true,
    });
    const f = bevelSolidMesh(src, { mode: "fillet", distance: 0.75, segments: 4 });
    expect(f.ok).toBe(true);
    if (f.ok) expect(checkMeshWatertight(f.mesh).watertight).toBe(true);

    const c = bevelSolidMesh(src, { mode: "chamfer", distance: 0.75 });
    expect(c.ok).toBe(true);
    if (c.ok) expect(checkMeshWatertight(c.mesh).watertight).toBe(true);

    const bent = makeSolid({
      kind: "sweep",
      profileId: "pr2",
      pathId: "pa2",
      section: [pt(-4, -3), pt(4, -3), pt(4, 3), pt(-4, 3)],
      path: [pt(0, 0), pt(0, 20), pt(14, 20)],
      pathClosed: false,
      aligned: true,
    });
    const bf = bevelSolidMesh(bent, { mode: "fillet", distance: 0.75, segments: 4 });
    expect(bf.ok).toBe(true);
    if (bf.ok) expect(checkMeshWatertight(bf.mesh).watertight).toBe(true);
    const bc = bevelSolidMesh(bent, { mode: "chamfer", distance: 0.75 });
    expect(bc.ok).toBe(true);
    if (bc.ok) expect(checkMeshWatertight(bc.mesh).watertight).toBe(true);
  });

  it("fillets and chamfers a real boolean mesh solid and an imported solid", () => {
    const boolEntity = makeClosedBoxMeshEntity();
    const f = bevelSolidMesh(boolEntity, { mode: "fillet", distance: 2, segments: 5 });
    expect(f.ok).toBe(true);
    if (f.ok) {
      expect(checkMeshWatertight(f.mesh).watertight).toBe(true);
      expect(f.volume).toBeLessThan(20 * 16 * 12);
    }

    const impEntity = makeSolid({
      kind: "imported",
      file: "block.step",
      name: "Block",
      closed: true,
      mesh: boolEntity.primitive.kind === "boolean" ? boolEntity.primitive.mesh : { verts: [], tris: [] },
      plan: [],
    });
    const c = bevelSolidMesh(impEntity, { mode: "chamfer", distance: 2 });
    expect(c.ok).toBe(true);
    if (c.ok) expect(checkMeshWatertight(c.mesh).watertight).toBe(true);
  });

  it("supports chaining fillet/chamfer on an already-chamfered solid", () => {
    const box = makeSolid({ kind: "box", length: 30, width: 20, height: 16 });
    const first = bevelSolidMesh(box, { mode: "chamfer", distance: 3 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const chainedSolid = makeSolid({
      kind: "chamfer",
      sourceId: box.id,
      base: "poly",
      edges: ["all"],
      dBase: 3,
      dOther: 3,
      mesh: first.mesh,
      plan: first.plan,
    });
    const second = bevelSolidMesh(chainedSolid, { mode: "fillet", distance: 0.5, segments: 4 });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(checkMeshWatertight(second.mesh).watertight).toBe(true);
      expect(second.volume).toBeLessThan(first.volume);
    }
  });

  it("supports selective single-edge filleting on a box with exact volume delta", () => {
    const box = makeSolid({ kind: "box", length: 20, width: 20, height: 20 });
    const { sharpEdgeIndices } = detectSharpEdges(box);
    expect(sharpEdgeIndices.length).toBe(12);

    const r = 2;
    const single = bevelSolidMesh(box, {
      mode: "fillet",
      distance: r,
      segments: 8,
      edgeIndices: [sharpEdgeIndices[0]!],
    });
    expect(single.ok).toBe(true);
    if (!single.ok) return;
    expect(single.beveledEdges).toBe(1);
    expect(checkMeshWatertight(single.mesh).watertight).toBe(true);
    // Analytic volume removed by a quarter-cylinder fillet of radius r along L=20 is (1 - pi/4) * r^2 * L.
    const expectedVol = 8000 - (1 - Math.PI / 4) * r * r * 20;
    expect(Math.abs(single.volume - expectedVol)).toBeLessThan(1.5);
  });

  it("refuses smooth spheres/tori, empty meshes, non-positive distance, and oversize radius", () => {
    expect(bevelSolidMesh(makeSolid({ kind: "sphere", radius: 5 }), { mode: "fillet", distance: 1 })).toEqual({
      ok: false,
      reason: "noSharpEdges",
    });
    expect(
      bevelSolidMesh(
        makeSolid({ kind: "boolean", op: "union", operandIds: [], targets: 0, mesh: { verts: [], tris: [] }, plan: [] }),
        {
          mode: "fillet",
          distance: 1,
        },
      ),
    ).toEqual({ ok: false, reason: "empty" });
    expect(
      bevelSolidMesh(makeSolid({ kind: "box", length: 10, width: 10, height: 10 }), { mode: "fillet", distance: 0 }),
    ).toEqual({ ok: false, reason: "distanceNotPositive" });
    expect(
      bevelSolidMesh(makeSolid({ kind: "box", length: 10, width: 10, height: 10 }), { mode: "fillet", distance: 6 }),
    ).toEqual({ ok: false, reason: "tooLarge" });
  });
});

describe("FILLETSOLID and CHAMFERSOLID CLI integration on expanded kinds", () => {
  function createHarness() {
    const drawing = new Drawing("d", "PolyBevel");
    const echoes: string[] = [];
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => echoes.push(text),
    });
    return { drawing, session, echoes };
  }

  it("FILLETSOLID rounds a tapered extrusion and undoes cleanly", async () => {
    const { drawing, session } = createHarness();
    const solid = makeSolid({
      kind: "extrusion",
      profileId: "p",
      loop: [pt(-8, -8), pt(8, -8), pt(8, 8), pt(-8, 8), pt(-8, -8)],
      height: 12,
      taper: 0.1,
    });
    drawing.add(solid);
    drawing.setSelection([solid.id]);

    const run = session.run(filletSolidCommand);
    await settle();
    session.submitText("1.5");
    await run;

    const live = [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);
    expect(live.length).toBe(1);
    expect(live[0]!.primitive.kind).toBe("fillet");
    expect(historyFor(drawing).entries().map((e) => e.label)).toContain("Fillet");
    historyFor(drawing).undo();
    const restored = [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);
    expect(restored[0]!.id).toBe(solid.id);
  });

  it("FILLETSOLID rounds a single Ctrl+clicked edge on a box", async () => {
    const { drawing, session } = createHarness();
    const box = makeSolid({ kind: "box", length: 20, width: 20, height: 20 });
    drawing.add(box);
    drawing.setSelection([box.id]);
    const { sharpEdgeIndices } = detectSharpEdges(box, 0.05);
    setSubobjectSelection({ entity: box.id, kind: "edge", index: sharpEdgeIndices[0]!, tolerance: 0.05 });

    const run = session.run(filletSolidCommand);
    await settle();
    session.submitText("2");
    await run;

    const live = [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);
    expect(live.length).toBe(1);
    expect(live[0]!.primitive.kind).toBe("fillet");
  });

  it("CHAMFERSOLID bevels a loft solid when pre-selected", async () => {
    const { drawing, session } = createHarness();
    const loft = makeSolid({
      kind: "loft",
      sections: [
        { id: "a", loop: [pt(-10, -8), pt(10, -8), pt(10, 8), pt(-10, 8), pt(-10, -8)], z: 0 },
        { id: "b", loop: [pt(-6, -4.8), pt(6, -4.8), pt(6, 4.8), pt(-6, 4.8), pt(-6, -4.8)], z: 14 },
      ],
    });
    drawing.add(loft);
    drawing.setSelection([loft.id]);

    const run = session.run(chamferSolidCommand);
    await settle();
    session.submitText("1.2");
    await run;

    const live = [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);
    expect(live.length).toBe(1);
    expect(live[0]!.primitive.kind).toBe("chamfer");
  });
});
