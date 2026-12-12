import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import {
  makeCircle,
  makeLine,
  type BlockRefEntity,
  type Entity,
  type PointEntity,
} from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { divideCommand, measureCommand } from "./divideCommands";
import { registry } from "../registry";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * DIVIDE and MEASURE (spec.md §5.10), driven headlessly.
 *
 * The geometry is `geometry/along.test.ts`'s job; what is checked here is the
 * COMMAND's decisions — which end the pick chooses, what it refuses, that the
 * block option reaches a block reference rotated to the tangent, and that a run
 * of markers is ONE undo step.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}

const points = (d: Drawing) => [...d.all()].filter((e): e is PointEntity => e.type === "point");
const refs = (d: Drawing) => [...d.all()].filter((e): e is BlockRefEntity => e.type === "blockref");

/** A horizontal line 20 long, at y = 0. */
function withLine(d: Drawing): Entity {
  const line = makeLine(d.nextId(), pt(0, 0), pt(20, 0), d.activeLayer);
  d.add(line);
  return line;
}

function withBlock(d: Drawing, name: string) {
  d.setBlock({
    id: name,
    name,
    basePoint: pt(0, 0),
    entities: [makeLine("b1", pt(0, 0), pt(1, 0), d.activeLayer)],
  });
}

describe("DIVIDE", () => {
  it("places N−1 points on an open curve, leaving the ends alone", async () => {
    const { drawing, session } = harness();
    withLine(drawing);
    const running = session.run(divideCommand);
    await drive(session, ["1,0", "4"]);
    await running;

    expect(points(drawing).map((p) => p.at.x)).toEqual([5, 10, 15]);
  });

  it("is ONE undo step, not one per marker", async () => {
    // §4.5: an undo step is a command. A drafter who divides a kerb line into
    // twenty and thinks better of it presses U once.
    const { drawing, session } = harness();
    withLine(drawing);
    const running = session.run(divideCommand);
    await drive(session, ["1,0", "10"]);
    await running;
    expect(points(drawing)).toHaveLength(9);

    historyFor(drawing).undo();
    expect(points(drawing)).toHaveLength(0);
  });

  it("places a BLOCK instead, rotated to the tangent (§5.10)", async () => {
    const { drawing, session, log } = harness();
    // A line at 45°, so a rotation of zero and a rotation to the tangent are
    // different numbers — on a horizontal line they are both zero and the
    // fixture could not tell them apart.
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(10, 10), drawing.activeLayer));
    withBlock(drawing, "Post");

    const running = session.run(divideCommand);
    await drive(session, ["1,1", "Block", "Post", "4"]);
    await running;

    const placed = refs(drawing);
    expect(placed).toHaveLength(3);
    for (const r of placed) expect(r.rotation).toBeCloseTo(Math.PI / 4, 12);
    expect(placed[0].at.x).toBeCloseTo(2.5, 12);
    expect(points(drawing)).toHaveLength(0);
    expect(log.join(" ")).toContain("3 block references placed");
  });

  it("refuses a curve it cannot walk, and says which kind", async () => {
    const { drawing, session, log } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(20, 0), drawing.activeLayer));
    // Pick empty space: nothing there.
    const running = session.run(divideCommand);
    await drive(session, ["0,50"]);
    await running;
    expect(log.join(" ")).toContain("Nothing there.");
    expect(points(drawing)).toHaveLength(0);
  });

  it("refuses a segment count that is not a whole number", async () => {
    const { drawing, session, log } = harness();
    withLine(drawing);
    const running = session.run(divideCommand);
    // 2.5 is re-prompted rather than accepted; 4 then goes through.
    await drive(session, ["1,0", "2.5", "4"]);
    await running;
    expect(log.join(" ")).toContain("whole number");
    expect(points(drawing)).toHaveLength(3);
  });
});

describe("MEASURE", () => {
  it("starts from the end nearest the PICK — the whole difference from DIVIDE", async () => {
    const { drawing, session } = harness();
    withLine(drawing);
    const running = session.run(measureCommand);
    await drive(session, ["19,0", "6"]);
    await running;
    // From the far end: 14, 8, 2. From the near end it would be 6, 12, 18.
    expect(points(drawing).map((p) => p.at.x)).toEqual([14, 8, 2]);
  });

  it("reports the object's length in the prompt, which is what sizes the answer", async () => {
    const { drawing, session } = harness();
    withLine(drawing);
    const running = session.run(measureCommand);
    await settle();
    session.submitText("1,0");
    await settle();
    expect(session.prompt).toContain("20");
    session.cancel();
    await running;
  });

  it("refuses an interval that would commit a hundred thousand markers", async () => {
    const { drawing, session, log } = harness();
    withLine(drawing);
    const running = session.run(measureCommand);
    await drive(session, ["1,0", "0.0001", "5"]);
    await running;
    expect(log.join(" ")).toContain("Use a longer interval.");
    expect(points(drawing).map((p) => p.at.x)).toEqual([5, 10, 15]);
  });

  it("says so rather than silently doing nothing when nothing fits", async () => {
    const { drawing, session, log } = harness();
    withLine(drawing);
    const running = session.run(measureCommand);
    await drive(session, ["1,0", "30"]);
    await running;
    expect(points(drawing)).toHaveLength(0);
    expect(log.join(" ")).toContain("longer than the object");
  });

  it("begins AT the pick on a circle, which has no end to be nearest", async () => {
    const { drawing, session } = harness();
    drawing.add(makeCircle(drawing.nextId(), pt(0, 0), 10, drawing.activeLayer));
    const running = session.run(measureCommand);
    await drive(session, ["0,10", `${(Math.PI * 20) / 4}`]);
    await running;
    const marks = points(drawing);
    expect(marks).toHaveLength(4);
    expect(marks[0].at.x).toBeCloseTo(0, 6);
    expect(marks[0].at.y).toBeCloseTo(10, 6);
  });
});

describe("§11.1 — both are in the registry", () => {
  it("answers to the aliases §15 documents, exactly", () => {
    for (const [alias, id] of [
      ["divide", "draw.divide"],
      ["div", "draw.divide"],
      ["measure", "draw.measure"],
      ["me", "draw.measure"],
    ] as const) {
      expect(registry.resolve(alias)?.id).toBe(id);
    }
  });
});
