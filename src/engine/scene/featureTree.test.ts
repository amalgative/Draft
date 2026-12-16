import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, makePolyline, type SolidEntity } from "./entity";
import { profileLoop } from "./profile";
import { massPropertiesOf } from "./massProperties";
import { filletSolidMesh } from "./fillet";
import {
  applyFeatureParam,
  buildFeatureTree,
  editableFeatureParams,
  flattenFeatureTree,
  regenerateFeatureTree,
} from "./featureTree";

describe("Parametric Feature Tree & sketch-to-3D auto-regeneration", () => {
  it("builds a hierarchical tree linking constrained 2D sketches to 3D solids and fillets", () => {
    const d = new Drawing("d", "D");
    const rect = makePolyline(
      "sk-rect",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ],
      true,
      "0",
    );

    const extId = "sol-ext";
    const filletId = "sol-fillet";

    const consumedRect = { ...rect, consumedBy: extId };
    const extPrim: SolidEntity["primitive"] = {
      kind: "extrusion",
      profileId: rect.id,
      loop: profileLoop(rect) ?? rect.vertices,
      height: 5,
    };
    const extSolid: SolidEntity = {
      id: extId,
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      elevation: 0,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: extPrim,
      consumedBy: filletId,
    };

    const fil = filletSolidMesh(extPrim, 1);
    expect(fil.ok).toBe(true);
    if (!fil.ok) return;

    const filletSolid: SolidEntity = {
      id: filletId,
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      elevation: 0,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: {
        kind: "fillet",
        sourceId: extId,
        radius: 1,
        mesh: fil.mesh,
        plan: [],
      },
    };

    d.addMany([consumedRect, extSolid, filletSolid]);
    d.setConstraints([
      {
        id: "c-fix0",
        kind: "fix",
        point: { entityId: rect.id, part: "vertex", index: 0 },
        x: 0,
        y: 0,
      },
      {
        id: "c-len",
        kind: "dx",
        a: { entityId: rect.id, part: "vertex", index: 0 },
        b: { entityId: rect.id, part: "vertex", index: 1 },
        value: 20,
      },
      {
        id: "c-h01",
        kind: "horizontal",
        a: { entityId: rect.id, part: "vertex", index: 0 },
        b: { entityId: rect.id, part: "vertex", index: 1 },
      },
      {
        id: "c-v12",
        kind: "vertical",
        a: { entityId: rect.id, part: "vertex", index: 1 },
        b: { entityId: rect.id, part: "vertex", index: 2 },
      },
      {
        id: "c-h23",
        kind: "horizontal",
        a: { entityId: rect.id, part: "vertex", index: 2 },
        b: { entityId: rect.id, part: "vertex", index: 3 },
      },
      {
        id: "c-v30",
        kind: "vertical",
        a: { entityId: rect.id, part: "vertex", index: 3 },
        b: { entityId: rect.id, part: "vertex", index: 0 },
      },
      {
        id: "c-dy",
        kind: "dy",
        a: { entityId: rect.id, part: "vertex", index: 0 },
        b: { entityId: rect.id, part: "vertex", index: 3 },
        value: 10,
      },
    ]);

    const tree = buildFeatureTree(d);
    expect(tree).toHaveLength(1);
    expect(tree[0]!.id).toBe(filletId);
    expect(tree[0]!.children[0]!.id).toBe(extId);
    expect(tree[0]!.children[0]!.children[0]!.id).toBe(rect.id);
    expect(tree[0]!.children[0]!.children[0]!.constraintIds.length).toBeGreaterThanOrEqual(2);

    const flat = flattenFeatureTree(tree);
    expect(flat.map((n) => n.id)).toEqual([filletId, extId, rect.id]);

    const vBefore = massPropertiesOf([d.get(filletId) as SolidEntity])!.volume;

    // Solve dx=20 constraint and regenerate -> cascades rect (20x10) -> extrusion -> fillet
    const regen = regenerateFeatureTree(d);
    expect(regen.solvedConstraints).toBe(true);
    expect(regen.updatedEntities).toBe(1);

    const extAfter = d.get(extId) as SolidEntity;
    expect(extAfter.primitive.kind).toBe("extrusion");
    if (extAfter.primitive.kind === "extrusion") {
      const maxX = Math.max(...extAfter.primitive.loop.map((p) => p.x));
      expect(maxX).toBeCloseTo(20, 3);
    }

    const vAfter = massPropertiesOf([d.get(filletId) as SolidEntity])!.volume;
    expect(vAfter).toBeGreaterThan(vBefore * 1.8);
  });

  it("reads and updates editable solid feature parameters and propagates changes", () => {
    const d = new Drawing("d2", "D2");
    const box: SolidEntity = {
      id: "b1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      elevation: 0,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 4, width: 5, height: 6 },
    };
    d.add(box);
    expect(editableFeatureParams(box)).toEqual({ length: 4, width: 5, height: 6 });

    const updated = applyFeatureParam(box, "height", 12, (id) => d.get(id));
    expect(updated).not.toBeNull();
    expect(massPropertiesOf([updated!])!.volume).toBeCloseTo(240, 2);
    expect(applyFeatureParam(box, "length", -3)).toBeNull();
  });
});
