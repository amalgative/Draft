import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeText, type BlockRefEntity, type SolidEntity } from "../engine/scene/entity";
import { makeLayer } from "../engine/scene/layer";
import { auditDrawingScene, autoFixSceneIssues } from "./sceneAudit";

describe("AI Visual Self-Critique Scene Auditor", () => {
  it("detects and auto-fixes entourage inside buildings, overlapping text, and missing ground context", () => {
    const d = new Drawing("audit-1", "Audit Test");
    d.addLayer(makeLayer("ENTOURAGE_3D", "#16a34a"));
    const bldg: SolidEntity = {
      id: d.nextId(),
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      elevation: 0,
      at: { x: 5000, y: 5000 },
      rotation: 0,
      primitive: { kind: "box", length: 10000, width: 10000, height: 3000 },
    };
    const badTree: BlockRefEntity = {
      id: d.nextId(),
      type: "blockref",
      layerId: "ENTOURAGE_3D",
      ...DEFAULT_APPEARANCE,
      definitionId: "ENT_DECIDUOUS_TREE",
      at: { x: 4000, y: 4000 },
      rotation: 0,
      scale: { x: 1, y: 1 },
      elevation: 0,
    };
    d.modelSpace().put(bldg);
    d.modelSpace().put(badTree);
    d.modelSpace().put(makeText(d.nextId(), { x: 0, y: 0 }, "Label A", 250, "0"));
    d.modelSpace().put(makeText(d.nextId(), { x: 0, y: 10 }, "Label B", 250, "0"));

    const report = auditDrawingScene(d, { groundStyle: "shadow" });
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.code === "ENTOURAGE_IN_BUILDING")).toBe(true);
    expect(report.issues.some((i) => i.code === "OVERLAPPING_TEXT")).toBe(true);
    expect(report.issues.some((i) => i.code === "MISSING_GROUND_CONTEXT")).toBe(true);

    const fix = autoFixSceneIssues(d, report);
    expect(fix.fixedCount).toBeGreaterThanOrEqual(3);
    expect(d.modelSpace().get(badTree.id)).toBeUndefined();
  });
});
