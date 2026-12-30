import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import { DEFAULT_APPEARANCE, makeArc, makeCircle, makeLine, makePolyline } from "../scene/entity";
import { historyFor } from "../commands/historyFor";
import { CommandSession } from "../../commands/session";
import { runGesture } from "../../commands/gesture";
import { nodeParameterizeCommand } from "../../commands/graph/nodeCommands";
import {
  buildRigFromEntities,
  collectSelectedParametricPoints,
  drawNodeIdOfEntity,
  traceUpstreamControls,
} from "./parametricRig";
import { evaluateGraph } from "./evaluate";
import { emptyGraph } from "./nodeGraph";

describe("parametricRig", () => {
  it("builds valid parametric subgraphs for line, circle, rectangle, and arc and traces controls", () => {
    const line = makeLine("e1", { x: 0, y: 0 }, { x: 1000, y: 500 }, "0");
    const circle = makeCircle("e2", { x: 500, y: 200 }, 300, "0");
    const rect = makePolyline(
      "e3",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 2000, y: 0, bulge: 0 },
        { x: 2000, y: 1000, bulge: 0 },
        { x: 0, y: 1000, bulge: 0 },
      ],
      true,
      "0",
    );
    const arc = makeArc(
      "e4",
      { center: { x: 100, y: 100 }, radius: 250, startAngle: 0, endAngle: Math.PI / 2 },
      "0",
    );

    const built = buildRigFromEntities(emptyGraph(), [line, circle, rect, arc]);
    expect(built.convertedIds).toEqual(["e1", "e2", "e3", "e4"]);
    expect(built.skippedCount).toBe(0);

    let seq = 1;
    const evalRes = evaluateGraph(built.graph, { nextId: () => `g${seq++}`, layerId: "0" });
    expect(evalRes.refusal).toBeNull();
    expect(evalRes.entities).toHaveLength(4);

    const circleEnt = evalRes.entities.find((e) => e.type === "circle")!;
    const drawId = drawNodeIdOfEntity(circleEnt)!;
    expect(drawId).toBeTruthy();

    const traced = traceUpstreamControls(built.graph, drawId);
    expect(traced.points).toHaveLength(1);
    expect(traced.points[0]!.x).toBe(500);
    expect(traced.points[0]!.y).toBe(200);
    expect(traced.numbers).toHaveLength(1);
    expect(traced.numbers[0]!.value).toBe(300);

    const byId = new Map(evalRes.entities.map((e) => [e.id, e]));
    const pts = collectSelectedParametricPoints(built.graph, new Set([circleEnt.id]), (id) => byId.get(id));
    expect(pts).toHaveLength(1);
    expect(pts[0]!.point).toEqual({ x: 500, y: 200 });
  });

  it("runs graph.parameterize as one undoable step restoring the original plain entity", async () => {
    const drawing = new Drawing("rig-1", "Rig");
    drawing.setLayers(defaultLayers());
    const ln = {
      ...makeLine("orig-1", { x: 0, y: 0 }, { x: 1200, y: 0 }, "0"),
      ...DEFAULT_APPEARANCE,
    };
    drawing.addMany([ln]);
    drawing.setSelection([ln.id]);

    const history = historyFor(drawing);
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });

    await runGesture(session, nodeParameterizeCommand, []);
    expect(drawing.get("orig-1")).toBeUndefined();
    expect(drawing.nodeGraph().nodes.length).toBeGreaterThanOrEqual(8);
    expect([...drawing.modelSpace().all()].some((e) => e.generatedBy?.startsWith("node:"))).toBe(true);

    history.undo();
    expect(drawing.get("orig-1")).toBeDefined();
    expect(drawing.nodeGraph().nodes).toHaveLength(0);
  });
});
