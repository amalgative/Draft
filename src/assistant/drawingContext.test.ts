import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeCircle, makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { buildContextualQuestion, summarizeDrawingContext } from "./drawingContext";

describe("drawingContext", () => {
  it("summarizes space, types, layers, blocks, sheets, named views, and extents", () => {
    const d = new Drawing("d1", "Plan");
    d.add(makeLine("l1", pt(0, 0), pt(10, 0), "0"));
    d.add(makeCircle("c1", pt(5, 5), 3, "0"));
    d.setSelection(["l1"]);
    d.setBlock({ id: "Bolt", name: "Bolt", basePoint: pt(0, 0), entities: [] });

    const summary = summarizeDrawingContext(d);
    expect(summary).toContain("space=Model; entities=2; selected=1");
    expect(summary).toContain("types=circle:1, line:1");
    expect(summary).toContain("layers=0:2");
    expect(summary).toContain("blocks=1;");
    expect(summary).toContain("extents=0.00,0.00..10.00,8.00");

    const prompt = buildContextualQuestion(d, "Add centerlines");
    expect(prompt).toContain("[Drawing context]");
    expect(prompt).toContain("Add centerlines");
  });

  it("handles an empty drawing cleanly", () => {
    const d = new Drawing("d2", "Empty");
    const summary = summarizeDrawingContext(d);
    expect(summary).toContain("entities=0; selected=0");
    expect(summary).toContain("extents=empty");
    expect(summary).toContain("docKind=amdr");
  });

  it("includes node graph text, locked node ids, and project brief", () => {
    const d = new Drawing("d3", "Graph");
    d.setNodeGraph({
      nodes: [
        { id: "n1", type: "number", params: { value: 12 }, locked: true },
        { id: "n2", type: "number", params: { value: 4 } },
      ],
      wires: [],
    });
    const summary = summarizeDrawingContext(d, { projectBrief: "Metric mm architectural plan" });
    expect(summary).toContain("[Node graph]");
    expect(summary).toContain("lockedNodes=n1");
    expect(summary).toContain("n1 = number(value: 12) [locked]");
    expect(summary).toContain("[Project brief]");
    expect(summary).toContain("Metric mm architectural plan");
  });
});
