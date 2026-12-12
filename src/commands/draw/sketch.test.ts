import { describe, expect, it } from "vitest";
import { sketchCommand } from "./sketchCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { MAX_SKETCH_VERTICES } from "../../engine/geometry/sketchTrail";
import type { PolylineEntity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §5.15's SKETCH, driven through the session.
 *
 * ⚠ The point of driving it rather than testing `SketchTrail` alone: the trail
 * is fed from `onPreview`, which the SESSION calls. If the command ever stopped
 * being handed cursor motion — a new request kind, a pane that stopped
 * forwarding — the unit tests would stay green and the command would record a
 * two-vertex line. This file is what watches that seam.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

const polylines = (d: Drawing): PolylineEntity[] =>
  [...d.all()].filter((e): e is PolylineEntity => e.type === "polyline");

/** Drag the cursor along y=0 from x=`from` to x=`to` in `n` samples. */
async function drag(session: CommandSession, from: number, to: number, n: number) {
  for (let i = 1; i <= n; i++) {
    session.pointerMove({ x: from + ((to - from) * i) / n, y: 0 });
  }
  await settle();
}

describe("§5.15 one stroke becomes a polyline", () => {
  it("records a vertex per increment of movement", async () => {
    const { drawing, session } = harness();
    const running = session.run(sketchCommand);

    await settle();
    session.submitText("10"); // increment
    await settle();
    session.submitText("0,0"); // pen down
    await settle();
    await drag(session, 0, 100, 200); // 100 units at 0.5-unit samples
    session.submitText("100,0"); // pen up
    await settle();
    session.cancel(); // done
    await running;

    const [line] = polylines(drawing);
    expect(line).toBeDefined();
    expect(line.closed).toBe(false);
    // 0 and every 10 to 100 — the pen-up point coincides with the last sample.
    expect(line.vertices.map((v) => v.x)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    // ⚠ Straight segments: the curve is in the sampling, never in a bulge.
    expect(line.vertices.every((v) => v.bulge === 0)).toBe(true);
  });

  it("⚠ ends where the pen LIFTED, not at the last sample", async () => {
    const { drawing, session } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("10");
    await settle();
    session.submitText("0,0");
    await settle();
    await drag(session, 0, 25, 50);
    // Lifting at 27 — three units past the vertex at 20, inside the increment.
    session.submitText("27,0");
    await settle();
    session.cancel();
    await running;

    const [line] = polylines(drawing);
    expect(line.vertices.map((v) => v.x)).toEqual([0, 10, 20, 27]);
  });

  it("draws nothing and says so when the pen never moved", async () => {
    const { drawing, session, echoes } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("5");
    await settle();
    session.submitText("4,4");
    await settle();
    session.submitText("4,4"); // up in the same place
    await settle();
    session.cancel();
    await running;

    expect(polylines(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toContain("pen did not move");
  });
});

describe("§5.15 strokes, and what ending discards", () => {
  it("⚠⚠ ending at the PEN DOWN prompt keeps every stroke drawn so far", async () => {
    // The one ordering in which this command could lose work that cannot simply
    // be redrawn. Escape there means "done", not "throw away".
    const { drawing, session } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("10");

    for (const y of [0, 1]) {
      await settle();
      session.submitText(`0,${y * 50}`);
      await settle();
      for (let i = 1; i <= 40; i++) session.pointerMove({ x: i, y: y * 50 });
      await settle();
      session.submitText(`40,${y * 50}`);
    }
    await settle();
    session.cancel(); // "done"
    await running;

    expect(polylines(drawing)).toHaveLength(2);
  });

  it("⚠⚠ several strokes are ONE undoable step", async () => {
    // A coastline drawn in three passes is three entities and one Ctrl+Z (§4.2).
    const { drawing, session } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("10");
    for (const y of [0, 1, 2]) {
      await settle();
      session.submitText(`0,${y * 50}`);
      await settle();
      for (let i = 1; i <= 40; i++) session.pointerMove({ x: i, y: y * 50 });
      await settle();
      session.submitText(`40,${y * 50}`);
    }
    await settle();
    session.cancel();
    await running;

    expect(polylines(drawing)).toHaveLength(3);
    historyFor(drawing).undo();
    expect(polylines(drawing)).toHaveLength(0);
  });

  it("cancelling DURING a stroke drops that stroke only", async () => {
    const { drawing, session } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("10");

    // One good stroke.
    await settle();
    session.submitText("0,0");
    await settle();
    for (let i = 1; i <= 40; i++) session.pointerMove({ x: i, y: 0 });
    await settle();
    session.submitText("40,0");

    // A second, abandoned mid-stroke.
    await settle();
    session.submitText("0,50");
    await settle();
    for (let i = 1; i <= 40; i++) session.pointerMove({ x: i, y: 50 });
    await settle();
    session.cancel(); // abandons the stroke, pen comes back up
    await settle();
    session.cancel(); // now at the pen-down prompt: done
    await running;

    const lines = polylines(drawing);
    expect(lines).toHaveLength(1);
    expect(lines[0].vertices.every((v) => v.y === 0)).toBe(true);
  });
});

describe("§5.15 the vertex budget, through the command", () => {
  it("⚠ caps the committed polyline and REPORTS the coarsening", async () => {
    const { drawing, session, echoes } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("1"); // a fine increment...
    await settle();
    session.submitText("0,0");
    await settle();
    // ...over a run long enough to overflow it several times.
    for (let i = 1; i <= MAX_SKETCH_VERTICES * 3; i++) session.pointerMove({ x: i, y: 0 });
    await settle();
    session.submitText(`${MAX_SKETCH_VERTICES * 3},0`);
    await settle();
    session.cancel();
    await running;

    const [line] = polylines(drawing);
    expect(line.vertices.length).toBeLessThanOrEqual(MAX_SKETCH_VERTICES + 1);
    expect(echoes.join(" ")).toContain("vertex limit");
  });

  it("⚠ says NOTHING about coarsening for a stroke inside the budget", async () => {
    const { session, echoes } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("10");
    await settle();
    session.submitText("0,0");
    await settle();
    await drag(session, 0, 100, 200);
    session.submitText("100,0");
    await settle();
    session.cancel();
    await running;

    expect(echoes.join(" ")).not.toContain("vertex limit");
  });
});

describe("§5.15 the increment is validated at the prompt", () => {
  it("refuses zero and re-asks rather than drawing", async () => {
    const { drawing, session, echoes } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("0");
    await settle();
    // Still asking: a valid increment is accepted next, and the command runs on.
    session.submitText("10");
    await settle();
    session.submitText("0,0");
    await settle();
    await drag(session, 0, 30, 60);
    session.submitText("30,0");
    await settle();
    session.cancel();
    await running;

    expect(echoes.join(" ")).toContain("greater than zero");
    expect(polylines(drawing)).toHaveLength(1);
  });
});
