import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { auditDrawing } from "./auditDrawing";
import { History } from "../commands/history";
import { BY_LAYER } from "./entity";

const base = (id: string, layerId = "0") => ({
  id,
  layerId,
  color: BY_LAYER,
  lineweight: BY_LAYER,
  linetype: BY_LAYER,
});

describe("auditDrawing", () => {
  it("reports zero errors on a clean drawing", () => {
    const d = new Drawing("d1", "d1");
    d.add({ ...base("e1"), type: "line", a: { x: 0, y: 0 }, b: { x: 10, y: 0 } });
    const report = auditDrawing(d, false);
    expect(report.errorsFound).toBe(0);
    expect(report.errorsFixed).toBe(0);
    expect(report.entitiesChecked).toBe(1);
  });

  it("detects without mutating when repair is false", () => {
    const d = new Drawing("d1", "d1");
    d.add({
      ...base("e1", "ghost-layer"),
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 10, y: 0 },
      group: "   ",
    });
    const report = auditDrawing(d, false);
    expect(report.errorsFound).toBe(2);
    expect(report.errorsFixed).toBe(0);
    expect(d.get("e1")?.layerId).toBe("ghost-layer");
    expect(d.get("e1")?.group).toBe("   ");
  });

  it("repairs all 7 defect categories and supports undo/redo via History", () => {
    const d = new Drawing("d1", "d1");
    const history = new History();

    // Clean boundary & valid entity
    d.add({ ...base("validLine"), type: "line", a: { x: 0, y: 0 }, b: { x: 10, y: 0 } });
    // 1. Missing layer + 7. empty group
    d.add({
      ...base("badLayer", "missing-layer"),
      type: "line",
      a: { x: 0, y: 5 },
      b: { x: 10, y: 5 },
      group: "",
    });
    // 2. Missing text style
    d.add({
      ...base("badStyle"),
      type: "text",
      at: { x: 0, y: 0 },
      rotation: 0,
      height: 2,
      content: "hi",
      styleId: "missing-style",
      hAlign: "left",
      vAlign: "baseline",
    });
    // 3. Orphan block ref
    d.add({
      ...base("orphanRef"),
      type: "blockref",
      definitionId: "missing-block",
      at: { x: 0, y: 0 },
      rotation: 0,
      scale: { x: 1, y: 1 },
    });
    // 4. Degenerate line (zero length) + empty hatch
    d.add({ ...base("zeroLine"), type: "line", a: { x: 2, y: 2 }, b: { x: 2, y: 2 } });
    // 5. Broken hatch boundary
    d.add({
      ...base("badHatch"),
      type: "hatch",
      patternName: "SOLID",
      patternScale: 1,
      patternAngle: 0,
      patternOrigin: { x: 0, y: 0 },
      islandMode: "normal",
      boundaryIds: ["validLine", "deleted-boundary"],
      loops: [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }]],
    });
    // 6. Orphan 2D constraint
    d.setConstraints([
      {
        id: "c-bad",
        kind: "parallel",
        lineA: "validLine",
        lineB: "no-such-line",
      },
    ]);

    const report = auditDrawing(d, true, history);
    expect(report.errorsFound).toBe(7);
    expect(report.errorsFixed).toBe(7);

    expect(d.get("badLayer")?.layerId).toBe("0");
    expect(d.get("badLayer")?.group).toBeUndefined();
    expect((d.get("badStyle") as { styleId: string } | undefined)?.styleId).toBe("Standard");
    expect(d.get("orphanRef")).toBeUndefined();
    expect(d.get("zeroLine")).toBeUndefined();
    expect((d.get("badHatch") as { boundaryIds: string[] } | undefined)?.boundaryIds).toEqual([
      "validLine",
    ]);
    expect(d.constraints()).toEqual([]);

    // Undo restores everything cleanly
    history.undo();
    expect(d.get("badLayer")?.layerId).toBe("missing-layer");
    expect(d.get("orphanRef")).toBeDefined();
    expect(d.get("zeroLine")).toBeDefined();
    expect(d.constraints()).toHaveLength(1);

    // Redo reapplies repairs
    history.redo();
    expect(d.get("badLayer")?.layerId).toBe("0");
    expect(d.get("orphanRef")).toBeUndefined();
    expect(d.constraints()).toEqual([]);
  });

  it("audits entities and constraints inside block definitions and detaches dangling dim refs", () => {
    const d = new Drawing("d1", "d1");
    d.setBlock({
      id: "b1",
      name: "B1",
      basePoint: { x: 0, y: 0 },
      entities: [
        { ...base("be1", "no-layer"), type: "circle", center: { x: 0, y: 0 }, radius: 3 },
        { ...base("be2"), type: "circle", center: { x: 0, y: 0 }, radius: 0 },
      ],
      constraints: [
        { id: "bc1", kind: "radius", entityId: "be2", value: 1 },
      ],
    });
    // Put directly into space to simulate a loaded drawing with a dangling dim ref
    // (d.add eagerly runs derive(), which detaches missing refs on insertion).
    d.modelSpace().put({
      ...base("dim1"),
      type: "dimension",
      dimType: "linear",
      origin1: { x: 0, y: 0 },
      origin2: { x: 5, y: 0 },
      linePoint: { x: 2, y: 2 },
      ref1: { entityId: "missing-ent", gripIndex: 0 },
      styleId: "missing-dim-style",
      measurement: 5,
    });

    const report = auditDrawing(d, true);
    expect(report.errorsFound).toBe(5);
    const block = d.block("b1")!;
    expect(block.entities).toHaveLength(1);
    expect(block.entities[0]!.layerId).toBe("0");
    expect(block.constraints).toEqual([]);
    const dim = d.get("dim1") as { styleId: string; ref1?: unknown };
    expect(dim.styleId).toBe("Standard");
    expect(dim.ref1).toBeUndefined();
  });
});
