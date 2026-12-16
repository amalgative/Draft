import { describe, expect, it } from "vitest";
import { solidTopology } from "../render3d/subobject";
import { massPropertiesOf } from "./massProperties";
import { DEFAULT_APPEARANCE, type SolidEntity } from "./entity";
import {
  draftSolidFaces,
  selectDraftSideFaces,
  selectShellFaces,
  shellSolidMesh,
} from "./shellDraft";

function makeBox(id: string, length: number, width: number, height: number): SolidEntity {
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: 0,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "box", length, width, height },
  };
}

function makeCylinder(id: string, radius: number, height: number): SolidEntity {
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: 0,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "cylinder", radius, height },
  };
}

describe("shellSolidMesh", () => {
  it("shells a 10x10x10 box with Top face removed and matches exact analytical volume", () => {
    const box = makeBox("b1", 10, 10, 10);
    const topo = solidTopology(box, 0.05);
    const topFaces = selectShellFaces(topo, "top");
    expect(topFaces).toHaveLength(1);

    const res = shellSolidMesh(box, 1, topFaces, 0.05);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.removedFaces).toBe(1);

    const props = massPropertiesOf([res.solid])!;
    // Outer 10x10x10 = 1000 minus inner 8x8x9 cavity = 576 -> 424
    expect(props.volume).toBeCloseTo(424, 2);
  });

  it("shells a 10x10x10 box with None removed (closed hollow box) with exact volume", () => {
    const box = makeBox("b2", 10, 10, 10);
    const res = shellSolidMesh(box, 1, [], 0.05);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.removedFaces).toBe(0);

    const props = massPropertiesOf([res.solid])!;
    // Outer 1000 minus inner 8x8x8 = 512 -> 488
    expect(props.volume).toBeCloseTo(488, 2);
  });

  it("shells a cylinder with Top removed within tessellation tolerance", () => {
    const cyl = makeCylinder("c1", 5, 10);
    const topo = solidTopology(cyl, 0.05);
    const topFaces = selectShellFaces(topo, "top");
    const res = shellSolidMesh(cyl, 1, topFaces, 0.05);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const props = massPropertiesOf([res.solid])!;
    const expected = Math.PI * 25 * 10 - Math.PI * 16 * 9;
    expect(Math.abs(props.volume - expected) / expected).toBeLessThan(0.03);
  });

  it("refuses zero, negative, or excessive wall thickness", () => {
    const box = makeBox("b3", 10, 10, 10);
    expect(shellSolidMesh(box, 0, []).ok).toBe(false);
    expect(shellSolidMesh(box, -1, []).ok).toBe(false);
    expect(shellSolidMesh(box, 5, []).ok).toBe(false);
    expect(shellSolidMesh(box, 6, []).ok).toBe(false);
  });
});

describe("draftSolidFaces", () => {
  it("drafts all vertical side faces of a 10x10x10 box by +10 deg along +Z", () => {
    const box = makeBox("b4", 10, 10, 10);
    const topo = solidTopology(box, 0.05);
    const sideFaces = selectDraftSideFaces(topo, { x: 0, y: 0, z: 1 });
    expect(sideFaces).toHaveLength(4);

    const angleRad = (10 * Math.PI) / 180;
    const res = draftSolidFaces(box, sideFaces, angleRad, { x: 0, y: 0, z: 1 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.draftedFaces).toBe(4);

    const a1 = 10;
    const a2 = 10 + 2 * 10 * Math.tan(angleRad);
    const expectedVol = (10 / 3) * (a1 * a1 + a1 * a2 + a2 * a2);
    const props = massPropertiesOf([res.solid])!;
    expect(props.volume).toBeCloseTo(expectedVol, 1);
    expect(props.max.z).toBeCloseTo(10, 4);
    expect(props.min.z).toBeCloseTo(0, 4);
  });

  it("drafts with negative angle (shrinking top) and refuses invalid angles or top-only face", () => {
    const box = makeBox("b5", 10, 10, 10);
    const topo = solidTopology(box, 0.05);
    const sideFaces = selectDraftSideFaces(topo, { x: 0, y: 0, z: 1 });

    const resNeg = draftSolidFaces(box, sideFaces, (-5 * Math.PI) / 180, { x: 0, y: 0, z: 1 });
    expect(resNeg.ok).toBe(true);
    if (resNeg.ok) {
      expect(massPropertiesOf([resNeg.solid])!.volume).toBeLessThan(1000);
    }

    expect(draftSolidFaces(box, sideFaces, 0, { x: 0, y: 0, z: 1 }).ok).toBe(false);
    expect(draftSolidFaces(box, sideFaces, (86 * Math.PI) / 180, { x: 0, y: 0, z: 1 }).ok).toBe(false);

    const topOnly = selectShellFaces(topo, "top");
    expect(draftSolidFaces(box, topOnly, (5 * Math.PI) / 180, { x: 0, y: 0, z: 1 }).ok).toBe(false);
  });
});
