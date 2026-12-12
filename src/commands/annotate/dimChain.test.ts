import { describe, expect, it } from "vitest";
import {
  dimAngularCommand,
  dimBaselineCommand,
  dimContinueCommand,
  dimLinearCommand,
  dimOrdinateCommand,
  dimRadiusCommand,
  qdimCommand,
} from "./dimCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeLine, type DimensionEntity } from "../../engine/scene/entity";
import { measureOrdinate, ordinateAxis } from "../../engine/dimension/ordinateGeometry";
import { dimensionGeometry, measureDimension } from "../../engine/dimension/geometry";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { defaultDimStyles, scaledDimStyle } from "../../engine/scene/dimStyle";
import { rotateEntity } from "../../engine/geometry/transform";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * §8.9's ordinate dimensions and §8.10's chains, driven through the commands.
 *
 * Both were listed in §15.3's alias table (`DOR` was not even there; `DCO` and
 * `DBA` were) with no behaviour written anywhere in the spec — the fourth time
 * this project has found that — so the spec was written before any of this, and
 * these tests are against what it now says rather than against what the code
 * happens to do.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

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

const dims = (d: Drawing): DimensionEntity[] =>
  [...d.all()].filter((e): e is DimensionEntity => e.type === "dimension");

describe("ordinate dimensions (spec.md §8.9)", () => {
  it("measures the X ordinate when the leader is dragged away in Y", async () => {
    // §8.9's gesture: dragging away in Y asks for the X ordinate, because that
    // is where a column of X labels goes. The two are PERPENDICULAR, which is
    // the easiest thing here to get backwards.
    const { drawing, session } = harness();
    await run(session, dimOrdinateCommand, ["30,12", "30,40"]);

    const [d] = dims(drawing);
    expect(d.dimType).toBe("ordinate");
    expect(d.axis).toBe("horizontal");
    expect(d.measurement).toBe(30);
  });

  it("measures the Y ordinate when the leader is dragged away in X", async () => {
    const { drawing, session } = harness();
    await run(session, dimOrdinateCommand, ["30,12", "60,12"]);
    const [d] = dims(drawing);
    expect(d.axis).toBe("vertical");
    expect(d.measurement).toBe(12);
  });

  it("reports a NEGATIVE ordinate rather than a distance", async () => {
    // The one dimension type whose measurement is signed, and §8.9 says why: a
    // length below zero is meaningless, a coordinate west of the datum is not.
    // `Math.abs` here puts a feature on the wrong side of the datum with a
    // number that looks perfectly reasonable.
    const { drawing, session } = harness();
    await run(session, dimOrdinateCommand, ["-18,5", "-18,40"]);
    expect(dims(drawing)[0].measurement).toBe(-18);
  });

  it("measures from a MOVED UCS origin, and keeps measuring from it afterwards", async () => {
    // The decision the type rests on. §16.3: changing frames changes what a
    // typed coordinate MEANS, never what is stored — so a dimension that re-read
    // the current UCS would report a different number every time the drafter
    // moved the frame, about a drawing nobody edited.
    const { drawing, session } = harness();
    drawing.setUcs({ ...drawing.ucs.current, origin: { x: 100, y: 0, z: 0 } });
    // Typed in the UCS, so `30,12` is world (130, 12) and the ordinate is 30.
    await run(session, dimOrdinateCommand, ["30,12", "30,40"]);
    const [d] = dims(drawing);
    expect(d.measurement).toBe(30);
    expect(d.origin2).toEqual({ x: 100, y: 0 });

    // Move the frame somewhere else entirely. The dimension does not budge.
    drawing.setUcs({ ...drawing.ucs.current, origin: { x: -500, y: 77, z: 0 } });
    const after = drawing.get(d.id) as DimensionEntity;
    expect(after.origin2).toEqual({ x: 100, y: 0 });
    expect(measureOrdinate(after)).toBe(30);
  });

  it("Xdatum overrides the gesture the drag would otherwise read", async () => {
    // Offered because a drafter building a column of X ordinates wants every one
    // of them to be an X ordinate whatever their hand did — and because the
    // gesture is genuinely ambiguous at 45°.
    const { drawing, session } = harness();
    await run(session, dimOrdinateCommand, ["30,12", "X", "60,12"]);
    const [d] = dims(drawing);
    expect(ordinateAxis(pt(30, 12), pt(60, 12))).toBe("vertical");
    expect(d.axis).toBe("horizontal");
    expect(d.measurement).toBe(30);
  });

  it("JOGS the leader when the label is not square to its feature", async () => {
    // §8.9: the jog is what lets a column of labels line up while each still
    // points at its own feature. Square, there is nothing to jog and the leader
    // is one segment.
    const style = defaultDimStyles()[0];
    const straight = makeDimensionFields("ordinate", pt(30, 12), pt(0, 0), pt(30, 40), {
      axis: "horizontal",
    });
    const jogged = makeDimensionFields("ordinate", pt(30, 12), pt(0, 0), pt(36, 40), {
      axis: "horizontal",
    });
    expect(dimensionGeometry(straight, style, "30")!.dimLine).toHaveLength(1);
    expect(dimensionGeometry(jogged, style, "30")!.dimLine).toHaveLength(3);
  });

  it("has no arrowheads and no extension lines at all", async () => {
    // The shape that makes it a different type rather than a linear variant.
    const style = defaultDimStyles()[0];
    const f = makeDimensionFields("ordinate", pt(30, 12), pt(0, 0), pt(30, 40), {
      axis: "horizontal",
    });
    const g = dimensionGeometry(f, style, "30")!;
    expect(g.arrows).toHaveLength(0);
    expect(g.extensions).toHaveLength(0);
    expect(g.text.content).toBe("30");
  });

  it("swaps its axis on a QUARTER turn and keeps it otherwise", () => {
    // World-axis-locked like a linear dimension, so a right angle turns an X
    // ordinate into a Y one — which is simply true of the turned geometry. At
    // any other angle there is no aligned ordinate to become, so the axis stays
    // and it measures the world ordinate of the turned point (§8.9).
    const base: DimensionEntity = {
      id: "D",
      layerId: "0",
      color: "ByLayer",
      linetype: "ByLayer",
      lineweight: -1,
      ...makeDimensionFields("ordinate", pt(30, 12), pt(0, 0), pt(30, 40), {
        axis: "horizontal",
      }),
    };
    const quarter = rotateEntity(base, pt(0, 0), Math.PI / 2);
    expect(quarter.type === "dimension" && quarter.axis).toBe("vertical");
    expect(quarter.type === "dimension" && quarter.dimType).toBe("ordinate");

    const oblique = rotateEntity(base, pt(0, 0), Math.PI / 6);
    expect(oblique.type === "dimension" && oblique.axis).toBe("horizontal");
    // And it does NOT become aligned, which is what a linear dimension does.
    expect(oblique.type === "dimension" && oblique.dimType).toBe("ordinate");
  });
});

describe("continued and baseline dimensions (spec.md §8.10)", () => {
  /** A dimensioned span from 0 to 20, its dimension line 10 above. */
  async function firstDim(drawing: Drawing, session: CommandSession) {
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(60, 0), drawing.activeLayer));
    await run(session, dimLinearCommand, ["0,0", "20,0", "10,10"]);
    return dims(drawing)[0];
  }

  it("CONTINUE starts where the previous one ended, on the same dimension line", async () => {
    const { drawing, session } = harness();
    const first = await firstDim(drawing, session);
    await run(session, dimContinueCommand, ["40,0", "60,0"]);

    const all = dims(drawing);
    expect(all).toHaveLength(3);
    const [, second, third] = all;
    expect(second.origin1).toEqual(first.origin2);
    expect(third.origin1).toEqual(second.origin2);
    // Collinear, which is what makes a run read as one chain.
    expect(second.linePoint.y).toBeCloseTo(first.linePoint.y, 9);
    expect(third.linePoint.y).toBeCloseTo(first.linePoint.y, 9);
    expect(second.measurement).toBeCloseTo(20, 9);
  });

  it("BASELINE keeps the shared origin and stacks by the style's spacing", async () => {
    const { drawing, session } = harness();
    const first = await firstDim(drawing, session);
    const spacing = drawing.dimStyleFor(first).baselineSpacing;
    await run(session, dimBaselineCommand, ["40,0", "60,0"]);

    const [, second, third] = dims(drawing);
    // Every dimension measures from the SAME baseline, which is the whole point.
    expect(second.origin1).toEqual(first.origin1);
    expect(third.origin1).toEqual(first.origin1);
    expect(second.measurement).toBeCloseTo(40, 9);
    expect(third.measurement).toBeCloseTo(60, 9);
    // And each stacks one spacing further out, in the direction the drafter
    // already placed the first one.
    expect(second.linePoint.y - first.linePoint.y).toBeCloseTo(spacing, 6);
    expect(third.linePoint.y - second.linePoint.y).toBeCloseTo(spacing, 6);
  });

  it("inherits TYPE and AXIS rather than asking on every link", async () => {
    const { drawing, session } = harness();
    const first = await firstDim(drawing, session);
    expect(first.dimType).toBe("linear");
    await run(session, dimContinueCommand, ["40,0"]);
    const second = dims(drawing)[1];
    expect(second.dimType).toBe("linear");
    expect(second.axis).toBe(first.axis);
  });

  it("refuses a RADIAL source by name — it has no extension line to continue", async () => {
    const { drawing, session, echoes } = harness();
    drawing.add(makeCircle(drawing.nextId(), pt(0, 0), 10, drawing.activeLayer));
    await run(session, dimRadiusCommand, ["ALL", "", "20,20"]);
    expect(dims(drawing)).toHaveLength(1);

    await run(session, dimContinueCommand, ["40,0"]);
    expect(dims(drawing)).toHaveLength(1);
    expect(echoes.join(" ")).toMatch(/no extension line to continue from/);
  });

  it("refuses an ANGULAR source with the reason, rather than approximating it", async () => {
    // §8.10: an angular chain is a real thing and a DIFFERENT geometry —
    // successive dimensions share a vertex and stack by arc radius rather than
    // by offset. Saying so beats producing something that looks like one.
    const { drawing, session, echoes } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer));
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(10, 10), drawing.activeLayer));
    // Three-point mode: Enter past the line selection, then vertex and two legs.
    await run(session, dimAngularCommand, ["", "0,0", "10,0", "10,10", "8,4"]);
    expect(dims(drawing)).toHaveLength(1);
    expect(dims(drawing)[0].dimType).toBe("angular");

    await run(session, dimBaselineCommand, ["40,0"]);
    expect(dims(drawing)).toHaveLength(1);
    expect(echoes.join(" ")).toMatch(/shares a vertex and stacks by arc radius/);
  });

  it("says so when there is nothing to continue from", async () => {
    const { drawing, session, echoes } = harness();
    await run(session, dimContinueCommand, ["40,0"]);
    expect(dims(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toMatch(/no dimension to continue from/i);
  });
});

describe("§8.10's baseline spacing is a PAPER length", () => {
  it("scales with the annotation scale, like every other style length", () => {
    // Missed, an annotative stack would overlap at 1:100 and stand a metre apart
    // at 1:20 — the same class of bug §8.8 records for text height.
    const style = defaultDimStyles()[0];
    expect(scaledDimStyle(style, 4).baselineSpacing).toBeCloseTo(style.baselineSpacing * 4, 9);
  });
});

describe("the measurement seam", () => {
  it("routes an ordinate through its own measure, not the linear one", () => {
    // The switch in `geometry.ts` is the one place a type chooses its geometry,
    // and an ordinate falling through to `measureLinear` would report the
    // DISTANCE between the feature and the datum instead of one coordinate of
    // it — right whenever the feature happens to be on an axis, wrong otherwise.
    const f = makeDimensionFields("ordinate", pt(30, 40), pt(0, 0), pt(30, 80), {
      axis: "horizontal",
    });
    expect(measureDimension(f)).toBe(30);
    expect(measureDimension(f)).not.toBeCloseTo(50, 6);
  });
});

describe("linear and qdim placement (axis & basePoint)", () => {
  it("keeps horizontal axis when placing close above the second origin", async () => {
    const { drawing, session } = harness();
    await run(session, dimLinearCommand, ["0,0", "100,0", "100,10"]);
    const [d] = dims(drawing);
    expect(d.dimType).toBe("linear");
    expect(d.axis).toBe("horizontal");
    expect(d.measurement).toBe(100);
  });

  it("keeps vertical axis when placing close to the side of the second origin", async () => {
    const { drawing, session } = harness();
    await run(session, dimLinearCommand, ["0,0", "0,100", "10,100"]);
    const [d] = dims(drawing);
    expect(d.dimType).toBe("linear");
    expect(d.axis).toBe("vertical");
    expect(d.measurement).toBe(100);
  });

  it("sets pendingBasePoint to the second origin during placement", async () => {
    const { session } = harness();
    const running = session.run(dimLinearCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    expect(session.pendingBasePoint).toEqual({ x: 0, y: 0 });
    session.submitText("100,0");
    await settle();
    expect(session.pendingBasePoint).toEqual({ x: 100, y: 0 });
    session.cancel();
    await settle();
    await running;
  });

  it("qdim keeps every segment on the run axis regardless of where at.point lands", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(20, 0), drawing.activeLayer));
    drawing.add(makeLine(drawing.nextId(), pt(20, 0), pt(100, 0), drawing.activeLayer));
    await run(session, qdimCommand, ["ALL", "", "Continuous", "100,10"]);
    const all = dims(drawing);
    expect(all).toHaveLength(2);
    expect(all.every((d) => d.axis === "horizontal")).toBe(true);
    expect(all.map((d) => d.measurement)).toEqual([20, 80]);
  });
});
