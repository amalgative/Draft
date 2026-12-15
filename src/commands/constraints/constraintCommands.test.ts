import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import {
  makeCircle,
  makeLine,
  type LineEntity,
  type PolylineEntity,
  type SolidEntity,
} from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { serialize, deserialize } from "../../io/amdr";
import type { SystemDefinition } from "../../engine/system/systemDefinition";
import {
  autoConstrainCommand,
  dcDistanceCommand,
  dcRadiusCommand,
  dimConstraintCommand,
  gcFixCommand,
  gcHorizontalCommand,
  gcPerpendicularCommand,
  geoConstraintCommand,
} from "./constraintCommands";
import { flexCommand } from "../system/flexCommands";
import { flexTestCommand } from "../system/flexTestCommand";
import { rectangleCommand } from "../draw/polyline";
import { selectCommand } from "../modify/selectCommand";
import { extrudeCommand } from "../draw3d/extrudeCommand";
import type { CommandDef } from "../types";

const settle = () => new Promise((r) => setTimeout(r, 0));

function makeHarness(system: SystemDefinition | null = null) {
  const drawing = new Drawing("d1", "Constraints");
  if (system) drawing.setSystem(system);
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  const errors = () => echoes.filter((e) => e.kind === "error").map((e) => e.text).join("\n");
  return { drawing, session, echoes, errors };
}

async function drive(session: CommandSession, cmd: CommandDef, lines: readonly string[], keep = false) {
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  if (!keep && !session.idle) session.cancel();
  await settle();
  await running;
}

describe("GEOCONSTRAINT & DIMCONSTRAINT commands", () => {
  it("applies geometric constraints (Fix, Horizontal, Vertical, Coincident) and supports List/Remove/Clear + undo/redo", async () => {
    const { drawing, session, echoes } = makeHarness();
    const history = historyFor(drawing);
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 2 }, "0");
    const l2 = makeLine("l2", { x: 12, y: 4 }, { x: 12, y: 12 }, "0");
    drawing.add(l1);
    drawing.add(l2);

    // Fix l1.a at (0,0)
    await drive(session, geoConstraintCommand, ["Fix", "0,0"]);
    // Make l1 horizontal (y_start == y_end -> both end at y=0)
    await drive(session, geoConstraintCommand, ["Horizontal", "0,0", "10,2"]);
    // Coincident l2.start onto l1.end
    await drive(session, geoConstraintCommand, ["Coincident", "12,4", "10,0"]);

    expect(drawing.constraints().length).toBe(3);
    const solvedL1 = drawing.get("l1") as LineEntity;
    const solvedL2 = drawing.get("l2") as LineEntity;
    expect(solvedL1.b.y).toBeCloseTo(0, 6);
    expect(solvedL2.a.x).toBeCloseTo(solvedL1.b.x, 6);
    expect(solvedL2.a.y).toBeCloseTo(solvedL1.b.y, 6);

    // List echoes count and constraints
    echoes.length = 0;
    await drive(session, geoConstraintCommand, ["List"]);
    expect(echoes.some((e) => e.text.includes("gc1: fix"))).toBe(true);
    expect(echoes.some((e) => e.text.includes("gc3: coincident"))).toBe(true);

    // Undo and redo last constraint cleanly
    history.undo();
    expect(drawing.constraints().length).toBe(2);
    history.redo();
    expect(drawing.constraints().length).toBe(3);

    // Remove one and Clear all
    await drive(session, geoConstraintCommand, ["Remove", "gc2"]);
    expect(drawing.constraints().map((c) => c.id)).toEqual(["gc1", "gc3"]);
    await drive(session, geoConstraintCommand, ["Clear"]);
    expect(drawing.constraints()).toHaveLength(0);
  });

  it("applies dimensional constraints, edits dimensions to flex geometry, and refuses conflicting additions", async () => {
    const { drawing, session, errors } = makeHarness();
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const c1 = makeCircle("c1", { x: 20, y: 20 }, 5, "0");
    drawing.add(l1);
    drawing.add(c1);

    await drive(session, geoConstraintCommand, ["Fix", "0,0"]);
    await drive(session, geoConstraintCommand, ["Horizontal", "0,0", "10,0"]);
    await drive(session, dimConstraintCommand, ["Distance", "0,0", "10,0", "25"]);

    const stretched = drawing.get("l1") as LineEntity;
    expect(stretched.b.x).toBeCloseTo(25, 6);
    expect(stretched.b.y).toBeCloseTo(0, 6);

    // Constrain circle radius then edit it
    await drive(session, dimConstraintCommand, ["Radius", "25,20", "8"]);
    expect((drawing.get("c1") as { radius: number }).radius).toBeCloseTo(8, 6);

    await drive(session, dimConstraintCommand, ["Edit", "dc1", "15"]);
    expect((drawing.get("l1") as LineEntity).b.x).toBeCloseTo(15, 6);

    // Attempt to force conflicting Distance on the same fixed-horizontal segment
    const countBefore = drawing.constraints().length;
    await drive(session, dimConstraintCommand, ["Distance", "0,0", "15,0", "99"]);
    expect(errors().length).toBeGreaterThan(0);
    expect(drawing.constraints().length).toBe(countBefore);
    expect((drawing.get("l1") as LineEntity).b.x).toBeCloseTo(15, 6);
  });

  it("integrates DIMCONSTRAINT Label with .amsys FLEX (updating sketch + associative EXTRUDE solid in one undo step) and FLEXTEST", async () => {
    const sys: SystemDefinition = {
      id: "sys-box",
      meta: { name: "ParamBox", category: "Test", version: 1, author: "", description: "" },
      parameters: [
        { id: "p-width", name: "Width", kind: "length", scope: "type", default: 10, range: { min: 5, max: 50 } },
      ],
      framework: { reference_planes: [], reference_lines: [], dimensions: [] },
      nested: [],
      host: null,
      representations: [],
    };
    const { drawing, session, echoes } = makeHarness(sys);
    const history = historyFor(drawing);

    // Draw closed 10x6 rectangle polyline
    await drive(session, rectangleCommand, ["0,0", "10,6"]);
    const poly = [...drawing.modelSpace().all()].find((e): e is PolylineEntity => e.type === "polyline")!;

    // Constrain rectangle: Fix origin v0=(0,0), v1 horizontal with v0 & dx=Width, v2 vertical above v1, v3 vertical above v0 & horizontal with v2
    await drive(session, geoConstraintCommand, ["Fix", "0,0"]);
    await drive(session, geoConstraintCommand, ["Horizontal", "0,0", "10,0"]);
    await drive(session, geoConstraintCommand, ["Vertical", "10,0", "10,6"]);
    await drive(session, geoConstraintCommand, ["Vertical", "0,0", "0,6"]);
    await drive(session, geoConstraintCommand, ["Horizontal", "0,6", "10,6"]);
    await drive(session, dimConstraintCommand, ["Horizontal", "0,0", "10,0", "10"]);
    await drive(session, dimConstraintCommand, ["Vertical", "0,0", "0,6", "6"]);
    await drive(session, dimConstraintCommand, ["Label", "dc1", "Width"]);

    // Extrude rectangle into an associative 3D solid (height 12)
    await drive(session, selectCommand, ["all", ""], true);
    await drive(session, extrudeCommand, ["12"]);
    const solidBefore = [...drawing.modelSpace().all()].find(
      (e): e is SolidEntity => e.type === "solid" && !e.consumedBy,
    )!;
    expect(solidBefore.primitive.kind).toBe("extrusion");
    if (solidBefore.primitive.kind === "extrusion") {
      const xsBefore = solidBefore.primitive.loop.map((v) => v.x);
      expect(Math.max(...xsBefore) - Math.min(...xsBefore)).toBeCloseTo(10, 5);
    }

    // FLEX Width -> 30 updates BOTH 2D polyline and associative 3D solid in ONE undo step
    await drive(session, flexCommand, ["Width", "30"]);
    const polyAfter = drawing.get(poly.id) as PolylineEntity;
    expect(Math.max(...polyAfter.vertices.map((v) => v.x))).toBeCloseTo(30, 5);

    const solidAfter = drawing.get(solidBefore.id) as SolidEntity;
    expect(solidAfter.primitive.kind).toBe("extrusion");
    if (solidAfter.primitive.kind === "extrusion") {
      const xsAfter = solidAfter.primitive.loop.map((v) => v.x);
      expect(Math.max(...xsAfter) - Math.min(...xsAfter)).toBeCloseTo(30, 5);
    }

    // Undo FLEX -> restores both 2D profile width and 3D solid width back to 10
    history.undo();
    const polyUndo = drawing.get(poly.id) as PolylineEntity;
    expect(Math.max(...polyUndo.vertices.map((v) => v.x))).toBeCloseTo(10, 5);
    const solidUndo = drawing.get(solidBefore.id) as SolidEntity;
    if (solidUndo.primitive.kind === "extrusion") {
      const xsUndo = solidUndo.primitive.loop.map((v) => v.x);
      expect(Math.max(...xsUndo) - Math.min(...xsUndo)).toBeCloseTo(10, 5);
    }

    // FLEXTEST checks constraints across parameter range (notChecked no longer says constraints skipped)
    echoes.length = 0;
    await drive(session, flexTestCommand, [""]);
    const reportOut = echoes.map((e) => e.text).join("\n");
    expect(reportOut).not.toContain("2D constraints are not checked");
    expect(reportOut).toContain("0 errors, 0 warnings.");
    expect(reportOut).toContain("ParamBox flexes: no errors.");

    // Round-trip via .amdr serialize/deserialize preserves all constraints
    const dto = serialize(drawing);
    expect(dto.constraints?.length).toBe(drawing.constraints().length);
    const { drawing: reopened } = deserialize(dto, "reopened");
    expect(reopened.constraints()).toEqual(drawing.constraints());

    // Drawings without constraints keep the serialized DTO sparse (no constraints key)
    const bare = serialize(new Drawing("d2", "Bare"));
    expect("constraints" in bare).toBe(false);
  });

  it("supports 1-click geometric and dimensional constraint commands directly without mode prompts", async () => {
    const { drawing, session } = makeHarness();
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 2 }, "0");
    const l2 = makeLine("l2", { x: 0, y: 0 }, { x: 2, y: 10 }, "0");
    const c1 = makeCircle("c1", { x: 20, y: 0 }, 5, "0");
    drawing.add(l1);
    drawing.add(l2);
    drawing.add(c1);

    await drive(session, gcFixCommand, ["0,0"]);
    await drive(session, gcHorizontalCommand, ["0,0", "10,2"]);
    await drive(session, gcPerpendicularCommand, ["5,0", "1,5"]);
    await drive(session, dcDistanceCommand, ["0,0", "10,0", "18"]);
    await drive(session, dcRadiusCommand, ["25,0", "7"]);

    expect(drawing.constraints().map((c) => c.kind)).toEqual([
      "fix",
      "horizontal",
      "perpendicular",
      "distance",
      "radius",
    ]);
    const solvedL1 = drawing.get("l1") as LineEntity;
    expect(solvedL1.b.x).toBeCloseTo(18, 5);
    expect(solvedL1.b.y).toBeCloseTo(0, 5);
    expect((drawing.get("c1") as { radius: number }).radius).toBeCloseTo(7, 5);

    historyFor(drawing).undo();
    expect((drawing.get("c1") as { radius: number }).radius).toBeCloseTo(5, 5);
    expect(drawing.constraints()).toHaveLength(4);
  });

  it("AUTOCONSTRAIN infers non-redundant geometric constraints on selected 2D entities with undo", async () => {
    const { drawing, session } = makeHarness();
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0.04 }, "0");
    const l2 = makeLine("l2", { x: 10, y: 0.04 }, { x: 10, y: 8 }, "0");
    drawing.addMany([l1, l2]);

    await drive(session, selectCommand, ["all", ""], true);
    await drive(session, autoConstrainCommand, []);
    expect(drawing.constraints().length).toBeGreaterThanOrEqual(2);
    expect(drawing.constraints().some((c) => c.kind === "coincident")).toBe(true);
    expect((drawing.get("l1") as LineEntity).b.y).toBeCloseTo((drawing.get("l1") as LineEntity).a.y, 4);

    historyFor(drawing).undo();
    expect(drawing.constraints()).toHaveLength(0);
  });
});
